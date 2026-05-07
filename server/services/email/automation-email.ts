// Task #636 — Tynn helper for å sende fritekst-eposter fra
// automatiserings-runtime (AutomatiseringsBygger og RapportBygger)
// uten å gå via det tunge order-bundne `email/dispatcher`.
//
// Henter Resend-credentials fra Replit-connector (samme metode som
// `report-definitions-runner`), sender én epost, og returnerer
// { ok, error? }. Ingen DB-skriving, ingen attachments — det
// håndteres i kall-stedet.
import { Resend } from "resend";
import { makeResend } from "../../lib/outbound-guard";

let cached: { client: Resend; fromEmail: string } | null = null;

async function loadResend(): Promise<{ client: Resend; fromEmail: string } | null> {
  if (cached) return cached;
  try {
    const hostname = process.env.REPLIT_CONNECTORS_HOSTNAME;
    const xReplitToken = process.env.REPL_IDENTITY
      ? "repl " + process.env.REPL_IDENTITY
      : process.env.WEB_REPL_RENEWAL
        ? "depl " + process.env.WEB_REPL_RENEWAL
        : null;
    if (!hostname || !xReplitToken) return null;
    const data = await fetch(
      `https://${hostname}/api/v2/connection?include_secrets=true&connector_names=resend`,
      { headers: { Accept: "application/json", X_REPLIT_TOKEN: xReplitToken } },
    ).then((r) => r.json()).then((d: { items?: Array<{ settings?: Record<string, string> }> }) => d.items?.[0]);
    const settings = data?.settings ?? {};
    if (!settings.api_key) return null;
    cached = {
      client: makeResend(settings.api_key),
      fromEmail: settings.from_email || "Royal Tan <noreply@betakaroten.plus>",
    };
    return cached;
  } catch {
    return null;
  }
}

export interface SendAutomationEmailArgs {
  to: string;
  subject: string;
  html: string;
  attachments?: Array<{ filename: string; contentBase64: string }>;
}

export async function sendAutomationEmail(args: SendAutomationEmailArgs): Promise<{ ok: boolean; error?: string }> {
  // Task #643 — test-injection-seam. Integrasjonstester installerer en
  // stub via test-stubs-registret for å unngå ekte e-post-utsending.
  // Catch-en dekker BARE selve dynamiske importen — feil i stub-kallet
  // skal kastes videre slik at en flaky stub ikke maskeres som en
  // ekte Resend-feil.
  let stub: ReturnType<typeof import("../automation/test-stubs").getRuntimeStub<"email">> = null;
  try {
    const mod = await import("../automation/test-stubs");
    stub = mod.getRuntimeStub("email");
  } catch { /* registry-modulen kunne ikke lastes — fall through */ }
  if (stub) {
    return await stub({
      to: args.to,
      subject: args.subject,
      html: args.html,
      attachments: args.attachments,
    });
  }
  const r = await loadResend();
  if (!r) return { ok: false, error: "resend_not_configured" };
  try {
    await r.client.emails.send({
      from: r.fromEmail,
      to: args.to,
      subject: args.subject,
      html: args.html,
      attachments: args.attachments?.map((a) => ({ filename: a.filename, content: a.contentBase64 })),
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
