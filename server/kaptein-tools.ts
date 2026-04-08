import { db } from "./db";
import { sql } from "drizzle-orm";
import { storage } from "./storage";
import { logger } from "./logger";
import type OpenAI from "openai";

export const KAPTEIN_TOOLS: OpenAI.Chat.Completions.ChatCompletionTool[] = [
  {
    type: "function",
    function: {
      name: "navigate_to",
      description: "Naviger brukeren til en bestemt side i admin-panelet. Returnerer en navigasjons-instruksjon til frontend.",
      parameters: {
        type: "object",
        properties: {
          tab: { type: "string", description: "Hoved-tab: dashboard, kampanjer, analyse, ordre, innhold, ytelse, drift, produksjon, innstillinger" },
          expandedView: { type: "string", description: "Optional: underview inni tabben, f.eks. 'malgrupper', 'ab-testing', 'besokere', 'sporing'" },
          filter: { type: "object", description: "Optional: filter-parametere som search, prefillSegment, etc." },
        },
        required: ["tab"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_kpis",
      description: "Hent KPIer for en gitt periode: omsetning, ordrer, besøkende, konverteringer, ROAS, CPA",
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
      description: "Hent alle målgruppe-segmenter med type, størrelse og synk-status",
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
      description: "Hent sporings-helse: FB CAPI suksessrate, EMQ-score, sendte events",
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
          rules: {
            type: "array",
            items: {
              type: "object",
              properties: {
                field: { type: "string" },
                operator: { type: "string" },
                value: { type: "string" },
              },
            },
            description: "Regler for segmentet",
          },
        },
        required: ["name", "rules"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "plan_article",
      description: "Legg til en artikkel i innholdsplanen. Krever bekreftelse fra bruker.",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "Artikkeltittel" },
          keyword: { type: "string", description: "Målsøkeord" },
          scheduledDate: { type: "string", description: "Planlagt publiseringsdato (YYYY-MM-DD)" },
        },
        required: ["title"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "set_reminder",
      description: "Sett opp en påminnelse for å gjøre, sjekke eller rapportere noe i fremtiden",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "Kort beskrivelse av påminnelsen" },
          description: { type: "string", description: "Detaljert beskrivelse" },
          dueAt: { type: "string", description: "ISO-dato for når påminnelsen utløses (f.eks. 2026-03-12T09:00:00Z)" },
          actionType: { type: "string", description: "Type handling: check_campaign_roas, review_content_plan, sync_woocommerce, investigate_anomaly" },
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
          status: { type: "string", description: "Filter etter status: pending, snoozed, completed, dismissed" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "save_insight",
      description: "Lagre en innsikt eller lærdom i kunnskapsbasen for fremtidig referanse",
      parameters: {
        type: "object",
        properties: {
          content: { type: "string", description: "Innholdet i innsikten" },
          category: { type: "string", description: "Kategori: performance, audience, content, strategy, pricing" },
          confidence: { type: "number", description: "Konfidens-score 0-1" },
        },
        required: ["content", "category"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_knowledge",
      description: "Søk i kunnskapsbasen etter relevante innsikter",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Søkeord eller emne" },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "sync_woocommerce",
      description: "Trigger en manuell WooCommerce-synkronisering",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "trigger_ai_analysis",
      description: "Kjør en AI-strategianalyse basert på siste data",
      parameters: { type: "object", properties: {} },
    },
  },
];

export async function executeKapteinTool(name: string, args: Record<string, unknown>): Promise<unknown> {
  logger.info("kaptein-tools", "Kaptein tool call", { name });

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
        FROM orders WHERE created_at > NOW() - ${sql.raw(`INTERVAL '${days} days'`)}
      `)).rows as any[];
      const [visitors] = (await db.execute(sql`
        SELECT COUNT(DISTINCT visitor_id)::int as unique_visitors, COUNT(*)::int as pageviews
        FROM page_views WHERE viewed_at > NOW() - ${sql.raw(`INTERVAL '${days} days'`)}
      `)).rows as any[];
      const [convs] = (await db.execute(sql`
        SELECT COUNT(*)::int as conversions FROM conversions WHERE converted_at > NOW() - ${sql.raw(`INTERVAL '${days} days'`)}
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
        SELECT id, name, segment_type, estimated_size, is_active, lookalike_percentage, include_customer_value, created_at
        FROM audience_segments ORDER BY created_at DESC LIMIT 10
      `)).rows || [];
      return segments;
    }

    case "get_orders": {
      const days = Number(args.days) || 7;
      const rows = (await db.execute(sql`
        SELECT status, COUNT(*)::int as count,
          COALESCE(SUM(total::numeric),0)::numeric as revenue
        FROM orders WHERE created_at > NOW() - ${sql.raw(`INTERVAL '${days} days'`)}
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
      return stats || { published: 0, drafts: 0, scheduled: 0 };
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
      const name = String(args.name);
      const rules = args.rules as Array<{ field: string; operator: string; value: string }>;
      return {
        action: "confirm",
        type: "create_segment",
        message: `Vil du opprette segmentet "${name}" med ${rules.length} regler?`,
        payload: { name, rules },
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
        VALUES (${String(args.category)}, ${String(args.content)}, 'kaptein', ${Number(args.confidence || 0.7)}, 'untested')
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

    default:
      return { error: `Ukjent verktøy: ${name}` };
  }
}
