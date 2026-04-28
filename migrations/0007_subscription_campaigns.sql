-- Task #194 — Sell internal subscriptions via landing-page forms.
--
-- Adds the subscription_campaigns surface so per-rule sales campaigns can be
-- linked to a plan + start phase + landing page(s), and so attribution flows
-- from the first order all the way through to renewal orders (used by
-- Kampanje-Hub to split first-order vs renewal contribution per campaign).
--
-- All statements are additive and idempotent so the migration is safe to run
-- against any prior state, including environments where ad-hoc ALTERs were
-- applied during local testing.

CREATE TABLE IF NOT EXISTS "subscription_campaigns" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "name" text NOT NULL,
  "slug" text NOT NULL UNIQUE,
  "description" text,
  "plan_id" varchar NOT NULL,
  "start_phase_id" varchar,
  "status" text NOT NULL DEFAULT 'active',
  "valid_from" timestamp,
  "valid_until" timestamp,
  "hero_title" text,
  "hero_subtitle" text,
  "display_price_text" text,
  "display_cycle_text" text,
  "terms_text" text,
  "cta_label" text,
  "utm_campaign" text,
  "notes" text,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "subscription_campaigns_slug_idx" ON "subscription_campaigns" ("slug");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "subscription_campaigns_plan_idx" ON "subscription_campaigns" ("plan_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "subscription_campaigns_status_idx" ON "subscription_campaigns" ("status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "subscription_campaigns_utm_idx" ON "subscription_campaigns" ("utm_campaign");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "subscription_campaign_pages" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "campaign_id" varchar NOT NULL,
  "page_path" text NOT NULL,
  "is_default" boolean DEFAULT false,
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "subscription_campaign_pages"
    ADD CONSTRAINT "subscription_campaign_pages_campaign_id_subscription_campaigns_id_fk"
    FOREIGN KEY ("campaign_id") REFERENCES "subscription_campaigns"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "subscription_campaign_pages_campaign_idx" ON "subscription_campaign_pages" ("campaign_id");
--> statement-breakpoint
-- Path lookup index. Intentionally NOT unique — lifecycle operations like
-- preparing a scheduled replacement alongside the currently-active campaign
-- require two rows on the same path. The "one active campaign per path"
-- invariant is enforced in application code in
-- server/storage/subscription-campaigns.ts (replaceCampaignPages).
DROP INDEX IF EXISTS "subscription_campaign_pages_path_uq";
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "subscription_campaign_pages_path_idx" ON "subscription_campaign_pages" ("page_path");
--> statement-breakpoint

-- Attribute first orders to the resolved campaign and inherit it on renewals.
ALTER TABLE "orders"           ADD COLUMN IF NOT EXISTS "subscription_campaign_id" varchar;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "orders_sub_campaign_idx" ON "orders" ("subscription_campaign_id");
--> statement-breakpoint

-- Subscription remembers both the originating campaign and the chosen start
-- phase so renewal pricing can re-pick the same phase progression.
ALTER TABLE "subscriptions"    ADD COLUMN IF NOT EXISTS "subscription_campaign_id" varchar;
--> statement-breakpoint
ALTER TABLE "subscriptions"    ADD COLUMN IF NOT EXISTS "start_phase_id" varchar;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "subscriptions_sub_campaign_idx" ON "subscriptions" ("subscription_campaign_id");
--> statement-breakpoint

-- Subscription engine v1 prerequisites (parent_order_id / source_kind /
-- subscription_id on orders) are required by the resolver path. They are
-- referenced from shared/schema/orders.ts but were missing from the
-- migration set, so include them here as additive IF NOT EXISTS columns so
-- the campaign flow runs against any environment.
ALTER TABLE "orders"           ADD COLUMN IF NOT EXISTS "parent_order_id" varchar;
--> statement-breakpoint
ALTER TABLE "orders"           ADD COLUMN IF NOT EXISTS "source_kind" text DEFAULT 'new';
--> statement-breakpoint
ALTER TABLE "orders"           ADD COLUMN IF NOT EXISTS "subscription_id" varchar;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "orders"
    ADD CONSTRAINT "orders_parent_order_id_orders_id_fk"
    FOREIGN KEY ("parent_order_id") REFERENCES "orders"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "orders_parent_idx" ON "orders" ("parent_order_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "orders_subscription_idx" ON "orders" ("subscription_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "orders_source_kind_idx" ON "orders" ("source_kind");
