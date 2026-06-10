import { pgTable, text, varchar, timestamp, integer, boolean, numeric, jsonb, index, uniqueIndex } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { fronts } from "./fronts";
import { z } from "zod";

export const tenantHostingContracts = pgTable("tenant_hosting_contracts", {
  id: varchar("id", { length: 64 }).primaryKey(), // contract_...
  frontId: varchar("front_id", { length: 64 }).notNull().references(() => fronts.id),
  
  // E.g. "hetzner", "digitalocean", "wpcloud", "vultr"
  provider: varchar("provider", { length: 64 }).notNull(),
  
  // Instance/Plan details
  instanceType: varchar("instance_type", { length: 128 }).notNull(),
  region: varchar("region", { length: 64 }).notNull(),
  
  // Finansielle verdier (lagret i øre for presisjon)
  costPriceMilli: integer("cost_price_milli").notNull().default(0), // Det vi betaler per mnd i øre
  retailPriceMilli: integer("retail_price_milli").notNull().default(0), // Det kunden faktureres per mnd i øre
  
  // Status
  status: varchar("status", { length: 32 }).notNull().default("pending_provisioning"), // pending_provisioning, active, suspended, cancelled
  
  // Teknisk metadata (f.eks. server IP, credentials_ref)
  meta: jsonb("meta"),

  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
  deletedAt: timestamp("deleted_at"),
}, (t) => ({
  frontIdx: index("tenant_hosting_contracts_front_id_idx").on(t.frontId),
}));

export const insertTenantHostingContractSchema = createInsertSchema(tenantHostingContracts).omit({
  createdAt: true,
  updatedAt: true,
  deletedAt: true,
});
export type InsertTenantHostingContract = z.infer<typeof insertTenantHostingContractSchema>;
export type TenantHostingContract = typeof tenantHostingContracts.$inferSelect;
