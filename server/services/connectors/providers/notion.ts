// Task #485 — Notion-connector. Synker valgt database (f.eks. kundeservice-FAQ)
// inn i admin sin kunnskaps-base. Internal Integration Token, database-velger,
// periodisk re-sync. Notion eksponerer ikke webhooks i åpen API enda — vi
// markerer derfor `supportsWebhooks: false` og lar polling være primær mekanisme.

import type {
  BaseConnector,
  ConnectorContext,
  ConnectorTestResult,
} from "../base-connector";
import type { ActionHandler, ConnectorAction } from "../action-catalog";

export const NOTION_PROVIDER_ID = "notion";

const NOTION_API_BASE = "https://api.notion.com/v1";
const NOTION_VERSION = "2022-06-28";

export const notionConnector: BaseConnector = {
  kind: "data",
  provider: NOTION_PROVIDER_ID,
  displayName: "Notion",
  description:
    "Importer rader fra en valgt Notion-database som kunnskapsbase-artikler. Internal Integration Token + database-velger.",
  category: "Kunnskap",
  supportsWebhooks: false,
  supportsTest: true,
  requiredConfigFields: [
    {
      key: "database_id",
      label: "Database-ID",
      type: "text",
      required: true,
      placeholder: "32-tegns Notion database-ID",
      helpText: "Hentes fra database-URL-en i Notion (etter '/').",
    },
    {
      key: "title_property",
      label: "Tittel-property",
      type: "text",
      required: false,
      placeholder: "Name",
      helpText: "Navnet på title-property-en i databasen. Default: 'Name'.",
    },
    {
      key: "integration_token",
      label: "Internal Integration Token",
      type: "secret",
      required: true,
      isSecret: true,
      placeholder: "secret_…",
      helpText: "Opprett i Notion → Settings → Integrations → New internal integration.",
    },
  ],
  async testConnection(ctx: ConnectorContext): Promise<ConnectorTestResult> {
    const token = ctx.secrets.integration_token;
    const dbId = String(ctx.config.database_id ?? "").trim();
    if (!token || !dbId) return { ok: false, message: "Mangler integration_token eller database_id." };
    try {
      const res = await fetch(`${NOTION_API_BASE}/databases/${encodeURIComponent(dbId)}`, {
        headers: { Authorization: `Bearer ${token}`, "Notion-Version": NOTION_VERSION },
      });
      if (res.status === 401) return { ok: false, message: "Ugyldig integration_token (401)." };
      if (res.status === 404) return { ok: false, message: "Database ikke funnet — har integrasjonen tilgang?" };
      if (!res.ok) return { ok: false, message: `Notion svarte ${res.status}` };
      const body = await res.json() as { id?: string; title?: Array<{ plain_text?: string }> };
      const title = body.title?.[0]?.plain_text ?? "(uten tittel)";
      return { ok: true, message: `Tilkoblet database "${title}"`, details: { databaseId: body.id, title } };
    } catch (err: unknown) {
      return { ok: false, message: `Nettverksfeil: ${err instanceof Error ? err.message : String(err)}` };
    }
  },
};

// ---------- Sync-funksjoner ----------

export interface NotionPageSummary {
  id: string;
  title: string;
  url: string;
  lastEditedTime: string;
}

export async function queryDatabase(
  ctx: ConnectorContext,
  args: { since?: string; pageSize?: number; fetchImpl?: typeof fetch } = {},
): Promise<{ ok: boolean; pages: NotionPageSummary[]; errorMessage?: string }> {
  const token = ctx.secrets.integration_token;
  const dbId = String(ctx.config.database_id ?? "").trim();
  if (!token || !dbId) return { ok: false, pages: [], errorMessage: "Mangler integration_token/database_id." };
  const titleProp = String(ctx.config.title_property ?? "Name");
  const fetchFn = args.fetchImpl ?? fetch;
  const body: Record<string, unknown> = {
    page_size: Math.max(1, Math.min(args.pageSize ?? 50, 100)),
    sorts: [{ timestamp: "last_edited_time", direction: "descending" }],
  };
  if (args.since) {
    body.filter = { timestamp: "last_edited_time", last_edited_time: { on_or_after: args.since } };
  }
  try {
    const res = await fetchFn(`${NOTION_API_BASE}/databases/${encodeURIComponent(dbId)}/query`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Notion-Version": NOTION_VERSION,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) return { ok: false, pages: [], errorMessage: `HTTP ${res.status}` };
    const json = await res.json() as { results?: Array<{ id: string; url?: string; last_edited_time?: string; properties?: Record<string, { title?: Array<{ plain_text?: string }> }> }> };
    const pages: NotionPageSummary[] = (json.results ?? []).map((p) => {
      const titleArr = p.properties?.[titleProp]?.title ?? [];
      const title = titleArr.map((t) => t.plain_text ?? "").join("").trim() || "(uten tittel)";
      return {
        id: p.id,
        title,
        url: p.url ?? "",
        lastEditedTime: p.last_edited_time ?? new Date().toISOString(),
      };
    });
    return { ok: true, pages };
  } catch (err: unknown) {
    return { ok: false, pages: [], errorMessage: err instanceof Error ? err.message : String(err) };
  }
}

// ---------- Action-katalog ----------

export const notionActions: ConnectorAction[] = [
  {
    id: "notion.sync_database",
    connectorKind: "data",
    connectorProvider: NOTION_PROVIDER_ID,
    displayName: "Synk Notion-database",
    description:
      "Hent rader fra valgt Notion-database. Filtrer på sist redigert-dato for inkrementell sync.",
    category: "Sync",
    kind: "step",
    inputs: [
      { key: "since", label: "Endret etter (ISO-dato)", type: "datetime", required: false },
      { key: "pageSize", label: "Sidestørrelse", type: "number", required: false, placeholder: "50" },
    ],
    outputs: [
      { key: "pages", type: "json", description: "Array av { id, title, url, lastEditedTime }." },
      { key: "count", type: "number", description: "Antall sider returnert." },
    ],
  },
];

export const notionHandlers: Record<string, ActionHandler> = {
  "notion.sync_database": async (ctx, inputs) => {
    const r = await queryDatabase(ctx, {
      since: inputs.since as string | undefined,
      pageSize: inputs.pageSize as number | undefined,
    });
    return r.ok
      ? { ok: true, output: { pages: r.pages, count: r.pages.length } }
      : { ok: false, errorMessage: r.errorMessage };
  },
};
