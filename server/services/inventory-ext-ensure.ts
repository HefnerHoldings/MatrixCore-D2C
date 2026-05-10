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
      // Task #1976 — Funnel-attribusjon: koble klikk til etterfølgende
      // cart_add/purchase via felles session_id. Idempotent ALTER.
      await db.execute(sql`ALTER TABLE bundle_component_clicks ADD COLUMN IF NOT EXISTS session_id VARCHAR`);
      await db.execute(sql`ALTER TABLE bundle_component_clicks ADD COLUMN IF NOT EXISTS visitor_hash VARCHAR`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS bundle_component_clicks_session_idx ON bundle_component_clicks (session_id)`);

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

      // -------------------------------------------------------------------
      // Task #1969 — multi-warehouse / 3PL / suppliers fundament.
      // Idempotente ALTER + CREATE. Sirkulær FK mellom warehouses og
      // threepl_partners legges til etter at begge tabellene eksisterer.
      // -------------------------------------------------------------------

      // 1) suppliers-tabellen (ingen FK-er ut, så trygg å lage først).
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS suppliers (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          name TEXT NOT NULL,
          country TEXT,
          contact_email TEXT,
          contact_phone TEXT,
          default_transport_modes TEXT[],
          lead_time_min_days INTEGER,
          lead_time_max_days INTEGER,
          currency TEXT NOT NULL DEFAULT 'NOK',
          incoterm TEXT,
          notes TEXT,
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          created_at TIMESTAMP NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP NOT NULL DEFAULT NOW()
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS suppliers_active_idx ON suppliers (is_active)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS suppliers_country_idx ON suppliers (country)`);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS suppliers_name_uq ON suppliers (name)`);

      // 2) threepl_partners-tabellen.
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS threepl_partners (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          code TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          api_key_hash TEXT,
          hmac_secret TEXT,
          allowed_fronts TEXT[],
          rate_limit_per_min INTEGER NOT NULL DEFAULT 120,
          contact_email TEXT,
          contact_phone TEXT,
          default_warehouse_id VARCHAR,
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          notes TEXT,
          created_at TIMESTAMP NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP NOT NULL DEFAULT NOW()
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS threepl_partners_active_idx ON threepl_partners (is_active)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS threepl_partners_warehouse_idx ON threepl_partners (default_warehouse_id)`);

      // 3) Utvid warehouses med 3PL-/multi-warehouse-felter.
      await db.execute(sql`ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS is_3pl BOOLEAN NOT NULL DEFAULT FALSE`);
      await db.execute(sql`ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS threepl_partner_id VARCHAR`);
      await db.execute(sql`ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS serves_countries TEXT[]`);
      // Task #1971 — postnummer-prefiks for postnummer-aware routing.
      await db.execute(sql`ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS serves_postal_prefixes TEXT[]`);
      await db.execute(sql`ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS priority INTEGER NOT NULL DEFAULT 100`);
      await db.execute(sql`ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS ship_from_name TEXT`);
      await db.execute(sql`ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS ship_from_street TEXT`);
      await db.execute(sql`ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS ship_from_zip TEXT`);
      await db.execute(sql`ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS ship_from_city TEXT`);
      await db.execute(sql`ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS ship_from_country TEXT`);
      await db.execute(sql`ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS ship_from_email TEXT`);
      await db.execute(sql`ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS ship_from_phone TEXT`);
      // Task #1973 — Lager-kapasitet (volum + vekt). NULL = ingen grense.
      await db.execute(sql`ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS capacity_volume_ml INTEGER`);
      await db.execute(sql`ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS capacity_weight_g INTEGER`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS warehouses_threepl_partner_idx ON warehouses (threepl_partner_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS warehouses_priority_idx ON warehouses (priority)`);

      // Task #1973 — Forecast-treffsikkerhet + cross-warehouse balansering.
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS forecast_accuracy_snapshots (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          sku TEXT NOT NULL,
          warehouse_id VARCHAR REFERENCES warehouses(id) ON DELETE CASCADE,
          snapshot_date TIMESTAMP NOT NULL,
          forecast_p50_units INTEGER NOT NULL DEFAULT 0,
          actual_units INTEGER NOT NULL DEFAULT 0,
          model_version TEXT NOT NULL DEFAULT 'holt-winters-v1',
          created_at TIMESTAMP NOT NULL DEFAULT NOW()
        )
      `);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS forecast_accuracy_sku_wh_date_uq ON forecast_accuracy_snapshots (sku, warehouse_id, snapshot_date)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS forecast_accuracy_sku_idx ON forecast_accuracy_snapshots (sku)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS forecast_accuracy_date_idx ON forecast_accuracy_snapshots (snapshot_date)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS inventory_balancing_suggestions (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          sku TEXT NOT NULL,
          from_warehouse_id VARCHAR NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
          to_warehouse_id VARCHAR NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
          suggested_quantity INTEGER NOT NULL,
          reason TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending',
          approved_transfer_id VARCHAR,
          notes TEXT,
          generated_at TIMESTAMP NOT NULL DEFAULT NOW(),
          decided_at TIMESTAMP,
          decided_by TEXT
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS inv_balancing_status_idx ON inventory_balancing_suggestions (status)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS inv_balancing_sku_idx ON inventory_balancing_suggestions (sku)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS inv_balancing_generated_idx ON inventory_balancing_suggestions (generated_at)`);

      // 4) Sirkulær FK warehouses.threepl_partner_id → threepl_partners.id
      //    og threepl_partners.default_warehouse_id → warehouses.id.
      await db.execute(sql`
        DO $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM information_schema.table_constraints
            WHERE table_name = 'warehouses'
              AND constraint_name = 'warehouses_threepl_partner_id_fk'
          ) THEN
            ALTER TABLE warehouses
              ADD CONSTRAINT warehouses_threepl_partner_id_fk
              FOREIGN KEY (threepl_partner_id) REFERENCES threepl_partners(id) ON DELETE SET NULL;
          END IF;
          IF NOT EXISTS (
            SELECT 1 FROM information_schema.table_constraints
            WHERE table_name = 'threepl_partners'
              AND constraint_name = 'threepl_partners_default_warehouse_id_fk'
          ) THEN
            ALTER TABLE threepl_partners
              ADD CONSTRAINT threepl_partners_default_warehouse_id_fk
              FOREIGN KEY (default_warehouse_id) REFERENCES warehouses(id) ON DELETE SET NULL;
          END IF;
        END$$;
      `);

      // 5) Utvid purchase_orders med supplier-FK + transport/toll-felter.
      await db.execute(sql`ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS supplier_id VARCHAR`);
      await db.execute(sql`ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS transport_mode TEXT`);
      await db.execute(sql`ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS etd TIMESTAMP`);
      await db.execute(sql`ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS eta TIMESTAMP`);
      await db.execute(sql`ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS incoterm TEXT`);
      await db.execute(sql`ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS customs_value_ore INTEGER`);
      await db.execute(sql`ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS customs_currency TEXT`);

      // CHECK-constraint for transport_mode (speiler TRANSPORT_MODES i schema).
      // NULL er fortsatt gyldig (legacy-PO-er + "ikke valgt" i UI).
      // Brukes både her og på suppliers.default_transport_modes-elementer.
      await db.execute(sql`
        DO $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM information_schema.table_constraints
            WHERE table_name = 'purchase_orders'
              AND constraint_name = 'purchase_orders_transport_mode_chk'
          ) THEN
            ALTER TABLE purchase_orders
              ADD CONSTRAINT purchase_orders_transport_mode_chk
              CHECK (transport_mode IS NULL OR transport_mode IN (
                'air_express', 'air_freight', 'sea_freight', 'truck_eu'
              ));
          END IF;
          IF NOT EXISTS (
            SELECT 1 FROM information_schema.table_constraints
            WHERE table_name = 'suppliers'
              AND constraint_name = 'suppliers_default_transport_modes_chk'
          ) THEN
            ALTER TABLE suppliers
              ADD CONSTRAINT suppliers_default_transport_modes_chk
              CHECK (
                default_transport_modes IS NULL
                OR default_transport_modes <@ ARRAY[
                  'air_express', 'air_freight', 'sea_freight', 'truck_eu'
                ]::text[]
              );
          END IF;
        END$$;
      `);

      await db.execute(sql`CREATE INDEX IF NOT EXISTS purchase_orders_supplier_idx ON purchase_orders (supplier_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS purchase_orders_eta_idx ON purchase_orders (eta)`);
      await db.execute(sql`
        DO $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM information_schema.table_constraints
            WHERE table_name = 'purchase_orders'
              AND constraint_name = 'purchase_orders_supplier_id_fk'
          ) THEN
            ALTER TABLE purchase_orders
              ADD CONSTRAINT purchase_orders_supplier_id_fk
              FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE SET NULL;
          END IF;
        END$$;
      `);

      // Task #1971 — Routed warehouse på ordre + shipment. Lar admin
      // overstyre og lar 3PL-pull filtrere på lager. Idempotent ALTER.
      await db.execute(sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS warehouse_id VARCHAR`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS orders_warehouse_idx ON orders (warehouse_id)`);
      await db.execute(sql`
        DO $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM information_schema.table_constraints
            WHERE table_name = 'orders'
              AND constraint_name = 'orders_warehouse_id_fk'
          ) THEN
            ALTER TABLE orders
              ADD CONSTRAINT orders_warehouse_id_fk
              FOREIGN KEY (warehouse_id) REFERENCES warehouses(id) ON DELETE SET NULL;
          END IF;
        END$$;
      `);
      await db.execute(sql`ALTER TABLE shipments ADD COLUMN IF NOT EXISTS warehouse_id VARCHAR`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS shipments_warehouse_idx ON shipments (warehouse_id)`);
      await db.execute(sql`
        DO $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM information_schema.table_constraints
            WHERE table_name = 'shipments'
              AND constraint_name = 'shipments_warehouse_id_fk'
          ) THEN
            ALTER TABLE shipments
              ADD CONSTRAINT shipments_warehouse_id_fk
              FOREIGN KEY (warehouse_id) REFERENCES warehouses(id) ON DELETE SET NULL;
          END IF;
        END$$;
      `);

      // 6) Per-SKU per-warehouse-innstillinger.
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS inventory_settings_per_sku_warehouse (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          sku TEXT NOT NULL,
          warehouse_id VARCHAR NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
          safety_stock INTEGER,
          reorder_point INTEGER,
          max_stock INTEGER,
          lead_time_days_override INTEGER,
          notes TEXT,
          created_at TIMESTAMP NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP NOT NULL DEFAULT NOW()
        )
      `);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS inv_settings_sku_wh_uq ON inventory_settings_per_sku_warehouse (sku, warehouse_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS inv_settings_warehouse_idx ON inventory_settings_per_sku_warehouse (warehouse_id)`);

      // -------------------------------------------------------------------
      // Task #1970 — Stykk-forecast per SKU per warehouse + ABC/XYZ.
      // -------------------------------------------------------------------
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS demand_forecasts (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          sku TEXT NOT NULL,
          warehouse_id VARCHAR REFERENCES warehouses(id) ON DELETE CASCADE,
          horizon_days INTEGER NOT NULL DEFAULT 90,
          generated_at TIMESTAMP NOT NULL DEFAULT NOW(),
          model_version TEXT NOT NULL DEFAULT 'holt-winters-v1',
          history_dates JSONB NOT NULL DEFAULT '[]'::jsonb,
          history_units JSONB NOT NULL DEFAULT '[]'::jsonb,
          forecast_dates JSONB NOT NULL DEFAULT '[]'::jsonb,
          forecast_p50 JSONB NOT NULL DEFAULT '[]'::jsonb,
          forecast_p90 JSONB NOT NULL DEFAULT '[]'::jsonb,
          total_30_p50 INTEGER NOT NULL DEFAULT 0,
          total_30_p90 INTEGER NOT NULL DEFAULT 0,
          total_60_p50 INTEGER NOT NULL DEFAULT 0,
          total_90_p50 INTEGER NOT NULL DEFAULT 0,
          total_90_p90 INTEGER NOT NULL DEFAULT 0,
          avg_daily_subscription_units INTEGER NOT NULL DEFAULT 0,
          avg_daily_one_time_units INTEGER NOT NULL DEFAULT 0
        )
      `);
      // UNIQUE-indeks må håndtere NULL i warehouse_id (global forecast).
      // Postgres regner NULL som distinkt i UNIQUE; vi løser det med to
      // partielle indekser så (sku, NULL, horizon) kun finnes én gang.
      await db.execute(sql`
        CREATE UNIQUE INDEX IF NOT EXISTS demand_forecasts_sku_wh_horizon_uq
          ON demand_forecasts (sku, warehouse_id, horizon_days)
          WHERE warehouse_id IS NOT NULL
      `);
      await db.execute(sql`
        CREATE UNIQUE INDEX IF NOT EXISTS demand_forecasts_sku_global_horizon_uq
          ON demand_forecasts (sku, horizon_days)
          WHERE warehouse_id IS NULL
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS demand_forecasts_sku_idx ON demand_forecasts (sku)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS demand_forecasts_wh_idx ON demand_forecasts (warehouse_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS demand_forecasts_generated_idx ON demand_forecasts (generated_at)`);

      // ABC/XYZ-klassifisering på product_inventory. Idempotent ALTER.
      // ABC: A=topp 80% av enhets-omsetning, B=neste 15%, C=siste 5%.
      // XYZ: X=stabil (CV<0.5), Y=middels (0.5-1.0), Z=erratisk (>1.0).
      await db.execute(sql`ALTER TABLE product_inventory ADD COLUMN IF NOT EXISTS abc_class TEXT`);
      await db.execute(sql`ALTER TABLE product_inventory ADD COLUMN IF NOT EXISTS xyz_class TEXT`);
      await db.execute(sql`ALTER TABLE product_inventory ADD COLUMN IF NOT EXISTS abc_xyz_classified_at TIMESTAMP`);
      await db.execute(sql`
        DO $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM information_schema.table_constraints
            WHERE table_name = 'product_inventory'
              AND constraint_name = 'product_inventory_abc_class_chk'
          ) THEN
            ALTER TABLE product_inventory
              ADD CONSTRAINT product_inventory_abc_class_chk
              CHECK (abc_class IS NULL OR abc_class IN ('A','B','C'));
          END IF;
          IF NOT EXISTS (
            SELECT 1 FROM information_schema.table_constraints
            WHERE table_name = 'product_inventory'
              AND constraint_name = 'product_inventory_xyz_class_chk'
          ) THEN
            ALTER TABLE product_inventory
              ADD CONSTRAINT product_inventory_xyz_class_chk
              CHECK (xyz_class IS NULL OR xyz_class IN ('X','Y','Z'));
          END IF;
        END$$;
      `);

      // -------------------------------------------------------------------
      // Task #1974 — Bundles B-1: FK til products, kind/valid_from/valid_to,
      // discount-modell, dynamic-komponenter, varianter, audit-logg.
      // Alle ALTER er idempotente; FK-er guards av DO-blokker.
      // -------------------------------------------------------------------

      // 1) Utvid bundles med produkt-FK + kampanje-/discount-felter.
      await db.execute(sql`ALTER TABLE bundles ADD COLUMN IF NOT EXISTS product_id VARCHAR`);
      await db.execute(sql`ALTER TABLE bundles ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'static'`);
      await db.execute(sql`ALTER TABLE bundles ADD COLUMN IF NOT EXISTS valid_from TIMESTAMP`);
      await db.execute(sql`ALTER TABLE bundles ADD COLUMN IF NOT EXISTS valid_to TIMESTAMP`);
      await db.execute(sql`ALTER TABLE bundles ADD COLUMN IF NOT EXISTS discount_kind TEXT`);
      await db.execute(sql`ALTER TABLE bundles ADD COLUMN IF NOT EXISTS discount_value INTEGER`);
      await db.execute(sql`ALTER TABLE bundles ADD COLUMN IF NOT EXISTS image_url TEXT`);
      await db.execute(sql`ALTER TABLE bundles ADD COLUMN IF NOT EXISTS pick_instructions TEXT`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS bundles_product_idx ON bundles (product_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS bundles_kind_idx ON bundles (kind)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS bundles_valid_from_idx ON bundles (valid_from)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS bundles_valid_to_idx ON bundles (valid_to)`);
      await db.execute(sql`
        DO $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM information_schema.table_constraints
            WHERE table_name = 'bundles'
              AND constraint_name = 'bundles_product_id_fk'
          ) THEN
            ALTER TABLE bundles
              ADD CONSTRAINT bundles_product_id_fk
              FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL;
          END IF;
          IF NOT EXISTS (
            SELECT 1 FROM information_schema.table_constraints
            WHERE table_name = 'bundles'
              AND constraint_name = 'bundles_kind_chk'
          ) THEN
            ALTER TABLE bundles
              ADD CONSTRAINT bundles_kind_chk
              CHECK (kind IN ('static', 'dynamic', 'seasonal', 'gift_set'));
          END IF;
          IF NOT EXISTS (
            SELECT 1 FROM information_schema.table_constraints
            WHERE table_name = 'bundles'
              AND constraint_name = 'bundles_discount_kind_chk'
          ) THEN
            ALTER TABLE bundles
              ADD CONSTRAINT bundles_discount_kind_chk
              CHECK (discount_kind IS NULL OR discount_kind IN (
                'fixed_total', 'percent_off_components', 'fixed_off_components', 'bxgy'
              ));
          END IF;
        END$$;
      `);

      // 2) Utvid bundle_components med produkt-FK + dynamic-felter.
      await db.execute(sql`ALTER TABLE bundle_components ADD COLUMN IF NOT EXISTS product_id VARCHAR`);
      await db.execute(sql`ALTER TABLE bundle_components ADD COLUMN IF NOT EXISTS is_optional BOOLEAN NOT NULL DEFAULT FALSE`);
      await db.execute(sql`ALTER TABLE bundle_components ADD COLUMN IF NOT EXISTS min_quantity INTEGER NOT NULL DEFAULT 1`);
      await db.execute(sql`ALTER TABLE bundle_components ADD COLUMN IF NOT EXISTS max_quantity INTEGER NOT NULL DEFAULT 1`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS bundle_components_product_idx ON bundle_components (product_id)`);
      // Task #1974 — FK ON DELETE RESTRICT (strengere enn bundles.product_id
      // som er SET NULL) — komponenten ER bundlens struktur, så vi nekter
      // sletting av produktet inntil bundlen er ryddet. Hvis en eldre
      // versjon av denne ensure-koden hadde lagt på SET NULL, dropper vi
      // den og re-skaper med RESTRICT.
      await db.execute(sql`
        DO $$
        BEGIN
          IF EXISTS (
            SELECT 1 FROM information_schema.referential_constraints
            WHERE constraint_name = 'bundle_components_product_id_fk'
              AND delete_rule <> 'RESTRICT'
          ) THEN
            ALTER TABLE bundle_components DROP CONSTRAINT bundle_components_product_id_fk;
          END IF;
          IF EXISTS (
            SELECT 1 FROM information_schema.referential_constraints
            WHERE constraint_name = 'bundle_components_product_id_products_id_fk'
              AND delete_rule <> 'RESTRICT'
          ) THEN
            ALTER TABLE bundle_components DROP CONSTRAINT bundle_components_product_id_products_id_fk;
          END IF;
          IF NOT EXISTS (
            SELECT 1 FROM information_schema.table_constraints
            WHERE table_name = 'bundle_components'
              AND constraint_name = 'bundle_components_product_id_fk'
          ) AND NOT EXISTS (
            SELECT 1 FROM information_schema.table_constraints
            WHERE table_name = 'bundle_components'
              AND constraint_name = 'bundle_components_product_id_products_id_fk'
          ) THEN
            ALTER TABLE bundle_components
              ADD CONSTRAINT bundle_components_product_id_fk
              FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT;
          END IF;
        END$$;
      `);

      // 3) bundle_variants — variant-valg per komponent (dynamic).
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS bundle_variants (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          bundle_component_id VARCHAR NOT NULL REFERENCES bundle_components(id) ON DELETE CASCADE,
          variant_sku TEXT NOT NULL,
          product_id VARCHAR REFERENCES products(id) ON DELETE SET NULL,
          label TEXT NOT NULL,
          price_adjustment_ore INTEGER,
          is_default BOOLEAN NOT NULL DEFAULT FALSE,
          sort_order INTEGER NOT NULL DEFAULT 0,
          created_at TIMESTAMP NOT NULL DEFAULT NOW()
        )
      `);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS bundle_variants_component_sku_uq ON bundle_variants (bundle_component_id, variant_sku)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS bundle_variants_component_idx ON bundle_variants (bundle_component_id)`);

      // Task #1977 — Bundle B-4: order_items utvides med kobling til bundle-
      // instans + variant-SKU så admin/refund/3PL kan ekspandere et bundle-
      // kjøp til komponenter, og slik at variant-valg per komponent
      // persisteres på linjen. Alle nullable for legacy backward-compat.
      await db.execute(sql`ALTER TABLE order_items ADD COLUMN IF NOT EXISTS parent_bundle_id VARCHAR`);
      await db.execute(sql`ALTER TABLE order_items ADD COLUMN IF NOT EXISTS bundle_instance_id TEXT`);
      await db.execute(sql`ALTER TABLE order_items ADD COLUMN IF NOT EXISTS bundle_component_id VARCHAR`);
      await db.execute(sql`ALTER TABLE order_items ADD COLUMN IF NOT EXISTS variant_sku TEXT`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS order_items_bundle_instance_idx ON order_items (bundle_instance_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS order_items_parent_bundle_idx ON order_items (parent_bundle_id)`);

      // Task #1977 — Bundle B-4: subscriptions.product_id peker på et
      // produkt (vanligvis bundle-produktet via `bundles.product_id`) så
      // renewal-flyten kan finne bundle-en og ekspandere komponenter.
      await db.execute(sql`ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS product_id VARCHAR`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS subscriptions_product_idx ON subscriptions (product_id)`);

      // 4) bundle_audit_log — sentral CRUD-historikk for bundles.
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS bundle_audit_log (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          bundle_id VARCHAR NOT NULL,
          bundle_sku TEXT,
          action TEXT NOT NULL,
          actor TEXT,
          diff JSONB NOT NULL DEFAULT '{}'::jsonb,
          notes TEXT,
          created_at TIMESTAMP NOT NULL DEFAULT NOW()
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS bundle_audit_log_bundle_idx ON bundle_audit_log (bundle_id, created_at)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS bundle_audit_log_action_idx ON bundle_audit_log (action)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS bundle_audit_log_created_idx ON bundle_audit_log (created_at)`);

      // Task #1974 — Hev `bundle_components.product_id` til NOT NULL etter
      // backfill. Vi gjør det betinget: kun når det IKKE finnes noen rader
      // med NULL `product_id` (legacy SKU-er som backfillen ikke fant noe
      // produkt for). Slik blir bootstrap-en idempotent og selvhelbredende
      // — så snart admin har ryddet orphan-radene (eller backfillen kjøres
      // på en ren DB) klikker constraint-en på, og videre inserts uten
      // FK-kobling avvises.
      await db.execute(sql`
        DO $$
        DECLARE
          orphan_count INTEGER;
          col_is_nullable TEXT;
        BEGIN
          SELECT is_nullable INTO col_is_nullable
          FROM information_schema.columns
          WHERE table_name = 'bundle_components' AND column_name = 'product_id';
          IF col_is_nullable = 'YES' THEN
            SELECT COUNT(*) INTO orphan_count FROM bundle_components WHERE product_id IS NULL;
            IF orphan_count = 0 THEN
              ALTER TABLE bundle_components ALTER COLUMN product_id SET NOT NULL;
            END IF;
          END IF;
        END$$;
      `);
      // Task #1972 — HS-koder pr. SKU + customs-entries pr. PO-mottak.
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS product_hs_codes (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          sku TEXT NOT NULL,
          hs_code TEXT NOT NULL,
          duty_rate_pct INTEGER NOT NULL DEFAULT 0,
          vat_rate_pct INTEGER NOT NULL DEFAULT 25,
          origin_country TEXT,
          unit_weight_grams INTEGER,
          notes TEXT,
          created_at TIMESTAMP NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP NOT NULL DEFAULT NOW()
        )
      `);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS product_hs_codes_sku_uq ON product_hs_codes (sku)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS product_hs_codes_hs_idx ON product_hs_codes (hs_code)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS customs_entries (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          purchase_order_id VARCHAR NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
          receipt_id VARCHAR NOT NULL REFERENCES po_receipts(id) ON DELETE CASCADE,
          customs_value_ore INTEGER NOT NULL,
          customs_currency TEXT NOT NULL DEFAULT 'NOK',
          duty_ore INTEGER NOT NULL DEFAULT 0,
          vat_ore INTEGER NOT NULL DEFAULT 0,
          hs_breakdown JSONB NOT NULL DEFAULT '[]'::jsonb,
          voucher_number TEXT,
          accounting_period_id VARCHAR,
          posted_at TIMESTAMP NOT NULL DEFAULT NOW(),
          created_at TIMESTAMP NOT NULL DEFAULT NOW()
        )
      `);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS customs_entries_receipt_uq ON customs_entries (receipt_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS customs_entries_po_idx ON customs_entries (purchase_order_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS customs_entries_voucher_idx ON customs_entries (voucher_number)`);

      logger.info(TAG, "inventory-ext tables ensured");
    } catch (err) {
      logger.error(TAG, "ensureInventoryExtTables failed", { err: err instanceof Error ? err.message : String(err) });
      ensurePromise = null;
      throw err;
    }
  })();
  return ensurePromise;
}
