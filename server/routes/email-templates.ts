import { Router, type Request, type Response } from "express";
import { storage } from "../storage";
import { DEFAULT_TEMPLATES, getDefaultTemplate, interpolateTemplate, SAMPLE_DATA } from "../email-templates-defaults";
import { requireAdmin } from "../auth";
import { buildSingleAmountVar, buildOrderPriceVars } from "../email";
import { SUPPORTED_CURRENCIES, SUPPORTED_LOCALES, type SupportedCurrency, type SupportedLocale } from "@shared/schema/i18n";

const router = Router();

// Task #993 — Hvilke `*Formatted`-vars i SAMPLE_DATA som skal bygges
// dynamisk når admin velger en annen visnings-valuta i mal-editoren.
// Beløpene er i NOK minor units (øre) — samme verdier som
// `*Formatted`-placeholderne i `SAMPLE_DATA`. Holdes i sync manuelt.
type AmountField = { var: string; amountMinor: number };
const SAMPLE_AMOUNT_MAP_MINOR: Record<string, AmountField[]> = {
  // order_confirmation håndteres via buildOrderPriceVars (3 felter)
  invoice_issued: [{ var: "invoiceTotalFormatted", amountMinor: 39900 }],
  withdrawal_approved: [{ var: "refundAmountFormatted", amountMinor: 39900 }],
  refund_receipt: [{ var: "refundAmountFormatted", amountMinor: 39900 }],
  refund_approved: [{ var: "refundAmountFormatted", amountMinor: 39900 }],
  refund_rejected: [{ var: "refundAmountFormatted", amountMinor: 39900 }],
  refund_received: [{ var: "refundAmountFormatted", amountMinor: 39900 }],
  order_addition: [
    { var: "addedLineTotalFormatted", amountMinor: 54900 },
    { var: "previousTotalFormatted", amountMinor: 39900 },
    { var: "newTotalFormatted", amountMinor: 94800 },
  ],
  inkasso_notice: [{ var: "invoiceTotalFormatted", amountMinor: 64400 }],
};

function isSupportedCurrency(v: unknown): v is SupportedCurrency {
  return typeof v === "string" && (SUPPORTED_CURRENCIES as readonly string[]).includes(v);
}

function isSupportedLocale(v: unknown): v is SupportedLocale {
  return typeof v === "string" && (SUPPORTED_LOCALES as readonly string[]).includes(v);
}

// Task #993 — Bygg `*Formatted`-vars dynamisk via samme helpers som
// produksjons-utsendelsene bruker, slik at admin ser hvordan e-posten
// faktisk vil se ut for utenlandske kunder før den går ut.
async function applyCurrencyToSampleVars(
  type: string,
  baseSample: Record<string, string>,
  displayCurrency: string | null,
  locale: string,
): Promise<Record<string, string>> {
  // Ingen displayCurrency eller NOK valgt → behold de hardkodede placeholders.
  if (!displayCurrency || displayCurrency.toUpperCase() === "NOK") {
    return baseSample;
  }
  const merged = { ...baseSample };
  try {
    if (type === "order_confirmation") {
      const vars = await buildOrderPriceVars({
        productPrice: 399,
        shippingPrice: 0,
        totalPrice: 399,
        orderCurrency: "NOK",
        displayCurrency,
        locale,
      });
      merged.productPriceFormatted = vars.productPriceFormatted;
      merged.shippingPriceFormatted = vars.shippingPriceFormatted;
      merged.totalPriceFormatted = vars.totalPriceFormatted;
      return merged;
    }
    const fields = SAMPLE_AMOUNT_MAP_MINOR[type];
    if (!fields) return merged;
    for (const f of fields) {
      merged[f.var] = await buildSingleAmountVar({
        amountMinor: f.amountMinor,
        orderCurrency: "NOK",
        displayCurrency,
        locale,
      });
    }
    return merged;
  } catch (err) {
    console.warn("[EmailTemplates] applyCurrencyToSampleVars failed, falling back:", err);
    return baseSample;
  }
}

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
      const design = (db?.designJson ?? null) as { recommendationsEnabled?: boolean } | null;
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
        // Task #2518 — eksponer av/på-toggle for anbefalings-blokken
        // til admin-UI. Default = aktivert (true).
        recommendationsEnabled: typeof design?.recommendationsEnabled === "boolean" ? design.recommendationsEnabled : true,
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

    const design = (dbTemplate?.designJson ?? null) as { recommendationsEnabled?: boolean } | null;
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
      recommendationsEnabled: typeof design?.recommendationsEnabled === "boolean" ? design.recommendationsEnabled : true,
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

// Task #2518 — Slå anbefalings-blokken av/på pr e-post-mal. Lagres i
// `email_templates.design_json.recommendationsEnabled` (default true)
// og leses av `isRecommendationsBlockEnabled` i
// `server/services/email/recommendations-block.ts`. Eksisterende
// design_json-felter (Unlayer-state osv.) bevares.
router.patch("/api/admin/email-templates/:type/recommendations", async (req: Request, res: Response) => {
  try {
    const { type } = req.params;
    const def = getDefaultTemplate(type);
    if (!def) {
      return res.status(404).json({ error: "Template type not found" });
    }
    const { enabled } = req.body;
    if (typeof enabled !== "boolean") {
      return res.status(400).json({ error: "enabled (boolean) is required" });
    }

    const existing = await storage.getEmailTemplateByType(type);
    const prevDesign = (existing?.designJson ?? {}) as Record<string, unknown>;
    const nextDesign = { ...prevDesign, recommendationsEnabled: enabled };

    const template = await storage.upsertEmailTemplate({
      type,
      name: def.name,
      subject: existing?.subject ?? def.subject,
      htmlContent: existing?.htmlContent ?? def.htmlContent,
      designJson: nextDesign,
      variables: def.variables,
      isActive: existing?.isActive ?? true,
    });
    res.json({ type, recommendationsEnabled: enabled, template });
  } catch (error) {
    console.error("[EmailTemplates] Failed to toggle recommendations:", error);
    res.status(500).json({ error: "Failed to toggle recommendations block" });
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

    const { subject, htmlContent, displayCurrency, locale, customerId } = req.body;
    const subjectToRender = subject || def.subject;
    const htmlToRender = htmlContent || def.htmlContent;

    const ccy = isSupportedCurrency(displayCurrency) ? displayCurrency : null;
    const loc = isSupportedLocale(locale) ? locale : "nb-NO";

    const baseVars = SAMPLE_DATA[type] || {};
    const sampleVars = await applyCurrencyToSampleVars(type, baseVars, ccy, loc);

    // Task #2646 — Hvis malen rendrer `{{recommendedProducts}}`, bygg
    // blokken via samme motor som produksjons-utsendelsene. Bruker
    // valgt test-kunde for personlig anbefaling; faller tilbake til
    // trending hvis ingen kunde valgt. Tomt streng-fallback hvis admin
    // har slått av blokken eller hvis motoren feiler.
    let recommendedHtml = "";
    let recommendedMeta: { enabled: boolean; count: number; source: "personalized" | "trending" | "empty" } = {
      enabled: true,
      count: 0,
      source: "empty",
    };
    if (htmlToRender.includes("{{recommendedProducts}}") || subjectToRender.includes("{{recommendedProducts}}")) {
      try {
        const { buildEmailRecommendationsBlock } = await import(
          "../services/email/recommendations-block"
        );
        const baseUrl = process.env.PUBLIC_BASE_URL || "https://betakaroten.plus";
        const cid = typeof customerId === "string" && customerId.length > 0 ? customerId : null;
        const recs = await buildEmailRecommendationsBlock({
          kind: type,
          customerId: cid,
          frontId: null,
          baseUrl,
          limit: 4,
          displayCurrency: ccy,
          displayLocale: loc,
        });
        recommendedHtml = recs.html;
        recommendedMeta = {
          enabled: recs.enabled,
          count: recs.count,
          source: recs.count === 0 ? "empty" : cid ? "personalized" : "trending",
        };
      } catch (recErr) {
        console.warn("[EmailTemplates] preview recommendations build failed:", recErr);
      }
    }
    const mergedVars = { ...sampleVars, recommendedProducts: recommendedHtml };

    res.json({
      subject: interpolateTemplate(subjectToRender, mergedVars),
      html: interpolateTemplate(htmlToRender, mergedVars),
      recommendations: recommendedMeta,
    });
  } catch (error) {
    console.error("[EmailTemplates] Failed to preview template:", error);
    res.status(500).json({ error: "Failed to preview email template" });
  }
});

router.post("/api/admin/email-templates/:type/test", async (req: Request, res: Response) => {
  try {
    const { type } = req.params;
    const { email, subject: bodySubject, htmlContent: bodyHtml, displayCurrency, locale } = req.body;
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

    const ccy = isSupportedCurrency(displayCurrency) ? displayCurrency : null;
    const loc = isSupportedLocale(locale) ? locale : "nb-NO";
    const baseVars = SAMPLE_DATA[type] || {};
    const sampleVars = await applyCurrencyToSampleVars(type, baseVars, ccy, loc);

    const ccySuffix = ccy && ccy !== "NOK" ? ` (${ccy}/${loc})` : "";
    const renderedSubject = `[TEST${ccySuffix}] ${interpolateTemplate(subjectTpl, sampleVars)}`;
    const renderedHtml = interpolateTemplate(htmlTpl, sampleVars);

    const { fetchConnectorSettings } = await import("../lib/replit-connector");
    const settings = await fetchConnectorSettings("resend");
    if (!settings) {
      return res.status(500).json({ error: "Could not authenticate with Resend" });
    }
    if (!settings.api_key) {
      return res.status(500).json({ error: "Resend not connected" });
    }

    const { makeResend } = await import("../lib/outbound-guard");
    const client = makeResend(settings.api_key);
    const fromEmail = settings.from_email || 'Ditt Produkt <noreply@betakaroten.plus>';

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
