// Task #450 — DDL bootstrap for lager-utvidelser.
// Idempotent CREATE TABLE IF NOT EXISTS. Mønster lik
// `behavior-engine/ensure-tables.ts`.
import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";

const TAG = "InventoryExt";

let ensurePromise: Promise<void> | null = null;

export async function ensureInventoryExtTables(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS warehouses (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          code TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          type TEXT NOT NULL DEFAULT 'internal',
          address TEXT,
          city TEXT,
          zip_code TEXT,
          country TEXT DEFAULT 'NO',
          is_default BOOLEAN DEFAULT FALSE NOT NULL,
          is_active BOOLEAN DEFAULT TRUE NOT NULL,
          notes TEXT,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS warehouses_active_idx ON warehouses (is_active)`);

      // Task #717 — Front-tilhørighet for lager (idempotent ALTER + FK).
      await db.execute(sql`ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS front_id VARCHAR`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS warehouses_front_idx ON warehouses (front_id)`);
      await db.execute(sql`
        DO $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM information_schema.table_constraints
            WHERE table_name = 'warehouses'
              AND constraint_name = 'warehouses_front_id_fronts_id_fk'
          ) THEN
            ALTER TABLE warehouses
              ADD CONSTRAINT warehouses_front_id_fronts_id_fk
              FOREIGN KEY (front_id) REFERENCES fronts(id) ON DELETE SET NULL;
          END IF;
        END$$;
      `);

      // Seed default warehouse hvis ingen finnes — gir lager-vyen et
      // sted å vise tall fra dag én uten admin-konfigurasjon.
      await db.execute(sql`
        INSERT INTO warehouses (code, name, type, city, country, is_default, is_active)
        SELECT 'oslo-3pl', 'Oslo (3PL)', 'three_pl', 'Oslo', 'NO', TRUE, TRUE
        WHERE NOT EXISTS (SELECT 1 FROM warehouses)
      `);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS stock_per_warehouse (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          warehouse_id VARCHAR NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
          sku TEXT NOT NULL,
          quantity INTEGER NOT NULL DEFAULT 0,
          reserved INTEGER NOT NULL DEFAULT 0,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS stock_per_warehouse_wh_sku_uq ON stock_per_warehouse (warehouse_id, sku)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS stock_per_warehouse_sku_idx ON stock_per_warehouse (sku)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS stock_transfers (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          reference TEXT NOT NULL UNIQUE,
          from_warehouse_id VARCHAR NOT NULL REFERENCES warehouses(id),
          to_warehouse_id VARCHAR NOT NULL REFERENCES warehouses(id),
          status TEXT NOT NULL DEFAULT 'draft',
          notes TEXT,
          created_by TEXT,
          shipped_at TIMESTAMP,
          received_at TIMESTAMP,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS stock_transfers_status_idx ON stock_transfers (status)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS stock_transfers_from_idx ON stock_transfers (from_warehouse_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS stock_transfers_to_idx ON stock_transfers (to_warehouse_id)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS stock_transfer_items (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          transfer_id VARCHAR NOT NULL REFERENCES stock_transfers(id) ON DELETE CASCADE,
          sku TEXT NOT NULL,
          quantity INTEGER NOT NULL,
          received_quantity INTEGER NOT NULL DEFAULT 0
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS stock_transfer_items_transfer_idx ON stock_transfer_items (transfer_id)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS bundles (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          bundle_sku TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          description TEXT,
          status TEXT NOT NULL DEFAULT 'active',
          price_ore INTEGER,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS bundles_status_idx ON bundles (status)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS bundle_components (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          bundle_id VARCHAR NOT NULL REFERENCES bundles(id) ON DELETE CASCADE,
          component_sku TEXT NOT NULL,
          quantity INTEGER NOT NULL DEFAULT 1
        )
      `);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS bundle_components_bundle_sku_uq ON bundle_components (bundle_id, component_sku)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS bundle_components_component_idx ON bundle_components (component_sku)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS purchase_orders (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          po_number TEXT NOT NULL UNIQUE,
          supplier_name TEXT NOT NULL,
          supplier_email TEXT,
          supplier_contact TEXT,
          warehouse_id VARCHAR REFERENCES warehouses(id),
          status TEXT NOT NULL DEFAULT 'draft',
          expected_delivery TIMESTAMP,
          total_ore INTEGER DEFAULT 0 NOT NULL,
          currency TEXT DEFAULT 'NOK' NOT NULL,
          notes TEXT,
          created_by TEXT,
          sent_at TIMESTAMP,
          closed_at TIMESTAMP,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS purchase_orders_status_idx ON purchase_orders (status)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS purchase_orders_warehouse_idx ON purchase_orders (warehouse_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS purchase_orders_expected_idx ON purchase_orders (expected_delivery)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS purchase_order_lines (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          purchase_order_id VARCHAR NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
          sku TEXT NOT NULL,
          product_name TEXT NOT NULL,
          quantity INTEGER NOT NULL,
          received_quantity INTEGER DEFAULT 0 NOT NULL,
          unit_price_ore INTEGER DEFAULT 0 NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS po_lines_po_idx ON purchase_order_lines (purchase_order_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS po_lines_sku_idx ON purchase_order_lines (sku)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS po_receipts (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          purchase_order_id VARCHAR NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
          received_at TIMESTAMP DEFAULT NOW() NOT NULL,
          received_by TEXT,
          warehouse_id VARCHAR REFERENCES warehouses(id),
          notes TEXT,
          lines JSONB DEFAULT '[]'::jsonb NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS po_receipts_po_idx ON po_receipts (purchase_order_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS po_receipts_received_idx ON po_receipts (received_at)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS stock_adjustments (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          warehouse_id VARCHAR REFERENCES warehouses(id),
          sku TEXT NOT NULL,
          delta INTEGER NOT NULL,
          reason TEXT NOT NULL,
          reference TEXT,
          notes TEXT,
          performed_by TEXT,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS stock_adjustments_sku_idx ON stock_adjustments (sku)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS stock_adjustments_warehouse_idx ON stock_adjustments (warehouse_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS stock_adjustments_created_idx ON stock_adjustments (created_at)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS bulk_price_imports (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          filename TEXT,
          status TEXT NOT NULL DEFAULT 'preview',
          rows_total INTEGER DEFAULT 0 NOT NULL,
          rows_changed INTEGER DEFAULT 0 NOT NULL,
          rows_applied INTEGER DEFAULT 0 NOT NULL,
          diff JSONB DEFAULT '[]'::jsonb NOT NULL,
          created_by TEXT,
          applied_at TIMESTAMP,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS bulk_price_imports_status_idx ON bulk_price_imports (status)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS bulk_price_imports_created_idx ON bulk_price_imports (created_at)`);

      // Task #938 — bundle-komponent klikk-logg.
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS bundle_component_clicks (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          bundle_id VARCHAR NOT NULL,
          bundle_sku TEXT,
          component_sku TEXT NOT NULL,
          product_id VARCHAR,
          url TEXT,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS bundle_component_clicks_bundle_idx ON bundle_component_clicks (bundle_id, created_at)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS bundle_component_clicks_component_idx ON bundle_component_clicks (component_sku)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS bundle_component_clicks_created_idx ON bundle_component_clicks (created_at)`);

      // Task #1884 — to-stegs bulk-pris-import med rollback.
      // Tabellen er separat fra `bulk_price_imports` for å gi en klar
      // grense mellom legacy (én-stegs) og ny flyt; eksisterende
      // historikk berøres ikke. Cleanup av utgåtte drafts skjer via
      // periodisk job (status='draft' AND expires_at < NOW()).
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS bulk_price_import_drafts (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          filename TEXT,
          file_hash TEXT,
          status TEXT NOT NULL DEFAULT 'draft',
          rows_total INTEGER DEFAULT 0 NOT NULL,
          rows_changed INTEGER DEFAULT 0 NOT NULL,
          rows_applied INTEGER DEFAULT 0 NOT NULL,
          diff JSONB DEFAULT '[]'::jsonb NOT NULL,
          created_by TEXT,
          expires_at TIMESTAMP,
          applied_at TIMESTAMP,
          rollback_until TIMESTAMP,
          reverses_id VARCHAR,
          reversed_by_id VARCHAR,
          notes TEXT,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS bulk_price_import_drafts_status_idx ON bulk_price_import_drafts (status)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS bulk_price_import_drafts_created_idx ON bulk_price_import_drafts (created_at)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS bulk_price_import_drafts_expires_idx ON bulk_price_import_drafts (expires_at)`);

      // Bulk-pris-flyten trenger en kanonisk pris-kolonne. Vi legger
      // den på product_inventory så SKU forblir den naturlige nøkkelen
      // for både lager og pris i admin-flyten. ALTER TABLE ... ADD
      // COLUMN IF NOT EXISTS er idempotent.
      await db.execute(sql`
        ALTER TABLE product_inventory
        ADD COLUMN IF NOT EXISTS price_ore INTEGER
      `);

      // Task #1883 — optimistic-locking-versjon på product_inventory.
      // Bumpes for hver mutasjon. NOT NULL DEFAULT 0 så eksisterende
      // rader får en gyldig start-verdi uten å trenge backfill.
      await db.execute(sql`
        ALTER TABLE product_inventory
        ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 0
      `);

      // Task #1883 — rikere audit av lager-bevegelser. Speiler
      // `stock_adjustments` (som er beholdt for bakover-kompatibilitet)
      // men logger before/after-tilstand så vi kan rekonstruere lager
      // ved et gitt tidspunkt uten å summere alle delta fra start.
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS inventory_event (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          actor TEXT,
          sku TEXT NOT NULL,
          warehouse_id VARCHAR REFERENCES warehouses(id),
          delta INTEGER NOT NULL,
          before_qty INTEGER,
          after_qty INTEGER,
          before_version INTEGER,
          after_version INTEGER,
          reason TEXT NOT NULL,
          reference TEXT,
          notes TEXT,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS inventory_event_sku_idx ON inventory_event (sku)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS inventory_event_created_idx ON inventory_event (created_at)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS inventory_event_warehouse_idx ON inventory_event (warehouse_id)`);

      logger.info(TAG, "inventory-ext tables ensured");
    } catch (err) {
      logger.error(TAG, "ensureInventoryExtTables failed", { err: err instanceof Error ? err.message : String(err) });
      ensurePromise = null;
      throw err;
    }
  })();
  return ensurePromise;
}
