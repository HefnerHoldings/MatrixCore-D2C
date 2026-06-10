// CRUD-ruter for fronter, firma-, tracking-, og e-postavsender-profiler.
// Alle krever admin. Cache invalideres ved enhver mutasjon.
import type { Express } from "express";
import { z } from "zod";
import { requireAdmin } from "../auth";
import { asyncHandler } from "./shared";
import * as store from "../storage/fronts";
import { invalidateFrontCache } from "../services/front-resolver";
import { verifyDomainDns, enqueueSslIssuance, expectedRecordsFor, isValidHostname } from "../services/front-provisioning";
import {
  provisionPartnerSubdomain,
  removePartnerSubdomain,
  partnerSubdomainFor,
  getConfiguredProvider,
  isDnsProviderConfigured,
} from "../services/dns-provisioner";
import { buildBrandKitStream } from "../services/brand-kit-export";
import { dispatchAdHocAlert } from "../services/notifications/driftsko-alerts";
import type { DnsProvisionResult } from "../services/dns-provisioner";
import { logger } from "../logger";
import {
  insertFrontSchema, insertCompanyProfileSchema, insertTrackingProfileSchema,
  insertEmailSenderProfileSchema, insertPaymentMethodSchema, insertTermsVersionSchema,
  FRONT_PROVISIONING_STEPS,
  frontAlertSettingsSchema, frontLowStockAlertSchema, DEFAULT_FRONT_LOW_STOCK_ALERT,
  frontWcagAlertSchema, DEFAULT_FRONT_WCAG_ALERT,
} from "@shared/schema";

// Task #1274 — Send drifts-varsel når auto-DNS feiler eller peker feil ved
// front-opprettelse / re-trigger. `skipped` (noop / dev) varsles ALDRI.
// Bruker dispatchAdHocAlert som respekterer driftskø-mottakerlister + dedup,
// så samme front+status ikke spammer ved gjentatte re-triggere.
async function notifyDnsProvisionIssue(params: {
  frontId: string;
  slug: string;
  dns: DnsProvisionResult;
  trigger: "create" | "retrigger";
}): Promise<void> {
  const { frontId, slug, dns, trigger } = params;
  if (dns.status !== "failed" && dns.status !== "mismatch") return;
  try {
    const kind = dns.status === "failed" ? "dns_provision_failed" : "dns_provision_mismatch";
    const triggerLabel = trigger === "create" ? "ved opprettelse" : "ved re-trigger";
    const title = dns.status === "failed"
      ? `Auto-DNS feilet for ${dns.fqdn} (${triggerLabel})`
      : `Auto-DNS-record peker feil for ${dns.fqdn} (${triggerLabel})`;
    const message = [
      `Front-id: ${frontId}`,
      `Slug: ${slug}`,
      `FQDN: ${dns.fqdn}`,
      `Provider: ${dns.provider}`,
      `Status: ${dns.status}`,
      dns.target ? `Forventet mål: ${dns.target}` : null,
      dns.error ? `Feilmelding: ${dns.error}` : null,
      "",
      dns.status === "mismatch"
        ? "Recorden finnes hos leverandøren, men peker mot et annet mål. Rett CNAME manuelt og re-trigg fra front-wizarden."
        : "API-kallet til DNS-leverandøren feilet. Sjekk token/zone-konfig og re-trigg fra front-wizarden når feilen er rettet.",
    ].filter(Boolean).join("\n");
    await dispatchAdHocAlert({
      kind,
      // entityKey inkluderer status slik at en `mismatch`-rad ikke blokkerer
      // en senere `failed`-rad innen samme dedup-vindu (de er ulike feil).
      entityKey: `${frontId}:${dns.status}`,
      title,
      message,
      link: "/admin/_shell/fronts",
    });
  } catch (err: unknown) {
    // Varsling skal ALDRI velte selve front-opprettelsen.
    logger.warn("Fronts", "Klarte ikke sende drifts-varsel for DNS-feil", {
      frontId,
      slug,
      status: dns.status,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

export function registerFrontsRoutes(app: Express): void {
  // ----- fronter -----
  app.get("/api/admin/fronts", requireAdmin, asyncHandler(async (_req, res) => {
    res.json(await store.getFronts());
  }));

  // MERK: må stå FØR /api/admin/fronts/:id for å unngå at "dns-records" blir
  // tolket som en :id-parameter (Task #483).
  app.get("/api/admin/fronts/dns-records", requireAdmin, asyncHandler(async (req, res) => {
    const domain = typeof req.query.domain === "string" ? req.query.domain.trim().toLowerCase() : "";
    if (!isValidHostname(domain)) {
      return res.status(400).json({ error: "Ugyldig domenenavn" });
    }
    res.json({ domain, expected: expectedRecordsFor(domain) });
  }));

  // Task #515 — SSL-utstedelseskø (drift-overvåkning + manuell trigger).
  // GET /api/admin/fronts/ssl-queue   — list aktive jobber + sertifikat-oversikt.
  // POST /api/admin/fronts/ssl-queue/process — kjør worker manuelt (samme som
  // scheduleren gjør automatisk hvert 5. min). MERK: må stå FØR `/:id`-rutene
  // for å unngå at "ssl-queue" tolkes som en :id-parameter.
  app.get("/api/admin/fronts/ssl-queue", requireAdmin, asyncHandler(async (_req, res) => {
    const { getSslIssuanceQueue } = await import("../services/front-provisioning");
    const { getSavedCertificates } = await import("../services/ssl-issuance-worker");
    const [queue, certs] = await Promise.all([getSslIssuanceQueue(), getSavedCertificates()]);
    const acmeConfigured = Boolean((process.env.ACME_CONTACT_EMAIL ?? "").trim());
    res.json({
      queue,
      certificates: Object.entries(certs).map(([domain, c]) => ({
        domain,
        frontId: c.frontId,
        kind: c.kind,
        issuedAt: c.issuedAt,
        expiresAt: c.expiresAt,
      })),
      acmeConfigured,
    });
  }));

  app.post("/api/admin/fronts/ssl-queue/process", requireAdmin, asyncHandler(async (req, res) => {
    const { processSslIssuanceQueue } = await import("../services/ssl-issuance-worker");
    const batchSizeRaw = (req.body as { batchSize?: number } | undefined)?.batchSize;
    const batchSize = typeof batchSizeRaw === "number" && batchSizeRaw > 0 ? batchSizeRaw : undefined;
    const result = await processSslIssuanceQueue(batchSize !== undefined ? { batchSize } : {});
    res.json(result);
  }));

  // Task #2175 — Helse-sammendrag, cleanup, og delete-preview MÅ registreres
  // FØR `/:id`-rutene under, ellers fanger Express dem som "id = health-summary".
  app.get("/api/admin/fronts/health-summary", requireAdmin, asyncHandler(async (_req, res) => {
    const summary = await store.getFrontHealthSummary();
    res.json(summary);
  }));

  // Task #2251 — Helse-sjekk for front-spesifikk avsenderprofil. Når en
  // ikke-default-front mangler `emailSenderProfileId` faller `resolveFrontBrand()`
  // stille tilbake til Ditt Produkt-avsender. Endepunktet eksponerer per-front
  // status så admin ser hvilke fronter som trenger egen avsender-binding.
  app.get("/api/admin/health/front-brand", requireAdmin, asyncHandler(async (_req, res) => {
    const { resolveFrontBrand } = await import("../services/front-brand");
    const allFronts = await store.getFronts();
    const items = await Promise.all(
      allFronts.map(async (f) => {
        const brand = await resolveFrontBrand(f.id);
        return {
          frontId: f.id,
          slug: f.slug,
          name: f.name,
          isDefault: f.isDefault === true,
          isActive: f.isActive === true,
          hasOwnSender: Boolean(f.emailSenderProfileId),
          brandFromEmail: brand.brandFromEmail,
        };
      }),
    );
    res.json({ fronts: items });
  }));

  app.post("/api/admin/fronts/cleanup-feature-overrides", requireAdmin, asyncHandler(async (_req, res) => {
    const result = await store.pruneRedundantFrontFeatureFlags();
    try {
      const { invalidateFrontFeatureCache } = await import("../services/front-features");
      invalidateFrontFeatureCache();
    } catch {
      // ignore
    }
    res.json(result);
  }));

  app.get("/api/admin/fronts/:id/delete-preview", requireAdmin, asyncHandler(async (req, res) => {
    const preview = await store.previewFrontDeletion(req.params.id);
    if (!preview) return res.status(404).json({ error: "Front ikke funnet" });
    res.json(preview);
  }));

  app.get("/api/admin/fronts/:id", requireAdmin, asyncHandler(async (req, res) => {
    const front = await store.getFrontById(req.params.id);
    if (!front) return res.status(404).json({ error: "Front ikke funnet" });
    res.json(front);
  }));

  app.post("/api/admin/fronts", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = insertFrontSchema.parse(req.body);
    // Task #2175 — Default-fronten må ha enten et eget domene/host-alias
    // ELLER eksplisitt isCatchAll-flagg. Catch-all-fronter fanger alle
    // ikke-matchede host-headere — det skal være et bevisst valg.
    if (parsed.isDefault === true) {
      const hasDomain = !!(parsed.domain && parsed.domain.trim());
      const hasAliases = Array.isArray(parsed.hostAliases) && parsed.hostAliases.length > 0;
      if (!hasDomain && !hasAliases && parsed.isCatchAll !== true) {
        return res.status(400).json({
          error: "default_front_requires_domain_or_catch_all",
          message: "Default-fronten må ha enten domene/host-alias eller eksplisitt «catch-all»-flagg.",
        });
      }
    }
    const front = await store.createFront(parsed);
    invalidateFrontCache();

    // Task #709 — Auto-DNS: opprett `<slug>.partner.matrixcore.no` hos
    // hosting-leverandøren samtidig som fronten lages. Selve opprettelsen
    // tar ~1s (API-kall), DNS-propageringen følger etter (1-2 min). Vi
    // venter ikke på propagering — kun på API-svaret. Hvis kallet feiler
    // logger vi det på fronten og lar admin re-trigge senere; vi velter
    // ALDRI selve front-opprettelsen.
    let frontWithDns = front;
    // Holdes utenfor try/catch så vi alltid kan varsle drift, selv om
    // patchFrontProvisioning eller updateFront skulle kaste etterpå.
    let dnsResult: Awaited<ReturnType<typeof provisionPartnerSubdomain>> | null = null;
    try {
      const dns = await provisionPartnerSubdomain(parsed.slug);
      dnsResult = dns;
      const stamped: Record<string, unknown> = {
        dns_subdomain: {
          // `mismatch` regnes IKKE som done — admin må rette pekeren først.
          done: dns.status === "created" || dns.status === "exists",
          skipped: dns.status === "skipped",
          completedAt: new Date().toISOString(),
          data: {
            provider: dns.provider,
            status: dns.status,
            fqdn: dns.fqdn,
            target: dns.target,
            recordId: dns.recordId,
            error: dns.error,
          },
        },
      };
      const patched = await store.patchFrontProvisioning(front.id, stamped);
      if (patched) frontWithDns = patched;

      // Hvis DNS faktisk ble opprettet (eller fantes fra før), legg fqdn
      // som host-alias på fronten slik at front-resolveren kan matche
      // Host-headeren direkte uten å gå via subdomene-stripping. `mismatch`
      // teller ikke — recorden peker feil sted.
      if (dns.status === "created" || dns.status === "exists") {
        const existingAliases = Array.isArray(frontWithDns.hostAliases) ? frontWithDns.hostAliases : [];
        if (!existingAliases.includes(dns.fqdn)) {
          const updated = await store.updateFront(front.id, {
            hostAliases: [...existingAliases, dns.fqdn],
          });
          if (updated) frontWithDns = updated;
          invalidateFrontCache(front.id);
        }
      }

    } catch (err: unknown) {
      // Beleilig sikkerhetsnett — provisionPartnerSubdomain kaster ikke,
      // men patchFrontProvisioning kan feile (f.eks. DB-blip). Logg og
      // fortsett — fronten er allerede opprettet.
      logger.error("Fronts", "DNS-provisjonering feilet etter front-opprettelse", {
        frontId: front.id,
        slug: parsed.slug,
        error: err instanceof Error ? err.message : String(err),
      });
    }

    // Task #1274 — Varsle drift hvis auto-DNS feilet eller peker feil sted.
    // `skipped` (noop / dev) varsles ALDRI. Kjøres UTENFOR try/catch over så
    // varsling alltid skjer selv om patch/update etter DNS-kallet kastet.
    if (dnsResult) {
      await notifyDnsProvisionIssue({
        frontId: front.id,
        slug: parsed.slug,
        dns: dnsResult,
        trigger: "create",
      });
    }

    res.status(201).json(frontWithDns);
  }));

  // Re-trigge DNS-provisjonering for en eksisterende front (idempotent —
  // hvis recorden finnes hos leverandøren, returnerer vi status="exists").
  app.post("/api/admin/fronts/:id/dns-provision", requireAdmin, asyncHandler(async (req, res) => {
    const front = await store.getFrontById(req.params.id);
    if (!front) return res.status(404).json({ error: "Front ikke funnet" });
    const dns = await provisionPartnerSubdomain(front.slug);
    await store.patchFrontProvisioning(front.id, {
      dns_subdomain: {
        done: dns.status === "created" || dns.status === "exists",
        skipped: dns.status === "skipped",
        completedAt: new Date().toISOString(),
        data: {
          provider: dns.provider,
          status: dns.status,
          fqdn: dns.fqdn,
          target: dns.target,
          recordId: dns.recordId,
          error: dns.error,
        },
      },
    });
    if (dns.status === "created" || dns.status === "exists") {
      const existingAliases = Array.isArray(front.hostAliases) ? front.hostAliases : [];
      if (!existingAliases.includes(dns.fqdn)) {
        await store.updateFront(front.id, {
          hostAliases: [...existingAliases, dns.fqdn],
        });
        invalidateFrontCache(front.id);
      }
    }

    // Task #1274 — Varsle drift når re-trigger fortsatt feiler/mismatch.
    // dispatchAdHocAlert dedup'er på (kind, entityKey) så gjentatte
    // re-triggere innen dedup-vinduet ikke spammer mottakerlisten.
    await notifyDnsProvisionIssue({
      frontId: front.id,
      slug: front.slug,
      dns,
      trigger: "retrigger",
    });

    res.json(dns);
  }));

  // Status på DNS-provisjoneringskonfigen (brukes av admin-UI for å vise om
  // auto-DNS faktisk er aktivt eller om admin må gjøre det manuelt).
  app.get("/api/admin/fronts/dns-provisioner/status", requireAdmin, asyncHandler(async (_req, res) => {
    res.json({
      provider: getConfiguredProvider(),
      configured: isDnsProviderConfigured(),
      sampleFqdn: partnerSubdomainFor("<slug>"),
    });
  }));

  app.patch("/api/admin/fronts/:id", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = insertFrontSchema.partial().parse(req.body);
    // Task #2175 — Hvis endringen lar fronten ende opp som default uten
    // domene/aliaser/catch-all, blokker. Vi må merge mot eksisterende rad
    // siden PATCH er delvis.
    const existing = await store.getFrontById(req.params.id);
    if (!existing) return res.status(404).json({ error: "Front ikke funnet" });
    const next = {
      isDefault: parsed.isDefault ?? existing.isDefault === true,
      domain: parsed.domain !== undefined ? parsed.domain : existing.domain,
      hostAliases: parsed.hostAliases !== undefined
        ? parsed.hostAliases
        : (existing.hostAliases ?? []),
      isCatchAll: parsed.isCatchAll !== undefined ? parsed.isCatchAll : existing.isCatchAll === true,
    };
    if (next.isDefault === true) {
      const hasDomain = !!(next.domain && String(next.domain).trim());
      const hasAliases = Array.isArray(next.hostAliases) && next.hostAliases.length > 0;
      if (!hasDomain && !hasAliases && next.isCatchAll !== true) {
        return res.status(400).json({
          error: "default_front_requires_domain_or_catch_all",
          message: "Default-fronten må ha enten domene/host-alias eller eksplisitt «catch-all»-flagg.",
        });
      }
    }
    const front = await store.updateFront(req.params.id, parsed);
    if (!front) return res.status(404).json({ error: "Front ikke funnet" });
    invalidateFrontCache(req.params.id);
    res.json(front);
  }));

  app.post("/api/admin/fronts/:id/set-default", requireAdmin, asyncHandler(async (req, res) => {
    // Task #2175 — Samme invariant som POST/PATCH: en front kan ikke
    // promoteres til default uten enten domene/host-alias eller eksplisitt
    // catch-all-flagg. Hindrer at admin "skygge-promoterer" en bar slug
    // utenom redigeringsskjemaet.
    const target = await store.getFrontById(req.params.id);
    if (!target) return res.status(404).json({ error: "Front ikke funnet" });
    const hasDomain = !!(target.domain && String(target.domain).trim());
    const hasAliases = Array.isArray(target.hostAliases) && target.hostAliases.length > 0;
    const isCatchAll = target.isCatchAll === true;
    if (!hasDomain && !hasAliases && !isCatchAll) {
      return res.status(400).json({
        error: "default_front_requires_domain_or_catch_all",
        message: "Default-fronten må ha enten domene/host-alias eller eksplisitt «catch-all»-flagg. Rediger fronten først.",
      });
    }
    const front = await store.setDefaultFront(req.params.id);
    if (!front) return res.status(404).json({ error: "Front ikke funnet" });
    invalidateFrontCache();
    res.json(front);
  }));

  app.delete("/api/admin/fronts/:id", requireAdmin, asyncHandler(async (req, res) => {
    // Task #2175 — Hard-blokker DELETE hvis det finnes ordre/abonnement/
    // fakturaer/etc. som peker på fronten. Vi tillater IKKE force-bypass
    // — orphan front_id-rader i historiske/business-tabeller er aldri OK.
    // Admin må reassigne dataen først (f.eks. flytte ordrene til en annen
    // front) eller deaktivere fronten via PATCH isActive=false.
    const preview = await store.previewFrontDeletion(req.params.id);
    if (preview && preview.totalBlocking > 0) {
      return res.status(409).json({
        error: "front_has_references",
        message: "Fronten har data som peker på den. Reassigner eller arkiver dataen først, eller deaktiver fronten i stedet for å slette.",
        blockers: preview.blockers,
        totalBlocking: preview.totalBlocking,
      });
    }

    // Task #1035 — Rydd opp DNS-record hos leverandøren når en front
    // slettes, slik at vi ikke samler opp foreldreløse CNAME-records og
    // slug-en kan gjenbrukes umiddelbart.
    //
    // VIKTIG: vi må bare rive ned DNS-recorden når selve front-slettingen
    // faktisk lykkes. `store.deleteFront` returnerer `false` for default-
    // fronten (den nektes slettet) — å fjerne DNS-recorden i det tilfellet
    // ville ført til at den aktive default-fronten plutselig mistet
    // subdomenet sitt. Derfor henter vi fronten først (for å få record-id),
    // gjør slettingen, og kjører DNS-ryddingen ETTER at slettingen er
    // bekreftet OK.
    const front = await store.getFrontById(req.params.id);
    const ok = await store.deleteFront(req.params.id);
    if (!ok) return res.status(400).json({ error: "Kan ikke slette default-fronten" });
    invalidateFrontCache(req.params.id);

    if (front) {
      try {
        const progress = (front.provisioningProgress ?? {}) as Record<
          string,
          { data?: { recordId?: string } }
        >;
        const recordId = progress.dns_subdomain?.data?.recordId;
        const removal = await removePartnerSubdomain(front.slug, recordId);
        if (removal.status === "failed") {
          logger.warn("Fronts", "DNS-rydding feilet ved sletting av front (fortsetter)", {
            frontId: front.id,
            slug: front.slug,
            error: removal.error,
          });
        }
      } catch (err: unknown) {
        // removePartnerSubdomain skal ikke kaste, men ekstra sikkerhetsnett.
        logger.warn("Fronts", "DNS-rydding kastet ved sletting av front (fortsetter)", {
          frontId: front.id,
          slug: front.slug,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    res.json({ ok: true });
  }));

  // ============================================================
  // Task #2177 — Selvbetjent veiviser: deploy-snippet + smoke-test
  // ============================================================
  //
  // GET /api/admin/fronts/:id/deploy-snippet
  //   Genererer en bash-blokk som drift kan lime inn i deployment-targetet
  //   for å starte storefront-prosessen mot riktig admin-base + slug.
  //   Verdiene plukkes fra `system_settings.storefront_deploy_config`
  //   (`adminBaseUrl`, `distDir`) — de samme som "Storefront deploy"-fanen
  //   redigerer — slik at wizarden alltid speiler det drift faktisk har
  //   konfigurert. `frontSlug` overstyres med den nye fronten sin slug.
  app.get("/api/admin/fronts/:id/deploy-snippet", requireAdmin, asyncHandler(async (req, res) => {
    const front = await store.getFrontById(req.params.id);
    if (!front) return res.status(404).json({ error: "Front ikke funnet" });
    const { SYSTEM_SETTING_KEYS, EMPTY_STOREFRONT_DEPLOY_CONFIG, storefrontDeployConfigSchema } = await import("@shared/schema");
    const raw = await store.getSystemSetting<unknown>(SYSTEM_SETTING_KEYS.STOREFRONT_DEPLOY_CONFIG);
    const parsed = raw ? storefrontDeployConfigSchema.safeParse(raw) : null;
    const cfg = parsed?.success ? parsed.data : { ...EMPTY_STOREFRONT_DEPLOY_CONFIG };
    const adminBaseUrl = (cfg.adminBaseUrl || process.env.STOREFRONT_ADMIN_BASE_URL || "").trim();
    const distDir = (cfg.distDir || "artifacts/storefront-template/dist").trim();
    const slug = front.slug;
    const env: Record<string, string> = {
      STOREFRONT_FRONT_SLUG: slug,
      STOREFRONT_ADMIN_BASE_URL: adminBaseUrl || "<sett admin-URL>",
      STOREFRONT_DIST_DIR: distDir,
    };
    if (process.env.STOREFRONT_PUBLIC_URL) {
      env.STOREFRONT_PUBLIC_URL = process.env.STOREFRONT_PUBLIC_URL;
    }
    const exportLines = Object.entries(env).map(([k, v]) => `export ${k}=${JSON.stringify(v)}`);
    const bash = [
      "#!/usr/bin/env bash",
      `# Storefront-deploy for "${front.name}" (slug: ${slug})`,
      "set -euo pipefail",
      "",
      ...exportLines,
      "",
      "node ./dist/storefront-server.cjs",
    ].join("\n");
    const envFile = Object.entries(env).map(([k, v]) => `${k}=${v}`).join("\n") + "\n";
    res.json({
      frontId: front.id,
      frontSlug: slug,
      env,
      bash,
      envFile,
      adminBaseUrlConfigured: Boolean(adminBaseUrl),
    });
  }));

  // POST /api/admin/fronts/:id/smoke-test
  //   Røyk-test som faktisk kaller `GET /api/storefront/v1/capabilities`
  //   over HTTP-loopback med `X-Front-Slug: <slug>`-headeren. Vi gjør et
  //   reelt HTTP-kall (ikke en intern funksjons-call) slik at vi tester
  //   hele pipelinen — slug-resolver, requireFront-middleware,
  //   listFrontFeatures, schema-validering — og avslører reelle
  //   integrasjons-feil før admin aktiverer fronten.
  app.post("/api/admin/fronts/:id/smoke-test", requireAdmin, asyncHandler(async (req, res) => {
    const front = await store.getFrontById(req.params.id);
    if (!front) return res.status(404).json({ error: "Front ikke funnet" });
    // Vi kjører faktisk HTTP-kall mot capabilities-routen — slik at hele
    // pipelinen (CORS-allowlist, requireFront-middleware, X-Front-Slug-
    // resolver, listFrontFeatures, frontCapabilities-validering) går
    // gjennom. Det avslører reelle feil (slug ikke registrert, middleware
    // som blokkerer, schema-mismatch) som en intern funksjon-call ikke
    // ville fanget.
    const port = parseInt(process.env.PORT || "5000", 10);
    const baseHost = `http://127.0.0.1:${port}`;
    const url = `${baseHost}/api/storefront/v1/capabilities`;
    const startedAt = Date.now();
    try {
      const r = await fetch(url, {
        method: "GET",
        headers: {
          "X-Front-Slug": front.slug,
          "Accept": "application/json",
          // Origin slik at CORS-allowlisten i storefront-v1 godtar kallet
          // (loopback fra admin-prosessen mot egen port).
          "Origin": baseHost,
        },
      });
      const text = await r.text();
      let body: unknown = null;
      try { body = text ? JSON.parse(text) : null; } catch { /* keep raw */ }
      const ms = Date.now() - startedAt;
      if (!r.ok) {
        res.status(502).json({
          ok: false,
          frontId: front.id,
          frontSlug: front.slug,
          status: r.status,
          durationMs: ms,
          error: `Capabilities-svar var ${r.status}`,
          response: body ?? text.slice(0, 500),
          checkedAt: new Date().toISOString(),
        });
        return;
      }
      const data = (body ?? {}) as { features?: Record<string, boolean>; frontSlug?: string };
      const features = data.features ?? {};
      const enabledCount = Object.values(features).filter(Boolean).length;
      res.json({
        ok: true,
        frontId: front.id,
        frontSlug: front.slug,
        respondedSlug: data.frontSlug ?? null,
        status: r.status,
        durationMs: ms,
        features,
        enabledCount,
        totalCount: Object.keys(features).length,
        checkedAt: new Date().toISOString(),
      });
    } catch (err: unknown) {
      const ms = Date.now() - startedAt;
      logger.warn("Fronts", "Smoke-test feilet", {
        frontId: front.id,
        slug: front.slug,
        durationMs: ms,
        error: err instanceof Error ? err.message : String(err),
      });
      res.status(502).json({
        ok: false,
        frontId: front.id,
        frontSlug: front.slug,
        durationMs: ms,
        error: err instanceof Error ? err.message : String(err),
        checkedAt: new Date().toISOString(),
      });
    }
  }));

  // ============================================================
  // Task #483 — Front-provisjonering
  // ============================================================

  // Liste over hvilke steg som finnes i wizarden + per-front status.
  app.get("/api/admin/fronts/:id/provisioning", requireAdmin, asyncHandler(async (req, res) => {
    const front = await store.getFrontById(req.params.id);
    if (!front) return res.status(404).json({ error: "Front ikke funnet" });
    const progress = (front.provisioningProgress ?? {}) as Record<string, { done?: boolean; skipped?: boolean }>;
    const steps = FRONT_PROVISIONING_STEPS.map((s) => ({
      id: s.id,
      label: s.label,
      required: s.required,
      done: Boolean(progress[s.id]?.done),
      skipped: Boolean(progress[s.id]?.skipped),
    }));
    const completedCount = steps.filter((s) => s.done || s.skipped).length;
    res.json({
      frontId: front.id,
      steps,
      completedCount,
      totalCount: steps.length,
      isComplete: completedCount === steps.length,
      whiteLabelConfig: front.whiteLabelConfig ?? {},
    });
  }));

  // Patch én eller flere steg-status. Body: { steps: { stepId: { done?, skipped?, data? } } }
  const patchProvisioningSchema = z.object({
    steps: z.record(
      z.object({
        done: z.boolean().optional(),
        skipped: z.boolean().optional(),
        data: z.record(z.unknown()).optional(),
      }),
    ),
  });
  app.patch("/api/admin/fronts/:id/provisioning", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = patchProvisioningSchema.parse(req.body);
    const stamped: Record<string, unknown> = {};
    for (const [stepId, entry] of Object.entries(parsed.steps)) {
      stamped[stepId] = {
        done: entry.done ?? false,
        skipped: entry.skipped ?? false,
        completedAt: entry.done || entry.skipped ? new Date().toISOString() : undefined,
        data: entry.data,
      };
    }
    const front = await store.patchFrontProvisioning(req.params.id, stamped);
    if (!front) return res.status(404).json({ error: "Front ikke funnet" });
    invalidateFrontCache(req.params.id);
    res.json(front);
  }));

  // ----- Task #1024 — Per-front lavt-lager-varslings-konfig -----
  //
  // GET returnerer effektiv konfig (med default fylt inn) slik at admin-UI
  // alltid har konkrete verdier å rendre. PATCH validerer mot Zod og lagrer
  // hele lowStock-blokken (delvis merge på topp-nivå).
  app.get("/api/admin/fronts/:id/alert-settings", requireAdmin, asyncHandler(async (req, res) => {
    const front = await store.getFrontById(req.params.id);
    if (!front) return res.status(404).json({ error: "Front ikke funnet" });
    const parsed = frontAlertSettingsSchema.parse(front.alertSettings ?? {});
    res.json({
      frontId: front.id,
      lowStock: parsed.lowStock ?? DEFAULT_FRONT_LOW_STOCK_ALERT,
      // Task #2798 — Effektiv WCAG-varslings-config (default fylt inn).
      wcag: parsed.wcag ?? DEFAULT_FRONT_WCAG_ALERT,
    });
  }));

  app.patch("/api/admin/fronts/:id/alert-settings", requireAdmin, asyncHandler(async (req, res) => {
    // Task #2798 — Aksepter partial body: enten lowStock, wcag, eller begge.
    const body = z.object({
      lowStock: frontLowStockAlertSchema.optional(),
      wcag: frontWcagAlertSchema.optional(),
    }).parse(req.body);
    const patch: Record<string, unknown> = {};
    if (body.lowStock !== undefined) patch.lowStock = body.lowStock;
    if (body.wcag !== undefined) patch.wcag = body.wcag;
    if (Object.keys(patch).length === 0) {
      return res.status(400).json({ error: "no_fields", message: "Ingen felter å oppdatere." });
    }
    const front = await store.patchFrontAlertSettings(req.params.id, patch);
    if (!front) return res.status(404).json({ error: "Front ikke funnet" });
    invalidateFrontCache(req.params.id);
    const parsed = frontAlertSettingsSchema.parse(front.alertSettings ?? {});
    res.json({
      frontId: front.id,
      lowStock: parsed.lowStock ?? DEFAULT_FRONT_LOW_STOCK_ALERT,
      wcag: parsed.wcag ?? DEFAULT_FRONT_WCAG_ALERT,
    });
  }));

  // Task #1475 — Lister SKU-er knyttet til front-ens lager (via warehouses
  // → stock_per_warehouse). Default-fronten arver i tillegg null-warehouses,
  // tilsvarende loadLowStockForFront. Brukes av "Ekskluder SKU"-multiselect
  // i Lager-fanen så admin slipper å fritekste inn SKU-er.
  app.get("/api/admin/fronts/:id/inventory-skus", requireAdmin, asyncHandler(async (req, res) => {
    const { db } = await import("../db");
    const { sql } = await import("drizzle-orm");
    const front = await store.getFrontById(req.params.id);
    if (!front) return res.status(404).json({ error: "Front ikke funnet" });
    const includeNullFront = front.isDefault === true;
    const rows = await db.execute(sql`
      SELECT
        s.sku AS sku,
        pi.product_name AS product_name,
        SUM(s.quantity)::int AS qty
      FROM stock_per_warehouse s
      JOIN warehouses w ON w.id = s.warehouse_id
      LEFT JOIN product_inventory pi ON pi.sku = s.sku
      WHERE w.is_active = true
        AND (
          w.front_id = ${front.id}
          OR (w.front_id IS NULL AND ${includeNullFront})
        )
      GROUP BY s.sku, pi.product_name
      ORDER BY s.sku ASC
      LIMIT 1000
    `);
    type Row = { sku: string; product_name: string | null; qty: number };
    res.json({
      frontId: front.id,
      skus: (rows.rows as Row[]).map((r) => ({
        sku: r.sku,
        productName: r.product_name,
        qty: r.qty,
      })),
    });
  }));

  // Hvit-merket admin-config (delvis merge).
  const whiteLabelSchema = z.object({
    adminLogoUrl: z.string().url().nullable().optional(),
    adminPrimaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().optional(),
    adminFaviconUrl: z.string().url().nullable().optional(),
    adminTagline: z.string().max(120).nullable().optional(),
  });
  app.patch("/api/admin/fronts/:id/white-label", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = whiteLabelSchema.parse(req.body);
    const front = await store.patchFrontWhiteLabel(req.params.id, parsed);
    if (!front) return res.status(404).json({ error: "Front ikke funnet" });
    invalidateFrontCache(req.params.id);
    res.json(front);
  }));

  // Verifiser DNS for et domene knyttet til en front. Body: { domain, kind: "front" | "admin" }
  const verifyDomainSchema = z.object({
    domain: z.string().min(3).max(253),
    kind: z.enum(["front", "admin"]).default("front"),
  });
  app.post("/api/admin/fronts/:id/domain/verify", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = verifyDomainSchema.parse(req.body);
    const front = await store.getFrontById(req.params.id);
    if (!front) return res.status(404).json({ error: "Front ikke funnet" });
    const result = await verifyDomainDns(parsed.domain);

    // Hvis verifisert, lagre domenet på fronten i passende kolonne.
    if (result.status === "verified") {
      const update = parsed.kind === "admin"
        ? { customAdminDomain: parsed.domain }
        : { domain: parsed.domain };
      await store.updateFront(req.params.id, update);
      invalidateFrontCache(req.params.id);
    }

    res.json(result);
  }));

  // Be om SSL-sertifikat for et verifisert domene. Stub: legger i kø.
  const sslRequestSchema = z.object({
    domain: z.string().min(3).max(253),
    kind: z.enum(["front", "admin"]).default("front"),
  });
  app.post("/api/admin/fronts/:id/domain/ssl-request", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = sslRequestSchema.parse(req.body);
    const front = await store.getFrontById(req.params.id);
    if (!front) return res.status(404).json({ error: "Front ikke funnet" });
    await enqueueSslIssuance({
      frontId: front.id,
      domain: parsed.domain,
      kind: parsed.kind,
      enqueuedAt: new Date().toISOString(),
    });
    const updated = await store.getFrontById(front.id);
    res.json({ ok: true, sslStatus: updated?.sslStatus ?? "verifying" });
  }));

  // Last ned brand-kit ZIP for en front.
  app.get("/api/admin/fronts/:id/brand-kit", requireAdmin, asyncHandler(async (req, res) => {
    const front = await store.getFrontById(req.params.id);
    if (!front) return res.status(404).json({ error: "Front ikke funnet" });
    let company = null;
    if (front.companyProfileId) {
      const profiles = await store.getCompanyProfiles();
      company = profiles.find((p) => p.id === front.companyProfileId) ?? null;
    }
    try {
      const { stream, filename } = await buildBrandKitStream({ front, company });
      res.setHeader("Content-Type", "application/zip");
      res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
      stream.pipe(res);
    } catch (err: unknown) {
      logger.error("BrandKit", "Failed to build brand-kit ZIP", {
        frontId: front.id,
        error: err instanceof Error ? err.message : String(err),
      });
      if (!res.headersSent) res.status(500).json({ error: "Kunne ikke bygge brand-kit" });
    }
  }));

  // ----- firma-profiler -----
  app.get("/api/admin/company-profiles", requireAdmin, asyncHandler(async (_req, res) => {
    res.json(await store.getCompanyProfiles());
  }));
  app.post("/api/admin/company-profiles", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = insertCompanyProfileSchema.parse(req.body);
    res.status(201).json(await store.createCompanyProfile(parsed));
  }));
  app.patch("/api/admin/company-profiles/:id", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = insertCompanyProfileSchema.partial().parse(req.body);
    const row = await store.updateCompanyProfile(req.params.id, parsed);
    if (!row) return res.status(404).json({ error: "Firma ikke funnet" });
    invalidateFrontCache();
    res.json(row);
  }));
  app.delete("/api/admin/company-profiles/:id", requireAdmin, asyncHandler(async (req, res) => {
    await store.deleteCompanyProfile(req.params.id);
    invalidateFrontCache();
    res.json({ ok: true });
  }));

  // ----- tracking-profiler -----
  app.get("/api/admin/tracking-profiles", requireAdmin, asyncHandler(async (_req, res) => {
    res.json(await store.getTrackingProfiles());
  }));
  app.post("/api/admin/tracking-profiles", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = insertTrackingProfileSchema.parse(req.body);
    res.status(201).json(await store.createTrackingProfile(parsed));
  }));
  app.patch("/api/admin/tracking-profiles/:id", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = insertTrackingProfileSchema.partial().parse(req.body);
    const row = await store.updateTrackingProfile(req.params.id, parsed);
    if (!row) return res.status(404).json({ error: "Tracking-profil ikke funnet" });
    invalidateFrontCache();
    res.json(row);
  }));
  app.delete("/api/admin/tracking-profiles/:id", requireAdmin, asyncHandler(async (req, res) => {
    await store.deleteTrackingProfile(req.params.id);
    invalidateFrontCache();
    res.json({ ok: true });
  }));

  // ----- e-postavsender-profiler -----
  app.get("/api/admin/email-sender-profiles", requireAdmin, asyncHandler(async (_req, res) => {
    res.json(await store.getEmailSenderProfiles());
  }));
  app.post("/api/admin/email-sender-profiles", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = insertEmailSenderProfileSchema.parse(req.body);
    res.status(201).json(await store.createEmailSenderProfile(parsed));
  }));
  app.patch("/api/admin/email-sender-profiles/:id", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = insertEmailSenderProfileSchema.partial().parse(req.body);
    const row = await store.updateEmailSenderProfile(req.params.id, parsed);
    if (!row) return res.status(404).json({ error: "Avsender ikke funnet" });
    invalidateFrontCache();
    res.json(row);
  }));
  app.delete("/api/admin/email-sender-profiles/:id", requireAdmin, asyncHandler(async (req, res) => {
    await store.deleteEmailSenderProfile(req.params.id);
    invalidateFrontCache();
    res.json({ ok: true });
  }));

  // ----- betalingsmetoder -----
  app.get("/api/admin/payment-methods", requireAdmin, asyncHandler(async (_req, res) => {
    res.json(await store.getPaymentMethods());
  }));
  app.put("/api/admin/payment-methods", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = insertPaymentMethodSchema.parse(req.body);
    res.json(await store.upsertPaymentMethod(parsed));
  }));

  // ----- vilkår -----
  app.get("/api/admin/terms-versions", requireAdmin, asyncHandler(async (req, res) => {
    const kind = typeof req.query.kind === "string" ? req.query.kind : undefined;
    const frontId = typeof req.query.frontId === "string" ? req.query.frontId : undefined;
    res.json(await store.getTermsVersions({ kind, frontId }));
  }));
  app.post("/api/admin/terms-versions", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = insertTermsVersionSchema.parse(req.body);
    res.status(201).json(await store.createTermsVersion(parsed));
  }));

  // ----- gjeldende front (for klienten) -----
  app.get("/api/front/current", asyncHandler(async (req, res) => {
    res.json({
      front: req.front?.front ?? null,
      company: req.front?.company ?? null,
      tracking: req.front?.tracking
        ? { ga4MeasurementId: req.front.tracking.ga4MeasurementId, googleAdsId: req.front.tracking.googleAdsId, metaPixelId: req.front.tracking.metaPixelId }
        : null,
      platformMode: req.front?.platformMode ?? null,
    });
  }));
}
