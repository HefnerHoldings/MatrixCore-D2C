// Task #2301 — Sidetyper + post-checkout-upsell.
//
// Generaliserer fronter fra faste typer til en valgfri kombinasjon av
// "capabilities". En front kan ha en hvilken som helst kombinasjon
// (landingsside, multi-skjema, nettbutikk, generelt nettsted) bygd av
// samme byggeklosser. "Type" er bare en navngitt forhåndsutfylt
// kombinasjon (preset).
//
// Capabilities er separat fra `front_feature_flags` (Task #487).
// Feature-flag = "kan vi bruke denne moduliske featuren?". Capability =
// "hvilken type/funksjon har denne fronten?". Eksempel: en `tracking_only`-
// front skal ikke ha `cart`-capability i det hele tatt — vi viser ikke
// engang knappen — mens `bundles` (feature-flag) er en finkornet styrings-
// bryter på en front som ALLEREDE har `cart`-capability.
//
// Se `docs/sidetyper-og-checkout-mekanikk.md` for full beskrivelse.

import { sql } from "drizzle-orm";
import {
  pgTable,
  text,
  varchar,
  timestamp,
  index,
  jsonb,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// =====================================================================
// Capability-katalog. Stable nøkler — UI/server/storefront refererer
// disse konstantene istedenfor strenger.
// =====================================================================
export const FRONT_CAPABILITY_KEYS = [
  "pages",                    // Egne undersider (om-oss, kontakt, FAQ)
  "blog",                     // Artikler og kategorier
  "product_form_order",       // Skjema-bestilling (ingen handlekurv)
  "cart",                     // Handlekurv
  "catalog",                  // Produktoversikt (kategorier/søk/filter)
  "checkout_full",            // Full checkout-prosess (Stripe/Vipps/Klarna/Faktura)
  "subscriptions",            // Abonnement
  "post_checkout_upsell",     // Oppsalg etter fullført checkout
  "account_portal",           // /min-side
  "reviews",                  // Anmeldelser
  "tracking_only",            // Kun pixels/CAPI, ingen kjøp
] as const;

export type FrontCapabilityKey = typeof FRONT_CAPABILITY_KEYS[number];

export interface FrontCapabilityMeta {
  key: FrontCapabilityKey;
  label: string;
  description: string;
}

export const FRONT_CAPABILITY_CATALOG: ReadonlyArray<FrontCapabilityMeta> = [
  { key: "pages",                label: "Sider",                  description: "Egne undersider (om-oss, kontakt, FAQ)." },
  { key: "blog",                 label: "Blogg",                  description: "Artikler og kategorier." },
  { key: "product_form_order",   label: "Skjema-bestilling",      description: "Bestilling via skjema for ett eller flere produkter (uten handlekurv)." },
  { key: "cart",                 label: "Handlekurv",             description: "Aktiver handlekurv slik at kunden kan legge til flere produkter før kassen." },
  { key: "catalog",              label: "Katalog",                description: "Produktoversikt med kategorier, søk og filter." },
  { key: "checkout_full",        label: "Full checkout",          description: "Fullstendig checkout-flyt (Stripe/Vipps/Klarna/Faktura)." },
  { key: "subscriptions",        label: "Abonnement",             description: "Abonnement-API: opprette, fornye, pause, avslutte." },
  { key: "post_checkout_upsell", label: "Oppsalg etter checkout", description: "Vis cross-brand oppsalg etter fullført kjøp." },
  { key: "account_portal",       label: "Min side",               description: "Selvbetjening: ordrer, abonnement, retur." },
  { key: "reviews",              label: "Anmeldelser",            description: "Lese og publisere produktanmeldelser." },
  { key: "tracking_only",        label: "Kun tracking",           description: "Bare pikselsporing/CAPI; ingen produkter eller kjøp." },
];

// =====================================================================
// Preset-typer. Et preset er en navngitt forhåndsutfylt kombinasjon av
// capabilities. Når admin velger et preset, settes alle nevnte
// capabilities til på, og resten til av (med mindre admin overstyrer
// individuelt etter at presetet er anvendt).
// =====================================================================
export const FRONT_CAPABILITY_PRESETS = [
  "landing_single",
  "landing_multi",
  "webshop",
  "website",
  "blog_only",
  "tracking_only",
] as const;
export type FrontCapabilityPreset = typeof FRONT_CAPABILITY_PRESETS[number];

export interface FrontCapabilityPresetMeta {
  key: FrontCapabilityPreset;
  label: string;
  description: string;
  capabilities: ReadonlyArray<FrontCapabilityKey>;
}

export const FRONT_CAPABILITY_PRESET_CATALOG: ReadonlyArray<FrontCapabilityPresetMeta> = [
  {
    key: "landing_single",
    label: "Landingsside (ett produkt)",
    description: "Skjema-bestilling for ett produkt + post-checkout-oppsalg.",
    capabilities: ["product_form_order", "post_checkout_upsell"],
  },
  {
    key: "landing_multi",
    label: "Landingsside (flere produkter)",
    description: "Skjema-bestilling for flere produkter + post-checkout-oppsalg.",
    capabilities: ["product_form_order", "post_checkout_upsell"],
  },
  {
    key: "webshop",
    label: "Nettbutikk",
    description: "Full katalog, handlekurv, checkout, min-side, anmeldelser, abonnement og oppsalg.",
    capabilities: [
      "catalog",
      "cart",
      "checkout_full",
      "account_portal",
      "reviews",
      "subscriptions",
      "post_checkout_upsell",
      "pages",
    ],
  },
  {
    key: "website",
    label: "Generelt nettsted",
    description: "Sider og blogg. Ingen kjøp som default.",
    capabilities: ["pages", "blog"],
  },
  {
    key: "blog_only",
    label: "Kun blogg",
    description: "Sider og blogg, ingenting annet.",
    capabilities: ["pages", "blog"],
  },
  {
    key: "tracking_only",
    label: "Kun tracking",
    description: "Bare server-side tracking. Ingen kjøp, ingen UI.",
    capabilities: ["tracking_only"],
  },
];

// =====================================================================
// front_capabilities — én rad per (frontId, capabilityKey). Manglende
// rad = capability er av. `config` er valgfri JSON-payload som hver
// capability kan tolke selv (f.eks. for `post_checkout_upsell`:
// { issuanceDelayMinutes: 10, maxOffers: 3 }).
// =====================================================================
export const frontCapabilities = pgTable("front_capabilities", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id").notNull(),
  capabilityKey: text("capability_key").notNull(),
  config: jsonb("config").default(sql`'{}'::jsonb`),
  // Hvilket preset som sist ble anvendt på fronten — null hvis admin
  // har bygget capability-mixen manuelt. Kun informativt; selve mixen
  // er sannhetskilden.
  appliedPreset: text("applied_preset"),
  updatedBy: varchar("updated_by"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("front_capabilities_front_key_uq").on(table.frontId, table.capabilityKey),
  index("front_capabilities_front_idx").on(table.frontId),
  index("front_capabilities_key_idx").on(table.capabilityKey),
]);

export const insertFrontCapabilitySchema = createInsertSchema(frontCapabilities).omit({
  id: true,
  updatedAt: true,
});
export type InsertFrontCapability = z.infer<typeof insertFrontCapabilitySchema>;
export type FrontCapability = typeof frontCapabilities.$inferSelect;
