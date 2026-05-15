// Task #484 — Visuell workflow-builder. CRUD + test-kjør + run-historikk.
//
// Lagrings-modell:
//   workflows                — siste-versjon-aktiv
//   workflow_versions        — append-only kopi av grafen ved hvert lagre
//   workflow_runs            — én rad per kjøring (test eller produksjon)
//   workflow_node_runs       — én rad per node-kjøring i en run
//
// Sikkerhet: alle endepunkter krever requireAdmin. Frontend henter
// connector-action-katalogen via /api/admin/workflow-actions for å
// rendre node-bibliotek-en i bygger-en.

import type { Express } from "express";
import { z } from "zod";
import { and, desc, eq, sql } from "drizzle-orm";
import { requireAdmin } from "../auth";
import { db } from "../db";
import { logger } from "../logger";
import {
  workflows,
  workflowVersions,
  workflowRuns,
  workflowNodeRuns,
  type Workflow,
  type WorkflowRun,
} from "@shared/schema";
import { runWorkflow } from "../services/workflow-engine/engine";
import type { WorkflowGraph } from "../services/workflow-engine/types";
import { listConnectorActions } from "../services/connectors/registry";
import { createAdminNotification } from "../notifications";
import { logAudit } from "../audit";

const isValidId = (s: string) => /^[A-Za-z0-9_\-]{6,64}$/.test(s);

// ---- Validering --------------------------------------------------------

const graphNodeSchema = z.object({
  id: z.string().min(1),
  type: z.enum([
    "trigger",
    "action",
    "condition",
    "split",
    "filter",
    "transform_map",
    "transform_enrich",
    "transform_aggregate",
  ]),
  position: z.object({ x: z.number(), y: z.number() }),
  data: z.record(z.unknown()),
});

const graphEdgeSchema = z.object({
  id: z.string().min(1),
  source: z.string().min(1),
  target: z.string().min(1),
  sourceHandle: z.string().nullable().optional(),
  label: z.string().nullable().optional(),
});

const graphSchema = z.object({
  nodes: z.array(graphNodeSchema).max(200),
  edges: z.array(graphEdgeSchema).max(400),
});

const upsertSchema = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(500).nullable().optional(),
  graph: graphSchema,
  frontId: z.string().nullable().optional(),
});

const testRunSchema = z.object({
  payload: z.unknown(),
  /** Hvis satt, brukes denne grafen i stedet for den lagrede.
   *  Lar admin teste utkast uten å lagre først. */
  graph: graphSchema.optional(),
});

const triggerSchema = z.object({
  payload: z.unknown(),
  triggerSource: z.enum(["manual", "webhook", "schedule"]).default("manual"),
});

// ---- Helpers -----------------------------------------------------------

async function loadWorkflowOr404(id: string): Promise<Workflow | null> {
  if (!isValidId(id)) return null;
  const [row] = await db.select().from(workflows).where(eq(workflows.id, id)).limit(1);
  return row ?? null;
}

async function persistRun(
  workflow: Workflow,
  triggerSource: "test" | "manual" | "webhook" | "schedule",
  triggerPayload: unknown,
  outcome: Awaited<ReturnType<typeof runWorkflow>>,
): Promise<WorkflowRun> {
  const [run] = await db.insert(workflowRuns).values({
    workflowId: workflow.id,
    workflowVersion: workflow.version,
    status: outcome.status,
    triggerSource,
    triggerPayload: triggerPayload as Workflow["graph"] | null,
    durationMs: outcome.durationMs,
    errorMessage: outcome.errorMessage,
    nodeCount: outcome.nodeRuns.length,
    finishedAt: new Date(),
  }).returning();

  if (outcome.nodeRuns.length > 0) {
    await db.insert(workflowNodeRuns).values(
      outcome.nodeRuns.map((nr) => ({
        runId: run.id,
        nodeId: nr.nodeId,
        nodeType: nr.nodeType,
        nodeLabel: nr.nodeLabel,
        status: nr.status,
        input: nr.input as Workflow["graph"] | null,
        output: nr.output as Workflow["graph"] | null,
        durationMs: nr.durationMs,
        error: nr.error,
        startedAt: nr.startedAt,
      })),
    );
  }

  // Drift-konsoll-binding: ved feilende real-run lager vi en admin-
  // notifikasjon med kobling tilbake til workflow-runs-detaljsiden.
  if (outcome.status === "failed" && triggerSource !== "test") {
    try {
      await createAdminNotification(
        "workflow_failure",
        `Workflow «${workflow.name}» feilet`,
        outcome.errorMessage ?? "En eller flere noder feilet under kjøring.",
        `/admin/matrixcore/workflows-kjoringer?run=${run.id}`,
      );
    } catch (err) {
      logger.warn("Workflow", "Klarte ikke å lage drift-notifikasjon", {
        runId: run.id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return run;
}

// ---- Route-registrering -------------------------------------------------

export function registerWorkflowRoutes(app: Express): void {
  // Liste alle workflows.
  app.get("/api/admin/workflows", requireAdmin, async (_req, res) => {
    try {
      const rows = await db.select().from(workflows).orderBy(desc(workflows.updatedAt));
      res.json({ workflows: rows });
    } catch (e) {
      logger.error("Workflow", "List failed", { error: String(e) });
      res.status(500).json({ error: "Kunne ikke hente workflows" });
    }
  });

  // Hent én workflow + siste 10 runs.
  app.get("/api/admin/workflows/:id", requireAdmin, async (req, res) => {
    const wf = await loadWorkflowOr404(req.params.id);
    if (!wf) return res.status(404).json({ error: "Ikke funnet" });
    const recentRuns = await db
      .select()
      .from(workflowRuns)
      .where(eq(workflowRuns.workflowId, wf.id))
      .orderBy(desc(workflowRuns.startedAt))
      .limit(10);
    res.json({ workflow: wf, recentRuns });
  });

  // Opprett ny workflow (lagrer som versjon 1, inaktiv som default).
  app.post("/api/admin/workflows", requireAdmin, async (req, res) => {
    const parsed = upsertSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Ugyldig payload", details: parsed.error.flatten() });
    }
    try {
      const [created] = await db.insert(workflows).values({
        name: parsed.data.name,
        description: parsed.data.description ?? null,
        graph: parsed.data.graph,
        frontId: parsed.data.frontId ?? null,
        version: 1,
        isActive: false,
      }).returning();
      await db.insert(workflowVersions).values({
        workflowId: created.id,
        version: 1,
        graph: parsed.data.graph,
      });
      await logAudit(req, "workflow.create", "workflow", created.id, {
        name: created.name,
        frontId: created.frontId,
      });
      res.status(201).json({ workflow: created });
    } catch (e) {
      logger.error("Workflow", "Create failed", { error: String(e) });
      res.status(500).json({ error: "Kunne ikke opprette workflow" });
    }
  });

  // Lagre ny versjon av eksisterende workflow.
  app.put("/api/admin/workflows/:id", requireAdmin, async (req, res) => {
    const wf = await loadWorkflowOr404(req.params.id);
    if (!wf) return res.status(404).json({ error: "Ikke funnet" });
    const parsed = upsertSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Ugyldig payload", details: parsed.error.flatten() });
    }
    try {
      const newVersion = wf.version + 1;
      const [updated] = await db.update(workflows).set({
        name: parsed.data.name,
        description: parsed.data.description ?? null,
        graph: parsed.data.graph,
        version: newVersion,
        updatedAt: new Date(),
      }).where(eq(workflows.id, wf.id)).returning();
      await db.insert(workflowVersions).values({
        workflowId: wf.id,
        version: newVersion,
        graph: parsed.data.graph,
      });
      await logAudit(req, "workflow.update", "workflow", wf.id, {
        name: updated.name,
        version: newVersion,
      });
      res.json({ workflow: updated });
    } catch (e) {
      logger.error("Workflow", "Save failed", { error: String(e), id: wf.id });
      res.status(500).json({ error: "Kunne ikke lagre workflow" });
    }
  });

  // Slett workflow (cascade fjerner versjoner, runs, node-runs).
  app.delete("/api/admin/workflows/:id", requireAdmin, async (req, res) => {
    const wf = await loadWorkflowOr404(req.params.id);
    if (!wf) return res.status(404).json({ error: "Ikke funnet" });
    try {
      await db.delete(workflows).where(eq(workflows.id, wf.id));
      await logAudit(req, "workflow.delete", "workflow", wf.id, { name: wf.name });
      res.status(204).end();
    } catch (e) {
      logger.error("Workflow", "Delete failed", { error: String(e) });
      res.status(500).json({ error: "Kunne ikke slette workflow" });
    }
  });

  // Aktiver / pause workflow.
  app.post("/api/admin/workflows/:id/activate", requireAdmin, async (req, res) => {
    const wf = await loadWorkflowOr404(req.params.id);
    if (!wf) return res.status(404).json({ error: "Ikke funnet" });
    const [updated] = await db.update(workflows)
      .set({ isActive: true, updatedAt: new Date() })
      .where(eq(workflows.id, wf.id))
      .returning();
    await logAudit(req, "workflow.activate", "workflow", wf.id, { name: wf.name });
    res.json({ workflow: updated });
  });

  app.post("/api/admin/workflows/:id/pause", requireAdmin, async (req, res) => {
    const wf = await loadWorkflowOr404(req.params.id);
    if (!wf) return res.status(404).json({ error: "Ikke funnet" });
    const [updated] = await db.update(workflows)
      .set({ isActive: false, updatedAt: new Date() })
      .where(eq(workflows.id, wf.id))
      .returning();
    await logAudit(req, "workflow.pause", "workflow", wf.id, { name: wf.name });
    res.json({ workflow: updated });
  });

  // Test-kjør (dry-run): kaller ikke action.run() live, returnerer
  // sample-output per node. Persisteres som en run med trigger='test'
  // så admin kan se historikk for testene også.
  app.post("/api/admin/workflows/:id/test-run", requireAdmin, async (req, res) => {
    const wf = await loadWorkflowOr404(req.params.id);
    if (!wf) return res.status(404).json({ error: "Ikke funnet" });
    const parsed = testRunSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Ugyldig payload", details: parsed.error.flatten() });
    }
    const graph = (parsed.data.graph ?? wf.graph) as WorkflowGraph;
    try {
      const outcome = await runWorkflow(graph, {
        dryRun: true,
        triggerPayload: parsed.data.payload ?? {},
        frontId: wf.frontId ?? null,
      });
      const run = await persistRun(wf, "test", parsed.data.payload, outcome);
      res.json({ run, outcome });
    } catch (e) {
      logger.error("Workflow", "Test-run failed", { error: String(e), id: wf.id });
      res.status(500).json({ error: "Test-kjøring feilet", message: e instanceof Error ? e.message : String(e) });
    }
  });

  // Manuell trigger / webhook-trigger (kjører grafen live).
  app.post("/api/admin/workflows/:id/trigger", requireAdmin, async (req, res) => {
    const wf = await loadWorkflowOr404(req.params.id);
    if (!wf) return res.status(404).json({ error: "Ikke funnet" });
    if (!wf.isActive) {
      return res.status(409).json({ error: "Workflow er pauset — aktiver først eller bruk test-run." });
    }
    const parsed = triggerSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Ugyldig payload", details: parsed.error.flatten() });
    }
    try {
      const outcome = await runWorkflow(wf.graph as WorkflowGraph, {
        dryRun: false,
        triggerPayload: parsed.data.payload ?? {},
        frontId: wf.frontId ?? null,
      });
      const run = await persistRun(wf, parsed.data.triggerSource, parsed.data.payload, outcome);
      await logAudit(req, "workflow.trigger", "workflow", wf.id, {
        name: wf.name,
        triggerSource: parsed.data.triggerSource,
        runId: run.id,
        status: outcome.status,
      });
      res.json({ run, outcome });
    } catch (e) {
      logger.error("Workflow", "Trigger failed", { error: String(e), id: wf.id });
      res.status(500).json({ error: "Kjøring feilet", message: e instanceof Error ? e.message : String(e) });
    }
  });

  // Run-historikk (siste 100 per default).
  app.get("/api/admin/workflows/:id/runs", requireAdmin, async (req, res) => {
    const wf = await loadWorkflowOr404(req.params.id);
    if (!wf) return res.status(404).json({ error: "Ikke funnet" });
    const limit = Math.min(Math.max(parseInt(String(req.query.limit ?? "100"), 10) || 100, 1), 500);
    const status = typeof req.query.status === "string" ? req.query.status : null;
    const conditions = [eq(workflowRuns.workflowId, wf.id)];
    if (status) conditions.push(eq(workflowRuns.status, status));
    const rows = await db
      .select()
      .from(workflowRuns)
      .where(and(...conditions))
      .orderBy(desc(workflowRuns.startedAt))
      .limit(limit);
    res.json({ runs: rows });
  });

  // Globalt run-historikk-endpoint (for kjøre-historikk-siden som viser
  // alle workflows samlet).
  app.get("/api/admin/workflow-runs", requireAdmin, async (req, res) => {
    const limit = Math.min(Math.max(parseInt(String(req.query.limit ?? "100"), 10) || 100, 1), 500);
    const rows = await db
      .select({
        run: workflowRuns,
        workflowName: workflows.name,
      })
      .from(workflowRuns)
      .leftJoin(workflows, eq(workflows.id, workflowRuns.workflowId))
      .orderBy(desc(workflowRuns.startedAt))
      .limit(limit);
    res.json({ runs: rows.map((r) => ({ ...r.run, workflowName: r.workflowName })) });
  });

  // Run-detaljer med per-node drilldown.
  app.get("/api/admin/workflow-runs/:runId", requireAdmin, async (req, res) => {
    if (!isValidId(req.params.runId)) return res.status(400).json({ error: "Ugyldig run-id" });
    const [run] = await db.select().from(workflowRuns).where(eq(workflowRuns.id, req.params.runId)).limit(1);
    if (!run) return res.status(404).json({ error: "Ikke funnet" });
    const nodeRuns = await db
      .select()
      .from(workflowNodeRuns)
      .where(eq(workflowNodeRuns.runId, run.id))
      .orderBy(workflowNodeRuns.startedAt);
    res.json({ run, nodeRuns });
  });

  // Action-katalog for node-bibliotek-et.
  app.get("/api/admin/workflow-actions", requireAdmin, async (_req, res) => {
    const actions = listConnectorActions().map((a) => ({
      connectorKind: a.connectorKind,
      connectorProvider: a.connectorProvider,
      connectorDisplayName: a.connectorDisplayName,
      key: a.action.key,
      label: a.action.label,
      description: a.action.description,
      inputFields: a.action.inputFields,
    }));
    // Innebygde node-typer (ikke connector-spesifikke). Frontend bruker
    // disse til å bygge sidepanel-seksjoner ved siden av connector-actions.
    const builtins = [
      { type: "trigger", subtype: "manual",   label: "Manuell trigger",      description: "Start workflow manuelt fra UI eller API." },
      { type: "trigger", subtype: "webhook",  label: "Webhook mottatt",      description: "Bind til generisk webhook-ingestor (Task #481)." },
      { type: "trigger", subtype: "schedule", label: "Schedule (cron)",      description: "Kjør på tidspunkt eller intervall." },
      { type: "trigger", subtype: "order_paid",          label: "Ordre betalt",         description: "Stripe / Vipps / Klarna webhook." },
      { type: "trigger", subtype: "customer_created",    label: "Kunde opprettet",      description: "Ny kunde registrert i butikken." },
      { type: "trigger", subtype: "subscription_renewed", label: "Abonnement fornyet",  description: "Renewal lyktes." },
      // Task #2114 — Segment-medlemskap endret. Daglig snapshot/diff i
      // `audience_segment_events` driver workflow-en pr. (workflow, dag).
      // Konfig på node.data: targetSegmentId (req.), sourceSegmentId (valg.),
      // direction = "in" | "out" | "both".
      { type: "trigger", subtype: "segment_membership_changed", label: "Segment-medlemskap endret", description: "Kjør når kunder enters/exits et segment (daglig snapshot)." },
      { type: "condition",          label: "Hvis-så",         description: "Forgren basert på et felt." },
      { type: "split",              label: "A/B-splitt",      description: "Fordel trafikk i prosent." },
      { type: "filter",             label: "Filter",          description: "Slipp kun matchende rader videre." },
      { type: "transform_map",      label: "Mapping",         description: "Felt-til-felt-mapping." },
      { type: "transform_enrich",   label: "Beriking",        description: "Slå opp i annen connector." },
      { type: "transform_aggregate", label: "Aggregering",     description: "Summér / snitt / antall." },
    ];
    res.json({ actions, builtins });
  });
}
