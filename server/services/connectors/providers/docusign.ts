// Task #485 — DocuSign-connector. Send dokument til signering fra admin
// (faktura, kontrakt, samtykke) og motta signert PDF tilbake. OAuth (JWT
// eller AccessToken), Connect-webhook for status. Webhook-signatur:
// `X-DocuSign-Signature-1` = base64(HMAC-SHA256(rå body, shared secret)).

import { createHmac, timingSafeEqual } from "node:crypto";
import type {
  BaseConnector,
  ConnectorContext,
  ConnectorTestResult,
  ParsedWebhookEvent,
  VerifyContext,
} from "../base-connector";
import type { ActionHandler, ConnectorAction } from "../action-catalog";

export const DOCUSIGN_PROVIDER_ID = "docusign";

export const docusignConnector: BaseConnector = {
  kind: "esign",
  provider: DOCUSIGN_PROVIDER_ID,
  displayName: "DocuSign",
  description:
    "Send dokument (faktura, kontrakt, samtykke) til signering. Motta signert PDF og status-event tilbake via Connect-webhook.",
  category: "E-signering",
  supportsWebhooks: true,
  supportsTest: true,
  requiredConfigFields: [
    {
      key: "account_id",
      label: "Account ID (API)",
      type: "text",
      required: true,
      helpText: "Synlig i DocuSign Admin → API and Keys.",
    },
    {
      key: "base_uri",
      label: "Base URI",
      type: "select",
      required: true,
      options: [
        { value: "https://demo.docusign.net/restapi", label: "Demo (sandbox)" },
        { value: "https://www.docusign.net/restapi", label: "Production NA1" },
        { value: "https://eu.docusign.net/restapi", label: "Production EU" },
      ],
    },
    {
      key: "default_sender_email",
      label: "Default avsender-epost",
      type: "text",
      required: false,
      placeholder: "kontor@eksempel.no",
    },
    {
      key: "access_token",
      label: "Access token",
      type: "secret",
      required: true,
      isSecret: true,
      helpText: "Hentes via OAuth-flyt (Authorization Code eller JWT Grant).",
    },
    {
      key: "connect_secret",
      label: "Connect HMAC secret",
      type: "secret",
      required: false,
      isSecret: true,
      helpText: "Påkrevd hvis du aktiverer Connect-webhook for signering-status.",
    },
  ],
  async testConnection(ctx: ConnectorContext): Promise<ConnectorTestResult> {
    const accountId = String(ctx.config.account_id ?? "").trim();
    const baseUri = String(ctx.config.base_uri ?? "").trim();
    const token = ctx.secrets.access_token;
    if (!accountId || !baseUri || !token) {
      return { ok: false, message: "Mangler account_id, base_uri eller access_token." };
    }
    try {
      const res = await fetch(`${baseUri}/v2.1/accounts/${encodeURIComponent(accountId)}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      });
      if (res.status === 401) return { ok: false, message: "Ugyldig access_token (401)." };
      if (!res.ok) return { ok: false, message: `DocuSign svarte ${res.status}` };
      const body = await res.json() as { accountName?: string; planName?: string };
      return {
        ok: true,
        message: `Tilkoblet ${body.accountName ?? accountId}`,
        details: { account: body.accountName, plan: body.planName },
      };
    } catch (err: unknown) {
      return { ok: false, message: `Nettverksfeil: ${err instanceof Error ? err.message : String(err)}` };
    }
  },
  verifyWebhookSignature(ctx: VerifyContext): boolean {
    const sig = String(ctx.headers["x-docusign-signature-1"] ?? "");
    const secret = ctx.secrets.connect_secret;
    if (!sig || !secret) return false;
    const expected = createHmac("sha256", secret).update(ctx.rawBody).digest("base64");
    try {
      const a = Buffer.from(sig, "base64");
      const b = Buffer.from(expected, "base64");
      return a.length === b.length && timingSafeEqual(a, b);
    } catch { return false; }
  },
  parseWebhookEvent(rawBody: Buffer): ParsedWebhookEvent {
    let payload: unknown;
    try { payload = JSON.parse(rawBody.toString("utf8")); } catch { payload = null; }
    const obj = (payload ?? {}) as { event?: string; data?: { envelopeId?: string; envelopeSummary?: { status?: string; statusDateTime?: string } } };
    const envelopeId = obj.data?.envelopeId ?? "";
    const status = obj.data?.envelopeSummary?.status ?? "unknown";
    return {
      eventId: envelopeId ? `docusign:${envelopeId}:${obj.event ?? status}` : `docusign:${rawBody.byteLength}`,
      eventType: `docusign.${obj.event ?? `envelope.${status}`}`,
      occurredAt: obj.data?.envelopeSummary?.statusDateTime ? new Date(obj.data.envelopeSummary.statusDateTime) : new Date(),
      data: payload,
    };
  },
};

// ---------- Sync-funksjoner ----------

export async function sendEnvelope(
  ctx: ConnectorContext,
  args: {
    documentName: string;
    documentBase64: string;
    signerEmail: string;
    signerName: string;
    emailSubject?: string;
    fetchImpl?: typeof fetch;
  },
): Promise<{ ok: boolean; envelopeId: string | null; status: string | null; errorMessage?: string }> {
  const accountId = String(ctx.config.account_id ?? "").trim();
  const baseUri = String(ctx.config.base_uri ?? "").trim();
  const token = ctx.secrets.access_token;
  if (!accountId || !baseUri || !token) {
    return { ok: false, envelopeId: null, status: null, errorMessage: "Mangler account_id/base_uri/access_token." };
  }
  const fetchFn = args.fetchImpl ?? fetch;
  try {
    const res = await fetchFn(`${baseUri}/v2.1/accounts/${encodeURIComponent(accountId)}/envelopes`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        emailSubject: args.emailSubject ?? `Vennligst signer: ${args.documentName}`,
        documents: [{
          documentBase64: args.documentBase64,
          name: args.documentName,
          fileExtension: "pdf",
          documentId: "1",
        }],
        recipients: {
          signers: [{
            email: args.signerEmail,
            name: args.signerName,
            recipientId: "1",
            routingOrder: "1",
            tabs: { signHereTabs: [{ documentId: "1", pageNumber: "1", xPosition: "200", yPosition: "600" }] },
          }],
        },
        status: "sent",
      }),
    });
    if (!res.ok) return { ok: false, envelopeId: null, status: null, errorMessage: `HTTP ${res.status}` };
    const body = await res.json() as { envelopeId?: string; status?: string };
    return { ok: true, envelopeId: body.envelopeId ?? null, status: body.status ?? null };
  } catch (err: unknown) {
    return { ok: false, envelopeId: null, status: null, errorMessage: err instanceof Error ? err.message : String(err) };
  }
}

export async function fetchSignedDocument(
  ctx: ConnectorContext,
  args: { envelopeId: string; fetchImpl?: typeof fetch },
): Promise<{ ok: boolean; pdfBase64: string | null; errorMessage?: string }> {
  const accountId = String(ctx.config.account_id ?? "").trim();
  const baseUri = String(ctx.config.base_uri ?? "").trim();
  const token = ctx.secrets.access_token;
  if (!accountId || !baseUri || !token) {
    return { ok: false, pdfBase64: null, errorMessage: "Mangler account_id/base_uri/access_token." };
  }
  const fetchFn = args.fetchImpl ?? fetch;
  try {
    const res = await fetchFn(
      `${baseUri}/v2.1/accounts/${encodeURIComponent(accountId)}/envelopes/${encodeURIComponent(args.envelopeId)}/documents/combined`,
      { headers: { Authorization: `Bearer ${token}`, Accept: "application/pdf" } },
    );
    if (!res.ok) return { ok: false, pdfBase64: null, errorMessage: `HTTP ${res.status}` };
    const buf = Buffer.from(await res.arrayBuffer());
    return { ok: true, pdfBase64: buf.toString("base64") };
  } catch (err: unknown) {
    return { ok: false, pdfBase64: null, errorMessage: err instanceof Error ? err.message : String(err) };
  }
}

// ---------- Action-katalog ----------

export const docusignActions: ConnectorAction[] = [
  {
    id: "docusign.send_envelope",
    connectorKind: "esign",
    connectorProvider: DOCUSIGN_PROVIDER_ID,
    displayName: "Send dokument til signering",
    description:
      "Send en PDF til signering hos én underskriver. Returnerer envelopeId som workflow kan polle eller motta via Connect-webhook.",
    category: "Send",
    kind: "step",
    inputs: [
      { key: "documentName", label: "Dokument-navn", type: "text", required: true },
      { key: "documentBase64", label: "PDF (base64)", type: "textarea", required: true },
      { key: "signerEmail", label: "Underskriver e-post", type: "text", required: true },
      { key: "signerName", label: "Underskriver navn", type: "text", required: true },
      { key: "emailSubject", label: "E-post emne", type: "text", required: false },
    ],
    outputs: [
      { key: "envelopeId", type: "string", description: "DocuSign envelope-ID." },
      { key: "status", type: "string", description: "Initial status (sent/created)." },
    ],
  },
  {
    id: "docusign.fetch_signed_document",
    connectorKind: "esign",
    connectorProvider: DOCUSIGN_PROVIDER_ID,
    displayName: "Hent signert PDF",
    description: "Last ned ferdig signert PDF for en envelope. Lagres typisk på kunde-dokumenter.",
    category: "Sync",
    kind: "step",
    inputs: [
      { key: "envelopeId", label: "Envelope-ID", type: "text", required: true },
    ],
    outputs: [
      { key: "pdfBase64", type: "string", description: "Signert PDF som base64." },
    ],
  },
];

export const docusignHandlers: Record<string, ActionHandler> = {
  "docusign.send_envelope": async (ctx, inputs) => {
    const r = await sendEnvelope(ctx, {
      documentName: String(inputs.documentName),
      documentBase64: String(inputs.documentBase64),
      signerEmail: String(inputs.signerEmail),
      signerName: String(inputs.signerName),
      emailSubject: inputs.emailSubject as string | undefined,
    });
    return r.ok
      ? { ok: true, output: { envelopeId: r.envelopeId, status: r.status } }
      : { ok: false, errorMessage: r.errorMessage };
  },
  "docusign.fetch_signed_document": async (ctx, inputs) => {
    const r = await fetchSignedDocument(ctx, { envelopeId: String(inputs.envelopeId) });
    return r.ok ? { ok: true, output: { pdfBase64: r.pdfBase64 } } : { ok: false, errorMessage: r.errorMessage };
  },
};
