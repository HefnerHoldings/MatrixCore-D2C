// Felles helper for meta-tester som verifiserer at `uniqueIndex(...)`-er
// i `shared/schema/*` faktisk havner i DB etter `drizzle-kit push`.
//
// Bor i en nøytral modul (ikke en .test.ts-fil) for å unngå at importer
// trigger duplikat-registrering av tester i node:test-runneren. Brukes av
// både `server/services/connectors/schema-drift.test.ts` (Task #878) og
// `server/services/schema/all-schema-drift.test.ts` (Task #1376).

import { getTableConfig, PgTable } from "drizzle-orm/pg-core";

export interface UniqueIndexSpec {
  tableName: string;
  indexName: string;
}

/**
 * Plukker ut alle navngitte `uniqueIndex(...)`-deklarasjoner fra et
 * hvilket som helst schema-modul-objekt (`import * as schema from "..."`).
 * Anonyme indekser (uten `name`) hoppes over fordi de ikke kan matches
 * mot `pg_indexes` på navn — i praksis navngir vi alltid våre
 * unique-indekser i `shared/schema/`.
 */
export function collectUniqueIndexesFromModule(
  module: Record<string, unknown>,
): UniqueIndexSpec[] {
  const specs: UniqueIndexSpec[] = [];
  for (const value of Object.values(module)) {
    if (!(value instanceof PgTable)) continue;
    const config = getTableConfig(value as PgTable);
    for (const idx of config.indexes) {
      if (!idx.config.unique) continue;
      const name = idx.config.name;
      if (!name) continue;
      specs.push({ tableName: config.name, indexName: name });
    }
  }
  return specs;
}
