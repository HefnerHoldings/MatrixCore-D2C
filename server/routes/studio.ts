import type { Express } from "express";
import { storage } from "../storage";
import { requireAdmin } from "../auth";
import { isValidId } from "./shared";
import { generateStudioAngles, generateStudioCopy } from "../anthropic";
import type { StudioAngle } from "../anthropic";
import { z } from "zod";

function buildKnowledgeBaseContext(knowledgeBase: Awaited<ReturnType<typeof storage.getAdKnowledgeBase>>): string {
  let context = "";
  if (knowledgeBase.topVariants.length > 0) {
    context += `Totalt ${knowledgeBase.totalVariants} varianter testet. Snitt CPA: ${knowledgeBase.avgCpa} kr. Snitt ROAS: ${knowledgeBase.avgRoas}x.\n`;
    context += "Topp-varianter:\n";
    knowledgeBase.topVariants.slice(0, 5).forEach((v) => {
      context += `- "${v.headline}" (${v.conversions} konverteringer, CPA ${v.cpa || 0} kr)\n`;
    });
    if (knowledgeBase.frameworkPerformance.length > 0) {
      context += "Copy framework ytelse:\n";
      knowledgeBase.frameworkPerformance.forEach((f) => {
        context += `- ${f.framework}: CPA ${f.avgCpa} kr, CTR ${f.avgCtr}% (${f.count} varianter)\n`;
      });
    }
  }
  return context;
}

const briefSchema = z.object({
  name: z.string().min(1),
  objective: z.string().min(1),
  targetAudience: z.string().min(1),
  message: z.string().min(1),
  platforms: z.array(z.string()).min(1),
  mediaType: z.string().default("text"),
  tone: z.string().default("professional"),
  numVariants: z.number().int().min(1).max(4).default(2),
});

const generateAnglesSchema = z.object({
  projectId: z.string().min(1),
});

const generateCopySchema = z.object({
  projectId: z.string().min(1),
  selectedAngleIndices: z.array(z.number().int().min(0)).min(1).max(4),
});

export function registerStudioRoutes(app: Express) {
  app.post("/api/admin/studio/brief", requireAdmin, async (req, res) => {
    try {
      const parsed = briefSchema.parse(req.body);
      const project = await storage.createCreativeProject({
        name: parsed.name,
        objective: parsed.objective,
        targetAudience: parsed.targetAudience,
        message: parsed.message,
        platforms: parsed.platforms,
        mediaType: parsed.mediaType,
        tone: parsed.tone,
        numVariants: parsed.numVariants,
        status: "brief",
      });
      res.status(201).json(project);
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to create studio brief:", error);
      res.status(500).json({ error: "Kunne ikke opprette brief" });
    }
  });

  app.post("/api/admin/studio/generate-angles", requireAdmin, async (req, res) => {
    try {
      const { projectId } = generateAnglesSchema.parse(req.body);
      if (!isValidId(projectId)) return res.status(400).json({ error: "Ugyldig prosjekt-ID" });

      const project = await storage.getCreativeProject(projectId);
      if (!project) return res.status(404).json({ error: "Prosjekt ikke funnet" });

      const knowledgeBase = await storage.getAdKnowledgeBase();
      const knowledgeBaseContext = buildKnowledgeBaseContext(knowledgeBase);

      const angles = await generateStudioAngles({
        objective: project.objective,
        targetAudience: project.targetAudience,
        message: project.message,
        platforms: project.platforms,
        tone: project.tone || "professional",
        knowledgeBaseContext: knowledgeBaseContext || undefined,
      });

      await storage.updateCreativeProject(projectId, {
        angles: angles as any,
        status: "angles_generated",
      });

      res.json({ projectId, angles });
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to generate studio angles:", error);
      res.status(500).json({ error: "Kunne ikke generere vinklinger" });
    }
  });

  app.post("/api/admin/studio/generate-copy", requireAdmin, async (req, res) => {
    try {
      const { projectId, selectedAngleIndices } = generateCopySchema.parse(req.body);
      if (!isValidId(projectId)) return res.status(400).json({ error: "Ugyldig prosjekt-ID" });

      const project = await storage.getCreativeProject(projectId);
      if (!project) return res.status(404).json({ error: "Prosjekt ikke funnet" });

      const angles = project.angles as StudioAngle[] | null;
      if (!angles || angles.length === 0) {
        return res.status(400).json({ error: "Ingen vinklinger generert for dette prosjektet. Kjør generate-angles først." });
      }

      const validIndices = selectedAngleIndices.filter(i => i >= 0 && i < angles.length);
      if (validIndices.length === 0) {
        return res.status(400).json({ error: "Ingen gyldige vinkelindekser angitt" });
      }

      const knowledgeBase = await storage.getAdKnowledgeBase();
      const knowledgeBaseContext = buildKnowledgeBaseContext(knowledgeBase);

      const variantLabels = ["A", "B", "C", "D"];
      const allResults: Array<{
        variantLabel: string;
        angle: StudioAngle;
        angleIndex: number;
        platformCopy: Awaited<ReturnType<typeof generateStudioCopy>>;
      }> = [];

      for (let i = 0; i < validIndices.length; i++) {
        const angleIndex = validIndices[i];
        const angle = angles[angleIndex];
        const variantLabel = variantLabels[i] || `V${i + 1}`;

        const platformCopy = await generateStudioCopy({
          objective: project.objective,
          targetAudience: project.targetAudience,
          message: project.message,
          platforms: project.platforms,
          tone: project.tone || "professional",
          angle,
          angleIndex,
          knowledgeBaseContext: knowledgeBaseContext || undefined,
        });

        allResults.push({ variantLabel, angle, angleIndex, platformCopy });

        for (const pc of platformCopy) {
          await storage.createCreativeAsset({
            projectId,
            type: "text",
            platform: pc.platform,
            angleIndex,
            variantLabel,
            content: pc.fields as any,
            status: "draft",
          });
        }
      }

      await storage.updateCreativeProject(projectId, { status: "copy_generated" });

      res.json({
        projectId,
        variants: allResults.map(r => ({
          variantLabel: r.variantLabel,
          angleIndex: r.angleIndex,
          angle: r.angle,
          platformCopy: r.platformCopy,
        })),
      });
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to generate studio copy:", error);
      res.status(500).json({ error: "Kunne ikke generere annonsetekster" });
    }
  });

  app.get("/api/admin/studio/projects", requireAdmin, async (_req, res) => {
    try {
      const projects = await storage.getCreativeProjects();
      res.json(projects);
    } catch (error) {
      console.error("Failed to get studio projects:", error);
      res.status(500).json({ error: "Kunne ikke hente prosjekter" });
    }
  });

  app.get("/api/admin/studio/projects/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) return res.status(400).json({ error: "Ugyldig ID" });
      const project = await storage.getCreativeProject(id);
      if (!project) return res.status(404).json({ error: "Prosjekt ikke funnet" });
      const assets = await storage.getCreativeAssetsByProject(id);
      res.json({ ...project, assets });
    } catch (error) {
      console.error("Failed to get studio project:", error);
      res.status(500).json({ error: "Kunne ikke hente prosjekt" });
    }
  });
}
