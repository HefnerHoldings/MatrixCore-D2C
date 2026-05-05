// Task #753 — Admin-API for checkout-migrasjons-helse og roll-back.
import type { Express, Request, Response } from "express";
import { z } from "zod";
import { db } from "../db";
import { eq, sql } from "drizzle-orm";
import { fronts, CHECKOUT_PROVIDERS, CHECKOUT_PROVIDER_LABELS, type CheckoutProvider } from "@shared/schema/fronts";
import { requireAdmin, userCanAccessFront } from "../auth";
import { asyncHandler } from "./shared";
import { logger } from "../logger";
import { resolveProvider } from "../services/payments/registry";

async function isProviderConfigured(frontId: string | null, providerKey: "vipps" | "kustom"): Promise<boolean> {
  try {
    await resolveProvider(frontId, providerKey);
    return true;
  } catch {
    return false;
  }
}

const providerSchema = z.object({
  provider: z.enum(CHECKOUT_PROVIDERS),
});

export function registerCheckoutMigrationRoutes(app: Express): void {
  app.get(
    "/api/admin/checkout-migration/health",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const frontRows = await db
        .select({
          id: fronts.id,
          slug: fronts.slug,
          name: fronts.name,
          isActive: fronts.isActive,
          isDefault: fronts.isDefault,
          checkoutProvider: fronts.checkoutProvider,
          checkoutLastSuccessAt: fronts.checkoutLastSuccessAt,
          checkoutLastSuccessProvider: fronts.checkoutLastSuccessProvider,
        })
        .from(fronts)
        .orderBy(fronts.name);

      const visibleFronts = frontRows.filter((f) => userCanAccessFront(req, f.id));

      const recentRows = await db.execute(sql`
        SELECT front_id AS "frontId",
               payment_method AS "paymentMethod",
               COUNT(*)::int AS "count",
               MAX(created_at) AS "lastAt"
          FROM orders
         WHERE created_at > now() - interval '24 hours'
           AND payment_status IN ('paid', 'captured', 'authorized')
         GROUP BY front_id, payment_method
      `);

      const recentByFront = new Map<string, Array<{ paymentMethod: string | null; count: number; lastAt: string | null }>>();
      for (const r of recentRows.rows as Array<{ frontId: string | null; paymentMethod: string | null; count: number; lastAt: string | null }>) {
        const key = r.frontId ?? "_null";
        const arr = recentByFront.get(key) ?? [];
        arr.push({ paymentMethod: r.paymentMethod, count: r.count, lastAt: r.lastAt });
        recentByFront.set(key, arr);
      }

      // Task #1077 — Kustom webhook-helsesjekk: sist mottatt webhook,
      // antall webhooks siste 24t, og antall signaturfeil siste 24t. Leser
      // fra payment_events (eventType='webhook_signature_failed' for 401-feil,
      // alle andre kustom-events teller som mottatt).
      const kustomLastRows = await db.execute(sql`
        SELECT DISTINCT ON (front_id)
               front_id      AS "frontId",
               event_type    AS "eventType",
               created_at    AS "lastAt"
          FROM payment_events
         WHERE payment_method_code = 'kustom'
           AND event_type <> 'webhook_signature_failed'
         ORDER BY front_id, created_at DESC
      `);
      const kustomCountRows = await db.execute(sql`
        SELECT front_id AS "frontId",
               COUNT(*) FILTER (WHERE event_type <> 'webhook_signature_failed')::int AS "received24h",
               COUNT(*) FILTER (WHERE event_type  = 'webhook_signature_failed')::int AS "signatureFails24h"
          FROM payment_events
         WHERE payment_method_code = 'kustom'
           AND created_at > now() - interval '24 hours'
         GROUP BY front_id
      `);
      const kustomLastByFront = new Map<string, { eventType: string | null; lastAt: string | null }>();
      for (const r of kustomLastRows.rows as Array<{ frontId: string | null; eventType: string | null; lastAt: string | null }>) {
        kustomLastByFront.set(r.frontId ?? "_null", { eventType: r.eventType, lastAt: r.lastAt });
      }
      const kustomCountByFront = new Map<string, { received24h: number; signatureFails24h: number }>();
      for (const r of kustomCountRows.rows as Array<{ frontId: string | null; received24h: number; signatureFails24h: number }>) {
        kustomCountByFront.set(r.frontId ?? "_null", { received24h: r.received24h, signatureFails24h: r.signatureFails24h });
      }

      const now = Date.now();
      const readiness = await Promise.all(
        visibleFronts.map(async (f) => ({
          id: f.id,
          vippsConfigured: await isProviderConfigured(f.id, "vipps"),
          kustomConfigured: await isProviderConfigured(f.id, "kustom"),
        })),
      );
      const readyMap = new Map(readiness.map((r) => [r.id, r]));
      const out = visibleFronts.map((f) => {
        const provider = (f.checkoutProvider as CheckoutProvider | null) ?? "vipps_checkout";
        const recent = recentByFront.get(f.id) ?? [];
        const lastSuccess = f.checkoutLastSuccessAt ? new Date(f.checkoutLastSuccessAt).getTime() : null;
        const ageHours = lastSuccess ? Math.round((now - lastSuccess) / 3_600_000) : null;
        const ready = readyMap.get(f.id) ?? { vippsConfigured: false, kustomConfigured: false };
        const activeReady = provider === "kustom" ? ready.kustomConfigured : ready.vippsConfigured;
        let health: "ok" | "warn" | "crit" | "unknown" = "unknown";
        if (!activeReady) health = "crit";
        else if (ageHours == null) health = "unknown";
        else if (ageHours <= 24) health = "ok";
        else if (ageHours <= 72) health = "warn";
        else health = "crit";
        const kLast = kustomLastByFront.get(f.id) ?? { eventType: null, lastAt: null };
        const kCount = kustomCountByFront.get(f.id) ?? { received24h: 0, signatureFails24h: 0 };
        return {
          id: f.id,
          slug: f.slug,
          name: f.name,
          isActive: f.isActive,
          isDefault: f.isDefault,
          provider,
          providerLabel: CHECKOUT_PROVIDER_LABELS[provider],
          lastSuccessAt: f.checkoutLastSuccessAt,
          lastSuccessProvider: f.checkoutLastSuccessProvider,
          ageHours,
          health,
          recentOrders: recent,
          providerReady: activeReady,
          vippsConfigured: ready.vippsConfigured,
          kustomConfigured: ready.kustomConfigured,
          kustomWebhook: {
            lastReceivedAt: kLast.lastAt,
            lastEventType: kLast.eventType,
            received24h: kCount.received24h,
            signatureFails24h: kCount.signatureFails24h,
          },
        };
      });

      // Task #1077 — globale tellere på tvers av synlige fronter (også
      // null-frontens "default"-bucket teller med via _null-nøkkelen).
      const nullKLast = kustomLastByFront.get("_null");
      const nullKCount = kustomCountByFront.get("_null") ?? { received24h: 0, signatureFails24h: 0 };
      let totalReceived24h = nullKCount.received24h;
      let totalSignatureFails24h = nullKCount.signatureFails24h;
      let globalLastReceivedAt: string | null = nullKLast?.lastAt ?? null;
      let globalLastEventType: string | null = nullKLast?.eventType ?? null;
      for (const f of out) {
        totalReceived24h += f.kustomWebhook.received24h;
        totalSignatureFails24h += f.kustomWebhook.signatureFails24h;
        const candidate = f.kustomWebhook.lastReceivedAt;
        if (candidate && (!globalLastReceivedAt || new Date(candidate).getTime() > new Date(globalLastReceivedAt).getTime())) {
          globalLastReceivedAt = candidate;
          globalLastEventType = f.kustomWebhook.lastEventType;
        }
      }

      const summary = {
        total: out.length,
        onKustom: out.filter((f) => f.provider === "kustom").length,
        onVipps: out.filter((f) => f.provider === "vipps_checkout").length,
        crit: out.filter((f) => f.health === "crit").length,
        warn: out.filter((f) => f.health === "warn").length,
        kustomWebhook: {
          lastReceivedAt: globalLastReceivedAt,
          lastEventType: globalLastEventType,
          received24h: totalReceived24h,
          signatureFails24h: totalSignatureFails24h,
        },
      };

      res.json({ ok: true, summary, fronts: out, providers: CHECKOUT_PROVIDERS });
    }),
  );

  app.post(
    "/api/admin/checkout-migration/fronts/:id/provider",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const parsed = providerSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ ok: false, message: "ugyldig provider-verdi" });
        return;
      }
      const { provider } = parsed.data;
      // Front-isolering: bekreft at kalleren faktisk eier fronten før
      // vi rører checkout_provider-kolonnen.
      if (!userCanAccessFront(req, req.params.id)) {
        res.status(403).json({ ok: false, message: "front_mismatch" });
        return;
      }
      // Provider-readiness: blokker bytte til en provider som ikke er
      // konfigurert for denne fronten (ellers feiler første checkout-forsøk
      // med provider_not_configured). Tillat alltid roll-back til vipps_checkout.
      const targetKey = provider === "kustom" ? "kustom" : "vipps";
      const ready = await isProviderConfigured(req.params.id, targetKey);
      const allowOverride = req.body?.force === true;
      if (!ready && !allowOverride) {
        res.status(409).json({
          ok: false,
          message: `provider_not_configured`,
          provider,
          hint: "Sett opp provider-config for denne fronten (admin → betalings-providers) før migrering. Bruk { force: true } for å overstyre.",
        });
        return;
      }
      const updated = await db
        .update(fronts)
        .set({ checkoutProvider: provider, updatedAt: new Date() })
        .where(eq(fronts.id, req.params.id))
        .returning({ id: fronts.id, name: fronts.name, checkoutProvider: fronts.checkoutProvider });

      if (updated.length === 0) {
        res.status(404).json({ ok: false, message: "front ikke funnet" });
        return;
      }
      const actor = (req as Request & { user?: { email?: string } }).user?.email ?? "admin";
      logger.info(
        "CheckoutMigration",
        `front ${updated[0].name} (${updated[0].id}) → ${provider} av ${actor}`,
      );
      res.json({ ok: true, front: updated[0] });
    }),
  );

  logger.info("Routes", "Checkout-migration routes registered (Task #753)");
}
