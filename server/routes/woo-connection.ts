// Admin-endepunkter for WooCommerce-tilkobling.
//
// Disse endepunktene driver "Koble til ny butikk"- og "Koble fra"-flyten i
// admin-UI (KoblingerHub). All credential-håndtering går via
// `server/services/woocommerce/credentials.ts` slik at vi har én
// single-source-of-truth som balanserer DB- og env-baserte koblinger.

import type { Express } from "express";
import { z } from "zod";
import {
  connectWooSite,
  disconnectEnvWoo,
  disconnectWooSite,
  enableEnvWoo,
  getWooConnectionStatus,
  testWooCredentials,
} from "../services/woocommerce/credentials";
import {
  requireAdmin,
  requireSection,
  requireEditPermission,
  requireDeletePermission,
} from "../auth";
import { logger } from "../logger";
import { logAudit } from "../audit";

const TAG = "WooConnection";

const testSchema = z.object({
  baseUrl: z.string().url("Ugyldig URL"),
  consumerKey: z
    .string()
    .min(8, "Consumer key for kort")
    .regex(/^ck_/, "Consumer key skal starte med 'ck_'"),
  consumerSecret: z
    .string()
    .min(8, "Consumer secret for kort")
    .regex(/^cs_/, "Consumer secret skal starte med 'cs_'"),
});

const connectSchema = z.object({
  name: z.string().trim().min(2, "Navn må være minst 2 tegn").max(100, "Navn for langt"),
  displayName: z.string().trim().max(100).optional(),
  baseUrl: z.string().url("Ugyldig URL"),
  consumerKey: z
    .string()
    .min(8, "Consumer key for kort")
    .regex(/^ck_/, "Consumer key skal starte med 'ck_'"),
  consumerSecret: z
    .string()
    .min(8, "Consumer secret for kort")
    .regex(/^cs_/, "Consumer secret skal starte med 'cs_'"),
  webhookSecret: z.string().min(8).optional(),
});

export function registerWooConnectionRoutes(app: Express): void {
  // Status — brukes av UI for å vise "tilkoblet/frakoblet"-banner.
  app.get(
    "/api/admin/woo/status",
    requireAdmin,
    requireSection("system"),
    async (_req, res) => {
      try {
        const status = await getWooConnectionStatus();
        res.json(status);
      } catch (err) {
        logger.error(TAG, "Klarte ikke å hente woo-status", {
          error: err instanceof Error ? err.message : String(err),
        });
        res.status(500).json({ error: "Klarte ikke å hente status" });
      }
    },
  );

  // Test creds uten å lagre — brukes av wizard-en før "Koble til".
  app.post(
    "/api/admin/woo/test",
    requireAdmin,
    requireSection("system"),
    requireEditPermission,
    async (req, res) => {
      const parsed = testSchema.safeParse(req.body);
      if (!parsed.success) {
        return res
          .status(400)
          .json({ ok: false, error: parsed.error.errors[0]?.message ?? "Ugyldig data" });
      }
      try {
        const result = await testWooCredentials(parsed.data);
        res.json(result);
      } catch (err) {
        logger.error(TAG, "Test-kall feilet uventet", {
          error: err instanceof Error ? err.message : String(err),
        });
        res.status(500).json({
          ok: false,
          status: 0,
          message: err instanceof Error ? err.message : "Ukjent feil",
        });
      }
    },
  );

  // Opprett ny aktiv woo-tilkobling. Test-kall først anbefales.
  app.post(
    "/api/admin/woo/connect",
    requireAdmin,
    requireSection("system"),
    requireEditPermission,
    async (req, res) => {
      const parsed = connectSchema.safeParse(req.body);
      if (!parsed.success) {
        return res
          .status(400)
          .json({ error: parsed.error.errors[0]?.message ?? "Ugyldig data" });
      }
      try {
        const out = await connectWooSite(parsed.data);
        await logAudit(req, "woo.connect", "site", out.siteId, {
          name: parsed.data.name,
          baseUrl: parsed.data.baseUrl,
        });
        res.status(201).json(out);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Klarte ikke å koble til";
        logger.error(TAG, "Connect feilet", { error: msg });
        res.status(400).json({ error: msg });
      }
    },
  );

  // Koble fra en konkret site (DB-basert).
  app.post(
    "/api/admin/woo/sites/:id/disconnect",
    requireAdmin,
    requireSection("system"),
    requireDeletePermission,
    async (req, res) => {
      try {
        await disconnectWooSite(req.params.id);
        await logAudit(req, "woo.disconnect", "site", req.params.id);
        res.json({ success: true });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.error(TAG, "Disconnect feilet", {
          siteId: req.params.id,
          error: msg,
        });
        // Map kjente valideringsfeil til 4xx slik at UI viser meldingen.
        if (msg === "Site finnes ikke") return res.status(404).json({ error: msg });
        if (msg === "Site er ikke en WooCommerce-tilkobling") {
          return res.status(400).json({ error: msg });
        }
        res.status(500).json({ error: "Klarte ikke å koble fra" });
      }
    },
  );

  // Koble fra dagens env-baserte tilkobling — brukes når WOOCOMMERCE_*-
  // variabler ennå er satt, men brukeren vil deaktivere dem uten å fjerne
  // selve env-vars (så vi har dem som backup).
  app.post(
    "/api/admin/woo/disconnect-env",
    requireAdmin,
    requireSection("system"),
    requireDeletePermission,
    async (req, res) => {
      try {
        await disconnectEnvWoo();
        await logAudit(req, "woo.disconnect_env", "site_settings");
        res.json({ success: true });
      } catch (err) {
        logger.error(TAG, "Disconnect env feilet", {
          error: err instanceof Error ? err.message : String(err),
        });
        res.status(500).json({ error: "Klarte ikke å koble fra env" });
      }
    },
  );

  // Re-aktiver env-fallback (brukes hvis man har koblet fra og angrer).
  app.post(
    "/api/admin/woo/reconnect-env",
    requireAdmin,
    requireSection("system"),
    requireEditPermission,
    async (req, res) => {
      try {
        await enableEnvWoo();
        await logAudit(req, "woo.reconnect_env", "site_settings");
        res.json({ success: true });
      } catch (err) {
        logger.error(TAG, "Re-enable env feilet", {
          error: err instanceof Error ? err.message : String(err),
        });
        res.status(500).json({ error: "Klarte ikke å aktivere env" });
      }
    },
  );
}
