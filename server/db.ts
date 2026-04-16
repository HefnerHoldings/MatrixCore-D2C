import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "@shared/schema";

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

pool.on('error', (err) => {
  console.error('[Database] Unexpected pool error:', err.message);
});

export const db = drizzle(pool, { schema });

export async function ensureSessionTable(): Promise<void> {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS "session" (
        "sid" varchar NOT NULL COLLATE "default",
        "sess" json NOT NULL,
        "expire" timestamp(6) NOT NULL,
        CONSTRAINT "session_pkey" PRIMARY KEY ("sid") NOT DEFERRABLE INITIALLY IMMEDIATE
      ) WITH (OIDS=FALSE);
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS "IDX_session_expire" ON "session" ("expire");
    `);
    console.log('[Database] Session table ready');
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[Database] Failed to ensure session table:', message);
  }
}

export async function ensureImageLogTable(): Promise<void> {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS "image_log" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        "article_id" varchar NOT NULL,
        "motif_category" text NOT NULL,
        "prompt" text NOT NULL,
        "method" text NOT NULL,
        "image_url" text,
        "ai_description" text,
        "image_type" text DEFAULT 'contextual',
        "composition" text,
        "lighting" text,
        "color_tone" text,
        "created_at" timestamp DEFAULT NOW() NOT NULL
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS "image_log_article_idx" ON "image_log" ("article_id");`);
    await pool.query(`CREATE INDEX IF NOT EXISTS "image_log_category_idx" ON "image_log" ("motif_category");`);
    await pool.query(`CREATE INDEX IF NOT EXISTS "image_log_created_idx" ON "image_log" ("created_at");`);
    await pool.query(`ALTER TABLE "image_log" ADD COLUMN IF NOT EXISTS "composition" text`);
    await pool.query(`ALTER TABLE "image_log" ADD COLUMN IF NOT EXISTS "lighting" text`);
    await pool.query(`ALTER TABLE "image_log" ADD COLUMN IF NOT EXISTS "color_tone" text`);
    console.log('[Database] Image log table ready');
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[Database] Failed to ensure image_log table:', message);
  }
}

export async function ensureArticlesDeletedAt(): Promise<void> {
  try {
    await pool.query(`ALTER TABLE "articles" ADD COLUMN IF NOT EXISTS "deleted_at" timestamp`);
    console.log('[Database] Articles deleted_at column ready');
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[Database] Failed to ensure articles deleted_at column:', message);
  }
}

export async function ensurePipelineSettingsColumns(): Promise<void> {
  try {
    await pool.query(`ALTER TABLE "pipeline_settings" ADD COLUMN IF NOT EXISTS "auto_approve_proposals" boolean DEFAULT false`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (!message.includes("does not exist")) {
      console.error('[Database] Failed to ensure pipeline_settings columns:', message);
    }
  }
}

export async function ensureTrackedKeywordsTable(): Promise<void> {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS "tracked_keywords" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        "keyword" text NOT NULL,
        "country" text DEFAULT 'NOR',
        "source" text DEFAULT 'manual',
        "article_id" varchar,
        "is_active" boolean DEFAULT true,
        "position" integer,
        "previous_position" integer,
        "clicks" integer DEFAULT 0,
        "impressions" integer DEFAULT 0,
        "ctr" real,
        "last_checked_at" timestamp,
        "position_history" jsonb,
        "serp_snapshot" jsonb,
        "created_at" timestamp DEFAULT NOW() NOT NULL
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS "tracked_keywords_keyword_idx" ON "tracked_keywords" ("keyword");`);
    await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS "tracked_keywords_keyword_country_active_idx" ON "tracked_keywords" ("keyword", "country") WHERE "is_active" = true;`);
    await pool.query(`CREATE INDEX IF NOT EXISTS "tracked_keywords_article_idx" ON "tracked_keywords" ("article_id");`);
    await pool.query(`CREATE INDEX IF NOT EXISTS "tracked_keywords_active_idx" ON "tracked_keywords" ("is_active");`);
    await pool.query(`ALTER TABLE "tracked_keywords" ADD COLUMN IF NOT EXISTS "serp_snapshot" jsonb`);
    await pool.query(`ALTER TABLE "keyword_rankings" ADD COLUMN IF NOT EXISTS "serp_snapshot" jsonb`);
    console.log('[Database] Tracked keywords table ready');
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[Database] Failed to ensure tracked_keywords table:', message);
  }
}

export async function ensurePortalTables(): Promise<void> {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS "portal_users" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        "email" text NOT NULL UNIQUE,
        "password_hash" text NOT NULL,
        "name" text NOT NULL,
        "active" boolean NOT NULL DEFAULT true,
        "last_login_at" timestamp,
        "created_at" timestamp NOT NULL DEFAULT now()
      );
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS "portal_user_modules" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        "user_id" varchar NOT NULL REFERENCES "portal_users"("id") ON DELETE CASCADE,
        "module" text NOT NULL,
        "campaign_id" varchar REFERENCES "ad_campaigns"("id")
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS "portal_user_modules_user_idx" ON "portal_user_modules" ("user_id");`);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS "portal_alerts" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        "user_id" varchar NOT NULL REFERENCES "portal_users"("id") ON DELETE CASCADE,
        "campaign_id" varchar REFERENCES "ad_campaigns"("id"),
        "kpi_type" text NOT NULL,
        "operator" text NOT NULL,
        "threshold" real NOT NULL,
        "alert_level" text NOT NULL DEFAULT 'info',
        "active" boolean NOT NULL DEFAULT true,
        "created_at" timestamp NOT NULL DEFAULT now()
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS "portal_alerts_user_idx" ON "portal_alerts" ("user_id");`);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS "alert_events" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        "alert_id" varchar NOT NULL REFERENCES "portal_alerts"("id") ON DELETE CASCADE,
        "user_id" varchar NOT NULL REFERENCES "portal_users"("id") ON DELETE CASCADE,
        "campaign_id" varchar,
        "kpi_type" text NOT NULL,
        "actual_value" real NOT NULL,
        "threshold" real NOT NULL,
        "operator" text NOT NULL,
        "alert_level" text NOT NULL,
        "read" boolean NOT NULL DEFAULT false,
        "created_at" timestamp NOT NULL DEFAULT now()
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS "alert_events_user_idx" ON "alert_events" ("user_id");`);
    await pool.query(`CREATE INDEX IF NOT EXISTS "alert_events_read_idx" ON "alert_events" ("read");`);
    await pool.query(`CREATE INDEX IF NOT EXISTS "alert_events_created_idx" ON "alert_events" ("created_at");`);

    console.log('[Database] Portal tables ready');
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[Database] Failed to ensure portal tables:', message);
  }
}

export async function ensurePartnersTable(): Promise<void> {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS "partners" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        "name" text NOT NULL,
        "email" text NOT NULL UNIQUE,
        "password_hash" text NOT NULL,
        "utm_sources" text[] NOT NULL DEFAULT '{}',
        "campaign_ids" text[] DEFAULT '{}',
        "is_active" boolean NOT NULL DEFAULT true,
        "created_at" timestamp NOT NULL DEFAULT now()
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS "partners_email_idx" ON "partners" ("email");`);
    await pool.query(`CREATE INDEX IF NOT EXISTS "partners_active_idx" ON "partners" ("is_active");`);
    await pool.query(`ALTER TABLE "partners" ADD COLUMN IF NOT EXISTS "campaign_access" jsonb DEFAULT '[]'::jsonb`);
    console.log('[Database] Partners table ready');
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[Database] Failed to ensure partners table:', message);
  }
}

export async function ensureCreativeStudioTables(): Promise<void> {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS "creative_projects" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        "name" text NOT NULL,
        "brief" jsonb,
        "status" text NOT NULL DEFAULT 'draft',
        "created_at" timestamp NOT NULL DEFAULT now()
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS "creative_projects_status_idx" ON "creative_projects" ("status");`);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS "creative_assets" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        "project_id" varchar,
        "type" text NOT NULL DEFAULT 'image',
        "platform" text,
        "format" text,
        "dimensions" jsonb,
        "file_url" text,
        "file_path" text,
        "metadata" jsonb,
        "created_at" timestamp NOT NULL DEFAULT now()
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS "creative_assets_project_idx" ON "creative_assets" ("project_id");`);
    await pool.query(`CREATE INDEX IF NOT EXISTS "creative_assets_type_idx" ON "creative_assets" ("type");`);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS "product_reference_images" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        "name" text NOT NULL,
        "angle" text,
        "original_url" text,
        "transparent_url" text,
        "width" integer,
        "height" integer,
        "created_at" timestamp NOT NULL DEFAULT now()
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS "product_ref_images_angle_idx" ON "product_reference_images" ("angle");`);

    console.log('[Database] Creative studio tables ready');
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[Database] Failed to ensure creative studio tables:', message);
  }
}

export async function ensureAdminNotificationsTable(): Promise<void> {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS "admin_notifications" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        "type" text NOT NULL,
        "title" text NOT NULL,
        "message" text NOT NULL,
        "link" text,
        "is_read" boolean NOT NULL DEFAULT false,
        "created_at" timestamp NOT NULL DEFAULT now()
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS "admin_notif_read_idx" ON "admin_notifications" ("is_read");`);
    await pool.query(`CREATE INDEX IF NOT EXISTS "admin_notif_created_idx" ON "admin_notifications" ("created_at");`);
    await pool.query(`CREATE INDEX IF NOT EXISTS "admin_notif_type_idx" ON "admin_notifications" ("type");`);
    console.log('[Database] Admin notifications table ready');
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[Database] Failed to ensure admin notifications table:', message);
  }
}

export async function ensureContentPlanItemsUpdatedAt(): Promise<void> {
  try {
    await pool.query(`ALTER TABLE "content_plan_items" ADD COLUMN IF NOT EXISTS "updated_at" timestamp NOT NULL DEFAULT now()`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (!message.includes('already exists')) {
      console.error('[Database] Failed to ensure content_plan_items updated_at:', message);
    }
  }
}

export async function ensureJobQueueTable(): Promise<void> {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS "job_queue" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        "type" text NOT NULL,
        "status" text NOT NULL DEFAULT 'pending',
        "payload" jsonb,
        "result" jsonb,
        "error" text,
        "created_at" timestamp NOT NULL DEFAULT now(),
        "updated_at" timestamp NOT NULL DEFAULT now()
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS "job_queue_status_idx" ON "job_queue" ("status");`);
    await pool.query(`CREATE INDEX IF NOT EXISTS "job_queue_type_idx" ON "job_queue" ("type");`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[Database] Failed to ensure job_queue table:', message);
  }
}

export async function ensureIntelligenceTables(): Promise<void> {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS "products" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        "name" text NOT NULL,
        "slug" text NOT NULL UNIQUE,
        "description" text,
        "economics_id" varchar REFERENCES "product_economics"("id"),
        "status" text NOT NULL DEFAULT 'active',
        "created_at" timestamp DEFAULT NOW() NOT NULL,
        "updated_at" timestamp DEFAULT NOW() NOT NULL
      );
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS "product_profiles" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        "product_id" varchar NOT NULL REFERENCES "products"("id"),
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
        "created_at" timestamp DEFAULT NOW() NOT NULL,
        "updated_at" timestamp DEFAULT NOW() NOT NULL
      );
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS "brandbooks" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        "product_id" varchar REFERENCES "products"("id"),
        "name" text NOT NULL,
        "version" integer DEFAULT 1,
        "created_at" timestamp DEFAULT NOW() NOT NULL,
        "updated_at" timestamp DEFAULT NOW() NOT NULL
      );
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS "brand_rules" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        "brandbook_id" varchar NOT NULL REFERENCES "brandbooks"("id"),
        "category" text NOT NULL,
        "rule_type" text NOT NULL,
        "value" jsonb NOT NULL,
        "priority" integer DEFAULT 0,
        "platform_exception" text,
        "created_at" timestamp DEFAULT NOW() NOT NULL
      );
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS "creative_dna" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        "variant_id" varchar REFERENCES "ad_creative_variants"("id"),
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
        "created_at" timestamp DEFAULT NOW() NOT NULL,
        "updated_at" timestamp DEFAULT NOW() NOT NULL
      );
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS "product_playbooks" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        "product_id" varchar NOT NULL REFERENCES "products"("id"),
        "winning_patterns" jsonb DEFAULT '[]'::jsonb,
        "losing_patterns" jsonb DEFAULT '[]'::jsonb,
        "hook_rankings" jsonb DEFAULT '[]'::jsonb,
        "tone_rankings" jsonb DEFAULT '[]'::jsonb,
        "platform_insights" jsonb,
        "last_updated_from" text,
        "created_at" timestamp DEFAULT NOW() NOT NULL,
        "updated_at" timestamp DEFAULT NOW() NOT NULL
      );
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS "strategy_briefs" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        "product_id" varchar REFERENCES "products"("id"),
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
        "status" text NOT NULL DEFAULT 'draft',
        "created_at" timestamp DEFAULT NOW() NOT NULL,
        "updated_at" timestamp DEFAULT NOW() NOT NULL
      );
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS "test_hypotheses" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        "strategy_brief_id" varchar REFERENCES "strategy_briefs"("id"),
        "hypothesis" text NOT NULL,
        "variable" text NOT NULL,
        "expected_outcome" text,
        "actual_outcome" text,
        "status" text NOT NULL DEFAULT 'pending',
        "confidence_score" real,
        "created_at" timestamp DEFAULT NOW() NOT NULL,
        "updated_at" timestamp DEFAULT NOW() NOT NULL
      );
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS "llm_runs" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        "engine" text NOT NULL,
        "model" text NOT NULL,
        "input_tokens" integer DEFAULT 0,
        "output_tokens" integer DEFAULT 0,
        "duration_ms" integer DEFAULT 0,
        "status" text NOT NULL DEFAULT 'success',
        "error" text,
        "metadata" jsonb,
        "created_at" timestamp DEFAULT NOW() NOT NULL
      );
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS "orchestration_runs" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        "pipeline_type" text NOT NULL,
        "status" text NOT NULL DEFAULT 'running',
        "steps" jsonb DEFAULT '[]'::jsonb,
        "input_data" jsonb,
        "output_data" jsonb,
        "total_duration_ms" integer,
        "error" text,
        "created_at" timestamp DEFAULT NOW() NOT NULL,
        "completed_at" timestamp
      );
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS "brand_gallery_assets" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        "product_id" varchar REFERENCES "products"("id"),
        "category" text NOT NULL DEFAULT 'other',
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
        "created_at" timestamp DEFAULT NOW() NOT NULL
      );
    `);
    await pool.query(`ALTER TABLE "brand_gallery_assets" ADD COLUMN IF NOT EXISTS "sub_category" text`);
    await pool.query(`ALTER TABLE "brand_gallery_assets" ADD COLUMN IF NOT EXISTS "canonical_reference" boolean DEFAULT false`);
    await pool.query(`ALTER TABLE "brand_gallery_assets" ADD COLUMN IF NOT EXISTS "canonical_angle" text`);
    await pool.query(`ALTER TABLE "brand_gallery_assets" ADD COLUMN IF NOT EXISTS "duration" integer`);
    await pool.query(`ALTER TABLE "brand_gallery_assets" ADD COLUMN IF NOT EXISTS "thumbnail_url" text`);
    await pool.query(`ALTER TABLE "brand_gallery_assets" ADD COLUMN IF NOT EXISTS "format" text`);
    await pool.query(`ALTER TABLE "brand_gallery_assets" ADD COLUMN IF NOT EXISTS "quality_score" real`);
    await pool.query(`ALTER TABLE "brand_gallery_assets" ADD COLUMN IF NOT EXISTS "dominant_colors" jsonb DEFAULT '[]'::jsonb`);
    await pool.query(`ALTER TABLE "brand_gallery_assets" ADD COLUMN IF NOT EXISTS "ai_analysis" jsonb`);
    await pool.query(`ALTER TABLE "brand_gallery_assets" ADD COLUMN IF NOT EXISTS "approved" boolean DEFAULT false`);
    await pool.query(`CREATE INDEX IF NOT EXISTS "brand_gallery_subcategory_idx" ON "brand_gallery_assets" ("sub_category")`);
    await pool.query(`CREATE INDEX IF NOT EXISTS "brand_gallery_canonical_idx" ON "brand_gallery_assets" ("canonical_reference")`);
    await pool.query(`CREATE INDEX IF NOT EXISTS "brand_gallery_approved_idx" ON "brand_gallery_assets" ("approved")`);
    console.log('[Database] Intelligence tables ready');
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[Database] Failed to ensure intelligence tables:', message);
  }
}

export async function ensureGenerationEngineTables(): Promise<void> {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS "generation_engines" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        "name" text NOT NULL,
        "slug" text NOT NULL UNIQUE,
        "type" text NOT NULL DEFAULT 'image',
        "provider" text NOT NULL,
        "model_id" text NOT NULL,
        "priority" integer DEFAULT 0,
        "cost_per_generation" real DEFAULT 0,
        "available" text NOT NULL DEFAULT 'active',
        "capabilities" jsonb,
        "config" jsonb,
        "stats" jsonb,
        "created_at" timestamp DEFAULT NOW() NOT NULL,
        "updated_at" timestamp DEFAULT NOW() NOT NULL
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS "gen_engines_slug_idx" ON "generation_engines" ("slug");`);
    await pool.query(`CREATE INDEX IF NOT EXISTS "gen_engines_type_idx" ON "generation_engines" ("type");`);
    await pool.query(`CREATE INDEX IF NOT EXISTS "gen_engines_priority_idx" ON "generation_engines" ("priority");`);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS "quality_gate_evaluations" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        "generation_id" text,
        "engine_slug" text,
        "content_type" text NOT NULL DEFAULT 'image',
        "prompt" text,
        "image_url" text,
        "overall_score" integer DEFAULT 0,
        "passed" text NOT NULL DEFAULT 'false',
        "scores" jsonb,
        "feedback" jsonb,
        "product_reference_used" text,
        "perspective_match" text,
        "attempt_number" integer DEFAULT 1,
        "created_at" timestamp DEFAULT NOW() NOT NULL
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS "qg_eval_generation_idx" ON "quality_gate_evaluations" ("generation_id");`);
    await pool.query(`CREATE INDEX IF NOT EXISTS "qg_eval_engine_idx" ON "quality_gate_evaluations" ("engine_slug");`);
    await pool.query(`CREATE INDEX IF NOT EXISTS "qg_eval_passed_idx" ON "quality_gate_evaluations" ("passed");`);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS "generation_attempts" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        "group_id" text NOT NULL,
        "attempt_number" integer NOT NULL DEFAULT 1,
        "engine_slug" text NOT NULL,
        "prompt" text NOT NULL,
        "content_type" text NOT NULL DEFAULT 'image',
        "result_url" text,
        "quality_score" integer,
        "passed" text NOT NULL DEFAULT 'false',
        "feedback" jsonb,
        "duration_ms" integer,
        "status" text NOT NULL DEFAULT 'pending',
        "error" text,
        "created_at" timestamp DEFAULT NOW() NOT NULL
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS "gen_attempts_group_idx" ON "generation_attempts" ("group_id");`);
    await pool.query(`CREATE INDEX IF NOT EXISTS "gen_attempts_engine_idx" ON "generation_attempts" ("engine_slug");`);
    await pool.query(`CREATE INDEX IF NOT EXISTS "gen_attempts_status_idx" ON "generation_attempts" ("status");`);

    const bgaCheck = await pool.query(`SELECT to_regclass('brand_gallery_assets') AS exists`);
    if (bgaCheck.rows[0]?.exists) {
      await pool.query(`ALTER TABLE "brand_gallery_assets" ADD COLUMN IF NOT EXISTS "is_canonical_reference" text DEFAULT 'false'`);
      await pool.query(`ALTER TABLE "brand_gallery_assets" ADD COLUMN IF NOT EXISTS "reference_angle" text`);
      await pool.query(`ALTER TABLE "brand_gallery_assets" ADD COLUMN IF NOT EXISTS "reference_type" text`);
    }

    console.log('[Database] Generation engine tables ready');
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[Database] Failed to ensure generation engine tables:', message);
  }
}

export async function ensureAutopilotConfigColumns(): Promise<void> {
  try {
    await pool.query(`ALTER TABLE "autopilot_config" ADD COLUMN IF NOT EXISTS "texts_per_run" integer NOT NULL DEFAULT 5`);
    await pool.query(`ALTER TABLE "autopilot_config" ADD COLUMN IF NOT EXISTS "images_per_run" integer NOT NULL DEFAULT 3`);
    await pool.query(`ALTER TABLE "autopilot_config" ADD COLUMN IF NOT EXISTS "videos_per_run" integer NOT NULL DEFAULT 1`);
    await pool.query(`ALTER TABLE "autopilot_config" ADD COLUMN IF NOT EXISTS "landing_pages_per_run" integer NOT NULL DEFAULT 1`);
    await pool.query(`ALTER TABLE "autopilot_config" ADD COLUMN IF NOT EXISTS "quality_gate_threshold" integer NOT NULL DEFAULT 60`);
    await pool.query(`ALTER TABLE "autopilot_config" ADD COLUMN IF NOT EXISTS "target_product_slugs" jsonb DEFAULT '[]'::jsonb`);
    await pool.query(`ALTER TABLE "autopilot_config" ADD COLUMN IF NOT EXISTS "notify_on_complete" boolean NOT NULL DEFAULT true`);
    await pool.query(`ALTER TABLE "autopilot_config" ADD COLUMN IF NOT EXISTS "last_run_at" timestamp`);
    await pool.query(`ALTER TABLE "autopilot_config" ADD COLUMN IF NOT EXISTS "next_run_at" timestamp`);
    console.log('[Database] Autopilot config columns ready');
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[Database] Failed to ensure autopilot config columns:', message);
  }
}

export async function ensureAutopilotRunsTable(): Promise<void> {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS "autopilot_runs" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        "status" text NOT NULL DEFAULT 'running',
        "triggered_by" text NOT NULL DEFAULT 'scheduler',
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
        "started_at" timestamp NOT NULL DEFAULT now(),
        "completed_at" timestamp
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS "autopilot_runs_status_idx" ON "autopilot_runs" ("status");`);
    await pool.query(`CREATE INDEX IF NOT EXISTS "autopilot_runs_started_idx" ON "autopilot_runs" ("started_at");`);
    console.log('[Database] Autopilot runs table ready');
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[Database] Failed to ensure autopilot runs table:', message);
  }
}

export async function ensureGoogleIndexingLogTable(): Promise<void> {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS "google_indexing_log" (
        "id" serial PRIMARY KEY,
        "url" text NOT NULL,
        "type" text NOT NULL,
        "success" boolean NOT NULL,
        "status_code" integer,
        "error" text,
        "created_at" timestamp NOT NULL DEFAULT now()
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS "gidx_log_created_idx" ON "google_indexing_log" ("created_at" DESC);`);
    console.log('[Database] Google indexing log table ready');
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[Database] Failed to ensure google indexing log table:', message);
  }
}

export async function ensureContentExperimentsTable(): Promise<void> {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS "content_experiments" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        "name" text NOT NULL,
        "type" text NOT NULL,
        "baseline_settings" jsonb NOT NULL DEFAULT '{}',
        "experiment_settings" jsonb NOT NULL DEFAULT '{}',
        "start_date" timestamp NOT NULL,
        "end_date" timestamp NOT NULL,
        "status" text NOT NULL DEFAULT 'active',
        "baseline_metrics" jsonb,
        "experiment_metrics" jsonb,
        "ai_recommendation" text,
        "user_decision" text,
        "created_at" timestamp NOT NULL DEFAULT now(),
        "updated_at" timestamp NOT NULL DEFAULT now()
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS "content_experiments_status_idx" ON "content_experiments" ("status");`);
    await pool.query(`CREATE INDEX IF NOT EXISTS "content_experiments_type_idx" ON "content_experiments" ("type");`);
    await pool.query(`CREATE INDEX IF NOT EXISTS "content_experiments_end_date_idx" ON "content_experiments" ("end_date");`);
    console.log('[Database] Content experiments table ready');
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[Database] Failed to ensure content experiments table:', message);
  }

  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS "ai_visibility_snapshots" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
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
        "ai_summary" text,
        "week_number" integer,
        "period_start" timestamp NOT NULL,
        "period_end" timestamp NOT NULL,
        "created_at" timestamp NOT NULL DEFAULT now()
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS "ai_visibility_snapshots_created_idx" ON "ai_visibility_snapshots" ("created_at");`);
    await pool.query(`CREATE INDEX IF NOT EXISTS "ai_visibility_snapshots_week_idx" ON "ai_visibility_snapshots" ("week_number");`);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS "brand_mentions" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        "url" text NOT NULL,
        "page_title" text,
        "snippet" text,
        "search_query" text,
        "brand_variant" text,
        "sentiment" text DEFAULT 'neutral',
        "domain" text,
        "is_own_site" boolean DEFAULT false,
        "checked_at" timestamp NOT NULL DEFAULT now()
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS "brand_mentions_checked_idx" ON "brand_mentions" ("checked_at");`);
    await pool.query(`CREATE INDEX IF NOT EXISTS "brand_mentions_sentiment_idx" ON "brand_mentions" ("sentiment");`);
    await pool.query(`CREATE INDEX IF NOT EXISTS "brand_mentions_domain_idx" ON "brand_mentions" ("domain");`);

    await pool.query(`ALTER TABLE "ai_visibility_snapshots" ADD COLUMN IF NOT EXISTS "serp_features_data" jsonb;`);

    await pool.query(`ALTER TABLE "ai_citation_checks" ADD COLUMN IF NOT EXISTS "position" integer;`);
    await pool.query(`ALTER TABLE "ai_citation_checks" ADD COLUMN IF NOT EXISTS "response_type" text;`);
    await pool.query(`ALTER TABLE "ai_citation_checks" ADD COLUMN IF NOT EXISTS "model_name" text;`);
    await pool.query(`ALTER TABLE "ai_citation_checks" ADD COLUMN IF NOT EXISTS "response_text" text;`);
    await pool.query(`ALTER TABLE "ai_citation_checks" ADD COLUMN IF NOT EXISTS "serp_position" integer;`);
    await pool.query(`CREATE INDEX IF NOT EXISTS "ai_citation_model_idx" ON "ai_citation_checks" ("model_name");`);

    console.log('[Database] AI visibility tables ready');
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[Database] Failed to ensure AI visibility tables:', message);
  }
}

export async function ensureCampaignPacksTable(): Promise<void> {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS "campaign_packs" (
        "id" varchar PRIMARY KEY,
        "brief" jsonb NOT NULL,
        "status" text NOT NULL DEFAULT 'pending',
        "progress" integer NOT NULL DEFAULT 0,
        "status_message" text NOT NULL DEFAULT '',
        "angles" jsonb DEFAULT '[]'::jsonb,
        "platform_copy" jsonb DEFAULT '[]'::jsonb,
        "main_image_url" text,
        "image_exports" jsonb DEFAULT '[]'::jsonb,
        "videos" jsonb DEFAULT '[]'::jsonb,
        "error" text,
        "created_at" timestamp DEFAULT NOW() NOT NULL,
        "completed_at" timestamp
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS "campaign_packs_status_idx" ON "campaign_packs" ("status");`);
    await pool.query(`CREATE INDEX IF NOT EXISTS "campaign_packs_created_idx" ON "campaign_packs" ("created_at");`);
    console.log('[Database] Campaign packs table ready');
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[Database] Failed to ensure campaign packs table:', message);
  }
}

export async function ensurePartnerCreativePortalTables(): Promise<void> {
  try {
    await pool.query(`ALTER TABLE "ad_creative_variants" ADD COLUMN IF NOT EXISTS "partner_visible" boolean DEFAULT false`);
    await pool.query(`ALTER TABLE "ad_creative_variants" ADD COLUMN IF NOT EXISTS "logo_url" text`);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS "partner_variant_requests" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        "partner_id" varchar NOT NULL,
        "campaign_id" varchar NOT NULL,
        "description" text NOT NULL,
        "status" text NOT NULL DEFAULT 'requested',
        "admin_notes" text,
        "created_at" timestamp NOT NULL DEFAULT now(),
        "updated_at" timestamp NOT NULL DEFAULT now()
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS "pvr_partner_idx" ON "partner_variant_requests" ("partner_id");`);
    await pool.query(`CREATE INDEX IF NOT EXISTS "pvr_campaign_idx" ON "partner_variant_requests" ("campaign_id");`);
    await pool.query(`CREATE INDEX IF NOT EXISTS "pvr_status_idx" ON "partner_variant_requests" ("status");`);

    console.log('[Database] Partner creative portal tables ready');
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[Database] Failed to ensure partner creative portal tables:', message);
  }
}

export async function ensureCommunicationLogsTable(): Promise<void> {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS "communication_logs" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        "channel" text NOT NULL,
        "type" text NOT NULL,
        "recipient_address" text NOT NULL,
        "recipient_name" text,
        "sender_address" text,
        "subject" text,
        "html_content" text,
        "text_content" text,
        "status" text NOT NULL DEFAULT 'sent',
        "error_message" text,
        "related_entity_type" text,
        "related_entity_id" text,
        "metadata" jsonb,
        "created_at" timestamp NOT NULL DEFAULT now()
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS "communication_logs_channel_idx" ON "communication_logs" ("channel");`);
    await pool.query(`CREATE INDEX IF NOT EXISTS "communication_logs_type_idx" ON "communication_logs" ("type");`);
    await pool.query(`CREATE INDEX IF NOT EXISTS "communication_logs_status_idx" ON "communication_logs" ("status");`);
    await pool.query(`CREATE INDEX IF NOT EXISTS "communication_logs_created_at_idx" ON "communication_logs" ("created_at");`);
    await pool.query(`CREATE INDEX IF NOT EXISTS "communication_logs_recipient_idx" ON "communication_logs" ("recipient_address");`);
    console.log('[Database] Communication logs table ready');
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[Database] Failed to ensure communication logs table:', message);
  }
}
