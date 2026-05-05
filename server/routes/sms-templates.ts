// Task #633 — Admin-CRUD for SMS-mal-overstyringer. Speiler
// `server/routes/email-templates.ts`, men SMS har bare body (ingen subject,
// ingen html). Endepunktene returnerer alltid en flettet visning av
// default + admin-overstyring slik at editoren viser «hva som faktisk
// sendes» i dag.
import { Router, type Request, type Response } from "express";
import { storage } from "../storage";
import {
  SMS_DEFAULT_TEMPLATES,
  SMS_SAMPLE_DATA,
  getDefaultSmsTemplate,
  interpolateSmsTemplate,
} from "../sms-templates-defaults";
import { requireAdmin } from "../auth";

const router = Router();

router.use("/api/admin/sms-templates", requireAdmin);

router.get("/api/admin/sms-templates", async (_req: Request, res: Response) => {
  try {
    const dbTemplates = await storage.getSmsTemplates();
    const dbMap = new Map(dbTemplates.map((t) => [t.type, t]));

    const templates = SMS_DEFAULT_TEMPLATES.map((def) => {
      const db = dbMap.get(def.type);
      return {
        type: def.type,
        name: def.name,
        body: db?.body ?? def.body,
        variables: def.variables,
        isActive: db?.isActive ?? true,
        isCustomized: !!db,
        updatedAt: db?.updatedAt ?? null,
      };
    });

    res.json(templates);
  } catch (error) {
    console.error("[SmsTemplates] Failed to list templates:", error);
    res.status(500).json({ error: "Failed to list SMS templates" });
  }
});

router.get("/api/admin/sms-templates/:type", async (req: Request, res: Response) => {
  try {
    const { type } = req.params;
    const def = getDefaultSmsTemplate(type);
    if (!def) return res.status(404).json({ error: "Template type not found" });

    const dbTemplate = await storage.getSmsTemplateByType(type);

    res.json({
      type: def.type,
      name: def.name,
      body: dbTemplate?.body ?? def.body,
      defaultBody: def.body,
      variables: def.variables,
      isActive: dbTemplate?.isActive ?? true,
      isCustomized: !!dbTemplate,
      updatedAt: dbTemplate?.updatedAt ?? null,
    });
  } catch (error) {
    console.error("[SmsTemplates] Failed to get template:", error);
    res.status(500).json({ error: "Failed to get SMS template" });
  }
});

router.put("/api/admin/sms-templates/:type", async (req: Request, res: Response) => {
  try {
    const { type } = req.params;
    const def = getDefaultSmsTemplate(type);
    if (!def) return res.status(404).json({ error: "Template type not found" });

    const { body, isActive } = req.body;
    if (typeof body !== "string" || !body.trim()) {
      return res.status(400).json({ error: "Body is required" });
    }

    const existing = await storage.getSmsTemplateByType(type);
    const template = await storage.upsertSmsTemplate({
      type,
      name: def.name,
      body,
      variables: def.variables,
      isActive: isActive ?? existing?.isActive ?? true,
    });

    res.json(template);
  } catch (error) {
    console.error("[SmsTemplates] Failed to update template:", error);
    res.status(500).json({ error: "Failed to update SMS template" });
  }
});

router.patch("/api/admin/sms-templates/:type/active", async (req: Request, res: Response) => {
  try {
    const { type } = req.params;
    const def = getDefaultSmsTemplate(type);
    if (!def) return res.status(404).json({ error: "Template type not found" });

    const { isActive } = req.body;
    if (typeof isActive !== "boolean") {
      return res.status(400).json({ error: "isActive (boolean) is required" });
    }

    const template = await storage.setSmsTemplateActive(type, isActive, {
      name: def.name,
      body: def.body,
      variables: def.variables,
    });
    res.json(template);
  } catch (error) {
    console.error("[SmsTemplates] Failed to toggle active:", error);
    res.status(500).json({ error: "Failed to update template status" });
  }
});

router.post("/api/admin/sms-templates/:type/reset", async (req: Request, res: Response) => {
  try {
    const { type } = req.params;
    const def = getDefaultSmsTemplate(type);
    if (!def) return res.status(404).json({ error: "Template type not found" });

    await storage.deleteSmsTemplate(type);

    res.json({
      type: def.type,
      name: def.name,
      body: def.body,
      variables: def.variables,
      isActive: true,
      isCustomized: false,
    });
  } catch (error) {
    console.error("[SmsTemplates] Failed to reset template:", error);
    res.status(500).json({ error: "Failed to reset SMS template" });
  }
});

router.post("/api/admin/sms-templates/:type/preview", async (req: Request, res: Response) => {
  try {
    const { type } = req.params;
    const def = getDefaultSmsTemplate(type);
    if (!def) return res.status(404).json({ error: "Template type not found" });

    const { body } = req.body ?? {};
    const bodyToRender = typeof body === "string" && body.length > 0 ? body : def.body;
    const sampleVars = SMS_SAMPLE_DATA[type] ?? {};
    const rendered = interpolateSmsTemplate(bodyToRender, sampleVars);

    // Twilio segmenterer GSM-7-tekst på 160 tegn (153 ved konkatenert),
    // og UCS-2 (Unicode) på 70/67. Estimatet under er konservativt: hvis
    // teksten inneholder noe utenfor enkel ASCII, behandles den som UCS-2.
    const isGsm = /^[\x20-\x7E\n\r]*$/.test(rendered);
    const length = rendered.length;
    let segments = 1;
    if (isGsm) {
      segments = length <= 160 ? 1 : Math.ceil(length / 153);
    } else {
      segments = length <= 70 ? 1 : Math.ceil(length / 67);
    }

    res.json({ body: rendered, length, segments, encoding: isGsm ? "GSM-7" : "UCS-2" });
  } catch (error) {
    console.error("[SmsTemplates] Failed to preview template:", error);
    res.status(500).json({ error: "Failed to preview SMS template" });
  }
});

export default router;
