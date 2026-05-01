CREATE TABLE "ai_recommendations" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "section" text NOT NULL,
        "type" text NOT NULL,
        "priority" text DEFAULT 'medium',
        "title" text NOT NULL,
        "description" text NOT NULL,
        "action_type" text,
        "action_data" text,
        "status" text DEFAULT 'pending',
        "impact" text,
        "created_at" timestamp DEFAULT now() NOT NULL,
        "applied_at" timestamp
);

--> statement-breakpoint
CREATE TABLE "article_seo_analysis" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "article_id" varchar,
        "overall_score" integer,
        "title_score" integer,
        "meta_score" integer,
        "content_score" integer,
        "readability_score" integer,
        "keyword_density" integer,
        "word_count" integer,
        "heading_count" integer,
        "internal_links" integer,
        "external_links" integer,
        "image_count" integer,
        "issues" text,
        "suggestions" text,
        "analyzed_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "articles" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "title" text NOT NULL,
        "slug" text NOT NULL,
        "excerpt" text,
        "content" text NOT NULL,
        "meta_title" text,
        "meta_description" text,
        "keywords" text,
        "category_id" varchar,
        "status" text DEFAULT 'draft' NOT NULL,
        "published_at" timestamp,
        "scheduled_at" timestamp,
        "unpublish_at" timestamp,
        "created_at" timestamp DEFAULT now() NOT NULL,
        "updated_at" timestamp DEFAULT now() NOT NULL,
        "views" integer DEFAULT 0 NOT NULL,
        "author_id" varchar,
        "edited_by" varchar,
        "version" integer DEFAULT 1 NOT NULL,
        "cta_headline" text,
        "cta_subheadline" text,
        "cta_call_to_action" text,
        "featured_image_url" text,
        "featured_image_alt" text,
        "canonical_url" text,
        "no_index" boolean DEFAULT false,
        "no_follow" boolean DEFAULT false,
        "og_title" text,
        "og_description" text,
        "og_image" text,
        "twitter_title" text,
        "twitter_description" text,
        "twitter_image" text,
        "review_status" text,
        "review_token" text,
        "review_token_expires" timestamp,
        "ai_quality_score" integer,
        "content_cost_tokens" integer DEFAULT 0,
        "plan_item_id" varchar,
        "search_phrase" text,
        "faq_schema" jsonb,
        "short_answer" text,
        "definitions" jsonb,
        "how_to_steps" jsonb,
        "citations" jsonb,
        "article_internal_links" jsonb,
        "article_external_links" jsonb,
        "seo_score" integer,
        "readability_score" integer,
        "llm_score" integer,
        "seo_details" jsonb,
        "llm_details" jsonb,
        "last_scored_at" timestamp,
        "refreshed_at" timestamp,
        "refresh_count" integer DEFAULT 0,
        "image_status" text DEFAULT 'pending',
        "deleted_at" timestamp,
      CONSTRAINT "articles_slug_unique" UNIQUE("slug")
);

--> statement-breakpoint
CREATE TABLE "categories" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "name" text NOT NULL,
        "slug" text NOT NULL,
        "description" text,
        "content" text,
        "parent_id" varchar,
        "sort_order" integer DEFAULT 0,
        "show_in_nav" boolean DEFAULT true,
        "meta_title" text,
        "meta_description" text,
        "og_image" text,
        "template" text DEFAULT 'default',
        "created_at" timestamp DEFAULT now() NOT NULL,
      CONSTRAINT "categories_name_unique" UNIQUE("name"),
      CONSTRAINT "categories_slug_unique" UNIQUE("slug")
);

--> statement-breakpoint
CREATE TABLE "conversions" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "session_id" varchar,
        "visitor_id" text NOT NULL,
        "order_id" text,
        "value" integer,
        "currency" text DEFAULT 'NOK',
        "utm_source" text,
        "utm_medium" text,
        "utm_campaign" text,
        "landing_page" text,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "funnel_events" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "session_id" varchar,
        "visitor_id" text NOT NULL,
        "step" text NOT NULL,
        "page" text,
        "utm_source" text,
        "utm_medium" text,
        "utm_campaign" text,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "keyword_rankings" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "keyword_id" varchar,
        "keyword" text NOT NULL,
        "position" integer,
        "previous_position" integer,
        "search_volume" integer,
        "difficulty" integer,
        "url" text,
        "article_id" varchar,
        "serp_snapshot" jsonb,
        "checked_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "keyword_suggestions" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "keyword" text NOT NULL,
        "search_volume" integer,
        "difficulty" integer,
        "trend" text,
        "suggested" boolean DEFAULT true,
        "used" boolean DEFAULT false,
        "relevance_score" integer,
        "category_id" varchar,
        "search_intent" text,
        "estimated_traffic" integer,
        "is_long_tail" boolean DEFAULT false,
        "source" text DEFAULT 'ai_generated',
        "approved" boolean DEFAULT false,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "page_seo" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "path" text NOT NULL,
        "title" text,
        "content" text,
        "meta_title" text,
        "meta_description" text,
        "keywords" text,
        "canonical_url" text,
        "og_title" text,
        "og_description" text,
        "og_image" text,
        "seo_score" integer,
        "last_analyzed" timestamp,
        "issues" text,
        "created_at" timestamp DEFAULT now() NOT NULL,
        "updated_at" timestamp DEFAULT now() NOT NULL,
      CONSTRAINT "page_seo_path_unique" UNIQUE("path")
);

--> statement-breakpoint
CREATE TABLE "page_views" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "session_id" varchar,
        "visitor_id" text NOT NULL,
        "url" text NOT NULL,
        "title" text,
        "referrer" text,
        "duration" integer,
        "traffic_type" text,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "sessions" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "visitor_id" text NOT NULL,
        "utm_source" text,
        "utm_medium" text,
        "utm_campaign" text,
        "utm_term" text,
        "utm_content" text,
        "utm_id" text,
        "referrer" text,
        "landing_page" text,
        "device" text,
        "browser" text,
        "country" text,
        "traffic_type" text,
        "first_seen" timestamp DEFAULT now() NOT NULL,
        "last_seen" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "touchpoints" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "session_id" varchar,
        "visitor_id" text NOT NULL,
        "page" text NOT NULL,
        "scroll_depth_max" integer,
        "scroll_depth_avg" integer,
        "time_on_page_ms" integer,
        "cta_clicks" text,
        "cta_click_count" integer DEFAULT 0,
        "form_interactions" integer DEFAULT 0,
        "exit_intent" boolean DEFAULT false,
        "exit_intent_count" integer DEFAULT 0,
        "bounced" boolean DEFAULT false,
        "screen_width" integer,
        "screen_height" integer,
        "device_type" text,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "users" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "username" text NOT NULL,
        "email" text NOT NULL,
        "password" text NOT NULL,
        "role" text DEFAULT 'admin' NOT NULL,
        "display_name" text,
        "active" boolean DEFAULT true NOT NULL,
        "last_login_at" timestamp,
        "created_at" timestamp DEFAULT now() NOT NULL,
      CONSTRAINT "users_username_unique" UNIQUE("username"),
      CONSTRAINT "users_email_unique" UNIQUE("email")
);

--> statement-breakpoint
CREATE TABLE "abandoned_carts" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "visitor_id" text,
        "session_id" text,
        "first_name" text,
        "last_name" text,
        "email" text,
        "phone" text,
        "address" text,
        "zip_code" text,
        "city" text,
        "recovery_token" text NOT NULL,
        "email_sent" boolean DEFAULT false,
        "email_sent_at" timestamp,
        "sms_sent" boolean DEFAULT false,
        "sms_sent_at" timestamp,
        "recovered" boolean DEFAULT false,
        "recovered_at" timestamp,
        "converted_order_id" text,
        "expires_at" timestamp NOT NULL,
        "created_at" timestamp DEFAULT now() NOT NULL,
      CONSTRAINT "abandoned_carts_recovery_token_unique" UNIQUE("recovery_token")
);

--> statement-breakpoint
CREATE TABLE "customer_addresses" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "customer_id" varchar,
        "phone" text NOT NULL,
        "address" text NOT NULL,
        "zip_code" text NOT NULL,
        "city" text NOT NULL,
        "normalized_address" text,
        "address_hash" text,
        "times_used" integer DEFAULT 1,
        "last_used_at" timestamp DEFAULT now(),
        "names" text,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "customer_history" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "phone" text NOT NULL,
        "email" text,
        "first_name" text,
        "last_name" text,
        "total_woo_orders" integer DEFAULT 0,
        "completed_orders" integer DEFAULT 0,
        "cancelled_orders" integer DEFAULT 0,
        "refunded_orders" integer DEFAULT 0,
        "failed_orders" integer DEFAULT 0,
        "total_spent" integer DEFAULT 0,
        "cancellation_rate" integer DEFAULT 0,
        "first_order_date" timestamp,
        "last_order_date" timestamp,
        "subscription_status" text,
        "subscription_cancel_count" integer DEFAULT 0,
        "subscription_restart_count" integer DEFAULT 0,
        "shortest_subscription_days" integer,
        "risk_level" text DEFAULT 'low',
        "risk_score" integer DEFAULT 0,
        "risk_flags" text,
        "last_synced_at" timestamp,
        "created_at" timestamp DEFAULT now() NOT NULL,
      CONSTRAINT "customer_history_phone_unique" UNIQUE("phone")
);

--> statement-breakpoint
CREATE TABLE "customers" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "phone" text NOT NULL,
        "email" text,
        "first_name" text,
        "last_name" text,
        "total_orders" integer DEFAULT 0,
        "total_revenue" integer DEFAULT 0,
        "cancelled_orders" integer DEFAULT 0,
        "clv" integer DEFAULT 0,
        "fraud_score" integer DEFAULT 0,
        "fraud_flags" text,
        "is_blocked" boolean DEFAULT false,
        "first_utm_source" text,
        "first_utm_medium" text,
        "first_utm_campaign" text,
        "first_landing_page" text,
        "first_referrer" text,
        "last_utm_source" text,
        "last_utm_medium" text,
        "last_utm_campaign" text,
        "rfm_recency" integer,
        "rfm_frequency" integer,
        "rfm_monetary" integer,
        "rfm_segment" text,
        "subscription_status" text,
        "subscription_start_date" timestamp,
        "subscription_cancelled_date" timestamp,
        "subscription_duration_days" integer,
        "total_renewals" integer DEFAULT 0,
        "next_payment_date" timestamp,
        "first_order_at" timestamp,
        "last_order_at" timestamp,
        "created_at" timestamp DEFAULT now() NOT NULL,
        "updated_at" timestamp DEFAULT now() NOT NULL,
      CONSTRAINT "customers_phone_unique" UNIQUE("phone")
);

--> statement-breakpoint
CREATE TABLE "fb_event_log" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "event_name" text NOT NULL,
        "event_id" text NOT NULL,
        "event_time" integer NOT NULL,
        "event_source_url" text,
        "action_source" text DEFAULT 'website',
        "has_email" boolean DEFAULT false,
        "has_phone" boolean DEFAULT false,
        "has_fn" boolean DEFAULT false,
        "has_ln" boolean DEFAULT false,
        "has_external_id" boolean DEFAULT false,
        "has_fbp" boolean DEFAULT false,
        "has_fbc" boolean DEFAULT false,
        "has_ip" boolean DEFAULT false,
        "has_ua" boolean DEFAULT false,
        "has_city" boolean DEFAULT false,
        "has_zip" boolean DEFAULT false,
        "has_country" boolean DEFAULT false,
        "has_contents" boolean DEFAULT false,
        "param_count" integer DEFAULT 0,
        "success" boolean DEFAULT false,
        "error_message" text,
        "fb_response_id" text,
        "order_id" text,
        "woo_order_id" text,
        "visitor_id" text,
        "is_delayed" boolean DEFAULT false,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "fraud_profiles" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "phone" text,
        "email" text,
        "ip_address" text,
        "address_hash" text,
        "source" text NOT NULL,
        "woo_order_id" text,
        "risk_type" text NOT NULL,
        "severity" text DEFAULT 'medium',
        "details" text,
        "is_active" boolean DEFAULT true,
        "created_at" timestamp DEFAULT now() NOT NULL,
        "expires_at" timestamp
);

--> statement-breakpoint
CREATE TABLE "orders" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "woo_order_id" text,
        "first_name" text NOT NULL,
        "last_name" text NOT NULL,
        "email" text NOT NULL,
        "phone" text NOT NULL,
        "address" text,
        "zip_code" text,
        "city" text,
        "order_value" integer,
        "currency" text DEFAULT 'NOK',
        "status" text DEFAULT 'pending',
        "utm_source" text,
        "utm_medium" text,
        "utm_campaign" text,
        "utm_term" text,
        "utm_content" text,
        "utm_id" text,
        "referrer" text,
        "landing_page" text,
        "session_id" varchar,
        "visitor_id" text,
        "gclid" text,
        "fbclid" text,
        "ip_address" text,
        "user_agent" text,
        "device_type" text,
        "fraud_score" integer DEFAULT 0,
        "fraud_flags" text,
        "fraud_reviewed" boolean DEFAULT false,
        "fraud_reviewed_by" text,
        "fraud_reviewed_at" timestamp,
        "woo_status" text,
        "woo_synced_at" timestamp,
        "woo_notes" text,
        "session_pages" integer,
        "session_entry" text,
        "session_duration" integer,
        "screen_width" integer,
        "scroll_depth_checkout" integer,
        "fb_event_id" text,
        "fb_purchase_fired" boolean DEFAULT false,
        "fb_purchase_fired_at" timestamp,
        "customer_id" varchar,
        "retry_count" integer DEFAULT 0,
        "review_request_sent_at" timestamp,
        "processing_started_at" timestamp,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "pending_conversions" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "order_id" varchar,
        "woo_order_id" text,
        "event_id" text NOT NULL,
        "event_source_url" text NOT NULL,
        "email" text,
        "phone" text,
        "first_name" text,
        "last_name" text,
        "city" text,
        "zip_code" text,
        "external_id" text,
        "client_ip_address" text,
        "client_user_agent" text,
        "fbc" text,
        "fbp" text,
        "order_value" integer NOT NULL,
        "currency" text DEFAULT 'NOK',
        "utm_source" text,
        "utm_medium" text,
        "utm_campaign" text,
        "utm_term" text,
        "utm_content" text,
        "status" text DEFAULT 'pending',
        "fired_at" timestamp,
        "cancelled_at" timestamp,
        "cancel_reason" text,
        "fraud_score" integer DEFAULT 0,
        "fraud_blocked" boolean DEFAULT false,
        "created_at" timestamp DEFAULT now() NOT NULL,
      CONSTRAINT "pending_conversions_woo_order_id_unique" UNIQUE("woo_order_id")
);

--> statement-breakpoint
CREATE TABLE "subscriptions" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "customer_id" varchar,
        "woo_subscription_id" text,
        "phone" text,
        "status" text NOT NULL,
        "start_date" timestamp,
        "end_date" timestamp,
        "cancelled_date" timestamp,
        "next_payment_date" timestamp,
        "billing_period" text,
        "billing_interval" integer DEFAULT 1,
        "total_renewals" integer DEFAULT 0,
        "recurring_amount" integer DEFAULT 0,
        "related_order_ids" text[] DEFAULT '{}'::text[],
        "created_at" timestamp DEFAULT now() NOT NULL,
        "updated_at" timestamp DEFAULT now() NOT NULL,
      CONSTRAINT "subscriptions_woo_subscription_id_unique" UNIQUE("woo_subscription_id")
);

--> statement-breakpoint
CREATE TABLE "visitor_profiles" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "visitor_id" text NOT NULL,
        "language" text,
        "languages" text,
        "timezone" text,
        "os" text,
        "platform" text,
        "screen_width" integer,
        "screen_height" integer,
        "screen_color_depth" integer,
        "viewport_width" integer,
        "viewport_height" integer,
        "device_pixel_ratio" text,
        "connection_type" text,
        "connection_downlink" text,
        "connection_rtt" integer,
        "cpu_cores" integer,
        "device_memory" text,
        "touch_support" boolean,
        "max_touch_points" integer,
        "cookies_enabled" boolean,
        "do_not_track" boolean,
        "gpu_vendor" text,
        "gpu_renderer" text,
        "ad_blocker" boolean,
        "visit_count" integer DEFAULT 0,
        "plugin_count" integer,
        "ip_address" text,
        "ip_city" text,
        "ip_region" text,
        "ip_country" text,
        "ip_isp" text,
        "ip_timezone" text,
        "ip_lat" text,
        "ip_lon" text,
        "browser_name" text,
        "browser_version" text,
        "os_version" text,
        "device_brand" text,
        "device_model" text,
        "user_agent" text,
        "vpn_suspected" boolean DEFAULT false,
        "vpn_reason" text,
        "created_at" timestamp DEFAULT now() NOT NULL,
        "updated_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "woo_sync_log" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "sync_type" text NOT NULL,
        "status" text NOT NULL,
        "records_processed" integer DEFAULT 0,
        "records_created" integer DEFAULT 0,
        "records_updated" integer DEFAULT 0,
        "errors" text,
        "started_at" timestamp DEFAULT now() NOT NULL,
        "completed_at" timestamp,
        "duration" integer
);

--> statement-breakpoint
CREATE TABLE "ai_article_changes" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "article_id" varchar NOT NULL,
        "version_id" varchar,
        "description" text NOT NULL,
        "action_type" text NOT NULL,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "ai_audit_logs" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "article_id" varchar,
        "action" text NOT NULL,
        "user_message" text,
        "ai_response" text,
        "suggestion_type" text,
        "suggestion_preview" text,
        "was_applied" boolean DEFAULT false,
        "metadata" text,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "ai_feedback_rules" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "rule" text NOT NULL,
        "rule_type" text DEFAULT 'style',
        "source_type" text,
        "source_id" varchar,
        "category" text,
        "weight" integer DEFAULT 5,
        "times_applied" integer DEFAULT 0 NOT NULL,
        "is_active" boolean DEFAULT true NOT NULL,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "article_templates" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "name" text NOT NULL,
        "description" text,
        "content" text NOT NULL,
        "category_id" varchar,
        "is_default" boolean DEFAULT false,
        "usage_count" integer DEFAULT 0,
        "created_by" varchar,
        "created_at" timestamp DEFAULT now() NOT NULL,
        "updated_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "article_versions" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "article_id" varchar NOT NULL,
        "title" text NOT NULL,
        "content" text NOT NULL,
        "excerpt" text,
        "version_number" integer NOT NULL,
        "created_by" varchar,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "cannibalization_reports" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "keyword" text NOT NULL,
        "organic_position" integer,
        "organic_clicks" integer DEFAULT 0,
        "organic_impressions" integer DEFAULT 0,
        "paid_clicks" integer DEFAULT 0,
        "paid_spend" integer DEFAULT 0,
        "paid_cpa" integer DEFAULT 0,
        "article_id" varchar,
        "recommendation" text,
        "potential_savings" integer DEFAULT 0,
        "status" text DEFAULT 'open' NOT NULL,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "content_costs" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "article_id" varchar NOT NULL,
        "cost_type" text NOT NULL,
        "amount_tokens" integer,
        "amount_nok" integer,
        "description" text,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "content_plan_items" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "plan_id" varchar NOT NULL,
        "keyword_id" varchar,
        "search_phrase" text NOT NULL,
        "category_id" varchar,
        "publish_date" timestamp NOT NULL,
        "day_of_week" text,
        "status" text DEFAULT 'planned' NOT NULL,
        "track" text DEFAULT 'pillar',
        "article_id" varchar,
        "estimated_volume" integer,
        "estimated_traffic" integer,
        "competition" text,
        "relevance_score" integer,
        "estimated_value" integer,
        "notes" text,
        "search_intent" text,
        "article_template" text,
        "last_error" text,
        "generation_stage" text,
        "llm_focus" text,
        "content_brief" text,
        "planned_internal_links" text,
        "similarity_warning" text,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "content_plans" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "month" integer NOT NULL,
        "year" integer NOT NULL,
        "status" text DEFAULT 'draft' NOT NULL,
        "total_articles" integer DEFAULT 0,
        "approved_by" varchar,
        "approved_at" timestamp,
        "notes" text,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "content_proposals" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "keyword" text NOT NULL,
        "title" text NOT NULL,
        "reasoning" text NOT NULL,
        "intro_preview" text NOT NULL,
        "status" text DEFAULT 'suggested' NOT NULL,
        "outline" text,
        "generated_content" text,
        "article_id" varchar,
        "category_id" varchar,
        "target_audience" text,
        "tone" text,
        "article_length" text DEFAULT 'medium',
        "scheduled_date" timestamp,
        "internal_links" text,
        "external_links" text,
        "faq_items" text,
        "structured_data_json" text,
        "featured_image_url" text,
        "planned_image_count" integer,
        "content_goal" text,
        "content_goals" text,
        "search_intent" text,
        "editorial_notes" text,
        "keyword_volume" integer,
        "keyword_difficulty" integer,
        "keyword_cpc" text,
        "keyword_competition" text,
        "keyword_trend" text,
        "reviewed_by" varchar,
        "reviewed_at" timestamp,
        "created_at" timestamp DEFAULT now() NOT NULL,
        "updated_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "content_schedules" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "name" text NOT NULL,
        "description" text,
        "frequency" text NOT NULL,
        "cron_expression" text,
        "category_ids" text,
        "keywords" text,
        "target_audience" text,
        "tone" text,
        "article_length" text DEFAULT 'medium',
        "generate_image" boolean DEFAULT true,
        "publish_immediately" boolean DEFAULT false,
        "max_articles_per_run" integer DEFAULT 1,
        "is_active" boolean DEFAULT true,
        "next_run_at" timestamp,
        "last_run_at" timestamp,
        "created_at" timestamp DEFAULT now() NOT NULL,
        "updated_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "content_tuning_log" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "phase" text NOT NULL,
        "adjustment_type" text NOT NULL,
        "field" text NOT NULL,
        "old_value" text,
        "new_value" text,
        "reason" text,
        "confidence" real,
        "data_points" integer DEFAULT 0,
        "applied_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "image_log" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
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
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "image_prompt_feedback" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "article_id" varchar NOT NULL,
        "section_context" text,
        "original_query" text,
        "suggested_prompt" text NOT NULL,
        "reasoning" text NOT NULL,
        "user_feedback" text,
        "corrected_prompt" text,
        "was_approved" boolean DEFAULT false,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "magic_links" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "token" text NOT NULL,
        "user_id" varchar,
        "article_id" varchar NOT NULL,
        "expires_at" timestamp NOT NULL,
        "used_at" timestamp,
        "created_at" timestamp DEFAULT now() NOT NULL,
      CONSTRAINT "magic_links_token_unique" UNIQUE("token")
);

--> statement-breakpoint
CREATE TABLE "media_assets" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "type" text NOT NULL,
        "filename" text NOT NULL,
        "original_name" text,
        "mime_type" text,
        "size" integer,
        "object_path" text NOT NULL,
        "url" text,
        "alt_text" text,
        "title" text,
        "description" text,
        "width" integer,
        "height" integer,
        "duration" integer,
        "thumbnail_path" text,
        "tags" text,
        "ai_generated" boolean DEFAULT false,
        "focal_point_x" integer DEFAULT 50,
        "focal_point_y" integer DEFAULT 50,
        "crop_data" text,
        "created_at" timestamp DEFAULT now() NOT NULL,
        "updated_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "media_renditions" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "media_asset_id" varchar NOT NULL,
        "name" text NOT NULL,
        "width" integer NOT NULL,
        "height" integer NOT NULL,
        "size" integer,
        "object_path" text NOT NULL,
        "url" text,
        "format" text,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "media_usage" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "media_asset_id" varchar NOT NULL,
        "usage_type" text NOT NULL,
        "entity_id" varchar NOT NULL,
        "entity_type" text NOT NULL,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "newsletter_subscribers" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "email" text NOT NULL,
        "first_name" text,
        "last_name" text,
        "phone" text,
        "gender" text,
        "age_group" text,
        "interests" text,
        "consent_given" boolean DEFAULT false NOT NULL,
        "consent_text" text,
        "consent_timestamp" timestamp,
        "status" text DEFAULT 'active',
        "source" text,
        "utm_source" text,
        "utm_medium" text,
        "utm_campaign" text,
        "created_at" timestamp DEFAULT now() NOT NULL,
        "updated_at" timestamp DEFAULT now() NOT NULL,
        "unsubscribed_at" timestamp,
      CONSTRAINT "newsletter_subscribers_email_unique" UNIQUE("email")
);

--> statement-breakpoint
CREATE TABLE "pipeline_settings" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "articles_per_week" integer DEFAULT 3,
        "focus_keywords" text,
        "focus_topics" text,
        "default_tone" text DEFAULT 'informativ',
        "default_audience" text DEFAULT 'Norske kvinner 25-55 år interessert i hudpleie, solbrunhet og skjønnhet',
        "default_length" text DEFAULT 'medium',
        "auto_generate_proposals" boolean DEFAULT true,
        "last_proposal_generated_at" timestamp,
        "style_guide" text,
        "publish_days" text,
        "category_distribution" text,
        "article_type_distribution" text,
        "reviewer_email" text,
        "reviewer_name" text,
        "brand_mention_level" text DEFAULT 'subtle',
        "image_preference" text DEFAULT 'stock',
        "max_revision_rounds" integer DEFAULT 3,
        "generation_hour" integer DEFAULT 6,
        "days_before_publish" integer DEFAULT 3,
        "auto_publish" boolean DEFAULT false,
        "research_enabled" boolean DEFAULT false,
        "research_frequency" integer DEFAULT 1,
        "pillar_frequency" integer DEFAULT 2,
        "last_research_run_at" timestamp,
        "last_keyword_index" integer DEFAULT 0,
        "last_used_style_index" integer DEFAULT 0,
        "last_used_image_style_index" integer DEFAULT 0,
        "content_phase" text DEFAULT 'mofu',
        "image_style_directive" text DEFAULT 'Nordisk utseende: Personene i bildene skal ha typisk nordisk/skandinavisk utseende med lyst hår, lys hud og naturlige trekk. Miljøet skal reflektere skandinavisk estetikk — rent, minimalistisk, naturlig lys.',
        "auto_approve_proposals" boolean DEFAULT false,
        "updated_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "redirects" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "from_path" text NOT NULL,
        "to_path" text NOT NULL,
        "status_code" integer DEFAULT 301,
        "is_active" boolean DEFAULT true,
        "hit_count" integer DEFAULT 0,
        "last_hit_at" timestamp,
        "article_id" varchar,
        "category_id" varchar,
        "created_by" text,
        "created_at" timestamp DEFAULT now() NOT NULL,
        "updated_at" timestamp DEFAULT now() NOT NULL,
      CONSTRAINT "redirects_from_path_unique" UNIQUE("from_path")
);

--> statement-breakpoint
CREATE TABLE "review_comments" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "article_id" varchar NOT NULL,
        "section_index" integer NOT NULL,
        "section_type" text,
        "section_preview" text,
        "comment" text NOT NULL,
        "action_taken" text,
        "reviewer_email" text,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "schedule_runs" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "schedule_id" varchar,
        "status" text NOT NULL,
        "article_id" varchar,
        "keyword" text,
        "category_id" varchar,
        "image_generated" boolean DEFAULT false,
        "error_message" text,
        "started_at" timestamp DEFAULT now() NOT NULL,
        "completed_at" timestamp
);

--> statement-breakpoint
CREATE TABLE "structured_data" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "page_type" text NOT NULL,
        "page_path" text,
        "article_id" varchar,
        "schema_type" text NOT NULL,
        "json_ld" text NOT NULL,
        "is_active" boolean DEFAULT true,
        "created_at" timestamp DEFAULT now() NOT NULL,
        "updated_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "tracked_keywords" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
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
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "ad_campaigns" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "name" text NOT NULL,
        "objective" text DEFAULT 'conversions' NOT NULL,
        "status" text DEFAULT 'draft' NOT NULL,
        "platform" text DEFAULT 'custom',
        "target_audience" jsonb,
        "budget" integer,
        "budget_type" text DEFAULT 'daily',
        "start_date" timestamp,
        "end_date" timestamp,
        "notes" text,
        "total_spend" integer DEFAULT 0,
        "total_conversions" integer DEFAULT 0,
        "total_revenue" integer DEFAULT 0,
        "goal_type" text DEFAULT 'conversions',
        "goal_value" integer,
        "utm_source" text,
        "utm_medium" text,
        "share_token" varchar,
        "pricing_model" text DEFAULT 'cpm',
        "partner_id" varchar,
        "cost_per_unit" integer,
        "created_at" timestamp DEFAULT now() NOT NULL,
        "updated_at" timestamp DEFAULT now() NOT NULL,
      CONSTRAINT "ad_campaigns_share_token_unique" UNIQUE("share_token")
);

--> statement-breakpoint
CREATE TABLE "ad_creative_variants" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "creative_id" varchar NOT NULL,
        "campaign_id" varchar NOT NULL,
        "variant_label" text DEFAULT 'A' NOT NULL,
        "utm_id" text,
        "utm_source" text,
        "utm_medium" text,
        "utm_content" text NOT NULL,
        "primary_text" text,
        "headline" text,
        "description" text,
        "call_to_action" text DEFAULT 'SHOP_NOW',
        "image_url" text,
        "image_path" text,
        "logo_url" text,
        "tracking_url" text,
        "status" text DEFAULT 'active' NOT NULL,
        "impressions" integer DEFAULT 0,
        "clicks" integer DEFAULT 0,
        "spend" integer DEFAULT 0,
        "conversions" integer DEFAULT 0,
        "revenue" integer DEFAULT 0,
        "cpa" integer DEFAULT 0,
        "roas" text DEFAULT '0',
        "ctr" text DEFAULT '0',
        "notes" text,
        "ad_set_id" varchar,
        "landing_page_id" varchar,
        "ad_format" text,
        "banner_size" text,
        "placement_type" text,
        "created_at" timestamp DEFAULT now() NOT NULL,
        "updated_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "ad_creatives" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "campaign_id" varchar NOT NULL,
        "name" text NOT NULL,
        "copy_framework" text DEFAULT 'benefit_focused',
        "primary_text" text,
        "headline" text,
        "description" text,
        "call_to_action" text DEFAULT 'SHOP_NOW',
        "image_url" text,
        "image_path" text,
        "landing_page_url" text DEFAULT 'https://betakaroten.plus',
        "status" text DEFAULT 'draft' NOT NULL,
        "ai_generated" boolean DEFAULT false,
        "generation_prompt" text,
        "generation_context" jsonb,
        "studio_project_id" varchar,
        "created_at" timestamp DEFAULT now() NOT NULL,
        "updated_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "ad_level_performance" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "platform" text NOT NULL,
        "campaign_id" text,
        "campaign_name" text,
        "adset_id" text,
        "adset_name" text,
        "ad_id" text NOT NULL,
        "ad_name" text,
        "headline" text,
        "primary_text" text,
        "description" text,
        "image_url" text,
        "impressions" integer DEFAULT 0,
        "clicks" integer DEFAULT 0,
        "conversions" integer DEFAULT 0,
        "spend" integer DEFAULT 0,
        "ctr" text DEFAULT '0',
        "cpc" integer DEFAULT 0,
        "cpa" integer DEFAULT 0,
        "roas" text DEFAULT '0',
        "reach" integer DEFAULT 0,
        "frequency" text DEFAULT '0',
        "date" timestamp NOT NULL,
        "synced_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "ad_optimization_reports" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "report_json" jsonb NOT NULL,
        "period_start" timestamp NOT NULL,
        "period_end" timestamp NOT NULL,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "ad_performance_snapshots" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "variant_id" varchar NOT NULL,
        "platform" text DEFAULT 'internal',
        "date" timestamp NOT NULL,
        "impressions" integer DEFAULT 0,
        "clicks" integer DEFAULT 0,
        "spend" integer DEFAULT 0,
        "conversions" integer DEFAULT 0,
        "revenue" integer DEFAULT 0,
        "cpa" integer DEFAULT 0,
        "roas" text DEFAULT '0',
        "ctr" text DEFAULT '0',
        "frequency" text DEFAULT '0',
        "cpm" integer DEFAULT 0,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "ad_platform_connections" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "platform" text NOT NULL,
        "account_id" text,
        "account_name" text,
        "access_token" text,
        "refresh_token" text,
        "token_expires_at" timestamp,
        "status" text DEFAULT 'disconnected' NOT NULL,
        "last_sync_at" timestamp,
        "last_successful_sync" timestamp,
        "consecutive_errors" integer DEFAULT 0,
        "sync_frequency" text DEFAULT '3x_daily',
        "sync_error" text,
        "created_at" timestamp DEFAULT now() NOT NULL,
        "updated_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "ad_search_terms" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "platform" text DEFAULT 'google' NOT NULL,
        "campaign_id" text,
        "campaign_name" text,
        "ad_group_id" text,
        "ad_group_name" text,
        "search_term" text NOT NULL,
        "match_type" text,
        "impressions" integer DEFAULT 0,
        "clicks" integer DEFAULT 0,
        "conversions" integer DEFAULT 0,
        "spend" integer DEFAULT 0,
        "ctr" text DEFAULT '0',
        "conversion_rate" text DEFAULT '0',
        "date" timestamp NOT NULL,
        "synced_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "ad_sets" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "campaign_id" varchar NOT NULL,
        "name" text NOT NULL,
        "format" text DEFAULT 'native' NOT NULL,
        "banner_sizes" text[] DEFAULT '{}'::text[],
        "placement_types" text[] DEFAULT '{}'::text[],
        "status" text DEFAULT 'active' NOT NULL,
        "targeting" jsonb,
        "budget" integer,
        "created_at" timestamp DEFAULT now() NOT NULL,
        "updated_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "ad_spend" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "platform" text NOT NULL,
        "campaign_id" text,
        "campaign_name" text,
        "adset_name" text,
        "date" timestamp NOT NULL,
        "spend" integer DEFAULT 0 NOT NULL,
        "impressions" integer DEFAULT 0,
        "clicks" integer DEFAULT 0,
        "conversions_count" integer DEFAULT 0,
        "reach" integer DEFAULT 0,
        "cpm" integer DEFAULT 0,
        "cpc" integer DEFAULT 0,
        "ctr" integer DEFAULT 0,
        "currency" text DEFAULT 'NOK',
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "admarket_sync_log" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "status" text DEFAULT 'pending' NOT NULL,
        "campaigns_found" integer DEFAULT 0,
        "campaigns_matched" integer DEFAULT 0,
        "snapshots_created" integer DEFAULT 0,
        "error_message" text,
        "sync_data" jsonb,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "ai_strategy_proposals" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "proposal_type" text NOT NULL,
        "title" text NOT NULL,
        "rationale" text NOT NULL,
        "proposed_action" jsonb,
        "supporting_evidence" jsonb,
        "priority" text DEFAULT 'medium' NOT NULL,
        "status" text DEFAULT 'draft' NOT NULL,
        "feedback" text,
        "proposed_by" text DEFAULT 'ai_strategist',
        "reviewed_by" text,
        "reviewed_at" timestamp,
        "implemented_experiment_id" varchar,
        "created_at" timestamp DEFAULT now() NOT NULL,
        "updated_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "campaign_landing_pages" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "campaign_id" varchar NOT NULL,
        "url" text NOT NULL,
        "label" text,
        "is_default" boolean DEFAULT false,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "click_events" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "variant_id" varchar NOT NULL,
        "campaign_id" varchar NOT NULL,
        "ad_set_id" varchar,
        "landing_page_url" text,
        "utm_source" text,
        "utm_medium" text,
        "utm_campaign" text,
        "utm_content" text,
        "ad_format" text,
        "banner_size" text,
        "placement_type" text,
        "ip_address" text,
        "user_agent" text,
        "referer" text,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "creative_assets" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "project_id" varchar,
        "type" text DEFAULT 'text' NOT NULL,
        "platform" text,
        "format" text,
        "dimensions" jsonb,
        "file_url" text,
        "file_path" text,
        "metadata" jsonb,
        "angle_index" integer,
        "variant_label" text,
        "content" jsonb,
        "status" text DEFAULT 'draft' NOT NULL,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "creative_projects" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "name" text NOT NULL,
        "brief" jsonb,
        "objective" text,
        "target_audience" text,
        "message" text,
        "platforms" text[] DEFAULT '{}'::text[],
        "media_type" text DEFAULT 'text' NOT NULL,
        "tone" text DEFAULT 'professional',
        "num_variants" integer DEFAULT 2 NOT NULL,
        "angles" jsonb,
        "status" text DEFAULT 'draft' NOT NULL,
        "created_at" timestamp DEFAULT now() NOT NULL,
        "updated_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "experiment_insights" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "experiment_id" varchar NOT NULL,
        "insight_type" text NOT NULL,
        "title" text NOT NULL,
        "description" text,
        "confidence" real,
        "data_points" jsonb,
        "action_recommendation" text,
        "acknowledged" boolean DEFAULT false,
        "applied_to_experiment" varchar,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "experiment_results" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "experiment_id" varchar NOT NULL,
        "date" timestamp NOT NULL,
        "landing_page" text,
        "ad_type" text,
        "platform" text,
        "visits" integer DEFAULT 0,
        "conversions_count" integer DEFAULT 0,
        "spend" integer DEFAULT 0,
        "revenue" integer DEFAULT 0,
        "conversion_rate" real,
        "cpa" real,
        "roas" real
);

--> statement-breakpoint
CREATE TABLE "impression_events" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "variant_id" varchar NOT NULL,
        "campaign_id" varchar NOT NULL,
        "utm_id" text,
        "utm_content" text,
        "ip_address" text,
        "user_agent" text,
        "referer" text,
        "ad_set_id" varchar,
        "banner_size" text,
        "placement_type" text,
        "publisher_domain" text,
        "impression_id" text,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "marketing_experiments" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "name" text NOT NULL,
        "description" text,
        "status" text DEFAULT 'planned' NOT NULL,
        "product_slug" text,
        "platforms" text[] DEFAULT '{}'::text[],
        "landing_pages" text[] DEFAULT '{}'::text[],
        "ad_types" text[] DEFAULT '{}'::text[],
        "weekly_budget" integer,
        "total_budget" integer,
        "utm_campaign" text,
        "start_date" timestamp,
        "end_date" timestamp,
        "planned_duration_weeks" integer,
        "goal_description" text,
        "goal_metric" text,
        "goal_target" real,
        "created_by" text DEFAULT 'human',
        "ai_proposal_id" varchar,
        "approved_by" text,
        "approved_at" timestamp,
        "created_at" timestamp DEFAULT now() NOT NULL,
        "updated_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "marketing_knowledge_base" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "category" text NOT NULL,
        "title" text NOT NULL,
        "content" text NOT NULL,
        "source" text NOT NULL,
        "source_url" text,
        "source_date" timestamp,
        "tags" text[] DEFAULT '{}'::text[],
        "confidence" real DEFAULT 0.5,
        "valid_until" timestamp,
        "is_active" boolean DEFAULT true NOT NULL,
        "superseded_by" varchar,
        "related_entries" integer[] DEFAULT '{}'::int[],
        "hypothesis_status" text,
        "linked_experiment_id" varchar,
        "created_at" timestamp DEFAULT now() NOT NULL,
        "updated_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "marketing_research_log" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "research_date" timestamp NOT NULL,
        "topics_searched" text[] DEFAULT '{}'::text[],
        "findings_summary" text,
        "new_knowledge_entries" integer DEFAULT 0,
        "sources_checked" jsonb,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "marketing_webhook_keys" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "label" text NOT NULL,
        "key_hash" text NOT NULL,
        "key_prefix" text NOT NULL,
        "platform" text DEFAULT 'all',
        "is_active" boolean DEFAULT true NOT NULL,
        "last_used_at" timestamp,
        "request_count" integer DEFAULT 0 NOT NULL,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "product_economics" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "product_name" text NOT NULL,
        "product_slug" text NOT NULL,
        "intro_price" integer NOT NULL,
        "monthly_price" integer NOT NULL,
        "shipping_cost_intro" integer DEFAULT 0 NOT NULL,
        "shipping_cost_recurring" integer DEFAULT 0 NOT NULL,
        "cogs_per_unit" integer DEFAULT 0 NOT NULL,
        "platform_fee_percent" real DEFAULT 0 NOT NULL,
        "expected_retention_months" integer DEFAULT 1 NOT NULL,
        "notes" text,
        "created_at" timestamp DEFAULT now() NOT NULL,
      CONSTRAINT "product_economics_product_slug_unique" UNIQUE("product_slug")
);

--> statement-breakpoint
CREATE TABLE "product_reference_images" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "name" text NOT NULL,
        "angle" text,
        "original_url" text,
        "transparent_url" text,
        "width" integer,
        "height" integer,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "video_render_jobs" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "status" text DEFAULT 'pending' NOT NULL,
        "template_id" text NOT NULL,
        "format" text DEFAULT '9:16' NOT NULL,
        "duration_sec" integer DEFAULT 6 NOT NULL,
        "props" jsonb NOT NULL,
        "output_path" text,
        "output_url" text,
        "media_asset_id" varchar,
        "campaign_id" varchar,
        "error" text,
        "created_at" timestamp DEFAULT now() NOT NULL,
        "updated_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "webhook_sync_log" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "key_id" varchar,
        "platform" text NOT NULL,
        "entries_imported" integer DEFAULT 0 NOT NULL,
        "entries_updated" integer DEFAULT 0 NOT NULL,
        "entries_errored" integer DEFAULT 0 NOT NULL,
        "error_details" jsonb,
        "ip_address" text,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "ab_test_impressions" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "test_id" varchar NOT NULL,
        "visitor_id" text NOT NULL,
        "variant" text NOT NULL,
        "converted" boolean DEFAULT false,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "ab_tests" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "name" text NOT NULL,
        "page" text NOT NULL,
        "element" text NOT NULL,
        "status" text DEFAULT 'draft' NOT NULL,
        "variants" text NOT NULL,
        "traffic_split" integer DEFAULT 50,
        "winner_variant" text,
        "started_at" timestamp,
        "ended_at" timestamp,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "admin_notifications" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "type" text NOT NULL,
        "title" text NOT NULL,
        "message" text NOT NULL,
        "link" text,
        "is_read" boolean DEFAULT false NOT NULL,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "ai_citation_checks" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "keyword" text NOT NULL,
        "platform" text NOT NULL,
        "cited" boolean DEFAULT false NOT NULL,
        "citation_snippet" text,
        "competitors_cited" jsonb,
        "share_of_voice" integer DEFAULT 0,
        "checked_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "ai_context_snapshots" (
        "id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "ai_context_snapshots_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
        "snapshot_type" text NOT NULL,
        "data" jsonb DEFAULT '{}'::jsonb NOT NULL,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "ai_conversations" (
        "id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "ai_conversations_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
        "session_id" text NOT NULL,
        "role" text NOT NULL,
        "content" text NOT NULL,
        "tool_calls" jsonb,
        "tool_results" jsonb,
        "active_tab" text,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "ai_reminders" (
        "id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "ai_reminders_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
        "title" text NOT NULL,
        "description" text DEFAULT '' NOT NULL,
        "due_at" timestamp NOT NULL,
        "status" text DEFAULT 'pending' NOT NULL,
        "action_type" text,
        "action_payload" jsonb,
        "created_by" text DEFAULT 'ai' NOT NULL,
        "created_at" timestamp DEFAULT now() NOT NULL,
        "completed_at" timestamp
);

--> statement-breakpoint
CREATE TABLE "alert_events" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "alert_id" varchar NOT NULL,
        "user_id" varchar NOT NULL,
        "campaign_id" varchar,
        "kpi_type" text NOT NULL,
        "actual_value" real NOT NULL,
        "threshold" real NOT NULL,
        "operator" text NOT NULL,
        "alert_level" text NOT NULL,
        "read" boolean DEFAULT false NOT NULL,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "api_keys" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "name" text NOT NULL,
        "key_hash" text NOT NULL,
        "key_prefix" text NOT NULL,
        "permissions" text[] DEFAULT '{}',
        "rate_limit" integer DEFAULT 1000,
        "is_active" boolean DEFAULT true,
        "last_used_at" timestamp,
        "expires_at" timestamp,
        "created_at" timestamp DEFAULT now() NOT NULL,
      CONSTRAINT "api_keys_key_hash_unique" UNIQUE("key_hash")
);

--> statement-breakpoint
CREATE TABLE "audience_platform_connections" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "platform" text NOT NULL,
        "account_id" text,
        "account_name" text,
        "access_token" text,
        "refresh_token" text,
        "ad_account_id" text,
        "token_expires_at" timestamp,
        "status" text DEFAULT 'disconnected' NOT NULL,
        "capabilities" text[] DEFAULT '{}'::text[],
        "last_sync_at" timestamp,
        "sync_error" text,
        "created_at" timestamp DEFAULT now() NOT NULL,
        "updated_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "audience_segments" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "name" text NOT NULL,
        "description" text,
        "rules" jsonb NOT NULL,
        "estimated_size" integer DEFAULT 0,
        "platforms" text[] DEFAULT '{}'::text[],
        "sync_frequency" text DEFAULT 'daily',
        "is_active" boolean DEFAULT true NOT NULL,
        "segment_type" text DEFAULT 'custom_audience',
        "lookalike_percentage" integer DEFAULT 1,
        "include_customer_value" boolean DEFAULT false,
        "remote_lookalike_audience_id" text,
        "last_sync_at" timestamp,
        "remote_meta_audience_id" text,
        "remote_google_audience_id" text,
        "created_at" timestamp DEFAULT now() NOT NULL,
        "updated_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "audience_sync_runs" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "segment_id" varchar,
        "platform" text NOT NULL,
        "status" text DEFAULT 'pending' NOT NULL,
        "audience_id" text,
        "audience_name" text,
        "matched_users" integer DEFAULT 0,
        "exported_users" integer DEFAULT 0,
        "error_message" text,
        "remote_job_resource_name" text,
        "started_at" timestamp DEFAULT now() NOT NULL,
        "completed_at" timestamp
);

--> statement-breakpoint
CREATE TABLE "audit_logs" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "admin_user" text NOT NULL,
        "action" text NOT NULL,
        "entity_type" text NOT NULL,
        "entity_id" text,
        "details" jsonb,
        "ip_address" text,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "dashboard_goals" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "name" text NOT NULL,
        "metric" text NOT NULL,
        "target_value" real NOT NULL,
        "current_value" real DEFAULT 0,
        "period" text DEFAULT 'monthly' NOT NULL,
        "active" boolean DEFAULT true,
        "deadline" timestamp,
        "description" text,
        "category" text DEFAULT 'custom',
        "ai_suggested" boolean DEFAULT false,
        "ai_analysis" text,
        "ai_analysis_date" timestamp,
        "milestones" jsonb,
        "tactics" jsonb,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "dashboard_settings" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "key" text NOT NULL,
        "value" jsonb NOT NULL,
        "updated_at" timestamp DEFAULT now() NOT NULL,
      CONSTRAINT "dashboard_settings_key_unique" UNIQUE("key")
);

--> statement-breakpoint
CREATE TABLE "dropout_profiles" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "visitor_id" text NOT NULL,
        "session_id" text,
        "pages_visited" text[] DEFAULT '{}'::text[],
        "pages_missing" text[] DEFAULT '{}'::text[],
        "total_time_ms" integer DEFAULT 0,
        "max_scroll_depth" integer DEFAULT 0,
        "cta_clicks" text[] DEFAULT '{}'::text[],
        "exit_page" text,
        "exit_intent_count" integer DEFAULT 0,
        "search_term" text,
        "device_type" text,
        "content_categories_viewed" text[] DEFAULT '{}'::text[],
        "funnel_stage_reached" text,
        "hypothesis_category" text,
        "hypothesis_confidence" real DEFAULT 0,
        "hypothesis_reasoning" text,
        "recommended_treatment" text,
        "treatment_delivered" text,
        "treatment_platform" text,
        "returned" boolean DEFAULT false,
        "returned_at" timestamp,
        "returned_via" text,
        "converted" boolean DEFAULT false,
        "converted_at" timestamp,
        "converted_order_id" text,
        "hypothesis_confirmed" boolean,
        "visitor_cluster" integer,
        "conversion_probability" real,
        "analyzed_at" timestamp DEFAULT now(),
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "exit_intent_chats" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "visitor_id" text NOT NULL,
        "session_id" text,
        "messages" jsonb DEFAULT '[]'::jsonb,
        "messages_count" integer DEFAULT 0,
        "user_context" jsonb,
        "outcome" text DEFAULT 'closed',
        "converted" boolean DEFAULT false,
        "converted_order_id" text,
        "dropout_category" text,
        "opened_at" timestamp DEFAULT now() NOT NULL,
        "closed_at" timestamp
);

--> statement-breakpoint
CREATE TABLE "ga4_daily_cache" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "property_id" text NOT NULL,
        "date" timestamp NOT NULL,
        "sessions" integer DEFAULT 0,
        "active_users" integer DEFAULT 0,
        "page_views" integer DEFAULT 0,
        "bounce_rate" real DEFAULT 0,
        "avg_session_duration" real DEFAULT 0,
        "screen_page_views_per_session" real DEFAULT 0,
        "new_users" integer DEFAULT 0,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "hypothesis_performance" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "hypothesis_category" text NOT NULL,
        "trigger_pattern" jsonb,
        "cluster_id" integer,
        "total_hypotheses" integer DEFAULT 0,
        "treatments_delivered" integer DEFAULT 0,
        "returned" integer DEFAULT 0,
        "converted" integer DEFAULT 0,
        "confirmed" integer DEFAULT 0,
        "return_rate" real DEFAULT 0,
        "conversion_rate" real DEFAULT 0,
        "confirmation_rate" real DEFAULT 0,
        "avg_time_to_return_hours" real,
        "best_treatment" text,
        "best_platform" text,
        "by_device" jsonb,
        "by_channel" jsonb,
        "last_computed_at" timestamp DEFAULT now()
);

--> statement-breakpoint
CREATE TABLE "ml_model_versions" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "model_type" text NOT NULL,
        "version" integer NOT NULL,
        "accuracy" real,
        "samples_trained" integer DEFAULT 0,
        "feature_importance" jsonb,
        "trained_at" timestamp DEFAULT now() NOT NULL,
        "active" boolean DEFAULT true NOT NULL
);

--> statement-breakpoint
CREATE TABLE "orb_conversations" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "session_id" text NOT NULL,
        "role" text NOT NULL,
        "content" text NOT NULL,
        "tool_calls" jsonb,
        "metadata" jsonb,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "orb_memory" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "key" text NOT NULL,
        "value" text NOT NULL,
        "category" text DEFAULT 'general' NOT NULL,
        "confidence" real DEFAULT 1,
        "created_at" timestamp DEFAULT now() NOT NULL,
        "updated_at" timestamp DEFAULT now() NOT NULL,
      CONSTRAINT "orb_memory_key_unique" UNIQUE("key")
);

--> statement-breakpoint
CREATE TABLE "orb_notifications" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "type" text NOT NULL,
        "title" text NOT NULL,
        "message" text NOT NULL,
        "severity" text DEFAULT 'info' NOT NULL,
        "read" boolean DEFAULT false NOT NULL,
        "metadata" jsonb,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "partners" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "name" text NOT NULL,
        "email" text NOT NULL,
        "password_hash" text NOT NULL,
        "utm_sources" text[] DEFAULT '{}'::text[] NOT NULL,
        "campaign_ids" text[] DEFAULT '{}'::text[],
        "campaign_access" jsonb DEFAULT '[]'::jsonb,
        "is_active" boolean DEFAULT true NOT NULL,
        "created_at" timestamp DEFAULT now() NOT NULL,
      CONSTRAINT "partners_email_unique" UNIQUE("email")
);

--> statement-breakpoint
CREATE TABLE "portal_alerts" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "user_id" varchar NOT NULL,
        "campaign_id" varchar,
        "kpi_type" text NOT NULL,
        "operator" text NOT NULL,
        "threshold" real NOT NULL,
        "alert_level" text DEFAULT 'info' NOT NULL,
        "active" boolean DEFAULT true NOT NULL,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "portal_user_modules" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "user_id" varchar NOT NULL,
        "module" text NOT NULL,
        "campaign_id" varchar
);

--> statement-breakpoint
CREATE TABLE "portal_users" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "email" text NOT NULL,
        "password_hash" text NOT NULL,
        "name" text NOT NULL,
        "active" boolean DEFAULT true NOT NULL,
        "last_login_at" timestamp,
        "created_at" timestamp DEFAULT now() NOT NULL,
      CONSTRAINT "portal_users_email_unique" UNIQUE("email")
);

--> statement-breakpoint
CREATE TABLE "product_reviews" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "order_id" varchar,
        "customer_email" text NOT NULL,
        "customer_name" text NOT NULL,
        "rating" integer NOT NULL,
        "title" text NOT NULL,
        "content" text NOT NULL,
        "gyllen_glod" integer,
        "hudkvalitet" integer,
        "opplevd_verdi" integer,
        "brukervennlighet" integer,
        "ville_anbefalt" integer,
        "review_token" varchar,
        "images" text,
        "status" text DEFAULT 'pending',
        "rejection_reason" text,
        "verified_purchase" boolean DEFAULT false,
        "helpful_count" integer DEFAULT 0,
        "not_helpful_count" integer DEFAULT 0,
        "reward_code" text,
        "reward_sent" boolean DEFAULT false,
        "reward_sent_at" timestamp,
        "created_at" timestamp DEFAULT now() NOT NULL,
        "approved_at" timestamp,
        "moderated_by" varchar,
      CONSTRAINT "product_reviews_review_token_unique" UNIQUE("review_token")
);

--> statement-breakpoint
CREATE TABLE "reports" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "title" text NOT NULL,
        "prompt" text NOT NULL,
        "blocks" jsonb DEFAULT '[]'::jsonb,
        "status" text DEFAULT 'generating' NOT NULL,
        "created_at" timestamp DEFAULT now() NOT NULL,
        "updated_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "review_helpful_votes" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "review_id" varchar NOT NULL,
        "visitor_id" text NOT NULL,
        "is_helpful" boolean NOT NULL,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "site_settings" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "key" text NOT NULL,
        "value" text,
        "updated_at" timestamp DEFAULT now() NOT NULL,
      CONSTRAINT "site_settings_key_unique" UNIQUE("key")
);

--> statement-breakpoint
CREATE TABLE "sites" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "name" text NOT NULL,
        "display_name" text,
        "site_type" text DEFAULT 'woocommerce',
        "base_url" text NOT NULL,
        "woo_consumer_key" text,
        "woo_consumer_secret" text,
        "theme_color" text DEFAULT '#D4AF37',
        "logo_url" text,
        "stripe_enabled" boolean DEFAULT false,
        "stripe_publishable_key" text,
        "stripe_secret_key" text,
        "stripe_webhook_secret" text,
        "is_active" boolean DEFAULT true,
        "created_at" timestamp DEFAULT now() NOT NULL,
        "updated_at" timestamp DEFAULT now() NOT NULL,
      CONSTRAINT "sites_name_unique" UNIQUE("name")
);

--> statement-breakpoint
CREATE TABLE "system_events" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "type" text NOT NULL,
        "title" text NOT NULL,
        "detail" text,
        "severity" text DEFAULT 'info',
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "video_reviews" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "first_name" text NOT NULL,
        "last_name" text NOT NULL,
        "email" text NOT NULL,
        "phone" text NOT NULL,
        "birthdate" text,
        "social_media_link" text,
        "video_url" text NOT NULL,
        "video_path" text,
        "thumbnail_url" text,
        "duration" integer,
        "status" text DEFAULT 'pending',
        "rejection_reason" text,
        "moderator_notes" text,
        "gift_card_code" text,
        "gift_card_sent" boolean DEFAULT false,
        "gift_card_sent_at" timestamp,
        "terms_accepted" boolean DEFAULT false,
        "age_confirmed" boolean DEFAULT false,
        "created_at" timestamp DEFAULT now() NOT NULL,
        "approved_at" timestamp,
        "moderated_by" varchar
);

--> statement-breakpoint
CREATE TABLE "visitor_clusters" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "cluster_id" integer NOT NULL,
        "cluster_name" text NOT NULL,
        "centroid" jsonb,
        "size" integer DEFAULT 0,
        "conversion_rate" real DEFAULT 0,
        "avg_conversion_probability" real DEFAULT 0,
        "dominant_hypothesis" text,
        "best_treatment" text,
        "best_platform" text,
        "description" text,
        "computed_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "webhook_deliveries" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "webhook_id" varchar NOT NULL,
        "event" text NOT NULL,
        "payload" text NOT NULL,
        "response_status" integer,
        "response_body" text,
        "success" boolean DEFAULT false,
        "attempt_count" integer DEFAULT 1,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE TABLE "webhooks" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "name" text NOT NULL,
        "url" text NOT NULL,
        "secret" text NOT NULL,
        "events" text[] DEFAULT '{}',
        "is_active" boolean DEFAULT true,
        "last_triggered_at" timestamp,
        "failure_count" integer DEFAULT 0,
        "created_at" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
ALTER TABLE "article_seo_analysis" ADD CONSTRAINT "article_seo_analysis_article_id_articles_id_fk" FOREIGN KEY ("article_id") REFERENCES "public"."articles"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "articles" ADD CONSTRAINT "articles_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "articles" ADD CONSTRAINT "articles_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "articles" ADD CONSTRAINT "articles_edited_by_users_id_fk" FOREIGN KEY ("edited_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "conversions" ADD CONSTRAINT "conversions_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "keyword_rankings" ADD CONSTRAINT "keyword_rankings_keyword_id_keyword_suggestions_id_fk" FOREIGN KEY ("keyword_id") REFERENCES "public"."keyword_suggestions"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "keyword_suggestions" ADD CONSTRAINT "keyword_suggestions_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "page_views" ADD CONSTRAINT "page_views_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "customer_addresses" ADD CONSTRAINT "customer_addresses_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "pending_conversions" ADD CONSTRAINT "pending_conversions_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "ai_article_changes" ADD CONSTRAINT "ai_article_changes_article_id_articles_id_fk" FOREIGN KEY ("article_id") REFERENCES "public"."articles"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "ai_article_changes" ADD CONSTRAINT "ai_article_changes_version_id_article_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."article_versions"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "ai_audit_logs" ADD CONSTRAINT "ai_audit_logs_article_id_articles_id_fk" FOREIGN KEY ("article_id") REFERENCES "public"."articles"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "article_templates" ADD CONSTRAINT "article_templates_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "article_templates" ADD CONSTRAINT "article_templates_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "article_versions" ADD CONSTRAINT "article_versions_article_id_articles_id_fk" FOREIGN KEY ("article_id") REFERENCES "public"."articles"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "article_versions" ADD CONSTRAINT "article_versions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "content_costs" ADD CONSTRAINT "content_costs_article_id_articles_id_fk" FOREIGN KEY ("article_id") REFERENCES "public"."articles"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "content_plan_items" ADD CONSTRAINT "content_plan_items_plan_id_content_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."content_plans"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "content_plan_items" ADD CONSTRAINT "content_plan_items_keyword_id_keyword_suggestions_id_fk" FOREIGN KEY ("keyword_id") REFERENCES "public"."keyword_suggestions"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "content_plan_items" ADD CONSTRAINT "content_plan_items_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "content_plan_items" ADD CONSTRAINT "content_plan_items_article_id_articles_id_fk" FOREIGN KEY ("article_id") REFERENCES "public"."articles"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "content_plans" ADD CONSTRAINT "content_plans_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "content_proposals" ADD CONSTRAINT "content_proposals_article_id_articles_id_fk" FOREIGN KEY ("article_id") REFERENCES "public"."articles"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "content_proposals" ADD CONSTRAINT "content_proposals_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "content_proposals" ADD CONSTRAINT "content_proposals_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "magic_links" ADD CONSTRAINT "magic_links_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "magic_links" ADD CONSTRAINT "magic_links_article_id_articles_id_fk" FOREIGN KEY ("article_id") REFERENCES "public"."articles"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "media_renditions" ADD CONSTRAINT "media_renditions_media_asset_id_media_assets_id_fk" FOREIGN KEY ("media_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "media_usage" ADD CONSTRAINT "media_usage_media_asset_id_media_assets_id_fk" FOREIGN KEY ("media_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "redirects" ADD CONSTRAINT "redirects_article_id_articles_id_fk" FOREIGN KEY ("article_id") REFERENCES "public"."articles"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "redirects" ADD CONSTRAINT "redirects_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "review_comments" ADD CONSTRAINT "review_comments_article_id_articles_id_fk" FOREIGN KEY ("article_id") REFERENCES "public"."articles"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "schedule_runs" ADD CONSTRAINT "schedule_runs_schedule_id_content_schedules_id_fk" FOREIGN KEY ("schedule_id") REFERENCES "public"."content_schedules"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "schedule_runs" ADD CONSTRAINT "schedule_runs_article_id_articles_id_fk" FOREIGN KEY ("article_id") REFERENCES "public"."articles"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "structured_data" ADD CONSTRAINT "structured_data_article_id_articles_id_fk" FOREIGN KEY ("article_id") REFERENCES "public"."articles"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "experiment_insights" ADD CONSTRAINT "experiment_insights_experiment_id_marketing_experiments_id_fk" FOREIGN KEY ("experiment_id") REFERENCES "public"."marketing_experiments"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "experiment_results" ADD CONSTRAINT "experiment_results_experiment_id_marketing_experiments_id_fk" FOREIGN KEY ("experiment_id") REFERENCES "public"."marketing_experiments"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "ab_test_impressions" ADD CONSTRAINT "ab_test_impressions_test_id_ab_tests_id_fk" FOREIGN KEY ("test_id") REFERENCES "public"."ab_tests"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "alert_events" ADD CONSTRAINT "alert_events_alert_id_portal_alerts_id_fk" FOREIGN KEY ("alert_id") REFERENCES "public"."portal_alerts"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "alert_events" ADD CONSTRAINT "alert_events_user_id_portal_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."portal_users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "audience_sync_runs" ADD CONSTRAINT "audience_sync_runs_segment_id_audience_segments_id_fk" FOREIGN KEY ("segment_id") REFERENCES "public"."audience_segments"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "portal_alerts" ADD CONSTRAINT "portal_alerts_user_id_portal_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."portal_users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "portal_alerts" ADD CONSTRAINT "portal_alerts_campaign_id_ad_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."ad_campaigns"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "portal_user_modules" ADD CONSTRAINT "portal_user_modules_user_id_portal_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."portal_users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "portal_user_modules" ADD CONSTRAINT "portal_user_modules_campaign_id_ad_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."ad_campaigns"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "product_reviews" ADD CONSTRAINT "product_reviews_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "review_helpful_votes" ADD CONSTRAINT "review_helpful_votes_review_id_product_reviews_id_fk" FOREIGN KEY ("review_id") REFERENCES "public"."product_reviews"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "webhook_deliveries" ADD CONSTRAINT "webhook_deliveries_webhook_id_webhooks_id_fk" FOREIGN KEY ("webhook_id") REFERENCES "public"."webhooks"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "articles_status_idx" ON "articles" USING btree ("status");
--> statement-breakpoint
CREATE INDEX "articles_category_idx" ON "articles" USING btree ("category_id");
--> statement-breakpoint
CREATE INDEX "articles_published_at_idx" ON "articles" USING btree ("published_at");
--> statement-breakpoint
CREATE INDEX "conversions_created_at_idx" ON "conversions" USING btree ("created_at");
--> statement-breakpoint
CREATE INDEX "funnel_events_visitor_idx" ON "funnel_events" USING btree ("visitor_id");
--> statement-breakpoint
CREATE INDEX "funnel_events_created_at_idx" ON "funnel_events" USING btree ("created_at");
--> statement-breakpoint
CREATE INDEX "keyword_rankings_article_idx" ON "keyword_rankings" USING btree ("article_id");
--> statement-breakpoint
CREATE INDEX "keyword_rankings_checked_at_idx" ON "keyword_rankings" USING btree ("checked_at");
--> statement-breakpoint
CREATE INDEX "page_views_session_idx" ON "page_views" USING btree ("session_id");
--> statement-breakpoint
CREATE INDEX "page_views_created_at_idx" ON "page_views" USING btree ("created_at");
--> statement-breakpoint
CREATE INDEX "page_views_url_idx" ON "page_views" USING btree ("url");
--> statement-breakpoint
CREATE INDEX "page_views_traffic_type_idx" ON "page_views" USING btree ("traffic_type");
--> statement-breakpoint
CREATE INDEX "sessions_visitor_idx" ON "sessions" USING btree ("visitor_id");
--> statement-breakpoint
CREATE INDEX "sessions_traffic_type_idx" ON "sessions" USING btree ("traffic_type");
--> statement-breakpoint
CREATE INDEX "touchpoints_visitor_idx" ON "touchpoints" USING btree ("visitor_id");
--> statement-breakpoint
CREATE INDEX "touchpoints_session_idx" ON "touchpoints" USING btree ("session_id");
--> statement-breakpoint
CREATE INDEX "touchpoints_page_idx" ON "touchpoints" USING btree ("page");
--> statement-breakpoint
CREATE INDEX "abandoned_carts_email_idx" ON "abandoned_carts" USING btree ("email");
--> statement-breakpoint
CREATE INDEX "abandoned_carts_phone_idx" ON "abandoned_carts" USING btree ("phone");
--> statement-breakpoint
CREATE INDEX "abandoned_carts_token_idx" ON "abandoned_carts" USING btree ("recovery_token");
--> statement-breakpoint
CREATE INDEX "abandoned_carts_visitor_idx" ON "abandoned_carts" USING btree ("visitor_id");
--> statement-breakpoint
CREATE INDEX "customer_addresses_phone_idx" ON "customer_addresses" USING btree ("phone");
--> statement-breakpoint
CREATE INDEX "customer_addresses_hash_idx" ON "customer_addresses" USING btree ("address_hash");
--> statement-breakpoint
CREATE INDEX "customer_addresses_zip_idx" ON "customer_addresses" USING btree ("zip_code");
--> statement-breakpoint
CREATE INDEX "cust_addr_hash_phone_idx" ON "customer_addresses" USING btree ("address_hash","phone");
--> statement-breakpoint
CREATE INDEX "customer_history_phone_idx" ON "customer_history" USING btree ("phone");
--> statement-breakpoint
CREATE INDEX "customer_history_risk_idx" ON "customer_history" USING btree ("risk_level");
--> statement-breakpoint
CREATE INDEX "customer_history_risk_score_idx" ON "customer_history" USING btree ("risk_score");
--> statement-breakpoint
CREATE INDEX "customers_email_idx" ON "customers" USING btree ("email");
--> statement-breakpoint
CREATE INDEX "customers_fraud_score_idx" ON "customers" USING btree ("fraud_score");
--> statement-breakpoint
CREATE INDEX "customers_rfm_segment_idx" ON "customers" USING btree ("rfm_segment");
--> statement-breakpoint
CREATE INDEX "customers_sub_status_idx" ON "customers" USING btree ("subscription_status");
--> statement-breakpoint
CREATE INDEX "fb_event_log_event_name_idx" ON "fb_event_log" USING btree ("event_name");
--> statement-breakpoint
CREATE INDEX "fb_event_log_created_idx" ON "fb_event_log" USING btree ("created_at");
--> statement-breakpoint
CREATE INDEX "fb_event_log_order_idx" ON "fb_event_log" USING btree ("order_id");
--> statement-breakpoint
CREATE INDEX "fb_event_log_success_idx" ON "fb_event_log" USING btree ("success");
--> statement-breakpoint
CREATE INDEX "fb_log_event_created_idx" ON "fb_event_log" USING btree ("event_name","created_at");
--> statement-breakpoint
CREATE INDEX "fraud_profiles_phone_idx" ON "fraud_profiles" USING btree ("phone");
--> statement-breakpoint
CREATE INDEX "fraud_profiles_email_idx" ON "fraud_profiles" USING btree ("email");
--> statement-breakpoint
CREATE INDEX "fraud_profiles_ip_idx" ON "fraud_profiles" USING btree ("ip_address");
--> statement-breakpoint
CREATE INDEX "fraud_profiles_hash_idx" ON "fraud_profiles" USING btree ("address_hash");
--> statement-breakpoint
CREATE INDEX "fraud_profiles_active_idx" ON "fraud_profiles" USING btree ("is_active");
--> statement-breakpoint
CREATE INDEX "orders_created_at_idx" ON "orders" USING btree ("created_at");
--> statement-breakpoint
CREATE INDEX "orders_status_idx" ON "orders" USING btree ("status");
--> statement-breakpoint
CREATE INDEX "orders_utm_source_idx" ON "orders" USING btree ("utm_source");
--> statement-breakpoint
CREATE INDEX "orders_customer_idx" ON "orders" USING btree ("customer_id");
--> statement-breakpoint
CREATE INDEX "orders_woo_status_idx" ON "orders" USING btree ("woo_status");
--> statement-breakpoint
CREATE INDEX "orders_fraud_score_idx" ON "orders" USING btree ("fraud_score");
--> statement-breakpoint
CREATE INDEX "orders_phone_idx" ON "orders" USING btree ("phone");
--> statement-breakpoint
CREATE INDEX "orders_woo_order_id_idx" ON "orders" USING btree ("woo_order_id");
--> statement-breakpoint
CREATE INDEX "orders_visitor_id_idx" ON "orders" USING btree ("visitor_id");
--> statement-breakpoint
CREATE INDEX "orders_phone_created_idx" ON "orders" USING btree ("phone","created_at");
--> statement-breakpoint
CREATE INDEX "pending_conv_status_idx" ON "pending_conversions" USING btree ("status");
--> statement-breakpoint
CREATE INDEX "pending_conv_woo_idx" ON "pending_conversions" USING btree ("woo_order_id");
--> statement-breakpoint
CREATE INDEX "pending_conv_order_idx" ON "pending_conversions" USING btree ("order_id");
--> statement-breakpoint
CREATE INDEX "pending_conv_status_created_idx" ON "pending_conversions" USING btree ("status","created_at");
--> statement-breakpoint
CREATE INDEX "subscriptions_customer_idx" ON "subscriptions" USING btree ("customer_id");
--> statement-breakpoint
CREATE INDEX "subscriptions_woo_id_idx" ON "subscriptions" USING btree ("woo_subscription_id");
--> statement-breakpoint
CREATE INDEX "subscriptions_status_idx" ON "subscriptions" USING btree ("status");
--> statement-breakpoint
CREATE INDEX "subscriptions_phone_idx" ON "subscriptions" USING btree ("phone");
--> statement-breakpoint
CREATE INDEX "visitor_profiles_visitor_idx" ON "visitor_profiles" USING btree ("visitor_id");
--> statement-breakpoint
CREATE INDEX "cannibalization_keyword_idx" ON "cannibalization_reports" USING btree ("keyword");
--> statement-breakpoint
CREATE INDEX "cannibalization_created_idx" ON "cannibalization_reports" USING btree ("created_at");
--> statement-breakpoint
CREATE INDEX "content_costs_article_idx" ON "content_costs" USING btree ("article_id");
--> statement-breakpoint
CREATE INDEX "content_plan_items_plan_idx" ON "content_plan_items" USING btree ("plan_id");
--> statement-breakpoint
CREATE INDEX "content_plan_items_status_idx" ON "content_plan_items" USING btree ("status");
--> statement-breakpoint
CREATE INDEX "content_plan_items_publish_date_idx" ON "content_plan_items" USING btree ("publish_date");
--> statement-breakpoint
CREATE INDEX "content_plans_month_year_idx" ON "content_plans" USING btree ("month","year");
--> statement-breakpoint
CREATE INDEX "proposals_status_idx" ON "content_proposals" USING btree ("status");
--> statement-breakpoint
CREATE INDEX "proposals_scheduled_idx" ON "content_proposals" USING btree ("scheduled_date");
--> statement-breakpoint
CREATE INDEX "image_log_article_idx" ON "image_log" USING btree ("article_id");
--> statement-breakpoint
CREATE INDEX "image_log_category_idx" ON "image_log" USING btree ("motif_category");
--> statement-breakpoint
CREATE INDEX "image_log_created_idx" ON "image_log" USING btree ("created_at");
--> statement-breakpoint
CREATE INDEX "magic_links_token_idx" ON "magic_links" USING btree ("token");
--> statement-breakpoint
CREATE INDEX "magic_links_article_idx" ON "magic_links" USING btree ("article_id");
--> statement-breakpoint
CREATE INDEX "tracked_keywords_keyword_idx" ON "tracked_keywords" USING btree ("keyword");
--> statement-breakpoint
CREATE INDEX "tracked_keywords_article_idx" ON "tracked_keywords" USING btree ("article_id");
--> statement-breakpoint
CREATE INDEX "tracked_keywords_active_idx" ON "tracked_keywords" USING btree ("is_active");
--> statement-breakpoint
CREATE INDEX "ad_variants_creative_idx" ON "ad_creative_variants" USING btree ("creative_id");
--> statement-breakpoint
CREATE INDEX "ad_variants_campaign_idx" ON "ad_creative_variants" USING btree ("campaign_id");
--> statement-breakpoint
CREATE INDEX "ad_variants_utm_idx" ON "ad_creative_variants" USING btree ("utm_content");
--> statement-breakpoint
CREATE INDEX "ad_variants_adset_idx" ON "ad_creative_variants" USING btree ("ad_set_id");
--> statement-breakpoint
CREATE INDEX "ad_creatives_campaign_idx" ON "ad_creatives" USING btree ("campaign_id");
--> statement-breakpoint
CREATE INDEX "ad_level_perf_platform_ad_date_idx" ON "ad_level_performance" USING btree ("platform","ad_id","date");
--> statement-breakpoint
CREATE INDEX "ad_level_perf_campaign_date_idx" ON "ad_level_performance" USING btree ("campaign_id","date");
--> statement-breakpoint
CREATE UNIQUE INDEX "ad_level_perf_platform_ad_date_uniq" ON "ad_level_performance" USING btree ("platform","ad_id","date");
--> statement-breakpoint
CREATE INDEX "ad_perf_variant_date_idx" ON "ad_performance_snapshots" USING btree ("variant_id","date");
--> statement-breakpoint
CREATE INDEX "ad_search_terms_term_date_idx" ON "ad_search_terms" USING btree ("search_term","date");
--> statement-breakpoint
CREATE INDEX "ad_search_terms_campaign_date_idx" ON "ad_search_terms" USING btree ("campaign_id","date");
--> statement-breakpoint
CREATE UNIQUE INDEX "ad_search_terms_term_campaign_date_uniq" ON "ad_search_terms" USING btree ("search_term","campaign_id","date");
--> statement-breakpoint
CREATE INDEX "ad_sets_campaign_idx" ON "ad_sets" USING btree ("campaign_id");
--> statement-breakpoint
CREATE INDEX "ad_sets_format_idx" ON "ad_sets" USING btree ("format");
--> statement-breakpoint
CREATE INDEX "ad_spend_platform_date_idx" ON "ad_spend" USING btree ("platform","date");
--> statement-breakpoint
CREATE INDEX "ad_spend_campaign_idx" ON "ad_spend" USING btree ("campaign_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "ad_spend_platform_campaign_date_uniq" ON "ad_spend" USING btree ("platform","campaign_id","date");
--> statement-breakpoint
CREATE INDEX "ai_proposals_status_idx" ON "ai_strategy_proposals" USING btree ("status");
--> statement-breakpoint
CREATE INDEX "ai_proposals_type_idx" ON "ai_strategy_proposals" USING btree ("proposal_type");
--> statement-breakpoint
CREATE INDEX "ai_proposals_priority_idx" ON "ai_strategy_proposals" USING btree ("priority");
--> statement-breakpoint
CREATE INDEX "campaign_lp_campaign_idx" ON "campaign_landing_pages" USING btree ("campaign_id");
--> statement-breakpoint
CREATE INDEX "click_events_variant_idx" ON "click_events" USING btree ("variant_id");
--> statement-breakpoint
CREATE INDEX "click_events_campaign_idx" ON "click_events" USING btree ("campaign_id");
--> statement-breakpoint
CREATE INDEX "click_events_created_idx" ON "click_events" USING btree ("created_at");
--> statement-breakpoint
CREATE INDEX "creative_assets_project_idx" ON "creative_assets" USING btree ("project_id");
--> statement-breakpoint
CREATE INDEX "creative_assets_type_idx" ON "creative_assets" USING btree ("type");
--> statement-breakpoint
CREATE INDEX "creative_assets_platform_idx" ON "creative_assets" USING btree ("platform");
--> statement-breakpoint
CREATE INDEX "creative_projects_status_idx" ON "creative_projects" USING btree ("status");
--> statement-breakpoint
CREATE INDEX "exp_insights_experiment_idx" ON "experiment_insights" USING btree ("experiment_id");
--> statement-breakpoint
CREATE INDEX "exp_insights_type_idx" ON "experiment_insights" USING btree ("insight_type");
--> statement-breakpoint
CREATE INDEX "exp_results_experiment_idx" ON "experiment_results" USING btree ("experiment_id");
--> statement-breakpoint
CREATE INDEX "exp_results_date_idx" ON "experiment_results" USING btree ("date");
--> statement-breakpoint
CREATE INDEX "impression_events_variant_idx" ON "impression_events" USING btree ("variant_id");
--> statement-breakpoint
CREATE INDEX "impression_events_campaign_idx" ON "impression_events" USING btree ("campaign_id");
--> statement-breakpoint
CREATE INDEX "impression_events_created_idx" ON "impression_events" USING btree ("created_at");
--> statement-breakpoint
CREATE INDEX "impression_events_impression_id_idx" ON "impression_events" USING btree ("impression_id");
--> statement-breakpoint
CREATE INDEX "mkt_experiments_status_idx" ON "marketing_experiments" USING btree ("status");
--> statement-breakpoint
CREATE INDEX "mkt_experiments_product_idx" ON "marketing_experiments" USING btree ("product_slug");
--> statement-breakpoint
CREATE INDEX "mkb_category_idx" ON "marketing_knowledge_base" USING btree ("category");
--> statement-breakpoint
CREATE INDEX "mkb_active_idx" ON "marketing_knowledge_base" USING btree ("is_active");
--> statement-breakpoint
CREATE INDEX "mkb_hypothesis_status_idx" ON "marketing_knowledge_base" USING btree ("hypothesis_status");
--> statement-breakpoint
CREATE INDEX "mkr_research_date_idx" ON "marketing_research_log" USING btree ("research_date");
--> statement-breakpoint
CREATE UNIQUE INDEX "product_economics_slug_idx" ON "product_economics" USING btree ("product_slug");
--> statement-breakpoint
CREATE INDEX "product_ref_images_angle_idx" ON "product_reference_images" USING btree ("angle");
--> statement-breakpoint
CREATE INDEX "video_render_status_idx" ON "video_render_jobs" USING btree ("status");
--> statement-breakpoint
CREATE INDEX "video_render_campaign_idx" ON "video_render_jobs" USING btree ("campaign_id");
--> statement-breakpoint
CREATE INDEX "webhook_sync_log_created_idx" ON "webhook_sync_log" USING btree ("created_at");
--> statement-breakpoint
CREATE INDEX "ab_impressions_test_idx" ON "ab_test_impressions" USING btree ("test_id");
--> statement-breakpoint
CREATE INDEX "ab_impressions_visitor_idx" ON "ab_test_impressions" USING btree ("visitor_id");
--> statement-breakpoint
CREATE INDEX "ab_tests_status_idx" ON "ab_tests" USING btree ("status");
--> statement-breakpoint
CREATE INDEX "ab_tests_page_idx" ON "ab_tests" USING btree ("page");
--> statement-breakpoint
CREATE INDEX "admin_notif_read_idx" ON "admin_notifications" USING btree ("is_read");
--> statement-breakpoint
CREATE INDEX "admin_notif_created_idx" ON "admin_notifications" USING btree ("created_at");
--> statement-breakpoint
CREATE INDEX "admin_notif_type_idx" ON "admin_notifications" USING btree ("type");
--> statement-breakpoint
CREATE INDEX "ai_citation_keyword_idx" ON "ai_citation_checks" USING btree ("keyword");
--> statement-breakpoint
CREATE INDEX "ai_citation_checked_idx" ON "ai_citation_checks" USING btree ("checked_at");
--> statement-breakpoint
CREATE INDEX "alert_events_user_idx" ON "alert_events" USING btree ("user_id");
--> statement-breakpoint
CREATE INDEX "alert_events_read_idx" ON "alert_events" USING btree ("read");
--> statement-breakpoint
CREATE INDEX "alert_events_created_idx" ON "alert_events" USING btree ("created_at");
--> statement-breakpoint
CREATE INDEX "audience_segments_active_idx" ON "audience_segments" USING btree ("is_active");
--> statement-breakpoint
CREATE INDEX "audience_segments_type_idx" ON "audience_segments" USING btree ("segment_type");
--> statement-breakpoint
CREATE INDEX "audience_sync_runs_segment_idx" ON "audience_sync_runs" USING btree ("segment_id");
--> statement-breakpoint
CREATE INDEX "audience_sync_runs_status_idx" ON "audience_sync_runs" USING btree ("status");
--> statement-breakpoint
CREATE INDEX "audit_logs_created_at_idx" ON "audit_logs" USING btree ("created_at");
--> statement-breakpoint
CREATE INDEX "audit_logs_action_idx" ON "audit_logs" USING btree ("action");
--> statement-breakpoint
CREATE INDEX "audit_logs_entity_type_idx" ON "audit_logs" USING btree ("entity_type");
--> statement-breakpoint
CREATE INDEX "audit_logs_admin_user_idx" ON "audit_logs" USING btree ("admin_user");
--> statement-breakpoint
CREATE INDEX "dropout_profiles_visitor_idx" ON "dropout_profiles" USING btree ("visitor_id");
--> statement-breakpoint
CREATE INDEX "dropout_profiles_session_idx" ON "dropout_profiles" USING btree ("session_id");
--> statement-breakpoint
CREATE INDEX "dropout_profiles_hypothesis_idx" ON "dropout_profiles" USING btree ("hypothesis_category");
--> statement-breakpoint
CREATE INDEX "dropout_profiles_converted_idx" ON "dropout_profiles" USING btree ("converted");
--> statement-breakpoint
CREATE INDEX "dropout_profiles_cluster_idx" ON "dropout_profiles" USING btree ("visitor_cluster");
--> statement-breakpoint
CREATE INDEX "exit_intent_chats_visitor_idx" ON "exit_intent_chats" USING btree ("visitor_id");
--> statement-breakpoint
CREATE INDEX "exit_intent_chats_outcome_idx" ON "exit_intent_chats" USING btree ("outcome");
--> statement-breakpoint
CREATE INDEX "ga4_cache_property_date_idx" ON "ga4_daily_cache" USING btree ("property_id","date");
--> statement-breakpoint
CREATE INDEX "hypothesis_perf_category_idx" ON "hypothesis_performance" USING btree ("hypothesis_category");
--> statement-breakpoint
CREATE INDEX "hypothesis_perf_cluster_idx" ON "hypothesis_performance" USING btree ("cluster_id");
--> statement-breakpoint
CREATE INDEX "ml_model_versions_type_idx" ON "ml_model_versions" USING btree ("model_type");
--> statement-breakpoint
CREATE INDEX "ml_model_versions_active_idx" ON "ml_model_versions" USING btree ("active");
--> statement-breakpoint
CREATE INDEX "orb_conversations_session_idx" ON "orb_conversations" USING btree ("session_id");
--> statement-breakpoint
CREATE INDEX "orb_conversations_created_idx" ON "orb_conversations" USING btree ("created_at");
--> statement-breakpoint
CREATE INDEX "orb_memory_category_idx" ON "orb_memory" USING btree ("category");
--> statement-breakpoint
CREATE INDEX "orb_notifications_read_idx" ON "orb_notifications" USING btree ("read");
--> statement-breakpoint
CREATE INDEX "orb_notifications_created_idx" ON "orb_notifications" USING btree ("created_at");
--> statement-breakpoint
CREATE INDEX "partners_email_idx" ON "partners" USING btree ("email");
--> statement-breakpoint
CREATE INDEX "partners_active_idx" ON "partners" USING btree ("is_active");
--> statement-breakpoint
CREATE INDEX "portal_alerts_user_idx" ON "portal_alerts" USING btree ("user_id");
--> statement-breakpoint
CREATE INDEX "portal_user_modules_user_idx" ON "portal_user_modules" USING btree ("user_id");
--> statement-breakpoint
CREATE INDEX "reports_status_idx" ON "reports" USING btree ("status");
--> statement-breakpoint
CREATE INDEX "reports_created_at_idx" ON "reports" USING btree ("created_at");
--> statement-breakpoint
CREATE INDEX "system_events_created_at_idx" ON "system_events" USING btree ("created_at");
--> statement-breakpoint
CREATE INDEX "visitor_clusters_cluster_id_idx" ON "visitor_clusters" USING btree ("cluster_id");
