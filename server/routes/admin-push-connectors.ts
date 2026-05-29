// Task #3101 — Push-sertifikat-onboarding per tenant.
// Task #3133 — Vis splitt mellom feilede og vellykkede push-leveringer i admin.
//
// Endepunkter for tenant-admin under MatrixCore → Innstillinger → Push-varsler:
//
//   GET    /api/admin/connectors/push                 — status pr provider (fcm/apns/web_push)
//   PUT    /api/admin/connectors/push/:provider       — lagre / oppdater credentials
//   DELETE /api/admin/connectors/push/:provider       — fjern tenant-override (faller tilbake til env)
//   POST   /api/admin/connectors/push/:provider/test  — send test-push til admin sine egne devices
//   GET    /api/admin/connectors/push/prune-info      — retention-innstillinger + siste kjørings-splitt
//   PUT    /api/admin/connectors/push/prune-settings  — lagre retentionDays og failedRetentionDays
//
// Datamodell:
//   connectors_installed (kind='notification', provider IN ('fcm','apns','web_push'),
//     front_id = tenantens default-front), config = ikke-sensitive felt
//     (default_bundle_id, host, subject).
//   connector_secrets    = krypterte felt (service_account_json, auth_key,
//     key_id, team_id, public_key, private_key).
//
// `server/services/push/index.ts::resolveTenantOverrides` leser disse radene
// allerede; etter en lagring må vi tømme push-credential-cachen så neste
// `sendPush()` ser de ferske verdiene.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { and, eq, sql } from "drizzle-orm";
import { createECDH, createPrivateKey, KeyObject } from "node:crypto";
import { db } from "../db";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import { connectorsInstalled, connectorSecrets } from "@shared/schema/connectors";
import {
  setSecret,
  deleteSecret,
  deleteAllSecretsFor,
  listSecretsForConnector,
} from "../services/connectors/secret-store";
import { recordAudit } from "../services/connectors/audit";
import { invalidatePushCredentialCache, sendPush } from "../services/push";
import {
  getPushDeliveryLogPruneLastRun,
  getPushDeliveryLogRetentionSettings,
  pushDeliveryLogRetentionSchema,
  PUSH_DELIVERY_LOG_RETENTION_MIN_DAYS,
  PUSH_DELIVERY_LOG_RETENTION_MAX_DAYS,
} from "../scheduler/push-delivery-log-prune";
import { storage } from "../storage";
import { SYSTEM_SETTING_KEYS } from "@shared/schema/fronts";

const TAG = "AdminPushConnectors";

const PUSH_PROVIDERS = ["fcm", "apns", "web_push"] as const;
type PushProvider = (typeof PUSH_PROVIDERS)[number];

function isPushProvider(v: string): v is PushProvider {
  return (PUSH_PROVIDERS as readonly string[]).includes(v);
}

function userIdOf(req: Request): string | null {
  return req.session?.userId ?? null;
}

function tenantIdOf(req: Request): string | null {
  return req.tenantContext?.tenantId ?? null;
}

/** Finn (eller intuitivt valgt) front-id som tenantens push-credentials
 *  henges på. `connectors_installed.front_id` er det eneste scoping-feltet,
 *  og `front_id IS NULL` betyr system-default (gjelder ALLE tenants) —
 *  som vi IKKE vil bruke til tenant-overrides. Vi velger derfor den
 *  default-fronten i tenantens organisasjon(er), eller første aktive
 *  front hvis ingen er markert default. */
async function resolveAnchorFront(tenantId: string): Promise<string | null> {
  const r = await db.execute(sql`
    SELECT f.id
    FROM fronts f
    JOIN organizations o ON o.id = f.organization_id
    WHERE o.tenant_id = ${tenantId}
      AND f.is_active IS NOT FALSE
    ORDER BY f.is_default DESC NULLS LAST, f.created_at ASC NULLS LAST
    LIMIT 1
  `);
  const row = (r.rows ?? [])[0] as { id?: string } | undefined;
  return row?.id ?? null;
}

/** Hent installasjonsrad for (tenant, provider). Joiner over fronts→orgs
 *  for å sikre vi bare ser tenantens egne rader. */
async function loadInstall(tenantId: string, provider: PushProvider): Promise<{
  id: string;
  status: string;
  config: Record<string, unknown> | null;
  display_name: string | null;
  last_test_at: string | null;
  last_test_ok: boolean | null;
  last_test_message: string | null;
} | null> {
  const r = await db.execute(sql`
    SELECT ci.id, ci.status, ci.config, ci.display_name,
           ci.last_test_at, ci.last_test_ok, ci.last_test_message
    FROM connectors_installed ci
    JOIN fronts f ON f.id = ci.front_id
    JOIN organizations o ON o.id = f.organization_id
    WHERE ci.kind = 'notification'
      AND ci.provider = ${provider}
      AND o.tenant_id = ${tenantId}
    ORDER BY ci.created_at ASC
    LIMIT 1
  `);
  return ((r.rows ?? [])[0] as never) ?? null;
}

function envHasSystemDefault(provider: PushProvider): boolean {
  if (provider === "fcm") return !!process.env.FCM_SERVICE_ACCOUNT_JSON;
  if (provider === "apns") {
    return !!(process.env.APNS_AUTH_KEY && process.env.APNS_KEY_ID && process.env.APNS_TEAM_ID);
  }
  return !!(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
}

const fcmBodySchema = z.object({
  serviceAccountJson: z.string().min(20),
});
const apnsBodySchema = z.object({
  authKey: z.string().min(20),
  keyId: z.string().min(3).max(64),
  teamId: z.string().min(3).max(64),
  defaultBundleId: z.string().max(128).optional().nullable(),
  host: z.string().url().optional().nullable(),
});
const webPushBodySchema = z.object({
  publicKey: z.string().min(20),
  privateKey: z.string().min(20),
  subject: z.string().max(200).optional().nullable(),
});

function validateFcm(json: string): { ok: true } | { ok: false; reason: string } {
  try {
    const parsed = JSON.parse(json) as {
      project_id?: string;
      client_email?: string;
      private_key?: string;
      type?: string;
    };
    if (parsed.type && parsed.type !== "service_account") {
      return { ok: false, reason: "Ikke en service-account-JSON (type=" + parsed.type + ")." };
    }
    if (!parsed.project_id) return { ok: false, reason: "Mangler project_id." };
    if (!parsed.client_email) return { ok: false, reason: "Mangler client_email." };
    if (!parsed.private_key) return { ok: false, reason: "Mangler private_key." };
    if (!parsed.private_key.includes("BEGIN") || !parsed.private_key.includes("PRIVATE KEY")) {
      return { ok: false, reason: "private_key ser ikke ut som en PEM-nøkkel." };
    }
    return { ok: true };
  } catch {
    return { ok: false, reason: "Kunne ikke tolke som JSON." };
  }
}

function validateApnsKey(pem: string): { ok: true } | { ok: false; reason: string } {
  const normalized = pem.replace(/\\n/g, "\n").trim();
  if (!normalized.includes("BEGIN") || !normalized.includes("PRIVATE KEY")) {
    return { ok: false, reason: "Mangler BEGIN/END PRIVATE KEY-blokk." };
  }
  let key: KeyObject;
  try {
    key = createPrivateKey({ key: normalized, format: "pem" });
  } catch (err) {
    return {
      ok: false,
      reason: "Klarte ikke å tolke PEM som privat nøkkel: " + String((err as Error).message ?? err).slice(0, 120),
    };
  }
  // APNS krever ECDSA P-256 (prime256v1 / secp256r1).
  if (key.asymmetricKeyType !== "ec") {
    return {
      ok: false,
      reason: "APNS krever en EC-nøkkel (P-256). Fikk type: " + String(key.asymmetricKeyType),
    };
  }
  const curve = (key.asymmetricKeyDetails as { namedCurve?: string } | undefined)?.namedCurve;
  if (curve && curve !== "prime256v1" && curve !== "P-256" && curve !== "secp256r1") {
    return {
      ok: false,
      reason: "APNS krever P-256 (prime256v1). Fikk kurve: " + curve,
    };
  }
  return { ok: true };
}

function isBase64Url(s: string): boolean {
  return /^[A-Za-z0-9_-]+$/.test(s);
}

function base64UrlDecodeLen(s: string): number | null {
  if (!isBase64Url(s)) return null;
  try {
    return Buffer.from(s, "base64url").length;
  } catch {
    return null;
  }
}

function validateVapid(publicKey: string, privateKey: string): { ok: true } | { ok: false; reason: string } {
  const pub = publicKey.trim();
  const priv = privateKey.trim();
  const pubLen = base64UrlDecodeLen(pub);
  if (pubLen === null) {
    return { ok: false, reason: "VAPID public key er ikke gyldig base64url." };
  }
  if (pubLen !== 65) {
    return {
      ok: false,
      reason: `VAPID public key må være 65 byte (ukomprimert P-256-punkt). Fikk ${pubLen} byte.`,
    };
  }
  const pubBuf = Buffer.from(pub, "base64url");
  if (pubBuf[0] !== 0x04) {
    return { ok: false, reason: "VAPID public key må starte med 0x04 (ukomprimert P-256-punkt)." };
  }
  const privLen = base64UrlDecodeLen(priv);
  if (privLen === null) {
    return { ok: false, reason: "VAPID private key er ikke gyldig base64url." };
  }
  if (privLen !== 32) {
    return {
      ok: false,
      reason: `VAPID private key må være 32 byte. Fikk ${privLen} byte.`,
    };
  }

  // Bruk ECDH til å derivere public-key fra private og sammenlign med
  // oppgitt public-key — eneste måten å bevise at de hører sammen.
  let derivedPub: Buffer;
  try {
    const ecdh = createECDH("prime256v1");
    ecdh.setPrivateKey(Buffer.from(priv, "base64url"));
    derivedPub = ecdh.getPublicKey();
  } catch (err) {
    return {
      ok: false,
      reason: "Klarte ikke å tolke VAPID-private-key som P-256-skalar: "
        + String((err as Error).message ?? err).slice(0, 120),
    };
  }
  if (!derivedPub.equals(pubBuf)) {
    return {
      ok: false,
      reason: "VAPID public key matcher ikke private key (ikke et gyldig nøkkelpar).",
    };
  }
  return { ok: true };
}

export function registerAdminPushConnectorRoutes(app: Express): void {
  // ---------- Status pr provider ----------
  app.get("/api/admin/connectors/push", requireAdmin, async (req: Request, res: Response) => {
    try {
      const tenantId = tenantIdOf(req);
      if (!tenantId) return res.status(400).json({ error: "missing_tenant" });

      const items: Array<Record<string, unknown>> = [];
      for (const provider of PUSH_PROVIDERS) {
        const install = await loadInstall(tenantId, provider);
        let secretsPresent: string[] = [];
        if (install) {
          const summaries = await listSecretsForConnector(install.id);
          secretsPresent = summaries.map((s) => s.key);
        }
        // En provider regnes som «konfigurert» når alle påkrevde
        // secret-nøkler finnes i SecretStore.
        const required = provider === "fcm"
          ? ["service_account_json"]
          : provider === "apns"
            ? ["auth_key", "key_id", "team_id"]
            : ["public_key", "private_key"];
        const configured = install != null && required.every((k) => secretsPresent.includes(k));

        items.push({
          provider,
          configured,
          envFallback: envHasSystemDefault(provider),
          status: install?.status ?? "inactive",
          config: install?.config ?? {},
          lastTestAt: install?.last_test_at ?? null,
          lastTestOk: install?.last_test_ok ?? null,
          lastTestMessage: install?.last_test_message ?? null,
          secretsPresent,
        });
      }
      res.json({ providers: items });
    } catch (err) {
      logger.error(TAG, "GET /push feilet", { error: String(err) });
      res.status(500).json({ error: "load_failed" });
    }
  });

  // ---------- Prune-info (Task #3133) ----------
  // Disse to rutene MÅ registreres FØR PUT /api/admin/connectors/push/:provider
  // fordi Express matcher literal-stier som /prune-settings etter den parametriserte
  // /:provider-ruten dersom den er registrert først.
  //
  // GET /prune-info — returnerer gjeldende retention-innstillinger OG siste
  // kjørings-splitt (deletedOk / deletedFailed) for admin-UI.
  app.get(
    "/api/admin/connectors/push/prune-info",
    requireAdmin,
    async (_req: Request, res: Response) => {
      try {
        const [settings, lastRun] = await Promise.all([
          getPushDeliveryLogRetentionSettings(),
          getPushDeliveryLogPruneLastRun(),
        ]);
        res.json({ settings, lastRun });
      } catch (err) {
        logger.error(TAG, "GET /push/prune-info feilet", { error: String(err) });
        res.status(500).json({ error: "load_failed" });
      }
    },
  );

  // PUT /prune-settings — lagrer retentionDays og failedRetentionDays i system_settings.
  // failedRetentionDays klampes opp til minst retentionDays på backend.
  app.put(
    "/api/admin/connectors/push/prune-settings",
    requireAdmin,
    async (req: Request, res: Response) => {
      try {
        const bodySchema = z.object({
          retentionDays: z
            .number()
            .int()
            .min(PUSH_DELIVERY_LOG_RETENTION_MIN_DAYS)
            .max(PUSH_DELIVERY_LOG_RETENTION_MAX_DAYS),
          failedRetentionDays: z
            .number()
            .int()
            .min(PUSH_DELIVERY_LOG_RETENTION_MIN_DAYS)
            .max(PUSH_DELIVERY_LOG_RETENTION_MAX_DAYS),
        });
        const parsed = bodySchema.safeParse(req.body);
        if (!parsed.success) {
          return res.status(422).json({ error: "validation_error", issues: parsed.error.issues });
        }
        const retentionDays = parsed.data.retentionDays;
        const failedRetentionDays = Math.max(parsed.data.failedRetentionDays, retentionDays);
        const actor = userIdOf(req);
        const next = pushDeliveryLogRetentionSchema.parse({
          retentionDays,
          failedRetentionDays,
          updatedAt: new Date().toISOString(),
          updatedBy: actor,
        });
        await storage.setSystemSetting(SYSTEM_SETTING_KEYS.PUSH_DELIVERY_LOG_RETENTION, next);
        res.json({ ok: true, retentionDays: next.retentionDays, failedRetentionDays: next.failedRetentionDays });
      } catch (err) {
        logger.error(TAG, "PUT /push/prune-settings feilet", { error: String(err) });
        res.status(500).json({ error: "save_failed", message: String(err).slice(0, 200) });
      }
    },
  );

  // ---------- Lagre / oppdater credentials ----------
  app.put("/api/admin/connectors/push/:provider", requireAdmin, async (req: Request, res: Response) => {
    try {
      const provider = req.params.provider;
      if (!isPushProvider(provider)) {
        return res.status(400).json({ error: "unknown_provider" });
      }
      const tenantId = tenantIdOf(req);
      if (!tenantId) return res.status(400).json({ error: "missing_tenant" });
      const actor = userIdOf(req);

      // Provider-spesifikk validering før vi rører DB.
      let secretsToWrite: Record<string, string> = {};
      let config: Record<string, unknown> = {};
      let displayName: string;

      if (provider === "fcm") {
        const parsed = fcmBodySchema.safeParse(req.body);
        if (!parsed.success) return res.status(422).json({ error: "validation_error", issues: parsed.error.issues });
        const v = validateFcm(parsed.data.serviceAccountJson);
        if (!v.ok) return res.status(422).json({ error: "invalid_credentials", reason: v.reason });
        secretsToWrite = { service_account_json: parsed.data.serviceAccountJson };
        displayName = "Firebase Cloud Messaging";
      } else if (provider === "apns") {
        const parsed = apnsBodySchema.safeParse(req.body);
        if (!parsed.success) return res.status(422).json({ error: "validation_error", issues: parsed.error.issues });
        const v = validateApnsKey(parsed.data.authKey);
        if (!v.ok) return res.status(422).json({ error: "invalid_credentials", reason: v.reason });
        secretsToWrite = {
          auth_key: parsed.data.authKey,
          key_id: parsed.data.keyId,
          team_id: parsed.data.teamId,
        };
        config = {
          default_bundle_id: parsed.data.defaultBundleId || null,
          host: parsed.data.host || "https://api.push.apple.com",
        };
        displayName = "Apple Push Notification service";
      } else {
        const parsed = webPushBodySchema.safeParse(req.body);
        if (!parsed.success) return res.status(422).json({ error: "validation_error", issues: parsed.error.issues });
        const v = validateVapid(parsed.data.publicKey, parsed.data.privateKey);
        if (!v.ok) return res.status(422).json({ error: "invalid_credentials", reason: v.reason });
        secretsToWrite = {
          public_key: parsed.data.publicKey.trim(),
          private_key: parsed.data.privateKey.trim(),
        };
        config = { subject: parsed.data.subject || "mailto:noreply@matrixcore.app" };
        displayName = "Web Push (VAPID)";
      }

      // Finn / opprett installasjons-rad.
      let install = await loadInstall(tenantId, provider);
      if (!install) {
        const frontId = await resolveAnchorFront(tenantId);
        if (!frontId) {
          return res.status(409).json({
            error: "no_front",
            message: "Tenanten må ha minst én aktiv front for å lagre push-credentials.",
          });
        }
        await db.insert(connectorsInstalled).values({
          frontId,
          kind: "notification",
          provider,
          displayName,
          status: "active",
          config,
          createdBy: actor,
        });
        install = await loadInstall(tenantId, provider);
        if (!install) return res.status(500).json({ error: "create_failed" });
        await recordAudit({
          connectorId: install.id,
          action: "installed",
          actorUserId: actor,
          details: { kind: "notification", provider },
        });
      } else {
        await db
          .update(connectorsInstalled)
          .set({
            config,
            displayName,
            status: "active",
            updatedAt: new Date(),
          })
          .where(eq(connectorsInstalled.id, install.id));
        await recordAudit({
          connectorId: install.id,
          action: "updated",
          actorUserId: actor,
          details: { provider },
        });
      }

      for (const [k, v] of Object.entries(secretsToWrite)) {
        await setSecret(install.id, k, v);
        await recordAudit({
          connectorId: install.id,
          action: "secret_rotated",
          actorUserId: actor,
          details: { key: k },
        });
      }

      invalidatePushCredentialCache(tenantId);
      res.json({ ok: true, connectorId: install.id });
    } catch (err) {
      logger.error(TAG, "PUT /push feilet", { error: String(err) });
      res.status(500).json({ error: "save_failed", message: String(err).slice(0, 200) });
    }
  });

  // ---------- Fjern override ----------
  app.delete("/api/admin/connectors/push/:provider", requireAdmin, async (req: Request, res: Response) => {
    try {
      const provider = req.params.provider;
      if (!isPushProvider(provider)) return res.status(400).json({ error: "unknown_provider" });
      const tenantId = tenantIdOf(req);
      if (!tenantId) return res.status(400).json({ error: "missing_tenant" });
      const install = await loadInstall(tenantId, provider);
      if (!install) return res.json({ ok: true, removed: false });
      await deleteAllSecretsFor(install.id);
      await db.delete(connectorsInstalled).where(eq(connectorsInstalled.id, install.id));
      await recordAudit({
        connectorId: install.id,
        action: "uninstalled",
        actorUserId: userIdOf(req),
        details: { provider },
      });
      invalidatePushCredentialCache(tenantId);
      res.json({ ok: true, removed: true });
    } catch (err) {
      logger.error(TAG, "DELETE /push feilet", { error: String(err) });
      res.status(500).json({ error: "delete_failed" });
    }
  });

  // ---------- Test-push ----------
  app.post("/api/admin/connectors/push/:provider/test", requireAdmin, async (req: Request, res: Response) => {
    try {
      const provider = req.params.provider;
      if (!isPushProvider(provider)) return res.status(400).json({ error: "unknown_provider" });
      const tenantId = tenantIdOf(req);
      const userId = userIdOf(req);
      if (!tenantId || !userId) return res.status(400).json({ error: "missing_tenant_or_user" });

      const osForProvider = provider === "fcm" ? "android" : provider === "apns" ? "ios" : "web";

      const devicesRes = await db.execute(sql`
        SELECT device_id, os
        FROM mobile_devices
        WHERE tenant_id = ${tenantId}
          AND user_id = ${userId}
          AND os = ${osForProvider}
          AND unregistered_at IS NULL
          AND push_token IS NOT NULL
        ORDER BY last_seen_at DESC
      `);
      const devices = (devicesRes.rows ?? []) as Array<{ device_id: string; os: string }>;
      if (devices.length === 0) {
        return res.status(409).json({
          error: "no_devices",
          message: `Ingen registrerte ${osForProvider}-enheter for din bruker. Par appen først under Mobil-app.`,
        });
      }

      // Tøm cache så vi alltid leser ferskeste credentials.
      invalidatePushCredentialCache(tenantId);

      const results: Array<{ deviceId: string; sent: number; failed: number; skipped: number; error?: string }> = [];
      let totalSent = 0;
      let totalFailed = 0;
      for (const d of devices) {
        const r = await sendPush(tenantId, { kind: "device", deviceId: d.device_id }, {
          title: "MatrixCORE — test-varsel",
          body: `Test fra Push-varsler-innstillinger (${provider}).`,
          data: { source: "push-onboarding-test" },
        });
        totalSent += r.sent;
        totalFailed += r.failed;
        results.push({
          deviceId: d.device_id,
          sent: r.sent,
          failed: r.failed,
          skipped: r.skipped,
          error: r.errors[0]?.reason,
        });
      }

      // Persistér siste test-resultat for status-raden i UI.
      const install = await loadInstall(tenantId, provider);
      if (install) {
        const ok = totalSent > 0 && totalFailed === 0;
        const msg = ok
          ? `Levert til ${totalSent} enhet(er).`
          : results.find((r) => r.error)?.error ?? "Ingen leveringer (sjekk credentials).";
        await db
          .update(connectorsInstalled)
          .set({
            lastTestAt: new Date(),
            lastTestOk: ok,
            lastTestMessage: msg.slice(0, 500),
            updatedAt: new Date(),
          })
          .where(eq(connectorsInstalled.id, install.id));
        await recordAudit({
          connectorId: install.id,
          action: "tested",
          actorUserId: userId,
          details: { provider, sent: totalSent, failed: totalFailed },
        });
      }

      res.json({
        ok: totalSent > 0 && totalFailed === 0,
        sent: totalSent,
        failed: totalFailed,
        deviceResults: results,
      });
    } catch (err) {
      logger.error(TAG, "POST /push/test feilet", { error: String(err) });
      res.status(500).json({ error: "test_failed", message: String(err).slice(0, 200) });
    }
  });

  // ---------- Siste leveringer (Task #3107 + #3119) ----------
  // Returnerer push-leveringer for (tenant, provider) med filtrering på
  // device_id, user_id, status, error_code og since-timestamp. Default
  // limit=20 (PushVarslerCard sin innebygde tabell), maks 200. Returnerer
  // også `failed24h` så provider-statuskortet alltid har telleren klar
  // uansett filter.
  //
  // Task #3119 — `format=csv` returnerer hele resultatet (opp til 10 000
  // rader) som CSV for revisjon. Filtrene over gjelder også for CSV.
  app.get(
    "/api/admin/connectors/push/:provider/deliveries",
    requireAdmin,
    async (req: Request, res: Response) => {
      try {
        const provider = req.params.provider;
        if (!isPushProvider(provider)) {
          return res.status(400).json({ error: "unknown_provider" });
        }
        const tenantId = tenantIdOf(req);
        if (!tenantId) return res.status(400).json({ error: "missing_tenant" });

        const querySchema = z.object({
          deviceId: z.string().trim().min(1).max(200).optional(),
          userId: z.string().trim().min(1).max(200).optional(),
          status: z.enum(["ok", "failed", "skipped"]).optional(),
          errorCode: z.string().trim().min(1).max(120).optional(),
          since: z
            .string()
            .trim()
            .min(1)
            .optional()
            .refine((v) => !v || !Number.isNaN(Date.parse(v)), {
              message: "since must be an ISO timestamp",
            }),
          limit: z.coerce.number().int().min(1).max(200).optional(),
          offset: z.coerce.number().int().min(0).max(100_000).optional(),
          format: z.enum(["json", "csv"]).optional(),
          q: z.string().trim().min(1).max(200).optional(),
        });
        const parsed = querySchema.safeParse(req.query);
        if (!parsed.success) {
          return res
            .status(422)
            .json({ error: "validation_error", issues: parsed.error.issues });
        }
        const f = parsed.data;
        const isCsv = f.format === "csv";
        const limit = isCsv ? 10_000 : f.limit ?? 20;
        const offset = isCsv ? 0 : f.offset ?? 0;

        const conds = [
          sql`tenant_id = ${tenantId}`,
          sql`provider = ${provider}`,
        ];
        if (f.deviceId) conds.push(sql`device_id = ${f.deviceId}`);
        if (f.userId) conds.push(sql`user_id = ${f.userId}`);
        if (f.status) conds.push(sql`status = ${f.status}`);
        if (f.errorCode) conds.push(sql`error_code = ${f.errorCode}`);
        if (f.since) {
          conds.push(sql`created_at >= ${new Date(f.since).toISOString()}`);
        }
        if (f.q) {
          const like = `%${f.q}%`;
          conds.push(sql`(
            device_id ILIKE ${like}
            OR user_id ILIKE ${like}
            OR error_code ILIKE ${like}
            OR error_message ILIKE ${like}
          )`);
        }
        const whereSql = sql.join(conds, sql` AND `);

        const rowsRes = await db.execute(sql`
          SELECT id, status, device_id, user_id, error_code, error_message, created_at
          FROM push_delivery_log
          WHERE ${whereSql}
          ORDER BY created_at DESC
          LIMIT ${limit} OFFSET ${offset}
        `);

        type Row = {
          id: string;
          status: string;
          device_id: string | null;
          user_id: string | null;
          error_code: string | null;
          error_message: string | null;
          created_at: string | Date;
        };
        const rows = (rowsRes.rows ?? []) as Row[];

        if (isCsv) {
          const esc = (v: unknown): string => {
            if (v == null) return "";
            const s = v instanceof Date ? v.toISOString() : String(v);
            if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
            return s;
          };
          const header = [
            "id",
            "created_at",
            "provider",
            "status",
            "device_id",
            "user_id",
            "error_code",
            "error_message",
          ].join(",");
          const body = rows
            .map((r) =>
              [
                r.id,
                r.created_at instanceof Date
                  ? r.created_at.toISOString()
                  : r.created_at,
                provider,
                r.status,
                r.device_id ?? "",
                r.user_id ?? "",
                r.error_code ?? "",
                r.error_message ?? "",
              ]
                .map(esc)
                .join(","),
            )
            .join("\n");
          const ts = new Date().toISOString().replace(/[:.]/g, "-");
          res.setHeader("Content-Type", "text/csv; charset=utf-8");
          res.setHeader(
            "Content-Disposition",
            `attachment; filename="push-deliveries-${provider}-${ts}.csv"`,
          );
          return res.send(`${header}\n${body}\n`);
        }

        const [countRes, failedRes] = await Promise.all([
          db.execute(sql`
            SELECT COUNT(*)::int AS total
            FROM push_delivery_log
            WHERE ${whereSql}
          `),
          db.execute(sql`
            SELECT COUNT(*)::int AS failed_24h
            FROM push_delivery_log
            WHERE tenant_id = ${tenantId}
              AND provider = ${provider}
              AND status = 'failed'
              AND created_at >= NOW() - INTERVAL '24 hours'
          `),
        ]);

        const deliveries = rows.map((row) => ({
          id: row.id,
          status: row.status,
          deviceId: row.device_id,
          userId: row.user_id,
          errorCode: row.error_code,
          errorMessage: row.error_message,
          createdAt:
            row.created_at instanceof Date
              ? row.created_at.toISOString()
              : String(row.created_at),
        }));
        const total =
          ((countRes.rows ?? [])[0] as { total?: number } | undefined)?.total ?? 0;
        const failed24h =
          ((failedRes.rows ?? [])[0] as { failed_24h?: number } | undefined)
            ?.failed_24h ?? 0;

        res.json({
          provider,
          failed24h,
          deliveries,
          total,
          limit,
          offset,
          hasMore: offset + deliveries.length < total,
        });
      } catch (err) {
        logger.error(TAG, "GET /push/deliveries feilet", { error: String(err) });
        res.status(500).json({ error: "load_failed" });
      }
    },
  );

  // Unused import-stiller: deleteSecret er beholdt for fremtidig per-felt-
  // sletting via UI — referer det her slik at linteren ikke fjerner det.
  void deleteSecret;
  void and;
  void connectorSecrets;
}
