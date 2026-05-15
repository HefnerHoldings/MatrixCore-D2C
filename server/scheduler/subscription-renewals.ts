// Renewal worker for the internal subscription engine v1.
// Picks up due subscriptions, computes price via the pricing engine, creates
// a renewal order (sourceKind=renewal, parentOrderId set), advances the
// subscription pointer, and hands off to the BillingAdapter.

import { db } from "../db";
import { eq } from "drizzle-orm";
import { orders, subscriptions } from "@shared/schema";
import { logger } from "../logger";
import * as subStorage from "../storage/subscriptions";
import { computeRenewalPrice, type AdditionalPromotion } from "../services/subscription-pricing";
import { evaluateAudienceRules, loadCustomerSnapshot, appliesToMatches } from "../services/promotion-segment-resolver";
import { storage } from "../storage";
import { getBillingAdapter } from "../services/billing-adapter";
import { invalidateOrderCaches } from "../cache";
import { parseSubscriptionMetadata } from "@shared/schema/subscription-metadata";

let isRunning = false;

export interface RenewalRunPreview {
  subscriptionId: string;
  customerName: string | null;
  unitPriceOre: number;
  quantity: number;
  totalAmountOre: number;
  nextBillingAt: string;
  status: "would-renew" | "skipped" | "error";
  reason?: string;
}

export interface RenewalRunResult {
  considered: number;
  renewed: number;
  skipped: number;
  errors: number;
  totalAmountOre: number;
  dryRun: boolean;
  previews: RenewalRunPreview[];
}

export interface ProcessRenewalsOptions {
  dryRun?: boolean;
  // Når satt: kun dette ene abonnementet behandles. Brukes av "tving fornying nå"
  // — vi hopper over due-sjekken slik at kundeservice kan kjøre fornying selv om
  // nextBillingAt er litt i framtiden.
  subscriptionId?: string;
  // Når true (kun gyldig sammen med subscriptionId): hopp over due-sjekken.
  // Force bypasser KUN timing (nextBillingAt) — engine='internal' og en
  // akseptabel status (active/past_due) er fortsatt påkrevd for å unngå at vi
  // fakturerer kansellerte/eksterne abonnementer.
  force?: boolean;
  // Hvor kjøringen kommer fra — brukes til renewal_runs.triggerSource. Når dette
  // er satt loggføres kjøringen automatisk (én rad per kjøring, single source
  // of truth).
  triggerSource?: string;
  triggeredByUserId?: string | null;
  notes?: string | null;
}

function customerNameOf(parentOrder: { firstName?: string | null; lastName?: string | null; email?: string | null; phone?: string | null } | undefined): string | null {
  if (!parentOrder) return null;
  const fn = (parentOrder.firstName || "").trim();
  const ln = (parentOrder.lastName || "").trim();
  const full = `${fn} ${ln}`.trim();
  if (full) return full;
  return parentOrder.email || parentOrder.phone || null;
}

export async function processSubscriptionRenewals(
  now: Date = new Date(),
  options: ProcessRenewalsOptions = {},
): Promise<RenewalRunResult> {
  const dryRun = options.dryRun === true;
  const force = options.force === true && !!options.subscriptionId;

  // Vi tillater dry-run å kjøre parallelt med en ekte jobb (den skriver ikke),
  // men vi blokkerer to ekte jobber fra å kjøre samtidig.
  if (!dryRun) {
    if (isRunning) return { considered: 0, renewed: 0, skipped: 0, errors: 0, totalAmountOre: 0, dryRun, previews: [] };
    isRunning = true;
  }

  const result: RenewalRunResult = {
    considered: 0,
    renewed: 0,
    skipped: 0,
    errors: 0,
    totalAmountOre: 0,
    dryRun,
    previews: [],
  };

  try {
    // 1. Auto-resume any paused subs whose pause window has elapsed (kun ved
    //    ekte kjøring — dry-run skal ikke skrive noe).
    if (!dryRun && !options.subscriptionId) {
      const resumed = await subStorage.resumeExpiredPauses(now);
      if (resumed > 0) logger.info("SubRenewals", `Resumed ${resumed} paused subscription(s)`);
    }

    // 2. Find subscriptions to consider.
    let due: Awaited<ReturnType<typeof subStorage.findDueSubscriptions>>;
    if (options.subscriptionId) {
      const single = await subStorage.getSubscription(options.subscriptionId);
      if (!single) {
        return result;
      }
      // Force bypasser KUN timing (nextBillingAt). Uavhengig av force krever vi
      // at abonnementet er på den interne motoren og har en fakturer-bar status,
      // ellers risikerer vi å fornye et eksternt eller kansellert abonnement.
      const allowedStatuses = new Set(["active", "past_due"]);
      if (single.engine !== "internal" || !allowedStatuses.has(single.status)) {
        return result;
      }
      if (!force) {
        if (!single.nextBillingAt || single.nextBillingAt > now) {
          return result;
        }
      }
      due = [single];
    } else {
      // Dry-run innen vindu på 24 timer fram (ikke bare det som er forfalt akkurat nå).
      const horizon = dryRun ? new Date(now.getTime() + 24 * 60 * 60 * 1000) : now;
      due = await subStorage.findDueSubscriptions(horizon, 200);
    }

    result.considered = due.length;
    if (due.length === 0) return result;

    for (const sub of due) {
      try {
        // Task #1868 — Diskriminert validering av PSP-metadata. For Vipps
        // KREVER vi `agreementId` før vi prøver å kreve renewal-en (uten
        // den faller charge-kallet stille gjennom og vi mister både
        // betaling og audit-spor). Manglende/ugyldig metadata loggføres
        // som skipped med tydelig grunn så ops kan rette opp i sub-en.
        const meta = parseSubscriptionMetadata((sub as unknown as { metadata?: unknown }).metadata);
        if (meta === null) {
          logger.warn("SubRenewals", `Skipping ${sub.id} — invalid metadata payload`);
          // Task #1868 — strukturert ops-signal: én subscription_event pr.
          // detect så admin-panelet kan vise "X abos har ugyldig metadata"
          // uten å avhenge av server-loggen. Idempotensen håndteres av at
          // skjemaet låser fra videre fornying til metadata fikses.
          if (!dryRun) {
            try {
              await subStorage.recordSubscriptionEvent({
                subscriptionId: sub.id,
                kind: "metadata_invalid",
                payload: {
                  reason: "invalid_payload",
                  rawMetadataKeys: Object.keys(((sub as unknown as { metadata?: object }).metadata as object | undefined) ?? {}),
                  detectedAt: now.toISOString(),
                },
                actor: "system",
              });
            } catch (err) {
              logger.warn("SubRenewals", `Failed to record metadata_invalid event for ${sub.id}: ${String(err)}`);
            }
          }
          result.skipped += 1;
          if (dryRun) {
            result.previews.push({
              subscriptionId: sub.id,
              customerName: null,
              unitPriceOre: 0,
              quantity: 0,
              totalAmountOre: 0,
              nextBillingAt: (sub.nextBillingAt || now).toISOString(),
              status: "skipped",
              reason: "Ugyldig PSP-metadata",
            });
          }
          continue;
        }
        if (meta.psp === "vipps" && !meta.agreementId) {
          logger.warn("SubRenewals", `Skipping ${sub.id} — Vipps subscription missing agreementId`);
          if (!dryRun) {
            try {
              await subStorage.recordSubscriptionEvent({
                subscriptionId: sub.id,
                kind: "metadata_invalid",
                payload: {
                  reason: "vipps_missing_agreement_id",
                  psp: "vipps",
                  detectedAt: now.toISOString(),
                },
                actor: "system",
              });
            } catch (err) {
              logger.warn("SubRenewals", `Failed to record metadata_invalid event for ${sub.id}: ${String(err)}`);
            }
          }
          result.skipped += 1;
          if (dryRun) {
            result.previews.push({
              subscriptionId: sub.id,
              customerName: null,
              unitPriceOre: 0,
              quantity: 0,
              totalAmountOre: 0,
              nextBillingAt: (sub.nextBillingAt || now).toISOString(),
              status: "skipped",
              reason: "Vipps-abonnement mangler agreementId",
            });
          }
          continue;
        }

        if (!sub.planId || !sub.cycleFrequencyUnit || !sub.cycleFrequencyValue || !sub.sourceOrderId) {
          logger.warn("SubRenewals", `Skipping ${sub.id} — missing plan/cycle/source order config`);
          result.skipped += 1;
          if (dryRun) {
            result.previews.push({
              subscriptionId: sub.id,
              customerName: null,
              unitPriceOre: 0,
              quantity: 0,
              totalAmountOre: 0,
              nextBillingAt: (sub.nextBillingAt || now).toISOString(),
              status: "skipped",
              reason: "Mangler plan/syklus/kilde-ordre",
            });
          }
          continue;
        }

        const plan = await subStorage.getSubscriptionPlan(sub.planId);
          // Task #M-2 — fetch plan foerst saa effective-getters kan slaa opp
          // via templateId (1 mal -> N produkt-instanser). PK-lookup er billig.
          const [livePhases, liveTiers, parentOrder, frozenVersion] = await Promise.all([
            plan ? subStorage.getEffectivePhasesForPlan(plan) : Promise.resolve([]),
            plan ? subStorage.getEffectiveLoyaltyTiersForPlan(plan) : Promise.resolve([]),
            db.select().from(orders).where(eq(orders.id, sub.sourceOrderId)).then(r => r[0]),
            // Task #1866 — when subscriptions.plan_version_id er satt har dette
            // abonnementet frosset pris/faser/tiers fra en gammel versjon. Vi
            // henter snapshot-en og bruker den i stedet for live-planen.
            sub.planVersionId
              ? subStorage.getSubscriptionPlanVersion(sub.planVersionId)
              : Promise.resolve(null),
          ]);

        // Task #1866 — bygg priserings-kontekst fra snapshot om vi har en;
        // ellers fall tilbake til live-konfig. Snapshot-feltene er JSON
        // med samme form som de live-tabellene.
        const basePriceOre = frozenVersion?.basePriceOre ?? plan?.basePriceOre ?? 0;
        const phases = frozenVersion ? frozenVersion.phases : livePhases;
        const tiers = frozenVersion ? frozenVersion.loyaltyTiers : liveTiers;

        if (!plan) {
          logger.warn("SubRenewals", `Skipping ${sub.id} — plan ${sub.planId} not found`);
          result.skipped += 1;
          if (dryRun) {
            result.previews.push({
              subscriptionId: sub.id,
              customerName: customerNameOf(parentOrder),
              unitPriceOre: 0,
              quantity: 0,
              totalAmountOre: 0,
              nextBillingAt: (sub.nextBillingAt || now).toISOString(),
              status: "skipped",
              reason: "Plan ikke funnet",
            });
          }
          continue;
        }
        if (!parentOrder) {
          logger.warn("SubRenewals", `Skipping ${sub.id} — source order ${sub.sourceOrderId} not found`);
          result.skipped += 1;
          if (dryRun) {
            result.previews.push({
              subscriptionId: sub.id,
              customerName: null,
              unitPriceOre: 0,
              quantity: 0,
              totalAmountOre: 0,
              nextBillingAt: (sub.nextBillingAt || now).toISOString(),
              status: "skipped",
              reason: "Kilde-ordre ikke funnet",
            });
          }
          continue;
        }

        const cycleNumber = (sub.currentCycleNumber || 0) + 1;

        // Task #1944 — sjekk om kunden har en B2B-prisliste tildelt og om
        // listen har en pris for `plan.productSlug`. Hvis ja, overstyrer
        // prislisten den vanlige `computeRenewalPrice`-utregningen for
        // fornyelsen. Eksplisitt one-shot-override (`nextPriceOverride`)
        // håndteres fortsatt inne i `computeRenewalPrice` og vinner over
        // alt annet.
        let priceListId: string | null = null;
        let priceListUnitPrice: number | null = null;
        if (sub.nextPriceOverride == null) {
          // Task #2410 — Konsulter unified-resolveren først (bak
          // UNIFIED_PRICING_ENABLED). channel="subscription" + cycleIndex
          // = neste sykkel-nummer så abonnement-ramper og cycle-filtre
          // matcher. Faller tilbake til legacy ved null/feil.
          const { tryResolveUnifiedPriceForProduct } = await import(
            "../services/profit-engine/unified-pricing-shim"
          );
          const unified = await tryResolveUnifiedPriceForProduct({
            productLookup: { slug: plan.productSlug ?? null },
            customerId: parentOrder.customerId ?? null,
            orgNumber: parentOrder.orgNumber ?? null,
            quantity: sub.quantityPerDelivery || 1,
            channel: "subscription",
            cycleIndex: cycleNumber,
          });
          if (unified) {
            priceListId = unified.priceListId;
            priceListUnitPrice = unified.unitPriceOre;
          } else {
            const salesEngine = await import("../storage/sales-engine");
            const pl = await salesEngine.resolvePriceListForCustomer({
              customerId: parentOrder.customerId ?? null,
              orgNumber: parentOrder.orgNumber ?? null,
            });
            if (pl) {
              priceListId = pl.id;
              const lookup = await salesEngine.lookupPriceListItemPrice(
                pl.id,
                { productSlug: plan.productSlug ?? null },
                { qty: sub.quantityPerDelivery || 1, basePriceOre: basePriceOre, enforceMinQty: true },
              );
              if (lookup) priceListUnitPrice = lookup.unitPriceExVat;
            }
          }
        }

        const pricingPhases = phases.map((p: any) => ({
          sequence: p.sequence,
          kind: p.kind,
          cycles: p.cycles,
          priceMode: p.priceMode,
          value: p.value,
          label: p.label,
          id: p.id,
        }));
        // Task #M-4 — beregn pause-justert lojalitets-streak. Henter maks-
          // pause-policy fra plan-malen (default 180 dager). Persisterer
          // resultatet paa subscription-raden saa admin-UI ogsaa ser det.
          let pauseAdjustedDaysActive: number | null = null;
          if (sub.startDate) {
            const tplMaxPause = plan.templateId
              ? (await subStorage.getSubscriptionPlanTemplate(plan.templateId))?.maxPauseDaysForLoyalty ?? 180
              : 180;
            pauseAdjustedDaysActive = await subStorage.computePauseAdjustedStreakDays(
              sub.id,
              new Date(sub.startDate),
              now,
              tplMaxPause,
            );
            if (pauseAdjustedDaysActive !== sub.loyaltyStreakDaysActive) {
              await subStorage.updateLoyaltyStreakDaysActive(sub.id, pauseAdjustedDaysActive);
            }
          }

          // Task #M-5 — kryss-abo-rabatt: tell customer's aktive abo paa samme front.
          let multiSubDiscount: import("../services/subscription-pricing").MultiSubDiscount | null = null;
          if (sub.customerId && sub.frontId) {
            const activeCount = await subStorage.countActiveSubscriptionsForCustomerOnFront(
              sub.customerId,
              sub.frontId,
            );
            const rule = await subStorage.findApplicableMultiSubRule(sub.frontId, activeCount);
            if (rule) {
              multiSubDiscount = {
                discountMode: rule.discountMode as "percent_off" | "amount_off",
                value: rule.value,
                label: rule.label ?? null,
                matchedSubsCount: activeCount,
              };
            }
          }

          // Task #1965 — Promotion-paraply: hent auto-promotions som
          // matcher denne kunden+fronten+abo-konteksten og send dem
          // til pricing-engine. Stack-policyen i `computeRenewalPrice`
          // velger vinnere deterministisk via priority + stackWith.
          let additionalPromotions: AdditionalPromotion[] = [];
          try {
            const allCodes = await storage.listDiscountCodes();
            const nowMs = now.getTime();
            const candidates = allCodes.filter((dc) =>
              (dc.triggerKind ?? "code") === "auto"
              && dc.isActive
              && (!dc.startsAt || dc.startsAt.getTime() <= nowMs)
              && (!dc.expiresAt || dc.expiresAt.getTime() >= nowMs)
              && (!dc.frontId || dc.frontId === sub.frontId)
              && appliesToMatches(dc.appliesTo, "subscription")
              && (dc.maxUses == null || dc.usesCount < dc.maxUses)
              && (dc.discountType === "percentage" || dc.discountType === "fixed_amount"));
            if (candidates.length > 0) {
              const snapshot = sub.customerId
                ? await loadCustomerSnapshot({ customerId: sub.customerId, email: null, phone: null })
                : null;
              additionalPromotions = candidates
                .filter((dc) => evaluateAudienceRules(dc.audienceRules ?? null, snapshot).match)
                .map((dc) => ({
                  id: dc.id,
                  kind: "auto" as const,
                  priority: dc.priority ?? 0,
                  stackWith: (dc.stackWith ?? []) as AdditionalPromotion["stackWith"],
                  discountType: dc.discountType as "percentage" | "fixed_amount",
                  discountValue: dc.discountValue,
                  label: dc.description ?? null,
                }));
            }
          } catch (e) {
            logger.warn("Subscription", "Auto-promotion-oppslag feilet ved fornyelse", {
              subscriptionId: sub.id, error: String(e),
            });
          }

          const price = computeRenewalPrice({
            basePriceOre,
            phases: pricingPhases,
            loyaltyTiers: tiers as any,
            subscription: {
              startDate: sub.startDate,
              currentCycleNumber: sub.currentCycleNumber,
              totalRenewals: sub.totalRenewals,
              nextPriceOverride: sub.nextPriceOverride,
              startPhaseId: sub.startPhaseId,
              pauseAdjustedDaysActive,
            },
            cycleNumber,
            now,
            multiSubDiscount,
            additionalPromotions,
          });

        const quantity = sub.quantityPerDelivery || 1;
        // Task #1944 — prislisten vinner over default phase/loyalty-utregning
        // (men ikke over `nextPriceOverride`, som allerede er håndtert inne
        // i `computeRenewalPrice`).
        const effectiveUnitPrice = priceListUnitPrice ?? price.unitPrice;
        const orderTotalOre = effectiveUnitPrice * quantity;

        if (dryRun) {
          result.previews.push({
            subscriptionId: sub.id,
            customerName: customerNameOf(parentOrder),
            unitPriceOre: effectiveUnitPrice,
            quantity,
            totalAmountOre: orderTotalOre,
            nextBillingAt: (sub.nextBillingAt || now).toISOString(),
            status: "would-renew",
          });
          result.renewed += 1;
          result.totalAmountOre += orderTotalOre;
          continue;
        }

        const nextBillingAt = subStorage.computeNextBillingAt(
          sub.nextBillingAt || now,
          sub.cycleFrequencyUnit,
          sub.cycleFrequencyValue,
        );

        const recorded = await subStorage.recordRenewalOrder({
          subscription: sub,
          parentOrder,
          unitPrice: effectiveUnitPrice,
          quantity,
          productName: plan.productName,
          productSlug: plan.productSlug,
          productId: plan.productId,
          cycleNumber,
          nextBillingAt,
          discountBreakdown: priceListUnitPrice != null
            ? [{ kind: "price_list", label: `B2B-prisliste ${priceListId}`, amount: Math.max(0, basePriceOre - priceListUnitPrice) }]
            : price.discountBreakdown,
          priceListId,
        });

        if (!recorded) {
          // Idempotency conflict — another worker handled this cycle.
          result.skipped += 1;
          continue;
        }

        if (recorded.alreadyExisted) {
          result.skipped += 1;
          continue;
        }

        // Hand off to billing adapter (no-op in v1, PSP-charge i Stripe/Vipps-adapterne).
        // Task #1867: vi feeder resultatet inn i dunning-state-machinen slik at
        // PSP-feil eskalerer til retry/cancel og en vellykket recovery rydder opp
        // en eventuell aktiv dunning-flyt.
        try {
          const charge = await getBillingAdapter().chargeRenewal(recorded.order);
          if (charge.ok) {
            try {
              const { markDunningRecovered } = await import("../services/subscription-dunning");
              await markDunningRecovered(sub.id, now);
            } catch (err) {
              logger.warn("SubRenewals", `Dunning recovery hook failed for ${sub.id}: ${String(err)}`);
            }
          } else if (charge.chargeMethod === "psp_charge") {
            try {
              const { triggerDunning } = await import("../services/subscription-dunning");
              await triggerDunning({
                subscriptionId: sub.id,
                failureReason: charge.error || "unknown_psp_failure",
                chargeMethod: "psp_charge",
                now,
              });
            } catch (err) {
              logger.warn("SubRenewals", `Dunning trigger failed for ${sub.id}: ${String(err)}`);
            }
          }
        } catch (err) {
          logger.warn("SubRenewals", `Billing adapter failed for order ${recorded.order.id}: ${String(err)}`);
        }

        // Task #748 — periodeslutt-overgangen til 'cancelled' skjer her
        // (recordRenewalOrder flipper status når sub.cancelAtPeriodEnd er
        // true). Det er først NÅ kunden faktisk har mistet abonnementet,
        // så det er det riktige tidspunktet å starte 3-stegs win-back-
        // flowen. Helperen er idempotent på (subscriptionId, pending).
        if (sub.cancelAtPeriodEnd && sub.customerId) {
          try {
            const { enqueueWinbackFlow } = await import("../services/subscription-actions");
            await enqueueWinbackFlow(sub.id, sub.customerId);
          } catch (err) {
            logger.warn("SubRenewals", `Winback enqueue failed for ${sub.id}: ${String(err)}`);
          }
        }

        result.renewed += 1;
        result.totalAmountOre += orderTotalOre;
      } catch (err) {
        result.errors += 1;
        logger.error("SubRenewals", `Failed to renew ${sub.id}: ${err instanceof Error ? err.message : String(err)}`);
        if (dryRun) {
          result.previews.push({
            subscriptionId: sub.id,
            customerName: null,
            unitPriceOre: 0,
            quantity: 0,
            totalAmountOre: 0,
            nextBillingAt: (sub.nextBillingAt || now).toISOString(),
            status: "error",
            reason: err instanceof Error ? err.message : String(err),
          });
        }
      }
    }

    if (!dryRun && result.renewed > 0) {
      invalidateOrderCaches();
      logger.info("SubRenewals", `Renewed ${result.renewed}/${result.considered} due subscription(s); ${result.skipped} skipped, ${result.errors} errors`);
    }
  } finally {
    if (!dryRun) isRunning = false;
  }

  // Logg kjøringen til renewal_runs slik at admin-historikken er komplett
  // — uavhengig av om kjøringen kom fra scheduler eller en admin-rute.
  if (options.triggerSource) {
    try {
      await subStorage.recordRenewalRun({
        finishedAt: new Date(),
        processed: result.considered,
        succeeded: result.renewed,
        failed: result.errors,
        skipped: result.skipped,
        totalAmountOre: result.totalAmountOre,
        dryRun,
        subscriptionId: options.subscriptionId ?? null,
        triggeredByUserId: options.triggeredByUserId ?? null,
        triggerSource: options.triggerSource,
        notes: options.notes ?? null,
      });
    } catch (err) {
      logger.warn("SubRenewals", `Failed to record renewal_runs row: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return result;
}
