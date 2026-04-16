CREATE TABLE "content_experiments" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"type" text NOT NULL,
	"baseline_settings" jsonb NOT NULL,
	"experiment_settings" jsonb NOT NULL,
	"start_date" timestamp NOT NULL,
	"end_date" timestamp NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"baseline_metrics" jsonb,
	"experiment_metrics" jsonb,
	"ai_recommendation" text,
	"user_decision" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ad_demographic_performance" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"platform" text NOT NULL,
	"campaign_id" text,
	"campaign_name" text,
	"ad_id" text,
	"ad_name" text,
	"date" timestamp NOT NULL,
	"age_range" text DEFAULT 'all' NOT NULL,
	"gender" text DEFAULT 'all' NOT NULL,
	"region" text DEFAULT 'all' NOT NULL,
	"device" text DEFAULT 'all' NOT NULL,
	"placement" text DEFAULT 'all' NOT NULL,
	"impressions" integer DEFAULT 0,
	"clicks" integer DEFAULT 0,
	"conversions" integer DEFAULT 0,
	"spend" integer DEFAULT 0,
	"revenue" integer DEFAULT 0,
	"ctr" text DEFAULT '0',
	"cpa" integer DEFAULT 0,
	"roas" text DEFAULT '0',
	"synced_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "analysis_runs" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"type" text DEFAULT 'campaign' NOT NULL,
	"campaign_id" varchar,
	"product_slug" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"winning_patterns" jsonb DEFAULT '[]'::jsonb,
	"losing_patterns" jsonb DEFAULT '[]'::jsonb,
	"hook_performance" jsonb DEFAULT '{}'::jsonb,
	"cta_performance" jsonb DEFAULT '{}'::jsonb,
	"visual_pattern_performance" jsonb DEFAULT '{}'::jsonb,
	"next_test_recommendations" jsonb DEFAULT '[]'::jsonb,
	"summary" text,
	"variants_analyzed" integer DEFAULT 0,
	"playbook_updated" boolean DEFAULT false,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "campaign_pages" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" varchar,
	"page_type" text DEFAULT 'conversion_lp' NOT NULL,
	"title" text NOT NULL,
	"slug" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"sections" jsonb DEFAULT '[]'::jsonb,
	"seo_meta" jsonb,
	"angle" text,
	"tone" text,
	"product_profile_id" varchar,
	"message_match_score" real,
	"message_match_details" jsonb,
	"ab_variant_of" varchar,
	"ab_variant_label" text,
	"utm_source" text,
	"utm_medium" text,
	"utm_campaign" text,
	"utm_content" text,
	"conversion_checks" jsonb,
	"views" integer DEFAULT 0,
	"conversions" integer DEFAULT 0,
	"generation_input" jsonb,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"published_at" timestamp,
	CONSTRAINT "campaign_pages_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "campaign_reports" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"report_type" text DEFAULT 'weekly' NOT NULL,
	"period_start" timestamp NOT NULL,
	"period_end" timestamp NOT NULL,
	"summary" text,
	"top_variants" jsonb DEFAULT '[]'::jsonb,
	"bottom_variants" jsonb DEFAULT '[]'::jsonb,
	"demographic_insights" jsonb DEFAULT '[]'::jsonb,
	"landing_page_performance" jsonb DEFAULT '[]'::jsonb,
	"fatigue_alerts" jsonb DEFAULT '[]'::jsonb,
	"recommendations" jsonb DEFAULT '[]'::jsonb,
	"targeting_suggestions" jsonb DEFAULT '[]'::jsonb,
	"ai_generated_content" text,
	"campaign_id" varchar,
	"partner_id" varchar,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "creative_dna_tags" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"variant_id" varchar NOT NULL,
	"campaign_id" varchar NOT NULL,
	"hook" text,
	"trigger" text,
	"cta" text,
	"tone" text,
	"visual_pattern" text,
	"copy_framework" text,
	"angle_type" text,
	"audience_segment" text,
	"product_slug" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "learning_loop_playbooks" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_slug" text NOT NULL,
	"product_name" text NOT NULL,
	"winning_hooks" jsonb DEFAULT '[]'::jsonb,
	"winning_triggers" jsonb DEFAULT '[]'::jsonb,
	"winning_ctas" jsonb DEFAULT '[]'::jsonb,
	"winning_visual_patterns" jsonb DEFAULT '[]'::jsonb,
	"losing_patterns" jsonb DEFAULT '[]'::jsonb,
	"do_not_repeat" jsonb DEFAULT '[]'::jsonb,
	"best_performing_tone" text,
	"best_audience" text,
	"avg_winning_roas" real,
	"avg_winning_ctr" real,
	"total_analysis_runs" integer DEFAULT 0,
	"notes" text,
	"last_analysis_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "partner_variant_requests" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"partner_id" varchar NOT NULL,
	"campaign_id" varchar NOT NULL,
	"description" text NOT NULL,
	"status" text DEFAULT 'requested' NOT NULL,
	"admin_notes" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_visibility_snapshots" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"score" integer NOT NULL,
	"citation_rate" integer DEFAULT 0,
	"avg_position" real,
	"avg_share_of_voice" integer DEFAULT 0,
	"keywords_checked" integer DEFAULT 0,
	"keywords_cited" integer DEFAULT 0,
	"models_used" integer DEFAULT 0,
	"serp_avg_position" real,
	"visibility_gap" real,
	"competitor_data" jsonb,
	"image_search_data" jsonb,
	"serp_features_data" jsonb,
	"ai_summary" text,
	"week_number" integer,
	"period_start" timestamp NOT NULL,
	"period_end" timestamp NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "brand_mentions" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"url" text NOT NULL,
	"page_title" text,
	"snippet" text,
	"search_query" text,
	"brand_variant" text,
	"sentiment" text DEFAULT 'neutral',
	"domain" text,
	"is_own_site" boolean DEFAULT false,
	"checked_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "autopilot_config" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"schedule_day_of_week" integer DEFAULT 1 NOT NULL,
	"schedule_hour" integer DEFAULT 8 NOT NULL,
	"texts_per_run" integer DEFAULT 5 NOT NULL,
	"images_per_run" integer DEFAULT 3 NOT NULL,
	"videos_per_run" integer DEFAULT 1 NOT NULL,
	"landing_pages_per_run" integer DEFAULT 1 NOT NULL,
	"quality_gate_threshold" integer DEFAULT 60 NOT NULL,
	"target_product_slugs" jsonb DEFAULT '[]'::jsonb,
	"notify_on_complete" boolean DEFAULT true NOT NULL,
	"last_run_at" timestamp,
	"next_run_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "autopilot_review_items" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" varchar NOT NULL,
	"asset_type" text DEFAULT 'text' NOT NULL,
	"title" text NOT NULL,
	"preview_content" text,
	"image_url" text,
	"video_url" text,
	"landing_page_html" text,
	"quality_gate_score" integer DEFAULT 0,
	"quality_gate_passed" boolean DEFAULT false,
	"quality_gate_feedback" jsonb,
	"targeting_recommendation" jsonb,
	"creative_dna_snapshot" jsonb,
	"review_status" text DEFAULT 'pending' NOT NULL,
	"reviewed_by" varchar,
	"review_feedback" text,
	"reviewed_at" timestamp,
	"product_slug" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "autopilot_runs" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"triggered_by" text DEFAULT 'scheduler' NOT NULL,
	"texts_generated" integer DEFAULT 0,
	"images_generated" integer DEFAULT 0,
	"videos_generated" integer DEFAULT 0,
	"landing_pages_generated" integer DEFAULT 0,
	"quality_gate_pass_rate" real,
	"quality_gate_avg_score" real,
	"approved_count" integer DEFAULT 0,
	"rejected_count" integer DEFAULT 0,
	"pending_count" integer DEFAULT 0,
	"playbook_updated" boolean DEFAULT false,
	"analysis_run_id" varchar,
	"strategy_brief_summary" text,
	"segment_insights" jsonb DEFAULT '[]'::jsonb,
	"targeting_suggestions" jsonb DEFAULT '[]'::jsonb,
	"error" text,
	"duration_ms" integer,
	"started_at" timestamp DEFAULT now() NOT NULL,
	"completed_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "brand_gallery_assets" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_id" varchar,
	"category" text DEFAULT 'other' NOT NULL,
	"sub_category" text,
	"name" text NOT NULL,
	"url" text NOT NULL,
	"object_path" text,
	"mime_type" text,
	"file_size" integer,
	"width" integer,
	"height" integer,
	"tags" jsonb DEFAULT '[]'::jsonb,
	"metadata" jsonb,
	"sort_order" integer DEFAULT 0,
	"canonical_reference" boolean DEFAULT false,
	"canonical_angle" text,
	"duration" integer,
	"thumbnail_url" text,
	"format" text,
	"quality_score" real,
	"dominant_colors" jsonb DEFAULT '[]'::jsonb,
	"ai_analysis" jsonb,
	"approved" boolean DEFAULT false,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "brand_research_scans" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_id" varchar,
	"domain" text NOT NULL,
	"pages" jsonb DEFAULT '[]'::jsonb,
	"extracted_texts" jsonb DEFAULT '[]'::jsonb,
	"extracted_images" jsonb DEFAULT '[]'::jsonb,
	"brand_voice_analysis" jsonb,
	"status" text DEFAULT 'pending' NOT NULL,
	"error" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"completed_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "brand_rules" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"brandbook_id" varchar NOT NULL,
	"category" text NOT NULL,
	"rule_type" text NOT NULL,
	"value" jsonb NOT NULL,
	"priority" integer DEFAULT 0,
	"platform_exception" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "brandbooks" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_id" varchar,
	"name" text NOT NULL,
	"version" integer DEFAULT 1,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "creative_dna" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"variant_id" varchar,
	"hook" text,
	"trigger" text,
	"tone" text,
	"format_pattern" text,
	"cta_type" text,
	"funnel_stage" text,
	"platform" text,
	"visual_priority" text,
	"product_prominence_score" real,
	"education_vs_direct_score" real,
	"trust_vs_aspiration_score" real,
	"performance_data" jsonb,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "generation_attempts" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"group_id" text NOT NULL,
	"attempt_number" integer DEFAULT 1 NOT NULL,
	"engine_slug" text NOT NULL,
	"prompt" text NOT NULL,
	"content_type" text DEFAULT 'image' NOT NULL,
	"result_url" text,
	"quality_score" integer,
	"passed" text DEFAULT 'false' NOT NULL,
	"feedback" jsonb,
	"duration_ms" integer,
	"status" text DEFAULT 'pending' NOT NULL,
	"error" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "generation_engines" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"type" text DEFAULT 'image' NOT NULL,
	"provider" text NOT NULL,
	"model_id" text NOT NULL,
	"priority" integer DEFAULT 0,
	"cost_per_generation" real DEFAULT 0,
	"available" text DEFAULT 'active' NOT NULL,
	"capabilities" jsonb,
	"config" jsonb,
	"stats" jsonb,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "generation_engines_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "llm_runs" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"engine" text NOT NULL,
	"model" text NOT NULL,
	"input_tokens" integer DEFAULT 0,
	"output_tokens" integer DEFAULT 0,
	"duration_ms" integer DEFAULT 0,
	"status" text DEFAULT 'success' NOT NULL,
	"error" text,
	"metadata" jsonb,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "orchestration_runs" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pipeline_type" text NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"steps" jsonb DEFAULT '[]'::jsonb,
	"input_data" jsonb,
	"output_data" jsonb,
	"total_duration_ms" integer,
	"error" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"completed_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "product_playbooks" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_id" varchar NOT NULL,
	"winning_patterns" jsonb DEFAULT '[]'::jsonb,
	"losing_patterns" jsonb DEFAULT '[]'::jsonb,
	"hook_rankings" jsonb DEFAULT '[]'::jsonb,
	"tone_rankings" jsonb DEFAULT '[]'::jsonb,
	"platform_insights" jsonb,
	"last_updated_from" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "product_profiles" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_id" varchar NOT NULL,
	"summary" text,
	"usps" jsonb DEFAULT '[]'::jsonb,
	"allowed_claims" jsonb DEFAULT '[]'::jsonb,
	"forbidden_claims" jsonb DEFAULT '[]'::jsonb,
	"audiences" jsonb DEFAULT '[]'::jsonb,
	"objections" jsonb DEFAULT '[]'::jsonb,
	"purchase_drivers" jsonb DEFAULT '[]'::jsonb,
	"visual_priority_rule" text,
	"ingredients" jsonb,
	"price_info" jsonb,
	"version" integer DEFAULT 1,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "products" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"description" text,
	"economics_id" varchar,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "products_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "quality_gate_evaluations" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"generation_id" text,
	"engine_slug" text,
	"content_type" text DEFAULT 'image' NOT NULL,
	"prompt" text,
	"image_url" text,
	"overall_score" integer DEFAULT 0,
	"passed" text DEFAULT 'false' NOT NULL,
	"scores" jsonb,
	"feedback" jsonb,
	"product_reference_used" text,
	"perspective_match" text,
	"attempt_number" integer DEFAULT 1,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "strategy_briefs" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_id" varchar,
	"goal" text NOT NULL,
	"funnel_stage" text NOT NULL,
	"primary_hook" text,
	"secondary_hooks" jsonb DEFAULT '[]'::jsonb,
	"test_variables" jsonb DEFAULT '[]'::jsonb,
	"fixed_variables" jsonb DEFAULT '[]'::jsonb,
	"recommended_formats" jsonb DEFAULT '[]'::jsonb,
	"target_audience" text,
	"tone_directive" text,
	"brief_json" jsonb,
	"status" text DEFAULT 'draft' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "test_hypotheses" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"strategy_brief_id" varchar,
	"hypothesis" text NOT NULL,
	"variable" text NOT NULL,
	"expected_outcome" text,
	"actual_outcome" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"confidence_score" real,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "content_plan_items" ADD COLUMN "updated_at" timestamp DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "ad_campaigns" ADD COLUMN "article_id" varchar;--> statement-breakpoint
ALTER TABLE "ad_campaigns" ADD COLUMN "source" text DEFAULT 'manual';--> statement-breakpoint
ALTER TABLE "ad_campaigns" ADD COLUMN "suggested_angles" jsonb;--> statement-breakpoint
ALTER TABLE "ad_creative_variants" ADD COLUMN "partner_visible" boolean DEFAULT false;--> statement-breakpoint
ALTER TABLE "ai_citation_checks" ADD COLUMN "position" integer;--> statement-breakpoint
ALTER TABLE "ai_citation_checks" ADD COLUMN "response_type" text;--> statement-breakpoint
ALTER TABLE "ai_citation_checks" ADD COLUMN "model_name" text;--> statement-breakpoint
ALTER TABLE "ai_citation_checks" ADD COLUMN "response_text" text;--> statement-breakpoint
ALTER TABLE "ai_citation_checks" ADD COLUMN "serp_position" integer;--> statement-breakpoint
ALTER TABLE "product_reviews" ADD COLUMN "interview_interest" boolean DEFAULT false;--> statement-breakpoint
ALTER TABLE "product_reviews" ADD COLUMN "interview_phone" text;--> statement-breakpoint
ALTER TABLE "product_reviews" ADD COLUMN "interview_preferred_time" text;--> statement-breakpoint
ALTER TABLE "video_reviews" ADD COLUMN "interview_interest" boolean DEFAULT false;--> statement-breakpoint
ALTER TABLE "video_reviews" ADD COLUMN "interview_phone" text;--> statement-breakpoint
ALTER TABLE "video_reviews" ADD COLUMN "interview_preferred_time" text;--> statement-breakpoint
ALTER TABLE "brand_gallery_assets" ADD CONSTRAINT "brand_gallery_assets_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brand_research_scans" ADD CONSTRAINT "brand_research_scans_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brand_rules" ADD CONSTRAINT "brand_rules_brandbook_id_brandbooks_id_fk" FOREIGN KEY ("brandbook_id") REFERENCES "public"."brandbooks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brandbooks" ADD CONSTRAINT "brandbooks_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "creative_dna" ADD CONSTRAINT "creative_dna_variant_id_ad_creative_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."ad_creative_variants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_playbooks" ADD CONSTRAINT "product_playbooks_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_profiles" ADD CONSTRAINT "product_profiles_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_economics_id_product_economics_id_fk" FOREIGN KEY ("economics_id") REFERENCES "public"."product_economics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "strategy_briefs" ADD CONSTRAINT "strategy_briefs_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_hypotheses" ADD CONSTRAINT "test_hypotheses_strategy_brief_id_strategy_briefs_id_fk" FOREIGN KEY ("strategy_brief_id") REFERENCES "public"."strategy_briefs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "content_experiments_status_idx" ON "content_experiments" USING btree ("status");--> statement-breakpoint
CREATE INDEX "content_experiments_type_idx" ON "content_experiments" USING btree ("type");--> statement-breakpoint
CREATE INDEX "content_experiments_end_date_idx" ON "content_experiments" USING btree ("end_date");--> statement-breakpoint
CREATE INDEX "ad_demo_perf_platform_date_idx" ON "ad_demographic_performance" USING btree ("platform","date");--> statement-breakpoint
CREATE INDEX "ad_demo_perf_campaign_idx" ON "ad_demographic_performance" USING btree ("campaign_id","date");--> statement-breakpoint
CREATE INDEX "ad_demo_perf_ad_idx" ON "ad_demographic_performance" USING btree ("ad_id","date");--> statement-breakpoint
CREATE INDEX "ad_demo_perf_age_idx" ON "ad_demographic_performance" USING btree ("age_range");--> statement-breakpoint
CREATE INDEX "ad_demo_perf_gender_idx" ON "ad_demographic_performance" USING btree ("gender");--> statement-breakpoint
CREATE UNIQUE INDEX "ad_demo_perf_uniq" ON "ad_demographic_performance" USING btree ("platform","ad_id","date","age_range","gender","region","device","placement");--> statement-breakpoint
CREATE INDEX "analysis_runs_campaign_idx" ON "analysis_runs" USING btree ("campaign_id");--> statement-breakpoint
CREATE INDEX "analysis_runs_product_idx" ON "analysis_runs" USING btree ("product_slug");--> statement-breakpoint
CREATE INDEX "analysis_runs_status_idx" ON "analysis_runs" USING btree ("status");--> statement-breakpoint
CREATE INDEX "campaign_pages_campaign_idx" ON "campaign_pages" USING btree ("campaign_id");--> statement-breakpoint
CREATE INDEX "campaign_pages_slug_idx" ON "campaign_pages" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "campaign_pages_type_idx" ON "campaign_pages" USING btree ("page_type");--> statement-breakpoint
CREATE INDEX "campaign_pages_status_idx" ON "campaign_pages" USING btree ("status");--> statement-breakpoint
CREATE INDEX "campaign_pages_ab_variant_idx" ON "campaign_pages" USING btree ("ab_variant_of");--> statement-breakpoint
CREATE INDEX "campaign_reports_type_idx" ON "campaign_reports" USING btree ("report_type");--> statement-breakpoint
CREATE INDEX "campaign_reports_period_idx" ON "campaign_reports" USING btree ("period_start","period_end");--> statement-breakpoint
CREATE INDEX "campaign_reports_campaign_idx" ON "campaign_reports" USING btree ("campaign_id");--> statement-breakpoint
CREATE INDEX "campaign_reports_partner_idx" ON "campaign_reports" USING btree ("partner_id");--> statement-breakpoint
CREATE INDEX "creative_dna_tags_variant_idx" ON "creative_dna_tags" USING btree ("variant_id");--> statement-breakpoint
CREATE INDEX "creative_dna_tags_campaign_idx" ON "creative_dna_tags" USING btree ("campaign_id");--> statement-breakpoint
CREATE INDEX "creative_dna_tags_product_idx" ON "creative_dna_tags" USING btree ("product_slug");--> statement-breakpoint
CREATE UNIQUE INDEX "learning_loop_playbooks_slug_idx" ON "learning_loop_playbooks" USING btree ("product_slug");--> statement-breakpoint
CREATE INDEX "pvr_partner_idx" ON "partner_variant_requests" USING btree ("partner_id");--> statement-breakpoint
CREATE INDEX "pvr_campaign_idx" ON "partner_variant_requests" USING btree ("campaign_id");--> statement-breakpoint
CREATE INDEX "pvr_status_idx" ON "partner_variant_requests" USING btree ("status");--> statement-breakpoint
CREATE INDEX "ai_visibility_snapshots_created_idx" ON "ai_visibility_snapshots" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "ai_visibility_snapshots_week_idx" ON "ai_visibility_snapshots" USING btree ("week_number");--> statement-breakpoint
CREATE INDEX "brand_mentions_checked_idx" ON "brand_mentions" USING btree ("checked_at");--> statement-breakpoint
CREATE INDEX "brand_mentions_sentiment_idx" ON "brand_mentions" USING btree ("sentiment");--> statement-breakpoint
CREATE INDEX "brand_mentions_domain_idx" ON "brand_mentions" USING btree ("domain");--> statement-breakpoint
CREATE INDEX "autopilot_review_run_idx" ON "autopilot_review_items" USING btree ("run_id");--> statement-breakpoint
CREATE INDEX "autopilot_review_status_idx" ON "autopilot_review_items" USING btree ("review_status");--> statement-breakpoint
CREATE INDEX "autopilot_review_type_idx" ON "autopilot_review_items" USING btree ("asset_type");--> statement-breakpoint
CREATE INDEX "autopilot_review_product_idx" ON "autopilot_review_items" USING btree ("product_slug");--> statement-breakpoint
CREATE INDEX "autopilot_runs_status_idx" ON "autopilot_runs" USING btree ("status");--> statement-breakpoint
CREATE INDEX "autopilot_runs_started_idx" ON "autopilot_runs" USING btree ("started_at");--> statement-breakpoint
CREATE INDEX "brand_gallery_product_idx" ON "brand_gallery_assets" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "brand_gallery_category_idx" ON "brand_gallery_assets" USING btree ("category");--> statement-breakpoint
CREATE INDEX "brand_gallery_subcategory_idx" ON "brand_gallery_assets" USING btree ("sub_category");--> statement-breakpoint
CREATE INDEX "brand_gallery_canonical_idx" ON "brand_gallery_assets" USING btree ("canonical_reference");--> statement-breakpoint
CREATE INDEX "brand_gallery_approved_idx" ON "brand_gallery_assets" USING btree ("approved");--> statement-breakpoint
CREATE INDEX "brand_research_product_idx" ON "brand_research_scans" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "brand_research_status_idx" ON "brand_research_scans" USING btree ("status");--> statement-breakpoint
CREATE INDEX "brand_rules_brandbook_idx" ON "brand_rules" USING btree ("brandbook_id");--> statement-breakpoint
CREATE INDEX "brand_rules_category_idx" ON "brand_rules" USING btree ("category");--> statement-breakpoint
CREATE INDEX "brandbooks_product_idx" ON "brandbooks" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "creative_dna_variant_idx" ON "creative_dna" USING btree ("variant_id");--> statement-breakpoint
CREATE INDEX "creative_dna_hook_idx" ON "creative_dna" USING btree ("hook");--> statement-breakpoint
CREATE INDEX "creative_dna_platform_idx" ON "creative_dna" USING btree ("platform");--> statement-breakpoint
CREATE INDEX "creative_dna_funnel_idx" ON "creative_dna" USING btree ("funnel_stage");--> statement-breakpoint
CREATE INDEX "gen_attempts_group_idx" ON "generation_attempts" USING btree ("group_id");--> statement-breakpoint
CREATE INDEX "gen_attempts_engine_idx" ON "generation_attempts" USING btree ("engine_slug");--> statement-breakpoint
CREATE INDEX "gen_attempts_status_idx" ON "generation_attempts" USING btree ("status");--> statement-breakpoint
CREATE INDEX "gen_engines_slug_idx" ON "generation_engines" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "gen_engines_type_idx" ON "generation_engines" USING btree ("type");--> statement-breakpoint
CREATE INDEX "gen_engines_priority_idx" ON "generation_engines" USING btree ("priority");--> statement-breakpoint
CREATE INDEX "llm_runs_engine_idx" ON "llm_runs" USING btree ("engine");--> statement-breakpoint
CREATE INDEX "llm_runs_created_idx" ON "llm_runs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "orchestration_runs_pipeline_idx" ON "orchestration_runs" USING btree ("pipeline_type");--> statement-breakpoint
CREATE INDEX "orchestration_runs_status_idx" ON "orchestration_runs" USING btree ("status");--> statement-breakpoint
CREATE INDEX "orchestration_runs_created_idx" ON "orchestration_runs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "product_playbooks_product_idx" ON "product_playbooks" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "product_profiles_product_idx" ON "product_profiles" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "products_slug_idx" ON "products" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "qg_eval_generation_idx" ON "quality_gate_evaluations" USING btree ("generation_id");--> statement-breakpoint
CREATE INDEX "qg_eval_engine_idx" ON "quality_gate_evaluations" USING btree ("engine_slug");--> statement-breakpoint
CREATE INDEX "qg_eval_passed_idx" ON "quality_gate_evaluations" USING btree ("passed");--> statement-breakpoint
CREATE INDEX "strategy_briefs_product_idx" ON "strategy_briefs" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "strategy_briefs_status_idx" ON "strategy_briefs" USING btree ("status");--> statement-breakpoint
CREATE INDEX "test_hypotheses_brief_idx" ON "test_hypotheses" USING btree ("strategy_brief_id");--> statement-breakpoint
CREATE INDEX "test_hypotheses_status_idx" ON "test_hypotheses" USING btree ("status");--> statement-breakpoint
CREATE INDEX "ai_citation_model_idx" ON "ai_citation_checks" USING btree ("model_name");