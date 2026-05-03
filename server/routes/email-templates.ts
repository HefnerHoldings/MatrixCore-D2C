import { Router, type Request, type Response } from "express";
import { storage } from "../storage";
import { DEFAULT_TEMPLATES, getDefaultTemplate, interpolateTemplate, SAMPLE_DATA } from "../email-templates-defaults";
import { requireAdmin } from "../auth";

const router = Router();

// Task #796 — alle e-postmal-endepunkt krever admin. Tidligere
// var disse uten autorisasjon, slik at hvem som helst kunne
// endre transaksjons-e-poster og trigge test-utsendelser via Resend.
router.use("/api/admin/email-templates", requireAdmin);

router.get("/api/admin/email-templates", async (_req: Request, res: Response) => {
  try {
    const dbTemplates = await storage.getEmailTemplates();
    const dbMap = new Map(dbTemplates.map(t => [t.type, t]));

    const templates = DEFAULT_TEMPLATES.map(def => {
      const db = dbMap.get(def.type);
      return {
        type: def.type,
        name: def.name,
        subject: db?.subject ?? def.subject,
        htmlContent: db?.htmlContent ?? def.htmlContent,
        designJson: db?.designJson ?? null,
        variables: def.variables,
        isActive: db?.isActive ?? true,
        isCustomized: !!db,
        updatedAt: db?.updatedAt ?? null,
      };
    });

    res.json(templates);
  } catch (error) {
    console.error("[EmailTemplates] Failed to list templates:", error);
    res.status(500).json({ error: "Failed to list email templates" });
  }
});

router.get("/api/admin/email-templates/:type", async (req: Request, res: Response) => {
  try {
    const { type } = req.params;
    const def = getDefaultTemplate(type);
    if (!def) {
      return res.status(404).json({ error: "Template type not found" });
    }

    const dbTemplate = await storage.getEmailTemplateByType(type);

    res.json({
      type: def.type,
      name: def.name,
      subject: dbTemplate?.subject ?? def.subject,
      htmlContent: dbTemplate?.htmlContent ?? def.htmlContent,
      designJson: dbTemplate?.designJson ?? null,
      defaultSubject: def.subject,
      defaultHtmlContent: def.htmlContent,
      variables: def.variables,
      isActive: dbTemplate?.isActive ?? true,
      isCustomized: !!dbTemplate,
      updatedAt: dbTemplate?.updatedAt ?? null,
    });
  } catch (error) {
    console.error("[EmailTemplates] Failed to get template:", error);
    res.status(500).json({ error: "Failed to get email template" });
  }
});

router.put("/api/admin/email-templates/:type", async (req: Request, res: Response) => {
  try {
    const { type } = req.params;
    const def = getDefaultTemplate(type);
    if (!def) {
      return res.status(404).json({ error: "Template type not found" });
    }

    const { subject, htmlContent, designJson, isActive } = req.body;
    if (!subject || !htmlContent) {
      return res.status(400).json({ error: "Subject and htmlContent are required" });
    }

    const existing = await storage.getEmailTemplateByType(type);
    const template = await storage.upsertEmailTemplate({
      type,
      name: def.name,
      subject,
      htmlContent,
      designJson: designJson ?? null,
      variables: def.variables,
      isActive: isActive ?? existing?.isActive ?? true,
    });

    res.json(template);
  } catch (error) {
    console.error("[EmailTemplates] Failed to update template:", error);
    res.status(500).json({ error: "Failed to update email template" });
  }
});

router.patch("/api/admin/email-templates/:type/active", async (req: Request, res: Response) => {
  try {
    const { type } = req.params;
    const def = getDefaultTemplate(type);
    if (!def) {
      return res.status(404).json({ error: "Template type not found" });
    }
    const { isActive } = req.body;
    if (typeof isActive !== "boolean") {
      return res.status(400).json({ error: "isActive (boolean) is required" });
    }

    const template = await storage.setEmailTemplateActive(type, isActive, {
      name: def.name,
      subject: def.subject,
      htmlContent: def.htmlContent,
      variables: def.variables,
    });
    res.json(template);
  } catch (error) {
    console.error("[EmailTemplates] Failed to toggle active:", error);
    res.status(500).json({ error: "Failed to update template status" });
  }
});

router.post("/api/admin/email-templates/:type/reset", async (req: Request, res: Response) => {
  try {
    const { type } = req.params;
    const def = getDefaultTemplate(type);
    if (!def) {
      return res.status(404).json({ error: "Template type not found" });
    }

    await storage.deleteEmailTemplate(type);

    res.json({
      type: def.type,
      name: def.name,
      subject: def.subject,
      htmlContent: def.htmlContent,
      designJson: null,
      variables: def.variables,
      isActive: true,
      isCustomized: false,
    });
  } catch (error) {
    console.error("[EmailTemplates] Failed to reset template:", error);
    res.status(500).json({ error: "Failed to reset email template" });
  }
});

router.post("/api/admin/email-templates/:type/preview", async (req: Request, res: Response) => {
  try {
    const { type } = req.params;
    const def = getDefaultTemplate(type);
    if (!def) {
      return res.status(404).json({ error: "Template type not found" });
    }

    const { subject, htmlContent } = req.body;
    const subjectToRender = subject || def.subject;
    const htmlToRender = htmlContent || def.htmlContent;

    const sampleVars = SAMPLE_DATA[type] || {};

    res.json({
      subject: interpolateTemplate(subjectToRender, sampleVars),
      html: interpolateTemplate(htmlToRender, sampleVars),
    });
  } catch (error) {
    console.error("[EmailTemplates] Failed to preview template:", error);
    res.status(500).json({ error: "Failed to preview email template" });
  }
});

router.post("/api/admin/email-templates/:type/test", async (req: Request, res: Response) => {
  try {
    const { type } = req.params;
    const { email, subject: bodySubject, htmlContent: bodyHtml } = req.body;
    if (!email) {
      return res.status(400).json({ error: "Email address is required" });
    }

    const def = getDefaultTemplate(type);
    if (!def) {
      return res.status(404).json({ error: "Template type not found" });
    }

    const dbTemplate = await storage.getEmailTemplateByType(type);
    const subjectTpl = bodySubject ?? dbTemplate?.subject ?? def.subject;
    const htmlTpl = bodyHtml ?? dbTemplate?.htmlContent ?? def.htmlContent;
    const sampleVars = SAMPLE_DATA[type] || {};

    const renderedSubject = `[TEST] ${interpolateTemplate(subjectTpl, sampleVars)}`;
    const renderedHtml = interpolateTemplate(htmlTpl, sampleVars);

    const { Resend } = await import('resend');
    const hostname = process.env.REPLIT_CONNECTORS_HOSTNAME;
    const xReplitToken = process.env.REPL_IDENTITY
      ? 'repl ' + process.env.REPL_IDENTITY
      : process.env.WEB_REPL_RENEWAL
      ? 'depl ' + process.env.WEB_REPL_RENEWAL
      : null;

    if (!xReplitToken) {
      return res.status(500).json({ error: "Could not authenticate with Resend" });
    }

    const connData = await fetch(
      'https://' + hostname + '/api/v2/connection?include_secrets=true&connector_names=resend',
      { headers: { 'Accept': 'application/json', 'X-Replit-Token': xReplitToken } }
    ).then(r => r.json()).then(d => d.items?.[0]);

    if (!connData?.settings?.api_key) {
      return res.status(500).json({ error: "Resend not connected" });
    }

    const client = new Resend(connData.settings.api_key);
    const fromEmail = connData.settings.from_email || 'Royal Tan <noreply@betakaroten.plus>';

    await client.emails.send({
      from: fromEmail,
      to: email,
      subject: renderedSubject,
      html: renderedHtml,
    });

    res.json({ success: true, message: `Test-epost sendt til ${email}` });
  } catch (error) {
    console.error("[EmailTemplates] Failed to send test email:", error);
    res.status(500).json({ error: "Failed to send test email" });
  }
});

export default router;
