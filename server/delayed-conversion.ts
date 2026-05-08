import { storage } from './storage';
import { sendAndLogFacebookEvent, generateEventId } from './facebook';
import { uploadEnhancedConversion, isGoogleAdsConfigured } from './google-ads';
import { closeHypothesisLoop } from './dropout-analyzer';
import { fire as trackingDispatcherFire } from './services/tracking-dispatcher';

const BLOCKED_STATUSES = ['cancelled', 'refunded', 'failed', 'fraud_held'];
const FIRE_STATUSES = ['processing', 'completed'];
const MAX_CONVERSION_RETRIES = 5;
const CONVERSION_RETRY_MAX_AGE_HOURS = 48;

export async function createPendingConversion(params: {
  orderId: string;
  wooOrderId: string;
  eventSourceUrl: string;
  email: string;
  phone: string;
  firstName: string;
  lastName: string;
  city?: string;
  zipCode?: string;
  externalId?: string;
  clientIpAddress?: string;
  clientUserAgent?: string;
  fbc?: string;
  fbp?: string;
  orderValue: number;
  currency?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmTerm?: string;
  utmContent?: string;
  fraudScore?: number;
  fraudBlocked?: boolean;
}): Promise<void> {
  const eventId = generateEventId();

  let shouldBlock = params.fraudBlocked || false;
  let blockReason = params.fraudBlocked ? "Fraud score" : "";

  if (!shouldBlock && params.phone) {
    try {
      const { getCustomerHistoryByPhone } = await import('./customer-intelligence');
      const history = await getCustomerHistoryByPhone(params.phone);
      if (history) {
        if (history.riskLevel === 'critical') {
          shouldBlock = true;
          blockReason = `Kritisk kundehistorikk (score: ${history.riskScore}, ${history.cancelledOrders} kanselleringer)`;
          console.log(`[DelayedConversion] Blocked conversion for ${params.orderId}: ${blockReason}`);
        } else if (history.riskLevel === 'high' && (history.cancellationRate || 0) >= 60) {
          shouldBlock = true;
          blockReason = `Høyrisiko kunde med ${history.cancellationRate}% kanselleringsrate`;
          console.log(`[DelayedConversion] Blocked conversion for ${params.orderId}: ${blockReason}`);
        }
      }
    } catch {
    }
  }

  try {
    await storage.createPendingConversion({
      orderId: params.orderId,
      wooOrderId: params.wooOrderId,
      eventId,
      eventSourceUrl: params.eventSourceUrl,
      email: params.email || null,
      phone: params.phone || null,
      firstName: params.firstName || null,
      lastName: params.lastName || null,
      city: params.city || null,
      zipCode: params.zipCode || null,
      externalId: params.externalId || null,
      clientIpAddress: params.clientIpAddress || null,
      clientUserAgent: params.clientUserAgent || null,
      fbc: params.fbc || null,
      fbp: params.fbp || null,
      orderValue: params.orderValue,
      currency: params.currency || 'NOK',
      utmSource: params.utmSource || null,
      utmMedium: params.utmMedium || null,
      utmCampaign: params.utmCampaign || null,
      utmTerm: params.utmTerm || null,
      utmContent: params.utmContent || null,
      status: shouldBlock ? 'fraud_blocked' : 'pending',
      fraudScore: params.fraudScore || 0,
      fraudBlocked: shouldBlock,
      cancelReason: shouldBlock ? blockReason : null,
    });

    console.log(`[DelayedConversion] Pending conversion saved for order ${params.orderId} (woo: ${params.wooOrderId}), eventId=${eventId}, fraud=${shouldBlock ? 'BLOCKED' : 'ok'}`);
  } catch (error) {
    console.error(`[DelayedConversion] Failed to save pending conversion for order ${params.orderId}:`, error);
    throw error;
  }
}

export async function processWooStatusChange(wooOrderId: string, newStatus: string): Promise<{ fired: boolean; blocked: boolean; reason?: string }> {
  const pending = await storage.getPendingConversionByWooOrderId(wooOrderId);
  if (!pending) {
    console.log(`[DelayedConversion] No pending conversion for woo order ${wooOrderId}`);
    return { fired: false, blocked: false, reason: 'no_pending_conversion' };
  }

  if (pending.status === 'fired') {
    console.log(`[DelayedConversion] Already fired for woo order ${wooOrderId}`);
    return { fired: false, blocked: false, reason: 'already_fired' };
  }

  if (pending.fraudBlocked) {
    console.log(`[DelayedConversion] Fraud-blocked conversion for woo order ${wooOrderId}, score=${pending.fraudScore}`);
    try {
      await storage.updatePendingConversionStatus(pending.id, 'fraud_blocked', { cancelReason: 'Fraud score too high' });
    } catch (error) {
      console.error(`[DelayedConversion] Failed to update status for ${wooOrderId}:`, error);
    }
    return { fired: false, blocked: true, reason: 'fraud_blocked' };
  }

  if (BLOCKED_STATUSES.includes(newStatus)) {
    try {
      await storage.updatePendingConversionStatus(pending.id, 'cancelled', { cancelReason: `WooCommerce status: ${newStatus}` });
    } catch (error) {
      console.error(`[DelayedConversion] Failed to update status for ${wooOrderId}:`, error);
    }
    console.log(`[DelayedConversion] Cancelled for woo order ${wooOrderId}, status=${newStatus}`);
    return { fired: false, blocked: true, reason: `status_${newStatus}` };
  }

  if (FIRE_STATUSES.includes(newStatus)) {
    return await firePurchaseEvent(pending);
  }

  console.log(`[DelayedConversion] Status ${newStatus} not actionable for woo order ${wooOrderId}`);
  return { fired: false, blocked: false, reason: `status_${newStatus}_not_actionable` };
}

async function firePurchaseEvent(pending: {
  id: string;
  orderId: string | null;
  wooOrderId: string | null;
  eventId: string;
  eventSourceUrl: string;
  email: string | null;
  phone: string | null;
  firstName: string | null;
  lastName: string | null;
  city: string | null;
  zipCode: string | null;
  externalId: string | null;
  clientIpAddress: string | null;
  clientUserAgent: string | null;
  fbc: string | null;
  fbp: string | null;
  orderValue: number;
  currency: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  utmTerm: string | null;
  utmContent: string | null;
}): Promise<{ fired: boolean; blocked: boolean; reason?: string }> {
  try {
    // Task #1758 — Tracking-firewall: ALL purchase-konvertering må passere
    // gjennom TrackingDispatcher.fire() før den treffer Meta CAPI / Google
    // Enhanced Conversions. Dispatcheren leser orders.tracking_gate_status:
    //   approved        → kjører providerCall direkte (samme som før)
    //   pending_review  → legger event i pending_tracking_queue (cron flusher
    //                     når admin godkjenner)
    //   rejected        → skriver til discarded_tracking_log, returnerer
    //                     uten å treffe ad-plattformene
    // Dette stenger hovedhullet hvor pipeline satte gate-status, men cron-en
    // ignorerte den og fyrte uansett.
    const facebookPayload = {
      eventName: 'Purchase' as const,
      eventTime: Math.floor(Date.now() / 1000),
      eventId: pending.eventId,
      eventSourceUrl: pending.eventSourceUrl,
      actionSource: 'website' as const,
      userData: {
        email: pending.email || undefined,
        phone: pending.phone || undefined,
        firstName: pending.firstName || undefined,
        lastName: pending.lastName || undefined,
        city: pending.city || undefined,
        zipCode: pending.zipCode || undefined,
        country: 'no',
        externalId: pending.externalId || undefined,
        clientIpAddress: pending.clientIpAddress || undefined,
        clientUserAgent: pending.clientUserAgent || undefined,
        fbc: pending.fbc || undefined,
        fbp: pending.fbp || undefined,
      },
      customData: {
        value: pending.orderValue,
        currency: pending.currency || 'NOK',
        orderId: pending.wooOrderId || pending.orderId || undefined,
        contentName: 'Royal Tan Betakaroten',
        contentCategory: 'kosttilskudd',
        utmSource: pending.utmSource || undefined,
        utmMedium: pending.utmMedium || undefined,
        utmCampaign: pending.utmCampaign || undefined,
        utmTerm: pending.utmTerm || undefined,
        utmContent: pending.utmContent || undefined,
      },
    };

    let result: { success: boolean; error?: string } = { success: false };
    if (pending.orderId) {
      let providerError: unknown = null;
      const outcome = await trackingDispatcherFire({
        orderId: pending.orderId,
        eventKind: 'purchase_capi',
        payload: facebookPayload as unknown as Record<string, unknown>,
        providerCall: async () => {
          const r = await sendAndLogFacebookEvent(facebookPayload, {
            orderId: pending.orderId || undefined,
            wooOrderId: pending.wooOrderId || undefined,
            isDelayed: true,
          });
          if (!r.success) {
            providerError = r.error || 'fb_unknown_error';
            throw new Error(typeof providerError === 'string' ? providerError : 'fb_unknown_error');
          }
        },
      }).catch((err: unknown) => {
        providerError = err instanceof Error ? err.message : String(err);
        return null;
      });

      if (outcome?.status === 'queued') {
        await storage.updatePendingConversionStatus(pending.id, 'pending', { cancelReason: 'tracking_gate_pending_review' });
        console.log(`[DelayedConversion] Meta Purchase QUEUED (tracking-firewall pending_review) for woo order ${pending.wooOrderId}`);
        return { fired: false, blocked: true, reason: 'tracking_gate_pending_review' };
      }
      if (outcome?.status === 'discarded') {
        await storage.updatePendingConversionStatus(pending.id, 'fraud_blocked', { cancelReason: 'tracking_gate_rejected' });
        console.log(`[DelayedConversion] Meta Purchase DISCARDED (tracking-firewall rejected) for woo order ${pending.wooOrderId}`);
        return { fired: false, blocked: true, reason: 'tracking_gate_rejected' };
      }
      if (outcome?.status === 'fired') {
        result = { success: true };
      } else if (providerError) {
        result = { success: false, error: typeof providerError === 'string' ? providerError : 'fb_provider_error' };
      } else {
        result = { success: false, error: 'tracking_dispatcher_unknown_outcome' };
      }
    } else {
      // Fallback: ingen intern orderId → ikke gjennom dispatcher (woo-only-flyt
      // uten ordre-rad). Behold opprinnelig oppførsel for bakoverkompat.
      result = await sendAndLogFacebookEvent(facebookPayload, {
        orderId: pending.orderId || undefined,
        wooOrderId: pending.wooOrderId || undefined,
        isDelayed: true,
      });
    }

    if (result.success) {
      await storage.updatePendingConversionStatus(pending.id, 'fired');
      if (pending.orderId) {
        await storage.updateOrderFbPurchase(pending.orderId, new Date());
      }
      console.log(`[DelayedConversion] Meta Purchase event FIRED for woo order ${pending.wooOrderId}, eventId=${pending.eventId}`);

      if (isGoogleAdsConfigured()) {
        try {
          let gclid: string | undefined;
          if (pending.orderId) {
            const order = await storage.getOrderById(pending.orderId);
            gclid = order?.gclid || undefined;
          }
          const googlePayload = {
            orderId: pending.wooOrderId || pending.orderId || '',
            orderValue: pending.orderValue,
            currency: pending.currency || 'NOK',
            email: pending.email || undefined,
            phone: pending.phone || undefined,
            firstName: pending.firstName || undefined,
            lastName: pending.lastName || undefined,
            gclid,
          };
          // Task #1758 — gate også Google Enhanced Conversions gjennom
          // dispatcher. Hvis ordre er pending_review, fyrer vi ikke nå —
          // cron flusher senere når admin godkjenner.
          if (pending.orderId) {
            await trackingDispatcherFire({
              orderId: pending.orderId,
              eventKind: 'purchase_gads',
              payload: googlePayload as unknown as Record<string, unknown>,
              providerCall: async () => {
                const r = await uploadEnhancedConversion(googlePayload);
                if (!r.success) throw new Error(r.error || 'gads_unknown_error');
              },
            }).then((outcome) => {
              if (outcome.status === 'fired') {
                console.log(`[DelayedConversion] Google Enhanced Conversion sent for woo order ${pending.wooOrderId}`);
              } else if (outcome.status === 'queued') {
                console.log(`[DelayedConversion] Google Enhanced Conversion QUEUED (pending_review) for woo order ${pending.wooOrderId}`);
              } else if (outcome.status === 'discarded') {
                console.log(`[DelayedConversion] Google Enhanced Conversion DISCARDED (rejected) for woo order ${pending.wooOrderId}`);
              }
            }).catch((err: unknown) => {
              console.error(`[DelayedConversion] Google Enhanced Conversion error for woo order ${pending.wooOrderId}:`, err instanceof Error ? err.message : err);
            });
          }
        } catch (googleErr) {
          console.error(`[DelayedConversion] Google Enhanced Conversion outer error for woo order ${pending.wooOrderId}:`, googleErr);
        }
      }

      if (pending.orderId) {
        try {
          const order = await storage.getOrderById(pending.orderId);
          if (order?.visitorId) {
            await closeHypothesisLoop(order.visitorId, pending.orderId);
            console.log(`[DelayedConversion] Hypothesis loop closed for visitor ${order.visitorId}, order ${pending.orderId}`);
          }
        } catch (hypothesisErr) {
          console.error(`[DelayedConversion] Hypothesis loop close error:`, hypothesisErr);
        }
      }

      return { fired: true, blocked: false };
    } else {
      console.error(`[DelayedConversion] Failed to fire Purchase for woo order ${pending.wooOrderId}: ${result.error}`);
      return { fired: false, blocked: false, reason: `fb_error: ${result.error}` };
    }
  } catch (error) {
    console.error(`[DelayedConversion] Error firing Purchase for woo order ${pending.wooOrderId}:`, error);
    return { fired: false, blocked: false, reason: 'exception' };
  }
}

const conversionRetryTracker = new Map<string, { attempts: number; lastAttempt: number }>();

export async function retryFailedConversions(): Promise<{ retried: number; fired: number; expired: number }> {
  let retried = 0;
  let fired = 0;
  let expired = 0;

  try {
    const pendingList = await storage.getPendingConversions('pending');
    const cutoff = new Date(Date.now() - CONVERSION_RETRY_MAX_AGE_HOURS * 60 * 60 * 1000);
    const now = Date.now();
    const RETRY_BACKOFF_BASE = 5 * 60 * 1000;
    const MAX_BATCH = 10;

    let processed = 0;

    for (const pending of pendingList) {
      if (processed >= MAX_BATCH) break;

      if (pending.createdAt && new Date(pending.createdAt) < cutoff) {
        await storage.updatePendingConversionStatus(pending.id, 'expired', {
          cancelReason: `Utløpt etter ${CONVERSION_RETRY_MAX_AGE_HOURS} timer uten statusoppdatering`,
        });
        conversionRetryTracker.delete(pending.id);
        expired++;
        processed++;
        continue;
      }

      const tracker = conversionRetryTracker.get(pending.id);
      if (tracker) {
        if (tracker.attempts >= MAX_CONVERSION_RETRIES) {
          await storage.updatePendingConversionStatus(pending.id, 'failed', {
            cancelReason: `Maks ${MAX_CONVERSION_RETRIES} forsøk oppbrukt`,
          });
          conversionRetryTracker.delete(pending.id);
          processed++;
          continue;
        }
        const backoff = RETRY_BACKOFF_BASE * Math.pow(2, tracker.attempts - 1);
        if (now - tracker.lastAttempt < backoff) continue;
      }

      if (pending.wooOrderId) {
        try {
          const order = await storage.getOrderByWooOrderId(pending.wooOrderId);
          let effectiveStatus = order?.wooStatus || '';

          if (!FIRE_STATUSES.includes(effectiveStatus) && !BLOCKED_STATUSES.includes(effectiveStatus)) {
            try {
              const { fetchWooOrderStatus } = await import('./woocommerce');
              const liveStatus = await fetchWooOrderStatus(pending.wooOrderId);
              if (liveStatus) {
                effectiveStatus = liveStatus;
                if (order) {
                  await storage.updateOrderWooStatus(order.id, liveStatus);
                  console.log(`[DelayedConversion] Synced wooStatus from API: order ${pending.wooOrderId} → ${liveStatus}`);
                }
              }
            } catch (apiErr: any) {
              console.warn(`[DelayedConversion] WooCommerce API check failed for ${pending.wooOrderId}: ${apiErr.message}`);
            }
          }

          if (FIRE_STATUSES.includes(effectiveStatus)) {
            const t = tracker || { attempts: 0, lastAttempt: 0 };
            t.attempts++;
            t.lastAttempt = now;
            conversionRetryTracker.set(pending.id, t);

            retried++;
            processed++;
            const result = await firePurchaseEvent(pending);
            if (result.fired) {
              fired++;
              conversionRetryTracker.delete(pending.id);
              console.log(`[DelayedConversion] Retry successful for woo order ${pending.wooOrderId}`);
            }
          } else if (BLOCKED_STATUSES.includes(effectiveStatus)) {
            await storage.updatePendingConversionStatus(pending.id, 'cancelled', {
              cancelReason: `Kansellert ved retry: WooCommerce-status ${effectiveStatus}`,
            });
            conversionRetryTracker.delete(pending.id);
            processed++;
          }
        } catch (err) {
          console.error(`[DelayedConversion] Retry error for woo order ${pending.wooOrderId}:`, err);
        }
      }
    }

    if (retried > 0 || expired > 0) {
      console.log(`[DelayedConversion] Retry sweep: ${retried} retried, ${fired} fired, ${expired} expired`);
    }
  } catch (error) {
    console.error('[DelayedConversion] Retry sweep error:', error);
  }

  return { retried, fired, expired };
}

