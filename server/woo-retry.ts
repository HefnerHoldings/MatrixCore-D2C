import { storage } from './storage';
import { createSubscriptionOrder } from './woocommerce';
import { createPendingConversion } from './delayed-conversion';
import { invalidateOrderCaches } from './cache';

const MAX_RETRIES = 3;

export async function retryFailedWooOrders(): Promise<{ retried: number; succeeded: number; failed: number }> {
  let retried = 0;
  let succeeded = 0;
  let failed = 0;

  try {
    const failedOrders = await storage.getOrdersByStatus('woo_failed');
    if (failedOrders.length === 0) return { retried, succeeded, failed };

    console.log(`[WooRetry] Found ${failedOrders.length} failed orders to retry`);

    for (const order of failedOrders) {
      const retryCount = order.retryCount || 0;
      if (retryCount >= MAX_RETRIES) {
        if (order.status !== 'woo_failed_permanent') {
          await storage.updateOrderStatus(order.id, 'woo_failed_permanent');
          console.log(`[WooRetry] Order ${order.id} exceeded max retries (${MAX_RETRIES}), marked permanent`);
        }
        continue;
      }

      retried++;
      try {
        const orderData = {
          firstName: order.firstName,
          lastName: order.lastName,
          address: order.address || '',
          zipCode: order.zipCode || '',
          city: order.city || '',
          email: order.email,
          phone: order.phone,
          utmSource: order.utmSource,
          utmMedium: order.utmMedium,
          utmCampaign: order.utmCampaign,
          utmTerm: order.utmTerm,
          utmContent: order.utmContent,
          referrer: order.referrer,
          landingPage: order.landingPage,
          gclid: order.gclid,
          fbclid: order.fbclid,
        };

        const wooResult = await createSubscriptionOrder(orderData);

        if (wooResult.success && wooResult.orderId) {
          await storage.updateOrderStatus(order.id, 'woo_created');
          await storage.updateOrderWooId(order.id, wooResult.orderId.toString());
          await storage.incrementOrderRetryCount(order.id);

          await createPendingConversion({
            orderId: order.id,
            wooOrderId: wooResult.orderId.toString(),
            eventSourceUrl: order.landingPage || 'https://betakaroten.plus/bestill',
            email: order.email,
            phone: order.phone,
            firstName: order.firstName,
            lastName: order.lastName,
            city: order.city || undefined,
            zipCode: order.zipCode || undefined,
            clientIpAddress: order.ipAddress || undefined,
            clientUserAgent: order.userAgent || undefined,
            orderValue: order.orderValue || 228,
            currency: 'NOK',
            utmSource: order.utmSource || undefined,
            utmMedium: order.utmMedium || undefined,
            utmCampaign: order.utmCampaign || undefined,
            fraudScore: order.fraudScore || 0,
            fraudBlocked: false,
          });

          succeeded++;
          console.log(`[WooRetry] Order ${order.id} successfully retried → WooCommerce #${wooResult.orderId}`);
        } else {
          await storage.incrementOrderRetryCount(order.id);
          failed++;
          console.error(`[WooRetry] Order ${order.id} retry failed (attempt ${retryCount + 1}/${MAX_RETRIES}): ${wooResult.error}`);
        }
      } catch (err) {
        await storage.incrementOrderRetryCount(order.id);
        failed++;
        console.error(`[WooRetry] Order ${order.id} retry exception (attempt ${retryCount + 1}/${MAX_RETRIES}):`, err);
      }
    }
  } catch (err) {
    console.error('[WooRetry] Error in retry loop:', err);
  }

  if (retried > 0) {
    invalidateOrderCaches();
    console.log(`[WooRetry] Completed: ${retried} retried, ${succeeded} succeeded, ${failed} failed`);
  }

  return { retried, succeeded, failed };
}
