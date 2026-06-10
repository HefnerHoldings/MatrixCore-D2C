import type { Express } from "express";
import Anthropic from "@anthropic-ai/sdk";
import { anthropicClient, safeAnthropicCall } from "../ai-provider";
import { db } from "../db";
import { sql, eq, desc } from "drizzle-orm";
import { reports } from "@shared/schema";
import { logger } from "../logger";
import { requireAdmin } from "../auth";

const MODEL = "claude-sonnet-4-20250514";

type DbRow = Record<string, unknown>;

function safeDaysInterval(days: number) {
  const d = Math.max(1, Math.min(365, Math.floor(days)));
  return sql`make_interval(days => ${d})`;
}

const REPORT_TOOLS: Anthropic.Tool[] = [
  {
    name: "report_get_kpis",
    description: "Hent KPIer for en gitt periode: omsetning, ordrer, besøkende, konverteringer, snittordre",
    input_schema: {
      type: "object" as const,
      properties: {
        days: { type: "number", description: "Antall dager tilbake (default 30)" },
      },
    },
  },
  {
    name: "report_get_orders",
    description: "Hent ordredata gruppert etter status og periode, med daglig trend",
    input_schema: {
      type: "object" as const,
      properties: {
        days: { type: "number", description: "Antall dager tilbake (default 30)" },
        groupBy: { type: "string", description: "Grupper etter: status, daily, source" },
      },
    },
  },
  {
    name: "report_get_customers",
    description: "Hent kundesegmenter: gjenkjøpsrater, kundeverdier, churn-risiko",
    input_schema: {
      type: "object" as const,
      properties: {
        days: { type: "number", description: "Antall dager tilbake (default 90)" },
      },
    },
  },
  {
    name: "report_get_traffic",
    description: "Hent trafikkdata: sessjoner, kilder, bounce rate, daglige trender",
    input_schema: {
      type: "object" as const,
      properties: {
        days: { type: "number", description: "Antall dager tilbake (default 7)" },
      },
    },
  },
  {
    name: "report_get_funnel",
    description: "Hent konverteringstunnel med drop-off rater fra landing til kjøp",
    input_schema: {
      type: "object" as const,
      properties: {
        days: { type: "number", description: "Antall dager tilbake (default 30)" },
      },
    },
  },
  {
    name: "report_get_content_performance",
    description: "Hent artikkelytelse: visninger, konverteringer, SEO-score",
    input_schema: {
      type: "object" as const,
      properties: {
        limit: { type: "number", description: "Antall artikler (default 10)" },
        sortBy: { type: "string", description: "Sorter etter: views, seo_score, conversions" },
      },
    },
  },
  {
    name: "report_get_ad_performance",
    description: "Hent annonsekampanjer: spend, ROAS, CPA per plattform",
    input_schema: {
      type: "object" as const,
      properties: {
        days: { type: "number", description: "Antall dager tilbake (default 30)" },
      },
    },
  },
  {
    name: "report_get_gsc_data",
    description: "Hent Google Search Console-data: søkeord, posisjoner, klikk, CTR",
    input_schema: {
      type: "object" as const,
      properties: {
        days: { type: "number", description: "Antall dager tilbake (default 28)" },
        limit: { type: "number", description: "Antall søkeord (default 20)" },
      },
    },
  },
  {
    name: "report_web_research",
    description: "Søk på nettet for markedsdata, konkurrentinfo, trender",
    input_schema: {
      type: "object" as const,
      properties: {
        query: { type: "string", description: "Søketekst" },
      },
      required: ["query"],
    },
  },
  {
    name: "report_get_customer_intelligence",
    description: "Hent kundeintelligens: segmenter, gjenkjøps-analyse, CLV-fordeling",
    input_schema: {
      type: "object" as const,
      properties: {
        days: { type: "number", description: "Antall dager tilbake (default 90)" },
      },
    },
  },
];

async function executeReportTool(name: string, args: Record<string, unknown>): Promise<unknown> {
  logger.info("ReportTools", `Executing ${name}`, { args });

  switch (name) {
    case "report_get_kpis": {
      const days = Number(args.days) || 30;
      const [orderStats] = (await db.execute(sql`
        SELECT COUNT(*)::int as total_orders,
          COUNT(*) FILTER (WHERE status='completed')::int as completed,
          COALESCE(SUM(CASE WHEN status='completed' THEN total::numeric ELSE 0 END),0)::numeric as revenue,
          COALESCE(AVG(CASE WHEN status='completed' THEN total::numeric END),0)::numeric as aov
        FROM orders WHERE created_at > NOW() - ${safeDaysInterval(days)}
      `)).rows as DbRow[];
      const [visitors] = (await db.execute(sql`
        SELECT COUNT(DISTINCT visitor_id)::int as unique_visitors, COUNT(*)::int as pageviews
        FROM page_views WHERE viewed_at > NOW() - ${safeDaysInterval(days)}
      `)).rows as DbRow[];
      const [convs] = (await db.execute(sql`
        SELECT COUNT(*)::int as conversions FROM conversions WHERE converted_at > NOW() - ${safeDaysInterval(days)}
      `)).rows as DbRow[];

      const prevStart = days * 2;
      const [prevOrderStats] = (await db.execute(sql`
        SELECT COUNT(*)::int as total_orders,
          COALESCE(SUM(CASE WHEN status='completed' THEN total::numeric ELSE 0 END),0)::numeric as revenue
        FROM orders WHERE created_at > NOW() - ${safeDaysInterval(prevStart)} AND created_at <= NOW() - ${safeDaysInterval(days)}
      `)).rows as DbRow[];

      return {
        period: `${days}d`,
        revenue: Math.round(Number(orderStats?.revenue || 0)),
        orders: orderStats?.total_orders || 0,
        completed: orderStats?.completed || 0,
        aov: Math.round(Number(orderStats?.aov || 0)),
        visitors: visitors?.unique_visitors || 0,
        pageviews: visitors?.pageviews || 0,
        conversions: convs?.conversions || 0,
        conversionRate: Number(visitors?.unique_visitors || 0) > 0
          ? Math.round((Number(convs?.conversions || 0) / Number(visitors?.unique_visitors || 1)) * 10000) / 100
          : 0,
        previousPeriod: {
          revenue: Math.round(Number(prevOrderStats?.revenue || 0)),
          orders: prevOrderStats?.total_orders || 0,
        },
      };
    }

    case "report_get_orders": {
      const days = Number(args.days) || 30;
      const groupBy = String(args.groupBy || "status");

      if (groupBy === "daily") {
        const rows = (await db.execute(sql`
          SELECT DATE(created_at) as date, COUNT(*)::int as orders,
            COALESCE(SUM(total::numeric),0)::numeric as revenue
          FROM orders WHERE created_at > NOW() - ${safeDaysInterval(days)}
          GROUP BY DATE(created_at) ORDER BY date
        `)).rows || [];
        return { period: `${days}d`, groupBy: "daily", data: rows };
      }

      if (groupBy === "source") {
        const rows = (await db.execute(sql`
          SELECT COALESCE(utm_source, 'direkte') as source, COUNT(*)::int as orders,
            COALESCE(SUM(total::numeric),0)::numeric as revenue
          FROM orders WHERE created_at > NOW() - ${safeDaysInterval(days)}
          GROUP BY COALESCE(utm_source, 'direkte') ORDER BY orders DESC LIMIT 10
        `)).rows || [];
        return { period: `${days}d`, groupBy: "source", data: rows };
      }

      const rows = (await db.execute(sql`
        SELECT status, COUNT(*)::int as count,
          COALESCE(SUM(total::numeric),0)::numeric as revenue
        FROM orders WHERE created_at > NOW() - ${safeDaysInterval(days)}
        GROUP BY status
      `)).rows || [];
      return { period: `${days}d`, groupBy: "status", data: rows };
    }

    case "report_get_customers": {
      const days = Number(args.days) || 90;
      const [totals] = (await db.execute(sql`
        SELECT COUNT(DISTINCT email)::int as total_customers,
          COUNT(DISTINCT CASE WHEN order_count > 1 THEN email END)::int as repeat_customers
        FROM (
          SELECT email, COUNT(*)::int as order_count
          FROM orders WHERE created_at > NOW() - ${safeDaysInterval(days)}
          GROUP BY email
        ) sub
      `)).rows as DbRow[];

      const topCustomers = (await db.execute(sql`
        SELECT email, first_name, last_name, COUNT(*)::int as orders,
          COALESCE(SUM(total::numeric),0)::numeric as total_spent
        FROM orders WHERE created_at > NOW() - ${safeDaysInterval(days)} AND status = 'completed'
        GROUP BY email, first_name, last_name
        ORDER BY total_spent DESC LIMIT 10
      `)).rows || [];

      return {
        period: `${days}d`,
        totalCustomers: totals?.total_customers || 0,
        repeatCustomers: totals?.repeat_customers || 0,
        repeatRate: Number(totals?.total_customers || 0) > 0
          ? Math.round((Number(totals?.repeat_customers || 0) / Number(totals?.total_customers || 1)) * 100)
          : 0,
        topCustomers,
      };
    }

    case "report_get_traffic": {
      const days = Number(args.days) || 7;
      const [totalSessions] = (await db.execute(sql`
        SELECT COUNT(DISTINCT session_id)::int as sessions, COUNT(DISTINCT visitor_id)::int as visitors
        FROM page_views WHERE viewed_at > NOW() - ${safeDaysInterval(days)}
      `)).rows as DbRow[];

      const dailyTrend = (await db.execute(sql`
        SELECT DATE(viewed_at) as date,
          COUNT(DISTINCT visitor_id)::int as visitors,
          COUNT(*)::int as pageviews
        FROM page_views WHERE viewed_at > NOW() - ${safeDaysInterval(days)}
        GROUP BY DATE(viewed_at) ORDER BY date
      `)).rows || [];

      const sources = (await db.execute(sql`
        SELECT COALESCE(s.utm_source, 'direkte') as source,
          COUNT(DISTINCT s.id)::int as sessions
        FROM sessions s WHERE s.first_seen > NOW() - ${safeDaysInterval(days)}
        GROUP BY COALESCE(s.utm_source, 'direkte') ORDER BY sessions DESC LIMIT 10
      `)).rows || [];

      return {
        period: `${days}d`,
        totalSessions: totalSessions?.sessions || 0,
        totalVisitors: totalSessions?.visitors || 0,
        dailyTrend,
        sources,
      };
    }

    case "report_get_funnel": {
      const days = Number(args.days) || 30;
      const funnelSteps = (await db.execute(sql`
        SELECT funnel_step as step, COUNT(*)::int as count
        FROM conversions WHERE converted_at > NOW() - ${safeDaysInterval(days)}
        GROUP BY funnel_step ORDER BY count DESC
      `)).rows || [];

      const [landing] = (await db.execute(sql`
        SELECT COUNT(DISTINCT visitor_id)::int as count
        FROM page_views WHERE viewed_at > NOW() - ${safeDaysInterval(days)}
      `)).rows as DbRow[];

      const [purchases] = (await db.execute(sql`
        SELECT COUNT(*)::int as count
        FROM orders WHERE created_at > NOW() - ${safeDaysInterval(days)} AND status = 'completed'
      `)).rows as DbRow[];

      return {
        period: `${days}d`,
        landing: landing?.count || 0,
        purchases: purchases?.count || 0,
        overallConversion: Number(landing?.count || 0) > 0
          ? Math.round((Number(purchases?.count || 0) / Number(landing?.count || 1)) * 10000) / 100
          : 0,
        steps: funnelSteps,
      };
    }

    case "report_get_content_performance": {
      const limit = Number(args.limit) || 10;
      const sortBy = String(args.sortBy || "views");

      const orderClause = sortBy === "seo_score" ? sql`seo_score DESC NULLS LAST` : sql`views DESC`;
      const articles = (await db.execute(sql`
        SELECT id, title, slug, status, views, seo_score, created_at
        FROM articles
        ORDER BY ${orderClause}
        LIMIT ${limit}
      `)).rows || [];

      const [totals] = (await db.execute(sql`
        SELECT COUNT(*)::int as total, SUM(views)::int as total_views,
          AVG(seo_score)::numeric as avg_seo
        FROM articles WHERE status = 'published'
      `)).rows as DbRow[];

      return {
        articles,
        totals: {
          totalArticles: totals?.total || 0,
          totalViews: totals?.total_views || 0,
          avgSeoScore: Math.round(Number(totals?.avg_seo || 0)),
        },
      };
    }

    case "report_get_ad_performance": {
      const days = Number(args.days) || 30;
      const campaigns = (await db.execute(sql`
        SELECT id, name, status, platform, budget, total_spend, total_conversions,
          total_revenue, roas, cpa, created_at
        FROM ad_campaigns ORDER BY created_at DESC LIMIT 20
      `)).rows || [];

      const [adSpendTotals] = (await db.execute(sql`
        SELECT COALESCE(SUM(spend),0)::numeric as total_spend,
          COALESCE(SUM(clicks),0)::int as total_clicks,
          COALESCE(SUM(impressions),0)::int as total_impressions,
          COALESCE(SUM(conversions),0)::int as total_conversions
        FROM ad_spend WHERE date > NOW() - ${safeDaysInterval(days)}
      `)).rows as DbRow[];

      return {
        period: `${days}d`,
        campaigns,
        totals: {
          spend: Math.round(Number(adSpendTotals?.total_spend || 0)),
          clicks: adSpendTotals?.total_clicks || 0,
          impressions: adSpendTotals?.total_impressions || 0,
          conversions: adSpendTotals?.total_conversions || 0,
        },
      };
    }

    case "report_get_gsc_data": {
      try {
        const keywords = (await db.execute(sql`
          SELECT keyword, position, clicks, impressions, ctr, updated_at
          FROM tracked_keywords
          ORDER BY clicks DESC NULLS LAST
          LIMIT 20
        `)).rows || [];
        return { keywords };
      } catch {
        return { keywords: [], note: "GSC-data ikke tilgjengelig" };
      }
    }

    case "report_web_research": {
      const query = String(args.query || "");
      try {
        const { webSearch } = await import("../web-search-helper");
        const result = await webSearch(query);
        return result;
      } catch {
        return { results: [], searchAnswer: "Web-søk ikke tilgjengelig" };
      }
    }

    case "report_get_customer_intelligence": {
      const days = Number(args.days) || 90;

      const [orderFreq] = (await db.execute(sql`
        SELECT
          COUNT(DISTINCT CASE WHEN order_count = 1 THEN email END)::int as one_time,
          COUNT(DISTINCT CASE WHEN order_count = 2 THEN email END)::int as two_orders,
          COUNT(DISTINCT CASE WHEN order_count >= 3 THEN email END)::int as loyal
        FROM (
          SELECT email, COUNT(*)::int as order_count
          FROM orders WHERE created_at > NOW() - ${safeDaysInterval(days)} AND status = 'completed'
          GROUP BY email
        ) sub
      `)).rows as DbRow[];

      const clvDistribution = (await db.execute(sql`
        SELECT
          CASE
            WHEN total_spent < 300 THEN '0-299'
            WHEN total_spent < 600 THEN '300-599'
            WHEN total_spent < 1000 THEN '600-999'
            ELSE '1000+'
          END as bucket,
          COUNT(*)::int as customers
        FROM (
          SELECT email, SUM(total::numeric) as total_spent
          FROM orders WHERE status = 'completed'
          GROUP BY email
        ) sub
        GROUP BY bucket ORDER BY bucket
      `)).rows || [];

      return {
        period: `${days}d`,
        orderFrequency: {
          oneTime: orderFreq?.one_time || 0,
          twoOrders: orderFreq?.two_orders || 0,
          loyal: orderFreq?.loyal || 0,
        },
        clvDistribution,
      };
    }

    default:
      return { error: `Ukjent verktøy: ${name}` };
  }
}

const REPORT_SYSTEM_PROMPT = `Du er en profesjonell rapportgenerator for Ditt Produkt (betakaroten.plus), en norsk e-handel for betakaroten-kosttilskudd.

DIN OPPGAVE:
1. Motta brukerens rapportforespørsel
2. Samle relevante data ved å kalle verktøy
3. Generere en visuell rapport med blokker

RAPPORTFORMAT:
Du skal generere en rapport som en JSON-array av blokker. Hver blokk har en "type" og relevant data.

Tilgjengelige blokk-typer:
- "heading": { "level": 1|2|3, "text": "Overskrift" }
- "text": { "content": "Markdown-tekst med analyse" }
- "kpi_row": { "kpis": [{ "label": "Etikett", "value": "1 234", "change": 12.5, "icon": "revenue|orders|visitors|conversion|aov" }] }
- "line_chart": { "title": "Tittel", "data": [{ "label": "Jan", "value": 100 }], "dataKey": "value", "color": "#D4AF37" }
- "bar_chart": { "title": "Tittel", "data": [{ "label": "X", "value": 100 }], "dataKey": "value", "color": "#D4AF37" }
- "pie_chart": { "title": "Tittel", "data": [{ "name": "Segment", "value": 100 }] }
- "table": { "title": "Tittel", "headers": ["Kol1", "Kol2"], "rows": [["rad1a", "rad1b"]] }
- "callout": { "variant": "info|warning|success", "title": "Tittel", "content": "Innhold" }
- "action": { "label": "Handlingstekst", "description": "Beskrivelse", "actionType": "navigate|external", "target": "url-eller-tab" }

REGLER:
- Skriv alltid på norsk bokmål
- Start rapporten med en h1-heading med rapportens tittel
- Inkluder en kort oppsummeringstekst etter tittelen
- Bruk KPI-kort for nøkkeltall
- Bruk diagrammer for trender og fordelinger
- Bruk tabeller for detaljerte data
- Bruk callouts for viktige innsikter og anbefalinger
- Avslutt med handlingspunkter der relevant
- Generer data-drevne innsikter, ikke bare gjengi tall
- Formater tall med tusen-separatorer (mellomrom) i norsk format
- Bruk % for prosenter, kr for beløp

Når du er ferdig med datainnsamling, returner rapporten som JSON:
{ "title": "Rapporttittel", "blocks": [...array av blokker...] }`;

async function ensureReportsTable(): Promise<void> {
  try {
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS reports (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        title TEXT NOT NULL,
        prompt TEXT NOT NULL,
        blocks JSONB DEFAULT '[]'::jsonb,
        status TEXT NOT NULL DEFAULT 'generating',
        created_at TIMESTAMP DEFAULT NOW() NOT NULL,
        updated_at TIMESTAMP DEFAULT NOW() NOT NULL
      )
    `);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS reports_status_idx ON reports (status)`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS reports_created_at_idx ON reports (created_at)`);
  } catch (err) {
    logger.warn("Reports", `ensureReportsTable: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export function registerReportRoutes(app: Express) {
  ensureReportsTable();

  app.get("/api/admin/reports", requireAdmin, async (_req, res) => {
    try {
      const rows = await db.select({
        id: reports.id,
        title: reports.title,
        prompt: reports.prompt,
        status: reports.status,
        createdAt: reports.createdAt,
        updatedAt: reports.updatedAt,
      }).from(reports).orderBy(desc(reports.createdAt)).limit(50);
      res.json(rows);
    } catch (err) {
      logger.error("Reports", `List error: ${err instanceof Error ? err.message : String(err)}`);
      res.status(500).json({ error: "Kunne ikke hente rapporter" });
    }
  });

  app.get("/api/admin/reports/:id", requireAdmin, async (req, res) => {
    try {
      const [report] = await db.select().from(reports).where(eq(reports.id, req.params.id)).limit(1);
      if (!report) return res.status(404).json({ error: "Rapport ikke funnet" });
      res.json(report);
    } catch (err) {
      logger.error("Reports", `Get error: ${err instanceof Error ? err.message : String(err)}`);
      res.status(500).json({ error: "Kunne ikke hente rapport" });
    }
  });

  app.delete("/api/admin/reports/:id", requireAdmin, async (req, res) => {
    try {
      await db.delete(reports).where(eq(reports.id, req.params.id));
      res.json({ success: true });
    } catch (err) {
      logger.error("Reports", `Delete error: ${err instanceof Error ? err.message : String(err)}`);
      res.status(500).json({ error: "Kunne ikke slette rapport" });
    }
  });

  async function handleGenerateReport(prompt: string, reportId: string | undefined, res: import("express").Response) {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      return res.status(500).json({ error: "Anthropic API-nøkkel mangler" });
    }

    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });

    const sendEvent = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    let currentReportId: string | undefined = reportId;
    const isRefresh = !!reportId;
    let existingTitle: string | undefined;
    try {

      if (reportId) {
        const [existing] = await db.select({ title: reports.title }).from(reports).where(eq(reports.id, reportId)).limit(1);
        existingTitle = existing?.title;
        await db.update(reports)
          .set({ status: "generating", blocks: sql`'[]'::jsonb`, updatedAt: new Date() })
          .where(eq(reports.id, reportId));
      } else {
        const [created] = await db.insert(reports).values({
          title: prompt.substring(0, 100),
          prompt,
          status: "generating",
        }).returning();
        currentReportId = created.id;
      }

      sendEvent("report_start", { reportId: currentReportId, prompt });

      const messages: Anthropic.MessageParam[] = [
        { role: "user", content: prompt },
      ];

      let iterations = 0;
      const MAX_ITERATIONS = 10;
      let finalBlocks: unknown[] = [];
      let reportTitle = prompt.substring(0, 100);

      while (iterations < MAX_ITERATIONS) {
        iterations++;

        const response = await safeAnthropicCall("report_generation", () =>
          anthropicClient.messages.create({
            model: MODEL,
            max_tokens: 8192,
            system: REPORT_SYSTEM_PROMPT,
            messages,
            tools: REPORT_TOOLS,
          })
        );

        const hasToolUse = response.content.some(b => b.type === "tool_use");

        if (hasToolUse) {
          const assistantContent = response.content;
          messages.push({ role: "assistant", content: assistantContent });

          const toolResults: Anthropic.ToolResultBlockParam[] = [];

          for (const block of assistantContent) {
            if (block.type === "tool_use") {
              sendEvent("tool_start", { tool: block.name, args: block.input });

              const result = await executeReportTool(block.name, (block.input || {}) as Record<string, unknown>);

              sendEvent("tool_result", { tool: block.name, summary: `${block.name} fullført` });

              toolResults.push({
                type: "tool_result",
                tool_use_id: block.id,
                content: JSON.stringify(result),
              });
            }
          }

          messages.push({ role: "user", content: toolResults });
          continue;
        }

        for (const block of response.content) {
          if (block.type === "text") {
            const text = block.text;
            const jsonMatch = text.match(/\{[\s\S]*"blocks"\s*:\s*\[[\s\S]*\][\s\S]*\}/);
            if (jsonMatch) {
              try {
                const parsed = JSON.parse(jsonMatch[0]);
                if (parsed.blocks && Array.isArray(parsed.blocks)) {
                  finalBlocks = parsed.blocks;
                  if (parsed.title) reportTitle = parsed.title;

                  for (const reportBlock of finalBlocks) {
                    sendEvent("block", reportBlock);
                  }
                }
              } catch (parseErr) {
                logger.warn("Reports", `JSON parse error: ${parseErr}`);
                const blockArrayMatch = text.match(/\[[\s\S]*\]/);
                if (blockArrayMatch) {
                  try {
                    const blocksOnly = JSON.parse(blockArrayMatch[0]);
                    if (Array.isArray(blocksOnly)) {
                      finalBlocks = blocksOnly;
                      for (const reportBlock of finalBlocks) {
                        sendEvent("block", reportBlock);
                      }
                    }
                  } catch {
                    finalBlocks = [{ type: "text", content: text }];
                    sendEvent("block", finalBlocks[0]);
                  }
                }
              }
            } else {
              if (text.trim().length > 0) {
                const fallbackBlock = { type: "text", content: text };
                finalBlocks.push(fallbackBlock);
                sendEvent("block", fallbackBlock);
              }
            }
          }
        }

        if (response.stop_reason === "end_turn" || !hasToolUse) {
          break;
        }
      }

      if (currentReportId) {
        await db.update(reports)
          .set({
            title: isRefresh && existingTitle ? existingTitle : reportTitle,
            blocks: sql`${JSON.stringify(finalBlocks)}::jsonb`,
            status: "completed",
            updatedAt: new Date(),
          })
          .where(eq(reports.id, currentReportId));
      }

      const finalTitle = isRefresh && existingTitle ? existingTitle : reportTitle;
      sendEvent("report_complete", { reportId: currentReportId, title: finalTitle, blockCount: finalBlocks.length });
      res.write("event: done\ndata: {}\n\n");
      res.end();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error("Reports", `Generate error: ${msg}`);
      if (currentReportId) {
        try {
          await db.update(reports).set({ status: "failed", updatedAt: new Date() }).where(eq(reports.id, currentReportId));
        } catch (_) {}
      }
      sendEvent("error", { message: "Feil ved rapportgenerering: " + msg });
      res.end();
    }
  }

  app.post("/api/admin/reports/generate", requireAdmin, async (req, res) => {
    const { prompt, reportId } = req.body as { prompt: string; reportId?: string };

    if (!prompt || typeof prompt !== "string") {
      return res.status(400).json({ error: "Forespørsel er påkrevd" });
    }

    return handleGenerateReport(prompt, reportId, res);
  });

  app.post("/api/admin/reports/:id/refresh", requireAdmin, async (req, res) => {
    try {
      const [report] = await db.select().from(reports).where(eq(reports.id, req.params.id)).limit(1);
      if (!report) return res.status(404).json({ error: "Rapport ikke funnet" });

      return handleGenerateReport(report.prompt, report.id, res);
    } catch (err) {
      logger.error("Reports", `Refresh error: ${err instanceof Error ? err.message : String(err)}`);
      res.status(500).json({ error: "Kunne ikke oppdatere rapport" });
    }
  });
}
