// MCP-eksperiment: et JSON-RPC 2.0 endepunkt på /mcp som lar eksterne
// AI-klienter søke katalog, bygge kurv og fullføre kjøp via wallet
// (Vipps) mot én matrixCORE-front bundet av API-nøkkelen.
import type { Express, Request, Response } from "express";
import { z } from "zod";
import crypto from "crypto";
import { db } from "../db";
import { eq, sql, and, ilike, or, inArray, desc } from "drizzle-orm";
import { products, productInventory } from "@shared/schema/intelligence";
import { fronts } from "@shared/schema/fronts";
import { mcpClients, mcpActionLog, frontProducts, mcpOneTimeKeys, MCP_SCOPES, type McpScope, type McpClient } from "@shared/schema/mcp";
import { auditLogs } from "@shared/schema";
import { systemSettings } from "@shared/schema/fronts";
import {
  mcpAuth,
  hashMcpApiKey,
  generateMcpApiKey,
  invalidateMcpClientCache,
} from "../middleware/mcp-auth";
import { createCheckout } from "../services/checkout-pipeline";
import { resolveProvider } from "../services/payments/registry";
import { VippsAdapter } from "../services/payments/vipps-adapter";
import { StripeAdapter } from "../services/payments/stripe-adapter";
import { payments } from "@shared/schema/payments";
import { orders } from "@shared/schema/orders";
import { requireAdmin, userCanAccessFront, currentSessionFrontId } from "../auth";
import { logAudit } from "../audit";
import { asyncHandler } from "./shared";
import { logger } from "../logger";

// ---------------------------------------------------------------------
// Bootstrap-DDL — lar oss starte uten et eget migrasjons-steg.
// ---------------------------------------------------------------------
async function ensureMcpTables(): Promise<void> {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS mcp_clients (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      front_id varchar NOT NULL,
      display_name text NOT NULL,
      api_key_hash text NOT NULL DEFAULT '0000000000000000000000000000000000000000000000000000000000000000',
      api_key_hint text,
      scopes text[] DEFAULT ARRAY['catalog.read','cart.write','checkout.write']::text[],
      rate_limit_per_min integer DEFAULT 60,
      allowed_product_ids text[] DEFAULT ARRAY[]::text[],
      is_active boolean DEFAULT true,
      rotated_at timestamp,
      last_used_at timestamp,
      created_at timestamp NOT NULL DEFAULT NOW(),
      updated_at timestamp NOT NULL DEFAULT NOW()
    );
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS mcp_clients_front_idx ON mcp_clients(front_id);`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS mcp_clients_active_idx ON mcp_clients(is_active);`);
  await db.execute(sql`ALTER TABLE mcp_clients ADD COLUMN IF NOT EXISTS allowed_product_ids text[] DEFAULT ARRAY[]::text[];`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS front_products (
      front_id varchar NOT NULL,
      product_id varchar NOT NULL,
      created_at timestamp NOT NULL DEFAULT NOW(),
      PRIMARY KEY (front_id, product_id)
    );
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS front_products_front_idx ON front_products(front_id);`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS front_products_product_idx ON front_products(product_id);`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS mcp_action_log (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      client_id varchar NOT NULL,
      front_id varchar NOT NULL,
      tool text NOT NULL,
      params jsonb DEFAULT '{}'::jsonb,
      result jsonb DEFAULT '{}'::jsonb,
      status text NOT NULL,
      error_code text,
      duration_ms integer,
      ip_address text,
      created_at timestamp NOT NULL DEFAULT NOW()
    );
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS mcp_action_log_client_idx ON mcp_action_log(client_id);`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS mcp_action_log_front_idx ON mcp_action_log(front_id);`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS mcp_action_log_created_idx ON mcp_action_log(created_at);`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS mcp_action_log_tool_idx ON mcp_action_log(tool);`);

  // Task #2055 — persistent one-time-key buffer (speil av engine_one_time_keys).
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS mcp_one_time_keys (
      client_id varchar PRIMARY KEY,
      api_key text,
      expires_at timestamp NOT NULL,
      consumed_at timestamp,
      created_at timestamp NOT NULL DEFAULT NOW(),
      updated_at timestamp NOT NULL DEFAULT NOW()
    );
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS mcp_one_time_keys_consumed_idx ON mcp_one_time_keys(consumed_at);`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS mcp_one_time_keys_expires_idx ON mcp_one_time_keys(expires_at);`);
}

// ---------------------------------------------------------------------
// One-time-key buffer — Task #2055. Speil av engine-api-mønsteret i
// `server/routes/engine-api.ts` (`engine_one_time_keys`): rå-nøkkelen
// returneres ÉN gang i UI-et og persisteres i `mcp_one_time_keys` slik
// at den overlever en re-deploy / instans-bytte. Pickup-endepunktet
// returnerer fortsatt 410 Gone i 60 min etter konsum, og en periodisk
// ryddejobb sletter rader hvor (consumed_at + 60 min < now()) ELLER
// (consumed_at IS NULL AND expires_at + 60 min < now()).
// ---------------------------------------------------------------------
const ONE_TIME_TTL_MS = 5 * 60 * 1000;
const CONSUMED_KEY_MEMORY_MS = 60 * 60 * 1000;

async function rememberOneTimeKey(clientId: string, key: string): Promise<void> {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ONE_TIME_TTL_MS);
  await db
    .insert(mcpOneTimeKeys)
    .values({ clientId, apiKey: key, expiresAt, consumedAt: null, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({
      target: mcpOneTimeKeys.clientId,
      set: { apiKey: key, expiresAt, consumedAt: null, updatedAt: now },
    });
}

type OneTimeKeyResult =
  | { status: "ok"; key: string }
  | { status: "gone" }
  | { status: "missing" };

async function consumeOneTimeKey(clientId: string): Promise<OneTimeKeyResult> {
  const now = new Date();
  // Atomisk consume — kun ÉN samtidig kaller vinner UPDATE-et og får
  // returnert nøkkelen. Race-fritt på tvers av prosesser/instanser.
  const consumed = await db.execute(sql`
    WITH picked AS (
      SELECT client_id, api_key
        FROM mcp_one_time_keys
       WHERE client_id = ${clientId}
         AND consumed_at IS NULL
         AND api_key IS NOT NULL
         AND expires_at > ${now}
       FOR UPDATE SKIP LOCKED
    )
    UPDATE mcp_one_time_keys AS k
       SET api_key = NULL,
           consumed_at = ${now},
           updated_at = ${now}
      FROM picked
     WHERE k.client_id = picked.client_id
   RETURNING picked.api_key AS api_key
  `);
  const winningRow = (consumed.rows ?? consumed) as Array<{ api_key: string | null }>;
  if (winningRow.length > 0 && winningRow[0]?.api_key) {
    return { status: "ok", key: winningRow[0].api_key };
  }

  // UPDATE traff ikke — enten finnes ingen rad, eller raden er allerede
  // konsumert/utløpt. Skill mellom "missing" og "gone" via en ren les.
  const [row] = await db
    .select()
    .from(mcpOneTimeKeys)
    .where(eq(mcpOneTimeKeys.clientId, clientId))
    .limit(1);
  if (!row) return { status: "missing" };

  if (row.consumedAt) {
    if (row.consumedAt.getTime() + CONSUMED_KEY_MEMORY_MS > now.getTime()) {
      return { status: "gone" };
    }
    return { status: "missing" };
  }

  // Pending men utløpt — brenn raden idempotent.
  await db.execute(sql`
    UPDATE mcp_one_time_keys
       SET api_key = NULL,
           consumed_at = ${now},
           updated_at = ${now}
     WHERE client_id = ${clientId}
       AND consumed_at IS NULL
  `);
  return { status: "gone" };
}

async function purgeOneTimeKeys(): Promise<void> {
  const now = new Date();
  const consumedCutoff = new Date(now.getTime() - CONSUMED_KEY_MEMORY_MS);
  const expiredCutoff = new Date(now.getTime() - CONSUMED_KEY_MEMORY_MS);
  try {
    await db.execute(sql`
      DELETE FROM mcp_one_time_keys
      WHERE (consumed_at IS NOT NULL AND consumed_at < ${consumedCutoff})
         OR (consumed_at IS NULL AND expires_at < ${expiredCutoff})
    `);
  } catch (err) {
    logger.warn("MCP", "purgeOneTimeKeys failed", { error: err instanceof Error ? err.message : String(err) });
  }
}
setInterval(() => { void purgeOneTimeKeys(); }, 60_000).unref?.();

// ---------------------------------------------------------------------
// Cart-state — gjenbruker `system_settings`-tabellen som lett-vekts
// nøkkel-verdi-store, samme mønster som checkout-drafts. Levetid 24 t.
// ---------------------------------------------------------------------
const CART_TTL_MS = 24 * 60 * 60 * 1000;

interface CartItem {
  productId: string;
  productSlug: string;
  productName: string;
  sku: string | null;
  unitPrice: number;
  quantity: number;
}
interface CartState {
  cartId: string;
  frontId: string;
  clientId: string;
  items: CartItem[];
  createdAt: string;
}

function newCartId(): string {
  return `mcart_${crypto.randomBytes(12).toString("hex")}`;
}

async function loadCart(cartId: string): Promise<CartState | null> {
  const key = `mcp_cart:${cartId}`;
  const [row] = await db.select().from(systemSettings).where(eq(systemSettings.key, key)).limit(1);
  if (!row) return null;
  const v = row.value as { value?: CartState; expiresAt?: number };
  if (!v?.expiresAt || v.expiresAt < Date.now()) return null;
  return v.value ?? null;
}

async function saveCart(cart: CartState): Promise<void> {
  const key = `mcp_cart:${cart.cartId}`;
  const payload = { value: cart, expiresAt: Date.now() + CART_TTL_MS };
  await db.execute(sql`
    INSERT INTO system_settings (key, value, updated_at)
    VALUES (${key}, ${JSON.stringify(payload)}::jsonb, now())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
  `);
}

async function deleteCart(cartId: string): Promise<void> {
  await db.execute(sql`DELETE FROM system_settings WHERE key = ${`mcp_cart:${cartId}`}`);
}

// ---------------------------------------------------------------------
// Hjelpere
// ---------------------------------------------------------------------
function clientIp(req: Request): string | null {
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.length > 0) return fwd.split(",")[0]!.trim();
  return req.ip ?? null;
}

function publicHostUrl(req: Request, path: string): string {
  const proto = (req.headers["x-forwarded-proto"] as string) || req.protocol || "https";
  const host = (req.headers["x-forwarded-host"] as string) || req.get("host") || "";
  return `${proto}://${host}${path}`;
}

async function recordAction(args: {
  client: McpClient;
  tool: string;
  params: unknown;
  result: unknown;
  status: "ok" | "error" | "rate_limited" | "auth_failed" | "forbidden";
  errorCode?: string | null;
  durationMs: number;
  ipAddress: string | null;
}): Promise<void> {
  try {
    await db.insert(mcpActionLog).values({
      clientId: args.client.id,
      frontId: args.client.frontId,
      tool: args.tool,
      params: sanitizeJson(args.params),
      result: sanitizeJson(args.result),
      status: args.status,
      errorCode: args.errorCode ?? null,
      durationMs: args.durationMs,
      ipAddress: args.ipAddress,
    });
    await db.update(mcpClients).set({ lastUsedAt: new Date() }).where(eq(mcpClients.id, args.client.id));
  } catch (err) {
    logger.warn("MCP", "Failed to record action log", { error: err instanceof Error ? err.message : String(err) });
  }
}

// Felter som aldri skal lagres rå i audit-loggen (PII + payment-secrets).
// Vi beholder shape og lengde-hint så admin fortsatt ser at feltet var
// satt, men selve verdien byttes ut med "[redacted:N]".
const REDACT_KEYS = new Set([
  "email", "phone", "first_name", "last_name", "name", "address",
  "zip_code", "zipCode", "postal_code",
  "redirectUrl", "redirect_url", "payment_url",
  "provider_session_id", "providerCheckoutSessionId",
]);

function redact(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map(redact);
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (REDACT_KEYS.has(k) && v !== null && v !== undefined) {
        const len = typeof v === "string" ? v.length : JSON.stringify(v).length;
        out[k] = `[redacted:${len}]`;
      } else {
        out[k] = redact(v);
      }
    }
    return out;
  }
  return value;
}

function sanitizeJson(value: unknown): Record<string, unknown> {
  try {
    const redacted = redact(value);
    const s = JSON.stringify(redacted);
    if (!s) return {};
    if (s.length > 4096) return { _truncated: true, preview: s.slice(0, 4000) };
    const parsed = JSON.parse(s);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
    return { value: parsed };
  } catch {
    return { _unserializable: true };
  }
}

function hasScope(client: McpClient, scope: McpScope): boolean {
  const scopes = (client.scopes as string[] | null) ?? [];
  return scopes.includes(scope);
}

// ---------------------------------------------------------------------
// MCP-verktøy — kontrakt + JSON Schemas (returneres via tools/list).
// ---------------------------------------------------------------------
const TOOL_DEFS = [
  {
    name: "search_catalog",
    description: "Search active products in the connected front's catalog. Returns product summaries with stock status.",
    requiredScope: "catalog.read" as const,
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Free-text search across product name and slug." },
        limit: { type: "integer", minimum: 1, maximum: 25, default: 10 },
      },
      required: ["query"],
    },
  },
  {
    name: "get_product",
    description: "Fetch full details for a single product by id or slug, including stock and price.",
    requiredScope: "catalog.read" as const,
    inputSchema: {
      type: "object",
      properties: { id_or_slug: { type: "string" } },
      required: ["id_or_slug"],
    },
  },
  {
    name: "add_to_cart",
    description: "Add a SKU to a cart. If cart_id is omitted a new cart is created and returned.",
    requiredScope: "cart.write" as const,
    inputSchema: {
      type: "object",
      properties: {
        cart_id: { type: "string", description: "Optional. Omit to create a new cart." },
        sku: { type: "string" },
        quantity: { type: "integer", minimum: 1, maximum: 50, default: 1 },
      },
      required: ["sku"],
    },
  },
  {
    name: "get_cart",
    description: "Fetch the current contents and total of a cart.",
    requiredScope: "cart.write" as const,
    inputSchema: {
      type: "object",
      properties: { cart_id: { type: "string" } },
      required: ["cart_id"],
    },
  },
  {
    name: "checkout",
    description:
      "Finalize a cart and start a wallet-payment flow. Returns a payment_url that is the actual Vipps deep link / Stripe Express Checkout URL — the customer one-taps on their phone (or scans the URL as a QR code) to approve. Pass `payment_method` to choose the wallet (`vipps` or `stripe`); omit it to auto-pick (Vipps first, Stripe fallback). After this call, call `checkout_status` ONCE with `wait_ms` (e.g. 60000) — the server long-polls and returns as soon as the PSP webhook fires. Only fall back to short polling if the long-poll call returns a non-terminal status.",
    requiredScope: "checkout.write" as const,
    inputSchema: {
      type: "object",
      properties: {
        cart_id: { type: "string" },
        customer: {
          type: "object",
          properties: {
            first_name: { type: "string" },
            last_name: { type: "string" },
            email: { type: "string", format: "email" },
            phone: { type: "string" },
            address: { type: "string" },
            zip_code: { type: "string" },
            city: { type: "string" },
          },
          required: ["first_name", "last_name", "email", "phone", "address", "zip_code", "city"],
        },
        accept_terms: { type: "boolean", description: "Customer has accepted terms in the agent conversation." },
        payment_method: {
          type: "string",
          enum: ["vipps", "stripe"],
          description: "Optional. Wallet provider to use. Omit to auto-pick (Vipps preferred, Stripe Express fallback).",
        },
      },
      required: ["cart_id", "customer", "accept_terms"],
    },
  },
  {
    name: "checkout_status",
    description:
      "Get the live wallet-payment status for an order created with `checkout`. Pass `wait_ms` (1–60000) to long-poll: the server subscribes to the PSP-webhook event-bus and returns the moment the customer has approved (or failed/cancelled) the payment, with no extra calls to Vipps/Stripe. Without `wait_ms` it returns the current state immediately (for stateless re-connection or fallback). Always returns a refreshed payment_url so you can re-show the deep link / QR code if the customer needs it again.",
    requiredScope: "checkout.write" as const,
    inputSchema: {
      type: "object",
      properties: {
        order_id: { type: "string" },
        wait_ms: {
          type: "integer",
          minimum: 0,
          maximum: 60000,
          description: "Optional. If >0, long-poll the internal payment-event-bus for up to this many ms instead of returning the cached state. Recommended: 60000.",
        },
      },
      required: ["order_id"],
    },
  },
] as const;

// ---------------------------------------------------------------------
// Verktøy-handlere
// ---------------------------------------------------------------------
function clientAllowlist(client: McpClient): string[] {
  // Tenant-katalog-grense: hvilke produkt-ID-er klienten har lov til å
  // se. Etter Task #1081 betyr tomt array "hele frontens katalog" —
  // selve front-koblingen (front_products) er da den autoritative
  // grensen. Et ikke-tomt array virker som en valgfri innsnevring (f.eks.
  // til en pilot-SKU).
  return (client.allowedProductIds as string[] | null) ?? [];
}

async function tool_search_catalog(client: McpClient, params: unknown): Promise<unknown> {
  const args = z.object({ query: z.string().min(1).max(200), limit: z.number().int().min(1).max(25).default(10) }).parse(params);
  const allowed = clientAllowlist(client);
  const like = `%${args.query.replace(/[%_]/g, "")}%`;
  // Tenant-katalog-grense (Task #761 + #1081): join mot front_products på
  // client.frontId så vi kun returnerer produkter som ER eksponert på
  // klientens front. Hvis allowedProductIds er satt brukes den som en
  // ekstra innsnevring (f.eks. pilot-SKU). Tom liste = hele fronten.
  const whereClauses = [
    eq(products.status, "active"),
    or(ilike(products.name, like), ilike(products.slug, like)),
  ];
  if (allowed.length > 0) whereClauses.push(inArray(products.id, allowed));
  const rows = await db
    .select({ id: products.id, name: products.name, slug: products.slug, description: products.description, status: products.status })
    .from(products)
    .innerJoin(frontProducts, and(
      eq(frontProducts.productId, products.id),
      eq(frontProducts.frontId, client.frontId),
    ))
    .where(and(...whereClauses))
    .limit(args.limit);
  if (rows.length === 0) return { count: 0, products: [] };

  // Bli med på beste lager-/pris-rad (én SKU per produkt for enkelhets skyld).
  const productIds = rows.map((r) => r.id);
  const inv = await db
    .select()
    .from(productInventory)
    .where(inArray(productInventory.productId, productIds));
  const invByProduct = new Map<string, typeof inv[number]>();
  for (const i of inv) {
    if (!i.productId) continue;
    const cur = invByProduct.get(i.productId);
    if (!cur || (i.priceOre ?? 0) > (cur.priceOre ?? 0)) invByProduct.set(i.productId, i);
  }

  return {
    count: rows.length,
    products: rows.map((r) => {
      const i = invByProduct.get(r.id);
      return {
        id: r.id,
        slug: r.slug,
        name: r.name,
        description: r.description,
        sku: i?.sku ?? null,
        price_ore: i?.priceOre ?? null,
        currency: "NOK",
        in_stock: i ? (i.stockQuantity ?? 0) > 0 : false,
        stock_quantity: i?.stockQuantity ?? null,
      };
    }),
  };
}

async function tool_get_product(client: McpClient, params: unknown): Promise<unknown> {
  const args = z.object({ id_or_slug: z.string().min(1).max(200) }).parse(params);
  const allowed = clientAllowlist(client);
  // Tenant-katalog-grense (Task #761 + #1081): join mot front_products på
  // client.frontId så vi 404-er for produkter som ikke er eksponert på
  // klientens front. Hvis allowedProductIds er satt brukes den som en
  // ekstra innsnevring; tom liste = hele fronten. Skjul forskjellen
  // mellom "ikke på fronten" og "finnes ikke" — agenten skal ikke kunne
  // probe katalogen via 404 vs forbidden.
  const whereClauses = [
    or(eq(products.id, args.id_or_slug), eq(products.slug, args.id_or_slug)),
  ];
  if (allowed.length > 0) whereClauses.push(inArray(products.id, allowed));
  const [row] = await db
    .select({
      id: products.id,
      slug: products.slug,
      name: products.name,
      description: products.description,
      status: products.status,
    })
    .from(products)
    .innerJoin(frontProducts, and(
      eq(frontProducts.productId, products.id),
      eq(frontProducts.frontId, client.frontId),
    ))
    .where(and(...whereClauses))
    .limit(1);
  if (!row) {
    const e: Error & { code?: string } = new Error("Product not found");
    e.code = "not_found";
    throw e;
  }
  const inv = await db.select().from(productInventory).where(eq(productInventory.productId, row.id));
  const variants = inv.map((i) => ({
    sku: i.sku,
    price_ore: i.priceOre,
    currency: "NOK",
    in_stock: (i.stockQuantity ?? 0) > 0,
    stock_quantity: i.stockQuantity ?? 0,
    stock_status: i.stockStatus,
  }));
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    status: row.status,
    variants,
  };
}

async function tool_add_to_cart(client: McpClient, params: unknown): Promise<unknown> {
  const args = z.object({
    cart_id: z.string().min(1).max(200).optional(),
    sku: z.string().min(1).max(200),
    quantity: z.number().int().min(1).max(50).default(1),
  }).parse(params);

  const allowed = clientAllowlist(client);
  const [invRow] = await db.select().from(productInventory).where(eq(productInventory.sku, args.sku)).limit(1);
  if (!invRow) {
    const e: Error & { code?: string } = new Error(`SKU not found: ${args.sku}`);
    e.code = "not_found";
    throw e;
  }
  if (!invRow.productId) {
    const e: Error & { code?: string } = new Error("SKU is not linked to a product");
    e.code = "invalid_sku";
    throw e;
  }
  if (allowed.length > 0 && !allowed.includes(invRow.productId)) {
    // Innsnevret allowlist (Task #1081): SKU-en er ikke i pilot-listen.
    // Returner 'not_found' (ikke 'forbidden') for å unngå å lekke at
    // SKU-en finnes i en annen tenant — eller utenfor pilot-utvalget.
    const e: Error & { code?: string } = new Error(`SKU not found: ${args.sku}`);
    e.code = "not_found";
    throw e;
  }
  // Tenant-katalog-grense (Task #761 + #1081): produktet MÅ ligge i
  // front_products for klientens front. Når allowlist er tom er dette
  // den eneste grensen; når allowlist er satt er den en innsnevring
  // oppå front-koblingen. Hvis admin senere fjerner et produkt fra
  // fronten blir nye add_to_cart blokkert uavhengig av allowlist.
  const [onFront] = await db
    .select({ productId: frontProducts.productId })
    .from(frontProducts)
    .where(and(eq(frontProducts.frontId, client.frontId), eq(frontProducts.productId, invRow.productId)))
    .limit(1);
  if (!onFront) {
    const e: Error & { code?: string } = new Error(`SKU not found: ${args.sku}`);
    e.code = "not_found";
    throw e;
  }
  const [productRow] = await db.select().from(products).where(eq(products.id, invRow.productId)).limit(1);
  if (!productRow || productRow.status !== "active") {
    const e: Error & { code?: string } = new Error("Product is not active");
    e.code = "not_available";
    throw e;
  }

  let cart = args.cart_id ? await loadCart(args.cart_id) : null;
  if (cart && (cart.frontId !== client.frontId || cart.clientId !== client.id)) {
    // Hard tenant-isolasjon: en klient kan kun se sine egne kurver.
    const e: Error & { code?: string } = new Error("Cart does not belong to this client");
    e.code = "forbidden";
    throw e;
  }
  if (!cart) {
    cart = {
      cartId: newCartId(),
      frontId: client.frontId,
      clientId: client.id,
      items: [],
      createdAt: new Date().toISOString(),
    };
  }
  // Kumulativ stock-sjekk: eksisterende kvantum + nytt må <= tilgjengelig.
  const existing = cart.items.find((it) => it.sku === args.sku);
  const cumulative = (existing?.quantity ?? 0) + args.quantity;
  if ((invRow.stockQuantity ?? 0) < cumulative) {
    const e: Error & { code?: string; details?: unknown } = new Error("Insufficient stock for requested quantity");
    e.code = "out_of_stock";
    e.details = { sku: args.sku, in_cart: existing?.quantity ?? 0, requested: args.quantity, available: invRow.stockQuantity ?? 0 };
    throw e;
  }
  if (existing) {
    existing.quantity += args.quantity;
  } else {
    cart.items.push({
      productId: invRow.productId,
      productSlug: productRow.slug,
      productName: productRow.name,
      sku: args.sku,
      unitPrice: invRow.priceOre ?? 0,
      quantity: args.quantity,
    });
  }
  await saveCart(cart);
  return summarizeCart(cart);
}

async function tool_get_cart(client: McpClient, params: unknown): Promise<unknown> {
  const args = z.object({ cart_id: z.string().min(1).max(200) }).parse(params);
  const cart = await loadCart(args.cart_id);
  if (!cart) {
    const e: Error & { code?: string } = new Error("Cart not found or expired");
    e.code = "not_found";
    throw e;
  }
  if (cart.frontId !== client.frontId || cart.clientId !== client.id) {
    const e: Error & { code?: string } = new Error("Cart does not belong to this client");
    e.code = "forbidden";
    throw e;
  }
  return summarizeCart(cart);
}

function summarizeCart(cart: CartState) {
  const totalOre = cart.items.reduce((sum, it) => sum + it.unitPrice * it.quantity, 0);
  return {
    cart_id: cart.cartId,
    items: cart.items.map((it) => ({
      sku: it.sku,
      product_name: it.productName,
      product_slug: it.productSlug,
      quantity: it.quantity,
      unit_price_ore: it.unitPrice,
      line_total_ore: it.unitPrice * it.quantity,
    })),
    total_ore: totalOre,
    currency: "NOK",
  };
}

async function tool_checkout(client: McpClient, params: unknown, req: Request): Promise<unknown> {
  const customerSchema = z.object({
    first_name: z.string().min(1).max(100),
    last_name: z.string().min(1).max(100),
    email: z.string().email().max(200),
    phone: z.string().min(5).max(30),
    address: z.string().min(2).max(200),
    zip_code: z.string().min(2).max(10),
    city: z.string().min(1).max(100),
  });
  const args = z.object({
    cart_id: z.string().min(1).max(200),
    customer: customerSchema,
    accept_terms: z.boolean(),
    // Task #760 — agenten kan eksplisitt velge "vipps" eller "stripe"
    // (Stripe Express). Utelates feltet faller vi tilbake til auto-pick:
    // Vipps først (primær for det norske markedet), så Stripe.
    payment_method: z.enum(["vipps", "stripe"]).optional(),
  }).parse(params);

  if (!args.accept_terms) {
    const e: Error & { code?: string } = new Error("Customer must accept terms in the agent conversation before checkout.");
    e.code = "terms_not_accepted";
    throw e;
  }

  // Re-valider lager mot dagens tilstand før vi oppretter ordre.
  // Kurven kan ha levd i opptil 24 t — stock kan ha endret seg.
  {
    const cartForCheck = await loadCart(args.cart_id);
    if (!cartForCheck || cartForCheck.frontId !== client.frontId || cartForCheck.clientId !== client.id) {
      const e: Error & { code?: string } = new Error("Cart not found or does not belong to this client");
      e.code = "not_found";
      throw e;
    }
    const skus = cartForCheck.items.map((it) => it.sku);
    if (skus.length > 0) {
      const invRows = await db.select().from(productInventory).where(inArray(productInventory.sku, skus));
      const stockBySku = new Map(invRows.map((r) => [r.sku, r.stockQuantity ?? 0]));
      const insufficient = cartForCheck.items
        .filter((it) => (stockBySku.get(it.sku) ?? 0) < it.quantity)
        .map((it) => ({ sku: it.sku, in_cart: it.quantity, available: stockBySku.get(it.sku) ?? 0 }));
      if (insufficient.length > 0) {
        const e: Error & { code?: string; details?: unknown } = new Error("Cart contains lines that exceed current stock");
        e.code = "out_of_stock";
        e.details = { lines: insufficient };
        throw e;
      }
    }
  }

  const cart = await loadCart(args.cart_id);
  if (!cart) {
    const e: Error & { code?: string } = new Error("Cart not found or expired");
    e.code = "not_found";
    throw e;
  }
  if (cart.frontId !== client.frontId || cart.clientId !== client.id) {
    const e: Error & { code?: string } = new Error("Cart does not belong to this client");
    e.code = "forbidden";
    throw e;
  }
  if (cart.items.length === 0) {
    const e: Error & { code?: string } = new Error("Cart is empty");
    e.code = "empty_cart";
    throw e;
  }

  const orderAmount = cart.items.reduce((sum, it) => sum + it.unitPrice * it.quantity, 0);
  if (orderAmount <= 0) {
    const e: Error & { code?: string } = new Error("Cart total must be positive");
    e.code = "invalid_total";
    throw e;
  }

  // Velg express-wallet for fronten. Når agenten har spesifisert
  // `payment_method` bruker vi kun den (ingen fallback) slik at agenten
  // får forutsigbar oppførsel og en klar feil hvis ønsket provider ikke
  // er konfigurert. Uten eksplisitt valg prøver vi Vipps først (primær
  // for det norske markedet), så Stripe (Apple Pay / Google Pay via
  // Express Checkout). Hvis ingen er tilgjengelig feiler vi før ordren
  // opprettes slik at admin kan skru på en provider.
  const walletCandidates = args.payment_method
    ? ([args.payment_method] as const)
    : (["vipps", "stripe"] as const);
  let chosenProvider: "vipps" | "stripe" | null = null;
  let resolvedAdapter: Awaited<ReturnType<typeof resolveProvider>> | null = null;
  const providerErrors: Record<string, string> = {};
  for (const candidate of walletCandidates) {
    try {
      resolvedAdapter = await resolveProvider(cart.frontId, candidate);
      chosenProvider = candidate;
      break;
    } catch (err) {
      providerErrors[candidate] = err instanceof Error ? err.message : String(err);
    }
  }
  if (!chosenProvider || !resolvedAdapter) {
    const e: Error & { code?: string; details?: unknown } = new Error(
      args.payment_method
        ? `Requested payment_method "${args.payment_method}" is not configured for this front.`
        : "No express wallet provider is configured for this front. Ask an admin to enable Vipps or Stripe.",
    );
    e.code = args.payment_method ? "payment_method_unavailable" : "no_wallet_configured";
    e.details = { tried: [...walletCandidates], errors: providerErrors };
    throw e;
  }

  const outcome = await createCheckout(
    {
      firstName: args.customer.first_name,
      lastName: args.customer.last_name,
      email: args.customer.email,
      phone: args.customer.phone,
      address: args.customer.address,
      zipCode: args.customer.zip_code,
      city: args.customer.city,
      productId: cart.items[0]!.productId,
      marketCode: "NO",
      frontId: cart.frontId,
      paymentMethod: chosenProvider,
      orderAmount,
      currency: "NOK",
      items: cart.items.map((it) => ({
        productId: it.productId,
        productName: it.productName,
        productSlug: it.productSlug,
        sku: it.sku,
        quantity: it.quantity,
        unitPrice: it.unitPrice,
      })),
      // Bot-vern: agent-flyt er aldri en bot-input — vi setter en
      // submitTimeMs godt over 3 sek-grensen så den heuristikken ikke
      // slår inn.
      submitTimeMs: 60_000,
      acceptTerms: true,
      acceptMarketing: false,
      visitorId: `mcp:${client.id}`,
    },
    {
      ipAddress: clientIp(req),
      ipCountry: "NO",
      userAgent: `MCP/${client.displayName}`,
    },
  );

  if (!outcome.ok) {
    const e: Error & { code?: string; details?: unknown } = new Error(outcome.message);
    e.code = outcome.code;
    e.details = { providers: outcome.providers ?? null };
    throw e;
  }

  // Initier wallet-redirect FØR vi tømmer kurven. Hvis PSP-en feiler,
  // beholder vi kurven slik at agenten kan prøve igjen, og kaster en
  // klar feil med order-id slik at admin kan se hva som skjedde.
  const [orderRow] = await db.select().from(orders).where(eq(orders.id, outcome.orderId)).limit(1);
  if (!orderRow) {
    const e: Error & { code?: string; details?: unknown } = new Error("Order was created but could not be loaded back");
    e.code = "order_load_failed";
    e.details = { orderId: outcome.orderId };
    throw e;
  }
  let session;
  try {
    session = await resolvedAdapter.createCheckoutSession({
      orderId: orderRow.id,
      amount: Number(orderRow.orderValue ?? orderAmount),
      currency: orderRow.currency ?? "NOK",
      customer: {
        customerId: orderRow.customerId,
        email: orderRow.email,
        name: [orderRow.firstName, orderRow.lastName].filter(Boolean).join(" ") || null,
        phone: orderRow.phone,
      },
      successUrl: publicHostUrl(req, `/checkout/success?orderId=${orderRow.id}`),
      cancelUrl: publicHostUrl(req, `/checkout/cancelled?orderId=${orderRow.id}`),
      description: `Ordre ${orderRow.id}`,
      metadata: { mcp_client_id: client.id },
    });
  } catch (err) {
    logger.warn("MCP", "Wallet init failed — keeping cart", {
      orderId: outcome.orderId,
      error: err instanceof Error ? err.message : String(err),
    });
    const e: Error & { code?: string; details?: unknown } = new Error(
      "Wallet payment session could not be initialized. Cart is preserved; please try checkout again or contact the merchant.",
    );
    e.code = "wallet_init_failed";
    e.details = {
      orderId: outcome.orderId,
      provider: chosenProvider,
      reason: err instanceof Error ? err.message : String(err),
    };
    throw e;
  }

  // PSP er bekreftet — nå er det trygt å tømme kurven.
  await deleteCart(cart.cartId);

  return {
    order_id: outcome.orderId,
    status: "awaiting_payment",
    payment_url: session.redirectUrl,
    payment_provider: chosenProvider,
    provider_session_id: session.providerCheckoutSessionId,
    payment_instructions:
      chosenProvider === "vipps"
        ? `Send the payment_url to the customer (deep link or QR code). On a phone they one-tap to open the Vipps app and approve. After sharing it, call \`checkout_status\` ONCE with order_id="${outcome.orderId}" and wait_ms=60000 — the server long-polls and returns the moment the Vipps webhook confirms the payment.`
        : `Send the payment_url to the customer to authenticate via Stripe Express Checkout (Apple Pay / Google Pay / card). After sharing it, call \`checkout_status\` ONCE with order_id="${outcome.orderId}" and wait_ms=60000 — the server long-polls and returns the moment the Stripe webhook confirms the payment.`,
    polling: {
      tool: "checkout_status",
      args: { order_id: outcome.orderId, wait_ms: 60_000 },
      mode: "long_poll",
      max_duration_ms: 60_000,
    },
    tracking_gate_status: outcome.trackingGateStatus,
  };
}

/**
 * Task #760 — `checkout_status` MCP-verktøy. Lar agenten polle Vipps
 * ePayment / Stripe Checkout direkte for å se om kunden har godkjent
 * betalingen i appen, uten å vente på at vår webhook kommer fram.
 *
 * Tenant-isolasjon: kun ordre tilhørende klientens egen front returneres;
 * andre fronts gir `not_found` (vi skiller ikke "feil tenant" fra "finnes
 * ikke" for å unngå probing).
 */
async function tool_checkout_status(client: McpClient, params: unknown, _req: Request): Promise<unknown> {
  const args = z.object({
    order_id: z.string().min(1).max(64),
    wait_ms: z.number().int().min(0).max(60_000).optional(),
  }).parse(params);

  // Slå opp ordren og verifiser at den hører til denne klientens front.
  const [orderRow] = await db.select().from(orders).where(eq(orders.id, args.order_id)).limit(1);
  if (!orderRow || orderRow.frontId !== client.frontId) {
    const e: Error & { code?: string } = new Error("Order not found");
    e.code = "not_found";
    throw e;
  }

  // Hent siste payment-rad for ordren. MCP-flyten oppretter alltid én
  // wallet-session per ordre, men vi ordrer på createdAt DESC for å være
  // robust mot framtidige re-init.
  const loadPayment = async () => {
    const rows = await db
      .select()
      .from(payments)
      .where(eq(payments.orderId, args.order_id));
    return rows
      .filter((p) => p.provider === "vipps" || p.provider === "stripe")
      .sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0))[0];
  };
  let paymentRow = await loadPayment();
  if (!paymentRow) {
    return {
      order_id: args.order_id,
      status: "no_payment_initiated",
      payment_provider: null,
      payment_url: null,
      message: "Order exists but no wallet payment session has been initiated. Re-run `checkout` with this cart.",
    };
  }

  // Task #1083 — long-poll-modus. Hvis caller har bedt om `wait_ms` og
  // betalingen ennå ikke er terminal, abonner på den interne payment-
  // event-bussen i stedet for å ramme PSP. Vi reloader payments-raden
  // når bussen pinger, og returnerer da umiddelbart fra DB — det er
  // hele poenget med push: vi skal ikke hente PSP på nytt etter at
  // webhook-handleren allerede har skrevet ferdig-status. Live PSP-
  // fetch beholdes som fallback for stateless re-tilkobling (ingen
  // wait_ms) og hvis bussen timer ut uten event.
  const TERMINAL = new Set(["succeeded", "failed", "cancelled", "refunded", "partially_refunded"]);
  let webhookConfirmed = false;
  if (args.wait_ms && args.wait_ms > 0 && !TERMINAL.has(paymentRow.status)) {
    const { paymentEventBus } = await import("../services/payments/payment-event-bus");
    const event = await paymentEventBus.waitFor(args.order_id, args.wait_ms);
    if (event) {
      const reloaded = await loadPayment();
      if (reloaded) paymentRow = reloaded;
      webhookConfirmed = true;
    }
  }

  // Hvis vi nå har en terminal status — enten fordi den var lagret fra
  // før (re-tilkobling etter webhook), eller fordi long-poll vekket oss
  // — returner direkte fra DB uten å ramme PSP. Dette er kontrakten
  // long-poll-modus lover, og hindrer at en treg/utilgjengelig PSP gir
  // oss `poll_error` selv etter at webhooken har bekreftet betalingen.
  if (webhookConfirmed || TERMINAL.has(paymentRow.status)) {
    const status = paymentRow.status;
    const redirectUrl = (paymentRow.metadata as { redirectUrl?: string } | null)?.redirectUrl ?? null;
    return {
      order_id: args.order_id,
      payment_provider: paymentRow.provider,
      status,
      provider_state: status.toUpperCase(),
      payment_url: redirectUrl,
      is_terminal: true,
      source: webhookConfirmed ? "webhook_event" : "db_cached",
      message: `Payment is ${status}; stop polling.`,
    };
  }

  // Resolve adapter på nytt og spør live status.
  let live: { state: string; status: string; redirectUrl: string | null } = {
    state: "UNKNOWN",
    status: paymentRow.status,
    redirectUrl: (paymentRow.metadata as { redirectUrl?: string } | null)?.redirectUrl ?? null,
  };
  try {
    if (paymentRow.provider === "vipps" && paymentRow.providerPaymentIntentId) {
      const adapter = await resolveProvider(client.frontId, "vipps");
      if (adapter instanceof VippsAdapter) {
        const fresh = await adapter.getEpaymentStatus(paymentRow.providerPaymentIntentId);
        live = { state: fresh.state, status: fresh.status, redirectUrl: fresh.redirectUrl ?? live.redirectUrl };
      }
    } else if (paymentRow.provider === "stripe" && paymentRow.providerCheckoutSessionId) {
      const adapter = await resolveProvider(client.frontId, "stripe");
      if (adapter instanceof StripeAdapter) {
        const fresh = await adapter.getCheckoutSessionStatus(paymentRow.providerCheckoutSessionId);
        live = { state: fresh.state, status: fresh.status, redirectUrl: fresh.redirectUrl ?? live.redirectUrl };
      }
    }
  } catch (err) {
    // Ikke kast — agenten skal kunne polle videre. Returner siste lagrede
    // status og en `poll_error`-forklaring.
    logger.warn("MCP", "checkout_status live fetch failed", {
      orderId: args.order_id,
      provider: paymentRow.provider,
      error: err instanceof Error ? err.message : String(err),
    });
    return {
      order_id: args.order_id,
      payment_provider: paymentRow.provider,
      status: paymentRow.status,
      provider_state: "POLL_ERROR",
      payment_url: live.redirectUrl,
      poll_error: err instanceof Error ? err.message : String(err),
      next_poll: { interval_ms: 5000, max_duration_ms: 60_000 },
    };
  }

  const terminal = live.status === "succeeded" || live.status === "failed" || live.status === "cancelled";
  return {
    order_id: args.order_id,
    payment_provider: paymentRow.provider,
    status: live.status,
    provider_state: live.state,
    payment_url: live.redirectUrl,
    is_terminal: terminal,
    ...(terminal
      ? { message: `Payment is ${live.status}; stop polling.` }
      : {
          message: "Payment still in progress. Keep polling at the suggested interval.",
          next_poll: { interval_ms: 2000, max_duration_ms: 60_000 },
        }),
  };
}

// ---------------------------------------------------------------------
// JSON-RPC 2.0 dispatcher (Streamable HTTP-modus uten SSE).
// ---------------------------------------------------------------------
type JsonRpcRequest = {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: unknown;
};

function jsonRpcError(id: unknown, code: number, message: string, data?: unknown) {
  return {
    jsonrpc: "2.0" as const,
    id: id ?? null,
    error: { code, message, ...(data !== undefined ? { data } : {}) },
  };
}

function jsonRpcResult(id: unknown, result: unknown) {
  return { jsonrpc: "2.0" as const, id: id ?? null, result };
}

const TOOL_HANDLERS: Record<string, (client: McpClient, params: unknown, req: Request) => Promise<unknown>> = {
  search_catalog: tool_search_catalog,
  get_product: tool_get_product,
  add_to_cart: tool_add_to_cart,
  get_cart: tool_get_cart,
  checkout: tool_checkout,
  checkout_status: tool_checkout_status,
};

async function handleRpc(rpc: JsonRpcRequest, req: Request): Promise<unknown> {
  const client = req.mcpClient!;
  const ip = clientIp(req);
  const startedAt = Date.now();

  switch (rpc.method) {
    case "initialize": {
      // MCP initialize-handshake. Vi annoncerer protokoll-versjon og
      // hvilke kapabiliteter denne serveren støtter (kun "tools").
      const result = {
        protocolVersion: "2025-03-26",
        capabilities: { tools: { listChanged: false } },
        serverInfo: {
          name: "matrixcore-mcp",
          version: "0.1.0-experiment",
        },
        instructions:
          `You are connected to a matrixCORE front via MCP (experiment). Use search_catalog and get_product to browse, add_to_cart to build the order, then checkout to receive a wallet payment URL the customer opens on their phone. Tenant isolation is hard — you can only see and act on the front this API key is bound to.`,
      };
      await recordAction({ client, tool: "initialize", params: rpc.params ?? {}, result, status: "ok", durationMs: Date.now() - startedAt, ipAddress: ip });
      return jsonRpcResult(rpc.id, result);
    }

    case "tools/list": {
      const allowed = TOOL_DEFS
        .filter((def) => hasScope(client, def.requiredScope))
        .map(({ name, description, inputSchema }) => ({ name, description, inputSchema }));
      const result = { tools: allowed };
      await recordAction({ client, tool: "tools/list", params: {}, result: { count: allowed.length }, status: "ok", durationMs: Date.now() - startedAt, ipAddress: ip });
      return jsonRpcResult(rpc.id, result);
    }

    case "tools/call": {
      const callParams = z.object({
        name: z.string(),
        arguments: z.unknown().optional(),
      }).safeParse(rpc.params);
      if (!callParams.success) {
        return jsonRpcError(rpc.id, -32602, "Invalid params for tools/call", callParams.error.flatten());
      }
      const def = TOOL_DEFS.find((d) => d.name === callParams.data.name);
      const handler = TOOL_HANDLERS[callParams.data.name];
      if (!def || !handler) {
        await recordAction({ client, tool: callParams.data.name, params: callParams.data.arguments ?? {}, result: { error: "unknown_tool" }, status: "error", errorCode: "unknown_tool", durationMs: Date.now() - startedAt, ipAddress: ip });
        return jsonRpcError(rpc.id, -32601, `Unknown tool: ${callParams.data.name}`);
      }
      if (!hasScope(client, def.requiredScope)) {
        await recordAction({ client, tool: callParams.data.name, params: callParams.data.arguments ?? {}, result: { error: "forbidden" }, status: "forbidden", errorCode: "missing_scope", durationMs: Date.now() - startedAt, ipAddress: ip });
        return jsonRpcError(rpc.id, -32000, `Missing scope: ${def.requiredScope}`);
      }
      try {
        const out = await handler(client, callParams.data.arguments ?? {}, req);
        await recordAction({ client, tool: callParams.data.name, params: callParams.data.arguments ?? {}, result: out, status: "ok", durationMs: Date.now() - startedAt, ipAddress: ip });
        return jsonRpcResult(rpc.id, {
          content: [{ type: "text", text: JSON.stringify(out) }],
          structuredContent: out,
          isError: false,
        });
      } catch (err) {
        const code = (err as { code?: string }).code ?? "tool_error";
        const message = err instanceof Error ? err.message : String(err);
        const details = (err as { details?: unknown }).details;
        await recordAction({ client, tool: callParams.data.name, params: callParams.data.arguments ?? {}, result: { error: code, message }, status: "error", errorCode: code, durationMs: Date.now() - startedAt, ipAddress: ip });
        return jsonRpcResult(rpc.id, {
          content: [{ type: "text", text: JSON.stringify({ error: code, message, details }) }],
          isError: true,
        });
      }
    }

    case "ping": {
      return jsonRpcResult(rpc.id, {});
    }

    default:
      return jsonRpcError(rpc.id, -32601, `Method not found: ${rpc.method}`);
  }
}

// ---------------------------------------------------------------------
// Admin-skjemaer
// ---------------------------------------------------------------------
const adminCreateSchema = z.object({
  frontId: z.string().min(1).max(64),
  displayName: z.string().min(1).max(200),
  scopes: z.array(z.enum(MCP_SCOPES)).min(1).default(["catalog.read", "cart.write", "checkout.write"]),
  rateLimitPerMin: z.number().int().min(1).max(10_000).default(60),
  allowedProductIds: z.array(z.string().min(1).max(64)).max(500).default([]),
});

const adminPatchSchema = z.object({
  displayName: z.string().min(1).max(200).optional(),
  isActive: z.boolean().optional(),
  scopes: z.array(z.enum(MCP_SCOPES)).min(1).optional(),
  rateLimitPerMin: z.number().int().min(1).max(10_000).optional(),
  allowedProductIds: z.array(z.string().min(1).max(64)).max(500).optional(),
});

// =====================================================================
// Test-only eksport — ikke bruk fra prod-kode. Lar oss kalle
// verktøy-handlerne og scope-sjekken direkte fra tester uten å sette
// opp HTTP+auth+rate-limit-laget.
// =====================================================================
export const __test_only = {
  tool_search_catalog,
  tool_get_product,
  tool_add_to_cart,
  tool_get_cart,
  tool_checkout,
  tool_checkout_status,
  hasScope,
  TOOL_DEFS,
};

// =====================================================================
// Registrer ruter
// =====================================================================
export async function registerMcpRoutes(app: Express): Promise<void> {
  await ensureMcpTables();

  // ---- Public MCP endpoint ----
  // GET /mcp/manifest — public discovery (kall uten auth, returnerer bare
  // navn + transport så MCP-klienter vet hvor de skal koble seg på).
  app.get("/mcp/manifest", (_req: Request, res: Response) => {
    res.json({
      name: "matrixcore-mcp",
      version: "0.1.0-experiment",
      description: "matrixCORE agentic-commerce MCP endpoint (experiment).",
      transport: { type: "streamable_http", endpoint: "/mcp" },
      auth: { type: "bearer", scheme: "mcp_<token>" },
    });
  });

  // POST /mcp — JSON-RPC 2.0 endpoint. Auth required.
  app.post("/mcp", mcpAuth, asyncHandler(async (req: Request, res: Response) => {
    const body = req.body;
    // Støtt batch (array of requests) for spec-conformance.
    const isBatch = Array.isArray(body);
    const requests: JsonRpcRequest[] = isBatch ? body : [body];
    const validated: JsonRpcRequest[] = [];
    for (const r of requests) {
      if (!r || typeof r !== "object" || (r as JsonRpcRequest).jsonrpc !== "2.0" || typeof (r as JsonRpcRequest).method !== "string") {
        res.json(jsonRpcError((r as { id?: unknown })?.id ?? null, -32600, "Invalid Request"));
        return;
      }
      validated.push(r as JsonRpcRequest);
    }
    const responses = await Promise.all(validated.map((r) => handleRpc(r, req)));
    res.json(isBatch ? responses : responses[0]);
  }));

  // GET /mcp — explain that GET (SSE) is not enabled in this experiment.
  app.get("/mcp", (_req: Request, res: Response) => {
    res.status(405).json({ error: { code: "method_not_allowed", message: "Use POST with JSON-RPC 2.0. SSE transport is not enabled in this experiment." } });
  });

  // ---- Admin: list / CRUD for klienter ----
  app.get("/api/admin/mcp/clients", requireAdmin, asyncHandler(async (req: Request, res: Response) => {
    const allRows = await db.select().from(mcpClients).orderBy(mcpClients.createdAt);
    // Front-scoped admin ser kun klienter på sin egen front; superadmin ser alt.
    const rows = allRows.filter((r) => userCanAccessFront(req, r.frontId));
    const frontRows = await db.select({ id: fronts.id, name: fronts.name, slug: fronts.slug }).from(fronts);
    const frontMap = new Map(frontRows.map((f) => [f.id, f]));

    // Telling per klient
    const counts = await db.execute(sql`
      SELECT client_id, COUNT(*)::int AS total, MAX(created_at) AS last_at
        FROM mcp_action_log
       GROUP BY client_id
    `);
    const countMap = new Map<string, { total: number; last_at: string | null }>();
    for (const c of counts.rows as Array<{ client_id: string; total: number; last_at: string | null }>) {
      countMap.set(c.client_id, { total: c.total, last_at: c.last_at });
    }

    res.json({
      ok: true,
      rows: rows.map((r) => ({
        id: r.id,
        frontId: r.frontId,
        frontName: frontMap.get(r.frontId)?.name ?? null,
        frontSlug: frontMap.get(r.frontId)?.slug ?? null,
        displayName: r.displayName,
        apiKeyHint: r.apiKeyHint,
        apiKeyHashPrefix: r.apiKeyHash?.slice(0, 8) ?? null,
        scopes: r.scopes ?? [],
        rateLimitPerMin: r.rateLimitPerMin ?? 60,
        allowedProductIds: r.allowedProductIds ?? [],
        isActive: r.isActive ?? true,
        rotatedAt: r.rotatedAt,
        lastUsedAt: r.lastUsedAt,
        createdAt: r.createdAt,
        totalCalls: countMap.get(r.id)?.total ?? 0,
        lastCallAt: countMap.get(r.id)?.last_at ?? null,
      })),
    });
  }));

  async function validateAllowlistAgainstFront(frontId: string, allowed: string[]): Promise<string[] | null> {
    if (allowed.length === 0) return null;
    const onFront = await db
      .select({ productId: frontProducts.productId })
      .from(frontProducts)
      .where(and(eq(frontProducts.frontId, frontId), inArray(frontProducts.productId, allowed)));
    const onFrontSet = new Set(onFront.map((r) => r.productId));
    const offending = allowed.filter((id) => !onFrontSet.has(id));
    return offending.length > 0 ? offending : null;
  }

  app.post("/api/admin/mcp/clients", requireAdmin, asyncHandler(async (req: Request, res: Response) => {
    const parsed = adminCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: parsed.error.flatten() });
      return;
    }
    if (!userCanAccessFront(req, parsed.data.frontId)) {
      res.status(403).json({ ok: false, error: "front_mismatch" });
      return;
    }
    const [front] = await db.select().from(fronts).where(eq(fronts.id, parsed.data.frontId)).limit(1);
    if (!front) {
      res.status(400).json({ ok: false, error: "Unknown frontId" });
      return;
    }
    const offending = await validateAllowlistAgainstFront(parsed.data.frontId, parsed.data.allowedProductIds);
    if (offending) {
      res.status(400).json({ ok: false, error: "allowedProductIds contains products not on this front", offending });
      return;
    }
    const gen = generateMcpApiKey();
    const [row] = await db.insert(mcpClients).values({
      frontId: parsed.data.frontId,
      displayName: parsed.data.displayName,
      apiKeyHash: gen.hash,
      apiKeyHint: gen.hint,
      scopes: parsed.data.scopes,
      rateLimitPerMin: parsed.data.rateLimitPerMin,
      allowedProductIds: parsed.data.allowedProductIds,
      isActive: true,
      rotatedAt: new Date(),
    }).returning();
    invalidateMcpClientCache();
    await rememberOneTimeKey(row.id, gen.key);
    await logAudit(req, "mcp_client.create", "mcp_client", row.id, {
      frontId: row.frontId,
      displayName: row.displayName,
      hint: gen.hint,
    });
    logger.warn("MCP", `Created MCP client '${row.displayName}' for front '${parsed.data.frontId}'`, { id: row.id, hint: gen.hint });
    res.json({
      ok: true,
      id: row.id,
      api_key: gen.key,
      hint: gen.hint,
      note: "Store this key in Secrets immediately — it will only be shown once.",
    });
  }));

  app.patch("/api/admin/mcp/clients/:id", requireAdmin, asyncHandler(async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const parsed = adminPatchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: parsed.error.flatten() });
      return;
    }
    const [existing] = await db.select().from(mcpClients).where(eq(mcpClients.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ ok: false, error: "Client not found" });
      return;
    }
    if (!userCanAccessFront(req, existing.frontId)) {
      res.status(403).json({ ok: false, error: "front_mismatch" });
      return;
    }
    if (parsed.data.allowedProductIds !== undefined) {
      const offending = await validateAllowlistAgainstFront(existing.frontId, parsed.data.allowedProductIds);
      if (offending) {
        res.status(400).json({ ok: false, error: "allowedProductIds contains products not on this front", offending });
        return;
      }
    }
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (parsed.data.displayName !== undefined) patch.displayName = parsed.data.displayName;
    if (parsed.data.isActive !== undefined) patch.isActive = parsed.data.isActive;
    if (parsed.data.scopes !== undefined) patch.scopes = parsed.data.scopes;
    if (parsed.data.rateLimitPerMin !== undefined) patch.rateLimitPerMin = parsed.data.rateLimitPerMin;
    if (parsed.data.allowedProductIds !== undefined) patch.allowedProductIds = parsed.data.allowedProductIds;
    await db.update(mcpClients).set(patch).where(eq(mcpClients.id, id));
    invalidateMcpClientCache();
    await logAudit(req, "mcp_client.update", "mcp_client", id, parsed.data);
    res.json({ ok: true });
  }));

  app.post("/api/admin/mcp/clients/:id/rotate-key", requireAdmin, asyncHandler(async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const [existing] = await db.select().from(mcpClients).where(eq(mcpClients.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ ok: false, error: "Client not found" });
      return;
    }
    if (!userCanAccessFront(req, existing.frontId)) {
      res.status(403).json({ ok: false, error: "front_mismatch" });
      return;
    }
    const gen = generateMcpApiKey();
    await db.update(mcpClients)
      .set({ apiKeyHash: gen.hash, apiKeyHint: gen.hint, rotatedAt: new Date(), updatedAt: new Date() })
      .where(eq(mcpClients.id, id));
    invalidateMcpClientCache();
    await rememberOneTimeKey(id, gen.key);
    await logAudit(req, "mcp_client.rotate_key", "mcp_client", id, { hint: gen.hint });
    res.json({
      ok: true,
      api_key: gen.key,
      hint: gen.hint,
      note: "Store this key in Secrets immediately — it will only be shown once.",
    });
  }));

  app.delete("/api/admin/mcp/clients/:id", requireAdmin, asyncHandler(async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const [existing] = await db.select().from(mcpClients).where(eq(mcpClients.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ ok: false, error: "Client not found" });
      return;
    }
    if (!userCanAccessFront(req, existing.frontId)) {
      res.status(403).json({ ok: false, error: "front_mismatch" });
      return;
    }
    await db.update(mcpClients).set({ isActive: false, updatedAt: new Date() }).where(eq(mcpClients.id, id));
    invalidateMcpClientCache();
    await logAudit(req, "mcp_client.deactivate", "mcp_client", id, {});
    res.json({ ok: true });
  }));

  // ---- Admin: action log ----
  app.get("/api/admin/mcp/actions", requireAdmin, asyncHandler(async (req: Request, res: Response) => {
    const clientId = (req.query.clientId as string) || null;
    const limit = Math.min(200, Math.max(1, parseInt((req.query.limit as string) || "100", 10)));
    const sessionFrontId = currentSessionFrontId(req);

    if (clientId) {
      const [client] = await db.select().from(mcpClients).where(eq(mcpClients.id, clientId)).limit(1);
      if (!client || !userCanAccessFront(req, client.frontId)) {
        res.status(403).json({ ok: false, error: "front_mismatch" });
        return;
      }
      const rows = await db.select().from(mcpActionLog)
        .where(eq(mcpActionLog.clientId, clientId))
        .orderBy(sql`created_at DESC`).limit(limit);
      res.json({ ok: true, rows });
      return;
    }

    // Front-scoped admin: kun rader for sin egen front. Superadmin (uten frontId): alt.
    const baseQuery = sessionFrontId
      ? db.select().from(mcpActionLog).where(eq(mcpActionLog.frontId, sessionFrontId))
      : db.select().from(mcpActionLog);
    const rows = await baseQuery.orderBy(sql`created_at DESC`).limit(limit);
    res.json({ ok: true, rows });
  }));

  // ---- Admin: allowlist-trim historikk per klient (Task #1082) ----
  // Returnerer audit-rader med action `mcp_client.allowlist_trimmed` for én
  // gitt MCP-klient slik at admin enkelt ser hvilke SKUer som ble fjernet
  // fra klientens allowlist (og når) som følge av en katalog-endring på
  // fronten.
  app.get("/api/admin/mcp/clients/:id/allowlist-trims", requireAdmin, asyncHandler(async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const limit = Math.min(100, Math.max(1, parseInt((req.query.limit as string) || "20", 10)));
    const [client] = await db.select().from(mcpClients).where(eq(mcpClients.id, id)).limit(1);
    if (!client) {
      res.status(404).json({ ok: false, error: "Client not found" });
      return;
    }
    if (!userCanAccessFront(req, client.frontId)) {
      res.status(403).json({ ok: false, error: "front_mismatch" });
      return;
    }
    const rows = await db.select({
      id: auditLogs.id,
      adminUser: auditLogs.adminUser,
      details: auditLogs.details,
      createdAt: auditLogs.createdAt,
    })
      .from(auditLogs)
      .where(and(
        eq(auditLogs.entityType, "mcp_client"),
        eq(auditLogs.entityId, id),
        eq(auditLogs.action, "mcp_client.allowlist_trimmed"),
      ))
      .orderBy(desc(auditLogs.createdAt))
      .limit(limit);
    res.json({ ok: true, rows });
  }));

  // ---- Admin: auto-eksponering-historikk per front (Task #1197) ----
  // Returnerer audit-rader med action `mcp_front_product.auto_exposed` for
  // én gitt front, slik at admin enkelt ser hvilke produkter som ble lagt
  // til fronten OG hvilke MCP-klienter som dermed automatisk fikk tilgang.
  app.get("/api/admin/mcp/fronts/:frontId/auto-exposures", requireAdmin, asyncHandler(async (req: Request, res: Response) => {
    const frontId = String(req.params.frontId);
    if (!userCanAccessFront(req, frontId)) {
      res.status(403).json({ ok: false, error: "front_mismatch" });
      return;
    }
    const limit = Math.min(100, Math.max(1, parseInt((req.query.limit as string) || "20", 10)));
    const rows = await db.select({
      id: auditLogs.id,
      adminUser: auditLogs.adminUser,
      details: auditLogs.details,
      createdAt: auditLogs.createdAt,
    })
      .from(auditLogs)
      .where(and(
        eq(auditLogs.entityType, "front"),
        eq(auditLogs.entityId, frontId),
        eq(auditLogs.action, "mcp_front_product.auto_exposed"),
      ))
      .orderBy(desc(auditLogs.createdAt))
      .limit(limit);
    res.json({ ok: true, rows });
  }));

  // Produkter på en gitt front (autoritativt — allowlist må være ⊆ dette).
  app.get("/api/admin/mcp/fronts/:frontId/products", requireAdmin, asyncHandler(async (req: Request, res: Response) => {
    const frontId = String(req.params.frontId);
    if (!userCanAccessFront(req, frontId)) {
      res.status(403).json({ ok: false, error: "front_mismatch" });
      return;
    }
    const rows = await db
      .select({ id: products.id, slug: products.slug, name: products.name, status: products.status })
      .from(frontProducts)
      .innerJoin(products, eq(products.id, frontProducts.productId))
      .where(and(eq(frontProducts.frontId, frontId), eq(products.status, "active")))
      .orderBy(products.name)
      .limit(500);
    res.json({ ok: true, rows });
  }));

  // Sett hele produkt-settet for en front (idempotent: replace).
  app.put("/api/admin/mcp/fronts/:frontId/products", requireAdmin, asyncHandler(async (req: Request, res: Response) => {
    const frontId = String(req.params.frontId);
    if (!userCanAccessFront(req, frontId)) {
      res.status(403).json({ ok: false, error: "front_mismatch" });
      return;
    }
    const parsed = z.object({ productIds: z.array(z.string().min(1).max(64)).max(1000) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: parsed.error.flatten() });
      return;
    }
    const [front] = await db.select().from(fronts).where(eq(fronts.id, frontId)).limit(1);
    if (!front) {
      res.status(404).json({ ok: false, error: "Unknown frontId" });
      return;
    }
    if (parsed.data.productIds.length > 0) {
      const existing = await db
        .select({ id: products.id })
        .from(products)
        .where(inArray(products.id, parsed.data.productIds));
      if (existing.length !== new Set(parsed.data.productIds).size) {
        res.status(400).json({ ok: false, error: "Some productIds do not exist" });
        return;
      }
    }
    // Snapshot eksisterende front_products før replace, slik at vi kan
    // beregne hvilke produkter som er NYE og dermed automatisk eksponeres
    // for MCP-klienter med tom allowlist (Task #1197).
    const beforeRows = await db
      .select({ productId: frontProducts.productId })
      .from(frontProducts)
      .where(eq(frontProducts.frontId, frontId));
    const beforeSet = new Set(beforeRows.map((r) => r.productId));
    const addedIds = parsed.data.productIds.filter((pid) => !beforeSet.has(pid));

    await db.delete(frontProducts).where(eq(frontProducts.frontId, frontId));
    if (parsed.data.productIds.length > 0) {
      await db.insert(frontProducts).values(parsed.data.productIds.map((pid) => ({ frontId, productId: pid })));
    }

    // Auto-eksponering-audit (Task #1197): for hvert nylig tillagt produkt,
    // logg hvilke aktive MCP-klienter som dermed automatisk får tilgang
    // (klienter med tom allowedProductIds = "hele frontens katalog"). Dette
    // gir admin et sporbart spor på når en agent-klient ble eksponert for
    // et nytt produkt uten eksplisitt handling på klienten.
    if (addedIds.length > 0) {
      const activeClientsOnFront = await db
        .select()
        .from(mcpClients)
        .where(and(eq(mcpClients.frontId, frontId), eq(mcpClients.isActive, true)));
      const autoExposedClients = activeClientsOnFront
        .filter((c) => ((c.allowedProductIds as string[] | null) ?? []).length === 0)
        .map((c) => ({ id: c.id, name: c.displayName }));
      if (autoExposedClients.length > 0) {
        const addedProducts = await db
          .select({ id: products.id, slug: products.slug, name: products.name })
          .from(products)
          .where(inArray(products.id, addedIds));
        for (const p of addedProducts) {
          await logAudit(req, "mcp_front_product.auto_exposed", "front", frontId, {
            productId: p.id,
            productSlug: p.slug,
            productName: p.name,
            clientCount: autoExposedClients.length,
            clients: autoExposedClients,
          });
        }
      }
    }
    // Trim klient-allowlister på denne fronten så de fortsatt er ⊆ ny katalog.
    // Hver berørt klient får én `mcp_client.allowlist_trimmed`-audit slik at
    // det er sporbart hvilke SKUer som forsvant og hvorfor (Task #1082).
    const allowedSet = new Set(parsed.data.productIds);
    const clientsOnFront = await db.select().from(mcpClients).where(eq(mcpClients.frontId, frontId));
    for (const c of clientsOnFront) {
      const cur = (c.allowedProductIds as string[] | null) ?? [];
      const trimmed = cur.filter((id) => allowedSet.has(id));
      if (trimmed.length !== cur.length) {
        const removed = cur.filter((id) => !allowedSet.has(id));
        await db.update(mcpClients).set({ allowedProductIds: trimmed, updatedAt: new Date() }).where(eq(mcpClients.id, c.id));
        await logAudit(req, "mcp_client.allowlist_trimmed", "mcp_client", c.id, {
          frontId,
          reason: "front_catalog_changed",
          before: cur,
          after: trimmed,
          removed,
        });
      }
    }
    invalidateMcpClientCache();
    await logAudit(req, "mcp_front_products.set", "front", frontId, { count: parsed.data.productIds.length });
    res.json({ ok: true, count: parsed.data.productIds.length });
  }));

  // Liste over aktive produkter (for å velge hvilke som skal legges på en front).
  app.get("/api/admin/mcp/products", requireAdmin, asyncHandler(async (_req: Request, res: Response) => {
    const rows = await db
      .select({ id: products.id, slug: products.slug, name: products.name, status: products.status })
      .from(products)
      .where(eq(products.status, "active"))
      .orderBy(products.name)
      .limit(500);
    res.json({ ok: true, rows });
  }));

  // ---- Admin: hent rå API-nøkkel innen 5 min etter create/rotate ----
  app.get("/api/admin/mcp/clients/:id/onetime-key", requireAdmin, asyncHandler(async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const [existing] = await db.select().from(mcpClients).where(eq(mcpClients.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ ok: false, error: "Client not found" });
      return;
    }
    if (!userCanAccessFront(req, existing.frontId)) {
      res.status(403).json({ ok: false, error: "front_mismatch" });
      return;
    }
    const result = await consumeOneTimeKey(id);
    if (result.status === "ok") {
      res.json({ ok: true, api_key: result.key });
      return;
    }
    if (result.status === "gone") {
      res.status(410).json({ ok: false, error: "One-time key already consumed or expired" });
      return;
    }
    res.status(404).json({ ok: false, error: "No pending one-time key for this client" });
  }));

  logger.info("MCP", "Registered /mcp endpoint + admin routes");
}
