import type { Express } from "express";
import { z } from "zod";
import { requireAdmin } from "../auth";
import { storage } from "../storage";
import { isValidId } from "./shared";
import { logger } from "../logger";
import { callAI, DEFAULT_MODEL_STR } from "../anthropic/client";

const upsertSchema = z.object({
  name: z.string().min(2),
  primaryKeyword: z.string().min(2),
  description: z.string().optional().nullable(),
  pillarArticleId: z.string().nullable().optional(),
  ownerId: z.string().nullable().optional(),
});

const assignSchema = z.object({
  clusterRole: z.enum(["pillar", "spoke", "standalone"]),
  pillarArticleId: z.string().nullable().optional(),
});

export function registerTopicClusterRoutes(app: Express): void {
  app.get("/api/admin/topic-clusters", requireAdmin, async (_req, res) => {
    try {
      const list = await storage.getTopicClusters();
      res.json(list);
    } catch (error) {
      logger.error("TopicClusters", "List error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente topic clusters" });
    }
  });

  app.get("/api/admin/topic-clusters/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) return res.status(400).json({ error: "Ugyldig cluster-ID" });
      const cluster = await storage.getTopicCluster(id);
      if (!cluster) return res.status(404).json({ error: "Cluster ikke funnet" });
      res.json(cluster);
    } catch (error) {
      logger.error("TopicClusters", "Detail error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente cluster" });
    }
  });

  app.post("/api/admin/topic-clusters", requireAdmin, async (req, res) => {
    try {
      const parsed = upsertSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig data", details: parsed.error.flatten() });
      }
      const created = await storage.createTopicCluster({
        name: parsed.data.name,
        primaryKeyword: parsed.data.primaryKeyword,
        description: parsed.data.description ?? null,
        pillarArticleId: parsed.data.pillarArticleId ?? null,
        ownerId: parsed.data.ownerId ?? null,
      });
      res.status(201).json(created);
    } catch (error) {
      logger.error("TopicClusters", "Create error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke opprette cluster" });
    }
  });

  app.patch("/api/admin/topic-clusters/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) return res.status(400).json({ error: "Ugyldig cluster-ID" });
      const parsed = upsertSchema.partial().safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig data", details: parsed.error.flatten() });
      }
      const updated = await storage.updateTopicCluster(id, parsed.data);
      if (!updated) return res.status(404).json({ error: "Cluster ikke funnet" });
      res.json(updated);
    } catch (error) {
      logger.error("TopicClusters", "Update error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere cluster" });
    }
  });

  app.delete("/api/admin/topic-clusters/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) return res.status(400).json({ error: "Ugyldig cluster-ID" });
      const ok = await storage.deleteTopicCluster(id);
      if (!ok) return res.status(404).json({ error: "Cluster ikke funnet" });
      res.json({ success: true });
    } catch (error) {
      logger.error("TopicClusters", "Delete error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke slette cluster" });
    }
  });

  app.post("/api/admin/topic-clusters/:id/gap-analysis", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) return res.status(400).json({ error: "Ugyldig cluster-ID" });
      const cluster = await storage.getTopicCluster(id);
      if (!cluster) return res.status(404).json({ error: "Cluster ikke funnet" });

      const existingTitles = [
        cluster.pillar?.title ? `PILLAR: ${cluster.pillar.title}` : null,
        ...cluster.spokes.map(s => `SPOKE: ${s.title}`),
      ].filter(Boolean).join("\n");

      const prompt = `Du er en norsk SEO-strateg for et helsekostprodukt (betakaroten). Analyser et eksisterende topic cluster og foreslå 6-10 nye spoke-artikler som ville fylt hull i søkeintensjonen.

CLUSTER:
- Navn: ${cluster.name}
- Primært søkeord: ${cluster.primaryKeyword}
- Beskrivelse: ${cluster.description || "(ingen)"}

EKSISTERENDE INNHOLD:
${existingTitles || "(ingen artikler enda)"}

OPPGAVE:
Returner KUN ren JSON i dette formatet (ingen markdown):
{
  "suggestions": [
    { "title": "...", "primaryKeyword": "...", "intent": "informational|commercial|transactional", "reason": "kort norsk forklaring (maks 200 tegn)" }
  ]
}

Krav:
- Foreslå titler/søkeord som dekker NYE vinkler (unngå overlapp med eksisterende).
- Bland top-of-funnel (informasjon) og bottom-of-funnel (kjøpsintensjon).
- Bruk norsk språk i alle felt.`;

      const ai = await callAI({
        model: DEFAULT_MODEL_STR,
        maxTokens: 1800,
        messages: [{ role: "user", content: prompt }],
      });

      const cleaned = (ai.text || "").replace(/```json\s*|\s*```/g, "").trim();
      let parsed: { suggestions?: Array<Record<string, unknown>> } = {};
      try {
        parsed = JSON.parse(cleaned);
      } catch {
        const match = cleaned.match(/\{[\s\S]*\}/);
        if (match) {
          try { parsed = JSON.parse(match[0]); } catch { parsed = {}; }
        }
      }

      res.json({
        cluster: { id: cluster.id, name: cluster.name, primaryKeyword: cluster.primaryKeyword },
        suggestions: Array.isArray(parsed.suggestions) ? parsed.suggestions : [],
      });
    } catch (error) {
      logger.error("TopicClusters", "Gap analysis error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke kjøre gap-analyse" });
    }
  });

  app.patch("/api/admin/articles/:id/cluster", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) return res.status(400).json({ error: "Ugyldig artikkel-ID" });
      const parsed = assignSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig data", details: parsed.error.flatten() });
      }
      if (parsed.data.clusterRole === "spoke" && !parsed.data.pillarArticleId) {
        return res.status(400).json({ error: "Spoke må ha pillarArticleId" });
      }
      const result = await storage.assignArticleToCluster(id, {
        clusterRole: parsed.data.clusterRole,
        pillarArticleId: parsed.data.pillarArticleId ?? null,
      });
      if (!result) return res.status(404).json({ error: "Artikkel ikke funnet" });
      res.json(result);
    } catch (error) {
      logger.error("TopicClusters", "Assign error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke tilordne cluster" });
    }
  });
}
