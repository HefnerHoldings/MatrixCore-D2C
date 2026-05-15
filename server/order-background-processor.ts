import { storage } from "./storage";
import { createSubscriptionOrder } from "./woocommerce";
import { sendFraudAlert, sendOrderConfirmationEmail } from "./email";
import { sendOrderConfirmationSMS } from "./sms";
import { createPendingConversion } from "./delayed-conversion";
import { broadcast } from "./websocket";
import { createAdminNotification } from "./notifications";
import { logger } from "./logger";
import { invalidateOrderCaches, invalidateNewsletterCaches } from "./cache";

const MAX_WOO_RETRIES = 3;
const WOO_RETRY_DELAY_MS = 5000;

export interface BackgroundOrderContext {
  localOrderId: string;
  orderData: {
    firstName: string;
    lastName: string;
    address: string;
    zipCode: string;
    city: string;
    email: string;
    phone: string;
    utmSource?: string | null;
    utmMedium?: string | null;
    utmCampaign?: string | null;
    utmTerm?: string | null;
    utmContent?: string | null;
    referrer?: string | null;
    landingPage?: string | null;
    gclid?: string | null;
    fbclid?: string | null;
  };
  fraudResult: {
    score: number;
    flags: string[];
    shouldHold: boolean;
  };
  orderValue: number;
  clientIp: string;
  clientUa: string;
  visitorId?: string | null;
  fbc?: string | null;
  fbp?: string | null;
  baseUrl: string;
  // Task #194 — populated only when the order opened an internal
  // subscription. Used by the confirmation email to render the right
  // "what happens next" block (next delivery date, manage/cancel link)
  // instead of the legacy hardcoded copy. Non-subscription orders leave
  // this null and the email omits the subscription block entirely.
  subscription?: {
    subscriptionId: string;
    planName: string;
    nextBillingAt: Date | null;
    nextBillingPriceText: string;
    cycleText: string;
    termsText: string;
  } | null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function processOrderInBackground(ctx: BackgroundOrderContext): void {
  setImmediate(() => {
    runBackgroundTasks(ctx).catch((err) => {
      logger.error("BackgroundOrder", `Unhandled error for order ${ctx.localOrderId}`, {
        error: err instanceof Error ? err.message : String(err),
      });
    });
  });
}

async function runBackgroundTasks(ctx: BackgroundOrderContext): Promise<void> {
  const { localOrderId, orderData, fraudResult, orderValue } = ctx;

  await runAbandonedCartRecovery(orderData.email, localOrderId);

  await runNewsletterSignup(orderData);

  if (fraudResult.shouldHold) {
    await handleFraudHeldBackground(ctx);
    return;
  }

  const wooResult = await syncWooCommerceWithRetry(ctx);

  if (wooResult.success && wooResult.orderId) {
    await storage.updateOrderWooId(localOrderId, wooResult.orderId.toString());
    await storage.updateOrderStatus(localOrderId, "woo_created");
    invalidateOrderCaches();

    broadcast("order:new", {
      orderId: localOrderId,
      wooOrderId: wooResult.orderId,
      status: "completed",
      value: orderValue,
    });

    await sendConfirmationEmailSafe(ctx, wooResult.orderId);

    await createPendingConversionSafe(ctx, wooResult.orderId);

    // Task #453 — Lojalitet & affiliate. Begge kallene er idempotente per
    // (kunde,ordre) / (partner,ordre), så det er trygt å re-kjøre dem ved
    // re-prosessering. Feil her må ikke ødelegge selve ordre-flyten.
    await awardLoyaltyForOrderSafe(ctx, orderValue);
    await attributeAffiliateCommissionSafe(ctx, orderValue);
  } else {
    await storage.updateOrderStatus(localOrderId, "woo_failed");
    invalidateOrderCaches();
    logger.error("BackgroundOrder", `WooCommerce failed for order ${localOrderId}`, {
      error: wooResult.error || "unknown",
    });

    broadcast("order:new", {
      orderId: localOrderId,
      status: "woo_failed",
      value: orderValue,
    });

    try {
      await createAdminNotification(
        "woo_error",
        `WooCommerce-feil: ordre ${localOrderId}`,
        `Kunne ikke opprette ordre i WooCommerce etter ${MAX_WOO_RETRIES} forsøk: ${wooResult.error || "ukjent feil"}`,
        `/admin/system?sub=drift&orderId=${localOrderId}`,
      );
    } catch {}
  }
}

async function handleFraudHeldBackground(ctx: BackgroundOrderContext): Promise<void> {
  const { localOrderId, orderData, fraudResult, orderValue } = ctx;

  try {
    const adminUser = await storage.getUserByUsername("admin");
    if (adminUser?.email) {
      const localOrder = await storage.getOrderById(localOrderId);
      if (localOrder) {
        await sendFraudAlert(
          {
            id: localOrder.id,
            firstName: localOrder.firstName,
            lastName: localOrder.lastName,
            phone: localOrder.phone,
            email: localOrder.email,
            fraudScore: localOrder.fraudScore || 0,
            fraudFlags: localOrder.fraudFlags || null,
            orderValue: localOrder.orderValue || orderValue,
            createdAt: localOrder.createdAt,
          },
          adminUser.email,
        );
      }
    }
  } catch (emailErr) {
    logger.error("BackgroundOrder", `Failed to send fraud alert for order ${localOrderId}`, {
      error: emailErr instanceof Error ? emailErr.message : String(emailErr),
    });
  }

  broadcast("fraud:alert", {
    orderId: localOrderId,
    score: fraudResult.score,
    flags: fraudResult.flags,
  });

  broadcast("order:new", {
    orderId: localOrderId,
    status: "fraud_held",
    value: orderValue,
  });

  try {
    await createAdminNotification(
      "fraud_flag",
      `Svindel-flagg: ordre ${localOrderId}`,
      `Score ${fraudResult.score} — ${fraudResult.flags.join(", ")}. ${orderData.firstName} ${orderData.lastName}`,
      `/admin/salg?sub=svindel&orderId=${localOrderId}`,
    );
  } catch {}

  try {
    if (orderData.email) {
      // Task #950 — videreformidle valgt visnings-valuta + locale + kurser
      // til pending-eposten så total-beløpet rendres som «€X (kr Y)» når
      // kunden valgte en annen valuta i kassen. Best-effort: feil her må
      // ikke hindre at selve pending-varselet sendes.
      const { sendOrderPendingEmail } = await import("./email");
      const { loadOrderDisplayContext } = await import("./services/order-currency-format");
      const ccyCtx = await loadOrderDisplayContext(localOrderId);
      // Task #2248 — slå opp ordrens front for branding av pending-mail.
      let orderFrontId: string | null = null;
      try {
        const { db: _db } = await import("./db");
        const { sql: _sql } = await import("drizzle-orm");
        const r = await _db.execute<{ front_id: string | null }>(
          _sql`SELECT front_id FROM orders WHERE id = ${localOrderId} LIMIT 1`,
        );
        const arr = (r as unknown as { rows?: { front_id: string | null }[] }).rows
          ?? (r as unknown as { front_id: string | null }[]);
        orderFrontId = arr?.[0]?.front_id ?? null;
      } catch { /* best-effort */ }
      await sendOrderPendingEmail(orderData.email, orderData.firstName, {
        totalPrice: orderValue,
        displayCurrency: ccyCtx.displayCurrency,
        displayLocale: ccyCtx.displayLocale,
        currencyRates: ccyCtx.currencyRates,
      }, orderFrontId);
    }
  } catch (pendingEmailErr) {
    logger.error("BackgroundOrder", `Failed to send order pending email for ${localOrderId}`, {
      error: pendingEmailErr instanceof Error ? pendingEmailErr.message : String(pendingEmailErr),
    });
  }
}

async function syncWooCommerceWithRetry(
  ctx: BackgroundOrderContext,
): Promise<{ success: boolean; orderId?: number; error?: string }> {
  const { localOrderId, orderData } = ctx;
  let lastError = "";

  for (let attempt = 1; attempt <= MAX_WOO_RETRIES; attempt++) {
    try {
      await storage.incrementOrderRetryCount(localOrderId);
    } catch {}

    const result = await createSubscriptionOrder(orderData);

    if (result.success) {
      logger.info("BackgroundOrder", `WooCommerce order created on attempt ${attempt}`, {
        orderId: localOrderId,
        wooOrderId: result.orderId,
      });
      return result;
    }

    lastError = result.error || "unknown";
    logger.warn("BackgroundOrder", `WooCommerce attempt ${attempt}/${MAX_WOO_RETRIES} failed`, {
      orderId: localOrderId,
      error: lastError,
    });

    if (attempt < MAX_WOO_RETRIES) {
      await sleep(WOO_RETRY_DELAY_MS * Math.pow(2, attempt - 1));
    }
  }

  return { success: false, error: lastError };
}

/** Format a Date as Norwegian "12. mars 2026". */
function formatNorwegianDate(d: Date): string {
  try {
    return d.toLocaleDateString("nb-NO", { day: "numeric", month: "long", year: "numeric" });
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

/**
 * Build the dynamic "what happens after this order" block. Driven entirely
 * by the per-order subscription context resolved at /api/order/create —
 * never falls back to hardcoded plan copy. Returns "" for non-subscription
 * (one-shot) orders so the email template suppresses the block.
 */
function buildSubscriptionInfoText(ctx: BackgroundOrderContext): string {
  if (!ctx.subscription) return "";
  const sub = ctx.subscription;
  const lines: string[] = [];
  lines.push(`Du har samtidig startet abonnementet «${sub.planName}».`);
  if (sub.nextBillingAt) {
    lines.push(`Neste levering sendes ${formatNorwegianDate(sub.nextBillingAt)} til ${sub.nextBillingPriceText} (${sub.cycleText}).`);
  } else {
    lines.push(`Neste levering kommer ${sub.cycleText} til ${sub.nextBillingPriceText}.`);
  }
  if (sub.termsText && sub.termsText.trim().length > 0) {
    lines.push(sub.termsText.trim());
  }
  lines.push(`Du kan endre adresse, hoppe over en levering eller si opp når som helst på Min side: ${ctx.baseUrl}/min-side`);
  return lines.join(" ");
}

// Task #951 — Eksportert helper som kapsler inn valg av display-valuta /
// locale / kurs-tabell for ordre-bekreftelses-eposten, slik at wiring-en
// kan testes uten å boote hele ordre-prosessoren. Best-effort: kaster
// aldri — ved feil returneres tomme verdier (kun NOK).
export interface OrderCurrencyLookup {
  displayCurrency: string | null;
  displayLocale: string | null;
}
export interface ResolvedConfirmationEmailCurrency {
  displayCurrency: string | null;
  displayLocale: string | null;
  currencyRates: import("@shared/lib/money").RatesTable | undefined;
}
export async function resolveConfirmationEmailCurrency(
  localOrderId: string,
  deps: {
    getOrder: (id: string) => Promise<OrderCurrencyLookup | null | undefined>;
    loadRates: () => Promise<import("@shared/lib/money").RatesTable>;
  },
): Promise<ResolvedConfirmationEmailCurrency> {
  let displayCurrency: string | null = null;
  let displayLocale: string | null = null;
  let currencyRates: import("@shared/lib/money").RatesTable | undefined;
  try {
    const order = await deps.getOrder(localOrderId);
    displayCurrency = order?.displayCurrency ?? null;
    displayLocale = order?.displayLocale ?? null;
    if (displayCurrency && displayCurrency !== "NOK") {
      currencyRates = await deps.loadRates();
    }
  } catch (ccyErr) {
    logger.error("BackgroundOrder", `Display-currency lookup failed for order ${localOrderId}`, {
      error: ccyErr instanceof Error ? ccyErr.message : String(ccyErr),
    });
  }
  return { displayCurrency, displayLocale, currencyRates };
}

// Task #951 — Bygger den eksakte param-objektet som
// `sendOrderConfirmationEmail` blir kalt med fra
// `sendConfirmationEmailSafe`. Eksportert utelukkende for at
// integrasjonstester skal kunne verifisere at resolved-currency-feltene
// faktisk når frem til e-post-helperen — uten å måtte boote hele
// ordre-prosessoren med DB, WooCommerce og Resend.
export interface BuildOrderConfirmationParamsExtras {
  referralCode?: string;
  referralUrl?: string;
  recommendedProducts?: Array<{ name: string; price: number; url?: string }>;
}
export function buildOrderConfirmationEmailParams(
  ctx: BackgroundOrderContext,
  wooOrderId: number,
  resolved: ResolvedConfirmationEmailCurrency,
  extras: BuildOrderConfirmationParamsExtras,
): Parameters<typeof sendOrderConfirmationEmail>[0] {
  return {
    customerEmail: ctx.orderData.email,
    firstName: ctx.orderData.firstName,
    orderNumber: `RT-${wooOrderId}`,
    productName: "Royal Tan — 30 dagers forbruk",
    productDescription: "Velkomstpakke",
    productPrice: 179,
    shippingPrice: 49,
    totalPrice: ctx.orderValue,
    subscriptionInfo: buildSubscriptionInfoText(ctx),
    customerPhone: ctx.orderData.phone,
    referralCode: extras.referralCode,
    referralUrl: extras.referralUrl,
    recommendedProducts: extras.recommendedProducts,
    displayCurrency: resolved.displayCurrency,
    displayLocale: resolved.displayLocale,
    currencyRates: resolved.currencyRates,
  };
}

async function sendConfirmationEmailSafe(ctx: BackgroundOrderContext, wooOrderId: number): Promise<void> {
  try {
    if (ctx.orderData.email) {
      // Task #748 — bygg referral-CTA + 1–2 anbefalte produkter inn i
      // bekreftelses-eposten. Begge er best-effort: feil her må ikke
      // hindre at selve bekreftelsen sendes.
      let referralCode: string | undefined;
      let referralUrl: string | undefined;
      let recommendedProducts: Array<{ name: string; price: number; url?: string }> | undefined;
      // Task #881 — hent valutaen + locale kunden valgte i kassen, og
      // siste kjente kurser, slik at e-posten kan vise pris i visnings-
      // valuta + base-valuta i parantes (samme `formatPrice`-helper som
      // storefronten). Best-effort: ved feil sendes e-posten i kun NOK.
      // Task #951 — selve oppslags-logikken er flyttet til
      // `resolveConfirmationEmailCurrency` for at wiring-en skal være
      // testbar uten å boote hele ordre-prosessoren.
      const resolvedCurrency = await resolveConfirmationEmailCurrency(
        ctx.localOrderId,
        {
          getOrder: (id) => storage.getOrderById(id),
          loadRates: async () => {
            // Task #936 — bruk cachet rates-tabell (TTL ~10 min) for å unngå
            // ekstra DB-treff per ordre. Cachen invalideres av ECB-syncen
            // og manuell admin-override.
            const { getCachedRatesTable } = await import("./services/currency/rates-cache");
            return getCachedRatesTable();
          },
        },
      );
      // Slå opp customer på e-post/telefon (orderData har ikke customerId
      // direkte — checkout-pipeline kobler det på order-raden, men her
      // kjøres vi i bakgrunn og må selv finne det).
      try {
        const { db } = await import("./db");
        const { customers, products } = await import("@shared/schema");
        const { or, eq, desc, inArray } = await import("drizzle-orm");
        let customerId: string | null = null;
        const lookups: ReturnType<typeof eq>[] = [];
        if (ctx.orderData.email) lookups.push(eq(customers.email, ctx.orderData.email));
        if (ctx.orderData.phone) lookups.push(eq(customers.phone, ctx.orderData.phone));
        if (lookups.length > 0) {
          const [cust] = await db.select({ id: customers.id }).from(customers).where(or(...lookups)).limit(1);
          customerId = cust?.id ?? null;
        }
        if (customerId) {
          const referralSvc = await import("./services/referral-service");
          const { code } = await referralSvc.getOrCreateReferralCode(customerId);
          referralCode = code;
          referralUrl = `${ctx.baseUrl}/?ref=${encodeURIComponent(code)}`;
        }
        // Task #1882 / #2499 — Anbefal to produkter til kunden i ordre-
        // bekreftelses-e-posten. Bruker nå den personaliserte rec-motoren
        // (co-purchase + similar + trending blandet etter pr-kunde-signaler)
        // i stedet for de to nyeste aktive produktene. Faller tilbake til
        // nyeste-katalog hvis kunden ikke har nok signaler.
        try {
          let recRows: { name: string; slug: string | null; basePriceOre: number | null }[] = [];
          if (customerId) {
            try {
              const { getPersonalizedRecommendations } = await import(
                "./services/recommendations/personalized"
              );
              const recs = await getPersonalizedRecommendations({
                customerId,
                visitorHash: null,
                frontId: null,
                limit: 2,
              });
              if (recs.length > 0) {
                const ids = recs.map((r) => r.productId);
                const looked = await db
                  .select({
                    id: products.id,
                    name: products.name,
                    slug: products.slug,
                    basePriceOre: products.basePriceOre,
                  })
                  .from(products)
                  .where(inArray(products.id, ids));
                const byId = new Map(looked.map((p) => [p.id, p]));
                recRows = ids
                  .map((id) => byId.get(id))
                  .filter((p): p is NonNullable<typeof p> => Boolean(p))
                  .map(({ name, slug, basePriceOre }) => ({ name, slug, basePriceOre }));
              }
            } catch (recErr) {
              logger.warn("BackgroundOrder", `Personalized rec lookup failed for ${ctx.localOrderId}`, { error: String(recErr) });
            }
          }
          if (recRows.length === 0) {
            recRows = await db
              .select({ name: products.name, slug: products.slug, basePriceOre: products.basePriceOre })
              .from(products)
              .where(eq(products.status, "active"))
              .orderBy(desc(products.createdAt))
              .limit(2);
          }
          if (recRows.length > 0) {
            recommendedProducts = recRows.map((p) => ({
              name: p.name,
              price: p.basePriceOre !== null ? Math.round(p.basePriceOre / 100) : 0,
              url: p.slug ? `${ctx.baseUrl}/produkter/${p.slug}` : undefined,
            }));
          }
        } catch {
          // Hvis katalogen ikke er populert — la recommendedProducts være
          // undefined så template viser fallback-blokken.
        }
      } catch (refErr) {
        logger.error("BackgroundOrder", `Referral/recommendation build failed for order ${ctx.localOrderId}`, { error: String(refErr) });
      }

      // Task #881 / #951 — bygg param-objektet via en eksportert helper
      // slik at integrasjonstester kan verifisere at resolved-currency-
      // feltene faktisk når frem til `sendOrderConfirmationEmail`.
      await sendOrderConfirmationEmail(
        buildOrderConfirmationEmailParams(ctx, wooOrderId, resolvedCurrency, {
          referralCode,
          referralUrl,
          recommendedProducts,
        }),
      );
    }
    if (ctx.orderData.phone) {
      const baseUrl = process.env.PUBLIC_BASE_URL || "https://betakaroten.plus";
      // Task #2491 — bruk universal-link-bygger så lenken åpnes i den
      // native appen hvis installert (AASA/assetlinks claim på samme
      // host), ellers faller den naturlig tilbake til web. Pingen tilbake
      // for telefon-bekreftelse legges på som query-param.
      const { buildDeepLink } = await import("./services/push/deep-links");
      const { universalLink } = buildDeepLink({ publicUrl: baseUrl }, { type: "min-side" });
      const minSideUrl = `${universalLink}?phone=${encodeURIComponent(ctx.orderData.phone)}`;
      // Task #950 — Render SMS-en med beløpet i den valutaen kunden
      // valgte i kassen, samme «display (base)»-mønster som e-posten.
      // Lookup er best-effort — på feil sendes SMS-en uten beløpsfragment.
      const { loadOrderDisplayContext } = await import("./services/order-currency-format");
      const smsCcyCtx = await loadOrderDisplayContext(ctx.localOrderId).catch(() => null);
      sendOrderConfirmationSMS(
        ctx.orderData.phone,
        ctx.orderData.firstName,
        `RT-${wooOrderId}`,
        minSideUrl,
        smsCcyCtx
          ? {
              totalPrice: ctx.orderValue,
              displayCurrency: smsCcyCtx.displayCurrency,
              displayLocale: smsCcyCtx.displayLocale,
              currencyRates: smsCcyCtx.currencyRates,
            }
          : undefined,
      ).catch((err) => {
        logger.error("BackgroundOrder", `Failed to send confirmation SMS for order ${ctx.localOrderId}`, {
          error: err instanceof Error ? err.message : String(err),
        });
      });
    }
  } catch (emailErr) {
    logger.error("BackgroundOrder", `Failed to send confirmation email for order ${ctx.localOrderId}`, {
      error: emailErr instanceof Error ? emailErr.message : String(emailErr),
    });
    try {
      await createAdminNotification(
        "woo_error",
        `E-post-feil: ordre ${ctx.localOrderId}`,
        `Bekreftelsese-post feilet: ${emailErr instanceof Error ? emailErr.message : String(emailErr)}`,
        `/admin/system?sub=drift&orderId=${ctx.localOrderId}`,
      );
    } catch {}
  }
}

async function createPendingConversionSafe(ctx: BackgroundOrderContext, wooOrderId: number): Promise<void> {
  try {
    await createPendingConversion({
      orderId: ctx.localOrderId,
      wooOrderId: wooOrderId.toString(),
      eventSourceUrl: `${ctx.baseUrl}/bestill`,
      email: ctx.orderData.email,
      phone: ctx.orderData.phone,
      firstName: ctx.orderData.firstName,
      lastName: ctx.orderData.lastName,
      city: ctx.orderData.city,
      zipCode: ctx.orderData.zipCode,
      externalId: ctx.visitorId || undefined,
      clientIpAddress: ctx.clientIp,
      clientUserAgent: ctx.clientUa,
      fbc: ctx.fbc || undefined,
      fbp: ctx.fbp || undefined,
      orderValue: ctx.orderValue,
      currency: "NOK",
      utmSource: ctx.orderData.utmSource || undefined,
      utmMedium: ctx.orderData.utmMedium || undefined,
      utmCampaign: ctx.orderData.utmCampaign || undefined,
      utmTerm: ctx.orderData.utmTerm || undefined,
      utmContent: ctx.orderData.utmContent || undefined,
      fraudScore: ctx.fraudResult.score,
      fraudBlocked: ctx.fraudResult.shouldHold,
    });
  } catch (err) {
    logger.error("BackgroundOrder", `Failed to create pending conversion for order ${ctx.localOrderId}`, {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

async function runAbandonedCartRecovery(email: string | undefined, localOrderId: string): Promise<void> {
  try {
    if (email) {
      const abandonedCarts = await storage.getAbandonedCartsByEmail(email);
      for (const cart of abandonedCarts) {
        if (!cart.recovered) {
          await storage.markCartRecovered(cart.id, localOrderId);
        }
      }
    }
  } catch (cartErr) {
    console.error("Abandoned cart recovery error:", cartErr);
  }
}

async function runNewsletterSignup(orderData: {
  email: string;
  firstName: string;
  lastName: string;
  phone: string;
}): Promise<void> {
  try {
    if (orderData.email) {
      const existingSub = await storage.getNewsletterSubscriberByEmail(orderData.email);
      if (!existingSub) {
        await storage.createNewsletterSubscriber({
          email: orderData.email,
          firstName: orderData.firstName || null,
          lastName: orderData.lastName || null,
          phone: orderData.phone || null,
          source: "ordre",
          status: "active",
        });
      } else if (existingSub.status === "unsubscribed") {
        await storage.updateNewsletterSubscriber(existingSub.id, {
          status: "active",
          firstName: orderData.firstName || existingSub.firstName,
          lastName: orderData.lastName || existingSub.lastName,
          phone: orderData.phone || existingSub.phone,
        });
      }
    }
    invalidateNewsletterCaches();
  } catch (nlErr) {
    console.error("Auto newsletter signup error:", nlErr);
  }
}


// =====================================================================
// Task #453 — Lojalitet & affiliate-attribuering
// =====================================================================
// Disse to helperne kjører etter at en ordre er bekreftet i WooCommerce:
//   1. `awardLoyaltyForOrderSafe` slår opp/oppretter en customers-rad fra
//      ordre-detaljene (kunde-ID lever ikke på orders direkte) og tildeler
//      poeng via lojalitets-tjenestens idempotente earn-engine.
//   2. `attributeAffiliateCommissionSafe` matcher utm_source på ordren mot
//      partners.utm_sources og bokfører kommisjon til partneren.
// Begge kallene logger og svelger feil — vi skal aldri bryte ordre-flyten
// pga lojalitets- eller affiliate-feil.
async function awardLoyaltyForOrderSafe(
  ctx: BackgroundOrderContext,
  orderValue: number,
): Promise<void> {
  try {
    const { localOrderId, orderData } = ctx;
    // Ordren har allerede fått `customerId` satt i routes/orders.ts via
    // `upsertCustomerByPhone`. Det er kilden til sannhet — re-lookup på
    // telefon her er en safety-net om customerId av en eller annen grunn
    // mangler.
    const order = await storage.getOrderById(localOrderId);
    let customerId: string | null = order?.customerId ?? null;
    if (!customerId && orderData.phone) {
      const customer = await storage.getCustomerByPhone(orderData.phone);
      customerId = customer?.id ?? null;
    }
    if (!customerId) return;
    const { awardPurchasePoints } = await import("./services/loyalty-service");
    // `orderValue` er lagret i hele kroner; konverter til øre.
    await awardPurchasePoints({
      customerId,
      orderId: localOrderId,
      orderTotalOre: Math.round(orderValue * 100),
    });
  } catch (err) {
    logger.error("BackgroundOrder", `Loyalty award failed for order ${ctx.localOrderId}`, {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

async function attributeAffiliateCommissionSafe(
  ctx: BackgroundOrderContext,
  orderValue: number,
): Promise<void> {
  try {
    const { localOrderId, orderData } = ctx;
    if (!orderData.utmSource) return;
    const { attributeOrderToPartner } = await import("./services/affiliate-commission-service");
    await attributeOrderToPartner({
      orderId: localOrderId,
      utmSource: orderData.utmSource,
      baseAmountOre: Math.round(orderValue),
    });
  } catch (err) {
    logger.error("BackgroundOrder", `Affiliate attribution failed for order ${ctx.localOrderId}`, {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
