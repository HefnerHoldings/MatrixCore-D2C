const WOOCOMMERCE_URL = process.env.WOOCOMMERCE_URL || "https://royaltan.no";
const CONSUMER_KEY = process.env.WOOCOMMERCE_CONSUMER_KEY;
const CONSUMER_SECRET = process.env.WOOCOMMERCE_CONSUMER_SECRET;
const SUBSCRIPTION_PRODUCT_ID = parseInt(process.env.WOOCOMMERCE_PRODUCT_ID || "0");

const NROP_API_KEY = process.env.NROP_API_KEY;
const NROP_PASSWORD = process.env.NROP_PASSWORD;

const INTOUCH_USERNAME = process.env.INTOUCH_USERNAME;
const INTOUCH_PASSWORD = process.env.INTOUCH_PASSWORD;

interface WooCustomer {
  id: number;
  email: string;
  first_name: string;
  last_name: string;
  billing: {
    first_name: string;
    last_name: string;
    address_1: string;
    postcode: string;
    city: string;
    phone: string;
    email: string;
  };
}

export interface OrderData {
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
}

async function wooFetch(endpoint: string, options: RequestInit = {}) {
  if (!CONSUMER_KEY || !CONSUMER_SECRET) {
    throw new Error("WooCommerce API credentials not configured");
  }

  const auth = Buffer.from(`${CONSUMER_KEY}:${CONSUMER_SECRET}`).toString("base64");
  
  const response = await fetch(`${WOOCOMMERCE_URL}/wp-json/wc/v3${endpoint}`, {
    ...options,
    headers: {
      "Authorization": `Basic ${auth}`,
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error(`WooCommerce API error: ${response.status} - ${errorText}`);
    throw new Error(`WooCommerce API error: ${response.status}`);
  }

  return response.json();
}

const WOO_STATUS_MAP: Record<string, string> = {
  'pending': 'pending',
  'processing': 'processing',
  'on-hold': 'on-hold',
  'completed': 'completed',
  'cancelled': 'cancelled',
  'refunded': 'refunded',
  'failed': 'failed',
  'trash': 'cancelled',
};

export async function fetchWooOrderStatus(wooOrderId: string): Promise<string | null> {
  try {
    const data = await wooFetch(`/orders/${wooOrderId}?_fields=status`);
    const rawStatus = data?.status;
    if (!rawStatus) return null;
    return WOO_STATUS_MAP[rawStatus] || rawStatus;
  } catch (err: any) {
    console.error(`[WooCommerce] Failed to fetch order ${wooOrderId} status: ${err.message}`);
    return null;
  }
}

export async function lookupCustomerByPhone(phone: string): Promise<{
  found: boolean;
  customer?: {
    firstName: string;
    lastName: string;
    address: string;
    zipCode: string;
    city: string;
    email: string;
  };
  error?: string;
}> {
  try {
    const normalizedPhone = phone.replace(/\D/g, "");
    
    if (normalizedPhone.length < 8) {
      return { found: false, error: "Ugyldig telefonnummer" };
    }

    // Try InTouch API first (Norwegian phone directory)
    const intouchResult = await lookupWithInTouch(normalizedPhone);
    if (intouchResult.found) {
      return intouchResult;
    }

    // Fallback to NROP if configured
    if (NROP_API_KEY && NROP_PASSWORD) {
      const nropResult = await lookupWithNROP(normalizedPhone);
      if (nropResult.found) {
        return nropResult;
      }
    }

    // Final fallback to WooCommerce customer database
    const wooResult = await lookupInWooCommerce(normalizedPhone);
    return wooResult;
  } catch (error) {
    console.error("Error looking up customer:", error);
    return { found: false, error: "Kunne ikke slå opp kunde" };
  }
}

// InTouch Norwegian phone directory lookup
async function lookupWithInTouch(phone: string): Promise<{
  found: boolean;
  customer?: {
    firstName: string;
    lastName: string;
    address: string;
    zipCode: string;
    city: string;
    email: string;
  };
  error?: string;
}> {
  try {
    // Build URL with encoded credentials (HTTPS required)
    if (!INTOUCH_USERNAME || !INTOUCH_PASSWORD) {
      console.warn('[InTouch] INTOUCH_USERNAME or INTOUCH_PASSWORD not set');
      return { found: false, error: 'InTouch credentials not configured' };
    }
    const url = `https://live.intouch.no/tk/search.php?qry=${phone}&maxpass=1&format=json&username=${encodeURIComponent(INTOUCH_USERNAME)}&password=${encodeURIComponent(INTOUCH_PASSWORD)}`;
    
    const response = await fetch(url);
    
    if (!response.ok) {
      console.error("InTouch API error:", response.status);
      return { found: false };
    }

    // Handle legacy encoding (ISO-8859-1 to UTF-8 conversion like PHP's utf8_encode)
    const buffer = await response.arrayBuffer();
    const decoder = new TextDecoder('iso-8859-1');
    const text = decoder.decode(buffer);
    
    // Parse JSON after encoding conversion
    const data = JSON.parse(text);

    // Check if we have valid result data
    // API returns result as object with keys "1", "2", etc. for matches
    if (data && data.result && typeof data.result === 'object') {
      // Try to find the first listing result (key "1")
      const firstResult = data.result["1"];
      if (firstResult?.listing?.duplicates?.[0]) {
        const person = firstResult.listing.duplicates[0];
        
        // Build address from veinavn + husnr (matching WordPress implementation)
        const address = person.husnr 
          ? `${person.veinavn || ""} ${person.husnr}`.trim()
          : person.veinavn || "";

        return {
          found: true,
          customer: {
            firstName: person.fornavn || "",
            lastName: person.etternavn || "",
            address: address,
            zipCode: person.postnr || "",
            city: person.poststed || "",
            email: "", // InTouch doesn't provide email
          },
        };
      }
    }

    return { found: false };
  } catch (error) {
    console.error("InTouch lookup error:", error);
    return { found: false };
  }
}

async function lookupWithNROP(phone: string): Promise<{
  found: boolean;
  customer?: {
    firstName: string;
    lastName: string;
    address: string;
    zipCode: string;
    city: string;
    email: string;
  };
  error?: string;
}> {
  try {
    if (!NROP_API_KEY || !NROP_PASSWORD) {
      return { found: false };
    }

    const credentials = Buffer.from(`${NROP_API_KEY}:${NROP_PASSWORD}`).toString("base64");
    const phoneE164 = encodeURIComponent(`+47${phone}`);

    const response = await fetch(`https://api.nrop.no/nrop/${phoneE164}`, {
      headers: {
        "Authorization": `Basic ${credentials}`,
        "Accept-Version": "1.2",
      },
    });

    if (!response.ok) {
      if (response.status === 404) {
        return { found: false };
      }
      throw new Error(`NROP API error: ${response.status}`);
    }

    const data = await response.json();

    if (data.firstName || data.lastName || data.address) {
      return {
        found: true,
        customer: {
          firstName: data.firstName || "",
          lastName: data.lastName || "",
          address: data.address || "",
          zipCode: data.postalCode || "",
          city: data.city || "",
          email: "",
        },
      };
    }

    return { found: false };
  } catch (error) {
    console.error("NROP lookup error:", error);
    return { found: false };
  }
}

async function lookupInWooCommerce(phone: string): Promise<{
  found: boolean;
  customer?: {
    firstName: string;
    lastName: string;
    address: string;
    zipCode: string;
    city: string;
    email: string;
  };
  error?: string;
}> {
  try {
    let page = 1;
    const perPage = 100;
    let matchingCustomer: WooCustomer | undefined;
    
    while (!matchingCustomer && page <= 5) {
      const customers: WooCustomer[] = await wooFetch(`/customers?per_page=${perPage}&page=${page}`);
      
      if (customers.length === 0) break;
      
      matchingCustomer = customers.find(customer => {
        const billingPhone = customer.billing?.phone?.replace(/\D/g, "") || "";
        return billingPhone === phone || 
               billingPhone.endsWith(phone) || 
               phone.endsWith(billingPhone);
      });
      
      if (customers.length < perPage) break;
      page++;
    }
    
    if (matchingCustomer) {
      return {
        found: true,
        customer: {
          firstName: matchingCustomer.billing.first_name || matchingCustomer.first_name,
          lastName: matchingCustomer.billing.last_name || matchingCustomer.last_name,
          address: matchingCustomer.billing.address_1,
          zipCode: matchingCustomer.billing.postcode,
          city: matchingCustomer.billing.city,
          email: matchingCustomer.billing.email || matchingCustomer.email,
        },
      };
    }

    return { found: false };
  } catch (error) {
    console.error("WooCommerce lookup error:", error);
    return { found: false };
  }
}

export async function createSubscriptionOrder(orderData: OrderData): Promise<{
  success: boolean;
  orderId?: number;
  orderKey?: string;
  error?: string;
}> {
  try {
    if (!SUBSCRIPTION_PRODUCT_ID || SUBSCRIPTION_PRODUCT_ID === 0) {
      throw new Error("WooCommerce product ID not configured. Set WOOCOMMERCE_PRODUCT_ID environment variable.");
    }

    const attributionParts: string[] = [];
    if (orderData.utmSource) attributionParts.push(`Kilde: ${orderData.utmSource}`);
    if (orderData.utmMedium) attributionParts.push(`Medium: ${orderData.utmMedium}`);
    if (orderData.utmCampaign) attributionParts.push(`Kampanje: ${orderData.utmCampaign}`);
    if (orderData.referrer) attributionParts.push(`Referrer: ${orderData.referrer}`);
    if (orderData.landingPage) attributionParts.push(`Landingsside: ${orderData.landingPage}`);

    const customerNote = attributionParts.length > 0
      ? `Bestilling via betakaroten.plus | ${attributionParts.join(' | ')}`
      : 'Bestilling via betakaroten.plus';

    const order = await wooFetch("/orders", {
      method: "POST",
      body: JSON.stringify({
        status: "processing",
        created_via: "betakaroten.plus",
        payment_method: "invoice",
        payment_method_title: "Faktura",
        set_paid: false,
        customer_note: customerNote,
        billing: {
          first_name: orderData.firstName,
          last_name: orderData.lastName,
          address_1: orderData.address,
          postcode: orderData.zipCode,
          city: orderData.city,
          country: "NO",
          email: orderData.email,
          phone: `+47${orderData.phone}`,
        },
        shipping: {
          first_name: orderData.firstName,
          last_name: orderData.lastName,
          address_1: orderData.address,
          postcode: orderData.zipCode,
          city: orderData.city,
          country: "NO",
        },
        line_items: [
          {
            product_id: SUBSCRIPTION_PRODUCT_ID,
            name: "Royal Tan Betakaroten+",
            quantity: 1,
          },
        ],
        shipping_lines: [
          {
            method_id: "flat_rate",
            method_title: "Frakt",
            total: "49.00",
          },
        ],
        meta_data: [
          {
            key: "_subscription_order",
            value: "yes",
          },
          {
            key: "_order_source",
            value: "betakaroten.plus",
          },
          ...(orderData.utmSource ? [{ key: "_utm_source", value: orderData.utmSource }] : []),
          ...(orderData.utmMedium ? [{ key: "_utm_medium", value: orderData.utmMedium }] : []),
          ...(orderData.utmCampaign ? [{ key: "_utm_campaign", value: orderData.utmCampaign }] : []),
          ...(orderData.utmTerm ? [{ key: "_utm_term", value: orderData.utmTerm }] : []),
          ...(orderData.utmContent ? [{ key: "_utm_content", value: orderData.utmContent }] : []),
          ...(orderData.referrer ? [{ key: "_referrer", value: orderData.referrer }] : []),
          ...(orderData.landingPage ? [{ key: "_landing_page", value: orderData.landingPage }] : []),
          ...(orderData.gclid ? [{ key: "_gclid", value: orderData.gclid }] : []),
          ...(orderData.fbclid ? [{ key: "_fbclid", value: orderData.fbclid }] : []),
        ],
      }),
    });

    return {
      success: true,
      orderId: order.id,
      orderKey: order.order_key,
    };
  } catch (error) {
    console.error("Error creating order:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Kunne ikke opprette ordre",
    };
  }
}

export async function getSubscriptionProducts(): Promise<any[]> {
  try {
    const products = await wooFetch("/products?type=subscription&status=publish");
    return products;
  } catch (error) {
    console.error("Error fetching products:", error);
    return [];
  }
}

interface WooSubscription {
  id: number;
  status: string;
  start_date_gmt: string;
  end_date_gmt: string;
  next_payment_date_gmt: string;
  cancelled_date_gmt?: string;
  billing_period: string;
  billing_interval: string;
  total: string;
  payment_count?: number;
  billing: {
    phone: string;
    email: string;
    first_name: string;
    last_name: string;
  };
  related_orders?: Array<{ id: number }>;
}

export async function fetchWooSubscriptions(): Promise<WooSubscription[]> {
  const allSubs: WooSubscription[] = [];
  let page = 1;
  const perPage = 100;

  try {
    while (true) {
      const subs: WooSubscription[] = await wooFetch(
        `/subscriptions?per_page=${perPage}&page=${page}&orderby=date&order=desc`
      );

      if (!Array.isArray(subs) || subs.length === 0) break;
      allSubs.push(...subs);

      if (subs.length < perPage) break;
      page++;
      if (page > 50) break;
    }

    console.log(`[WooCommerce] Fetched ${allSubs.length} subscriptions (${page} pages)`);
    return allSubs;
  } catch (error) {
    console.error("[WooCommerce] Error fetching subscriptions:", error);
    return [];
  }
}

interface WooProductStock {
  id: number;
  name: string;
  sku: string;
  stock_quantity: number | null;
  stock_status: string;
  manage_stock: boolean;
  meta_data?: Array<{ key: string; value: string }>;
}

export async function fetchWooProductStock(): Promise<WooProductStock[]> {
  const all: WooProductStock[] = [];
  let page = 1;
  const perPage = 100;

  try {
    while (true) {
      const items: WooProductStock[] = await wooFetch(
        `/products?per_page=${perPage}&page=${page}&status=publish&_fields=id,name,sku,stock_quantity,stock_status,manage_stock,meta_data`,
      );
      if (!Array.isArray(items) || items.length === 0) break;
      all.push(...items);
      if (items.length < perPage) break;
      page++;
      if (page > 50) break;
    }
    console.log(`[WooCommerce] Fetched ${all.length} products for inventory sync (${page} pages)`);
    return all;
  } catch (error) {
    console.error("[WooCommerce] Error fetching products for inventory:", error);
    throw error;
  }
}

export async function syncInventory(): Promise<{ synced: number; updated: number; created: number; errors: number; skipped: number }> {
  const { db } = await import("./db");
  const { productInventory, products: productsTable, wooSyncLog } = await import("@shared/schema");
  const { eq } = await import("drizzle-orm");

  const startedAt = new Date();
  const [logRow] = await db.insert(wooSyncLog).values({
    syncType: "inventory",
    status: "running",
  }).returning();

  let created = 0;
  let updated = 0;
  let errors = 0;
  let skipped = 0;
  let processed = 0;
  const errorMessages: string[] = [];

  try {
    const items = await fetchWooProductStock();

    for (const item of items) {
      try {
        const sku = (item.sku || "").trim();
        if (!sku) { skipped++; continue; }

        processed++;

        const productName = item.name || sku;
        const stockQuantity = typeof item.stock_quantity === "number" ? item.stock_quantity : 0;
        const stockStatus = item.stock_status || "instock";
        const manageStock = item.manage_stock === true;

        // Optional expiry date from meta (look for common keys)
        let expiresAt: Date | null = null;
        const expiryKeys = ["_expiry_date", "expiry_date", "_best_before", "best_before"];
        for (const meta of item.meta_data || []) {
          if (expiryKeys.includes(meta.key) && meta.value) {
            const parsed = new Date(meta.value);
            if (!isNaN(parsed.getTime())) { expiresAt = parsed; break; }
          }
        }

        // Try to link to local products row by slug-like match on sku.
        let productId: string | null = null;
        try {
          const [match] = await db.select({ id: productsTable.id })
            .from(productsTable)
            .where(eq(productsTable.slug, sku.toLowerCase()))
            .limit(1);
          if (match) productId = match.id;
        } catch { /* ignore */ }

        const existing = await db.select({ id: productInventory.id })
          .from(productInventory)
          .where(eq(productInventory.sku, sku))
          .limit(1);

        if (existing.length > 0) {
          await db.update(productInventory).set({
            productId,
            wooProductId: String(item.id),
            productName,
            stockQuantity,
            stockStatus,
            manageStock,
            expiresAt,
            lastSyncedAt: new Date(),
            updatedAt: new Date(),
          }).where(eq(productInventory.sku, sku));
          updated++;
        } else {
          await db.insert(productInventory).values({
            sku,
            productId,
            wooProductId: String(item.id),
            productName,
            stockQuantity,
            stockStatus,
            manageStock,
            expiresAt,
          });
          created++;
        }
      } catch (err: any) {
        errors++;
        const msg = err instanceof Error ? err.message : String(err);
        if (errorMessages.length < 5) errorMessages.push(`${item.sku || item.id}: ${msg}`);
        console.error(`[WooCommerce] Inventory upsert error for ${item.sku || item.id}:`, msg);
      }
    }

    const completedAt = new Date();
    await db.update(wooSyncLog).set({
      status: errors > 0 && (created + updated) === 0 ? "failed" : "success",
      recordsProcessed: processed,
      recordsCreated: created,
      recordsUpdated: updated,
      errors: errorMessages.length > 0 ? errorMessages.join("; ") : null,
      completedAt,
      duration: completedAt.getTime() - startedAt.getTime(),
    }).where(eq(wooSyncLog.id, logRow.id));

    console.log(`[WooCommerce] Inventory sync complete: ${created} created, ${updated} updated, ${skipped} skipped (no SKU), ${errors} errors`);
    return { synced: created + updated, created, updated, errors, skipped };
  } catch (error: any) {
    const completedAt = new Date();
    const msg = error instanceof Error ? error.message : String(error);
    await db.update(wooSyncLog).set({
      status: "failed",
      recordsProcessed: processed,
      recordsCreated: created,
      recordsUpdated: updated,
      errors: msg,
      completedAt,
      duration: completedAt.getTime() - startedAt.getTime(),
    }).where(eq(wooSyncLog.id, logRow.id));
    console.error("[WooCommerce] Inventory sync failed:", msg);
    throw error;
  }
}

export async function syncSubscriptions(): Promise<{ synced: number; errors: number }> {
  const { db } = await import("./db");
  const { subscriptions, customers } = await import("@shared/schema");
  const { eq, sql } = await import("drizzle-orm");

  const wooSubs = await fetchWooSubscriptions();
  let synced = 0;
  let errors = 0;

  for (const sub of wooSubs) {
    try {
      const phone = sub.billing?.phone?.replace(/\D/g, "") || "";
      if (!phone || phone.length < 8) continue;

      const normalizedPhone = phone.startsWith("47") ? phone : `47${phone}`;
      const phoneVariants = [normalizedPhone, phone, `+${normalizedPhone}`, `+47${phone}`];

      let customerId: string | null = null;
      for (const pv of phoneVariants) {
        const [found] = await db.select({ id: customers.id }).from(customers).where(eq(customers.phone, pv)).limit(1);
        if (found) { customerId = found.id; break; }
      }

      const startDate = sub.start_date_gmt ? new Date(sub.start_date_gmt) : null;
      const cancelledDate = sub.cancelled_date_gmt && sub.cancelled_date_gmt !== "0000-00-00 00:00:00"
        ? new Date(sub.cancelled_date_gmt) : null;
      const endDate = sub.end_date_gmt && sub.end_date_gmt !== "0000-00-00 00:00:00"
        ? new Date(sub.end_date_gmt) : null;
      const nextPayment = sub.next_payment_date_gmt && sub.next_payment_date_gmt !== "0000-00-00 00:00:00"
        ? new Date(sub.next_payment_date_gmt) : null;

      const renewalCount = sub.payment_count || 0;
      const recurringAmount = Math.round(parseFloat(sub.total || "0") * 100);
      const relatedIds = (sub.related_orders || []).map(o => String(o.id));

      const statusMap: Record<string, string> = {
        "active": "active",
        "on-hold": "on-hold",
        "cancelled": "cancelled",
        "expired": "expired",
        "pending-cancel": "pending-cancel",
        "pending": "pending",
        "switched": "cancelled",
        "trash": "cancelled",
      };
      const mappedStatus = statusMap[sub.status] || sub.status;

      await db.insert(subscriptions).values({
        wooSubscriptionId: String(sub.id),
        customerId,
        phone: normalizedPhone,
        status: mappedStatus,
        startDate,
        endDate,
        cancelledDate,
        nextPaymentDate: nextPayment,
        billingPeriod: sub.billing_period || "month",
        billingInterval: parseInt(sub.billing_interval || "1") || 1,
        totalRenewals: renewalCount,
        recurringAmount,
        relatedOrderIds: relatedIds,
        updatedAt: new Date(),
      }).onConflictDoUpdate({
        target: subscriptions.wooSubscriptionId,
        set: {
          customerId,
          phone: normalizedPhone,
          status: mappedStatus,
          endDate,
          cancelledDate,
          nextPaymentDate: nextPayment,
          totalRenewals: renewalCount,
          recurringAmount,
          relatedOrderIds: relatedIds,
          updatedAt: new Date(),
        },
      });

      if (customerId) {
        const now = new Date();
        const durationDays = startDate
          ? Math.floor(((cancelledDate || now).getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24))
          : 0;

        await db.update(customers).set({
          subscriptionStatus: mappedStatus,
          subscriptionStartDate: startDate,
          subscriptionCancelledDate: cancelledDate,
          subscriptionDurationDays: Math.max(0, durationDays),
          totalRenewals: renewalCount,
          nextPaymentDate: nextPayment,
          clv: sql`GREATEST(COALESCE(${customers.totalRevenue}, 0), 0)`,
          updatedAt: now,
        }).where(eq(customers.id, customerId));
      }

      synced++;
    } catch (err) {
      errors++;
      console.error(`[WooCommerce] Subscription sync error for #${sub.id}:`, err);
    }
  }

  console.log(`[WooCommerce] Subscription sync complete: ${synced} synced, ${errors} errors`);
  return { synced, errors };
}
