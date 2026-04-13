import type { Express } from "express";
import { storage } from "../storage";
import { requireAdmin } from "../auth";
import { orderLookupLimiter, publicLimiter, orderDataSchema, abandonedCartSchema, clampInt } from "./shared";
import { lookupCustomerByPhone, createSubscriptionOrder } from "../woocommerce";
import { runFraudCheck, computeAddressHash } from "../fraud-engine";
import { createPendingConversion as createPendingConversionFn } from "../delayed-conversion";
import { sendFraudAlert, sendOrderConfirmationEmail } from "../email";
import { db } from "../db";
import { orders, customers, conversions, pendingConversions } from "@shared/schema";
import { sql, eq, gt } from "drizzle-orm";
import { logger } from "../logger";
import { broadcast } from "../websocket";

const recentOrders = new Map<string, number>();
const fraudBlocked = new Map<string, string>();
setInterval(() => {
  const cutoff = Date.now() - 120 * 1000;
  for (const [ip, time] of recentOrders) {
    if (time < cutoff) recentOrders.delete(ip);
  }
}, 60 * 1000);

function addFraudBlock(orderId: string, ip: string, phone: string, email: string, address: string) {
  fraudBlocked.set(`ip:${ip}`, orderId);
  fraudBlocked.set(`phone:${phone}`, orderId);
  if (email) fraudBlocked.set(`email:${email.toLowerCase()}`, orderId);
  if (address) fraudBlocked.set(`addr:${address.toLowerCase().trim()}`, orderId);
}

function checkFraudBlock(ip: string, phone: string, email: string, address: string): boolean {
  if (fraudBlocked.has(`ip:${ip}`)) return true;
  if (fraudBlocked.has(`phone:${phone}`)) return true;
  if (email && fraudBlocked.has(`email:${email.toLowerCase()}`)) return true;
  if (address && fraudBlocked.has(`addr:${address.toLowerCase().trim()}`)) return true;
  return false;
}

export function unblockFraudOrder(orderId: string) {
  for (const [key, oid] of fraudBlocked) {
    if (oid === orderId) {
      fraudBlocked.delete(key);
    }
  }
}

export function registerOrderRoutes(app: Express) {
  app.post("/api/order/lookup", orderLookupLimiter, async (req, res) => {
    try {
      const { phone } = req.body;
      if (!phone || typeof phone !== "string") {
        return res.status(400).json({ error: "Telefonnummer er påkrevd" });
      }
      const result = await lookupCustomerByPhone(phone);
      res.json(result);
    } catch (error) {
      console.error("Phone lookup error:", error);
      res.status(500).json({ error: "Kunne ikke slå opp telefonnummer" });
    }
  });

  app.post("/api/order/create", async (req, res) => {
    try {
      const parsed = orderDataSchema.safeParse(req.body);
      
      if (!parsed.success) {
        const firstError = parsed.error.errors[0];
        return res.status(400).json({ error: firstError?.message || "Ugyldig data" });
      }

      const clientIpForLimit = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip || 'unknown';
      if (checkFraudBlock(
        clientIpForLimit,
        parsed.data.phone,
        parsed.data.email,
        parsed.data.address
      )) {
        return res.status(429).json({ error: "Bestilling er ikke tilgjengelig. Kontakt kundeservice." });
      }
      const now = Date.now();
      const windowMs = 120 * 1000;
      const entry = recentOrders.get(clientIpForLimit);
      if (entry && (now - entry) < windowMs) {
        return res.status(429).json({ error: "For mange forespørsler. Prøv igjen om 2 minutter." });
      }

      const { utmCampaign, utmTerm, utmContent, utmId, referrer, landingPage, sessionId, visitorId, gclid, fbclid, fbc, fbp, paymentMethod, screenWidth, scrollDepth, sessionPages, sessionEntry, sessionDuration } = req.body;
      let utmSource: string | null = req.body.utmSource || null;
      let utmMedium: string | null = req.body.utmMedium || null;
      if (fbclid && !utmSource) { utmSource = 'facebook'; utmMedium = utmMedium || 'paid'; }
      if (gclid && !utmSource) { utmSource = 'google'; utmMedium = utmMedium || 'cpc'; }
      const clientIp = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip || '';
      const clientUa = req.headers['user-agent'] || '';

      const visitorProfile = visitorId ? await storage.getVisitorProfileByVisitorId(visitorId) : null;

      let ORDER_TOTAL_KR = 228;
      if (process.env.ORDER_TOTAL_KR) {
        const parsed = parseInt(process.env.ORDER_TOTAL_KR, 10);
        if (Number.isFinite(parsed) && parsed > 0) ORDER_TOTAL_KR = parsed;
      } else if (process.env.ORDER_TOTAL_ORE) {
        const parsed = parseInt(process.env.ORDER_TOTAL_ORE, 10);
        if (Number.isFinite(parsed) && parsed > 0) ORDER_TOTAL_KR = Math.floor(parsed / 100);
      }

      const fraudResult = await runFraudCheck({
        phone: parsed.data.phone,
        email: parsed.data.email,
        firstName: parsed.data.firstName,
        lastName: parsed.data.lastName,
        address: parsed.data.address,
        zipCode: parsed.data.zipCode,
        city: parsed.data.city,
        ipAddress: clientIp,
        paymentMethod: paymentMethod || 'card',
        orderValue: ORDER_TOTAL_KR,
        visitorId: visitorId || undefined,
        vpnSuspected: visitorProfile?.vpnSuspected || false,
      });

      const customer = await storage.upsertCustomerByPhone({
        phone: parsed.data.phone,
        email: parsed.data.email,
        firstName: parsed.data.firstName,
        lastName: parsed.data.lastName,
        totalRevenue: 0,
        firstUtmSource: utmSource || null,
        firstUtmMedium: utmMedium || null,
        firstUtmCampaign: utmCampaign || null,
        firstLandingPage: landingPage || null,
        firstReferrer: referrer || null,
        lastUtmSource: utmSource || null,
        lastUtmMedium: utmMedium || null,
        lastUtmCampaign: utmCampaign || null,
      });

      const addressHash = computeAddressHash(parsed.data.address, parsed.data.zipCode, parsed.data.city);
      await storage.upsertCustomerAddress({
        customerId: customer.id,
        phone: parsed.data.phone,
        addressHash,
        address: parsed.data.address,
        zipCode: parsed.data.zipCode,
        city: parsed.data.city,
        names: JSON.stringify([`${parsed.data.firstName} ${parsed.data.lastName}`]),
      });

      let orderStatus = 'pending';
      if (fraudResult.shouldHold) {
        orderStatus = 'fraud_held';
      }

      const orderWithUtm = {
        ...parsed.data,
        utmSource, utmMedium, utmCampaign, utmTerm, utmContent,
        referrer, landingPage, gclid, fbclid,
      };

      let wooResult: { success: boolean; orderId?: number; error?: string } = { success: false };
      if (!fraudResult.shouldHold) {
        wooResult = await createSubscriptionOrder(orderWithUtm);
        if (wooResult.success) orderStatus = 'woo_created';
      }

      const localOrder = await storage.createOrder({
        wooOrderId: wooResult.success ? wooResult.orderId?.toString() : null,
        firstName: parsed.data.firstName,
        lastName: parsed.data.lastName,
        email: parsed.data.email,
        phone: parsed.data.phone,
        address: parsed.data.address,
        zipCode: parsed.data.zipCode,
        city: parsed.data.city,
        orderValue: ORDER_TOTAL_KR,
        status: orderStatus,
        utmSource: utmSource || null,
        utmMedium: utmMedium || null,
        utmCampaign: utmCampaign || null,
        utmTerm: utmTerm || null,
        utmContent: utmContent || null,
        utmId: utmId || null,
        referrer: referrer || null,
        landingPage: landingPage || null,
        sessionId: sessionId || null,
        visitorId: visitorId || null,
        gclid: gclid || null,
        fbclid: fbclid || null,
        ipAddress: clientIp || null,
        userAgent: clientUa || null,
        customerId: customer.id,
        fraudScore: fraudResult.score,
        fraudFlags: fraudResult.flags.length > 0 ? JSON.stringify(fraudResult.flags) : null,
        screenWidth: screenWidth || null,
        scrollDepthOnCheckout: scrollDepth || null,
        sessionPages: sessionPages || null,
        sessionEntry: sessionEntry || null,
        sessionDuration: sessionDuration || null,
      });

      if (orderStatus === 'fraud_held') {
        try {
          const adminUser = await storage.getUserByUsername('admin');
          if (adminUser?.email) {
            await sendFraudAlert({
              id: localOrder.id,
              firstName: localOrder.firstName,
              lastName: localOrder.lastName,
              phone: localOrder.phone,
              email: localOrder.email,
              fraudScore: localOrder.fraudScore || 0,
              fraudFlags: localOrder.fraudFlags || null,
              orderValue: localOrder.orderValue || ORDER_TOTAL_KR,
              createdAt: localOrder.createdAt,
            }, adminUser.email);
          }
        } catch (emailErr) {
          console.error('[Email] Failed to send fraud alert:', emailErr);
        }
      }

      try {
        if (parsed.data.email) {
          const abandonedCarts = await storage.getAbandonedCartsByEmail(parsed.data.email);
          for (const cart of abandonedCarts) {
            if (!cart.recovered) {
              await storage.markCartRecovered(cart.id, localOrder.id);
            }
          }
        }
      } catch (cartErr) {
        console.error("Abandoned cart recovery error:", cartErr);
      }

      try {
        if (parsed.data.email) {
          const existingSub = await storage.getNewsletterSubscriberByEmail(parsed.data.email);
          if (!existingSub) {
            await storage.createNewsletterSubscriber({
              email: parsed.data.email,
              firstName: parsed.data.firstName || null,
              lastName: parsed.data.lastName || null,
              phone: parsed.data.phone || null,
              source: 'ordre',
              status: 'active',
            });
          } else if (existingSub.status === 'unsubscribed') {
            await storage.updateNewsletterSubscriber(existingSub.id, {
              status: 'active',
              firstName: parsed.data.firstName || existingSub.firstName,
              lastName: parsed.data.lastName || existingSub.lastName,
              phone: parsed.data.phone || existingSub.phone,
            });
          }
        }
      } catch (nlErr) {
        console.error("Auto newsletter signup error:", nlErr);
      }

      if (wooResult.success && wooResult.orderId) {
        const externalId = visitorId || undefined;
        const baseUrl = req.headers.origin || `https://${req.headers.host}`;
        await createPendingConversionFn({
          orderId: localOrder.id,
          wooOrderId: wooResult.orderId.toString(),
          eventSourceUrl: `${baseUrl}/bestill`,
          email: parsed.data.email,
          phone: parsed.data.phone,
          firstName: parsed.data.firstName,
          lastName: parsed.data.lastName,
          city: parsed.data.city,
          zipCode: parsed.data.zipCode,
          externalId,
          clientIpAddress: clientIp,
          clientUserAgent: clientUa,
          fbc: fbc || undefined,
          fbp: fbp || undefined,
          orderValue: ORDER_TOTAL_KR,
          currency: 'NOK',
          utmSource: utmSource || undefined, utmMedium: utmMedium || undefined, utmCampaign: utmCampaign || undefined, utmTerm: utmTerm || undefined, utmContent: utmContent || undefined,
          fraudScore: fraudResult.score,
          fraudBlocked: fraudResult.shouldHold,
        });
      }

      if (fraudResult.shouldHold) {
        addFraudBlock(localOrder.id, clientIpForLimit, parsed.data.phone, parsed.data.email, parsed.data.address);
      } else {
        recentOrders.set(clientIpForLimit, Date.now());
      }

      if (fraudResult.shouldHold) {
        console.log(`[Order] Fraud hold: order ${localOrder.id}, score=${fraudResult.score}, flags=${fraudResult.flags.join(', ')}`);

        broadcast("fraud:alert", {
          orderId: localOrder.id,
          score: fraudResult.score,
          flags: fraudResult.flags,
        });

        broadcast("order:new", {
          orderId: localOrder.id,
          status: "fraud_held",
          value: ORDER_TOTAL_KR,
        });

        try {
          const { createAdminNotification } = await import('../notifications');
          await createAdminNotification(
            'fraud_flag',
            `Svindel-flagg: ordre ${localOrder.id}`,
            `Score ${fraudResult.score} — ${fraudResult.flags.join(', ')}. ${parsed.data.firstName} ${parsed.data.lastName}`,
            `/admin/salg?sub=svindel&orderId=${localOrder.id}`,
          );
        } catch {}

        try {
          if (parsed.data.email) {
            const { sendOrderPendingEmail } = await import('../email');
            await sendOrderPendingEmail(parsed.data.email, parsed.data.firstName);
          }
        } catch (pendingEmailErr) {
          console.error('[Email] Failed to send order pending email:', pendingEmailErr);
        }

        res.json({
          success: true,
          fraudHeld: true,
          localOrderId: localOrder.id,
          message: "Ordre mottatt! Vi behandler bestillingen din og sender bekreftelse på e-post.",
        });
      } else if (!wooResult.success) {
        const failedOrder = await storage.updateOrderStatus(localOrder.id, 'woo_failed');
        console.error(`[Order] WooCommerce failed for order ${localOrder.id}: ${wooResult.error}`);

        try {
          const { createAdminNotification } = await import('../notifications');
          await createAdminNotification(
            'woo_error',
            `WooCommerce-feil: ordre ${localOrder.id}`,
            `Kunne ikke opprette ordre i WooCommerce: ${wooResult.error || 'ukjent feil'}`,
            `/admin/system?sub=drift&orderId=${localOrder.id}`,
          );
        } catch {}

        broadcast("order:new", {
          orderId: localOrder.id,
          status: "woo_failed",
          value: ORDER_TOTAL_KR,
        });

        res.json({
          success: true,
          localOrderId: localOrder.id,
          message: "Ordre mottatt! Vi behandler bestillingen din og sender bekreftelse på e-post.",
        });
      } else if (wooResult.success) {
        broadcast("order:new", {
          orderId: localOrder.id,
          wooOrderId: wooResult.orderId,
          status: "completed",
          value: ORDER_TOTAL_KR,
        });

        try {
          if (parsed.data.email) {
            await sendOrderConfirmationEmail({
              customerEmail: parsed.data.email,
              firstName: parsed.data.firstName,
              orderNumber: wooResult.orderId ? `RT-${wooResult.orderId}` : localOrder.id.slice(0, 12),
              productName: 'Royal Tan — 30 dagers forbruk',
              productDescription: 'Velkomstpakke',
              productPrice: 179,
              shippingPrice: 49,
              totalPrice: ORDER_TOTAL_KR,
              subscriptionInfo: 'Etter velkomsttilbudet vil du motta 3 måneders forbruk hver 3. måned for kr 299/mnd. Totalt kr 897 + frakt 49 kr = kr 946 per forsendelse.',
            });
          }
        } catch (confirmEmailErr) {
          console.error('[Email] Failed to send order confirmation:', confirmEmailErr);
        }

        res.json({
          success: true,
          orderId: wooResult.orderId,
          localOrderId: localOrder.id,
          message: "Ordre opprettet! Du vil motta en bekreftelse på e-post fra royaltan.no.",
        });
      }
    } catch (error) {
      console.error("Order creation error:", error);
      res.status(500).json({ error: "Kunne ikke opprette ordre. Prøv igjen senere." });
    }
  });

  // Orders - Get all (admin only)
  app.get("/api/orders", requireAdmin, async (req, res) => {
    try {
      const limit = clampInt(req.query.limit as string | undefined, 100, 1, 1000);
      const days = clampInt(req.query.days as string | undefined, 90, 1, 365);
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);
      
      const orderList = await storage.getOrders({ limit, startDate });
      res.json(orderList);
    } catch (error) {
      console.error("Orders fetch error:", error);
      res.status(500).json({ error: "Could not fetch orders" });
    }
  });

  // Orders - Get single order (admin only)
  app.get("/api/orders/:id", requireAdmin, async (req, res) => {
    try {
      const order = await storage.getOrderById(req.params.id);
      if (!order) {
        return res.status(404).json({ error: "Order not found" });
      }
      res.json(order);
    } catch (error) {
      console.error("Order fetch error:", error);
      res.status(500).json({ error: "Could not fetch order" });
    }
  });

  // Abandoned Cart: save partial form data
  app.post("/api/abandoned-cart", publicLimiter, async (req, res) => {
    try {
      const parsed = abandonedCartSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
      }
      const { firstName, lastName, email, phone, address, zipCode, city, visitorId, sessionId } = parsed.data;

      if (email) {
        const existing = await storage.getAbandonedCartsByEmail(email);
        const active = existing.find(c => !c.recovered && c.expiresAt > new Date());
        if (active) {
          return res.json({ success: true, id: active.id, existing: true });
        }
      }

      const crypto = await import('crypto');
      const recoveryToken = crypto.randomBytes(32).toString('hex');
      const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000);

      const cart = await storage.createAbandonedCart({
        visitorId: visitorId || null,
        sessionId: sessionId || null,
        firstName: firstName || null,
        lastName: lastName || null,
        email: email || null,
        phone: phone || null,
        address: address || null,
        zipCode: zipCode || null,
        city: city || null,
        recoveryToken,
        expiresAt,
      });

      res.json({ success: true, id: cart.id });
    } catch (error) {
      console.error('[AbandonedCart] Error:', error);
      res.status(500).json({ error: "Kunne ikke lagre handlekurv" });
    }
  });

  // Abandoned Cart: recover by token
  app.get("/api/abandoned-cart/recover/:token", publicLimiter, async (req, res) => {
    try {
      const token = req.params.token;
      if (!/^[a-f0-9]{64}$/.test(token)) {
        return res.status(400).json({ error: "Ugyldig token" });
      }
      const cart = await storage.getAbandonedCartByToken(token);
      if (!cart || cart.recovered || cart.expiresAt < new Date()) {
        return res.status(404).json({ error: "Ugyldig eller utløpt lenke" });
      }
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.json({
        firstName: cart.firstName,
        lastName: cart.lastName,
        email: cart.email,
        phone: cart.phone,
        address: cart.address,
        zipCode: cart.zipCode,
        city: cart.city,
      });
    } catch (error) {
      console.error("Kunne ikke hente handlekurv:", error);
      res.status(500).json({ error: "Kunne ikke hente handlekurv" });
    }
  });

  // Admin: abandoned cart stats
  app.get("/api/admin/abandoned-carts/stats", requireAdmin, async (req, res) => {
    try {
      const stats = await storage.getAbandonedCartStats();
      res.json(stats);
    } catch (error) {
      console.error("Kunne ikke hente statistikk:", error);
      res.status(500).json({ error: "Kunne ikke hente statistikk" });
    }
  });

  app.get("/api/admin/fix-ore-to-kroner/preview", requireAdmin, async (_req, res) => {
    try {
      const badOrders = await db.select({
        id: orders.id,
        firstName: orders.firstName,
        lastName: orders.lastName,
        orderValue: orders.orderValue,
        correctedValue: sql<number>`${orders.orderValue} / 100`,
        status: orders.status,
        createdAt: orders.createdAt,
      }).from(orders).where(gt(orders.orderValue, 1000));

      const badConversions = await db.select({
        id: conversions.id,
        value: conversions.value,
      }).from(conversions).where(gt(conversions.value, 1000));

      const allCustomers = await db.select({
        id: customers.id,
        firstName: customers.firstName,
        lastName: customers.lastName,
        totalRevenue: customers.totalRevenue,
        totalOrders: customers.totalOrders,
      }).from(customers);

      res.json({
        ordersToFix: badOrders.length,
        conversionsToFix: badConversions.length,
        customersToRecalc: allCustomers.length,
        orders: badOrders,
        conversions: badConversions,
        customers: allCustomers,
      });
    } catch (error) {
      logger.error("FixOreTilKroner", "Preview error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente forhåndsvisning" });
    }
  });

  app.post("/api/admin/fix-ore-to-kroner", requireAdmin, async (_req, res) => {
    try {
      const fixedOrders = await db.execute(sql`
        UPDATE orders SET order_value = order_value / 100
        WHERE order_value > 1000
        RETURNING id, first_name, last_name, order_value
      `);

      const fixedConversions = await db.execute(sql`
        UPDATE conversions SET value = value / 100
        WHERE value IS NOT NULL AND value > 1000
        RETURNING id, value
      `);

      const fixedPending = await db.execute(sql`
        UPDATE pending_conversions SET order_value = order_value / 100
        WHERE order_value > 1000
        RETURNING id, order_value
      `);

      const recalcCustomers = await db.execute(sql`
        UPDATE customers SET
          total_revenue = COALESCE(
            (SELECT SUM(o.order_value) FROM orders o
             WHERE o.phone = customers.phone
             AND o.status NOT IN ('cancelled', 'refunded', 'fraud_held', 'failed', 'woo_failed', 'woo_failed_permanent')),
            0
          ),
          total_orders = COALESCE(
            (SELECT COUNT(*) FROM orders o
             WHERE o.phone = customers.phone
             AND o.status NOT IN ('cancelled', 'refunded', 'fraud_held', 'failed', 'woo_failed', 'woo_failed_permanent')),
            0
          ),
          clv = COALESCE(
            (SELECT SUM(o.order_value) FROM orders o
             WHERE o.phone = customers.phone
             AND o.status NOT IN ('cancelled', 'refunded', 'fraud_held', 'failed', 'woo_failed', 'woo_failed_permanent')),
            0
          )
        RETURNING id, first_name, last_name, total_revenue, total_orders
      `);

      logger.info("FixOreTilKroner", "Migration completed", {
        ordersFixed: fixedOrders.rows.length,
        conversionsFixed: fixedConversions.rows.length,
        pendingFixed: fixedPending.rows.length,
        customersRecalculated: recalcCustomers.rows.length,
      });

      res.json({
        success: true,
        ordersFixed: fixedOrders.rows.length,
        conversionsFixed: fixedConversions.rows.length,
        pendingConversionsFixed: fixedPending.rows.length,
        customersRecalculated: recalcCustomers.rows.length,
        fixedOrders: fixedOrders.rows,
        recalcCustomers: recalcCustomers.rows,
      });
    } catch (error) {
      logger.error("FixOreTilKroner", "Fix error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke fikse verdier" });
    }
  });
}
