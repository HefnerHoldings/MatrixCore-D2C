// Task #2303 — Bransje-startpakker for synonymer.
//
// Editor velger pakke (`beauty`, `helsekost`, `bygg`, `mote`, `mat`)
// og pr (tenant, locale) installeres et sett synonym-grupper i
// `search_synonyms`-tabellen. Idempotent: pakke kan kjøres flere
// ganger uten duplikat — vi sjekker `search_synonym_packs_installed`.

import { db } from "../../db";
import { sql } from "drizzle-orm";
import { logger } from "../../logger";
import { searchSynonymPacksInstalled } from "@shared/schema/search-recommendations";

const TAG = "SynonymStarterPacks";

export interface SynonymStarterPack {
  key: string;
  label: string;
  description: string;
  groups: { terms: string[] }[];
}

export const SYNONYM_STARTER_PACKS: Record<string, SynonymStarterPack> = {
  beauty: {
    key: "beauty",
    label: "Beauty / sminke",
    description: "Vanlige synonymer i beauty-kategorien (norsk + engelsk).",
    groups: [
      { terms: ["leppestift", "lipstick", "lip"] },
      { terms: ["mascara", "vippe", "vipper"] },
      { terms: ["foundation", "underlag", "dekkrem"] },
      { terms: ["concealer", "dekk", "skjul"] },
      { terms: ["solkrem", "sunscreen", "sun protection", "spf"] },
      { terms: ["selvbruning", "self tan", "selvbruner", "tanning"] },
      { terms: ["parfyme", "perfume", "duft", "eau de toilette", "edt"] },
      { terms: ["fuktighetskrem", "moisturizer", "krem", "cream"] },
      { terms: ["serum", "ansiktsserum", "face serum"] },
    ],
  },
  helsekost: {
    key: "helsekost",
    label: "Helsekost / kosttilskudd",
    description: "Vitaminer, mineraler og kosttilskudd.",
    groups: [
      { terms: ["vitamin", "vitaminer", "vitamins"] },
      { terms: ["omega 3", "fiskeolje", "tran", "fish oil"] },
      { terms: ["proteinpulver", "protein", "whey"] },
      { terms: ["magnesium", "mg"] },
      { terms: ["kollagen", "collagen", "kollagenpulver"] },
      { terms: ["probiotika", "probiotics", "tarmflora"] },
      { terms: ["d3", "vitamin d", "d-vitamin"] },
      { terms: ["b12", "vitamin b12", "kobalamin"] },
    ],
  },
  bygg: {
    key: "bygg",
    label: "Bygg / verktøy",
    description: "Verktøy og byggematerialer.",
    groups: [
      { terms: ["drill", "drillmaskin", "boremaskin"] },
      { terms: ["skrutrekker", "skrumaskin", "skruer"] },
      { terms: ["sag", "sirkelsag", "stikksag", "sagblad"] },
      { terms: ["maling", "interiørmaling", "veggmaling"] },
      { terms: ["pensel", "malerull", "rull"] },
      { terms: ["spiker", "spikre", "stift"] },
    ],
  },
  mote: {
    key: "mote",
    label: "Mote / klær",
    description: "Klær, sko og tilbehør.",
    groups: [
      { terms: ["genser", "sweater", "jumper"] },
      { terms: ["bukse", "pants", "trousers"] },
      { terms: ["jakke", "jacket", "coat"] },
      { terms: ["sko", "shoes", "joggesko", "sneakers"] },
      { terms: ["t-skjorte", "t-shirt", "tee"] },
    ],
  },
  mat: {
    key: "mat",
    label: "Mat / dagligvare",
    description: "Vanlige matvarer (norsk + engelsk).",
    groups: [
      { terms: ["kaffe", "coffee", "espresso"] },
      { terms: ["te", "tea", "urtete"] },
      { terms: ["sjokolade", "chocolate", "kakao"] },
      { terms: ["nøtter", "mandler", "cashew", "nuts"] },
      { terms: ["honning", "honey"] },
    ],
  },
};

let ensurePromise: Promise<void> | null = null;
async function ensureInstallTable(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS search_synonym_packs_installed (
          tenant_id VARCHAR NOT NULL,
          pack_key TEXT NOT NULL,
          locale TEXT NOT NULL DEFAULT 'nb',
          installed_rules INTEGER NOT NULL DEFAULT 0,
          installed_at TIMESTAMP DEFAULT NOW() NOT NULL,
          PRIMARY KEY (tenant_id, pack_key, locale)
        )
      `);
    } catch (err) {
      logger.warn(TAG, "ensureInstallTable feilet", { err: String(err) });
    }
  })();
  return ensurePromise;
}

export interface InstallPackResult {
  installed: number;
  skipped: number;
  packKey: string;
}

/**
 * Installer en startpakke. Eksisterende grupper med samme normaliserte
 * terms ignoreres (idempotent).
 */
export async function installStarterPack(opts: {
  tenantId: string;
  packKey: string;
  locale?: string;
  frontId?: string | null;
  createdBy?: string | null;
}): Promise<InstallPackResult> {
  const pack = SYNONYM_STARTER_PACKS[opts.packKey];
  if (!pack) throw new Error(`Ukjent startpakke: ${opts.packKey}`);
  await ensureInstallTable();
  const locale = opts.locale ?? "nb";
  const frontId = opts.frontId ?? null;
  let installed = 0;
  let skipped = 0;
  for (const grp of pack.groups) {
    const norm = grp.terms.map((t) => t.trim().toLowerCase()).filter(Boolean);
    if (norm.length < 2) continue;
    try {
      // Sjekk om gruppe allerede finnes for fronten
      const exists = await db.execute<{ c: number } & Record<string, unknown>>(sql`
        SELECT COUNT(*)::int AS c FROM search_synonyms
        WHERE COALESCE(front_id, '') = ${frontId ?? ""}
          AND terms @> ${norm}::text[]
          AND terms <@ ${norm}::text[]
      `);
      if (Number(exists.rows[0]?.c ?? 0) > 0) { skipped += 1; continue; }
      await db.execute(sql`
        INSERT INTO search_synonyms (front_id, terms, note, updated_by)
        VALUES (${frontId}, ${norm}::text[], ${"starter_pack:" + pack.key}, ${opts.createdBy ?? null})
        ON CONFLICT DO NOTHING
      `);
      installed += 1;
    } catch (err) {
      logger.warn(TAG, "kunne ikke installere synonym-gruppe", { pack: pack.key, err: String(err) });
      skipped += 1;
    }
  }
  await db.execute(sql`
    INSERT INTO search_synonym_packs_installed (tenant_id, pack_key, locale, installed_rules)
    VALUES (${opts.tenantId}, ${pack.key}, ${locale}, ${installed})
    ON CONFLICT (tenant_id, pack_key, locale) DO UPDATE SET
      installed_rules = search_synonym_packs_installed.installed_rules + EXCLUDED.installed_rules,
      installed_at = NOW()
  `);
  return { installed, skipped, packKey: pack.key };
}

export async function listInstalledPacks(tenantId: string): Promise<Array<{
  packKey: string;
  locale: string;
  installedRules: number;
  installedAt: Date;
}>> {
  await ensureInstallTable();
  const r = await db.execute<Record<string, unknown>>(sql`
    SELECT pack_key, locale, installed_rules, installed_at
    FROM search_synonym_packs_installed
    WHERE tenant_id = ${tenantId}
    ORDER BY installed_at DESC
  `);
  return r.rows.map((row) => ({
    packKey: String(row.pack_key),
    locale: String(row.locale),
    installedRules: Number(row.installed_rules ?? 0),
    installedAt: new Date(row.installed_at as string),
  }));
}
