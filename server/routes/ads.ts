import type { Express } from "express";
import { storage } from "../storage";
import { requireAdmin } from "../auth";
import { isValidId } from "./shared";
import { generateAdCopy, generateAdAngles, generateTargetingSuggestions, analyzeAdPerformance, chatWithAdBuilder } from "../anthropic";
import {
  insertAdCampaignSchema, insertAdCreativeSchema, insertAdCreativeVariantSchema,
  type InsertAdCampaign, type InsertAdCreative, type AdCreative,
  type InsertAdCreativeVariant, type InsertAdSet, type InsertCampaignLandingPage,
} from "@shared/schema";

// Task #2388 — duplicate-handler trenger å droppe publiserings-meta-felter på
// AdCreative som ikke nødvendigvis er på basis-typen (kan være lagt til via
// migrations / ensure-only kolonner). Vi modellerer dem som optional her så
// destrukturering blir typesikker uten any-cast.
type AdCreativeWithPublishMeta = AdCreative & {
  externalAdId?: string | null;
  externalCampaignId?: string | null;
  externalAdSetId?: string | null;
  publishStatus?: string | null;
  publishedAt?: Date | string | null;
  reviewStatus?: string | null;
  reviewFeedback?: string | null;
};
import { z } from "zod";
import crypto from "crypto";
import multer from "multer";
import {
  generateUtmContent, buildUtmUrl, computeAlerts, computeFunnelStats,
  buildKnowledgeBaseContext, buildChatKnowledgeBaseContext, syncPerformanceData,
  buildVariantPerformanceData, saveBuilderCampaign, matchExternalAds,
  checkSignificance, buildAiPerformancePanel, generateNextIteration,
  buildRapportData, quickLaunchCampaign,
  type RapportResponseData,
} from "../services/ads-service";
import {
  parseCsvCampaigns, importVgCsvData, syncAdmarketData, generateAdImage,
  fetchImageBuffer, aiEditImage, saveToStorage, exportAllFormats,
} from "../services/ads-creative-service";
import {
  generateCampaignPack, getPack, generatePackZip,
} from "../services/campaign-pack-service";
import { db } from "../db";
import { fronts, auditLogs } from "@shared/schema";
import { eq, and, desc, like } from "drizzle-orm";
import { logAudit } from "../audit";

// Task #726 — slå opp en frontId i `fronts` for å unngå at klienter
// sender ukjent eller ugyldig front-id på create/update av kampanjer.
// Returnerer true hvis fronten finnes, false ellers. null/undefined regnes
// som "ikke satt" (gyldig — frontId er nullable på adCampaigns).
async function frontIdExists(id: string | null | undefined): Promise<boolean> {
  if (!id) return true;
  const [row] = await db.select({ id: fronts.id }).from(fronts).where(eq(fronts.id, id)).limit(1);
  return Boolean(row);
}

export function registerAdsRoutes(app: Express) {
  app.get("/api/admin/ads/campaigns", requireAdmin, async (_req, res) => {
    try {
      const campaigns = await storage.getAdCampaigns();
      res.json(campaigns);
    } catch (error) {
      console.error("Failed to get ad campaigns:", error);
      res.status(500).json({ error: "Kunne ikke hente kampanjer" });
    }
  });

  app.post("/api/admin/ads/campaigns", requireAdmin, async (req, res) => {
    try {
      const parsed = insertAdCampaignSchema.parse(req.body);
      // Task #726 — auto-arve front fra request-konteksten dersom klienten
      // ikke eksplisitt sendte en `frontId`. Når en admin lager en kampanje
      // mens hen står på en partner-front (site-switcher) eller på et
      // partner-domene, vil `req.front` peke på den fronten — slik blir nye
      // kampanjer riktig attribuert i partner-rapporten uten manuelle steg.
      // Tom streng normaliseres til null så vi ikke skriver "" til en FK-
      // kolonne (det ville krasje i Postgres med syntaks-feil snarere enn
      // en deterministisk 400).
      const ctxFrontId = req.front?.front?.id ?? null;
      const rawFrontId = parsed.frontId === "" ? null : parsed.frontId;
      const data = {
        ...parsed,
        frontId: rawFrontId ?? ctxFrontId,
      };
      if (data.frontId && !(await frontIdExists(data.frontId))) {
        return res.status(400).json({ error: "Ugyldig frontId" });
      }
      const campaign = await storage.createAdCampaign(data);
      res.status(201).json(campaign);
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to create ad campaign:", error);
      res.status(500).json({ error: "Kunne ikke opprette kampanje" });
    }
  });

  app.get("/api/admin/ads/campaigns/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) return res.status(400).json({ error: "Ugyldig ID" });
      const campaign = await storage.getAdCampaign(id);
      if (!campaign) return res.status(404).json({ error: "Kampanje ikke funnet" });
      res.json(campaign);
    } catch (error) {
      console.error("Failed to get ad campaign:", error);
      res.status(500).json({ error: "Kunne ikke hente kampanje" });
    }
  });

  // Task #726 — felles handler for PUT (full update) og PATCH (delvis).
  // KampanjeHub i admin sender PATCH for å bytte status og front, så vi
  // monterer samme handler under begge metodene for bakoverkompatibilitet.
  const updateAdCampaignHandler = async (
    req: import("express").Request,
    res: import("express").Response,
  ): Promise<void> => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) {
        res.status(400).json({ error: "Ugyldig ID" });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;

      // Hvis frontId er med i payloaden — valider at den finnes (eller er
      // null = løsne fronten). Dette stenger inngangen for å sette en
      // dangling FK fra UI / API-misbruk. Vi normaliserer "" → null så
      // persistens-laget aldri ser tom streng (Postgres-FK ville krasje
      // ufint på "").
      const hasFrontIdField = Object.prototype.hasOwnProperty.call(body, "frontId");
      const incomingFrontId = hasFrontIdField
        ? (body.frontId === null || body.frontId === "" ? null : String(body.frontId))
        : undefined;
      if (incomingFrontId !== undefined && incomingFrontId !== null) {
        if (!(await frontIdExists(incomingFrontId))) {
          res.status(400).json({ error: "Ugyldig frontId" });
          return;
        }
      }
      // Bygg en normalisert payload til storage så vi unngår at "" (eller
      // andre rare verdier) når frem til Drizzle.
      const persistBody: Record<string, unknown> = { ...body };
      if (hasFrontIdField) {
        persistBody.frontId = incomingFrontId; // null eller validert id
      }

      // Hent gjeldende rad så vi kan diff'e front-bytte for audit-loggen.
      // Task #2404 — vi trenger også eksisterende rad for å oppdage
      // status-overgang til "paused" og varsle andre admin-økter.
      const hasStatusField = Object.prototype.hasOwnProperty.call(body, "status");
      const needsExisting = hasFrontIdField || hasStatusField;
      const existing = needsExisting ? await storage.getAdCampaign(id) : null;

      const updated = await storage.updateAdCampaign(id, persistBody as Partial<typeof persistBody>);
      if (!updated) {
        res.status(404).json({ error: "Kampanje ikke funnet" });
        return;
      }

      // Task #1086 — Auto-re-push til kopier som har auto_repush=true.
      // Fire-and-forget; helper-en logger selv per-kopi-feil.
      import("../services/cross-front-auto-repush").then(({ autoRepushCampaign }) => {
        autoRepushCampaign(req, id).catch(e =>
          console.error("[CrossFrontAutoRepush] Auto-repush trigger failed:", e));
      }).catch(e => console.error("[CrossFrontAutoRepush] Import failed:", e));

      // Task #2404 — Sanntid-varsel når kampanjen blir pauset av en
      // annen admin. Vi varsler kun på faktisk overgang TIL "paused"
      // (ikke når den allerede var pauset), så vi unngår støy ved
      // andre PATCH-er som tilfeldigvis sender med status.
      if (
        hasStatusField &&
        existing &&
        existing.status !== "paused" &&
        (persistBody as { status?: unknown }).status === "paused"
      ) {
        import("../services/ad-campaign-collab-alerts").then(({ notifyOtherAdminsOfCampaignEvent }) => {
          notifyOtherAdminsOfCampaignEvent({
            req,
            kind: "paused",
            campaignId: id,
            campaignName: existing.name ?? "Kampanje",
            frontId: existing.frontId ?? null,
          }).catch((err) => console.error("[AdCampaignCollabAlerts] paused notify failed:", err));
        }).catch((err) => console.error("[AdCampaignCollabAlerts] import failed:", err));
      }

      // Audit: kun når front faktisk endrer seg. null↔null teller ikke som
      // bytte — vi sammenligner normaliserte verdier (undefined → null).
      if (hasFrontIdField && existing) {
        const fromId = existing.frontId ?? null;
        const toId = incomingFrontId ?? null;
        if (fromId !== toId) {
          await logAudit(req, "ad_campaign.front_changed", "ad_campaign", id, {
            fromFrontId: fromId,
            toFrontId: toId,
            campaignName: existing.name,
          });
        }
      }

      res.json(updated);
    } catch (error) {
      console.error("Failed to update ad campaign:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere kampanje" });
    }
  };

  app.put("/api/admin/ads/campaigns/:id", requireAdmin, updateAdCampaignHandler);
  app.patch("/api/admin/ads/campaigns/:id", requireAdmin, updateAdCampaignHandler);

  app.delete("/api/admin/ads/campaigns/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) return res.status(400).json({ error: "Ugyldig ID" });
      await storage.deleteAdCampaign(id);
      res.json({ success: true });
    } catch (error) {
      console.error("Failed to delete ad campaign:", error);
      res.status(500).json({ error: "Kunne ikke slette kampanje" });
    }
  });

  // Task #2388 — Dupliser kampanje. KampanjeHub UI poster hit.
  // Vi kopierer kampanje-feltene (uten id/createdAt/updatedAt/spend),
  // setter status til "draft" og legger "(kopi)" på navnet, og kopierer
  // alle creatives slik at den nye kampanjen er et komplett startpunkt.
  // Performance-snapshots, varianter og eksterne publiserings-IDer kopieres
  // IKKE — kopien skal være en frisk draft som kan endres og publiseres på
  // nytt uten å forstyrre den opprinnelige kampanjen sine annonse-IDer.
  // Atomicitet: hvis kopiering av creatives feiler ruller vi tilbake ved å
  // slette den nylig opprettede kampanjen så vi aldri lar en halvkopi ligge
  // igjen i DB. (Vi har ikke en multi-statement-tx via storage-laget, så vi
  // bruker compensating delete istedenfor en ekte Postgres-transaksjon.)
  app.post("/api/admin/ads/campaigns/:id/duplicate", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) return res.status(400).json({ error: "Ugyldig ID" });
      const original = await storage.getAdCampaign(id);
      if (!original) return res.status(404).json({ error: "Kampanje ikke funnet" });

      // Drop felter som hører til den opprinnelige raden eller som skal
      // nullstilles for kopien. `InsertAdCampaign` aksepterer overflødige
      // optional-felter (Drizzle ignorerer ukjente), så vi trenger ikke
      // matche schemaet 1:1 — bare unngå id/timestamps/spend som vil
      // konfliktere eller skjevdele KPI-er.
      const {
        id: _omitId,
        createdAt: _omitCreated,
        updatedAt: _omitUpdated,
        spend: _omitSpend,
        // shareToken har UNIQUE-constraint i ad_campaigns — kan aldri kopieres.
        // Sett til null så kopien kan generere ny token via /generate-share-token.
        shareToken: _omitShareToken,
        // Auto-repush-koblingen følger original-kampanjen og skal ikke arves
        // av en frisk draft (ellers vil kopien selv prøve å re-pushe seg
        // basert på original-kampanjens livssyklus).
        sourceCampaignId: _omitSourceCampaignId,
        autoRepush: _omitAutoRepush,
        autoRepushPaused: _omitAutoRepushPaused,
        lastAutoRepushedAt: _omitLastAutoRepushedAt,
        ...cloneable
      } = original;
      void _omitId; void _omitCreated; void _omitUpdated; void _omitSpend;
      void _omitShareToken; void _omitSourceCampaignId;
      void _omitAutoRepush; void _omitAutoRepushPaused; void _omitLastAutoRepushedAt;

      const copyName = `${original.name ?? "Kampanje"} (kopi)`;
      const draft: InsertAdCampaign = {
        ...(cloneable as InsertAdCampaign),
        name: copyName,
        status: "draft",
        spend: 0,
        shareToken: null,
        sourceCampaignId: null,
        autoRepush: false,
        autoRepushPaused: false,
        lastAutoRepushedAt: null,
      };

      const newCampaign = await storage.createAdCampaign(draft);

      // Kopier creatives, ad-sets, landingssider og creative-varianter — uten
      // eksterne publiserings-IDer / status og uten performance-snapshots, slik
      // at kopien må re-publiseres for å få nye Meta/Google/TikTok-annonse-IDer.
      // Hvis noe feiler, slett kampanjen og returner 500 (ikke etterlat en
      // halvkopi som ser ut som en "vellykket" duplisering).
      // Task #2405 — varianter refererer creativeId / adSetId / landingPageId,
      // så vi må kopiere i riktig rekkefølge (creatives, ad-sets, lp først) og
      // mappe gamle → nye IDer før vi kopierer variantene.
      let copiedCreatives = 0;
      let copiedAdSets = 0;
      let copiedLandingPages = 0;
      let copiedVariants = 0;
      try {
        const creativeIdMap = new Map<string, string>();
        const creatives = await storage.getAdCreativesByCampaign(id);
        for (const c of creatives) {
          const {
            id: _cId,
            campaignId: _cCampaign,
            createdAt: _cCreated,
            updatedAt: _cUpdated,
            externalAdId: _cExtId,
            externalCampaignId: _cExtCamp,
            externalAdSetId: _cExtSet,
            publishStatus: _cPubStatus,
            publishedAt: _cPubAt,
            reviewStatus: _cReviewStatus,
            reviewFeedback: _cReviewFeedback,
            ...creativeData
          } = c as AdCreativeWithPublishMeta;
          void _cId; void _cCampaign; void _cCreated; void _cUpdated;
          void _cExtId; void _cExtCamp; void _cExtSet;
          void _cPubStatus; void _cPubAt; void _cReviewStatus; void _cReviewFeedback;
          const newCreative = await storage.createAdCreative({
            ...(creativeData as InsertAdCreative),
            campaignId: newCampaign.id,
            publishStatus: "draft",
          });
          creativeIdMap.set(c.id, newCreative.id);
          copiedCreatives += 1;
        }

        const adSetIdMap = new Map<string, string>();
        const adSetsForCampaign = await storage.getAdSetsByCampaign(id);
        for (const s of adSetsForCampaign) {
          const {
            id: _sId,
            campaignId: _sCampaign,
            createdAt: _sCreated,
            updatedAt: _sUpdated,
            ...adSetData
          } = s;
          void _sId; void _sCampaign; void _sCreated; void _sUpdated;
          const newAdSet = await storage.createAdSet({
            ...(adSetData as InsertAdSet),
            campaignId: newCampaign.id,
          });
          adSetIdMap.set(s.id, newAdSet.id);
          copiedAdSets += 1;
        }

        const landingPageIdMap = new Map<string, string>();
        const landingPages = await storage.getCampaignLandingPages(id);
        for (const lp of landingPages) {
          const {
            id: _lpId,
            campaignId: _lpCampaign,
            createdAt: _lpCreated,
            ...lpData
          } = lp;
          void _lpId; void _lpCampaign; void _lpCreated;
          const newLp = await storage.createCampaignLandingPage({
            ...(lpData as InsertCampaignLandingPage),
            campaignId: newCampaign.id,
          });
          landingPageIdMap.set(lp.id, newLp.id);
          copiedLandingPages += 1;
        }

        const variants = await storage.getAdVariantsByCampaign(id);
        for (const v of variants) {
          const {
            id: _vId,
            creativeId: _vCreative,
            campaignId: _vCampaign,
            adSetId: _vAdSet,
            landingPageId: _vLp,
            createdAt: _vCreated,
            updatedAt: _vUpdated,
            impressions: _vImp,
            clicks: _vClicks,
            spend: _vSpend,
            conversions: _vConv,
            revenue: _vRev,
            cpa: _vCpa,
            roas: _vRoas,
            ctr: _vCtr,
            ...variantData
          } = v;
          void _vId; void _vCreative; void _vCampaign; void _vAdSet; void _vLp;
          void _vCreated; void _vUpdated;
          void _vImp; void _vClicks; void _vSpend; void _vConv; void _vRev;
          void _vCpa; void _vRoas; void _vCtr;
          const mappedCreativeId = creativeIdMap.get(v.creativeId);
          if (!mappedCreativeId) {
            // Variant peker på en creative som ikke tilhører denne kampanjen
            // (skal ikke skje, men vi hopper heller over enn å feile hele
            // dupliseringen på en datainkonsistens).
            console.warn(`[duplicate] Skipper variant ${v.id} — creative ${v.creativeId} ikke i kampanje-mappingen`);
            continue;
          }
          await storage.createAdVariant({
            ...(variantData as InsertAdCreativeVariant),
            creativeId: mappedCreativeId,
            campaignId: newCampaign.id,
            adSetId: v.adSetId ? adSetIdMap.get(v.adSetId) ?? null : null,
            landingPageId: v.landingPageId ? landingPageIdMap.get(v.landingPageId) ?? null : null,
            impressions: 0,
            clicks: 0,
            spend: 0,
            conversions: 0,
            revenue: 0,
            cpa: 0,
            roas: "0",
            ctr: "0",
          });
          copiedVariants += 1;
        }
      } catch (childErr) {
        console.error("Failed to copy children during duplicate, rolling back campaign:", childErr);
        try {
          await storage.deleteAdCampaign(newCampaign.id);
        } catch (rollbackErr) {
          console.error("Rollback of duplicated campaign failed:", rollbackErr);
        }
        return res.status(500).json({ error: "Kunne ikke duplisere kampanje (barn-objekter feilet)" });
      }

      await logAudit(req, "ad_campaign.duplicated", "ad_campaign", newCampaign.id, {
        sourceCampaignId: id,
        sourceName: original.name,
        copyName,
        copiedCreatives,
        copiedAdSets,
        copiedLandingPages,
        copiedVariants,
      });

      // Task #2404 — Varsle andre admin-økter som har original-kampanjen
      // åpen om at den nettopp ble duplisert. Fire-and-forget.
      import("../services/ad-campaign-collab-alerts").then(({ notifyOtherAdminsOfCampaignEvent }) => {
        notifyOtherAdminsOfCampaignEvent({
          req,
          kind: "duplicated",
          campaignId: id,
          campaignName: original.name ?? "Kampanje",
          frontId: original.frontId ?? null,
          duplicateCampaignId: newCampaign.id,
        }).catch((err) => console.error("[AdCampaignCollabAlerts] duplicated notify failed:", err));
      }).catch((err) => console.error("[AdCampaignCollabAlerts] import failed:", err));

      res.status(201).json(newCampaign);
    } catch (error) {
      console.error("Failed to duplicate ad campaign:", error);
      res.status(500).json({ error: "Kunne ikke duplisere kampanje" });
    }
  });

  app.get("/api/admin/ads/creatives", requireAdmin, async (req, res) => {
    try {
      const { campaignId } = req.query;
      if (campaignId && typeof campaignId === "string") {
        const creatives = await storage.getAdCreativesByCampaign(campaignId);
        return res.json(creatives);
      }
      const creatives = await storage.getAdCreatives();
      res.json(creatives);
    } catch (error) {
      console.error("Failed to get ad creatives:", error);
      res.status(500).json({ error: "Kunne ikke hente kreativ" });
    }
  });

  app.post("/api/admin/ads/creatives", requireAdmin, async (req, res) => {
    try {
      const parsed = insertAdCreativeSchema.parse(req.body);
      const creative = await storage.createAdCreative(parsed);
      res.status(201).json(creative);
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to create ad creative:", error);
      res.status(500).json({ error: "Kunne ikke opprette kreativ" });
    }
  });

  app.get("/api/admin/ads/creatives/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) return res.status(400).json({ error: "Ugyldig ID" });
      const creative = await storage.getAdCreative(id);
      if (!creative) return res.status(404).json({ error: "Kreativ ikke funnet" });
      res.json(creative);
    } catch (error) {
      console.error("Failed to get ad creative:", error);
      res.status(500).json({ error: "Kunne ikke hente kreativ" });
    }
  });

  app.put("/api/admin/ads/creatives/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) return res.status(400).json({ error: "Ugyldig ID" });
      const updated = await storage.updateAdCreative(id, req.body);
      if (!updated) return res.status(404).json({ error: "Kreativ ikke funnet" });
      res.json(updated);
    } catch (error) {
      console.error("Failed to update ad creative:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere kreativ" });
    }
  });

  app.delete("/api/admin/ads/creatives/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) return res.status(400).json({ error: "Ugyldig ID" });
      await storage.deleteAdCreative(id);
      res.json({ success: true });
    } catch (error) {
      console.error("Failed to delete ad creative:", error);
      res.status(500).json({ error: "Kunne ikke slette kreativ" });
    }
  });

  // Task #2113 — Utgående publisering av en intern kreativ til Meta /
  // Google Ads. Endepunktet validerer plattform-koblingen, kaller riktig
  // adapter, lagrer ekstern-id på kreativen og audit-logger handlingen.
  // Idempotens: dobbel-publisering av samme kreativ til samme plattform
  // + ekstern kampanje innen 60 sekunder blokkeres med 409 så et
  // dobbeltklikk ikke skaper to like annonser i Ads Manager.
  app.post("/api/admin/ads/creatives/:id/publish", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) return res.status(400).json({ error: "Ugyldig ID" });

      const schema = z.object({
        platform: z.enum(["meta", "google", "facebook", "instagram", "tiktok"]),
        externalCampaignId: z.string().min(1, "Ekstern kampanje-ID er påkrevd"),
        externalAdsetId: z.string().optional().nullable(),
        variantId: z.string().optional().nullable(),
      });
      const params = schema.parse(req.body);

      const creative = await storage.getAdCreative(id);
      if (!creative) return res.status(404).json({ error: "Kreativ ikke funnet" });
      const campaign = await storage.getAdCampaign(creative.campaignId);
      if (!campaign) return res.status(404).json({ error: "Kampanje ikke funnet" });

      // Idempotens-sjekk: hvis vi allerede har publisert denne kreativen
      // til samme plattform + eksterne kampanje innen 60 s, blokker. Vi
      // tillater re-publisering etter vinduet (redaktør kan bytte ut en
      // pauset annonse med en oppdatert variant uten å vente).
      const platformKey = params.platform === "facebook" || params.platform === "instagram"
        ? "meta"
        : params.platform;
      if (
        creative.externalAdId &&
        creative.externalPlatform === platformKey &&
        creative.externalCampaignId === params.externalCampaignId &&
        creative.publishedAt &&
        Date.now() - new Date(creative.publishedAt).getTime() < 60_000
      ) {
        await logAudit(req, "ad_creative.publish_blocked_duplicate", "ad_creative", id, {
          platform: platformKey,
          externalCampaignId: params.externalCampaignId,
          existingExternalAdId: creative.externalAdId,
        });
        return res.status(409).json({
          error: "Kreativen ble nettopp publisert til samme kampanje. Vent 60 sekunder før du publiserer på nytt.",
          externalAdId: creative.externalAdId,
        });
      }

      let variant = null;
      if (params.variantId) {
        variant = await storage.getAdVariant(params.variantId);
        if (variant && variant.creativeId !== id) {
          return res.status(400).json({ error: "Variant tilhører ikke denne kreativen" });
        }
      }
      if (!variant) {
        const variants = await storage.getAdVariantsByCreative(id);
        variant = variants.find(v => v.status === "active") || variants[0] || null;
      }

      const { getAdPublisher, AdPublishError } = await import("../services/ad-platforms");
      const publisher = getAdPublisher(params.platform);

      try {
        const result = await publisher.publish({
          creative,
          campaign,
          variant: variant ?? undefined,
          externalCampaignId: params.externalCampaignId,
          externalAdsetId: params.externalAdsetId ?? undefined,
        });

        const updated = await storage.updateAdCreative(id, {
          externalPlatform: platformKey,
          externalAdId: result.externalAdId,
          externalCampaignId: result.externalCampaignId,
          publishedAt: new Date(),
          publishedBy: req.session?.userId || "unknown",
          publishStatus: "published",
          publishError: null,
        });

        await logAudit(req, "ad_creative.published", "ad_creative", id, {
          platform: platformKey,
          externalCampaignId: result.externalCampaignId,
          externalAdId: result.externalAdId,
          variantId: variant?.id ?? null,
          status: result.status,
        });

        return res.status(201).json({
          success: true,
          externalAdId: result.externalAdId,
          externalCampaignId: result.externalCampaignId,
          externalUrl: result.externalUrl ?? null,
          status: result.status,
          creative: updated,
        });
      } catch (publishErr: unknown) {
        const isAdErr = publishErr instanceof AdPublishError;
        const userMessage = isAdErr
          ? publishErr.userMessage
          : (publishErr instanceof Error ? publishErr.message : "Publisering feilet");

        await storage.updateAdCreative(id, {
          publishStatus: "failed",
          publishError: userMessage.slice(0, 500),
        });

        await logAudit(req, "ad_creative.publish_failed", "ad_creative", id, {
          platform: platformKey,
          externalCampaignId: params.externalCampaignId,
          variantId: variant?.id ?? null,
          errorCode: isAdErr ? publishErr.code : "unknown",
          errorMessage: userMessage,
        });

        console.error("[ads.publish] Publishing failed", {
          creativeId: id,
          platform: platformKey,
          code: isAdErr ? publishErr.code : "unknown",
          error: isAdErr ? publishErr.platformError : (publishErr instanceof Error ? publishErr.message : String(publishErr)),
        });

        const status = isAdErr && publishErr.code === "missing_connection" ? 412
                     : isAdErr && publishErr.code === "missing_config" ? 412
                     : isAdErr && publishErr.code === "invalid_input" ? 400
                     : isAdErr && publishErr.code === "platform_unsupported" ? 400
                     : 502;
        return res.status(status).json({
          error: userMessage,
          code: isAdErr ? publishErr.code : "unknown",
        });
      }
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to publish ad creative:", error);
      res.status(500).json({ error: "Kunne ikke publisere kreativ" });
    }
  });

  // Task #2125 — Pause / resume en allerede publisert annonse direkte fra
  // admin uten å gå om Ads Manager. Krever at kreativen har `externalAdId`
  // + `externalPlatform` (settes av publish-routen). Audit-logger handlingen
  // og oppdaterer `publishStatus` til "paused"/"published" så UI-pillen
  // reflekterer ny tilstand umiddelbart. Plattform-feilmeldinger fra
  // adapteren er allerede norske.
  const changePublishedAdStatus = async (
    req: import("express").Request,
    res: import("express").Response,
    action: "pause" | "resume",
  ): Promise<void> => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) {
        res.status(400).json({ error: "Ugyldig ID" });
        return;
      }
      const creative = await storage.getAdCreative(id);
      if (!creative) {
        res.status(404).json({ error: "Kreativ ikke funnet" });
        return;
      }
      if (!creative.externalAdId || !creative.externalPlatform) {
        res.status(400).json({
          error: "Kreativen er ikke publisert til en ekstern plattform ennå.",
          code: "not_published",
        });
        return;
      }

      const { getAdPublisher, AdPublishError } = await import("../services/ad-platforms");
      let publisher;
      try {
        publisher = getAdPublisher(creative.externalPlatform);
      } catch (err) {
        const isAdErr = err instanceof AdPublishError;
        res.status(400).json({
          error: isAdErr ? err.userMessage : "Plattformen støttes ikke.",
          code: isAdErr ? err.code : "platform_unsupported",
        });
        return;
      }

      try {
        const result = action === "pause"
          ? await publisher.pauseAd({ externalAdId: creative.externalAdId })
          : await publisher.resumeAd({ externalAdId: creative.externalAdId });

        const updated = await storage.updateAdCreative(id, {
          publishStatus: action === "pause" ? "paused" : "published",
          publishError: null,
        });

        await logAudit(
          req,
          action === "pause" ? "ad_creative.paused" : "ad_creative.resumed",
          "ad_creative",
          id,
          {
            platform: creative.externalPlatform,
            externalAdId: creative.externalAdId,
            externalCampaignId: creative.externalCampaignId,
            status: result.status,
          },
        );

        res.json({
          success: true,
          externalAdId: result.externalAdId,
          status: result.status,
          creative: updated,
        });
      } catch (changeErr: unknown) {
        const isAdErr = changeErr instanceof AdPublishError;
        const userMessage = isAdErr
          ? changeErr.userMessage
          : (changeErr instanceof Error ? changeErr.message : `${action === "pause" ? "Pause" : "Aktivering"} feilet`);

        await storage.updateAdCreative(id, {
          publishError: userMessage.slice(0, 500),
        });

        await logAudit(
          req,
          action === "pause" ? "ad_creative.pause_failed" : "ad_creative.resume_failed",
          "ad_creative",
          id,
          {
            platform: creative.externalPlatform,
            externalAdId: creative.externalAdId,
            errorCode: isAdErr ? changeErr.code : "unknown",
            errorMessage: userMessage,
          },
        );

        console.error(`[ads.${action}] Status change failed`, {
          creativeId: id,
          platform: creative.externalPlatform,
          code: isAdErr ? changeErr.code : "unknown",
          error: isAdErr ? changeErr.platformError : (changeErr instanceof Error ? changeErr.message : String(changeErr)),
        });

        const status = isAdErr && (changeErr.code === "missing_connection" || changeErr.code === "missing_config") ? 412
                     : isAdErr && changeErr.code === "invalid_input" ? 400
                     : isAdErr && changeErr.code === "platform_unsupported" ? 400
                     : 502;
        res.status(status).json({
          error: userMessage,
          code: isAdErr ? changeErr.code : "unknown",
        });
      }
    } catch (error) {
      console.error(`Failed to ${action} ad creative:`, error);
      res.status(500).json({ error: action === "pause" ? "Kunne ikke pause kreativ" : "Kunne ikke aktivere kreativ" });
    }
  };

  app.post("/api/admin/ads/creatives/:id/pause", requireAdmin, (req, res) => changePublishedAdStatus(req, res, "pause"));
  app.post("/api/admin/ads/creatives/:id/resume", requireAdmin, (req, res) => changePublishedAdStatus(req, res, "resume"));

  // Task #2131 — Manuell "Sjekk status nå" for én publisert kreativ.
  // Den periodiske sync'en (Task #2124) kjører hver 20. min; etter at en
  // redaktør sender inn en korrigert annonse vil de ofte se ny review-
  // status umiddelbart. Denne ad-hoc-pollen kaller `publisher.fetchAdStatus`
  // synkront, oppdaterer `publishStatus`/`publishError` med samme regler
  // som scheduler-jobben, og returnerer normalisert status til UI.
  //
  // Rate-limit: maks én manuell refresh per kreativ per 60s i prosess-
  // minne. Holder vi det i Map er det godt nok mot menneske-spam fra ett
  // admin-vindu — vi vil ikke skille per bruker, og vi vil ikke ramme
  // den periodiske jobben (den setter ikke `lastManualRefreshAt`).
  const MANUAL_REFRESH_COOLDOWN_MS = 60 * 1000;
  const lastManualRefreshAt = new Map<string, number>();

  app.post("/api/admin/ads/creatives/:id/refresh-status", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) return res.status(400).json({ error: "Ugyldig ID" });

      const creative = await storage.getAdCreative(id);
      if (!creative) return res.status(404).json({ error: "Kreativ ikke funnet" });
      if (!creative.externalAdId || !creative.externalPlatform) {
        return res.status(400).json({
          error: "Kreativen er ikke publisert til en ekstern plattform ennå.",
          code: "not_published",
        });
      }

      const now = Date.now();
      const last = lastManualRefreshAt.get(id) ?? 0;
      const sinceLast = now - last;
      if (sinceLast < MANUAL_REFRESH_COOLDOWN_MS) {
        const retryAfter = Math.ceil((MANUAL_REFRESH_COOLDOWN_MS - sinceLast) / 1000);
        res.setHeader("Retry-After", String(retryAfter));
        return res.status(429).json({
          error: `Vent ${retryAfter} sek før du sjekker status på nytt.`,
          code: "rate_limited",
          retryAfter,
        });
      }
      // Reserver slot'en før det eksterne kallet — slik at parallelle
      // requester ikke begge slipper gjennom mens Meta/Google er trege.
      lastManualRefreshAt.set(id, now);

      const { getAdPublisher, AdPublishError } = await import("../services/ad-platforms");
      let publisher;
      try {
        publisher = getAdPublisher(creative.externalPlatform);
      } catch (err) {
        const isAdErr = err instanceof AdPublishError;
        return res.status(400).json({
          error: isAdErr ? err.userMessage : "Plattformen støttes ikke.",
          code: isAdErr ? err.code : "platform_unsupported",
        });
      }

      try {
        const status = await publisher.fetchAdStatus(creative.externalAdId);
        const prev = creative.publishStatus;
        const changed = prev !== status.status;

        if (changed) {
          const isRejected = status.status === "rejected";
          // Samme regel som scheduler-jobben: lagre review-feedback ved
          // overgang til rejected, nullstill stale rejection-melding når
          // vi går ut av rejected.
          const nextError = isRejected
            ? (status.reviewMessage ?? "Avvist av plattformens review uten ytterligere forklaring.").slice(0, 500)
            : (prev === "rejected" ? null : creative.publishError);

          await storage.updateAdCreative(id, {
            publishStatus: status.status,
            publishError: nextError,
          });

          await logAudit(req, "ad_creative.refresh_status", "ad_creative", id, {
            platform: creative.externalPlatform,
            externalAdId: creative.externalAdId,
            previousStatus: prev,
            nextStatus: status.status,
            rawStatus: status.rawStatus ?? null,
            reviewMessage: status.reviewMessage ?? null,
            trigger: "manual",
          });
        }

        return res.json({
          success: true,
          changed,
          status: status.status,
          previousStatus: prev,
          rawStatus: status.rawStatus ?? null,
          reviewMessage: status.reviewMessage ?? null,
        });
      } catch (err) {
        const isAdErr = err instanceof AdPublishError;
        const userMessage = isAdErr
          ? err.userMessage
          : (err instanceof Error ? err.message : "Kunne ikke hente status");
        console.error("[ads.refresh-status] failed", {
          creativeId: id,
          platform: creative.externalPlatform,
          code: isAdErr ? err.code : "unknown",
          error: isAdErr ? err.platformError : (err instanceof Error ? err.message : String(err)),
        });
        const status = isAdErr && (err.code === "missing_connection" || err.code === "missing_config") ? 412
                     : isAdErr && err.code === "invalid_input" ? 400
                     : isAdErr && err.code === "platform_unsupported" ? 400
                     : 502;
        return res.status(status).json({
          error: userMessage,
          code: isAdErr ? err.code : "unknown",
        });
      }
    } catch (error) {
      console.error("Failed to refresh ad creative status:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere status" });
    }
  });

  // Task #2130 — Review-historikk for én kreativ. Henter alle status-
  // overganger som `ad-publish-status-sync`-jobben har audit-logget
  // (`action LIKE 'ad_creative.review_%'`) slik at admin kan se hele
  // tidslinjen i en popover på status-pillen i Annonser-grid'et uten
  // å åpne den fullstendige audit-loggen.
  app.get("/api/admin/ads/creatives/:id/review-history", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) return res.status(400).json({ error: "Ugyldig ID" });
      const rows = await db
        .select({
          id: auditLogs.id,
          action: auditLogs.action,
          details: auditLogs.details,
          adminUser: auditLogs.adminUser,
          createdAt: auditLogs.createdAt,
        })
        .from(auditLogs)
        .where(
          and(
            eq(auditLogs.entityType, "ad_creative"),
            eq(auditLogs.entityId, id),
            like(auditLogs.action, "ad_creative.review_%"),
          ),
        )
        .orderBy(desc(auditLogs.createdAt))
        .limit(100);

      const items = rows.map((r) => {
        const d = (r.details ?? {}) as Record<string, unknown>;
        return {
          id: r.id,
          at: (r.createdAt ?? new Date()).toISOString(),
          action: r.action,
          previousStatus: typeof d.previousStatus === "string" ? d.previousStatus : null,
          nextStatus: typeof d.nextStatus === "string" ? d.nextStatus : null,
          rawStatus: typeof d.rawStatus === "string" ? d.rawStatus : null,
          reviewMessage: typeof d.reviewMessage === "string" ? d.reviewMessage : null,
          platform: typeof d.platform === "string" ? d.platform : null,
          adminUser: r.adminUser ?? null,
        };
      });

      res.json({ creativeId: id, items });
    } catch (error) {
      console.error("Failed to get ad review history:", error);
      res.status(500).json({ error: "Kunne ikke hente review-historikk" });
    }
  });

  app.get("/api/admin/ads/variants", requireAdmin, async (req, res) => {
    try {
      const { creativeId, campaignId } = req.query;
      if (campaignId && typeof campaignId === "string") {
        const variants = await storage.getAdVariantsByCampaign(campaignId);
        return res.json(variants);
      }
      if (creativeId && typeof creativeId === "string") {
        const variants = await storage.getAdVariantsByCreative(creativeId);
        return res.json(variants);
      }
      const variants = await storage.getAdVariants();
      res.json(variants);
    } catch (error) {
      console.error("Failed to get ad variants:", error);
      res.status(500).json({ error: "Kunne ikke hente varianter" });
    }
  });

  app.post("/api/admin/ads/variants", requireAdmin, async (req, res) => {
    try {
      const tempId = crypto.randomBytes(4).toString("hex");
      const utmContent = req.body.utmContent || generateUtmContent(tempId);

      let creativeId = req.body.creativeId;
      const creative = creativeId ? await storage.getAdCreative(creativeId) : null;
      let campaign = creative ? await storage.getAdCampaign(creative.campaignId) : null;

      if (!campaign && req.body.campaignId) {
        campaign = await storage.getAdCampaign(req.body.campaignId);
      }

      if (!creativeId && req.body.campaignId) {
        const autoCreative = await storage.createAdCreative({
          campaignId: req.body.campaignId,
          name: req.body.headline || `Variant ${req.body.variantLabel || "A"}`,
          headline: req.body.headline || null,
          primaryText: req.body.primaryText || null,
          description: req.body.description || null,
          callToAction: req.body.callToAction || "SHOP_NOW",
          imageUrl: req.body.imageUrl || null,
          imagePath: null,
          landingPageUrl: req.body.landingPageUrl || "https://betakaroten.plus",
          aiGenerated: false,
          generationContext: null,
          copyFramework: null,
          status: "active",
        });
        creativeId = autoCreative.id;
      }

      const campaignName = req.body.utmCampaign || campaign?.name || "campaign";
      const platform = campaign?.platform || req.body.platform || "custom";
      const baseUrl = req.body.landingPageUrl || creative?.landingPageUrl || "https://betakaroten.plus";
      const utmId = req.body.utmId || "";
      const trackingUrl = buildUtmUrl(baseUrl, platform, utmId, utmContent, campaignName);

      const data = {
        ...req.body,
        creativeId: creativeId || "",
        utmContent,
        trackingUrl,
        campaignId: req.body.campaignId || creative?.campaignId || "",
      };

      const parsed = insertAdCreativeVariantSchema.parse(data);
      const variant = await storage.createAdVariant(parsed);
      res.status(201).json(variant);
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to create ad variant:", error);
      res.status(500).json({ error: "Kunne ikke opprette variant" });
    }
  });

  app.get("/api/admin/ads/variants/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) return res.status(400).json({ error: "Ugyldig ID" });
      const variant = await storage.getAdVariant(id);
      if (!variant) return res.status(404).json({ error: "Variant ikke funnet" });
      res.json(variant);
    } catch (error) {
      console.error("Failed to get ad variant:", error);
      res.status(500).json({ error: "Kunne ikke hente variant" });
    }
  });

  app.put("/api/admin/ads/variants/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) return res.status(400).json({ error: "Ugyldig ID" });
      const updated = await storage.updateAdVariant(id, req.body);
      if (!updated) return res.status(404).json({ error: "Variant ikke funnet" });
      res.json(updated);
    } catch (error) {
      console.error("Failed to update ad variant:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere variant" });
    }
  });

  app.delete("/api/admin/ads/variants/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) return res.status(400).json({ error: "Ugyldig ID" });
      await storage.deleteAdVariant(id);
      res.json({ success: true });
    } catch (error) {
      console.error("Failed to delete ad variant:", error);
      res.status(500).json({ error: "Kunne ikke slette variant" });
    }
  });

  app.get("/api/admin/ads/funnel-stats", requireAdmin, async (req, res) => {
    try {
      const { from, to } = req.query;
      const fromDate = from && typeof from === "string" ? new Date(from) : null;
      const toDate = to && typeof to === "string" ? new Date(to + "T23:59:59.999Z") : null;
      const result = await computeFunnelStats(fromDate, toDate);
      res.json(result);
    } catch (error) {
      console.error("Failed to get funnel stats:", error);
      res.status(500).json({ error: "Kunne ikke hente funnel-statistikk" });
    }
  });

  app.get("/api/admin/ads/variants/:id/performance", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) return res.status(400).json({ error: "Ugyldig ID" });
      const days = req.query.days ? parseInt(req.query.days as string) : 30;
      const snapshots = await storage.getVariantPerformanceHistory(id, days);
      res.json(snapshots);
    } catch (error) {
      console.error("Failed to get variant performance:", error);
      res.status(500).json({ error: "Kunne ikke hente ytelsesdata" });
    }
  });

  app.post("/api/admin/ads/generate-copy", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        campaignObjective: z.string().min(1),
        productInfo: z.string().optional(),
        targetAudience: z.string().optional(),
        copyFramework: z.string().min(1),
        numVariants: z.number().int().min(2).max(6),
        tone: z.string().optional(),
        articleContext: z.string().optional(),
      });
      const params = schema.parse(req.body);
      const knowledgeBaseContext = await buildKnowledgeBaseContext();
      const variants = await generateAdCopy({ ...params, knowledgeBaseContext });
      res.json({ variants });
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to generate ad copy:", error);
      res.status(500).json({ error: "Kunne ikke generere annonsetekster" });
    }
  });

  app.post("/api/admin/ads/generate-targeting", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        campaignObjective: z.string().min(1),
        productInfo: z.string().optional(),
        existingAudiences: z.array(z.string()).optional(),
      });
      const params = schema.parse(req.body);
      const suggestions = await generateTargetingSuggestions(params.campaignObjective, params.productInfo, params.existingAudiences);
      res.json({ suggestions });
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to generate targeting suggestions:", error);
      res.status(500).json({ error: "Kunne ikke generere målgruppeforslag" });
    }
  });

  app.post("/api/admin/ads/analyze-performance", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({ variantIds: z.array(z.string()).min(1).max(20) });
      const { variantIds } = schema.parse(req.body);
      const validVariants = await buildVariantPerformanceData(variantIds);
      if (validVariants.length === 0) {
        return res.status(404).json({ error: "Ingen gyldige varianter funnet" });
      }
      const analysis = await analyzeAdPerformance(validVariants);
      res.json(analysis);
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to analyze ad performance:", error);
      res.status(500).json({ error: "Kunne ikke analysere ytelse" });
    }
  });

  app.post("/api/admin/ads/upload-image", requireAdmin, async (_req, res) => {
    try {
      const { ObjectStorageService } = await import("../replit_integrations/object_storage/objectStorage");
      const objectStorageService = new ObjectStorageService();
      const uploadURL = await objectStorageService.getObjectEntityUploadURL();
      const objectPath = objectStorageService.normalizeObjectEntityPath(uploadURL);
      res.json({ uploadURL, objectPath, imageUrl: `/objects/${objectPath}`, imagePath: objectPath });
    } catch (error) {
      console.error("Failed to generate upload URL:", error);
      res.status(500).json({ error: "Kunne ikke generere opplastings-URL" });
    }
  });

  app.get("/api/admin/ads/knowledge-base", requireAdmin, async (_req, res) => {
    try {
      const knowledgeBase = await storage.getAdKnowledgeBase();
      res.json(knowledgeBase);
    } catch (error) {
      console.error("Failed to get ad knowledge base:", error);
      res.status(500).json({ error: "Kunne ikke hente kunnskapsbase" });
    }
  });

  app.post("/api/admin/ads/sync-performance", requireAdmin, async (_req, res) => {
    try {
      const result = await syncPerformanceData();
      res.json({ success: true, ...result });
    } catch (error) {
      console.error("Failed to sync ad performance:", error);
      res.status(500).json({ error: "Kunne ikke synkronisere ytelsesdata" });
    }
  });

  app.post("/api/admin/ads/chat", requireAdmin, async (req, res) => {
    try {
      const { messages, formState } = req.body;
      if (!messages || !Array.isArray(messages)) {
        return res.status(400).json({ error: "messages array required" });
      }
      const knowledgeBaseContext = await buildChatKnowledgeBaseContext();
      const result = await chatWithAdBuilder(messages, formState || {}, knowledgeBaseContext || undefined);
      res.json(result);
    } catch (error) {
      console.error("Failed to chat with ad builder:", error);
      res.status(500).json({ error: "AI-chat feilet" });
    }
  });

  app.post("/api/admin/ads/builder/save", requireAdmin, async (req, res) => {
    try {
      const { editingCampaignId, campaign: campaignData, targeting, variants, copyFramework, tone } = req.body;
      if (!campaignData?.name) {
        return res.status(400).json({ error: "Kampanjenavn er påkrevd" });
      }
      if (!variants || variants.length === 0) {
        return res.status(400).json({ error: "Minst én variant er påkrevd" });
      }
      const result = await saveBuilderCampaign({
        editingCampaignId,
        campaignData,
        targeting,
        variants,
        copyFramework,
        tone,
        // Task #726 — arve front fra request-konteksten.
        frontId: req.front?.front?.id ?? null,
      });
      if (!result) {
        return res.status(404).json({ error: "Kampanje ikke funnet" });
      }
      res.status(201).json(result);
    } catch (error: any) {
      console.error("Failed to save ad builder:", error);
      res.status(500).json({ error: "Kunne ikke lagre kampanje" });
    }
  });

  app.post("/api/admin/ads/ab-test/match-external", requireAdmin, async (_req, res) => {
    try {
      const result = await matchExternalAds();
      res.json(result);
    } catch (error: any) {
      console.error("A/B test match error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/admin/ads/ab-test/check-significance", requireAdmin, async (req, res) => {
    try {
      const { creativeId } = req.body;
      if (!creativeId) return res.status(400).json({ error: "creativeId kreves" });
      const result = await checkSignificance(creativeId);
      res.json(result);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/admin/ads/generate-angles", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        productContext: z.string().min(1),
        targetAudience: z.string().min(1),
        seasonOrSituation: z.string().optional(),
        campaignGoal: z.string().min(1),
      });
      const params = schema.parse(req.body);
      const angles = await generateAdAngles(params);
      res.json({ angles });
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to generate ad angles:", error);
      res.status(500).json({ error: "Kunne ikke generere vinklinger" });
    }
  });

  app.post("/api/admin/ads/generate-image", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        angleType: z.string().optional(),
        hook: z.string().optional(),
        imageStyle: z.enum(["product", "lifestyle", "minimalist", "ugc"]),
        imageFormat: z.enum(["horizontal", "square", "vertical"]),
        campaignGoal: z.string().optional(),
      });
      const params = schema.parse(req.body);
      const result = await generateAdImage(params);
      res.json(result);
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to generate ad image:", error);
      res.status(500).json({ error: "Kunne ikke generere bilde" });
    }
  });

  app.post("/api/admin/ads/generate-copy-platform", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        campaignObjective: z.string().min(1),
        platform: z.enum(["vg_native", "facebook", "google_display", "tiktok", "instagram"]),
        copyFramework: z.string().min(1),
        numVariants: z.number().int().min(1).max(5).default(3),
        targetAudience: z.string().optional(),
        tone: z.string().optional(),
        angleContext: z.string().optional(),
      });
      const params = schema.parse(req.body);

      const knowledgeBase = await storage.getAdKnowledgeBase();
      let knowledgeBaseContext = "";
      if (knowledgeBase.topVariants.length > 0) {
        knowledgeBaseContext = `Topp-varianter:\n`;
        knowledgeBase.topVariants.slice(0, 3).forEach((v: any) => {
          knowledgeBaseContext += `- "${v.headline}" (CPA ${v.cpa || 0} kr)\n`;
        });
      }

      const variants = await generateAdCopy({
        campaignObjective: params.campaignObjective,
        platform: params.platform,
        copyFramework: params.copyFramework,
        numVariants: params.numVariants,
        targetAudience: params.targetAudience,
        tone: params.tone,
        angleContext: params.angleContext,
        knowledgeBaseContext,
      });
      res.json({ variants, platform: params.platform });
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to generate platform copy:", error);
      res.status(500).json({ error: "Kunne ikke generere plattformkopi" });
    }
  });

  const TRANSPARENT_GIF = Buffer.from(
    "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
    "base64"
  );

  app.get("/api/pixel/:variantId.gif", async (req, res) => {
    res.set({
      "Content-Type": "image/gif",
      "Cache-Control": "no-store, no-cache, must-revalidate, private",
      "Pragma": "no-cache",
      "Expires": "0",
    });
    res.send(TRANSPARENT_GIF);

    const { variantId } = req.params;
    try {
      const variant = await storage.getAdVariant(variantId);
      if (variant) {
        await storage.createImpressionEvent({
          variantId,
          campaignId: variant.campaignId,
          utmId: variant.utmId || null,
          utmContent: variant.utmContent || null,
          ipAddress: (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() || req.ip || null,
          userAgent: req.headers["user-agent"] || null,
          referer: req.headers["referer"] || null,
        });
        await storage.updateAdVariant(variantId, {
          impressions: (variant.impressions || 0) + 1,
        });
      }
    } catch (err) {
      console.error("[Pixel] Failed to log impression:", err);
    }
  });

  app.post("/api/admin/ads/campaigns/:id/generate-share-token", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) return res.status(400).json({ error: "Ugyldig ID" });
      const token = crypto.randomBytes(24).toString("hex");
      const updated = await storage.updateAdCampaignShareToken(id, token);
      if (!updated) return res.status(404).json({ error: "Kampanje ikke funnet" });
      res.json({ shareToken: token });
    } catch (error) {
      console.error("Failed to generate share token:", error);
      res.status(500).json({ error: "Kunne ikke generere delelenke" });
    }
  });

  const rapportCache = new Map<string, { data: RapportResponseData; cachedAt: number }>();
  const RAPPORT_CACHE_TTL = 5 * 60 * 1000;

  app.get("/api/rapport/:token", async (req, res) => {
    try {
      const { token } = req.params;
      const cached = rapportCache.get(token);
      if (cached && Date.now() - cached.cachedAt < RAPPORT_CACHE_TTL) {
        return res.json(cached.data);
      }
      const data = await buildRapportData(token);
      if (!data) return res.status(404).json({ error: "Rapport ikke funnet" });
      rapportCache.set(token, { data, cachedAt: Date.now() });
      res.json(data);
    } catch (error) {
      console.error("Failed to get rapport:", error);
      res.status(500).json({ error: "Kunne ikke hente rapport" });
    }
  });

  app.post("/api/admin/ads/quick-launch", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        description: z.string().min(3),
        platform: z.string().default("facebook"),
      });
      const { description, platform } = schema.parse(req.body);
      // Task #726 — arve front fra request-konteksten.
      const result = await quickLaunchCampaign(description, platform, req.front?.front?.id ?? null);
      res.status(201).json(result);
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed quick launch:", error);
      res.status(500).json({ error: "Kunne ikke opprette hurtigtest" });
    }
  });

  const aiPanelCache = new Map<string, { data: any; cachedAt: number }>();
  const AI_PANEL_CACHE_TTL = 15 * 60 * 1000;

  app.get("/api/admin/ads/ai-performance-panel", requireAdmin, async (_req, res) => {
    try {
      const cacheKey = "ai-panel";
      const cached = aiPanelCache.get(cacheKey);
      if (cached && Date.now() - cached.cachedAt < AI_PANEL_CACHE_TTL) {
        return res.json(cached.data);
      }
      const variantsData = await buildAiPerformancePanel();
      if (!Array.isArray(variantsData)) {
        return res.json(variantsData);
      }
      const analysis = await analyzeAdPerformance(variantsData);
      aiPanelCache.set(cacheKey, { data: analysis, cachedAt: Date.now() });
      res.json(analysis);
    } catch (error) {
      console.error("Failed to get AI performance panel:", error);
      res.status(500).json({ error: "Kunne ikke generere AI-sammendrag" });
    }
  });

  app.get("/api/admin/ads/alerts", requireAdmin, async (_req, res) => {
    try {
      const variants = await storage.getAdVariants();
      const campaigns = await storage.getAdCampaigns();
      res.json(computeAlerts(variants, campaigns));
    } catch (error) {
      console.error("Failed to get alerts:", error);
      res.status(500).json({ error: "Kunne ikke hente varsler" });
    }
  });

  app.post("/api/admin/ads/ab-test/next-iteration", requireAdmin, async (req, res) => {
    try {
      const { winnerVariantId } = req.body;
      if (!winnerVariantId) return res.status(400).json({ error: "winnerVariantId kreves" });
      const result = await generateNextIteration(winnerVariantId);
      if (!result) return res.status(404).json({ error: "Variant ikke funnet" });
      res.json(result);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  const csvUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      const allowed = [".csv", ".tsv", ".txt"];
      const ext = (file.originalname || "").toLowerCase().slice(file.originalname.lastIndexOf("."));
      if (allowed.includes(ext) || file.mimetype === "text/csv" || file.mimetype === "text/plain" || file.mimetype === "text/tab-separated-values") {
        cb(null, true);
      } else {
        cb(new Error("Ugyldig filtype. Kun CSV, TSV eller TXT er tillatt."));
      }
    },
  });

  app.post("/api/admin/ads/import-vg-csv", requireAdmin, (req, res, next) => {
    csvUpload.single("file")(req, res, (err: any) => {
      if (err) {
        if (err.code === "LIMIT_FILE_SIZE") {
          return res.status(400).json({ error: "Filen er for stor — maks 5 MB" });
        }
        return res.status(400).json({ error: err.message || "Feil ved opplasting" });
      }
      next();
    });
  }, async (req, res) => {
    try {
      const file = req.file;
      if (!file) {
        return res.status(400).json({ error: "Ingen fil lastet opp" });
      }

      let content = file.buffer.toString("utf-8").replace(/^\uFEFF/, "");
      if (content.includes("\ufffd")) {
        content = file.buffer.toString("latin1");
      }

      const parseResult = parseCsvCampaigns(content);
      if ("error" in parseResult) {
        return res.status(400).json({ error: parseResult.error });
      }
      if (parseResult.campaigns.length === 0) {
        return res.status(400).json({ error: "Ingen gyldige kampanjerader funnet i filen" });
      }

      const importResult = await importVgCsvData(parseResult.campaigns, file.originalname);
      res.json({
        success: true,
        ...importResult,
        detectedColumns: Object.keys(parseResult.colMap),
        campaigns: parseResult.campaigns,
      });
    } catch (error: any) {
      console.error("Failed to import VG CSV:", error);
      await storage.createAdmarketSyncLog({
        status: "failed",
        errorMessage: `CSV-import feilet: ${error.message}`,
      }).catch(() => {});
      res.status(500).json({ error: "Kunne ikke importere CSV: " + error.message });
    }
  });

  app.post("/api/admin/ads/sync-admarket", requireAdmin, async (_req, res) => {
    try {
      const result = await syncAdmarketData();
      if (!result.success) {
        return res.status(500).json({ success: false, error: result.error });
      }
      res.json(result);
    } catch (error: any) {
      console.error("Failed to sync admarket data:", error);
      await storage.createAdmarketSyncLog({
        status: "failed",
        errorMessage: error.message,
      }).catch(() => {});
      res.status(500).json({ error: "Kunne ikke synkronisere admarket-data: " + error.message });
    }
  });

  app.get("/api/admin/ads/admarket-sync-status", requireAdmin, async (_req, res) => {
    try {
      const latest = await storage.getLatestAdmarketSync();
      const history = await storage.getAdmarketSyncHistory(5);
      res.json({ latest, history });
    } catch (error) {
      console.error("Failed to get admarket sync status:", error);
      res.status(500).json({ error: "Kunne ikke hente synk-status" });
    }
  });

  app.get("/api/admin/ads/vg-performance", requireAdmin, async (req, res) => {
    try {
      const days = req.query.days ? parseInt(req.query.days as string) : 30;
      const snapshots = await storage.getPerformanceSnapshotsByPlatform("vg", days);
      const totalImpressions = snapshots.reduce((s, snap) => s + (snap.impressions || 0), 0);
      const totalClicks = snapshots.reduce((s, snap) => s + (snap.clicks || 0), 0);
      const totalSpend = snapshots.reduce((s, snap) => s + (snap.spend || 0), 0);
      const avgCtr = totalImpressions > 0 ? ((totalClicks / totalImpressions) * 100).toFixed(2) : "0";
      res.json({
        snapshots,
        summary: { totalImpressions, totalClicks, totalSpend, avgCtr, snapshotCount: snapshots.length },
      });
    } catch (error) {
      console.error("Failed to get VG performance:", error);
      res.status(500).json({ error: "Kunne ikke hente VG-ytelsesdata" });
    }
  });

  app.post("/api/admin/studio/remove-background", requireAdmin, async (req, res) => {
    try {
      const { imageUrl } = req.body;
      if (!imageUrl) return res.status(400).json({ error: "imageUrl er påkrevd" });
      const imageBuffer = await fetchImageBuffer(imageUrl, req);
      const outputBuffer = await aiEditImage(imageBuffer, "Remove the background completely, keep only the main subject with a transparent background. Maintain exact same quality and details of the subject.");
      const filename = `edited-nobg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.png`;
      const result = await saveToStorage(outputBuffer, filename);
      res.json(result);
    } catch (error) {
      console.error("Failed to remove background:", error);
      res.status(500).json({ error: "Bakgrunnsfjerning feilet" });
    }
  });

  app.post("/api/admin/studio/upscale", requireAdmin, async (req, res) => {
    try {
      const { imageUrl } = req.body;
      if (!imageUrl) return res.status(400).json({ error: "imageUrl er påkrevd" });
      const imageBuffer = await fetchImageBuffer(imageUrl, req);
      const outputBuffer = await aiEditImage(imageBuffer, "Enhance this image to the highest quality possible. Increase sharpness, clarity, and detail. Improve color accuracy and reduce any noise or artifacts. Keep the content exactly the same but make it look more professional and crisp.", { quality: "high" });
      const filename = `edited-upscale-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.png`;
      const result = await saveToStorage(outputBuffer, filename);
      res.json(result);
    } catch (error) {
      console.error("Failed to upscale image:", error);
      res.status(500).json({ error: "Kvalitetsøkning feilet" });
    }
  });

  app.post("/api/admin/studio/harmonize", requireAdmin, async (req, res) => {
    try {
      const { imageUrl } = req.body;
      if (!imageUrl) return res.status(400).json({ error: "imageUrl er påkrevd" });
      const imageBuffer = await fetchImageBuffer(imageUrl, req);
      const outputBuffer = await aiEditImage(imageBuffer, "Harmonize this image with a warm, golden luxury brand aesthetic. Apply subtle warm golden toning, enhance skin tones to look naturally sun-kissed, and ensure the overall color palette feels premium, warm, and cohesive. Maintain the original composition but make colors feel unified and brand-consistent with warm amber and gold undertones.", { quality: "high" });
      const filename = `edited-harmonized-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.png`;
      const result = await saveToStorage(outputBuffer, filename);
      res.json(result);
    } catch (error) {
      console.error("Failed to harmonize image:", error);
      res.status(500).json({ error: "Harmonisering feilet" });
    }
  });

  app.post("/api/admin/studio/save-edited-image", requireAdmin, async (req, res) => {
    try {
      const { imageBase64, filename: rawFilename, mimeType } = req.body;
      if (!imageBase64) return res.status(400).json({ error: "imageBase64 er påkrevd" });
      const base64Data = imageBase64.replace(/^data:image\/\w+;base64,/, "");
      const buffer = Buffer.from(base64Data, "base64");
      const ext = (mimeType || "image/png").includes("jpeg") || (mimeType || "").includes("jpg") ? "jpg" : "png";
      const contentType = ext === "jpg" ? "image/jpeg" : "image/png";
      const safeName = (rawFilename || "edited").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 50);
      const outputFilename = `edited-${safeName}-${Date.now()}.${ext}`;
      const result = await saveToStorage(buffer, outputFilename, contentType);
      res.json(result);
    } catch (error) {
      console.error("Failed to save edited image:", error);
      res.status(500).json({ error: "Lagring feilet" });
    }
  });

  app.post("/api/admin/studio/export-all-formats", requireAdmin, async (req, res) => {
    try {
      const { imageUrl } = req.body;
      if (!imageUrl) return res.status(400).json({ error: "imageUrl er påkrevd" });
      const imageBuffer = await fetchImageBuffer(imageUrl, req);
      const formats = await exportAllFormats(imageBuffer);
      res.json({ formats });
    } catch (error) {
      console.error("Failed to export all formats:", error);
      res.status(500).json({ error: "Eksport feilet" });
    }
  });

  app.get("/api/admin/performance-analytics/demographics", requireAdmin, async (req, res) => {
    try {
      const { fetchDemographicBreakdown } = await import("../services/performance-analytics-service");
      const data = await fetchDemographicBreakdown({
        campaignId: req.query.campaignId as string | undefined,
        platform: req.query.platform as string | undefined,
        startDate: req.query.startDate ? new Date(req.query.startDate as string) : undefined,
        endDate: req.query.endDate ? new Date(req.query.endDate as string) : undefined,
        dimension: req.query.dimension as string | undefined,
      });
      res.json(data);
    } catch (error) {
      console.error("[PerformanceAnalytics] Demographics error:", error);
      res.status(500).json({ error: "Kunne ikke hente demografiske data" });
    }
  });

  app.get("/api/admin/performance-analytics/matrix", requireAdmin, async (req, res) => {
    try {
      const { buildPerformanceMatrix } = await import("../services/performance-analytics-service");
      const data = await buildPerformanceMatrix({
        campaignId: req.query.campaignId as string | undefined,
        startDate: req.query.startDate ? new Date(req.query.startDate as string) : undefined,
        endDate: req.query.endDate ? new Date(req.query.endDate as string) : undefined,
      });
      res.json(data);
    } catch (error) {
      console.error("[PerformanceAnalytics] Matrix error:", error);
      res.status(500).json({ error: "Kunne ikke bygge ytelsesmatrise" });
    }
  });

  app.get("/api/admin/performance-analytics/fatigue", requireAdmin, async (req, res) => {
    try {
      const { detectCreativeFatigue } = await import("../services/performance-analytics-service");
      const days = parseInt(req.query.days as string) || 14;
      const data = await detectCreativeFatigue(days);
      res.json(data);
    } catch (error) {
      console.error("[PerformanceAnalytics] Fatigue error:", error);
      res.status(500).json({ error: "Kunne ikke analysere creative fatigue" });
    }
  });

  app.get("/api/admin/performance-analytics/landing-pages", requireAdmin, async (req, res) => {
    try {
      const { getLandingPageAttribution } = await import("../services/performance-analytics-service");
      const data = await getLandingPageAttribution({
        campaignId: req.query.campaignId as string | undefined,
        startDate: req.query.startDate ? new Date(req.query.startDate as string) : undefined,
        endDate: req.query.endDate ? new Date(req.query.endDate as string) : undefined,
      });
      res.json(data);
    } catch (error) {
      console.error("[PerformanceAnalytics] Landing pages error:", error);
      res.status(500).json({ error: "Kunne ikke hente landingssidedata" });
    }
  });

  app.get("/api/admin/performance-analytics/suggestions", requireAdmin, async (req, res) => {
    try {
      const { generateTargetingSuggestions } = await import("../services/performance-analytics-service");
      const data = await generateTargetingSuggestions(req.query.campaignId as string | undefined);
      res.json(data);
    } catch (error) {
      console.error("[PerformanceAnalytics] Suggestions error:", error);
      res.status(500).json({ error: "Kunne ikke generere targeting-forslag" });
    }
  });

  app.get("/api/admin/performance-analytics/reports", requireAdmin, async (req, res) => {
    try {
      const { getCampaignReports } = await import("../services/performance-analytics-service");
      const data = await getCampaignReports({
        reportType: req.query.reportType as string | undefined,
        campaignId: req.query.campaignId as string | undefined,
        limit: parseInt(req.query.limit as string) || 10,
      });
      res.json(data);
    } catch (error) {
      console.error("[PerformanceAnalytics] Reports error:", error);
      res.status(500).json({ error: "Kunne ikke hente rapporter" });
    }
  });

  app.post("/api/admin/performance-analytics/reports/generate", requireAdmin, async (req, res) => {
    try {
      const { generateWeeklyCampaignReport } = await import("../services/performance-analytics-service");
      const report = await generateWeeklyCampaignReport();
      res.json(report || { message: "Ingen aktive varianter funnet" });
    } catch (error) {
      console.error("[PerformanceAnalytics] Report generation error:", error);
      res.status(500).json({ error: "Kunne ikke generere rapport" });
    }
  });

  app.post("/api/admin/performance-analytics/sync-demographics", requireAdmin, async (req, res) => {
    try {
      const { syncGoogleDemographicData, syncMetaDemographicData } = await import("../services/performance-analytics-service");
      const now = new Date();
      const startDate = new Date(now);
      startDate.setDate(startDate.getDate() - 7);
      let googleSynced = 0;
      let metaSynced = 0;
      try { googleSynced = await syncGoogleDemographicData(startDate, now); } catch {}
      const { db: dbInstance } = await import("../db");
      const { adPlatformConnections } = await import("@shared/schema");
      const { eq } = await import("drizzle-orm");
      const metaConn = await dbInstance.select().from(adPlatformConnections)
        .where(eq(adPlatformConnections.platform, "meta")).limit(1);
      if (metaConn.length > 0 && metaConn[0].accessToken) {
        try {
          metaSynced = await syncMetaDemographicData(
            metaConn[0].accountId || "", metaConn[0].accessToken, startDate, now
          );
        } catch {}
      }
      res.json({ googleSynced, metaSynced, total: googleSynced + metaSynced });
    } catch (error) {
      console.error("[PerformanceAnalytics] Sync error:", error);
      res.status(500).json({ error: "Synkronisering feilet" });
    }
  });

  app.get("/api/admin/ads/suggested-campaigns", requireAdmin, async (_req, res) => {
    try {
      const campaigns = await storage.getAdCampaigns();
      const suggested = campaigns.filter(c => c.source === "auto_article" && c.status === "draft");
      res.json(suggested);
    } catch (error) {
      console.error("Failed to get suggested campaigns:", error);
      res.status(500).json({ error: "Kunne ikke hente foreslåtte kampanjer" });
    }
  });

  app.post("/api/admin/ads/campaigns/:id/approve", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const campaign = await storage.getAdCampaign(id);
      if (!campaign) return res.status(404).json({ error: "Kampanje ikke funnet" });
      if (campaign.source !== "auto_article") return res.status(400).json({ error: "Kun foreslåtte kampanjer kan godkjennes" });

      const updated = await storage.updateAdCampaign(id, { status: "active" });
      const variants = await storage.getAdVariantsByCampaign(id);
      for (const v of variants) {
        await storage.updateAdVariant(v.id, { status: "active" });
      }
      const creatives = await storage.getAdCreativesByCampaign(id);
      for (const c of creatives) {
        await storage.updateAdCreative(c.id, { status: "active" });
      }

      res.json(updated);
    } catch (error) {
      console.error("Failed to approve campaign:", error);
      res.status(500).json({ error: "Kunne ikke godkjenne kampanje" });
    }
  });

  app.post("/api/admin/ads/campaigns/:id/reject", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const campaign = await storage.getAdCampaign(id);
      if (!campaign) return res.status(404).json({ error: "Kampanje ikke funnet" });
      if (campaign.source !== "auto_article") return res.status(400).json({ error: "Kun foreslåtte kampanjer kan forkastes" });

      await storage.deleteAdCampaign(id);
      res.json({ success: true });
    } catch (error) {
      console.error("Failed to reject campaign:", error);
      res.status(500).json({ error: "Kunne ikke forkaste kampanje" });
    }
  });

  app.post("/api/admin/ads/campaign-pack/generate", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        productFocus: z.string().min(1),
        targetAudience: z.string().min(1),
        campaignGoal: z.string().min(1),
        seasonOrSituation: z.string().default(""),
        platforms: z.array(z.string()).default(["facebook", "vg", "google", "tiktok"]),
      });
      const brief = schema.parse(req.body);
      const jobId = await generateCampaignPack(brief);
      res.status(202).json({ jobId, status: "pending", message: "Kampanjepakkegenerering startet" });
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to start campaign pack:", error);
      res.status(500).json({ error: "Kunne ikke starte pakkegenerering" });
    }
  });

  app.get("/api/admin/ads/campaign-pack/status/:jobId", requireAdmin, async (req, res) => {
    try {
      const pack = await getPack(req.params.jobId);
      if (!pack) return res.status(404).json({ error: "Pakke-jobb ikke funnet" });
      res.json({
        id: pack.id,
        status: pack.status,
        progress: pack.progress,
        statusMessage: pack.statusMessage,
        error: pack.error,
      });
    } catch (error) {
      console.error("Failed to get pack status:", error);
      res.status(500).json({ error: "Kunne ikke hente pakkestatus" });
    }
  });

  app.get("/api/admin/ads/campaign-pack/:jobId", requireAdmin, async (req, res) => {
    try {
      const pack = await getPack(req.params.jobId);
      if (!pack) return res.status(404).json({ error: "Pakke ikke funnet" });
      res.json(pack);
    } catch (error) {
      console.error("Failed to get campaign pack:", error);
      res.status(500).json({ error: "Kunne ikke hente kampanjepakke" });
    }
  });

  app.get("/api/admin/ads/campaign-pack/:jobId/download", requireAdmin, async (req, res) => {
    try {
      const pack = await getPack(req.params.jobId);
      if (!pack) return res.status(404).json({ error: "Pakke ikke funnet" });
      if (pack.status !== "completed") return res.status(400).json({ error: "Pakken er ikke ferdig generert" });
      const zipBuffer = await generatePackZip(pack);
      const slug = pack.brief.campaignGoal.toLowerCase().replace(/[^a-z0-9æøå]+/g, "-").slice(0, 30);
      res.set({
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="kampanjepakke-${slug}.zip"`,
        "Content-Length": String(zipBuffer.length),
      });
      res.send(zipBuffer);
    } catch (error) {
      console.error("Failed to download campaign pack:", error);
      res.status(500).json({ error: "Kunne ikke laste ned pakke" });
    }
  });

  app.post("/api/admin/ads/campaign-pack/:jobId/save", requireAdmin, async (req, res) => {
    try {
      const pack = await getPack(req.params.jobId);
      if (!pack) return res.status(404).json({ error: "Pakke ikke funnet" });
      if (pack.status !== "completed") return res.status(400).json({ error: "Pakken er ikke ferdig" });

      const saveSchema = z.object({
        campaignId: z.number().optional(),
        createNew: z.boolean().optional(),
      });
      const parsed = saveSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Ugyldig forespørsel", details: parsed.error.flatten() });

      const { campaignId, createNew } = parsed.data;
      let targetCampaignId = campaignId;

      if (createNew || !campaignId) {
        // Task #726 — arve front-konteksten på pakke-genererte kampanjer
        // (samme regel som POST /api/admin/ads/campaigns).
        const ctxFrontId = req.front?.front?.id ?? null;
        const campaign = await storage.createAdCampaign({
          name: `Kampanjepakke — ${pack.brief.campaignGoal}`,
          objective: pack.brief.campaignGoal,
          platform: "multi",
          status: "draft",
          budget: 0,
          dailyBudget: 0,
          totalSpend: 0,
          totalConversions: 0,
          totalRevenue: 0,
          frontId: ctxFrontId,
        });
        targetCampaignId = campaign.id;
      }

      let variantsCreated = 0;
      for (const pc of pack.platformCopy) {
        try {
          const creative = await storage.createAdCreative({
            campaignId: targetCampaignId,
            name: `${pc.platform} — ${pc.headline}`,
            headline: pc.headline,
            primaryText: pc.primaryText,
            description: pc.description,
            callToAction: pc.callToAction,
            imageUrl: pack.mainImageUrl,
            imagePath: null,
            landingPageUrl: "https://betakaroten.plus",
            aiGenerated: true,
            generationContext: { source: "campaign-pack", packId: pack.id, platform: pc.platform },
            copyFramework: "benefit_focused",
            status: "active",
          });

          await storage.createAdVariant({
            creativeId: creative.id,
            campaignId: targetCampaignId,
            variantLabel: `${pc.platform}-${variantsCreated + 1}`,
            primaryText: pc.primaryText,
            headline: pc.headline,
            description: pc.description,
            callToAction: pc.callToAction,
            imageUrl: pack.mainImageUrl || null,
            imagePath: null,
            utmContent: "",
            trackingUrl: pc.utmUrl,
          });
          variantsCreated++;
        } catch (err) {
          console.error(`[CampaignPack] Failed to save variant for ${pc.platform}:`, err);
        }
      }

      res.json({ campaignId: targetCampaignId, variantsCreated });
    } catch (error) {
      console.error("Failed to save campaign pack:", error);
      res.status(500).json({ error: "Kunne ikke lagre pakke til kampanje" });
    }
  });
}
