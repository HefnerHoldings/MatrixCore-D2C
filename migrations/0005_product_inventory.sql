-- shared/schema/intelligence.ts :: productInventory
-- Stores per-SKU stock + threshold synced from WooCommerce so that
-- /api/admin/inventory/alerts can surface real "lite på lager" / "utløper"
-- warnings in the Nettbutikk-hub. Synced periodically by
-- processInventorySync in server/scheduler/ecommerce-jobs.ts.

CREATE TABLE IF NOT EXISTS "product_inventory" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "sku" text NOT NULL,
  "product_id" varchar,
  "woo_product_id" text,
  "product_name" text NOT NULL,
  "stock_quantity" integer DEFAULT 0 NOT NULL,
  "low_stock_threshold" integer DEFAULT 10 NOT NULL,
  "stock_status" text DEFAULT 'instock' NOT NULL,
  "manage_stock" boolean DEFAULT true NOT NULL,
  "expires_at" timestamp,
  "last_synced_at" timestamp DEFAULT now() NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "product_inventory_sku_unique" UNIQUE("sku")
);
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "product_inventory" ADD CONSTRAINT "product_inventory_product_id_products_id_fk"
    FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "product_inventory_sku_idx" ON "product_inventory" ("sku");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "product_inventory_product_idx" ON "product_inventory" ("product_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "product_inventory_stock_idx" ON "product_inventory" ("stock_quantity");
