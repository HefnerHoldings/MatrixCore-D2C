// Task #1973 — Lager-kapasitet (vekt) per lokasjon.
//
// Beregner total fysisk vekt på et lager ved å summere
// stock_per_warehouse.quantity * product_hs_codes.unit_weight_grams.
// SKU-er uten registrert vekt teller som 0g (best-innsats — heller
// undervurdere enn å blokkere mottak).
//
// Brukes av PO-receipts og transfer-receive til å varsle når en
// fysisk lokasjon nærmer seg eller overskrider kapasitet. Volum
// støttes ikke ennå (vi har ikke unit_volume_ml i HS-koden).

import { sql, eq } from "drizzle-orm";
import { db } from "../db";
import { warehouses } from "@shared/schema/inventory-ext";

// Følger samme mønster som credit-service.ts og system.ts: avled
// transaksjons-typen fra db.transaction selv, slik at vi ikke
// trenger eksplisitt-any på drizzle-interne generics.
type DbTx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type DbOrTx = typeof db | DbTx;

export type CapacityStatus = {
  warehouseId: string;
  warehouseName: string;
  totalWeightG: number;
  capacityWeightG: number | null;
  capacityVolumeMl: number | null;
  // null = ingen kapasitet definert; tall = prosent (0-100+) med 1 desimal.
  percentUsedWeight: number | null;
  // true når totalWeightG > capacityWeightG og kapasiteten er satt.
  overCapacity: boolean;
  overByGrams: number;
};

export async function evaluateWarehouseCapacity(
  warehouseId: string,
  tx?: DbTx,
): Promise<CapacityStatus | null> {
  const runner: DbOrTx = tx ?? db;
  const [wh] = await runner
    .select({
      id: warehouses.id,
      name: warehouses.name,
      capacityWeightG: warehouses.capacityWeightG,
      capacityVolumeMl: warehouses.capacityVolumeMl,
    })
    .from(warehouses)
    .where(eq(warehouses.id, warehouseId))
    .limit(1);
  if (!wh) return null;

  const rows = await runner.execute<{ total_weight_g: number }>(sql`
    SELECT COALESCE(
      SUM(spw.quantity * COALESCE(hs.unit_weight_grams, 0)),
      0
    )::bigint AS total_weight_g
    FROM stock_per_warehouse spw
    LEFT JOIN product_hs_codes hs ON hs.sku = spw.sku
    WHERE spw.warehouse_id = ${warehouseId}
  `);
  const totalWeightG = Number(rows.rows[0]?.total_weight_g ?? 0);

  const cap = wh.capacityWeightG;
  const percentUsedWeight =
    cap && cap > 0
      ? Math.round((totalWeightG / cap) * 1000) / 10
      : null;
  const overCapacity = cap !== null && cap > 0 && totalWeightG > cap;
  const overByGrams = overCapacity ? totalWeightG - cap! : 0;

  return {
    warehouseId,
    warehouseName: wh.name,
    totalWeightG,
    capacityWeightG: cap,
    capacityVolumeMl: wh.capacityVolumeMl,
    percentUsedWeight,
    overCapacity,
    overByGrams,
  };
}
