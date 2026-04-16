CREATE TABLE "campaign_packs" (
	"id" varchar PRIMARY KEY NOT NULL,
	"brief" jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"progress" integer DEFAULT 0 NOT NULL,
	"status_message" text DEFAULT '' NOT NULL,
	"angles" jsonb DEFAULT '[]'::jsonb,
	"platform_copy" jsonb DEFAULT '[]'::jsonb,
	"main_image_url" text,
	"image_exports" jsonb DEFAULT '[]'::jsonb,
	"videos" jsonb DEFAULT '[]'::jsonb,
	"error" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"completed_at" timestamp
);
--> statement-breakpoint
CREATE INDEX "campaign_packs_status_idx" ON "campaign_packs" USING btree ("status");--> statement-breakpoint
CREATE INDEX "campaign_packs_created_idx" ON "campaign_packs" USING btree ("created_at");