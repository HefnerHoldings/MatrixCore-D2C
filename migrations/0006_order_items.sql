-- shared/schema/orders.ts :: orderItems
-- Per-line breakdown of an order. Required for accurate per-product analytics
-- (e.g. /api/analytics/top-products, /api/analytics/product-sales-trend) when
-- the catalog has more than one SKU. Snapshot fields (productName/productSlug
-- /sku) preserve the historical value even if the product is later renamed
-- or deleted. Without this table the "Salg per produkt" widget in Butikk-puls
-- crashes with a 500 ("relation \"order_items\" does not exist").

CREATE TABLE IF NOT EXISTS "order_items" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "order_id" varchar NOT NULL,
  "product_id" varchar,
  "product_name" text NOT NULL,
  "product_slug" text,
  "sku" text,
  "quantity" integer DEFAULT 1 NOT NULL,
  "unit_price" integer NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_id_orders_id_fk"
    FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "order_items_order_idx" ON "order_items" ("order_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "order_items_product_idx" ON "order_items" ("product_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "order_items_product_slug_idx" ON "order_items" ("product_slug");
