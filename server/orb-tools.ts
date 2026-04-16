import { db } from "./db";
import { sql } from "drizzle-orm";
import { storage } from "./storage";
import { logger } from "./logger";
import { COMMAND_TOOLS, executeCommandTool } from "./command-tools";
import { upsertOrbMemory, searchOrbMemory, getOrbMemory, createOrbNotification } from "./orb-memory";
import os from "os";
import type OpenAI from "openai";

const processStartTime = Date.now();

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
      logger.warn("OrbTools", `Retry ${attempt}/${maxAttempts} for ${opts.toolName || 'tool'} after transient error: ${err.message}. Waiting ${delay}ms`);
      await new Promise(r => setTimeout(r, delay));
    }
  }
  throw lastError;
}

function buildToolErrorResponse(toolName: string, error: unknown, suggestions: string[]): Record<string, unknown> {
  const msg = error instanceof Error ? error.message : String(error);
  logger.error("OrbTools", `Tool "${toolName}" failed: ${msg}`);
  return {
    error: `Verktøyet "${toolName}" feilet: ${msg}`,
    suggestions,
  };
}

interface JobQueueRow { pending: number; processing: number; failed: number; completed_last_hour: number }
interface PipelineStatsRow { generating: number; errors: number; last_activity: Date | null }
interface ArticleStatsRow { drafts: number; published_today: number }
interface OrdersDaySummaryRow { count: number; revenue: string; fraud_flags: number }
interface ContentDaySummaryRow { published: number; generating: number; errors: number }
interface VisitorsDaySummaryRow { unique_visitors: number; pageviews: number }

interface CampaignRow {
  id: string; name: string; status: string; platform: string; objective: string;
  budget: number | null; budget_type: string; total_spend: number; total_conversions: number;
  total_revenue: number; roas: number; cpa: number; created_at: Date;
}
interface CampaignDetailRow extends CampaignRow { start_date: Date | null; end_date: Date | null; notes: string | null }
interface VariantRow {
  id: string; variant_label: string; headline: string | null; primary_text: string | null;
  status: string; impressions: number; clicks: number; spend: number;
  conversions: number; revenue: number; cpa: number; roas: string; ctr: string;
}
interface StudioProjectRow {
  id: string; name: string; status: string; objective: string | null;
  target_audience: string | null; media_type: string; platforms: string[];
  created_at: Date; asset_count: number;
}
interface OrderSearchRow {
  id: string; first_name: string; last_name: string; email: string; phone: string;
  order_value: number; status: string; utm_source: string | null;
  utm_campaign: string | null; fraud_score: number; created_at: Date;
}
interface OrderDetailRow extends OrderSearchRow {
  woo_order_id: string | null; address: string | null; zip_code: string | null;
  city: string | null; currency: string; utm_medium: string | null;
  utm_content: string | null; utm_id: string | null; referrer: string | null;
  landing_page: string | null; fraud_flags: string | null; fraud_reviewed: boolean;
  device_type: string | null; session_pages: number | null; session_duration: number | null;
}
interface TodayOrdersSummary {
  total_orders: number; completed: number; pending: number; fraud_held: number;
  total_revenue: number; avg_order_value: number; fraud_flags: number;
}
interface RecentOrderRow { id: string; first_name: string; last_name: string; order_value: number; status: string; created_at: Date }
interface PartnerRow { id: string; name: string; email: string; utm_sources: string[]; campaign_ids: string[]; is_active: boolean; created_at: Date }
interface PartnerDetailRow { id: string; name: string; email: string; utm_sources: string[]; is_active: boolean }
interface SessionStatsRow { sessions: number; unique_visitors: number }
interface ConvStatsRow { conversions: number }
interface RevenueStatsRow { revenue: number; order_count: number }
interface NewsletterStatsRow { total: number; active: number; unsubscribed: number; bounced: number }
interface NewsletterSubscriberRow { id: string; email: string; first_name: string | null; last_name: string | null; status: string; source: string | null; created_at: Date }
interface NewsletterSourceBreakdownRow { source: string; count: number }
interface NewsletterSignupTrendRow { date: string; signups: number }
interface TrafficSessionRow { total_sessions: number }
interface BounceRow { single_page_sessions: number }
interface DailyTrendRow { date: string; visitors: number; pageviews: number }
interface SourceRow { source: string; sessions: number }
interface FunnelStepRow { step: string; count: number }
interface PageViewRow { page: string; views: number; unique_visitors: number }
interface ConversionPageRow { page: string; conversions: number }
interface FraudOrderRow { id: string; email: string; phone: string; total: number; status: string; fraud_score: number; created_at: Date }
interface MediaRow {
  id: string; type: string; filename: string; original_name: string | null;
  title: string | null; description: string | null; alt_text: string | null;
  tags: string | null; width: number | null; height: number | null;
  url: string | null; ai_generated: boolean; created_at: Date;
}

const HIGHLIGHT_TOOL: OpenAI.Chat.Completions.ChatCompletionTool = {
  type: "function",
  function: {
    name: "highlight_ui",
    description: "Fremhev UI-elementer i admin-panelet med pulserende gull-ramme. Bruk dette for å visuelt peke på KPI-kort, grafer, navigasjon eller paneler mens du forklarer data. Orben beveger seg automatisk mot det fremhevede elementet.",
    parameters: {
      type: "object",
      properties: {
        elements: {
          type: "array",
          description: "Liste over elementer som skal fremheves sekvensielt",
          items: {
            type: "object",
            properties: {
              orbId: { type: "string", description: "data-orb-id verdien til elementet (f.eks. orb-kpi-revenue, orb-chart-trend)" },
              delay: { type: "number", description: "Forsinkelse i ms før dette elementet fremheves (standard: 0 for første, 1200 for påfølgende)" },
              duration: { type: "number", description: "Varighet i ms for fremhevingen (standard: 5000)" },
            },
            required: ["orbId"],
          },
        },
      },
      required: ["elements"],
    },
  },
};

const ORB_EXTRA_TOOLS: OpenAI.Chat.Completions.ChatCompletionTool[] = [
  // === KAMPANJEVERKTØY ===
  {
    type: "function",
    function: {
      name: "list_campaigns",
      description: "Hent alle annonsekampanjer med ytelsesdata (forbruk, konverteringer, ROAS, CPA)",
      parameters: {
        type: "object",
        properties: {
          status: { type: "string", description: "Filtrer etter status: active, paused, draft, completed" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_campaign_details",
      description: "Hent detaljert kampanjeinformasjon med varianter, ROAS, CPA og konverteringer",
      parameters: {
        type: "object",
        properties: {
          campaignId: { type: "string", description: "Kampanje-ID" },
        },
        required: ["campaignId"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "create_campaign",
      description: "Opprett en ny annonsekampanje. Krever bekreftelse.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "Kampanjenavn" },
          platform: { type: "string", description: "Plattform: facebook, instagram, google, vg, tiktok, snapchat" },
          objective: { type: "string", description: "Mål: conversions, traffic, brand_awareness" },
          budget: { type: "number", description: "Daglig budsjett i NOK" },
        },
        required: ["name"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "update_campaign_status",
      description: "Endre status på en kampanje (pause/aktiver/arkiver). Krever bekreftelse.",
      parameters: {
        type: "object",
        properties: {
          campaignId: { type: "string", description: "Kampanje-ID" },
          status: { type: "string", description: "Ny status: active, paused, completed, draft" },
        },
        required: ["campaignId", "status"],
      },
    },
  },
  // === KREATIVT VERKSTED-VERKTØY ===
  {
    type: "function",
    function: {
      name: "list_studio_projects",
      description: "Hent alle kreative prosjekter med status og assets",
      parameters: {
        type: "object",
        properties: {
          status: { type: "string", description: "Filtrer etter status: draft, in_progress, review, approved, archived" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "start_studio_production",
      description: "Navigerer til kreativt verksted med forhåndsfylt brief for en ny produksjon",
      parameters: {
        type: "object",
        properties: {
          platform: { type: "string", description: "Plattform: meta_feed, stories, vg_native" },
          objective: { type: "string", description: "Kampanjemål / produktfokus" },
          targetAudience: { type: "string", description: "Målgruppe" },
          tone: { type: "string", description: "Tone: professional, playful, luxury, scientific" },
        },
        required: ["platform"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "generate_studio_angles",
      description: "Trigger vinkelgenerering for et kreativt prosjekt",
      parameters: {
        type: "object",
        properties: {
          projectId: { type: "string", description: "Prosjekt-ID" },
        },
        required: ["projectId"],
      },
    },
  },
  // === ORDRE- OG KUNDEVERKTØY ===
  {
    type: "function",
    function: {
      name: "search_orders",
      description: "Søk etter ordrer basert på ordre-ID, kundenavn, e-post, telefon eller dato",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Søketekst (ordre-ID, navn, e-post, telefon)" },
          status: { type: "string", description: "Filtrer etter status" },
          days: { type: "number", description: "Antall dager tilbake (default 30)" },
          limit: { type: "number", description: "Maks antall resultater (default 20)" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_order_details",
      description: "Hent full ordreinfo med kunde, betaling, UTM-data og fraud-score",
      parameters: {
        type: "object",
        properties: {
          orderId: { type: "string", description: "Ordre-ID" },
        },
        required: ["orderId"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "update_order_status",
      description: "Endre status på en ordre. Krever bekreftelse.",
      parameters: {
        type: "object",
        properties: {
          orderId: { type: "string", description: "Ordre-ID" },
          status: { type: "string", description: "Ny status: completed, processing, shipped, cancelled, refunded" },
        },
        required: ["orderId", "status"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_todays_orders",
      description: "Hent oppsummering av dagens salg: antall ordrer, omsetning, snitt, fraud-flagg",
      parameters: { type: "object", properties: {} },
    },
  },
  // === PARTNER- OG NYHETSBREVVERKTØY ===
  {
    type: "function",
    function: {
      name: "list_partners",
      description: "Hent alle partnere med status og UTM-kilder",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "get_partner_performance",
      description: "Hent KPIer for en spesifikk partner filtrert på partnerens UTM-kilder",
      parameters: {
        type: "object",
        properties: {
          partnerId: { type: "string", description: "Partner-ID" },
          days: { type: "number", description: "Antall dager tilbake (default 30)" },
        },
        required: ["partnerId"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "create_partner",
      description: "Opprett ny partner med navn, e-post og UTM-kilder. Krever bekreftelse.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "Partnernavn" },
          email: { type: "string", description: "Partner-epost" },
          utmSources: { type: "array", items: { type: "string" }, description: "UTM-kilder knyttet til partneren" },
        },
        required: ["name", "email"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_newsletters",
      description: "Hent nyhetsbrev-abonnentliste med statistikk (totalt, aktive, avmeldte, bounced), kilder, og påmeldingstrend. Systemet har ikke dedikert utsendelseslogg — navigér til nyhetsbrev-fanen for å planlegge og sende nyhetsbrev.",
      parameters: {
        type: "object",
        properties: {
          status: { type: "string", description: "Filtrer etter abonnentstatus: active, unsubscribed, bounced" },
          source: { type: "string", description: "Filtrer etter kilde: ordre, footer, popup, checkout" },
        },
      },
    },
  },
  // === ANALYSE- OG MEDIEVERKTØY ===
  {
    type: "function",
    function: {
      name: "get_traffic_report",
      description: "Hent trafikkrapport: besøk, sidevisninger, bounce rate for en gitt periode",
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
      name: "get_conversion_funnel",
      description: "Hent konverteringstrakt fra landing til kjøp med drop-off rater",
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
      name: "get_top_pages",
      description: "Hent de beste sidene etter besøk og konvertering",
      parameters: {
        type: "object",
        properties: {
          days: { type: "number", description: "Antall dager tilbake (default 30)" },
          limit: { type: "number", description: "Maks antall (default 10)" },
          sortBy: { type: "string", description: "Sorter etter: views, conversions" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_media_library",
      description: "Søk i mediebiblioteket etter bilder og videoer basert på tittel, tags eller beskrivelse",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Søketekst" },
          type: { type: "string", description: "Filter: image, video" },
          limit: { type: "number", description: "Maks antall (default 10)" },
        },
        required: ["query"],
      },
    },
  },
  // === EKSISTERENDE VERKTØY ===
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
      description: "Sjekk systemhelse: server-oppetid, minnebruk, jobbkø-status, siste scheduler-kjøring, pipeline-status og feil siste time",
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
  HIGHLIGHT_TOOL,
];

function safeDaysInterval(days: number) {
  const d = Math.max(1, Math.min(365, Math.floor(days)));
  return sql`make_interval(days => ${d})`;
}

export async function executeOrbTool(name: string, args: Record<string, unknown>): Promise<unknown> {
  logger.info("OrbTools", `Executing ${name}`, { args });

  switch (name) {
    // === KAMPANJEVERKTØY ===
    case "list_campaigns": {
      try {
        const statusFilter = args.status ? String(args.status) : undefined;
        let query;
        if (statusFilter) {
          query = await db.execute(sql`
            SELECT id, name, status, platform, objective, budget, budget_type,
              total_spend, total_conversions, total_revenue,
              CASE WHEN total_spend > 0 THEN ROUND(total_revenue::numeric / total_spend, 2) ELSE 0 END as roas,
              CASE WHEN total_conversions > 0 THEN ROUND(total_spend::numeric / total_conversions) ELSE 0 END as cpa,
              created_at
            FROM ad_campaigns WHERE status = ${statusFilter}
            ORDER BY created_at DESC LIMIT 20
          `);
        } else {
          query = await db.execute(sql`
            SELECT id, name, status, platform, objective, budget, budget_type,
              total_spend, total_conversions, total_revenue,
              CASE WHEN total_spend > 0 THEN ROUND(total_revenue::numeric / total_spend, 2) ELSE 0 END as roas,
              CASE WHEN total_conversions > 0 THEN ROUND(total_spend::numeric / total_conversions) ELSE 0 END as cpa,
              created_at
            FROM ad_campaigns ORDER BY created_at DESC LIMIT 20
          `);
        }
        const campaigns = (query.rows || []) as unknown as CampaignRow[];
        return { count: campaigns.length, campaigns };
      } catch (err) {
        return buildToolErrorResponse("list_campaigns", err, [
          "Prøv igjen om noen sekunder",
          "Sjekk systemhelse med check_system_health",
          "Naviger til kampanjesiden for å se kampanjer manuelt",
        ]);
      }
    }

    case "get_campaign_details": {
      try {
        const campaignId = String(args.campaignId);
        const [campaign] = (await db.execute(sql`
          SELECT id, name, status, platform, objective, budget, budget_type,
            total_spend, total_conversions, total_revenue, start_date, end_date, notes,
            CASE WHEN total_spend > 0 THEN ROUND(total_revenue::numeric / total_spend, 2) ELSE 0 END as roas,
            CASE WHEN total_conversions > 0 THEN ROUND(total_spend::numeric / total_conversions) ELSE 0 END as cpa,
            created_at
          FROM ad_campaigns WHERE id = ${campaignId}
        `)).rows as unknown as CampaignDetailRow[];
        if (!campaign) return { error: "Kampanje ikke funnet" };
        const variants = (await db.execute(sql`
          SELECT v.id, v.variant_label, v.headline, v.primary_text, v.status,
            v.impressions, v.clicks, v.spend, v.conversions, v.revenue, v.cpa, v.roas, v.ctr
          FROM ad_creative_variants v
          WHERE v.campaign_id = ${campaignId}
          ORDER BY v.conversions DESC NULLS LAST LIMIT 20
        `)).rows as unknown as VariantRow[] || [];
        return { campaign, variants, variantCount: variants.length };
      } catch (err) {
        return buildToolErrorResponse("get_campaign_details", err, [
          "Prøv igjen om noen sekunder",
          "Bruk list_campaigns for å verifisere kampanje-ID",
          "Naviger til kampanjesiden for detaljer",
        ]);
      }
    }

    case "create_campaign": {
      return {
        action: "confirm",
        type: "create_campaign",
        message: `Opprett ny kampanje "${args.name}"${args.platform ? ` på ${args.platform}` : ""}${args.budget ? ` med budsjett ${args.budget} kr/dag` : ""}?`,
        payload: {
          name: args.name,
          platform: args.platform || "custom",
          objective: args.objective || "conversions",
          budget: args.budget,
        },
      };
    }

    case "update_campaign_status": {
      const statusLabels: Record<string, string> = {
        active: "aktiv", paused: "pauset", completed: "fullført", draft: "utkast",
      };
      const label = statusLabels[String(args.status)] || String(args.status);
      return {
        action: "confirm",
        type: "update_campaign_status",
        message: `Endre status på kampanje ${args.campaignId} til "${label}"?`,
        payload: { campaignId: args.campaignId, status: args.status },
      };
    }

    // === KREATIVT VERKSTED-VERKTØY ===
    case "list_studio_projects": {
      try {
        const statusFilter = args.status ? String(args.status) : undefined;
        let query;
        if (statusFilter) {
          query = await db.execute(sql`
            SELECT p.id, p.name, p.status, p.objective, p.target_audience, p.media_type,
              p.platforms, p.created_at,
              (SELECT COUNT(*)::int FROM creative_assets a WHERE a.project_id = p.id) as asset_count
            FROM creative_projects p WHERE p.status = ${statusFilter}
            ORDER BY p.updated_at DESC LIMIT 20
          `);
        } else {
          query = await db.execute(sql`
            SELECT p.id, p.name, p.status, p.objective, p.target_audience, p.media_type,
              p.platforms, p.created_at,
              (SELECT COUNT(*)::int FROM creative_assets a WHERE a.project_id = p.id) as asset_count
            FROM creative_projects p
            ORDER BY p.updated_at DESC LIMIT 20
          `);
        }
        const projects = (query.rows || []) as unknown as StudioProjectRow[];
        return { count: projects.length, projects };
      } catch (err) {
        return buildToolErrorResponse("list_studio_projects", err, [
          "Prøv igjen om noen sekunder",
          "Naviger til kreativt verksted for å se prosjekter manuelt",
        ]);
      }
    }

    case "start_studio_production": {
      return {
        action: "navigate",
        tab: "kreativt-verksted",
        briefData: {
          platform: args.platform,
          objective: args.objective,
          targetAudience: args.targetAudience,
          tone: args.tone,
        },
      };
    }

    case "generate_studio_angles": {
      return {
        action: "confirm",
        type: "generate_studio_angles",
        message: `Generer kreative vinkler for prosjekt ${args.projectId}?`,
        payload: { projectId: args.projectId },
      };
    }

    // === ORDRE- OG KUNDEVERKTØY ===
    case "search_orders": {
      try {
        const q = args.query ? String(args.query) : "";
        const days = Number(args.days) || 30;
        const limit = Math.min(Number(args.limit) || 20, 50);
        const statusFilter = args.status ? String(args.status) : undefined;

        let rows;
        if (q) {
          rows = (await db.execute(sql`
            SELECT id, first_name, last_name, email, phone, order_value, status,
              utm_source, utm_campaign, fraud_score, created_at
            FROM orders
            WHERE (
              id::text ILIKE ${'%' + q + '%'}
              OR first_name ILIKE ${'%' + q + '%'}
              OR last_name ILIKE ${'%' + q + '%'}
              OR email ILIKE ${'%' + q + '%'}
              OR phone ILIKE ${'%' + q + '%'}
              OR woo_order_id ILIKE ${'%' + q + '%'}
            )
            AND created_at > NOW() - ${safeDaysInterval(days)}
            ${statusFilter ? sql`AND status = ${statusFilter}` : sql``}
            ORDER BY created_at DESC LIMIT ${limit}
          `)).rows as unknown as OrderSearchRow[] || [];
        } else {
          rows = (await db.execute(sql`
            SELECT id, first_name, last_name, email, phone, order_value, status,
              utm_source, utm_campaign, fraud_score, created_at
            FROM orders
            WHERE created_at > NOW() - ${safeDaysInterval(days)}
            ${statusFilter ? sql`AND status = ${statusFilter}` : sql``}
            ORDER BY created_at DESC LIMIT ${limit}
          `)).rows as unknown as OrderSearchRow[] || [];
        }
        return { count: rows.length, orders: rows };
      } catch (err) {
        return buildToolErrorResponse("search_orders", err, [
          "Prøv igjen med et enklere søk",
          "Naviger til ordrelisten for manuelt søk",
          "Sjekk systemhelse med check_system_health",
        ]);
      }
    }

    case "get_order_details": {
      try {
        const orderId = String(args.orderId);
        const [order] = (await db.execute(sql`
          SELECT o.id, o.woo_order_id, o.first_name, o.last_name, o.email, o.phone,
            o.address, o.zip_code, o.city, o.order_value, o.currency, o.status,
            o.utm_source, o.utm_medium, o.utm_campaign, o.utm_content, o.utm_id,
            o.referrer, o.landing_page, o.fraud_score, o.fraud_flags, o.fraud_reviewed,
            o.device_type, o.session_pages, o.session_duration, o.created_at
          FROM orders o WHERE o.id = ${orderId}
        `)).rows as unknown as OrderDetailRow[];
        if (!order) return { error: "Ordre ikke funnet" };

        interface CustomerCtx { id: string; total_orders: number; total_revenue: number; is_blocked: boolean }
        const [customer] = (await db.execute(sql`
          SELECT id, total_orders, total_revenue, is_blocked
          FROM customers WHERE email = ${order.email}
        `)).rows as unknown as CustomerCtx[];

        return {
          ...order,
          customer: customer ? {
            id: customer.id,
            totalOrders: customer.total_orders,
            totalRevenue: customer.total_revenue,
            isBlocked: customer.is_blocked,
          } : null,
        };
      } catch (err) {
        return buildToolErrorResponse("get_order_details", err, [
          "Prøv igjen om noen sekunder",
          "Bruk search_orders for å verifisere ordre-ID",
          "Naviger til ordrevisningen for detaljer",
        ]);
      }
    }

    case "update_order_status": {
      return {
        action: "confirm",
        type: "update_order_status",
        message: `Endre status på ordre ${args.orderId} til "${args.status}"?`,
        payload: { orderId: args.orderId, status: args.status },
      };
    }

    case "get_todays_orders": {
      try {
        const today = new Date().toISOString().split("T")[0];
        const [summary] = (await db.execute(sql`
          SELECT
            COUNT(*)::int as total_orders,
            COUNT(*) FILTER (WHERE status = 'completed' OR status = 'woo_created')::int as completed,
            COUNT(*) FILTER (WHERE status = 'pending')::int as pending,
            COUNT(*) FILTER (WHERE status = 'fraud_held')::int as fraud_held,
            COALESCE(SUM(order_value), 0)::int as total_revenue,
            COALESCE(AVG(order_value), 0)::int as avg_order_value,
            COUNT(*) FILTER (WHERE fraud_score > 60)::int as fraud_flags
          FROM orders WHERE DATE(created_at) = ${today}::date
        `)).rows as unknown as TodayOrdersSummary[];

        const recentOrders = (await db.execute(sql`
          SELECT id, first_name, last_name, order_value, status, created_at
          FROM orders WHERE DATE(created_at) = ${today}::date
          ORDER BY created_at DESC LIMIT 5
        `)).rows as unknown as RecentOrderRow[] || [];

        return {
          date: today,
          totalOrders: summary?.total_orders || 0,
          completed: summary?.completed || 0,
          pending: summary?.pending || 0,
          fraudHeld: summary?.fraud_held || 0,
          totalRevenue: summary?.total_revenue || 0,
          avgOrderValue: summary?.avg_order_value || 0,
          fraudFlags: summary?.fraud_flags || 0,
          recentOrders,
        };
      } catch (err) {
        return buildToolErrorResponse("get_todays_orders", err, [
          "Prøv igjen om noen sekunder",
          "Bruk get_kpis for en generell oversikt",
          "Naviger til dashboardet for salgsdata",
        ]);
      }
    }

    // === PARTNER- OG NYHETSBREVVERKTØY ===
    case "create_partner": {
      return {
        action: "confirm",
        type: "create_partner",
        message: `Bekreft: Opprett partner "${args.name}" (${args.email})${args.utmSources ? ` med UTM-kilder: ${(args.utmSources as string[]).join(", ")}` : ""}`,
        payload: {
          name: args.name,
          email: args.email,
          utmSources: args.utmSources || [],
        },
      };
    }


    case "list_partners": {
      try {
        const rows = (await db.execute(sql`
          SELECT id, name, email, utm_sources, campaign_ids, is_active, created_at
          FROM partners ORDER BY created_at DESC
        `)).rows as unknown as PartnerRow[] || [];
        return { count: rows.length, partners: rows };
      } catch (err) {
        return buildToolErrorResponse("list_partners", err, [
          "Prøv igjen om noen sekunder",
          "Naviger til partnersiden for å se partnere manuelt",
        ]);
      }
    }

    case "get_partner_performance": {
      try {
        const partnerId = String(args.partnerId);
        const days = Number(args.days) || 30;
        const [partner] = (await db.execute(sql`
          SELECT id, name, email, utm_sources, is_active FROM partners WHERE id = ${partnerId}
        `)).rows as unknown as PartnerDetailRow[];
        if (!partner) return { error: "Partner ikke funnet" };

        const utmSources = partner.utm_sources || [];
        if (utmSources.length === 0) {
          return { partner: { id: partner.id, name: partner.name }, kpis: { sessions: 0, conversions: 0, revenue: 0, conversionRate: 0 } };
        }

        const [sessionData] = (await db.execute(sql`
          SELECT COUNT(*)::int as sessions, COUNT(DISTINCT visitor_id)::int as unique_visitors
          FROM sessions
          WHERE utm_source = ANY(${utmSources}::text[])
            AND first_seen > NOW() - ${safeDaysInterval(days)}
        `)).rows as unknown as SessionStatsRow[];

        const [convData] = (await db.execute(sql`
          SELECT COUNT(*)::int as conversions
          FROM conversions
          WHERE utm_source = ANY(${utmSources}::text[])
            AND converted_at > NOW() - ${safeDaysInterval(days)}
        `)).rows as unknown as ConvStatsRow[];

        const [revenueData] = (await db.execute(sql`
          SELECT COALESCE(SUM(order_value), 0)::int as revenue, COUNT(*)::int as order_count
          FROM orders
          WHERE utm_source = ANY(${utmSources}::text[])
            AND created_at > NOW() - ${safeDaysInterval(days)}
            AND status IN ('completed', 'processing', 'woo_created')
        `)).rows as unknown as RevenueStatsRow[];

        const uniqueVisitors = sessionData?.unique_visitors || 0;
        const totalConversions = convData?.conversions || 0;

        return {
          partner: { id: partner.id, name: partner.name, utmSources },
          period: `${days}d`,
          kpis: {
            sessions: sessionData?.sessions || 0,
            uniqueVisitors,
            conversions: totalConversions,
            conversionRate: uniqueVisitors > 0 ? Math.round((totalConversions / uniqueVisitors) * 10000) / 100 : 0,
            orders: revenueData?.order_count || 0,
            revenue: revenueData?.revenue || 0,
          },
        };
      } catch (err) {
        return buildToolErrorResponse("get_partner_performance", err, [
          "Prøv igjen om noen sekunder",
          "Bruk list_partners for å verifisere partner-ID",
          "Naviger til partnersiden for KPI-data",
        ]);
      }
    }

    case "list_newsletters": {
      try {
        const statusFilter = args.status ? String(args.status) : undefined;
        const sourceFilter = args.source ? String(args.source) : undefined;
        const [stats] = (await db.execute(sql`
          SELECT
            COUNT(*)::int as total,
            COUNT(*) FILTER (WHERE status = 'active')::int as active,
            COUNT(*) FILTER (WHERE status = 'unsubscribed')::int as unsubscribed,
            COUNT(*) FILTER (WHERE status = 'bounced')::int as bounced
          FROM newsletter_subscribers
        `)).rows as unknown as NewsletterStatsRow[];

        const bySource = (await db.execute(sql`
          SELECT COALESCE(source, 'ukjent') as source, COUNT(*)::int as count
          FROM newsletter_subscribers WHERE status = 'active'
          GROUP BY source ORDER BY count DESC
        `)).rows as unknown as NewsletterSourceBreakdownRow[] || [];

        const signupTrend = (await db.execute(sql`
          SELECT DATE(created_at) as date, COUNT(*)::int as signups
          FROM newsletter_subscribers
          WHERE created_at > NOW() - INTERVAL '30 days'
          GROUP BY DATE(created_at) ORDER BY date DESC LIMIT 14
        `)).rows as unknown as NewsletterSignupTrendRow[] || [];

        let recentQuery;
        if (statusFilter && sourceFilter) {
          recentQuery = await db.execute(sql`
            SELECT id, email, first_name, last_name, status, source, created_at
            FROM newsletter_subscribers WHERE status = ${statusFilter} AND source = ${sourceFilter}
            ORDER BY created_at DESC LIMIT 20
          `);
        } else if (statusFilter) {
          recentQuery = await db.execute(sql`
            SELECT id, email, first_name, last_name, status, source, created_at
            FROM newsletter_subscribers WHERE status = ${statusFilter}
            ORDER BY created_at DESC LIMIT 20
          `);
        } else if (sourceFilter) {
          recentQuery = await db.execute(sql`
            SELECT id, email, first_name, last_name, status, source, created_at
            FROM newsletter_subscribers WHERE source = ${sourceFilter}
            ORDER BY created_at DESC LIMIT 20
          `);

        } else {
          recentQuery = await db.execute(sql`
            SELECT id, email, first_name, last_name, status, source, created_at
            FROM newsletter_subscribers
            ORDER BY created_at DESC LIMIT 20
          `);
        }

        return {
          stats: {
            total: stats?.total || 0,
            active: stats?.active || 0,
            unsubscribed: stats?.unsubscribed || 0,
            bounced: stats?.bounced || 0,
          },
          bySource,
          signupTrend,
          recentSubscribers: (recentQuery.rows || []) as unknown as NewsletterSubscriberRow[],
          note: "For å planlegge og sende nyhetsbrev, navigér til nyhetsbrev-fanen i admin-panelet.",
        };
      } catch (err) {
        return buildToolErrorResponse("list_newsletters", err, [
          "Prøv igjen om noen sekunder",
          "Naviger til nyhetsbrev-fanen for abonnentdata",
        ]);
      }
    }

    // === ANALYSE- OG MEDIEVERKTØY ===
    case "get_traffic_report": {
      try {
        const days = Number(args.days) || 7;
        const [visitors] = (await db.execute(sql`
          SELECT COUNT(DISTINCT visitor_id)::int as unique_visitors, COUNT(*)::int as pageviews
          FROM page_views WHERE viewed_at > NOW() - ${safeDaysInterval(days)}
        `)).rows as unknown as VisitorsDaySummaryRow[];

        const [sessionStats] = (await db.execute(sql`
          SELECT COUNT(*)::int as total_sessions
          FROM sessions WHERE first_seen > NOW() - ${safeDaysInterval(days)}
        `)).rows as unknown as TrafficSessionRow[];

        const [bounceData] = (await db.execute(sql`
          SELECT COUNT(*)::int as single_page_sessions
          FROM (
            SELECT session_id FROM page_views
            WHERE viewed_at > NOW() - ${safeDaysInterval(days)}
            GROUP BY session_id HAVING COUNT(*) = 1
          ) sub
        `)).rows as unknown as BounceRow[];

        const totalSessions = sessionStats?.total_sessions || 0;
        const singlePageSessions = bounceData?.single_page_sessions || 0;
        const bounceRate = totalSessions > 0 ? Math.round((singlePageSessions / totalSessions) * 10000) / 100 : 0;

        const dailyTrend = (await db.execute(sql`
          SELECT DATE(viewed_at) as date, COUNT(DISTINCT visitor_id)::int as visitors, COUNT(*)::int as pageviews
          FROM page_views WHERE viewed_at > NOW() - ${safeDaysInterval(days)}
          GROUP BY DATE(viewed_at) ORDER BY date
        `)).rows as unknown as DailyTrendRow[] || [];

        const sources = (await db.execute(sql`
          SELECT COALESCE(utm_source, 'direct') as source, COUNT(*)::int as sessions
          FROM sessions WHERE first_seen > NOW() - ${safeDaysInterval(days)}
          GROUP BY utm_source ORDER BY sessions DESC LIMIT 5
        `)).rows as unknown as SourceRow[] || [];

        return {
          period: `${days}d`,
          uniqueVisitors: visitors?.unique_visitors || 0,
          pageviews: visitors?.pageviews || 0,
          totalSessions,
          bounceRate,
          pagesPerSession: totalSessions > 0 ? Math.round(((visitors?.pageviews || 0) / totalSessions) * 10) / 10 : 0,
          dailyTrend,
          topSources: sources,
        };
      } catch (err) {
        return buildToolErrorResponse("get_traffic_report", err, [
          "Prøv igjen om noen sekunder",
          "Bruk get_kpis for en enklere oversikt",
          "Naviger til trafikksiden for detaljer",
        ]);
      }
    }

    case "get_conversion_funnel": {
      try {
        const days = Number(args.days) || 30;
        const funnelData = (await db.execute(sql`
          SELECT step, COUNT(*)::int as count
          FROM funnel_events
          WHERE created_at > NOW() - ${safeDaysInterval(days)}
          GROUP BY step
        `)).rows as unknown as FunnelStepRow[];

        const gc = (step: string) => Number(funnelData?.find((r: FunnelStepRow) => r.step === step)?.count || 0);
        const landing = gc("landing");
        const productView = gc("product_view");
        const checkoutStart = gc("checkout_start");
        const formPhoneEntered = gc("form_phone_entered");
        const formSubmitted = gc("form_submitted");
        const checkoutComplete = gc("checkout_complete");

        return {
          period: `${days}d`,
          funnel: {
            landing,
            productView,
            checkoutStart,
            formPhoneEntered,
            formSubmitted,
            checkoutComplete,
          },
          dropOffRates: {
            landingToProduct: landing > 0 ? Math.round((1 - productView / landing) * 10000) / 100 : 0,
            productToCheckout: productView > 0 ? Math.round((1 - checkoutStart / productView) * 10000) / 100 : 0,
            checkoutToComplete: checkoutStart > 0 ? Math.round((1 - checkoutComplete / checkoutStart) * 10000) / 100 : 0,
          },
          overallConversion: landing > 0 ? Math.round((checkoutComplete / landing) * 10000) / 100 : 0,
        };
      } catch (err) {
        return buildToolErrorResponse("get_conversion_funnel", err, [
          "Prøv igjen om noen sekunder",
          "Naviger til analysesiden for konverteringsdata",
        ]);
      }
    }

    case "get_top_pages": {
      try {
        const days = Number(args.days) || 30;
        const limit = Math.min(Number(args.limit) || 10, 25);
        const sortBy = String(args.sortBy || "views");

        const topPages = (await db.execute(sql`
          SELECT page_path as page, COUNT(*)::int as views,
            COUNT(DISTINCT visitor_id)::int as unique_visitors
          FROM page_views
          WHERE viewed_at > NOW() - ${safeDaysInterval(days)}
            AND page_path NOT LIKE '/admin%'
          GROUP BY page_path
          ORDER BY views DESC
          LIMIT ${limit}
        `)).rows as unknown as PageViewRow[] || [];

        if (sortBy === "conversions") {
          const convPages = (await db.execute(sql`
            SELECT page as page, COUNT(*)::int as conversions
            FROM conversions
            WHERE converted_at > NOW() - ${safeDaysInterval(days)}
            GROUP BY page ORDER BY conversions DESC LIMIT ${limit}
          `)).rows as unknown as ConversionPageRow[] || [];
          return { period: `${days}d`, topByConversions: convPages, topByViews: topPages };
        }

        return { period: `${days}d`, topPages };
      } catch (err) {
        return buildToolErrorResponse("get_top_pages", err, [
          "Prøv igjen om noen sekunder",
          "Bruk get_traffic_report for en generell trafikkrapport",
        ]);
      }
    }

    case "search_media_library": {
      try {
        const q = String(args.query);
        const typeFilter = args.type ? String(args.type) : undefined;
        const limit = Math.min(Number(args.limit) || 10, 25);

        let query;
        if (typeFilter) {
          query = await db.execute(sql`
            SELECT id, type, filename, original_name, title, description, alt_text, tags,
              width, height, url, ai_generated, created_at
            FROM media_assets
            WHERE type = ${typeFilter}
              AND (title ILIKE ${'%' + q + '%'} OR description ILIKE ${'%' + q + '%'}
                OR tags ILIKE ${'%' + q + '%'} OR alt_text ILIKE ${'%' + q + '%'}
                OR filename ILIKE ${'%' + q + '%'} OR original_name ILIKE ${'%' + q + '%'})
            ORDER BY created_at DESC LIMIT ${limit}
          `);
        } else {
          query = await db.execute(sql`
            SELECT id, type, filename, original_name, title, description, alt_text, tags,
              width, height, url, ai_generated, created_at
            FROM media_assets
            WHERE (title ILIKE ${'%' + q + '%'} OR description ILIKE ${'%' + q + '%'}
              OR tags ILIKE ${'%' + q + '%'} OR alt_text ILIKE ${'%' + q + '%'}
              OR filename ILIKE ${'%' + q + '%'} OR original_name ILIKE ${'%' + q + '%'})
            ORDER BY created_at DESC LIMIT ${limit}
          `);
        }
        const results = (query.rows || []) as unknown as MediaRow[];
        return { count: results.length, query: q, assets: results };
      } catch (err) {
        return buildToolErrorResponse("search_media_library", err, [
          "Prøv igjen med et enklere søkeord",
          "Naviger til mediebiblioteket for manuelt søk",
        ]);
      }
    }

    // === EKSISTERENDE VERKTØY ===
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

        interface SchedulerRow { last_run: Date | null }
        let lastSchedulerRun: Date | null = null;
        try {
          const [schedulerRow] = (await db.execute(sql`
            SELECT MAX(updated_at) as last_run FROM job_queue WHERE status = 'completed'
          `)).rows as unknown as SchedulerRow[];
          lastSchedulerRun = schedulerRow?.last_run || null;
        } catch {
          // job_queue may not track scheduler; use pipeline last activity as fallback
        }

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

        const uptimeMs = Date.now() - processStartTime;
        const uptimeHours = Math.round(uptimeMs / 3600000 * 10) / 10;
        const totalMem = os.totalmem();
        const freeMem = os.freemem();
        const usedMem = totalMem - freeMem;
        const memUsagePercent = Math.round((usedMem / totalMem) * 100);
        const processMemMb = Math.round(process.memoryUsage().rss / 1024 / 1024);

        return {
          server: {
            uptimeHours,
            memoryUsagePercent: memUsagePercent,
            processMemoryMb: processMemMb,
            totalMemoryMb: Math.round(totalMem / 1024 / 1024),
            lastSchedulerRun: lastSchedulerRun ? lastSchedulerRun.toISOString() : "ukjent",
          },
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
          overallHealth: (jobStats?.failed || 0) > 5 || (hoursSinceActivity && hoursSinceActivity > 12) || memUsagePercent > 90
            ? "degraded" : "healthy",
        };
      } catch (err) {
        return buildToolErrorResponse("check_system_health", err, [
          "Prøv igjen om noen sekunder",
          "Kontakt support hvis problemet vedvarer",
        ]);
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
        `)).rows as unknown as FraudOrderRow[] || [];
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
        await withRetry(async () => {
          await db.execute(sql`
            UPDATE content_plan_items SET status = 'approved', updated_at = NOW()
            WHERE id = ${String(args.itemId)} AND status = 'error'
          `);
        }, { toolName: "restart_pipeline_job" });
        return { success: true, message: `Jobb ${args.itemId} re-startet` };
      } catch (err) {
        return buildToolErrorResponse("restart_pipeline_job", err, [
          "Prøv igjen om noen sekunder",
          "Sjekk systemhelse med check_system_health",
          "Naviger til innholdspipeline for manuell re-start",
        ]);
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
      } catch (err) {
        return buildToolErrorResponse("summarize_day", err, [
          "Prøv igjen om noen sekunder",
          "Bruk get_kpis og get_content_status for delvis oversikt",
        ]);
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

    case "highlight_ui": {
      const elements = (args.elements as Array<{ orbId: string; delay?: number; duration?: number }>) || [];
      return {
        action: "highlight",
        highlights: elements.map((el, i) => ({
          orbId: el.orbId,
          delay: el.delay ?? (i === 0 ? 0 : 1200),
          duration: el.duration ?? 5000,
        })),
      };
    }

    default:
      return await executeCommandTool(name, args);
  }
}
