// Task #2491 — /api/v1/iap/validate — In-app-purchase receipt-validering.
//
// Apple App Store + Google Play Billing kvitteringer verifiseres mot
// hver sin verify-API. Ved suksess: opprett/oppdater membership-rad
// koblet til kunde, og returner entitlement-data appen kan bruke for
// å låse opp innhold uten å vente på server-roundtrip neste gang.
//
// Idempotency: (tenant_id, provider, transaction_id) er unik. Re-validering
// av samme kvittering gir samme respons (200 OK med eksisterende rad).
// Tenant-id er med i nøkkelen for å garantere multi-tenant-isolasjon: en
// tenants ON CONFLICT-upsert kan aldri overskrive en annen tenants rad.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { sql } from "drizzle-orm";
import { db } from "../../db";
import { requireBaasKey, requireScope } from "../middleware/api-key-auth";
import { idempotencyMiddleware } from "../middleware/idempotency";
import { rateLimitMiddleware } from "../middleware/rate-limit";
import { ApiProblem, sendProblem, problemFromError } from "../middleware/problem-details";
import { requireApiContext } from "../helpers";
import { logger } from "../../logger";

const validateSchema = z.object({
  provider: z.enum(["apple", "google"]),
  // Apple: base64-encoded receipt-data (StoreKit 1) eller signed-JWS (StoreKit 2).
  // Google: purchase token fra Play Billing.
  receipt: z.string().min(8),
  productId: z.string().min(1),
  customerId: z.string().optional(),
  // Google trenger package name for å slå opp produkt.
  packageName: z.string().optional(),
  // Hvilken membership-tier kjøpet skal gi. Server validerer at tier
  // tilhører kallerens tenant.
  membershipTierId: z.string().optional(),
});

interface AppleVerifyResponse {
  status: number;
  receipt?: { in_app?: Array<{ transaction_id: string; product_id: string; purchase_date_ms?: string; expires_date_ms?: string; cancellation_date_ms?: string }> };
  latest_receipt_info?: Array<{ transaction_id: string; original_transaction_id?: string; product_id: string; purchase_date_ms?: string; expires_date_ms?: string; cancellation_date_ms?: string }>;
}

async function verifyApple(receipt: string): Promise<{ ok: boolean; data?: AppleVerifyResponse; error?: string }> {
  const password = process.env.APPLE_IAP_SHARED_SECRET;
  // Prøv prod først, fall tilbake til sandbox hvis status=21007.
  const tryUrl = async (url: string) => {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ "receipt-data": receipt, password, "exclude-old-transactions": true }),
    });
    return await res.json() as AppleVerifyResponse;
  };
  try {
    let data = await tryUrl("https://buy.itunes.apple.com/verifyReceipt");
    if (data.status === 21007) {
      data = await tryUrl("https://sandbox.itunes.apple.com/verifyReceipt");
    }
    if (data.status !== 0) {
      return { ok: false, error: `apple_status_${data.status}` };
    }
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: `apple_verify_exception:${String(err)}` };
  }
}

interface GoogleVerifyResponse {
  productId?: string;
  purchaseTimeMillis?: string;
  expiryTimeMillis?: string;
  orderId?: string;
  purchaseState?: number;
}

async function verifyGoogle(
  receipt: string,
  productId: string,
  packageName: string,
): Promise<{ ok: boolean; data?: GoogleVerifyResponse; error?: string }> {
  const accessToken = process.env.GOOGLE_PLAY_ACCESS_TOKEN;
  if (!accessToken) return { ok: false, error: "google_no_credentials" };
  try {
    const url = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(packageName)}/purchases/subscriptions/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(receipt)}`;
    const res = await fetch(url, {
      headers: { authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) {
      return { ok: false, error: `google_${res.status}` };
    }
    const data = (await res.json()) as GoogleVerifyResponse;
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: `google_verify_exception:${String(err)}` };
  }
}

export function registerIapV1(app: Express): void {
  app.post(
    "/api/v1/iap/validate",
    requireBaasKey, rateLimitMiddleware, requireScope("iap:write"), idempotencyMiddleware,
    async (req: Request, res: Response) => {
      try {
        const ctx = requireApiContext(req);
        const parsed = validateSchema.safeParse(req.body);
        if (!parsed.success) {
          throw new ApiProblem({
            status: 422, code: "validation_error", title: "Invalid IAP payload",
            errors: parsed.error.issues.map((i) => ({ field: i.path.join("."), message: i.message })),
          });
        }
        const p = parsed.data;

        // Verify membership-tier tilhører tenant før vi kjører verify-API.
        // Vi henter også metadata.iap_product_ids[provider] som er en
        // explicit allow-list av produkt-IDer som har lov til å gi denne
        // tier-en. Uten allow-list nekter vi membership-grant (security:
        // hindrer entitlement-escalation hvor en gyldig kvittering for
        // ett produkt brukes til å låse opp en annen tier).
        let tierRow: { id: string; iap_product_ids: string[] } | null = null;
        if (p.membershipTierId) {
          const tr = await db.execute(sql`
            SELECT id, COALESCE(metadata->'iap_product_ids'->${p.provider}, '[]'::jsonb) AS iap_product_ids
            FROM membership_tiers
            WHERE id = ${p.membershipTierId} AND tenant_id = ${ctx.tenantId}
            LIMIT 1
          `);
          const raw = ((tr as unknown as { rows?: Array<{ id: string; iap_product_ids: unknown }> }).rows ?? [])[0];
          if (!raw) {
            throw new ApiProblem({ status: 404, code: "tier_not_found", title: "Membership tier not found" });
          }
          const allow = Array.isArray(raw.iap_product_ids)
            ? raw.iap_product_ids.filter((x): x is string => typeof x === "string")
            : [];
          tierRow = { id: raw.id, iap_product_ids: allow };
        }

        // Verify mot Apple/Google.
        let txnId: string;
        let originalTxnId: string | null = null;
        let purchasedAt: Date | null = null;
        let expiresAt: Date | null = null;
        let verifyPayload: unknown = null;
        let verifyError: string | null = null;
        // Server-bekreftet produkt-id (fra provider-respons, IKKE fra
        // klient-input). Brukes til å håndheve tier-allow-list.
        let verifiedProductId: string | null = null;
        let entitlementActive = false;

        if (p.provider === "apple") {
          const v = await verifyApple(p.receipt);
          verifyPayload = v.data ?? null;
          if (!v.ok || !v.data) {
            verifyError = v.error ?? "apple_unknown";
          } else {
            const last = v.data.latest_receipt_info?.[0] ?? v.data.receipt?.in_app?.[0];
            if (!last) {
              verifyError = "apple_no_transaction";
            } else {
              // Strict produkt-match: klient-oppgitt productId må matche
              // det Apple bekreftet. Hindrer at en gyldig kvittering for
              // ett produkt brukes til å hevde et annet.
              if (last.product_id !== p.productId) {
                verifyError = `apple_product_mismatch:${last.product_id}`;
              } else if (last.cancellation_date_ms) {
                verifyError = "apple_cancelled";
              } else {
                txnId = last.transaction_id;
                verifiedProductId = last.product_id;
                const rawOrig = (last as { original_transaction_id?: string }).original_transaction_id;
                originalTxnId = typeof rawOrig === "string" && rawOrig.length > 0 ? rawOrig : null;
                if (last.purchase_date_ms) purchasedAt = new Date(parseInt(last.purchase_date_ms, 10));
                if (last.expires_date_ms) expiresAt = new Date(parseInt(last.expires_date_ms, 10));
                // Subscription er aktiv hvis expiry mangler (non-consumable)
                // eller er i fremtiden.
                entitlementActive = !expiresAt || expiresAt.getTime() > Date.now();
                if (!entitlementActive) verifyError = "apple_expired";
              }
            }
          }
        } else {
          if (!p.packageName) {
            throw new ApiProblem({ status: 422, code: "missing_package_name", title: "packageName required for google" });
          }
          const v = await verifyGoogle(p.receipt, p.productId, p.packageName);
          verifyPayload = v.data ?? null;
          if (!v.ok || !v.data) {
            verifyError = v.error ?? "google_unknown";
          } else {
            // Google purchaseState: 0=purchased, 1=cancelled, 2=pending.
            if (v.data.purchaseState != null && v.data.purchaseState !== 0) {
              verifyError = `google_purchase_state_${v.data.purchaseState}`;
            } else if (v.data.productId && v.data.productId !== p.productId) {
              verifyError = `google_product_mismatch:${v.data.productId}`;
            } else {
              txnId = v.data.orderId ?? p.receipt.slice(0, 64);
              verifiedProductId = v.data.productId ?? p.productId;
              if (v.data.purchaseTimeMillis) purchasedAt = new Date(parseInt(v.data.purchaseTimeMillis, 10));
              if (v.data.expiryTimeMillis) expiresAt = new Date(parseInt(v.data.expiryTimeMillis, 10));
              entitlementActive = !expiresAt || expiresAt.getTime() > Date.now();
              if (!entitlementActive) verifyError = "google_expired";
            }
          }
        }

        const status = verifyError ? "failed" : "verified";
        const finalTxnId = (typeof (txnId! as string) === "string" ? (txnId! as string) : p.receipt.slice(0, 64));

        // Idempotent upsert pr (provider, transaction_id).
        const upserted = await db.execute(sql`
          INSERT INTO iap_receipts (
            tenant_id, provider, transaction_id, original_transaction_id,
            product_id, product_type, customer_id, membership_tier_id,
            status, raw_receipt, verify_response, purchased_at, expires_at
          ) VALUES (
            ${ctx.tenantId}, ${p.provider}, ${finalTxnId}, ${originalTxnId},
            ${p.productId}, 'subscription', ${p.customerId ?? null}, ${p.membershipTierId ?? null},
            ${status}, ${p.receipt}, ${JSON.stringify(verifyPayload)}::jsonb,
            ${purchasedAt}, ${expiresAt}
          )
          ON CONFLICT (tenant_id, provider, transaction_id) DO UPDATE SET
            status = EXCLUDED.status,
            verify_response = EXCLUDED.verify_response,
            expires_at = COALESCE(EXCLUDED.expires_at, iap_receipts.expires_at),
            updated_at = NOW()
          RETURNING *
        `);
        const receiptRow = ((upserted as unknown as { rows?: Array<Record<string, unknown>> }).rows ?? [])[0];

        if (verifyError) {
          logger.warn("iap", "Receipt verification failed", { tenantId: ctx.tenantId, provider: p.provider, error: verifyError });
          throw new ApiProblem({
            status: 422, code: "iap_verification_failed", title: "Receipt verification failed",
            detail: verifyError,
          });
        }

        // Grant membership hvis kunde + tier ble oppgitt OG tier'ens
        // allow-list inkluderer det server-bekreftede produktet OG
        // entitlement er aktiv. Uten allow-list (tom liste) nekter vi
        // grant — security-default.
        let membershipId: string | null = null;
        let entitlementSkippedReason: string | null = null;
        const productAllowed =
          tierRow != null &&
          verifiedProductId != null &&
          tierRow.iap_product_ids.includes(verifiedProductId);
        if (p.customerId && tierRow && !productAllowed) {
          entitlementSkippedReason = "product_not_in_tier_allowlist";
          logger.warn("iap", "Receipt verified but product not in tier allow-list", {
            tenantId: ctx.tenantId, tierId: tierRow.id, verifiedProductId,
          });
        }
        if (p.customerId && tierRow && productAllowed && entitlementActive) {
          const m = await db.execute(sql`
            INSERT INTO memberships (
              tenant_id, customer_id, tier_id, status,
              current_period_start, current_period_end,
              provider_subscription_ref, metadata
            ) VALUES (
              ${ctx.tenantId}, ${p.customerId}, ${tierRow.id}, 'active',
              ${purchasedAt ?? new Date()}, ${expiresAt},
              ${`iap:${p.provider}:${finalTxnId}`},
              ${JSON.stringify({ source: "iap", provider: p.provider, productId: p.productId })}::jsonb
            )
            RETURNING id
          `).catch(async () => {
            // Faller tilbake til UPDATE hvis det allerede finnes en aktiv
            // membership for samme (tenant, customer, tier).
            const existing = await db.execute(sql`
              SELECT id FROM memberships
              WHERE tenant_id = ${ctx.tenantId}
                AND customer_id = ${p.customerId}
                AND tier_id = ${tierRow!.id}
              ORDER BY created_at DESC LIMIT 1
            `);
            const existingRow = ((existing as unknown as { rows?: Array<{ id: string }> }).rows ?? [])[0];
            if (existingRow) {
              await db.execute(sql`
                UPDATE memberships SET
                  status = 'active',
                  current_period_end = COALESCE(${expiresAt}, current_period_end),
                  provider_subscription_ref = ${`iap:${p.provider}:${finalTxnId}`},
                  updated_at = NOW()
                WHERE id = ${existingRow.id}
              `);
              return { rows: [existingRow] };
            }
            return { rows: [] };
          });
          membershipId = (((m as unknown as { rows?: Array<{ id: string }> }).rows) ?? [])[0]?.id ?? null;

          if (membershipId && receiptRow) {
            await db.execute(sql`
              UPDATE iap_receipts SET membership_id = ${membershipId}
              WHERE id = ${receiptRow.id as string}
            `).catch(() => {});
          }
        }

        res.json({
          data: {
            id: receiptRow?.id,
            status,
            transaction_id: finalTxnId,
            product_id: verifiedProductId ?? p.productId,
            membership_id: membershipId,
            expires_at: expiresAt,
            entitlement_skipped: entitlementSkippedReason,
          },
        });
      } catch (err) {
        sendProblem(res, problemFromError(err, req));
      }
    },
  );
}
