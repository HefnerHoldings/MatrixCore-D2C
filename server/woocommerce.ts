// Woo-credentials hentes nå dynamisk fra `getActiveWooCredentials()` —
// DB først (sites + connector_secrets vault), env som fallback. Se
// server/services/woocommerce/credentials.ts for detaljer.
import { getActiveWooCredentials } from "./services/woocommerce/credentials";
import { invalidateStorefrontProductsCache } from "./storage/storefront";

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
  const creds = await getActiveWooCredentials();
  if (!creds) {
    throw new Error("WooCommerce er ikke koblet til");
  }

  const auth = Buffer.from(
    `${creds.consumerKey}:${creds.consumerSecret}`,
  ).toString("base64");

  const response = await fetch(`${creds.baseUrl}/wp-json/wc/v3${endpoint}`, {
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

// Woo→intern identitets-mapping for `wooStatus`-kolonnen (rå Woo-status,
// uten CHECK-constraint). For å skrive til den constraintede
// `orders.status`-kolonnen MÅ verdier rutes gjennom `mapToOrderStatus`
// fra `@shared/schema` så de lander på en kanonisk `OrderStatusValue`.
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

// Shape of a single Woo line item we care about (subset of Woo REST schema).
// `subtotal`/`total` arrive as decimal strings in store currency (NOK), price
// as a decimal number. variation_id is 0 when the product has no variants.
export interface WooLineItem {
  id?: number;
  name?: string;
  product_id?: number;
  variation_id?: number;
  quantity?: number;
  subtotal?: string;
  total?: string;
  price?: number | string;
  sku?: string;
}

// Fetch only the line_items for one Woo order — used by the backfill job
// for historical orders that pre-date the line-item sync.
export async function fetchWooOrderLineItems(wooOrderId: string): Promise<WooLineItem[] | null> {
  try {
    const data = await wooFetch(`/orders/${wooOrderId}?_fields=id,line_items`);
    const items = data?.line_items;
    return Array.isArray(items) ? (items as WooLineItem[]) : [];
  } catch (err: any) {
    console.error(`[WooCommerce] Failed to fetch order ${wooOrderId} line_items: ${err.message}`);
    return null;
  }
}

// Lag en URL-vennlig slug fra et navn. Brukes når vi auto-oppretter en
// `products`-rad for en ukjent SKU (Task #184). Inline duplikat av
// `slugify` i `services/store-import` for å unngå sirkulær import.
function slugifyForAutoProduct(name: string, fallback: string): string {
  const base = (name || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 80);
  return base || fallback;
}

// Task #184 — Auto-opprett `products`-rad og `product_inventory`-rad for en
// SKU vi ser i en Woo-line-item men som ikke finnes lokalt. Returnerer
// snapshot-felter for order_items (productId, slug, name) eller null hvis
// opprettelsen feiler. Idempotent: håndterer race ved at to webhooks ser
// samme nye SKU samtidig (slug-unique og sku-unique konflikter går tilbake
// til SELECT).
async function ensureLocalProductForWooSku(
  sku: string,
  li: WooLineItem,
): Promise<{ productId: string; slug: string; name: string } | null> {
  const { db } = await import("./db");
  const { products: productsTable, productInventory } = await import("@shared/schema");
  const { eq, sql } = await import("drizzle-orm");

  const fallbackName = (li.name || "").trim() || sku;
  const baseSlug = slugifyForAutoProduct(fallbackName, `woo-sku-${slugifyForAutoProduct(sku, "ukjent")}`);
  const wooProductId = li.product_id ? String(li.product_id) : null;

  try {
    // Serialiser per-SKU med en advisory lock i transaksjonen, slik at to
    // samtidige webhooks som ser samme nye SKU ikke kan opprette to
    // products-rader. Etter inventory-upsert leser vi den AUTORITATIVE
    // (canonical) inventory-raden og returnerer dens product — aldri en
    // lokal kandidat — slik at parallelle kall returnerer samme productId.
    const result = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`woo-sku:${sku}`}))`);

      // 1) Finnes inventory-rad allerede med productId? Returner den.
      const [existingInv] = await tx
        .select({ productId: productInventory.productId })
        .from(productInventory)
        .where(eq(productInventory.sku, sku))
        .limit(1);
      if (existingInv?.productId) {
        const [prod] = await tx
          .select({ id: productsTable.id, slug: productsTable.slug, name: productsTable.name })
          .from(productsTable)
          .where(eq(productsTable.id, existingInv.productId))
          .limit(1);
        if (prod) return { productId: prod.id, slug: prod.slug, name: prod.name, created: false };
      }

      // 2) Opprett ny products-rad. Slug er unique → prøv kandidater.
      let createdProductId: string | null = null;
      let createdSlug = baseSlug;
      let createdName = fallbackName;
      const candidateSlugs = [
        baseSlug,
        `woo-sku-${slugifyForAutoProduct(sku, "ukjent")}`,
        `woo-sku-${slugifyForAutoProduct(sku, "ukjent")}-${Date.now().toString(36)}`,
      ];
      for (const slug of candidateSlugs) {
        const inserted = await tx
          .insert(productsTable)
          .values({ name: fallbackName, slug, status: "active" })
          .onConflictDoNothing({ target: productsTable.slug })
          .returning({ id: productsTable.id, slug: productsTable.slug, name: productsTable.name });
        if (inserted[0]) {
          createdProductId = inserted[0].id;
          createdSlug = inserted[0].slug;
          createdName = inserted[0].name;
          break;
        }
      }
      if (!createdProductId) return null;

      // 3) Upsert inventory-rad og les ut canonical productId (om en annen
      //    prosess vant racet før advisory-lock var tilgjengelig — bør ikke
      //    skje innenfor samme lock-domene, men vi er defensive).
      await tx
        .insert(productInventory)
        .values({
          sku,
          productId: createdProductId,
          wooProductId,
          productName: createdName,
          stockQuantity: 0,
          stockStatus: "instock",
          manageStock: false,
        })
        .onConflictDoUpdate({
          target: productInventory.sku,
          set: {
            productId: sql`COALESCE(${productInventory.productId}, EXCLUDED.product_id)`,
            updatedAt: new Date(),
          },
        });

      const [canonicalInv] = await tx
        .select({ productId: productInventory.productId })
        .from(productInventory)
        .where(eq(productInventory.sku, sku))
        .limit(1);
      const canonicalProductId = canonicalInv?.productId ?? createdProductId;

      // Hvis en annen rad vant inventory-linkingen, slett vår orphan-rad
      // og returner den autoritative.
      if (canonicalProductId !== createdProductId) {
        await tx.delete(productsTable).where(eq(productsTable.id, createdProductId));
        const [prod] = await tx
          .select({ id: productsTable.id, slug: productsTable.slug, name: productsTable.name })
          .from(productsTable)
          .where(eq(productsTable.id, canonicalProductId))
          .limit(1);
        if (prod) return { productId: prod.id, slug: prod.slug, name: prod.name, created: false };
        return null;
      }

      return { productId: createdProductId, slug: createdSlug, name: createdName, created: true };
    });

    if (!result) return null;
    if (result.created) {
      console.log(`[WooCommerce] Auto-opprettet lokal produkt-rad for ny SKU "${sku}" (productId=${result.productId}, slug=${result.slug})`);
    }
    return { productId: result.productId, slug: result.slug, name: result.name };
  } catch (err: any) {
    console.error(`[WooCommerce] Auto-opprettelse av produkt for SKU "${sku}" feilet:`, err?.message || err);
    return null;
  }
}

// Translate Woo line items into InsertOrderItem rows for our snapshot.
// We try to link to a local product via SKU → product_inventory → products,
// but always snapshot name/sku/quantity/unit_price so analytics work even when
// the catalog isn't fully mapped. unitPrice is whole NOK kr (subtotal/qty,
// pre-discount, falling back to `price`).
// Task #184 — Når en SKU ikke finnes lokalt, auto-oppretter vi en minimal
// `products`+`product_inventory`-rad slik at order_items får productId fra
// dag én og topp-produkter-rapporten ikke grupperer dem som "ukjent".
export async function mapWooLineItemsToOrderItems(
  orderId: string,
  lineItems: WooLineItem[],
): Promise<import("@shared/schema").InsertOrderItem[]> {
  const { db } = await import("./db");
  const { products: productsTable, productInventory } = await import("@shared/schema");
  const { eq } = await import("drizzle-orm");

  const result: import("@shared/schema").InsertOrderItem[] = [];

  for (const li of lineItems) {
    const quantity = Number(li.quantity) > 0 ? Number(li.quantity) : 1;
    const sku = (li.sku || "").trim() || null;

    const subtotalNum = li.subtotal !== undefined ? parseFloat(String(li.subtotal)) : NaN;
    const priceNum = li.price !== undefined ? parseFloat(String(li.price)) : NaN;
    const totalNum = li.total !== undefined ? parseFloat(String(li.total)) : NaN;
    let unitPrice = 0;
    if (!isNaN(subtotalNum) && quantity > 0) {
      unitPrice = Math.round(subtotalNum / quantity);
    } else if (!isNaN(priceNum)) {
      unitPrice = Math.round(priceNum);
    } else if (!isNaN(totalNum) && quantity > 0) {
      unitPrice = Math.round(totalNum / quantity);
    }

    let localProductId: string | null = null;
    let localProductSlug: string | null = null;
    let localProductName: string | null = null;

    if (sku) {
      try {
        const [inv] = await db
          .select({ productId: productInventory.productId, productName: productInventory.productName })
          .from(productInventory)
          .where(eq(productInventory.sku, sku))
          .limit(1);
        if (inv?.productId) {
          localProductId = inv.productId;
          const [prod] = await db
            .select({ slug: productsTable.slug, name: productsTable.name })
            .from(productsTable)
            .where(eq(productsTable.id, inv.productId))
            .limit(1);
          if (prod) {
            localProductSlug = prod.slug;
            localProductName = prod.name;
          }
        } else {
          // Task #184 — Ukjent SKU (eller inventory uten productId).
          // Auto-opprett en lokal produkt-rad slik at snapshot-en har
          // productId/slug fra første ordre.
          const created = await ensureLocalProductForWooSku(sku, li);
          if (created) {
            localProductId = created.productId;
            localProductSlug = created.slug;
            localProductName = created.name;
          }
        }
      } catch {
        // best-effort lookup; fall through to snapshot-only
      }
    }

    result.push({
      orderId,
      productId: localProductId,
      productName: localProductName || (li.name?.trim() || sku || "Ukjent produkt"),
      productSlug: localProductSlug,
      sku,
      quantity,
      unitPrice,
    });
  }

  return result;
}

// Read line_items from a webhook payload (or a freshly fetched Woo order)
// and persist them to order_items, replacing any previous snapshot for that
// order. Safe to call repeatedly because the underlying storage call is a
// transactional delete-then-insert.
export async function syncOrderItemsFromWoo(
  localOrderId: string,
  lineItems: WooLineItem[] | null | undefined,
): Promise<number> {
  if (!Array.isArray(lineItems)) return 0;
  const { storage } = await import("./storage");
  const inserts = await mapWooLineItemsToOrderItems(localOrderId, lineItems);
  await storage.replaceOrderItemsForOrder(localOrderId, inserts);
  return inserts.length;
}

// One-shot backfill of order_items for woo-sourced orders that have no line
// item snapshot yet. Returns counts so an admin endpoint / CLI can report
// progress. Errors per-order are caught and logged so one bad order doesn't
// abort the whole job.
export async function backfillWooOrderItems(opts?: { limit?: number }): Promise<{
  scanned: number;
  filled: number;
  skipped: number;
  errors: number;
}> {
  const { db } = await import("./db");
  const { wooSyncLog } = await import("@shared/schema");
  const { eq } = await import("drizzle-orm");
  const { storage } = await import("./storage");

  const limit = Math.max(1, Math.min(opts?.limit ?? 500, 5000));
  const startedAt = new Date();
  const [logRow] = await db.insert(wooSyncLog).values({
    syncType: "order_items_backfill",
    status: "running",
  }).returning();

  let scanned = 0;
  let filled = 0;
  let skipped = 0;
  let errors = 0;
  const errMessages: string[] = [];

  try {
    const candidates = await storage.getWooOrderIdsMissingItems(limit);
    scanned = candidates.length;

    for (const c of candidates) {
      try {
        const lineItems = await fetchWooOrderLineItems(c.wooOrderId);
        if (!lineItems || lineItems.length === 0) {
          skipped++;
          continue;
        }
        const inserted = await syncOrderItemsFromWoo(c.id, lineItems);
        if (inserted > 0) filled++;
        else skipped++;
      } catch (err: any) {
        errors++;
        const msg = err instanceof Error ? err.message : String(err);
        if (errMessages.length < 5) errMessages.push(`${c.wooOrderId}: ${msg}`);
        console.error(`[WooCommerce] Backfill error for order ${c.wooOrderId}:`, msg);
      }
    }

    const completedAt = new Date();
    await db.update(wooSyncLog).set({
      status: errors > 0 && filled === 0 ? "failed" : "success",
      recordsProcessed: scanned,
      recordsCreated: filled,
      recordsUpdated: 0,
      errors: errMessages.length > 0 ? errMessages.join("; ") : null,
      completedAt,
      duration: completedAt.getTime() - startedAt.getTime(),
    }).where(eq(wooSyncLog.id, logRow.id));

    console.log(`[WooCommerce] order_items backfill complete: scanned=${scanned} filled=${filled} skipped=${skipped} errors=${errors}`);
    return { scanned, filled, skipped, errors };
  } catch (error: any) {
    const completedAt = new Date();
    const msg = error instanceof Error ? error.message : String(error);
    await db.update(wooSyncLog).set({
      status: "failed",
      recordsProcessed: scanned,
      recordsCreated: filled,
      errors: msg,
      completedAt,
      duration: completedAt.getTime() - startedAt.getTime(),
    }).where(eq(wooSyncLog.id, logRow.id));
    console.error("[WooCommerce] order_items backfill failed:", msg);
    throw error;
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
            name: "Ditt Produkt Betakaroten+",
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
          // Task #167 — VIKTIG: ikke overskriv `lowStockThreshold` her.
          // Per-SKU-terskelen kan endres manuelt fra admin Lager-siden via
          // PATCH /api/admin/inventory/:sku, og må overleve neste Woo-synk.
          // Derfor oppdaterer vi kun stock/status/manageStock/expiresAt og
          // metadata — terskelen forblir slik admin satte den.
          // Task #1887 — Maskin-til-maskin-synk bruker last-write-wins
          // (ingen expectedVersion), men bumper `version` og logger til
          // `inventory_event` så endringen er sporbar og en parallell
          // admin-justering oppdager at versjonen har endret seg.
          const { sql: drizzleSql } = await import("drizzle-orm");
          const beforeRow = await db.select({
            id: productInventory.id,
            stockQuantity: productInventory.stockQuantity,
            version: productInventory.version,
          }).from(productInventory).where(eq(productInventory.sku, sku)).limit(1);
          const before = beforeRow[0];
          await db.update(productInventory).set({
            productId,
            wooProductId: String(item.id),
            productName,
            stockQuantity,
            stockStatus,
            manageStock,
            expiresAt,
            version: drizzleSql`${productInventory.version} + 1`,
            lastSyncedAt: new Date(),
            updatedAt: new Date(),
          }).where(eq(productInventory.sku, sku));
          if (before) {
            try {
              await db.execute(drizzleSql`
                INSERT INTO inventory_event
                  (actor, sku, warehouse_id, delta, before_qty, after_qty, before_version, after_version, reason, reference, notes)
                VALUES
                  (${"system:woo_sync"}, ${sku}, NULL, ${stockQuantity - before.stockQuantity},
                   ${before.stockQuantity}, ${stockQuantity},
                   ${before.version}, ${before.version + 1},
                   ${"woo_sync"}, ${`woo_product_id:${item.id}`}, NULL)
              `);
            } catch (logErr) {
              console.error(`[WooCommerce] inventory_event insert failed for ${sku}:`, logErr);
            }
          }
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
    // Task #1061 — pris/lager-snapshot fra Woo påvirker storefront-listen.
    // Kjør én gang per sync (ikke per rad) for å unngå å invalidere
    // cachen mens batchen pågår.
    if (created + updated > 0) invalidateStorefrontProductsCache();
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
