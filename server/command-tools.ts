import { db } from "./db";
import { sql } from "drizzle-orm";
import { storage } from "./storage";
import { logger } from "./logger";
import type OpenAI from "openai";

async function withRetry<T>(
  fn: () => Promise<T>,
  opts: { maxAttempts?: number; toolName?: string } = {}
): Promise<T> {
  const maxAttempts = opts.maxAttempts ?? 2;
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const isTransient =
        err instanceof Error &&
        (/ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EPIPE|ECONNRESET|503|502|429|timeout/i.test(err.message));
      if (!isTransient || attempt >= maxAttempts) {
        break;
      }
      const delay = Math.min(1000 * Math.pow(2, attempt - 1), 4000);
      logger.warn("CommandTools", `Retry ${attempt}/${maxAttempts} for ${opts.toolName || 'tool'} after transient error: ${(err as Error).message}. Waiting ${delay}ms`);
      await new Promise(r => setTimeout(r, delay));
    }
  }
  throw lastError;
}

function buildToolErrorResponse(toolName: string, error: unknown, suggestions: string[]): Record<string, unknown> {
  const msg = error instanceof Error ? error.message : String(error);
  logger.error("CommandTools", `Tool "${toolName}" failed: ${msg}`);
  return {
    error: `Verktøyet "${toolName}" feilet: ${msg}`,
    suggestions,
  };
}

export const COMMAND_TOOLS: OpenAI.Chat.Completions.ChatCompletionTool[] = [
  {
    type: "function",
    function: {
      name: "navigate_to",
      description: "Naviger brukeren til en bestemt side i admin-panelet.",
      parameters: {
        type: "object",
        properties: {
          tab: { type: "string", description: "Hoved-tab eller subseksjon: dashboard, kampanjer, analyse, ordre, innhold, ytelse, drift, produksjon, innstillinger, seo, ordreliste, kunder, utm, svindel, bibliotek, kalender, kreativt-verksted, ab-testing, malgrupper, nyhetsbrev, partnere, trafikk, innholdsytelse, besokere, sporing, anmeldelser, portal, sider" },
          expandedView: { type: "string", description: "Optional: underview inni tabben" },
          filter: { type: "object", description: "Optional: filter-parametere for forhåndsfiltrering (f.eks. status, dato, søketekst)" },
        },
        required: ["tab"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_kpis",
      description: "Hent KPIer for en gitt periode: omsetning, ordrer, besøkende, konverteringer",
      parameters: {
        type: "object",
        properties: {
          days: { type: "number", description: "Antall dager tilbake (default 30)" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_campaigns",
      description: "Hent alle annonsekampanjer med status, forbruk og ROAS",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "get_segments",
      description: "Hent alle målgruppe-segmenter",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "get_orders",
      description: "Hent ordrestatistikk for en gitt periode",
      parameters: {
        type: "object",
        properties: {
          days: { type: "number", description: "Antall dager tilbake (default 7)" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_content_status",
      description: "Hent status for innholdspipeline: artikler, kalenderhull, ventende publiseringer",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "get_tracking_health",
      description: "Hent sporings-helse: FB CAPI suksessrate, EMQ-score",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "get_fraud_alerts",
      description: "Hent aktive svindelvarsler og høyrisiko-ordrer",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "create_segment",
      description: "Opprett et nytt målgruppe-segment. Krever bekreftelse fra bruker.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "Navn på segmentet" },
          rules: { type: "array", items: { type: "object", properties: { field: { type: "string" }, operator: { type: "string" }, value: { type: "string" } } }, description: "Regler for segmentet" },
        },
        required: ["name", "rules"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "plan_article",
      description: "Legg til en artikkel i innholdsplanen. Krever bekreftelse.",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "Artikkeltittel" },
          keyword: { type: "string", description: "Målsøkeord" },
          scheduledDate: { type: "string", description: "Planlagt dato (YYYY-MM-DD)" },
        },
        required: ["title"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "set_reminder",
      description: "Sett opp en påminnelse for fremtiden",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "Kort beskrivelse" },
          description: { type: "string", description: "Detaljert beskrivelse" },
          dueAt: { type: "string", description: "ISO-dato" },
          actionType: { type: "string", description: "Type: check_campaign_roas, review_content_plan, sync_woocommerce, investigate_anomaly" },
        },
        required: ["title", "dueAt"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_reminders",
      description: "Hent aktive påminnelser",
      parameters: {
        type: "object",
        properties: {
          status: { type: "string", description: "Filter: pending, snoozed, completed, dismissed" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "save_insight",
      description: "Lagre en innsikt i kunnskapsbasen",
      parameters: {
        type: "object",
        properties: {
          content: { type: "string", description: "Innholdet" },
          category: { type: "string", description: "Kategori: performance, audience, content, strategy, pricing" },
          confidence: { type: "number", description: "Konfidens 0-1" },
        },
        required: ["content", "category"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_knowledge",
      description: "Søk i kunnskapsbasen",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Søkeord" },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "sync_woocommerce",
      description: "Trigger manuell WooCommerce-synkronisering",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "trigger_ai_analysis",
      description: "Kjør AI-strategianalyse",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "search_articles",
      description: "Søk etter artikler basert på tittel, slug eller nøkkelord",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Søketekst" },
          status: { type: "string", description: "Filter etter status: published, draft, scheduled" },
          limit: { type: "number", description: "Maks antall resultater (default 10)" },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_article_detail",
      description: "Hent full artikkeldetalj med scores, visninger og metadata",
      parameters: {
        type: "object",
        properties: {
          articleId: { type: "string", description: "Artikkel-ID" },
        },
        required: ["articleId"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "edit_article_content",
      description: "Gjør AI-endringer i en navngitt artikkel. Endringen versjoneres automatisk. Krever bekreftelse.",
      parameters: {
        type: "object",
        properties: {
          articleId: { type: "string", description: "Artikkel-ID" },
          changes: {
            type: "object",
            properties: {
              title: { type: "string" },
              content: { type: "string" },
              excerpt: { type: "string" },
              metaTitle: { type: "string" },
              metaDescription: { type: "string" },
              keywords: { type: "string" },
            },
            description: "Felt å endre",
          },
          reason: { type: "string", description: "Kort beskrivelse av endringen" },
        },
        required: ["articleId", "changes", "reason"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_article_scores",
      description: "Hent SEO-scorer og ytelses-data for artikler",
      parameters: {
        type: "object",
        properties: {
          limit: { type: "number", description: "Maks antall (default 10)" },
          sortBy: { type: "string", description: "Sorter etter: seo_score, views, created_at" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_analytics_summary",
      description: "Hent analytisk sammendrag: trafikk, konverteringer, topp-sider, kilder",
      parameters: {
        type: "object",
        properties: {
          days: { type: "number", description: "Antall dager (default 7)" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_pipeline_settings",
      description: "Hent gjeldende innstillinger for innholdspipeline",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "update_pipeline_settings",
      description: "Endre pipeline-innstillinger som publiseringsfrekvens, dager, genererings-tid. Krever bekreftelse.",
      parameters: {
        type: "object",
        properties: {
          articlesPerWeek: { type: "number", description: "Artikler per uke" },
          publishDays: { type: "string", description: "Publiseringsdager (kommaseparert)" },
          generationHour: { type: "number", description: "Time for auto-generering (0-23)" },
          defaultTone: { type: "string", description: "Standard tone" },
          defaultLength: { type: "string", description: "Standard lengde: short, medium, long" },
          focusKeywords: { type: "string", description: "Fokussøkeord (kommaseparert)" },
          focusTopics: { type: "string", description: "Fokustemaer (kommaseparert)" },
          autoPublish: { type: "boolean", description: "Auto-publiser" },
          styleGuide: { type: "string", description: "Stilguide-tekst" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "create_content_plan_item",
      description: "Legg til et element i innholdskalenderen",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "Tittel" },
          keyword: { type: "string", description: "Søkeord" },
          scheduledDate: { type: "string", description: "Dato (YYYY-MM-DD)" },
          contentType: { type: "string", description: "Type: informational, transactional, comparison, seasonal" },
        },
        required: ["title"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "trigger_pipeline_action",
      description: "Start spesifikke pipeline-jobber",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", description: "Handling: score_articles, generate_proposals, research_keywords" },
        },
        required: ["action"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "web_research",
      description: "Søk på nett etter studier, artikler, konkurrentanalyse og dokumentasjon. Bruk dette for å underbygge forslag med faktisk research.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Søketekst på norsk eller engelsk" },
          type: { type: "string", description: "Type: study, competitor, documentation, inspiration, general" },
        },
        required: ["query"],
      },
    },
  },
];

function safeDaysInterval(days: number) {
  const d = Math.max(1, Math.min(365, Math.floor(days)));
  return sql`make_interval(days => ${d})`;
}

export async function executeCommandTool(name: string, args: Record<string, unknown>): Promise<unknown> {
  logger.info("CommandTools", `Executing ${name}`, { args });

  switch (name) {
    case "navigate_to":
      return { action: "navigate", tab: args.tab, expandedView: args.expandedView, filter: args.filter };

    case "get_kpis": {
      const days = Number(args.days) || 30;
      const [orderStats] = (await db.execute(sql`
        SELECT COUNT(*)::int as total_orders,
          COUNT(*) FILTER (WHERE status='completed')::int as completed,
          COALESCE(SUM(CASE WHEN status='completed' THEN total::numeric ELSE 0 END),0)::numeric as revenue,
          COALESCE(AVG(CASE WHEN status='completed' THEN total::numeric END),0)::numeric as aov
        FROM orders WHERE created_at > NOW() - ${safeDaysInterval(days)}
      `)).rows as any[];
      const [visitors] = (await db.execute(sql`
        SELECT COUNT(DISTINCT visitor_id)::int as unique_visitors, COUNT(*)::int as pageviews
        FROM page_views WHERE viewed_at > NOW() - ${safeDaysInterval(days)}
      `)).rows as any[];
      const [convs] = (await db.execute(sql`
        SELECT COUNT(*)::int as conversions FROM conversions WHERE converted_at > NOW() - ${safeDaysInterval(days)}
      `)).rows as any[];
      return {
        period: `${days}d`,
        revenue: Math.round(Number(orderStats?.revenue || 0)),
        orders: orderStats?.total_orders || 0,
        completed: orderStats?.completed || 0,
        aov: Math.round(Number(orderStats?.aov || 0)),
        visitors: visitors?.unique_visitors || 0,
        pageviews: visitors?.pageviews || 0,
        conversions: convs?.conversions || 0,
        conversionRate: visitors?.unique_visitors > 0
          ? Math.round((convs?.conversions / visitors.unique_visitors) * 10000) / 100
          : 0,
      };
    }

    case "get_campaigns": {
      const campaigns = (await db.execute(sql`
        SELECT id, name, status, platform, total_spend, total_conversions, roas, cpa, created_at
        FROM ad_campaigns ORDER BY created_at DESC LIMIT 10
      `)).rows || [];
      return campaigns;
    }

    case "get_segments": {
      const segments = (await db.execute(sql`
        SELECT id, name, segment_type, estimated_size, is_active, created_at
        FROM audience_segments ORDER BY created_at DESC LIMIT 10
      `)).rows || [];
      return segments;
    }

    case "get_orders": {
      const days = Number(args.days) || 7;
      const rows = (await db.execute(sql`
        SELECT status, COUNT(*)::int as count,
          COALESCE(SUM(total::numeric),0)::numeric as revenue
        FROM orders WHERE created_at > NOW() - ${safeDaysInterval(days)}
        GROUP BY status
      `)).rows || [];
      return { period: `${days}d`, byStatus: rows };
    }

    case "get_content_status": {
      const [stats] = (await db.execute(sql`
        SELECT
          COUNT(*) FILTER (WHERE status='published')::int as published,
          COUNT(*) FILTER (WHERE status='draft')::int as drafts,
          COUNT(*) FILTER (WHERE status='scheduled')::int as scheduled
        FROM articles
      `)).rows as any[];
      const gaps = await getCalendarGaps();
      return { ...stats, calendarGaps: gaps };
    }

    case "get_tracking_health": {
      const [stats] = (await db.execute(sql`
        SELECT COUNT(*)::int as total,
          COUNT(*) FILTER (WHERE success = true)::int as succeeded,
          ROUND(AVG(emq_score)::numeric, 1) as avg_emq
        FROM fb_event_log WHERE created_at > NOW() - INTERVAL '7 days'
      `)).rows as any[];
      const total = stats?.total || 0;
      const succeeded = stats?.succeeded || 0;
      return {
        totalEvents: total,
        successRate: total > 0 ? Math.round((succeeded / total) * 1000) / 10 : 0,
        avgEmqScore: Number(stats?.avg_emq || 0),
      };
    }

    case "get_fraud_alerts": {
      const profiles = (await db.execute(sql`
        SELECT phone, risk_score, risk_level, flags, created_at
        FROM fraud_profiles WHERE risk_level IN ('high', 'critical')
        ORDER BY created_at DESC LIMIT 5
      `)).rows || [];
      return profiles;
    }

    case "create_segment": {
      const segName = String(args.name);
      const rules = args.rules as Array<{ field: string; operator: string; value: string }>;
      return {
        action: "confirm",
        type: "create_segment",
        message: `Vil du opprette segmentet "${segName}" med ${rules.length} regler?`,
        payload: { name: segName, rules },
      };
    }

    case "plan_article": {
      const title = String(args.title);
      return {
        action: "confirm",
        type: "plan_article",
        message: `Vil du legge til "${title}" i innholdsplanen?`,
        payload: { title, keyword: args.keyword, scheduledDate: args.scheduledDate },
      };
    }

    case "set_reminder": {
      const reminder = await storage.createAiReminder({
        title: String(args.title),
        description: String(args.description || ""),
        dueAt: new Date(String(args.dueAt)),
        status: "pending",
        actionType: args.actionType ? String(args.actionType) : null,
        actionPayload: null,
        createdBy: "ai",
      });
      return { success: true, reminder: { id: reminder.id, title: reminder.title, dueAt: reminder.dueAt } };
    }

    case "get_reminders": {
      const status = args.status ? String(args.status) : "pending";
      const reminders = await storage.getAiReminders(status);
      return reminders.map(r => ({ id: r.id, title: r.title, dueAt: r.dueAt, status: r.status, actionType: r.actionType }));
    }

    case "save_insight": {
      await db.execute(sql`
        INSERT INTO marketing_knowledge_base (category, content, source, confidence, hypothesis_status)
        VALUES (${String(args.category)}, ${String(args.content)}, 'command-chat', ${Number(args.confidence || 0.7)}, 'untested')
      `);
      return { success: true, message: "Innsikt lagret i kunnskapsbasen" };
    }

    case "search_knowledge": {
      const query = String(args.query);
      const results = (await db.execute(sql`
        SELECT content, category, confidence, created_at
        FROM marketing_knowledge_base
        WHERE content ILIKE ${'%' + query + '%'} OR category ILIKE ${'%' + query + '%'}
        ORDER BY created_at DESC LIMIT 5
      `)).rows || [];
      return results;
    }

    case "sync_woocommerce":
      return {
        action: "confirm",
        type: "sync_woocommerce",
        message: "Vil du starte en manuell WooCommerce-synkronisering nå?",
        payload: {},
      };

    case "trigger_ai_analysis":
      return {
        action: "confirm",
        type: "trigger_ai_analysis",
        message: "Vil du kjøre en AI-strategianalyse basert på siste data?",
        payload: {},
      };

    case "search_articles": {
      const q = String(args.query);
      const statusFilter = args.status ? String(args.status) : undefined;
      const limit = Number(args.limit) || 10;
      let query;
      if (statusFilter) {
        query = await db.execute(sql`
          SELECT id, title, slug, status, views, seo_score, keywords, published_at, created_at, category_id
          FROM articles
          WHERE (title ILIKE ${'%' + q + '%'} OR slug ILIKE ${'%' + q + '%'} OR keywords ILIKE ${'%' + q + '%'})
          AND status = ${statusFilter}
          ORDER BY created_at DESC
          LIMIT ${limit}
        `);
      } else {
        query = await db.execute(sql`
          SELECT id, title, slug, status, views, seo_score, keywords, published_at, created_at, category_id
          FROM articles
          WHERE (title ILIKE ${'%' + q + '%'} OR slug ILIKE ${'%' + q + '%'} OR keywords ILIKE ${'%' + q + '%'})
          ORDER BY created_at DESC
          LIMIT ${limit}
        `);
      }
      const results = query.rows || [];
      return { query: q, count: results.length, articles: results };
    }

    case "get_article_detail": {
      const article = await storage.getArticleById(String(args.articleId));
      if (!article) return { error: "Artikkel ikke funnet" };
      return {
        id: article.id,
        title: article.title,
        slug: article.slug,
        status: article.status,
        excerpt: article.excerpt,
        content: article.content?.substring(0, 3000),
        metaTitle: article.metaTitle,
        metaDescription: article.metaDescription,
        keywords: article.keywords,
        views: article.views,
        seoScore: article.seoScore,
        publishedAt: article.publishedAt,
        categoryId: article.categoryId,
        version: article.version,
      };
    }

    case "edit_article_content": {
      const articleId = String(args.articleId);
      const changes = args.changes as Record<string, string>;
      const reason = String(args.reason || "AI-redigering");
      return {
        action: "confirm",
        type: "edit_article",
        message: `Vil du oppdatere artikkelen? Endring: ${reason}`,
        payload: { articleId, changes, reason },
      };
    }

    case "get_article_scores": {
      const limit = Number(args.limit) || 10;
      const sortBy = args.sortBy;
      const orderClause = sortBy === "views" 
        ? sql`views DESC NULLS LAST`
        : sortBy === "seo_score"
        ? sql`seo_score DESC NULLS LAST`
        : sql`created_at DESC NULLS LAST`;
      const results = (await db.execute(sql`
        SELECT id, title, slug, status, views, seo_score, keywords, published_at
        FROM articles
        WHERE status = 'published'
        ORDER BY ${orderClause}
        LIMIT ${limit}
      `)).rows || [];
      return results;
    }

    case "get_analytics_summary": {
      const days = Number(args.days) || 7;
      const [visitors] = (await db.execute(sql`
        SELECT COUNT(DISTINCT visitor_id)::int as unique_visitors,
          COUNT(*)::int as pageviews
        FROM page_views WHERE viewed_at > NOW() - ${safeDaysInterval(days)}
      `)).rows as any[];
      const [convs] = (await db.execute(sql`
        SELECT COUNT(*)::int as conversions FROM conversions WHERE converted_at > NOW() - ${safeDaysInterval(days)}
      `)).rows as any[];
      const topPages = (await db.execute(sql`
        SELECT page_path, COUNT(*)::int as views
        FROM page_views WHERE viewed_at > NOW() - ${safeDaysInterval(days)}
        GROUP BY page_path ORDER BY views DESC LIMIT 5
      `)).rows || [];
      const sources = (await db.execute(sql`
        SELECT COALESCE(utm_source, 'direct') as source, COUNT(*)::int as sessions
        FROM sessions WHERE created_at > NOW() - ${safeDaysInterval(days)}
        GROUP BY utm_source ORDER BY sessions DESC LIMIT 5
      `)).rows || [];
      return {
        period: `${days}d`,
        visitors: visitors?.unique_visitors || 0,
        pageviews: visitors?.pageviews || 0,
        conversions: convs?.conversions || 0,
        conversionRate: visitors?.unique_visitors > 0
          ? Math.round((convs?.conversions / visitors.unique_visitors) * 10000) / 100
          : 0,
        topPages,
        sources,
      };
    }

    case "get_pipeline_settings": {
      const [settings] = (await db.execute(sql`
        SELECT articles_per_week, focus_keywords, focus_topics, default_tone, default_length,
          publish_days, generation_hour, auto_publish, style_guide, content_phase,
          brand_mention_level, image_preference, research_enabled
        FROM pipeline_settings LIMIT 1
      `)).rows as any[];
      return settings || { error: "Ingen pipeline-innstillinger funnet" };
    }

    case "update_pipeline_settings": {
      const updates: Record<string, unknown> = {};
      if (args.articlesPerWeek !== undefined) updates.articles_per_week = Number(args.articlesPerWeek);
      if (args.publishDays !== undefined) updates.publish_days = String(args.publishDays);
      if (args.generationHour !== undefined) updates.generation_hour = Number(args.generationHour);
      if (args.defaultTone !== undefined) updates.default_tone = String(args.defaultTone);
      if (args.defaultLength !== undefined) updates.default_length = String(args.defaultLength);
      if (args.focusKeywords !== undefined) updates.focus_keywords = String(args.focusKeywords);
      if (args.focusTopics !== undefined) updates.focus_topics = String(args.focusTopics);
      if (args.autoPublish !== undefined) updates.auto_publish = Boolean(args.autoPublish);
      if (args.styleGuide !== undefined) updates.style_guide = String(args.styleGuide);
      return {
        action: "confirm",
        type: "update_pipeline_settings",
        message: `Vil du oppdatere pipeline-innstillingene? Endringer: ${Object.keys(updates).join(", ")}`,
        payload: updates,
      };
    }

    case "create_content_plan_item": {
      const title = String(args.title);
      await db.execute(sql`
        INSERT INTO content_plan_items (title, keyword, status, content_type, scheduled_date, source)
        VALUES (${title}, ${args.keyword ? String(args.keyword) : null}, 'suggested', ${args.contentType ? String(args.contentType) : 'informational'}, ${args.scheduledDate ? String(args.scheduledDate) : null}, 'command-chat')
      `);
      return { success: true, message: `"${title}" lagt til i innholdskalenderen` };
    }

    case "trigger_pipeline_action": {
      const action = String(args.action);
      return {
        action: "confirm",
        type: "trigger_pipeline_action",
        message: `Vil du kjøre pipeline-handlingen: ${action}?`,
        payload: { action },
      };
    }

    case "web_research": {
      const query = String(args.query);
      const searchType = String(args.type || "general");
      return {
        action: "research",
        query,
        type: searchType,
        note: "Web research requested — results will be provided by the system",
      };
    }

    default:
      return { error: `Ukjent verktøy: ${name}` };
  }
}

async function getCalendarGaps(): Promise<string[]> {
  try {
    const calendarResult = await db.execute(sql`
      SELECT scheduled_at::date as day
      FROM articles
      WHERE status = 'scheduled'
        AND scheduled_at >= CURRENT_DATE
        AND scheduled_at < CURRENT_DATE + INTERVAL '14 days'
      ORDER BY scheduled_at
    `);
    const scheduledDays = new Set((calendarResult.rows || []).map((r: any) => r.day));
    const gaps: string[] = [];
    const today = new Date();
    for (let i = 0; i < 14; i++) {
      const d = new Date(today);
      d.setDate(d.getDate() + i);
      const dayStr = d.toISOString().split("T")[0];
      const dayOfWeek = d.getDay();
      if (dayOfWeek !== 0 && dayOfWeek !== 6 && !scheduledDays.has(dayStr)) {
        gaps.push(dayStr);
      }
    }
    return gaps.slice(0, 5);
  } catch (err) {
    logger.warn("CommandTools", `Failed to get calendar gaps: ${err instanceof Error ? err.message : String(err)}`);
    return [];
  }
}

export async function gatherProactiveBrief(): Promise<string> {
  const parts: string[] = [];

  try {
    const [orderStats] = (await db.execute(sql`
      SELECT COUNT(*)::int as total,
        COALESCE(SUM(CASE WHEN status='completed' THEN total::numeric ELSE 0 END),0)::numeric as revenue
      FROM orders WHERE created_at > NOW() - INTERVAL '7 days'
    `)).rows as any[];
    parts.push(`Siste 7 dager: ${orderStats?.total || 0} ordrer, ${Math.round(Number(orderStats?.revenue || 0))} kr omsetning.`);
  } catch (err) {
    logger.warn("ProactiveBrief", `Failed to fetch order stats: ${err instanceof Error ? err.message : String(err)}`);
  }

  try {
    const [content] = (await db.execute(sql`
      SELECT
        COUNT(*) FILTER (WHERE status='published')::int as published,
        COUNT(*) FILTER (WHERE status='draft')::int as drafts,
        COUNT(*) FILTER (WHERE status='scheduled')::int as scheduled
      FROM articles
    `)).rows as any[];
    parts.push(`Innhold: ${content?.published || 0} publisert, ${content?.drafts || 0} utkast, ${content?.scheduled || 0} planlagt.`);
  } catch (err) {
    logger.warn("ProactiveBrief", `Failed to fetch content stats: ${err instanceof Error ? err.message : String(err)}`);
  }

  const gaps = await getCalendarGaps();
  if (gaps.length > 0) {
    parts.push(`Kalenderhull de neste 14 dagene: ${gaps.length} ukedager uten planlagt innhold (${gaps.slice(0, 3).join(", ")}${gaps.length > 3 ? "..." : ""}).`);
  }

  try {
    const lowScores = (await db.execute(sql`
      SELECT title, seo_score FROM articles
      WHERE status = 'published' AND seo_score IS NOT NULL AND seo_score < 60
      ORDER BY seo_score ASC LIMIT 3
    `)).rows || [];
    if (lowScores.length > 0) {
      parts.push(`Artikler med lav SEO-score: ${lowScores.map((a: any) => `"${a.title}" (${a.seo_score})`).join(", ")}.`);
    }
  } catch (err) {
    logger.warn("ProactiveBrief", `Failed to fetch low SEO scores: ${err instanceof Error ? err.message : String(err)}`);
  }

  try {
    const [visitors] = (await db.execute(sql`
      SELECT COUNT(DISTINCT visitor_id)::int as visitors
      FROM page_views WHERE viewed_at > NOW() - INTERVAL '7 days'
    `)).rows as any[];
    if (visitors?.visitors) {
      parts.push(`Besøkende siste 7 dager: ${visitors.visitors}.`);
    }
  } catch (err) {
    logger.warn("ProactiveBrief", `Failed to fetch visitor stats: ${err instanceof Error ? err.message : String(err)}`);
  }

  try {
    const reminders = await storage.getAiReminders("pending");
    if (reminders.length > 0) {
      parts.push(`${reminders.length} aktive påminnelse(r).`);
    }
  } catch (err) {
    logger.warn("ProactiveBrief", `Failed to fetch reminders: ${err instanceof Error ? err.message : String(err)}`);
  }

  return parts.join("\n");
}
