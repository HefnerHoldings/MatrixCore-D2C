// Task #481 — Admin-routes for connector-fundamentet:
//   - GET    /api/admin/connectors/available
//   - GET    /api/admin/connectors/installed
//   - POST   /api/admin/connectors/install
//   - PATCH  /api/admin/connectors/:id
//   - DELETE /api/admin/connectors/:id
//   - GET    /api/admin/connectors/:id/secrets
//   - PUT    /api/admin/connectors/:id/secrets/:key
//   - DELETE /api/admin/connectors/:id/secrets/:key
//   - POST   /api/admin/connectors/:id/test
//   - GET    /api/admin/connectors/:id/mappings
//   - POST   /api/admin/connectors/:id/mappings
//   - PATCH  /api/admin/connectors/mappings/:mappingId
//   - DELETE /api/admin/connectors/mappings/:mappingId
//   - GET    /api/admin/connectors/:id/inbox
//   - GET    /api/admin/connectors/inbox/:inboxId
//   - POST   /api/admin/connectors/inbox/:inboxId/replay
//   - GET    /api/admin/connectors/:id/audit
//   - GET    /api/admin/connectors/:id/audit-log

import type { Express, Request, Response } from "express";
import { db } from "../db";
import { eq, and, desc, sql, gte, ilike, or } from "drizzle-orm";
import {
  connectorsInstalled,
  webhookMappings,
  webhookInbox,
  connectorAuditLog,
  connectorMappingAlerts,
  connectorMappingAlertHistory,
  insertConnectorInstalledSchema,
  insertWebhookMappingSchema,
} from "@shared/schema/connectors";
import { requireAdmin } from "../auth";
import { listConnectorMetadata, getConnector } from "../services/connectors/registry";
import { listActions } from "../services/connectors/action-catalog";
import type { ConnectorKind } from "../services/connectors/base-connector";
import { setSecret, deleteSecret, listSecretsForConnector, getSecrets, deleteAllSecretsFor } from "../services/connectors/secret-store";
import { invalidateModulesHealthCache } from "../services/matrixcore/modules-health";
import { connectorSecrets } from "@shared/schema/connectors";
import { users } from "@shared/schema/core";
import { recordAudit } from "../services/connectors/audit";
import {
  requireDpaAcceptance,
  DpaMissingError,
  recordBlockedActivation,
} from "../services/compliance/dpa";
import { replayInboxItem } from "../services/connectors/webhook-runner";
import { migrateExistingSecrets } from "../services/connectors/migrate-existing-secrets";
import { runMappingHealthMonitor, getMonitorConfig } from "../services/connectors/mapping-health-monitor";
import {
  loadRecurringAlerts,
  RECURRING_DEFAULT_DAYS,
  RECURRING_DEFAULT_LIMIT,
  RECURRING_MAX_DAYS,
  RECURRING_MAX_LIMIT,
} from "../services/connectors/recurring-alerts-aggregate";
import {
  getConnectorWeeklyReportSettings,
  updateConnectorWeeklyReportSettings,
  buildConnectorWeeklyReportCsv,
  runConnectorWeeklyReport,
  getConnectorWeeklyReportLastRun,
  connectorWeeklyReportSettingsInputSchema,
} from "../scheduler/connector-weekly-report";
import type { BaseConnector } from "../services/connectors/base-connector";
import { inArray } from "drizzle-orm";
import {
  extractValue,
  applyTransform,
  applyMappings,
  type Transform,
  type MappingRule,
} from "../services/connectors/mapping-evaluator";
import { z } from "zod";
import { logger } from "../logger";

const TAG = "AdminConnectors";

function userId(req: Request): string | null {
  // Hent fra session — auth-middleware setter req.user.
  const u = (req as Request & { user?: { id?: string } }).user;
  return u?.id ?? null;
}

// Task #2780 — løs aktiv tenant fra tenant-scope-middleware. Plattform-
// superadmin kan operere på vegne av annen tenant via `?tenantId=`.
function resolveTenantId(req: Request): string | null {
  const ctx = (req as Request & { tenantContext?: { tenantId?: string | null; roles?: string[] } }).tenantContext;
  const isPlatformSuper = ctx?.roles?.includes("platform_super_admin") ?? false;
  const queryTenant = typeof req.query.tenantId === "string" ? req.query.tenantId : null;
  if (isPlatformSuper && queryTenant) return queryTenant;
  return ctx?.tenantId ?? null;
}

// Task #2780 — felles gate for alle aktiverings-flyter (install med
// status=active, PATCH til active, test som setter active). Returnerer
// `true` hvis kallet ble blokkert (responsen er allerede sendt) — i så
// fall skal ruten avbryte. Returnerer `false` ved OK / ukjent tenant /
// ingen DPA-mal definert (da gjelder ingen sperre).
async function blockedByMissingDpa(
  req: Request,
  res: Response,
  params: { provider: string; flow: string; connectorId?: string; connectorKind?: string },
): Promise<boolean> {
  const tenantId = resolveTenantId(req);
  if (!tenantId) return false; // ingen tenant-kontekst → ingen sperre (samme regel som compliance-API-et)
  try {
    await requireDpaAcceptance(tenantId, params.provider);
    return false;
  } catch (err) {
    if (err instanceof DpaMissingError) {
      recordBlockedActivation({
        tenantId,
        provider: params.provider,
        templateVersion: err.templateVersion,
        flow: params.flow,
        connectorId: params.connectorId,
        connectorKind: params.connectorKind,
        actorUserId: userId(req),
      });
      logger.warn(TAG, "connector-aktivering blokkert — DPA mangler", {
        tenantId, provider: params.provider, flow: params.flow, version: err.templateVersion,
      });
      res.status(422).json({
        error: "dpa_missing",
        provider: params.provider,
        version: err.templateVersion,
      });
      return true;
    }
    throw err;
  }
}

// Task #988 — felles hjelpere for ack-filtrering og JSON-serialisering av
// `connector_mapping_alerts`. En alarm regnes som "skjult" (acked) når den
// har en ackedAt OG enten ingen snooze-frist eller en snooze-frist i
// fremtiden. Når snoozen utløper kommer raden tilbake i default-listen
// uten at admin må gjøre noe.
type MappingAlertRow = {
  id: string;
  mappingId: string;
  connectorId: string;
  hitRate: number;
  evaluated: number;
  hits: number;
  thresholdBp: number;
  triggeredAt: Date | string;
  ackedAt: Date | string | null;
  ackedBy: string | null;
  ackComment: string | null;
  snoozeUntil: Date | string | null;
};

function isAckActive(alert: { ackedAt: Date | string | null; snoozeUntil: Date | string | null }, now: Date): boolean {
  if (!alert.ackedAt) return false;
  if (!alert.snoozeUntil) return true;       // ack uten snooze-frist regnes som permanent skjult
  const until = alert.snoozeUntil instanceof Date ? alert.snoozeUntil : new Date(alert.snoozeUntil);
  return until.getTime() > now.getTime();
}

function toIsoOrNull(value: Date | string | null): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

function serializeAlert(a: MappingAlertRow, ackedByName: string | null = null) {
  return {
    id: a.id,
    mappingId: a.mappingId,
    connectorId: a.connectorId,
    // Klient-vennlige floats — DB lagrer i basispunkter for stabilitet.
    hitRate: a.hitRate / 10_000,
    threshold: a.thresholdBp / 10_000,
    evaluated: a.evaluated,
    hits: a.hits,
    triggeredAt: toIsoOrNull(a.triggeredAt),
    ackedAt: toIsoOrNull(a.ackedAt),
    ackedBy: a.ackedBy,
    // Task #1000 — drift vil se hvem som har kvittert ut alarmen, ikke
    // bare en UUID. Vi joiner ackedBy mot users-tabellen og sender med
    // displayName/username/email her. Klienten faller tilbake til
    // ackedBy (UUID) hvis vi ikke finner en bruker.
    ackedByName,
    ackComment: a.ackComment,
    snoozeUntil: toIsoOrNull(a.snoozeUntil),
  };
}

// Task #1000 — slår opp visningsnavn (displayName → username → email) for
// et sett bruker-IDer. Brukes til å berike ack-info i mapping-helse-
// endepunktene slik at UI viser navnet til den som kvitterte ut, ikke
// en rå UUID. Returnerer en tom Map hvis lista er tom.
async function fetchUserNamesByIds(ids: Array<string | null | undefined>): Promise<Map<string, string>> {
  const unique = Array.from(new Set(ids.filter((x): x is string => !!x)));
  if (unique.length === 0) return new Map();
  const rows = await db
    .select({ id: users.id, displayName: users.displayName, username: users.username, email: users.email })
    .from(users)
    .where(inArray(users.id, unique));
  const map = new Map<string, string>();
  for (const r of rows) {
    const name = (r.displayName?.trim() || r.username?.trim() || r.email?.trim() || "").trim();
    if (name) map.set(r.id, name);
  }
  return map;
}

export function registerAdminConnectorRoutes(app: Express): void {
  // -------- Tilgjengelige (registrerte) connectors --------
  app.get("/api/admin/connectors/available", requireAdmin, async (_req, res: Response) => {
    res.json({ connectors: listConnectorMetadata() });
  });

  // -------- Action-katalog (workflow-builder leser denne) --------
  // Filterer valgfritt på ?kind= eller ?provider=. Brukes av workflow-
  // builder-en for å vise tilgjengelige step-noder og av admin-UI for
  // å vise hvilke handlinger en installert connector kan utføre.
  app.get("/api/admin/connectors/actions", requireAdmin, async (req: Request, res: Response) => {
    const kind = typeof req.query.kind === "string" ? (req.query.kind as ConnectorKind) : undefined;
    const provider = typeof req.query.provider === "string" ? req.query.provider : undefined;
    res.json({ actions: listActions({ kind, provider }) });
  });

  // -------- Installerte rader --------
  // Task #506: hver rad får et `vault`-objekt som forteller UI-en om
  // alle påkrevde hemmeligheter ligger i den krypterte SecretStore-en
  // (`connector_secrets`) eller om de fortsatt mangler / leses fra
  // legacy-config. Brukes av "Hvelv"-merket og "Migrer nå"-knappen.
  app.get("/api/admin/connectors/installed", requireAdmin, async (_req, res: Response) => {
    const rows = await db.select().from(connectorsInstalled).orderBy(desc(connectorsInstalled.createdAt));

    // Hent alle eksisterende secret-nøkler for samtlige rader i ett kall
    // — unngår N spørringer for liste-visningen.
    const ids = rows.map((r) => r.id);
    const secretRows = ids.length > 0
      ? await db.select({ connectorId: connectorSecrets.connectorId, key: connectorSecrets.key })
          .from(connectorSecrets)
          .where(inArray(connectorSecrets.connectorId, ids))
      : [];
    const secretsByConnector = new Map<string, Set<string>>();
    for (const s of secretRows) {
      const set = secretsByConnector.get(s.connectorId) ?? new Set<string>();
      set.add(s.key);
      secretsByConnector.set(s.connectorId, set);
    }

    const enriched = rows.map((row) => {
      const def = getConnector(row.kind as BaseConnector["kind"], row.provider);
      const requiredSecretKeys = (def?.requiredConfigFields ?? [])
        .filter((f) => f.isSecret)
        .map((f) => f.key);
      const present = secretsByConnector.get(row.id) ?? new Set<string>();
      const vaultedKeys = requiredSecretKeys.filter((k) => present.has(k));
      const missingKeys = requiredSecretKeys.filter((k) => !present.has(k));
      // allInVault = ingen påkrevde secrets, ELLER alle ligger i hvelvet.
      const allInVault = requiredSecretKeys.length === 0 || missingKeys.length === 0;
      return {
        ...row,
        vault: {
          allInVault,
          requiredKeys: requiredSecretKeys,
          vaultedKeys,
          missingKeys,
        },
      };
    });

    res.json({ installed: enriched });
  });

  // -------- Installer ny --------
  const installSchema = insertConnectorInstalledSchema;
  app.post("/api/admin/connectors/install", requireAdmin, async (req: Request, res: Response) => {
    const parsed = installSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ ok: false, errors: parsed.error.flatten() });
    const { kind, provider } = parsed.data;
    const connector = getConnector(kind as BaseConnector["kind"], provider);
    if (!connector) return res.status(400).json({ ok: false, error: `ukjent connector ${kind}/${provider}` });

    // Task #2780 — hvis admin installerer rett i `active`-status må DPA
    // være signert. Default-status (`inactive`) gir ingen sperre — admin
    // kan da konfigurere ferdig før aktivering via PATCH/test.
    if (parsed.data.status === "active") {
      if (await blockedByMissingDpa(req, res, { provider, flow: "install", connectorKind: kind })) return;
    }

    // Sikkerhet: aldri tillat at felter merket isSecret havner i `config`
    // ved install — samme regel som PATCH-ruten håndhever. Hemmeligheter
    // skal ALLTID skrives via SecretStore (PUT /secrets/:key), aldri som
    // klartekst i connectors_installed.config.
    const installPayload: Record<string, unknown> = { ...parsed.data };
    const strippedSecretKeys: string[] = [];
    const incomingConfig = installPayload.config;
    if (incomingConfig && typeof incomingConfig === "object") {
      const secretKeys = new Set(
        connector.requiredConfigFields.filter((f) => f.isSecret).map((f) => f.key),
      );
      const stripped: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(incomingConfig as Record<string, unknown>)) {
        if (secretKeys.has(k)) { strippedSecretKeys.push(k); continue; }
        stripped[k] = v;
      }
      installPayload.config = stripped;
      if (strippedSecretKeys.length > 0) {
        logger.warn(TAG, "stripped secret-felt fra config-INSTALL", {
          kind, provider, keys: strippedSecretKeys,
        });
      }
    }

    try {
      const [row] = await db.insert(connectorsInstalled).values(installPayload as typeof parsed.data).returning();
      const auditDetails: Record<string, unknown> = { provider, kind };
      if (strippedSecretKeys.length > 0) auditDetails.strippedSecretKeys = strippedSecretKeys;
      await recordAudit({ connectorId: row.id, action: "installed", actorUserId: userId(req), details: auditDetails });
      // Task #2937 — connector-mutasjon kan endre perTenantEnabled for en
      // matrixCORE-modul. Invalider helse-cachen så admin-UI ser ny status
      // umiddelbart (cross-process via SharedCache/postgres-notify).
      invalidateModulesHealthCache();
      res.status(201).json({ connector: row });
    } catch (err: unknown) {
      logger.error(TAG, "install failed", { error: String(err) });
      res.status(409).json({ ok: false, error: "kunne ikke installere (allerede aktivert?)" });
    }
  });

  // -------- Oppdater config --------
  const patchSchema = z.object({
    displayName: z.string().nullable().optional(),
    status: z.enum(["inactive", "active", "error", "pending_test"]).optional(),
    config: z.record(z.unknown()).optional(),
  });
  app.patch("/api/admin/connectors/:id", requireAdmin, async (req: Request, res: Response) => {
    const parsed = patchSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ ok: false, errors: parsed.error.flatten() });

    // Task #2780 — sperr aktivering hvis tenant ikke har signert DPA. Vi
    // sjekker her FØR config-stripping/oppdatering så ingen sideeffekt
    // skjer på en avvist aktivering.
    if (parsed.data.status === "active") {
      const [existing] = await db.select().from(connectorsInstalled)
        .where(eq(connectorsInstalled.id, req.params.id)).limit(1);
      if (!existing) return res.status(404).json({ ok: false });
      if (await blockedByMissingDpa(req, res, {
        provider: existing.provider,
        flow: "activate",
        connectorId: existing.id,
        connectorKind: existing.kind,
      })) return;
    }

    // Sikkerhet: aldri tillat at felter merket isSecret havner i `config`
    // (de hører hjemme i den krypterte SecretStore via PUT
    // /api/admin/connectors/:id/secrets/:key). Vi stripper dem her uansett
    // hva klienten sender, og logger forsøket.
    let cleanedConfig = parsed.data.config;
    const strippedSecretKeys: string[] = [];
    if (cleanedConfig && typeof cleanedConfig === "object") {
      const [existing] = await db.select().from(connectorsInstalled)
        .where(eq(connectorsInstalled.id, req.params.id)).limit(1);
      if (!existing) return res.status(404).json({ ok: false });
      const connector = getConnector(existing.kind as BaseConnector["kind"], existing.provider);
      const secretKeys = new Set(
        (connector?.requiredConfigFields ?? []).filter((f) => f.isSecret).map((f) => f.key),
      );
      const stripped: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(cleanedConfig)) {
        if (secretKeys.has(k)) { strippedSecretKeys.push(k); continue; }
        stripped[k] = v;
      }
      cleanedConfig = stripped;
      if (strippedSecretKeys.length > 0) {
        logger.warn(TAG, "stripped secret-felt fra config-PATCH", {
          connectorId: req.params.id, keys: strippedSecretKeys,
        });
      }
    }

    const updateData = { ...parsed.data, ...(cleanedConfig !== undefined ? { config: cleanedConfig } : {}), updatedAt: new Date() };
    const [row] = await db.update(connectorsInstalled).set(updateData)
      .where(eq(connectorsInstalled.id, req.params.id)).returning();
    if (!row) return res.status(404).json({ ok: false });

    // Sikkerhet: lagre kun sanitisert metadata i audit-log — ALDRI rå
    // config-verdier (kan inneholde sensitiv informasjon klienten har
    // sendt selv om feltet ikke er merket isSecret).
    const auditDetails: Record<string, unknown> = {};
    if (parsed.data.displayName !== undefined) auditDetails.displayName = parsed.data.displayName;
    if (parsed.data.status !== undefined) auditDetails.status = parsed.data.status;
    if (cleanedConfig !== undefined) auditDetails.changedConfigKeys = Object.keys(cleanedConfig);
    if (strippedSecretKeys.length > 0) auditDetails.strippedSecretKeys = strippedSecretKeys;
    await recordAudit({
      connectorId: row.id, action: "updated", actorUserId: userId(req),
      details: auditDetails,
    });
    // Task #2937 — status/config-endring kan flippe perTenantEnabled.
    invalidateModulesHealthCache();
    res.json({ connector: row });
  });

  // -------- Avinstaller --------
  app.delete("/api/admin/connectors/:id", requireAdmin, async (req: Request, res: Response) => {
    const id = req.params.id;
    await deleteAllSecretsFor(id);
    const [row] = await db.delete(connectorsInstalled).where(eq(connectorsInstalled.id, id)).returning();
    if (!row) return res.status(404).json({ ok: false });
    await recordAudit({ connectorId: id, action: "uninstalled", actorUserId: userId(req) });
    // Task #2937 — uninstall fjerner per-tenant aktivering.
    invalidateModulesHealthCache();
    res.json({ ok: true });
  });

  // -------- Secrets --------
  app.get("/api/admin/connectors/:id/secrets", requireAdmin, async (req, res: Response) => {
    const list = await listSecretsForConnector(req.params.id);
    res.json({ secrets: list });
  });

  const secretSchema = z.object({ value: z.string().min(1) });
  app.put("/api/admin/connectors/:id/secrets/:key", requireAdmin, async (req: Request, res: Response) => {
    const parsed = secretSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ ok: false });
    await setSecret(req.params.id, req.params.key, parsed.data.value);
    await recordAudit({ connectorId: req.params.id, action: "secret_set", actorUserId: userId(req), details: { key: req.params.key } });
    res.json({ ok: true });
  });

  app.delete("/api/admin/connectors/:id/secrets/:key", requireAdmin, async (req: Request, res: Response) => {
    await deleteSecret(req.params.id, req.params.key);
    await recordAudit({ connectorId: req.params.id, action: "secret_deleted", actorUserId: userId(req), details: { key: req.params.key } });
    res.json({ ok: true });
  });

  // -------- Per-rad secret-migrering --------
  // Task #506. Trigger `migrateExistingSecrets({ rowId })` for én connector
  // og audit-logg hvem som trigget det. Idempotent — kan kjøres flere
  // ganger uten skade.
  app.post("/api/admin/connectors/:id/migrate-secrets", requireAdmin, async (req: Request, res: Response) => {
    const id = req.params.id;
    try {
      const report = await migrateExistingSecrets({ rowId: id });
      await recordAudit({
        connectorId: id,
        action: "secrets_migrated",
        actorUserId: userId(req),
        details: {
          scannedRows: report.scannedRows,
          migrated: report.migratedFields,
          already: report.alreadyMigratedFields,
          empty: report.emptyFields,
          failed: report.failedFields,
          // Lagre per-felt-status (uten verdier) så audit-loggen viser
          // nøyaktig hvilke nøkler som ble håndtert.
          fields: report.details.map((d) => ({
            table: d.table, key: d.storeKey, status: d.status,
          })),
        },
      });
      res.json({ ok: true, report });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error(TAG, "migrate-secrets failed", { connectorId: id, error: msg });
      res.status(500).json({ ok: false, error: msg });
    }
  });

  // -------- Test connection --------
  app.post("/api/admin/connectors/:id/test", requireAdmin, async (req: Request, res: Response) => {
    const id = req.params.id;
    const [row] = await db.select().from(connectorsInstalled).where(eq(connectorsInstalled.id, id)).limit(1);
    if (!row) return res.status(404).json({ ok: false });
    const connector = getConnector(row.kind as BaseConnector["kind"], row.provider);
    if (!connector) return res.status(400).json({ ok: false, error: "connector ikke registrert" });

    // Task #2780 — test-flyten flagger raden som `active` ved suksess, så
    // sperre på samme måte som PATCH-til-aktiv. Uten DPA: 422 før vi gjør
    // utgående kall mot leverandøren.
    if (await blockedByMissingDpa(req, res, {
      provider: row.provider, flow: "test", connectorId: row.id, connectorKind: row.kind,
    })) return;

    const secretKeys = connector.requiredConfigFields.filter((f) => f.isSecret).map((f) => f.key);
    const secrets = await getSecrets(id, secretKeys);
    const result = await connector.testConnection({
      connectorId: id,
      frontId: row.frontId,
      config: (row.config as Record<string, unknown>) ?? {},
      secrets,
    });
    await db.update(connectorsInstalled).set({
      lastTestAt: new Date(),
      lastTestOk: result.ok,
      lastTestMessage: result.message,
      status: result.ok ? "active" : "error",
      updatedAt: new Date(),
    }).where(eq(connectorsInstalled.id, id));
    await recordAudit({ connectorId: id, action: "tested", actorUserId: userId(req), details: { ok: result.ok } });
    // Task #2940 — test-flyten flipper connectors_installed.status til
    // 'active'/'error', som påvirker perTenantEnabled i modul-helse.
    try { invalidateModulesHealthCache(); } catch (err) {
      logger.warn(TAG, `modules-health invalidate failed: ${String(err)}`);
    }
    res.json(result);
  });

  // -------- Mappings --------
  app.get("/api/admin/connectors/:id/mappings", requireAdmin, async (req, res: Response) => {
    const rows = await db.select().from(webhookMappings).where(eq(webhookMappings.connectorId, req.params.id));
    res.json({ mappings: rows });
  });

  app.post("/api/admin/connectors/:id/mappings", requireAdmin, async (req: Request, res: Response) => {
    const parsed = insertWebhookMappingSchema.safeParse({ ...req.body, connectorId: req.params.id });
    if (!parsed.success) return res.status(400).json({ ok: false, errors: parsed.error.flatten() });
    const [row] = await db.insert(webhookMappings).values(parsed.data).returning();
    await recordAudit({ connectorId: req.params.id, action: "mapping_created", actorUserId: userId(req), details: { mappingId: row.id } });
    res.status(201).json({ mapping: row });
  });

  const mappingPatchSchema = z.object({
    sourceEventType: z.string().optional(),
    sourcePath: z.string().optional(),
    targetEvent: z.string().optional(),
    transform: z.string().optional(),
    isActive: z.boolean().optional(),
  });
  app.patch("/api/admin/connectors/mappings/:mappingId", requireAdmin, async (req: Request, res: Response) => {
    const parsed = mappingPatchSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ ok: false });
    const [row] = await db.update(webhookMappings).set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(webhookMappings.id, req.params.mappingId)).returning();
    if (!row) return res.status(404).json({ ok: false });
    await recordAudit({ connectorId: row.connectorId, action: "mapping_updated", actorUserId: userId(req), details: parsed.data });
    res.json({ mapping: row });
  });

  app.delete("/api/admin/connectors/mappings/:mappingId", requireAdmin, async (req: Request, res: Response) => {
    const [row] = await db.delete(webhookMappings).where(eq(webhookMappings.id, req.params.mappingId)).returning();
    if (!row) return res.status(404).json({ ok: false });
    await recordAudit({ connectorId: row.connectorId, action: "mapping_deleted", actorUserId: userId(req), details: { mappingId: row.id } });
    res.json({ ok: true });
  });

  // -------- Mapping-editor: live evaluator --------
  // Brukes av admin-UI når admin bygger en mapping mot en test-payload —
  // returnerer rå- og transformert verdi for én sti, eller en lesbar feil.
  const TRANSFORM_VALUES = ["identity", "uppercase", "lowercase", "trim", "to_int", "to_bool", "iso_date"] as const;
  const evaluatePathSchema = z.object({
    payload: z.unknown(),
    path: z.string().min(1),
    transform: z.enum(TRANSFORM_VALUES).optional(),
  });
  app.post("/api/admin/connectors/mappings/evaluate-path", requireAdmin, async (req: Request, res: Response) => {
    const parsed = evaluatePathSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ ok: false, errors: parsed.error.flatten() });
    try {
      const raw = extractValue(parsed.data.payload, parsed.data.path);
      const value = parsed.data.transform ? applyTransform(raw, parsed.data.transform) : raw;
      res.json({ ok: true, raw, value });
    } catch (err) {
      res.json({ ok: false, error: String((err as Error)?.message ?? err) });
    }
  });

  // -------- Mapping-editor: kjør hele settet mot test-payload --------
  // Brukes til å validere et helt mapping-sett: returnerer både det
  // sammenslåtte event-objektet (det dispatcher ville fått) og en
  // per-regel-rapport med rå/verdi/feil/skip-status.
  const testAllSchema = z.object({
    payload: z.unknown(),
    eventType: z.string().optional(),
    draftRules: z
      .array(
        z.object({
          sourceEventType: z.string(),
          sourcePath: z.string(),
          targetEvent: z.string(),
          transform: z.enum(TRANSFORM_VALUES),
        }),
      )
      .optional(),
  });
  app.post("/api/admin/connectors/:id/mappings/test", requireAdmin, async (req: Request, res: Response) => {
    const parsed = testAllSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ ok: false, errors: parsed.error.flatten() });
    const stored = await db
      .select()
      .from(webhookMappings)
      .where(and(eq(webhookMappings.connectorId, req.params.id), eq(webhookMappings.isActive, true)));
    const incomingEvent = parsed.data.eventType ?? "*";
    const storedRules: Array<MappingRule & { id?: string; source: "stored" | "draft" }> = stored.map((r) => ({
      id: r.id,
      sourceEventType: r.sourceEventType,
      sourcePath: r.sourcePath,
      targetEvent: r.targetEvent,
      transform: r.transform as Transform,
      source: "stored",
    }));
    const draftRules: Array<MappingRule & { id?: string; source: "stored" | "draft" }> = (parsed.data.draftRules ?? []).map((r) => ({
      sourceEventType: r.sourceEventType,
      sourcePath: r.sourcePath,
      targetEvent: r.targetEvent,
      transform: r.transform as Transform,
      source: "draft",
    }));
    const all = [...storedRules, ...draftRules];

    const perRule = all.map((rule) => {
      const base = {
        id: rule.id,
        source: rule.source,
        sourceEventType: rule.sourceEventType,
        sourcePath: rule.sourcePath,
        targetEvent: rule.targetEvent,
        transform: rule.transform,
      };
      if (rule.sourceEventType !== "*" && rule.sourceEventType !== incomingEvent) {
        return { ...base, skipped: true, reason: `event-type matcher ikke (${incomingEvent})` };
      }
      try {
        const raw = extractValue(parsed.data.payload, rule.sourcePath);
        const value = applyTransform(raw, rule.transform);
        return { ...base, raw, value };
      } catch (err) {
        return { ...base, error: String((err as Error)?.message ?? err) };
      }
    });

    const result = applyMappings(parsed.data.payload, incomingEvent, all);
    res.json({ ok: true, result, perRule });
  });

  // -------- Mapping-health: per-regel treffrate mot siste 100 webhooks --------
  // Task #495 — Drift-helse for mappinger. For hver lagret regel rapporterer
  // vi hvor mange av de siste innkomne webhooks (filtrert på regelens
  // sourceEventType) som faktisk ga en verdi via extractValue/applyTransform,
  // og leverer et eksempel på en payload hvor regelen feilet/returnerte
  // undefined. Brukes av admin-UI til å flagge mappinger som er ute av
  // synk med leverandørens payload-struktur.
  app.get("/api/admin/connectors/:id/mappings/health", requireAdmin, async (req: Request, res: Response) => {
    const connectorId = req.params.id;
    const mappings = await db
      .select()
      .from(webhookMappings)
      .where(eq(webhookMappings.connectorId, connectorId));
    const inboxItems = await db
      .select()
      .from(webhookInbox)
      .where(eq(webhookInbox.connectorId, connectorId))
      .orderBy(desc(webhookInbox.createdAt))
      .limit(100);

    const PAYLOAD_PREVIEW_MAX = 600;

    const health = mappings.map((m) => {
      let evaluated = 0;
      let hits = 0;
      let failureExample: {
        inboxId: string;
        eventType: string | null;
        createdAt: string;
        reason: "undefined" | "error";
        errorMessage?: string;
        payloadPreview: string;
      } | null = null;

      for (const item of inboxItems) {
        // Hvis regelen er bundet til en spesifikk event-type, hopp over
        // inbox-poster som ikke matcher — slike teller verken som hit eller miss.
        if (m.sourceEventType !== "*" && m.sourceEventType !== item.eventType) continue;
        evaluated++;
        let success = false;
        let reason: "undefined" | "error" = "undefined";
        let errorMessage: string | undefined;
        try {
          const raw = extractValue(item.rawPayload, m.sourcePath);
          const value = applyTransform(raw, m.transform as Transform);
          if (value !== undefined && value !== null) {
            success = true;
          }
        } catch (err) {
          reason = "error";
          errorMessage = String((err as Error)?.message ?? err);
        }
        if (success) {
          hits++;
        } else if (!failureExample) {
          const payloadStr = JSON.stringify(item.rawPayload);
          failureExample = {
            inboxId: item.id,
            eventType: item.eventType,
            createdAt: item.createdAt instanceof Date ? item.createdAt.toISOString() : String(item.createdAt),
            reason,
            errorMessage,
            payloadPreview:
              payloadStr.length > PAYLOAD_PREVIEW_MAX
                ? payloadStr.slice(0, PAYLOAD_PREVIEW_MAX) + "…"
                : payloadStr,
          };
        }
      }

      return {
        mappingId: m.id,
        evaluated,
        hits,
        hitRate: evaluated > 0 ? hits / evaluated : null,
        failureExample,
      };
    });

    res.json({ totalInbox: inboxItems.length, health });
  });

  // -------- Inbox / replay --------
  const ALLOWED_INBOX_STATUS = new Set(["pending", "processing", "processed", "failed", "dead"]);
  // Task #1630 — server-side filtrering + cursor-paginering. Klienten kan
  // sende ?status, ?eventType (delvis match, ilike), ?before (cursor) og
  // ?limit. Cursor-formatet er `<ISO-createdAt>|<id>` slik at vi får en
  // stabil tie-break når flere rader har samme createdAt (ellers ville
  // rader med identisk timestamp falt ut mellom sidene). Vi returnerer
  // `nextCursor` når sida er full slik at "Last flere" kan grave bakover
  // i tid forbi de 100 nyeste.
  const inboxQuerySchema = z.object({
    status: z.string().optional(),
    eventType: z.string().optional(),
    before: z.string().optional(),
    limit: z.string().optional(),
  });
  app.get("/api/admin/connectors/:id/inbox", requireAdmin, async (req, res: Response) => {
    const parsed = inboxQuerySchema.safeParse(req.query);
    if (!parsed.success) return res.status(400).json({ ok: false, errors: parsed.error.flatten() });
    const { status, eventType, before } = parsed.data;
    const limit = Math.min(Math.max(Number(parsed.data.limit) || 100, 1), 500);

    const conds = [eq(webhookInbox.connectorId, req.params.id)];
    if (status && ALLOWED_INBOX_STATUS.has(status)) {
      conds.push(eq(webhookInbox.status, status));
    }
    const trimmedEventType = eventType?.trim();
    if (trimmedEventType) {
      conds.push(ilike(webhookInbox.eventType, `%${trimmedEventType}%`));
    }
    if (before) {
      const [tsPart, idPart] = before.split("|");
      const beforeDate = new Date(tsPart ?? "");
      if (!Number.isNaN(beforeDate.getTime())) {
        if (idPart) {
          // Tuple-sammenligning: (createdAt, id) < (cursorTs, cursorId)
          conds.push(sql`(${webhookInbox.createdAt}, ${webhookInbox.id}) < (${beforeDate}, ${idPart})`);
        } else {
          conds.push(sql`${webhookInbox.createdAt} < ${beforeDate}`);
        }
      }
    }

    const rows = await db
      .select()
      .from(webhookInbox)
      .where(and(...conds))
      .orderBy(desc(webhookInbox.createdAt), desc(webhookInbox.id))
      .limit(limit);

    let nextCursor: string | null = null;
    if (rows.length === limit) {
      const last = rows[rows.length - 1]!;
      const ts = last.createdAt instanceof Date
        ? last.createdAt.toISOString()
        : String(last.createdAt);
      nextCursor = `${ts}|${last.id}`;
    }
    res.json({ inbox: rows, nextCursor });
  });

  // Task #490 — global inbox-liste på tvers av connectors med valgfri filter
  // på connectorId og status. Brukes av admin-fanen "Webhook-innboks".
  app.get("/api/admin/connectors/inbox", requireAdmin, async (req, res: Response) => {
    const connectorId = typeof req.query.connectorId === "string" && req.query.connectorId
      ? req.query.connectorId
      : null;
    const status = typeof req.query.status === "string" && ALLOWED_INBOX_STATUS.has(req.query.status)
      ? req.query.status
      : null;
    const limit = Math.min(Math.max(Number(req.query.limit) || 200, 1), 500);

    const conds = [];
    if (connectorId) conds.push(eq(webhookInbox.connectorId, connectorId));
    if (status) conds.push(eq(webhookInbox.status, status));

    const query = db.select().from(webhookInbox)
      .orderBy(desc(webhookInbox.createdAt))
      .limit(limit);
    const rows = conds.length > 0
      ? await query.where(conds.length === 1 ? conds[0] : and(...conds))
      : await query;
    res.json({ inbox: rows });
  });

  // Task #514 — full payload-detalj for én inbox-rad. Brukes av admin-UI
  // når en mapping-helse-merkelapp åpnes for å vise hele payloaden (uten
  // 600-tegns avkortning) slik at admin kan navigere JSON-treet og
  // velge ny sourcePath direkte.
  app.get("/api/admin/connectors/inbox/:inboxId", requireAdmin, async (req: Request, res: Response) => {
    const [row] = await db
      .select()
      .from(webhookInbox)
      .where(eq(webhookInbox.id, req.params.inboxId))
      .limit(1);
    if (!row) return res.status(404).json({ ok: false, error: "not_found" });
    res.json({ inbox: row });
  });

  app.post("/api/admin/connectors/inbox/:inboxId/replay", requireAdmin, async (req: Request, res: Response) => {
    const result = await replayInboxItem(req.params.inboxId, userId(req));
    res.json(result);
  });

  // -------- Audit --------
  app.get("/api/admin/connectors/:id/audit", requireAdmin, async (req, res: Response) => {
    const rows = await db.select().from(connectorAuditLog).where(eq(connectorAuditLog.connectorId, req.params.id))
      .orderBy(desc(connectorAuditLog.createdAt)).limit(200);
    res.json({ audit: rows });
  });

  // -------- Task #521: Paginert audit-tidslinje --------
  // Brukes av "Historikk"-drawer på Integrasjoner-listen for å vise
  // hvem som migrerte hemmeligheter (og alle andre livssyklus-hendelser)
  // for én connector. 50 rader pr. side; klient blar med ?page=N.
  // Returnerer kun sanitisert audit-detalj — recordAudit() har allerede
  // ansvar for at rå secret-verdier aldri havner i details.
  // Task #962 — `?action=` filtrerer på handlingstype. Pipe-separert liste
  // (f.eks. ?action=secret_set|secret_rotated|secrets_migrated) slik at
  // sikkerhetsrevisor kan zoome rett inn på en gruppe hendelser uten at
  // webhook_received-støy drukner alt. Tomme verdier ignoreres; ugyldige
  // tegn blir filtrert bort så vi ikke åpner for SQL-injeksjon via IN().
  const AUDIT_ACTION_RE = /^[a-z0-9_]+$/;
  const auditLogQuerySchema = z.object({
    page: z
      .string()
      .optional()
      .transform((v) => (v ? Math.max(1, parseInt(v, 10) || 1) : 1)),
    action: z
      .string()
      .optional()
      .transform((v) =>
        (v ?? "")
          .split("|")
          .map((s) => s.trim())
          .filter((s) => s.length > 0 && AUDIT_ACTION_RE.test(s)),
      ),
  });
  const AUDIT_LOG_PAGE_SIZE = 50;
  app.get("/api/admin/connectors/:id/audit-log", requireAdmin, async (req: Request, res: Response) => {
    const parsed = auditLogQuerySchema.safeParse(req.query);
    if (!parsed.success) return res.status(400).json({ ok: false, errors: parsed.error.flatten() });
    const page = parsed.data.page;
    const actions = parsed.data.action;
    const offset = (page - 1) * AUDIT_LOG_PAGE_SIZE;

    const where = actions.length > 0
      ? and(
          eq(connectorAuditLog.connectorId, req.params.id),
          inArray(connectorAuditLog.action, actions),
        )
      : eq(connectorAuditLog.connectorId, req.params.id);

    // Hent ett ekstra rad for å avgjøre `hasMore` uten en ekstra COUNT-spørring
    // i den vanlige tilfellet. Vi henter også totalt antall så UI-en kan vise
    // "side X av Y".
    // Task #961 — beriker hver rad med actorEmail / actorName via LEFT JOIN
    // mot users-tabellen, slik at AuditLogDrawer kan vise et lesbart navn
    // i stedet for rå UUID. LEFT JOIN bevarer rader hvor brukeren er
    // slettet (eller actorUserId == null for system-events) — frontenden
    // skiller mellom "system" og "slettet bruker".
    const [rows, totalRow] = await Promise.all([
      db
        .select({
          id: connectorAuditLog.id,
          connectorId: connectorAuditLog.connectorId,
          action: connectorAuditLog.action,
          actorUserId: connectorAuditLog.actorUserId,
          details: connectorAuditLog.details,
          createdAt: connectorAuditLog.createdAt,
          actorEmail: users.email,
          actorName: users.displayName,
          actorUsername: users.username,
        })
        .from(connectorAuditLog)
        .leftJoin(users, eq(users.id, connectorAuditLog.actorUserId))
        .where(where)
        .orderBy(desc(connectorAuditLog.createdAt))
        .limit(AUDIT_LOG_PAGE_SIZE + 1)
        .offset(offset),
      db
        .select({ n: sql<number>`count(*)::int` })
        .from(connectorAuditLog)
        .where(where),
    ]);

    const hasMore = rows.length > AUDIT_LOG_PAGE_SIZE;
    const items = (hasMore ? rows.slice(0, AUDIT_LOG_PAGE_SIZE) : rows).map((r) => ({
      id: r.id,
      connectorId: r.connectorId,
      action: r.action,
      actorUserId: r.actorUserId,
      details: r.details,
      createdAt: r.createdAt,
      actorEmail: r.actorEmail ?? null,
      actorName: r.actorName ?? r.actorUsername ?? null,
    }));
    const total = totalRow[0]?.n ?? 0;
    res.json({ items, page, pageSize: AUDIT_LOG_PAGE_SIZE, hasMore, total });
  });

  // -------- Task #513: Mapping-helse-monitor --------
  // GET: returnerer aktuelle alarm-rader (dvs. mappinger som overvåkeren har
  // klassifisert som "ute av synk") sammen med gjeldende konfig så drift kan
  // se terskler i UI.
  //
  // Task #988 — drift kan kvittere ut alarmer ("vi har varslet leverandør,
  // vent 24t"). Default-listen skjuler kvitterte alarmer hvor snooze ikke
  // er utløpt; sett `?includeAcked=true` for å vise alle. En "fortsatt
  // skjult"-rad kommer tilbake i default-listen automatisk når
  // `snoozeUntil` har passert nå-tidspunktet.
  app.get("/api/admin/connectors/mappings/health-alerts", requireAdmin, async (req: Request, res: Response) => {
    const includeAcked = req.query.includeAcked === "true";
    const alerts = await db
      .select()
      .from(connectorMappingAlerts)
      .orderBy(desc(connectorMappingAlerts.triggeredAt));
    const now = new Date();
    const filtered = includeAcked
      ? alerts
      : alerts.filter((a) => !isAckActive(a, now));
    // Task #1000 — berik med visningsnavn for ackedBy.
    const nameMap = await fetchUserNamesByIds(filtered.map((a) => a.ackedBy));
    res.json({
      config: getMonitorConfig(),
      alerts: filtered.map((a) => serializeAlert(a, a.ackedBy ? nameMap.get(a.ackedBy) ?? null : null)),
    });
  });

  // -------- Task #988: Kvitter ut / fjern kvittering på en alarm --------
  // PATCH setter ack-status (hvem, når, kommentar, snooze-til). DELETE
  // fjerner ack-feltene slik at raden dukker opp i default-listen igjen.
  // Selve alarm-raden slettes IKKE — det skjer kun ved auto-friskmelding
  // (mapping-health-monitor) eller hvis selve mapping-regelen fjernes.
  const ackSchema = z.object({
    comment: z.string().trim().max(2000).optional(),
    // null/undefined = ingen snooze (vises i "kvitterte"-listen til
    // brukeren un-acker eller til alarmen friskmeldes). Tall = antall
    // timer fra nå raden skal være skjult.
    snoozeHours: z.number().min(0).max(24 * 30).nullable().optional(),
  });
  app.patch("/api/admin/connectors/mappings/health-alerts/:alertId/ack", requireAdmin, async (req: Request, res: Response) => {
    const parsed = ackSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ ok: false, errors: parsed.error.flatten() });
    const now = new Date();
    const snoozeUntil = typeof parsed.data.snoozeHours === "number" && parsed.data.snoozeHours > 0
      ? new Date(now.getTime() + parsed.data.snoozeHours * 3_600_000)
      : null;
    const [row] = await db
      .update(connectorMappingAlerts)
      .set({
        ackedAt: now,
        ackedBy: userId(req),
        ackComment: parsed.data.comment ?? null,
        snoozeUntil,
      })
      .where(eq(connectorMappingAlerts.id, req.params.alertId))
      .returning();
    if (!row) return res.status(404).json({ ok: false });
    await recordAudit({
      connectorId: row.connectorId,
      action: "mapping_updated",
      actorUserId: userId(req),
      details: {
        reason: "mapping_health_acked",
        mappingId: row.mappingId,
        alertId: row.id,
        comment: parsed.data.comment ?? null,
        snoozeHours: parsed.data.snoozeHours ?? null,
        snoozeUntil: snoozeUntil ? snoozeUntil.toISOString() : null,
      },
    });
    // Task #1000 — returner også ackedByName så UI kan vise navnet umiddelbart.
    const nameMap = await fetchUserNamesByIds([row.ackedBy]);
    res.json({ alert: serializeAlert(row, row.ackedBy ? nameMap.get(row.ackedBy) ?? null : null) });
  });

  app.delete("/api/admin/connectors/mappings/health-alerts/:alertId/ack", requireAdmin, async (req: Request, res: Response) => {
    const [row] = await db
      .update(connectorMappingAlerts)
      .set({ ackedAt: null, ackedBy: null, ackComment: null, snoozeUntil: null })
      .where(eq(connectorMappingAlerts.id, req.params.alertId))
      .returning();
    if (!row) return res.status(404).json({ ok: false });
    await recordAudit({
      connectorId: row.connectorId,
      action: "mapping_updated",
      actorUserId: userId(req),
      details: { reason: "mapping_health_unacked", mappingId: row.mappingId, alertId: row.id },
    });
    res.json({ alert: serializeAlert(row, null) });
  });

  // POST: tving en kjøring av monitoren utenfor det periodiske intervallet.
  // Brukes av drift-konsollet for å verifisere oppsett uten å vente på
  // neste tikk.
  app.post("/api/admin/connectors/mappings/health-alerts/run", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const summary = await runMappingHealthMonitor();
      res.json({ ok: true, summary });
    } catch (err) {
      logger.error(TAG, "manuell mapping-helse-skann feilet", { error: String(err) });
      res.status(500).json({ ok: false, error: String((err as Error)?.message ?? err) });
    }
  });

  // -------- Task #532: Mapping-helse oppsummert per connector --------
  // Returnerer ett rad pr. connector som har minst én aktiv alarm. UI-en
  // bruker dette til å vise rødt/gult helse-ikon ved hver connector i
  // admin-listen og vise hvilke mapping-regler som er ute av synk i en
  // tooltip / popover. Når alle alarmer for en connector er ryddet faller
  // raden ut av summary-en automatisk og UI-en viser grønt.
  //
  // Vi joiner mot `webhook_mappings` for å få med menneskelig info om
  // regelen (sourcePath/targetEvent/eventType) — hvis raden allerede er
  // slettet (orphan) tas mapping-info fra alert-raden alene.
  app.get("/api/admin/connectors/mappings/health-summary", requireAdmin, async (req: Request, res: Response) => {
    // Task #988 — kvitterte/snoozede alarmer skal ikke telle inn i
    // helse-badgen som vises pr. connector i admin-listen. Default-svaret
    // ekskluderer dem, men `?includeAcked=true` lar UI vise alt for
    // diagnostikk-formål.
    const includeAcked = req.query.includeAcked === "true";
    const alertsRaw = await db
      .select()
      .from(connectorMappingAlerts)
      .orderBy(desc(connectorMappingAlerts.triggeredAt));
    const now = new Date();
    const alerts = includeAcked
      ? alertsRaw
      : alertsRaw.filter((a) => !isAckActive(a, now));

    const mappingIds = alerts.map((a) => a.mappingId);
    const mappingRows = mappingIds.length > 0
      ? await db.select().from(webhookMappings).where(inArray(webhookMappings.id, mappingIds))
      : [];
    const mappingById = new Map(mappingRows.map((m) => [m.id, m]));

    const summaries = new Map<string, {
      connectorId: string;
      alertCount: number;
      alerts: Array<{
        alertId: string;
        mappingId: string;
        sourceEventType: string | null;
        sourcePath: string | null;
        targetEvent: string | null;
        transform: string | null;
        isActive: boolean | null;
        hitRate: number;
        threshold: number;
        evaluated: number;
        hits: number;
        triggeredAt: string;
        ackedAt: string | null;
        ackedBy: string | null;
        // Task #1000 — visningsnavn (displayName/username/email) for ackedBy
        // hvis vi finner en match i users-tabellen. Klienten faller tilbake
        // til ackedBy (UUID) hvis null.
        ackedByName: string | null;
        ackComment: string | null;
        snoozeUntil: string | null;
      }>;
    }>();

    // Task #1000 — slå opp navn for alle ackedBy-IDer i én batch.
    const nameMap = await fetchUserNamesByIds(alerts.map((a) => a.ackedBy));

    for (const a of alerts) {
      const m = mappingById.get(a.mappingId) ?? null;
      const entry = summaries.get(a.connectorId) ?? {
        connectorId: a.connectorId,
        alertCount: 0,
        alerts: [],
      };
      entry.alertCount += 1;
      entry.alerts.push({
        alertId: a.id,
        mappingId: a.mappingId,
        sourceEventType: m?.sourceEventType ?? null,
        sourcePath: m?.sourcePath ?? null,
        targetEvent: m?.targetEvent ?? null,
        transform: m?.transform ?? null,
        isActive: m?.isActive ?? null,
        // Klient-vennlig float — DB lagrer i basispunkter for stabilitet.
        hitRate: a.hitRate / 10_000,
        threshold: a.thresholdBp / 10_000,
        evaluated: a.evaluated,
        hits: a.hits,
        triggeredAt: toIsoOrNull(a.triggeredAt) ?? "",
        ackedAt: toIsoOrNull(a.ackedAt),
        ackedBy: a.ackedBy,
        ackedByName: a.ackedBy ? nameMap.get(a.ackedBy) ?? null : null,
        ackComment: a.ackComment,
        snoozeUntil: toIsoOrNull(a.snoozeUntil),
      });
      summaries.set(a.connectorId, entry);
    }

    res.json({
      config: getMonitorConfig(),
      summaries: Array.from(summaries.values()),
    });
  });

  // -------- Task #989: Historikk over friskmeldte mapping-alarmer --------
  // Returnerer de siste N rad-ene fra `connector_mapping_alert_history`
  // (alarmer der monitoren har skrevet en historikk-rad ved friskmelding).
  // Joiner mot `webhook_mappings` for å få med menneskelig info om regelen
  // — for orphan-rader (mapping slettet) er feltene null. UI-en bruker
  // `connectorId`/`mappingId` til å åpne samme mapping-editor som for de
  // aktive alarmene.
  const HISTORY_DEFAULT_LIMIT = 25;
  const HISTORY_MAX_LIMIT = 100;
  // Task #1001 — gyldige verdier for ?since=. "all" = ingen tidsfilter.
  // Andre verdier mappes til et antall timer relativt til nåtid.
  const HISTORY_SINCE_HOURS: Record<string, number | null> = {
    "24h": 24,
    "7d": 24 * 7,
    "30d": 24 * 30,
    "all": null,
  };
  app.get("/api/admin/connectors/mappings/health-alerts/history", requireAdmin, async (req: Request, res: Response) => {
    const rawLimit = typeof req.query.limit === "string" ? Number.parseInt(req.query.limit, 10) : HISTORY_DEFAULT_LIMIT;
    const limit = Number.isFinite(rawLimit) && rawLimit > 0
      ? Math.min(HISTORY_MAX_LIMIT, rawLimit)
      : HISTORY_DEFAULT_LIMIT;

    // Task #1001 — filter-parametre. `connectorId` filtrerer på history-
    // tabellen, `since` på `resolvedAt`, `q` mot sourcePath/targetEvent på
    // den joinede webhook_mappings-raden (orphan-rader ekskluderes når
    // `q` er satt siden de ikke har felter å matche mot).
    const connectorId = typeof req.query.connectorId === "string" && req.query.connectorId.trim()
      ? req.query.connectorId.trim()
      : null;
    const sinceRaw = typeof req.query.since === "string" ? req.query.since.trim() : "all";
    const since = Object.prototype.hasOwnProperty.call(HISTORY_SINCE_HOURS, sinceRaw) ? sinceRaw : "all";
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";

    const conditions = [] as Array<ReturnType<typeof eq>>;
    if (connectorId) {
      conditions.push(eq(connectorMappingAlertHistory.connectorId, connectorId));
    }
    const sinceHours = HISTORY_SINCE_HOURS[since];
    if (sinceHours != null) {
      const cutoff = new Date(Date.now() - sinceHours * 60 * 60 * 1000);
      conditions.push(gte(connectorMappingAlertHistory.resolvedAt, cutoff));
    }
    if (q) {
      const term = `%${q}%`;
      const orExpr = or(
        ilike(webhookMappings.sourcePath, term),
        ilike(webhookMappings.targetEvent, term),
      );
      if (orExpr) conditions.push(orExpr as ReturnType<typeof eq>);
    }
    const where = conditions.length === 0
      ? undefined
      : conditions.length === 1
        ? conditions[0]
        : and(...conditions);

    const rows = await db
      .select({
        h: connectorMappingAlertHistory,
        m: webhookMappings,
      })
      .from(connectorMappingAlertHistory)
      .leftJoin(webhookMappings, eq(webhookMappings.id, connectorMappingAlertHistory.mappingId))
      .where(where)
      .orderBy(desc(connectorMappingAlertHistory.resolvedAt))
      .limit(limit);

    const items = rows.map(({ h: r, m }) => {
      const triggered = r.triggeredAt instanceof Date ? r.triggeredAt : new Date(r.triggeredAt);
      const resolved = r.resolvedAt instanceof Date ? r.resolvedAt : new Date(r.resolvedAt);
      return {
        id: r.id,
        mappingId: r.mappingId,
        connectorId: r.connectorId,
        sourceEventType: m?.sourceEventType ?? null,
        sourcePath: m?.sourcePath ?? null,
        targetEvent: m?.targetEvent ?? null,
        transform: m?.transform ?? null,
        isActive: m?.isActive ?? null,
        // Klient-vennlige floats — DB lagrer i basispunkter for stabilitet.
        threshold: r.thresholdBp / 10_000,
        hitRateAtTrigger: r.hitRateAtTriggerBp / 10_000,
        hitRateAtRecovery: r.hitRateAtRecoveryBp / 10_000,
        evaluatedAtTrigger: r.evaluatedAtTrigger,
        hitsAtTrigger: r.hitsAtTrigger,
        evaluatedAtRecovery: r.evaluatedAtRecovery,
        hitsAtRecovery: r.hitsAtRecovery,
        triggeredAt: triggered.toISOString(),
        resolvedAt: resolved.toISOString(),
        durationMs: Math.max(0, resolved.getTime() - triggered.getTime()),
      };
    });

    res.json({ items, limit, filters: { connectorId, since, q } });
  });

  // -------- Task #1002: Topp gjentakende mapping-alarmer siste N dager --------
  // Aggregert visning over `connector_mapping_alert_history`. Drift kan
  // se kronologisk recovery-historikk i `/history`-endepunktet, men det
  // skjuler mønsteret "denne mappingen alarmerer hver dag". Dette
  // endepunktet grupperer historikken pr. (connectorId, mappingId)
  // innenfor et glidende vindu (default 7 dager) og returnerer de N
  // mappingene som har flest historikk-rader — altså flest
  // friskmeldinger, som er en proxy for hvor ofte alarmen har trigget
  // og blitt løst i perioden.
  //
  // Hver rad inneholder antall alarmer, gjennomsnittlig varighet (ms)
  // pr. alarm, og siste friskmeldingstidspunkt. Mapping-info joines fra
  // `webhook_mappings` slik at orphan-rader (slettet regel) returneres
  // med null-felt — UI-en bruker connectorId+mappingId til å åpne
  // editoren akkurat som i de øvrige seksjonene.
  //
  // Task #1013: Med `?includeAcked=1` slår vi sammen aktive ack'ede
  // alarmer (rader i `connector_mapping_alerts` med ackedAt satt) med
  // historikken. En mapping som drift har kvittert ut men venter på
  // leverandør for å løse, er ellers usynlig i topp-toppen siden den
  // aldri når historikk-tabellen. Acked-alarmer teller med 1 i
  // alertCount for samme (connectorId, mappingId), og status-feltet
  // settes til "kvittert" når raden har en aktiv ack — ellers
  // "friskmeldt". Snitt-varighet beregnes fortsatt kun fra historikken
  // (acked-alarmen er per definisjon ikke ferdig).
  app.get("/api/admin/connectors/mappings/health-alerts/recurring", requireAdmin, async (req: Request, res: Response) => {
    const rawDays = typeof req.query.days === "string" ? Number.parseInt(req.query.days, 10) : RECURRING_DEFAULT_DAYS;
    const days = Number.isFinite(rawDays) && rawDays > 0
      ? Math.min(RECURRING_MAX_DAYS, rawDays)
      : RECURRING_DEFAULT_DAYS;
    const rawLimit = typeof req.query.limit === "string" ? Number.parseInt(req.query.limit, 10) : RECURRING_DEFAULT_LIMIT;
    const limit = Number.isFinite(rawLimit) && rawLimit > 0
      ? Math.min(RECURRING_MAX_LIMIT, rawLimit)
      : RECURRING_DEFAULT_LIMIT;
    const includeAcked = req.query.includeAcked === "1" || req.query.includeAcked === "true";

    // Task #1010 — valgfritt connector-filter. Drift bruker dette til å
    // sammenligne mappinger innad i én støyende connector uten at andre
    // installasjoner dominerer topp-listen. Tom/manglende streng
    // behandles som "alle"; en ikke-tom verdi brukes uendret som
    // eksakt-treff i SQL-spørringen — en ukjent UUID gir derfor en tom
    // items-liste i stedet for å falle tilbake til alle connectors.
    const connectorIdFilter = typeof req.query.connectorId === "string" && req.query.connectorId.trim() !== ""
      ? req.query.connectorId.trim()
      : null;

    // Task #1014 — selve aggregeringen er flyttet til en delt helper
    // (`server/services/connectors/recurring-alerts-aggregate.ts`) slik at
    // den ukentlige rapport-jobben kan bygge nøyaktig samme topp-liste
    // som UI-en eksporterer. Route'n er nå en tynn input-validering +
    // serialisering.
    const result = await loadRecurringAlerts({
      days, limit, connectorId: connectorIdFilter, includeAcked,
    });

    res.json({
      items: result.items,
      days: result.days,
      limit: result.limit,
      since: result.since.toISOString(),
      connectorId: result.connectorId,
      includeAcked: result.includeAcked,
    });
  });

  // -------------------------------------------------------------------
  // Task #1014 — ukentlig rapport-jobb (mandag morgen, Europe/Oslo).
  // -------------------------------------------------------------------
  // Drift har en konfigurerbar mottakerliste, valg for "tom uke"-oppførsel
  // og kan trigge en manuell kjøring fra Integrasjoner-fanen. Last-run-
  // status (timestamp + suksess/feil + antall rader/mottakere) hentes så
  // UI-en kan vise at mandagens utsending faktisk gikk gjennom.
  app.get("/api/admin/connectors/weekly-report/settings", requireAdmin, async (_req, res) => {
    const settings = await getConnectorWeeklyReportSettings();
    const lastRun = await getConnectorWeeklyReportLastRun();
    res.json({ settings, lastRun });
  });

  app.put("/api/admin/connectors/weekly-report/settings", requireAdmin, async (req: Request, res: Response) => {
    const parsed = connectorWeeklyReportSettingsInputSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: "invalid_settings", issues: parsed.error.flatten() });
    }
    const settings = await updateConnectorWeeklyReportSettings(parsed.data);
    res.json({ settings });
  });

  app.post("/api/admin/connectors/weekly-report/run-now", requireAdmin, async (_req, res) => {
    try {
      const result = await runConnectorWeeklyReport({ trigger: "manual" });
      res.json({ ok: true, result });
    } catch (err) {
      logger.error(TAG, "weekly-report run-now feilet", { error: String(err) });
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  });

  // Forhåndsvisning av CSV-en uten å sende e-post — gjør det enkelt for
  // drift å se i UI-en hvordan mandagens vedlegg ser ut.
  app.get("/api/admin/connectors/weekly-report/preview.csv", requireAdmin, async (_req, res) => {
    const result = await loadRecurringAlerts({ days: 7, limit: RECURRING_DEFAULT_LIMIT, includeAcked: true });
    const csv = await buildConnectorWeeklyReportCsv(result.items);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="ukerapport-mapping-toppliste-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send("\uFEFF" + csv);
  });
}
