// Task #2011 (SS-1) — DDL bootstrap for storefront full-text search.
//
// Bygger Postgres FTS-fundamentet på `products`-tabellen:
//   1) `search_terms text` (denormalisert tags/synonymer; nullable)
//      maintained externally av admin-CRUD eller en seinere SS-3-task.
//      Holdes utenfor den genererte vektoren slik at vi kan oppdatere
//      uten å re-kalkulere hele tsvector-en.
//   2) `search_vector tsvector GENERATED ALWAYS AS STORED` med vekter:
//        A: name (høyest)
//        B: description (mellom)
//        C: search_terms (lavest)
//      Bruker `norwegian`-konfig så stemming tar `solbriller`/`solbrille`/
//      `solbrillen` til samme stem.
//   3) GIN-indeks på `search_vector` for FTS-lookups.
//   4) `pg_trgm`-extension + GIN gin_trgm_ops på `name` for fuzzy/typo-
//      fall-back når plainto_tsquery returnerer 0 treff.
//
// Mønster lik `inventory-ext-ensure.ts`: én lazy `ensurePromise` slik at
// boot-rekkefølgen ikke skaper race; alle DDL-er er IDEMPOTENTE
// (`IF NOT EXISTS` / `ADD COLUMN IF NOT EXISTS`).
//
// NB: tsvector-genererte kolonner kan kun referere kolonner i SAMME
// tabell. Kategori-navn/tags fra `product_category_assignments` →
// `product_categories` kan derfor IKKE inkluderes direkte; SS-3 vil
// vedlikeholde `search_terms` via en trigger eller storage-hook.
import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";

const TAG = "StorefrontSearch";

let ensurePromise: Promise<void> | null = null;

export async function ensureStorefrontSearchInfra(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      // pg_trgm — for similarity()/gin_trgm_ops fuzzy fall-back.
      await db.execute(sql`CREATE EXTENSION IF NOT EXISTS pg_trgm`);

      // search_terms: nullable text; denormalisert tags/synonymer.
      await db.execute(sql`
        ALTER TABLE products ADD COLUMN IF NOT EXISTS search_terms text
      `);

      // search_vector: STORED generated tsvector. Postgres støtter ikke
      // betinget DROP-and-recreate via IF NOT EXISTS for generated cols,
      // så vi sjekker information_schema først.
      await db.execute(sql`
        DO $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_name = 'products' AND column_name = 'search_vector'
          ) THEN
            ALTER TABLE products
              ADD COLUMN search_vector tsvector
              GENERATED ALWAYS AS (
                setweight(to_tsvector('norwegian', coalesce(name, '')), 'A') ||
                setweight(to_tsvector('norwegian', coalesce(description, '')), 'B') ||
                setweight(to_tsvector('norwegian', coalesce(search_terms, '')), 'C')
              ) STORED;
          END IF;
        END$$;
      `);

      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS products_search_vector_gin
          ON products USING GIN (search_vector)
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS products_name_trgm_idx
          ON products USING GIN (name gin_trgm_ops)
      `);

      // Backfill `search_terms` med kategori-navn (vekt C i tsvector).
      // Generated tsvector kan kun referere kolonner i SAMME tabell, så
      // vi denormaliserer kategorinavn hit. Kjøres ved hver oppstart;
      // billig idempotent UPDATE som bare berører rader hvor det
      // beregnede søke-fragmentet faktisk endrer seg.
      await db.execute(sql`
        WITH cat_terms AS (
          SELECT pca.product_id,
                 string_agg(pc.name, ' ') AS terms
          FROM product_category_assignments pca
          JOIN product_categories pc ON pc.id = pca.category_id
          GROUP BY pca.product_id
        )
        UPDATE products p
           SET search_terms = ct.terms
          FROM cat_terms ct
         WHERE ct.product_id = p.id
           AND coalesce(p.search_terms, '') IS DISTINCT FROM ct.terms
      `);

      logger.info(TAG, "storefront-search infra ensured");
    } catch (err) {
      logger.error(TAG, "ensureStorefrontSearchInfra failed", {
        err: err instanceof Error ? err.message : String(err),
      });
      ensurePromise = null;
      throw err;
    }
  })();
  return ensurePromise;
}
