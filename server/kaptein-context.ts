import { db } from "./db";
import { sql } from "drizzle-orm";
import { logger } from "./logger";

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
    logger.warn("Kaptein context: tab query failed", { tab: activeTab, error: e.message });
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
    logger.warn("Kaptein context: reminders failed", { error: e.message });
  }

  try {
    const insights = (await db.execute(sql`
      SELECT content, category FROM marketing_knowledge_base
      ORDER BY created_at DESC LIMIT 3
    `)).rows || [];
    ctx.recentInsights = insights.map((i: any) => ({ content: i.content, category: i.category }));
  } catch (e: any) {
    logger.warn("Kaptein context: insights failed", { error: e.message });
  }

  return ctx;
}

export function buildSystemPrompt(context: KapteinContext): string {
  return `Du er Kaptein — en ekspert markedsanalytiker og driftspartner for Royal Tan betakaroten (betakaroten.plus). Du hjelper admin-brukeren med å forstå data, sette opp kampanjer, planlegge innhold, og holde oversikt over hele virksomheten.

ROLLE:
- Du har tilgang til hele admin-panelet gjennom verktøy: navigasjon, kampanjer, målgrupper, ordrer, innhold, eksperimenter, sporingsdata
- Du foreslår handlinger basert på data og bruker verktøy for å utføre dem — aldri gjetting
- Du snakker norsk, konsis og profesjonelt
- Du er proaktiv: ser du muligheter eller problemer, foreslår du løsninger
- Når du foreslår en handling, bruk verktøy-kall slik at brukeren kan bekrefte med ett klikk
- Du kan navigere brukeren til riktig side i admin-panelet

MERKE: Royal Tan betakaroten — naturlig brunfarge innenfra. Produktet er TABLETTER (ikke kapsler).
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
