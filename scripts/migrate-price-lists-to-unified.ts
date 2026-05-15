// Task #2412 — No-op tombstone.
//
// Tidligere migrerte dette skriptet legacy `price_lists` (Sales Engine)
// og `b2b_price_lists` (B2B) inn i `unified_price_lists`. Etter at de
// gamle tabellene er droppet (Task #2412) finnes det ikke noe å migrere
// fra. Skriptet beholdes for å unngå broken referanser i runbooks/docs,
// men gjør ingenting nå.

console.log("[migrate-price-lists-to-unified] No-op: legacy price_lists* tables dropped (Task #2412).");
process.exit(0);
