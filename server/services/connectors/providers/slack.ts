// Task #485 — Slack-connector. Operativ varsling. OAuth (Bot Token),
// kanal-discovery, send-melding-action og workflow-action-node. Drift-
// konsoll og workflow-builder kan rute alarmer til en valgt Slack-kanal.
//
// Webhook-signatur: `X-Slack-Signature` = `v0=` + HMAC-SHA256 (hex) av
// `v0:{timestamp}:{body}` med signing secret. Timestamp må være innen
// 5 minutter for å unngå replay.

import { createHmac, timingSafeEqual } from "node:crypto";
import type {
  BaseConnector,
  ConnectorContext,
  ConnectorTestResult,
  ParsedWebhookEvent,
  VerifyContext,
} from "../base-connector";
import type { ActionHandler, ConnectorAction } from "../action-catalog";

export const SLACK_PROVIDER_ID = "slack";

const SLACK_API_BASE = "https://slack.com/api";
const SLACK_REPLAY_WINDOW_S = 5 * 60;

export const slackConnector: BaseConnector = {
  kind: "notification",
  provider: SLACK_PROVIDER_ID,
  displayName: "Slack",
  description:
    "Send drift-alarmer og workflow-meldinger til en valgt Slack-kanal. OAuth (Bot Token) + kanal-discovery.",
  category: "Varsler",
  supportsWebhooks: true,
  supportsTest: true,
  requiredConfigFields: [
    {
      key: "default_channel",
      label: "Default kanal",
      type: "text",
      required: false,
      placeholder: "#drift",
      helpText: "Brukes når en handling ikke selv velger kanal. ID (Cxxx) eller navn (#drift).",
    },
    {
      key: "bot_token",
      label: "Bot User OAuth Token",
      type: "secret",
      required: true,
      isSecret: true,
      placeholder: "xoxb-…",
    },
    {
      key: "signing_secret",
      label: "Signing secret",
      type: "secret",
      required: false,
      isSecret: true,
      helpText: "Påkrevd hvis du aktiverer Slack-events (interaktive komponenter).",
    },
  ],
  async testConnection(ctx: ConnectorContext): Promise<ConnectorTestResult> {
    const token = ctx.secrets.bot_token;
    if (!token) return { ok: false, message: "Mangler bot_token." };
    try {
      const res = await fetch(`${SLACK_API_BASE}/auth.test`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=utf-8" },
      });
      const body = await res.json() as { ok?: boolean; team?: string; user?: string; error?: string };
      if (!body.ok) return { ok: false, message: `Slack: ${body.error ?? `HTTP ${res.status}`}` };
      return {
        ok: true,
        message: `Tilkoblet ${body.team ?? "team"} som ${body.user ?? "bot"}`,
        details: { team: body.team, user: body.user },
      };
    } catch (err: unknown) {
      return { ok: false, message: `Nettverksfeil: ${err instanceof Error ? err.message : String(err)}` };
    }
  },
  verifyWebhookSignature(ctx: VerifyContext): boolean {
    const sig = String(ctx.headers["x-slack-signature"] ?? "");
    const ts = String(ctx.headers["x-slack-request-timestamp"] ?? "");
    const secret = ctx.secrets.signing_secret;
    if (!sig.startsWith("v0=") || !ts || !secret) return false;
    const tsNum = Number(ts);
    if (!Number.isFinite(tsNum)) return false;
    const nowS = Math.floor(Date.now() / 1000);
    if (Math.abs(nowS - tsNum) > SLACK_REPLAY_WINDOW_S) return false;
    const base = `v0:${ts}:${ctx.rawBody.toString("utf8")}`;
    const expected = "v0=" + createHmac("sha256", secret).update(base).digest("hex");
    try {
      const a = Buffer.from(sig, "utf8");
      const b = Buffer.from(expected, "utf8");
      return a.length === b.length && timingSafeEqual(a, b);
    } catch { return false; }
  },
  parseWebhookEvent(rawBody: Buffer): ParsedWebhookEvent {
    let payload: unknown;
    try { payload = JSON.parse(rawBody.toString("utf8")); } catch { payload = null; }
    const obj = (payload ?? {}) as { event_id?: string; event?: { type?: string; ts?: string }; type?: string };
    return {
      eventId: obj.event_id ?? `slack:${rawBody.byteLength}`,
      eventType: `slack.${obj.event?.type ?? obj.type ?? "unknown"}`,
      occurredAt: obj.event?.ts ? new Date(Number(obj.event.ts) * 1000) : new Date(),
      data: payload,
    };
  },
};

// ---------- Kanal-discovery + send-melding ----------

export interface SlackChannel { id: string; name: string; isPrivate: boolean; }

export async function listChannels(
  ctx: ConnectorContext,
  args: { fetchImpl?: typeof fetch } = {},
): Promise<{ ok: boolean; channels: SlackChannel[]; errorMessage?: string }> {
  const token = ctx.secrets.bot_token;
  if (!token) return { ok: false, channels: [], errorMessage: "Mangler bot_token." };
  const fetchFn = args.fetchImpl ?? fetch;
  try {
    const res = await fetchFn(`${SLACK_API_BASE}/conversations.list?types=public_channel,private_channel&limit=200`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const body = await res.json() as { ok?: boolean; channels?: Array<{ id: string; name: string; is_private?: boolean }>; error?: string };
    if (!body.ok) return { ok: false, channels: [], errorMessage: body.error ?? `HTTP ${res.status}` };
    return {
      ok: true,
      channels: (body.channels ?? []).map((c) => ({ id: c.id, name: c.name, isPrivate: !!c.is_private })),
    };
  } catch (err: unknown) {
    return { ok: false, channels: [], errorMessage: err instanceof Error ? err.message : String(err) };
  }
}

export async function postMessage(
  ctx: ConnectorContext,
  args: { channel?: string; text: string; blocks?: unknown[]; fetchImpl?: typeof fetch },
): Promise<{ ok: boolean; ts: string | null; errorMessage?: string }> {
  const token = ctx.secrets.bot_token;
  if (!token) return { ok: false, ts: null, errorMessage: "Mangler bot_token." };
  const channel = args.channel ?? (typeof ctx.config.default_channel === "string" ? ctx.config.default_channel : null);
  if (!channel) return { ok: false, ts: null, errorMessage: "Ingen kanal valgt og default_channel er ikke satt." };
  const fetchFn = args.fetchImpl ?? fetch;
  try {
    const res = await fetchFn(`${SLACK_API_BASE}/chat.postMessage`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({ channel, text: args.text, blocks: args.blocks }),
    });
    const body = await res.json() as { ok?: boolean; ts?: string; error?: string };
    if (!body.ok) return { ok: false, ts: null, errorMessage: body.error ?? `HTTP ${res.status}` };
    return { ok: true, ts: body.ts ?? null };
  } catch (err: unknown) {
    return { ok: false, ts: null, errorMessage: err instanceof Error ? err.message : String(err) };
  }
}

// ---------- Action-katalog ----------

export const slackActions: ConnectorAction[] = [
  {
    id: "slack.post_message",
    connectorKind: "notification",
    connectorProvider: SLACK_PROVIDER_ID,
    displayName: "Send Slack-melding",
    description: "Send en melding til valgt Slack-kanal (eller default_channel hvis tom).",
    category: "Send",
    kind: "step",
    inputs: [
      { key: "channel", label: "Kanal (ID eller #navn)", type: "text", required: false, helpText: "Tom = bruk default_channel." },
      { key: "text", label: "Melding", type: "textarea", required: true },
      { key: "blocks", label: "Block Kit JSON", type: "json", required: false, helpText: "Valgfritt — for rikere meldinger." },
    ],
    outputs: [{ key: "ts", type: "string", description: "Slack message timestamp (kan brukes til thread-replies)." }],
  },
  {
    id: "slack.list_channels",
    connectorKind: "notification",
    connectorProvider: SLACK_PROVIDER_ID,
    displayName: "List Slack-kanaler",
    description: "Henter tilgjengelige kanaler. Brukes i UI-ens kanal-velger.",
    category: "Sync",
    kind: "step",
    inputs: [],
    outputs: [{ key: "channels", type: "json", description: "Array av { id, name, isPrivate }." }],
  },
];

export const slackHandlers: Record<string, ActionHandler> = {
  "slack.post_message": async (ctx, inputs) => {
    const r = await postMessage(ctx, {
      channel: (inputs.channel as string | undefined) ?? null,
      text: String(inputs.text),
      blocks: inputs.blocks as unknown[] | undefined,
    });
    return r.ok ? { ok: true, output: { ts: r.ts } } : { ok: false, errorMessage: r.errorMessage };
  },
  "slack.list_channels": async (ctx) => {
    const r = await listChannels(ctx, {});
    return r.ok ? { ok: true, output: { channels: r.channels } } : { ok: false, errorMessage: r.errorMessage };
  },
};
