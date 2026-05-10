// Datamodell for MCP-eksperimentet: én rad per koblet AI-klient, én
// front-produkt-kobling som er sannhetskilde for hvilke produkter en
// front kan eksponere via MCP, og én audit-rad per verktøy-kall.
import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, boolean, integer, index, jsonb, primaryKey } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// =====================================================================
// mcp_clients — én rad per ekstern AI-klient som er koblet til en front.
// API-nøkkelen lagres KUN som sha256-hash; rå-nøkkelen returneres bare
// ved opprettelse / rotering. `frontId` låser klienten til én front —
// klienten kan bare se og handle innenfor denne fronten (tenant-
// isolasjon). `scopes` styrer hvilke MCP-verktøy klienten kan kalle.
// =====================================================================
export const MCP_SCOPES = [
  "catalog.read",
  "cart.write",
  "checkout.write",
] as const;
export type McpScope = typeof MCP_SCOPES[number];

export const mcpClients = pgTable("mcp_clients", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  // Front-en klienten er bundet til. Alle verktøy-kall opererer kun på
  // produkter/ordrer for denne fronten.
  frontId: varchar("front_id").notNull(),
  // Vist navn i admin (f.eks. "ChatGPT — pilot"). Brukes også som
  // klient-id i logg-linjer.
  displayName: text("display_name").notNull(),
  // sha256(hex) av rå API-nøkkel. Default-sentinel = "no key issued"
  // (umulig å treffe via timingSafeEqual mot en ekte nøkkel).
  apiKeyHash: text("api_key_hash")
    .notNull()
    .default("0000000000000000000000000000000000000000000000000000000000000000"),
  // Siste 4 tegn av nøkkelen (for admin-UI gjenkjenning).
  apiKeyHint: text("api_key_hint"),
  // Hvilke MCP-verktøy klienten har lov til å kalle.
  scopes: text("scopes").array().default(sql`ARRAY['catalog.read','cart.write','checkout.write']::text[]`),
  // Per-klient rate-limit (verktøy-kall per minutt). 60 = ett kall/sek
  // i snitt — mer enn nok for en agent-samtale.
  rateLimitPerMin: integer("rate_limit_per_min").default(60),
  // Klient-katalog-allowlist. Må være en delmengde av frontens
  // produkter (front_products) — håndheves av admin-endepunktene ved
  // create/patch. Tomt array = ingen produkter eksponert.
  allowedProductIds: text("allowed_product_ids").array().default(sql`ARRAY[]::text[]`),
  isActive: boolean("is_active").default(true),
  rotatedAt: timestamp("rotated_at"),
  lastUsedAt: timestamp("last_used_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("mcp_clients_front_idx").on(table.frontId),
  index("mcp_clients_active_idx").on(table.isActive),
]);

export const insertMcpClientSchema = createInsertSchema(mcpClients).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  rotatedAt: true,
  lastUsedAt: true,
});
export type InsertMcpClient = z.infer<typeof insertMcpClientSchema>;
export type McpClient = typeof mcpClients.$inferSelect;

// =====================================================================
// front_products — autoritativ kobling mellom front og produkt. En
// MCP-klient som er bundet til en front kan kun få allowlist mot
// produkter som finnes her for samme front. Admin styrer hvilke
// produkter en front har lov å eksponere.
// =====================================================================
export const frontProducts = pgTable("front_products", {
  frontId: varchar("front_id").notNull(),
  productId: varchar("product_id").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  primaryKey({ columns: [table.frontId, table.productId] }),
  index("front_products_front_idx").on(table.frontId),
  index("front_products_product_idx").on(table.productId),
]);
export type FrontProduct = typeof frontProducts.$inferSelect;

// =====================================================================
// mcp_action_log — én rad per MCP-verktøy-kall.
// =====================================================================
export const mcpActionLog = pgTable("mcp_action_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  clientId: varchar("client_id").notNull(),
  frontId: varchar("front_id").notNull(),
  // MCP-verktøy navn ("search_catalog", "get_product", "add_to_cart",
  // "get_cart", "checkout") eller protokoll-metode ("initialize",
  // "tools/list").
  tool: text("tool").notNull(),
  // Inn-parametre (sanert — ingen API-nøkler eller PII utover det
  // klienten faktisk sendte). Maks 4 KB.
  params: jsonb("params").default(sql`'{}'::jsonb`),
  // Resultat-sammendrag (statuskode, antall treff, ordre-id, …).
  // IKKE hele response-bodyen.
  result: jsonb("result").default(sql`'{}'::jsonb`),
  // "ok" | "error" | "rate_limited" | "auth_failed" | "forbidden"
  status: text("status").notNull(),
  errorCode: text("error_code"),
  durationMs: integer("duration_ms"),
  ipAddress: text("ip_address"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("mcp_action_log_client_idx").on(table.clientId),
  index("mcp_action_log_front_idx").on(table.frontId),
  index("mcp_action_log_created_idx").on(table.createdAt),
  index("mcp_action_log_tool_idx").on(table.tool),
]);

export const insertMcpActionLogSchema = createInsertSchema(mcpActionLog).omit({
  id: true,
  createdAt: true,
});
export type InsertMcpActionLog = z.infer<typeof insertMcpActionLogSchema>;
export type McpActionLog = typeof mcpActionLog.$inferSelect;

// =====================================================================
// mcp_one_time_keys — Task #2055. Speil av `engine_one_time_keys` for
// MCP-klient-onboarding: når admin oppretter en klient eller roterer
// en nøkkel returneres rå-nøkkelen ÉN gang i UI-et. Tidligere lå dette
// i en in-memory `Map`, så en re-deploy eller et bytte mellom
// instanser mistet nøkkelen før admin rakk å plukke den opp via
// `GET /api/admin/mcp/clients/:id/onetime-key`.
//
// Modellen: én rad per klient. `apiKey` er klartekst og NULLES når
// nøkkelen er konsumert (vist eller annulert) — vi vil aldri lekke
// den igjen. `consumedAt` markerer når raden ble brent; raden beholdes
// i 60 minutter etter konsum slik at endepunktet kan returnere
// 410 Gone i stedet for 404 når superadmin lukker modalen og prøver
// igjen. Ryddejobben sletter rader hvor (consumed_at + 60 min < now())
// ELLER (consumed_at IS NULL AND expires_at + 60 min < now()).
// =====================================================================
export const mcpOneTimeKeys = pgTable("mcp_one_time_keys", {
  clientId: varchar("client_id").primaryKey(),
  apiKey: text("api_key"),                      // null etter konsum
  expiresAt: timestamp("expires_at").notNull(), // når pickup utløper
  consumedAt: timestamp("consumed_at"),         // null = pending
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("mcp_one_time_keys_consumed_idx").on(table.consumedAt),
  index("mcp_one_time_keys_expires_idx").on(table.expiresAt),
]);

export type McpOneTimeKeyRow = typeof mcpOneTimeKeys.$inferSelect;
