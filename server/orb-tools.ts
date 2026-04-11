import { db } from "./db";
import { sql } from "drizzle-orm";
import { storage } from "./storage";
import { logger } from "./logger";
import { COMMAND_TOOLS, executeCommandTool } from "./command-tools";
import { upsertOrbMemory, searchOrbMemory, getOrbMemory, createOrbNotification } from "./orb-memory";
import type OpenAI from "openai";

interface JobQueueRow { pending: number; processing: number; failed: number; completed_last_hour: number }
interface PipelineStatsRow { generating: number; errors: number; last_activity: Date | null }
interface ArticleStatsRow { drafts: number; published_today: number }
interface OrdersDaySummaryRow { count: number; revenue: string; fraud_flags: number }
interface ContentDaySummaryRow { published: number; generating: number; errors: number }
interface VisitorsDaySummaryRow { unique_visitors: number; pageviews: number }

const ORB_EXTRA_TOOLS: OpenAI.Chat.Completions.ChatCompletionTool[] = [
  {
    type: "function",
    function: {
      name: "read_memory",
      description: "Les lagret kunnskap, preferanser og mønstre fra Orbs minne",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Søk etter relevant minne" },
          category: { type: "string", description: "Filtrer etter kategori: workflow, preference, brand, skill, general" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "write_memory",
      description: "Lagre ny kunnskap, preferanser eller mønstre i Orbs minne",
      parameters: {
        type: "object",
        properties: {
          key: { type: "string", description: "Unik nøkkel for minnet" },
          value: { type: "string", description: "Innholdet som skal huskes" },
          category: { type: "string", description: "Kategori: workflow, preference, brand, skill, general" },
          confidence: { type: "number", description: "Konfidens 0-1 (default 1.0)" },
        },
        required: ["key", "value", "category"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "check_system_health",
      description: "Sjekk systemhelse: jobbkø-status, scheduler, feil siste time, pipeline-status",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "get_fraud_queue",
      description: "Hent alle høyrisiko-ordre som venter på manuell godkjenning",
      parameters: {
        type: "object",
        properties: {
          minScore: { type: "number", description: "Minimum fraud score (default 60)" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "block_customer",
      description: "Svarteliste en kunde via fraud engine. Krever bekreftelse.",
      parameters: {
        type: "object",
        properties: {
          customerId: { type: "string", description: "Kunde-ID" },
          reason: { type: "string", description: "Årsak til blokkering" },
        },
        required: ["customerId", "reason"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "approve_content_batch",
      description: "Godkjenn N innholdselementer med én kommando. Krever bekreftelse.",
      parameters: {
        type: "object",
        properties: {
          count: { type: "number", description: "Antall elementer å godkjenne" },
          status: { type: "string", description: "Filtrer etter status (default: review_ready)" },
        },
        required: ["count"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "restart_pipeline_job",
      description: "Re-trigger en strandet/fast innholdsjobb",
      parameters: {
        type: "object",
        properties: {
          itemId: { type: "string", description: "Innholdselement-ID" },
        },
        required: ["itemId"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "summarize_day",
      description: "Generer en daglig oppsummering på tvers av salg, innhold, markedsføring og system",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "run_seo_audit",
      description: "Trigger SEO-audit og presenter resultater",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "export_segment_csv",
      description: "Trigger CSV-eksport av et segment. Krever bekreftelse.",
      parameters: {
        type: "object",
        properties: {
          segmentId: { type: "string", description: "Segment-ID" },
          segmentName: { type: "string", description: "Segment-navn" },
        },
        required: ["segmentId"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "update_pipeline_settings",
      description: "Oppdater innholdspipeline-innstillinger: antall artikler per uke, fokus-nøkkelord, tone, sjangermix og innholdsfase. Krever bekreftelse.",
      parameters: {
        type: "object",
        properties: {
          articlesPerWeek: { type: "number", description: "Antall artikler per uke (1-20)" },
          defaultTone: { type: "string", description: "Standard tone: informativ, inspirerende, konverteringsfokusert" },
          focusKeywords: { type: "string", description: "Kommaseparerte fokus-nøkkelord" },
          focusTopics: { type: "string", description: "Kommaseparerte fokus-emner" },
          contentPhase: { type: "string", description: "Innholdsfase: mofu, tofu, bofu" },
        },
      },
    },
  },
];

export const ORB_TOOLS: OpenAI.Chat.Completions.ChatCompletionTool[] = [
  ...COMMAND_TOOLS,
  ...ORB_EXTRA_TOOLS,
];

function safeDaysInterval(days: number) {
  const d = Math.max(1, Math.min(365, Math.floor(days)));
  return sql`make_interval(days => ${d})`;
}

export async function executeOrbTool(name: string, args: Record<string, unknown>): Promise<unknown> {
  logger.info("OrbTools", `Executing ${name}`, { args });

  switch (name) {
    case "read_memory": {
      const query = String(args.query || "");
      const category = args.category ? String(args.category) : undefined;
      if (query) {
        return await searchOrbMemory(query, 10);
      }
      return await getOrbMemory(category, 15);
    }

    case "write_memory": {
      await upsertOrbMemory({
        key: String(args.key),
        value: String(args.value),
        category: String(args.category || "general"),
        confidence: Number(args.confidence || 1.0),
      });
      return { success: true, message: `Lagret: "${args.key}"` };
    }

    case "check_system_health": {
      try {
        const [jobStats] = (await db.execute(sql`
          SELECT
            COUNT(*) FILTER (WHERE status = 'pending')::int as pending,
            COUNT(*) FILTER (WHERE status = 'processing')::int as processing,
            COUNT(*) FILTER (WHERE status = 'failed')::int as failed,
            COUNT(*) FILTER (WHERE status = 'completed' AND updated_at > NOW() - INTERVAL '1 hour')::int as completed_last_hour
          FROM job_queue
        `)).rows as unknown as JobQueueRow[];

        const [pipelineStats] = (await db.execute(sql`
          SELECT
            COUNT(*) FILTER (WHERE status = 'generating')::int as generating,
            COUNT(*) FILTER (WHERE status = 'error')::int as errors,
            MAX(updated_at) as last_activity
          FROM content_plan_items
        `)).rows as unknown as PipelineStatsRow[];

        const [articleStats] = (await db.execute(sql`
          SELECT
            COUNT(*) FILTER (WHERE status = 'draft')::int as drafts,
            COUNT(*) FILTER (WHERE status = 'published' AND published_at > NOW() - INTERVAL '24 hours')::int as published_today
          FROM articles
        `)).rows as unknown as ArticleStatsRow[];

        const lastActivity = pipelineStats?.last_activity;
        const hoursSinceActivity = lastActivity
          ? Math.round((Date.now() - new Date(lastActivity).getTime()) / 3600000)
          : null;

        if (hoursSinceActivity !== null && hoursSinceActivity > 12) {
          await createOrbNotification(
            "pipeline_stall",
            "Innholdspipeline stoppet",
            `Pipeline har vært inaktiv i ${hoursSinceActivity} timer`,
            "warning"
          );
        }

        if ((jobStats?.failed || 0) > 5) {
          await createOrbNotification(
            "job_failures",
            "Mange mislykkede jobber",
            `${jobStats.failed} jobber har feilet i jobbkøen`,
            "error"
          );
        }

        return {
          jobQueue: {
            pending: jobStats?.pending || 0,
            processing: jobStats?.processing || 0,
            failed: jobStats?.failed || 0,
            completedLastHour: jobStats?.completed_last_hour || 0,
          },
          pipeline: {
            generating: pipelineStats?.generating || 0,
            errors: pipelineStats?.errors || 0,
            hoursSinceLastActivity: hoursSinceActivity,
            status: hoursSinceActivity === null ? "unknown" :
              hoursSinceActivity > 12 ? "stalled" :
              hoursSinceActivity > 4 ? "slow" : "healthy",
          },
          articles: {
            drafts: articleStats?.drafts || 0,
            publishedToday: articleStats?.published_today || 0,
          },
          overallHealth: (jobStats?.failed || 0) > 5 || (hoursSinceActivity && hoursSinceActivity > 12)
            ? "degraded" : "healthy",
        };
      } catch {
        return { error: "Kunne ikke hente systemhelse", overallHealth: "unknown" };
      }
    }

    case "get_fraud_queue": {
      const minScore = Number(args.minScore || 60);
      try {
        const rows = (await db.execute(sql`
          SELECT id, email, phone, total, status, fraud_score, created_at
          FROM orders
          WHERE fraud_score >= ${minScore}
            AND status NOT IN ('cancelled', 'refunded')
          ORDER BY fraud_score DESC, created_at DESC
          LIMIT 20
        `)).rows || [];
        return { count: rows.length, orders: rows };
      } catch {
        return { count: 0, orders: [] };
      }
    }

    case "block_customer": {
      return {
        action: "confirm",
        type: "block_customer",
        message: `Bekreft: Svarteliste kunde ${args.customerId}. Årsak: ${args.reason}`,
        payload: { customerId: args.customerId, reason: args.reason },
      };
    }

    case "approve_content_batch": {
      const count = Number(args.count || 1);
      const status = String(args.status || "review_ready");
      return {
        action: "confirm",
        type: "approve_content_batch",
        message: `Bekreft: Godkjenn ${count} innholdselementer med status "${status}"`,
        payload: { count, status },
      };
    }

    case "restart_pipeline_job": {
      try {
        await db.execute(sql`
          UPDATE content_plan_items SET status = 'approved', updated_at = NOW()
          WHERE id = ${String(args.itemId)} AND status = 'error'
        `);
        return { success: true, message: `Jobb ${args.itemId} re-startet` };
      } catch {
        return { success: false, message: "Kunne ikke re-starte jobb" };
      }
    }

    case "summarize_day": {
      try {
        const today = new Date().toISOString().split("T")[0];
        const [orders] = (await db.execute(sql`
          SELECT COUNT(*)::int as count,
            COALESCE(SUM(CASE WHEN status='completed' THEN total::numeric ELSE 0 END), 0)::numeric as revenue,
            COUNT(*) FILTER (WHERE fraud_score > 60)::int as fraud_flags
          FROM orders WHERE DATE(created_at) = ${today}::date
        `)).rows as unknown as OrdersDaySummaryRow[];

        const [content] = (await db.execute(sql`
          SELECT
            COUNT(*) FILTER (WHERE status = 'published')::int as published,
            COUNT(*) FILTER (WHERE status = 'generating')::int as generating,
            COUNT(*) FILTER (WHERE status = 'error')::int as errors
          FROM content_plan_items WHERE DATE(updated_at) = ${today}::date
        `)).rows as unknown as ContentDaySummaryRow[];

        const [visitors] = (await db.execute(sql`
          SELECT COUNT(DISTINCT visitor_id)::int as unique_visitors, COUNT(*)::int as pageviews
          FROM page_views WHERE DATE(viewed_at) = ${today}::date
        `)).rows as unknown as VisitorsDaySummaryRow[];

        return {
          date: today,
          sales: {
            orders: orders?.count || 0,
            revenue: Math.round(Number(orders?.revenue || 0)),
            fraudFlags: orders?.fraud_flags || 0,
          },
          content: {
            published: content?.published || 0,
            generating: content?.generating || 0,
            errors: content?.errors || 0,
          },
          traffic: {
            uniqueVisitors: visitors?.unique_visitors || 0,
            pageviews: visitors?.pageviews || 0,
          },
        };
      } catch {
        return { error: "Kunne ikke generere daglig oppsummering" };
      }
    }

    case "run_seo_audit": {
      return {
        action: "confirm",
        type: "run_seo_audit",
        message: "Start fullstendig SEO-audit? Dette kan ta 1-2 minutter.",
        payload: { action: "run_seo_audit" },
      };
    }

    case "export_segment_csv": {
      return {
        action: "confirm",
        type: "export_segment_csv",
        message: `Eksporter segment "${args.segmentName || args.segmentId}" til CSV?`,
        payload: { segmentId: args.segmentId, segmentName: args.segmentName },
      };
    }

    case "update_pipeline_settings": {
      const changes: Record<string, unknown> = {};
      if (args.articlesPerWeek !== undefined) changes.articlesPerWeek = Math.max(1, Math.min(20, Number(args.articlesPerWeek)));
      if (args.defaultTone !== undefined) changes.defaultTone = String(args.defaultTone);
      if (args.focusKeywords !== undefined) changes.focusKeywords = String(args.focusKeywords);
      if (args.focusTopics !== undefined) changes.focusTopics = String(args.focusTopics);
      if (args.contentPhase !== undefined) changes.contentPhase = String(args.contentPhase);

      const summary = Object.entries(changes)
        .map(([k, v]) => `${k}: ${v}`)
        .join(", ");

      return {
        action: "confirm",
        type: "update_pipeline_settings",
        message: `Bekreft oppdatering av pipeline-innstillinger: ${summary}`,
        payload: changes,
      };
    }

    default:
      return await executeCommandTool(name, args);
  }
}
