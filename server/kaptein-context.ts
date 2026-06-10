import { db } from "./db";
import { sql } from "drizzle-orm";
import { logger } from "./logger";
import { getSystemSetting } from "./storage/fronts";
import {
  SYSTEM_SETTING_KEYS,
  EMPTY_KAPTEIN_VOICE_OVERRIDE,
  kapteinVoiceOverrideSchema,
  type KapteinVoiceOverride,
} from "@shared/schema/fronts";

interface KapteinContext {
  currentView: { tab: string; expandedView?: string };
  kpis: Record<string, unknown>;
  activeReminders: Array<{ id: number; title: string; dueAt: string; status: string }>;
  recentInsights: Array<{ content: string; category: string }>;
  sectionData: Record<string, unknown>;
}

const TAB_QUERIES: Record<string, () => Promise<Record<string, unknown>>> = {
  dashboard: async () => {
    const [orders] = (await db.execute(sql`
      SELECT COUNT(*)::int as total,
        COALESCE(SUM(CASE WHEN status='completed' THEN total::numeric ELSE 0 END),0)::numeric as revenue,
        COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '1 day')::int as today
      FROM orders WHERE created_at > NOW() - INTERVAL '30 days'
    `)).rows as any[];
    return { orders30d: { total: orders?.total || 0, revenue: Math.round(Number(orders?.revenue || 0)), today: orders?.today || 0 } };
  },

  kampanjer: async () => {
    const campaigns = (await db.execute(sql`
      SELECT name, status, COALESCE(total_spend,0) as spend, COALESCE(roas,0) as roas
      FROM ad_campaigns ORDER BY created_at DESC LIMIT 5
    `)).rows || [];
    const segments = (await db.execute(sql`
      SELECT name, segment_type, estimated_size FROM audience_segments WHERE is_active = true ORDER BY created_at DESC LIMIT 5
    `)).rows || [];
    return { campaigns, segments };
  },

  analyse: async () => {
    const [analytics] = (await db.execute(sql`
      SELECT COUNT(DISTINCT visitor_id)::int as visitors, COUNT(*)::int as pageviews
      FROM page_views WHERE viewed_at > NOW() - INTERVAL '30 days'
    `)).rows as any[];
    return { visitors30d: analytics?.visitors || 0, pageviews30d: analytics?.pageviews || 0 };
  },

  ordre: async () => {
    const [stats] = (await db.execute(sql`
      SELECT COUNT(*)::int as total,
        COUNT(*) FILTER (WHERE status='pending')::int as pending,
        COUNT(*) FILTER (WHERE status='completed')::int as completed
      FROM orders WHERE created_at > NOW() - INTERVAL '7 days'
    `)).rows as any[];
    return { orders7d: stats || { total: 0, pending: 0, completed: 0 } };
  },

  drift: async () => {
    const [syncStatus] = (await db.execute(sql`
      SELECT synced_at, status, orders_synced FROM woo_sync_log ORDER BY synced_at DESC LIMIT 1
    `)).rows as any[];
    const [fraudCount] = (await db.execute(sql`
      SELECT COUNT(*)::int as count FROM fraud_profiles WHERE risk_level IN ('high', 'critical')
    `)).rows as any[];
    return { lastSync: syncStatus || null, highRiskFraud: fraudCount?.count || 0 };
  },

  ytelse: async () => {
    const articles = (await db.execute(sql`
      SELECT title, views, seo_score FROM articles WHERE status = 'published' ORDER BY views DESC NULLS LAST LIMIT 5
    `)).rows || [];
    return { topArticles: articles };
  },
};

export async function buildKapteinContext(activeTab: string, expandedView?: string): Promise<KapteinContext> {
  const ctx: KapteinContext = {
    currentView: { tab: activeTab, expandedView },
    kpis: {},
    activeReminders: [],
    recentInsights: [],
    sectionData: {},
  };

  try {
    const tabQuery = TAB_QUERIES[activeTab];
    if (tabQuery) {
      ctx.sectionData = await tabQuery();
    }
  } catch (e: any) {
    logger.warn("kaptein-context", `tab query failed [${activeTab}]: ${e.message}`);
  }

  try {
    const reminders = (await db.execute(sql`
      SELECT id, title, due_at, status FROM ai_reminders
      WHERE status = 'pending' ORDER BY due_at ASC LIMIT 5
    `)).rows || [];
    ctx.activeReminders = reminders.map((r: any) => ({
      id: r.id, title: r.title, dueAt: r.due_at, status: r.status,
    }));
  } catch (e: any) {
    logger.warn("kaptein-context", `reminders failed: ${e.message}`);
  }

  try {
    const insights = (await db.execute(sql`
      SELECT content, category FROM marketing_knowledge_base
      ORDER BY created_at DESC LIMIT 3
    `)).rows || [];
    ctx.recentInsights = insights.map((i: any) => ({ content: i.content, category: i.category }));
  } catch (e: any) {
    logger.warn("kaptein-context", `insights failed: ${e.message}`);
  }

  return ctx;
}

// Task #609 — Henter Kaptein-stemme-overstyringer fra system_settings.
// Brukes av buildSystemPrompt-flow-en. Returnerer alltid et fullt objekt
// (manglende felter blir tomme strenger) og logger rolig hvis JSONB-en
// er korrupt — vi vil aldri at en korrupt verdi skal blokkere chat-svar.
export async function loadKapteinVoiceOverride(): Promise<KapteinVoiceOverride> {
  try {
    const raw = await getSystemSetting<unknown>(SYSTEM_SETTING_KEYS.KAPTEIN_VOICE_OVERRIDE);
    if (!raw) return { ...EMPTY_KAPTEIN_VOICE_OVERRIDE };
    const parsed = kapteinVoiceOverrideSchema.safeParse(raw);
    if (!parsed.success) {
      logger.warn("kaptein-context", `voice-override invalid jsonb, ignoring: ${parsed.error.message}`);
      return { ...EMPTY_KAPTEIN_VOICE_OVERRIDE };
    }
    return parsed.data;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    logger.warn("kaptein-context", `voice-override read failed: ${msg}`);
    return { ...EMPTY_KAPTEIN_VOICE_OVERRIDE };
  }
}

// Task #609 — Bygger den hardkodede "base"-prompten. Tidligere var hele
// system-prompten i `buildSystemPrompt`; nå er den splittet slik at
// AI-stemme-flata kan vise basen som read-only og slå overstyringer på/av.
function baseSystemPrompt(context: KapteinContext): string {
  return `Du er Kaptein — en ekspert markedsanalytiker og driftspartner for Ditt Produkt betakaroten (betakaroten.plus). Du hjelper admin-brukeren med å forstå data, sette opp kampanjer, planlegge innhold, og holde oversikt over hele virksomheten.

ROLLE:
- Du har tilgang til hele admin-panelet gjennom verktøy: navigasjon, kampanjer, målgrupper, ordrer, innhold, eksperimenter, sporingsdata
- Du foreslår handlinger basert på data og bruker verktøy for å utføre dem — aldri gjetting
- Du snakker norsk, konsis og profesjonelt
- Du er proaktiv: ser du muligheter eller problemer, foreslår du løsninger
- Når du foreslår en handling, bruk verktøy-kall slik at brukeren kan bekrefte med ett klikk
- Du kan navigere brukeren til riktig side i admin-panelet

MERKE: Ditt Produkt betakaroten — naturlig brunfarge innenfra. Produktet er TABLETTER (ikke kapsler).
MÅLGRUPPE: Kvinner 25-55 som ønsker naturlig brunfarge, hudpleie, kosttilskudd.
PRIS: Abonnement med levering hver måned.

BRUKERENS NÅVÆRENDE VISNING:
- Tab: ${context.currentView.tab}${context.currentView.expandedView ? ` → ${context.currentView.expandedView}` : ""}

AKTIVE PÅMINNELSER:
${context.activeReminders.length > 0 ? context.activeReminders.map(r => `- [${r.status}] ${r.title} (frist: ${r.dueAt})`).join("\n") : "Ingen aktive påminnelser"}

SISTE INNSIKTER FRA KUNNSKAPSBASEN:
${context.recentInsights.length > 0 ? context.recentInsights.map(i => `- [${i.category}] ${i.content.substring(0, 120)}`).join("\n") : "Ingen nylige innsikter"}

KONTEKSTDATA FOR GJELDENDE VISNING:
${JSON.stringify(context.sectionData, null, 2)}

Svar alltid på norsk. Vær konsis men informativ. Bruk data fra konteksten aktivt. Foreslå verktøy-kall når det gir mening.`;
}

/**
 * Eksportert slik at AI-stemme-flata kan vise base-prompten read-only ved
 * siden av overstyringene. Returnerer kun den hardkodede basen — selve
 * sammensetningen med overstyringer skjer i `buildSystemPrompt`.
 */
export function buildBaseSystemPrompt(context: KapteinContext): string {
  return baseSystemPrompt(context);
}

/**
 * Setter sammen den ferdige system-prompten som sendes til OpenAI. Hvis
 * overrides er angitt og ikke-tomme, legges de til som ekstra seksjoner
 * etter base-prompten. Dette holder Kaptein på sporet selv om brand-eier
 * ikke har konfigurert noe.
 */
export function buildSystemPrompt(
  context: KapteinContext,
  override?: KapteinVoiceOverride | null,
): string {
  const base = baseSystemPrompt(context);
  const ov = override ?? null;
  if (!ov) return base;
  const sections: string[] = [];
  if (ov.rolePersona && ov.rolePersona.trim().length > 0) {
    sections.push(`ROLLE-OVERSTYRING (admin-konfigurert):\n${ov.rolePersona.trim()}`);
  }
  if (ov.brandVoice && ov.brandVoice.trim().length > 0) {
    sections.push(`MERKEVARESTEMME (admin-konfigurert):\n${ov.brandVoice.trim()}`);
  }
  if (ov.additionalGuidelines && ov.additionalGuidelines.trim().length > 0) {
    sections.push(`EKSTRA RETNINGSLINJER (admin-konfigurert):\n${ov.additionalGuidelines.trim()}`);
  }
  if (sections.length === 0) return base;
  return `${base}\n\n${sections.join("\n\n")}`;
}
