// Task #2301 — Felles normalisering av `db.execute()`-resultater.
// `drizzle-orm/node-postgres` returnerer `{ rows: [...] }`, mens
// `drizzle-orm/postgres-js` returnerer et raw array. Direkte cast til
// `Array` krasjer på `filter is not a function` ved første prod-deploy
// som bytter driver-shape.

export function rowsOf<T>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[];
  if (result && typeof result === "object" && Array.isArray((result as { rows?: unknown }).rows)) {
    return (result as { rows: T[] }).rows;
  }
  return [];
}
