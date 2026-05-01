// Task #704 — Tracking-konfig-veiviser.
//
// Tre store moduler er ferdig kodet, men gir tomme tall fordi nøkler
// mangler: Meta CAPI (server-side annonse-tracking), GA4 (ekte
// attribusjon), VAPID (web push) og PostNord/Bring (frakt-poller).
// Denne route-en gir admin én flate som:
//   GET  /api/admin/tracking-config        — status pr. integrasjon med
//                                              hvilke env-vars som mangler,
//                                              hva integrasjonen skrur på
//                                              og hvor man kan konfigurere.
//   POST /api/admin/tracking-config/:slug/test
//                                            — sender en ekte hendelse mot
//                                              leverandøren og rapporterer
//                                              konkret svar (godkjent /
//                                              feilmelding).
//
// Status leses live fra `process.env` slik at oppdateringer i
// Replit Secrets reflekteres uten restart (env oppdateres av Replit
// runtime når en ny hemmelighet legges til via UI).

import type { Express, Request, Response } from "express";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import { getGA4Status, fetchGA4Metrics, isGA4Configured } from "../google-analytics";
import { postnordAdapter } from "../services/shipping/postnord-adapter";
import { bringAdapter } from "../services/shipping/bring-adapter";

type TrackingStatus = "on" | "off" | "error";

interface TrackingEnvVar {
  /** Navn på miljøvariabelen — eksakt som i Secrets-panelet. */
  name: string;
  /** Kort forklaring vist i UI når brukeren skal legge den til. */
  description: string;
  /** Er nøkkelen påkrevd for at integrasjonen skal virke? */
  required: boolean;
  /** Er nøkkelen satt akkurat nå? (Beregnet hver request — ingen cache.) */
  present: boolean;
}

interface TrackingIntegration {
  slug: string;
  name: string;
  /** Kort forklaring av modul-en (vises som undertekst). */
  summary: string;
  /** "Hva skjer når denne er på" — konkret effekt for brukeren. */
  effect: string;
  /** Avledet status: on (alle påkrevde nøkler satt), off (mangler), error. */
  status: TrackingStatus;
  /** Menneskelig statustekst som komplementerer status-fargen. */
  statusDetail: string;
  /** Liste over env-vars (påkrevd og valgfri) integrasjonen bruker. */
  envVars: TrackingEnvVar[];
  /** Lenke til intern admin-side hvis det finnes en (f.eks. GA4-OAuth). */
  manageUrl?: string;
  /** Lenke til ekstern dokumentasjon/Secrets-panel for nøkkel-oppsett. */
  setupDocsUrl: string;
}

interface TestOutcome {
  ok: boolean;
  /** Kort menneske-vennlig svar — vises direkte i UI. */
  message: string;
  /** Rå svar-snippet fra leverandøren for debugging. */
  raw?: string;
}

const SECRETS_DOCS_URL =
  "https://docs.replit.com/replit-workspace/workspace-features/secrets";

// ---------------------------------------------------------------------
// Status-beregning per integrasjon
// ---------------------------------------------------------------------

function envPresent(name: string): boolean {
  const v = process.env[name];
  return typeof v === "string" && v.trim().length > 0;
}

function buildEnvVars(spec: Array<Omit<TrackingEnvVar, "present">>): TrackingEnvVar[] {
  return spec.map((s) => ({ ...s, present: envPresent(s.name) }));
}

function deriveStatus(envVars: TrackingEnvVar[]): TrackingStatus {
  const missing = envVars.filter((e) => e.required && !e.present);
  return missing.length === 0 ? "on" : "off";
}

function joinMissing(envVars: TrackingEnvVar[]): string {
  const m = envVars.filter((e) => e.required && !e.present).map((e) => e.name);
  if (m.length === 0) return "Alle påkrevde nøkler er satt.";
  if (m.length === 1) return `Mangler nøkkel: ${m[0]}.`;
  return `Mangler nøkler: ${m.join(", ")}.`;
}

async function describeMetaCapi(): Promise<TrackingIntegration> {
  const envVars = buildEnvVars([
    {
      name: "FB_PIXEL_ID",
      description: "Pixel-ID fra Meta Events Manager (kun tall).",
      required: true,
    },
    {
      name: "FB_CONVERSIONS_API_TOKEN",
      description:
        "Adgangs-token generert i Events Manager → Innstillinger → Conversions API → Generer adgangstoken.",
      required: true,
    },
    {
      name: "META_PIXEL_ID",
      description:
        "Valgfri salt for deterministiske event-IDer (deduperer pixel- og server-side events).",
      required: false,
    },
    {
      name: "FB_TEST_EVENT_CODE",
      description:
        "Valgfri test-kode (TESTxxxxx) — settes mens du bekrefter oppsettet, fjernes i produksjon.",
      required: false,
    },
  ]);
  return {
    slug: "meta_capi",
    name: "Meta CAPI",
    summary: "Server-side annonse-tracking til Facebook & Instagram (Conversions API).",
    effect:
      "PageView, ViewContent, InitiateCheckout, Purchase og Subscribe sendes server-side til Meta — også når kunden har annonseblokkering. Uten disse nøklene logges hendelsene, men ingen sendes til Meta.",
    status: deriveStatus(envVars),
    statusDetail: joinMissing(envVars),
    envVars,
    setupDocsUrl: SECRETS_DOCS_URL,
  };
}

async function describeGa4(): Promise<TrackingIntegration> {
  const envVars = buildEnvVars([
    {
      name: "GOOGLE_ADS_CLIENT_ID",
      description: "OAuth-klient-ID fra Google Cloud Console (samme som Google Ads-koblingen).",
      required: true,
    },
    {
      name: "GOOGLE_ADS_CLIENT_SECRET",
      description: "OAuth-klient-secret fra Google Cloud Console.",
      required: true,
    },
  ]);

  let statusDetail = joinMissing(envVars);
  let status: TrackingStatus = deriveStatus(envVars);

  if (status === "on") {
    try {
      const s = await getGA4Status();
      if (!s.connected) {
        status = "off";
        statusDetail =
          "OAuth-credentials er satt, men ingen Google-konto har koblet seg via /admin/koblinger/ga4.";
      } else if (!s.propertyId) {
        status = "off";
        statusDetail = "OAuth virker, men ingen GA4-property er valgt ennå.";
      } else {
        statusDetail = `Tilkoblet${s.propertyName ? ` («${s.propertyName}»)` : ""} — sist sync ${
          s.lastSyncAt ? new Date(s.lastSyncAt).toLocaleString("nb-NO") : "aldri"
        }.`;
      }
    } catch (err) {
      status = "error";
      statusDetail = err instanceof Error ? err.message : String(err);
    }
  }

  return {
    slug: "ga4",
    name: "GA4 — Google Analytics 4",
    summary: "Ekte attribusjon, kasse-frafall og kanal-snittall fra GA4.",
    effect:
      "Dashboardet, attribusjon og rapport-byggeren bytter ut tomme grafer med faktiske GA4-tall (sesjoner, brukere, sidevisninger, bounce, kasse-frafall pr. trinn).",
    status,
    statusDetail,
    envVars,
    manageUrl: "/admin/koblinger/ga4",
    setupDocsUrl: SECRETS_DOCS_URL,
  };
}

async function describeVapid(): Promise<TrackingIntegration> {
  const envVars = buildEnvVars([
    {
      name: "VAPID_PUBLIC_KEY",
      description:
        "Offentlig VAPID-nøkkel. Generer med `npx web-push generate-vapid-keys` og lim inn `publicKey`.",
      required: true,
    },
    {
      name: "VAPID_PRIVATE_KEY",
      description: "Privat VAPID-nøkkel fra samme generering. Må være hemmelig.",
      required: true,
    },
    {
      name: "VAPID_SUBJECT",
      description:
        "Valgfri kontakt-URL eller mailto: (default mailto:noreply@royaltan.no). Settes per merkevare.",
      required: false,
    },
  ]);

  let status = deriveStatus(envVars);
  let statusDetail = joinMissing(envVars);
  if (status === "on") {
    // Sjekk at nøklene faktisk parser i web-push-biblioteket — feil
    // base64url-format gir kryptiske runtime-feil ellers.
    try {
      const webpush = (await import("web-push")).default;
      webpush.setVapidDetails(
        process.env.VAPID_SUBJECT || "mailto:noreply@royaltan.no",
        process.env.VAPID_PUBLIC_KEY!,
        process.env.VAPID_PRIVATE_KEY!,
      );
      statusDetail = "VAPID-nøkler er satt og parser korrekt — push-flyter kan sende.";
    } catch (err) {
      status = "error";
      statusDetail = `VAPID-nøkler er satt, men parser ikke: ${
        err instanceof Error ? err.message : String(err)
      }`;
    }
  }

  return {
    slug: "vapid",
    name: "VAPID — Web Push",
    summary: "Push-varsler i nettleser og PWA (gjenoppta-handlevogn, leveranse-status, kampanjer).",
    effect:
      "Push-flows i Marked-huben kan sende varsler til abonnenter. Uten nøklene kan brukere abonnere på serveren, men ingen push leveres.",
    status,
    statusDetail,
    envVars,
    setupDocsUrl: SECRETS_DOCS_URL,
  };
}

function describePostnord(): TrackingIntegration {
  const envVars = buildEnvVars([
    {
      name: "POSTNORD_API_KEY",
      description: "API-key fra developer.postnord.com → Mine apper → din applikasjon.",
      required: true,
    },
    {
      name: "POSTNORD_SANDBOX",
      description: "Valgfri — sett til `0` for produksjon, default `1` (sandbox).",
      required: false,
    },
    {
      name: "POSTNORD_API_BASE_URL",
      description: "Valgfri overstyring av API-base. Default velges ut fra sandbox-flagget.",
      required: false,
    },
    {
      name: "POSTNORD_SERVICE_CODE",
      description: "Valgfri default service-kode (default 19 = pakke til hentested).",
      required: false,
    },
  ]);
  const status = deriveStatus(envVars);
  let statusDetail = joinMissing(envVars);
  if (status === "on") {
    statusDetail = `PostNord-nøkkel er satt (${
      (process.env.POSTNORD_SANDBOX ?? "1").trim() === "0" ? "produksjon" : "sandbox"
    }). Frakt-poller kan kalle Track-and-Trace.`;
  }
  return {
    slug: "postnord",
    name: "PostNord — Frakt-API",
    summary: "Henter sporings-status og lager fraktlapper via PostNord.",
    effect:
      "Frakt-poller henter automatisk leveranse-status pr. ordre. Kunder ser status i Min side, og varslings-flows fyrer ved «Levert» / «På vei». Uten nøkkelen kjører fraktmodulen i stub-modus uten ekte sporing.",
    status,
    statusDetail,
    envVars,
    setupDocsUrl: SECRETS_DOCS_URL,
  };
}

function describeBring(): TrackingIntegration {
  const envVars = buildEnvVars([
    {
      name: "BRING_API_UID",
      description: "MyBring API UID — vanligvis e-postadressen din i MyBring.",
      required: true,
    },
    {
      name: "BRING_API_KEY",
      description: "MyBring API-key fra mybring.com → Innstillinger → API.",
      required: true,
    },
    {
      name: "BRING_CUSTOMER_NUMBER",
      description: "Bring-kundenummer (PARCELS_NORWAY-xxxx). Påkrevd for å lage fraktlapper.",
      required: true,
    },
    {
      name: "BRING_PRODUCT_CODE",
      description: "Valgfri default produktkode (default SERVICEPAKKE).",
      required: false,
    },
    {
      name: "BRING_SANDBOX",
      description: "Valgfri — sett til `0` for produksjon, default `1` (sandbox).",
      required: false,
    },
  ]);
  const status = deriveStatus(envVars);
  let statusDetail = joinMissing(envVars);
  if (status === "on") {
    statusDetail = `Bring-credentials er satt (${
      (process.env.BRING_SANDBOX ?? "1").trim() === "0" ? "produksjon" : "sandbox"
    }). Frakt-poller og fraktlapper kan brukes.`;
  }
  return {
    slug: "bring",
    name: "Bring — Frakt-API",
    summary: "Henter sporings-status og lager fraktlapper via Bring.",
    effect:
      "Frakt-poller henter automatisk leveranse-status pr. ordre. Kunder ser status i Min side, og varslings-flows fyrer ved «Levert» / «På vei». Uten nøklene kjører fraktmodulen i stub-modus uten ekte sporing.",
    status,
    statusDetail,
    envVars,
    setupDocsUrl: SECRETS_DOCS_URL,
  };
}

async function listIntegrations(): Promise<TrackingIntegration[]> {
  const [meta, ga4, vapid] = await Promise.all([
    describeMetaCapi(),
    describeGa4(),
    describeVapid(),
  ]);
  return [meta, ga4, vapid, describePostnord(), describeBring()];
}

// ---------------------------------------------------------------------
// Live-test pr. integrasjon — gjør et ekte kall mot leverandøren.
// ---------------------------------------------------------------------

// Smal record-type for trygg parsing av Graph-API-svar uten `any`. Vi vet
// at Meta returnerer JSON-objekter — alle feltverdiene narrowes med typeof
// før de leses, slik at TypeScript fanger feilforutsetninger.
type MetaJsonBody = Record<string, unknown>;

function isJsonObject(value: unknown): value is MetaJsonBody {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function testMetaCapi(): Promise<TestOutcome> {
  const pixelId = (process.env.FB_PIXEL_ID ?? "").trim();
  const token = (process.env.FB_CONVERSIONS_API_TOKEN ?? "").trim();
  if (!pixelId || !token) {
    return { ok: false, message: "Mangler FB_PIXEL_ID eller FB_CONVERSIONS_API_TOKEN." };
  }
  // Bare send test_event_code når admin har satt FB_TEST_EVENT_CODE eksplisitt
  // (verdien må matche den som vises i Events Manager → Test Events). En
  // fabrikert default ville få Meta til å akseptere kallet uten å vise det
  // i Test Events-panelet, og dermed gi falske positiver.
  const testCode = (process.env.FB_TEST_EVENT_CODE ?? "").trim();
  const eventId = `tracking-konfig-test-${Date.now()}`;
  const payload: Record<string, unknown> = {
    data: [
      {
        event_name: "PageView",
        event_time: Math.floor(Date.now() / 1000),
        event_id: eventId,
        event_source_url: "https://royaltan.no/admin/koblinger/tracking-veiviser",
        action_source: "website",
        user_data: {
          // Bevisst minimum — Meta krever minst ett user-data-felt og en
          // klient-IP/user-agent for at en hendelse skal regnes som mottatt.
          client_ip_address: "127.0.0.1",
          client_user_agent: "MatrixCore/TrackingVeiviser",
        },
      },
    ],
  };
  if (testCode) {
    payload.test_event_code = testCode;
  }
  try {
    const url = `https://graph.facebook.com/v18.0/${encodeURIComponent(pixelId)}/events`;
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });
    const text = await response.text();
    let body: MetaJsonBody | string | null = null;
    try {
      const parsed: unknown = text ? JSON.parse(text) : null;
      body = isJsonObject(parsed) ? parsed : null;
    } catch {
      body = text;
    }
    if (!response.ok) {
      let errMsg: string = `HTTP ${response.status}`;
      if (isJsonObject(body)) {
        const errField = body.error;
        if (isJsonObject(errField) && typeof errField.message === "string") {
          errMsg = errField.message;
        }
      } else if (typeof body === "string" && body) {
        errMsg = body;
      }
      return {
        ok: false,
        message: `Meta avviste test-eventet: ${errMsg}`,
        raw: text.slice(0, 400),
      };
    }
    const eventsReceived = isJsonObject(body) && typeof body.events_received === "number"
      ? body.events_received
      : 1;
    const fbtrace = isJsonObject(body) && typeof body.fbtrace_id === "string"
      ? body.fbtrace_id
      : null;
    const codeNote = testCode
      ? ` (test_event_code «${testCode}» — synlig i Events Manager → Test Events innen 30 sek)`
      : " (uten test_event_code — eventet treffer produksjons-pixel; sett FB_TEST_EVENT_CODE for å rute til Test Events)";
    return {
      ok: true,
      message: `Meta godkjente ${eventsReceived} test-event${codeNote}.${
        fbtrace ? ` fbtrace_id: ${fbtrace}` : ""
      }`,
      raw: text.slice(0, 400),
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

async function testGa4(): Promise<TestOutcome> {
  if (!isGA4Configured()) {
    return {
      ok: false,
      message: "GOOGLE_ADS_CLIENT_ID eller GOOGLE_ADS_CLIENT_SECRET mangler.",
    };
  }
  try {
    const status = await getGA4Status();
    if (!status.connected) {
      return {
        ok: false,
        message:
          "OAuth-credentials er satt, men ingen Google-konto har koblet seg. Åpne /admin/koblinger/ga4 for å fullføre OAuth.",
      };
    }
    if (!status.propertyId) {
      return {
        ok: false,
        message: "OAuth virker, men ingen GA4-property er valgt ennå.",
      };
    }
    // Gjør et ekte kall mot Data API for én dag — verifiserer både
    // refresh-token-rotering og at property-ID er gyldig.
    const today = new Date();
    const yesterday = new Date(today.getTime() - 24 * 60 * 60 * 1000);
    const ymd = (d: Date) => d.toISOString().slice(0, 10);
    const metrics = await fetchGA4Metrics(ymd(yesterday), ymd(yesterday));
    return {
      ok: true,
      message: `GA4 svarte for property ${status.propertyId}: ${metrics.sessions} sesjoner, ${metrics.activeUsers} aktive brukere i går.`,
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

async function testVapid(): Promise<TestOutcome> {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) {
    return { ok: false, message: "VAPID_PUBLIC_KEY eller VAPID_PRIVATE_KEY mangler." };
  }
  try {
    const webpush = (await import("web-push")).default;
    const subject = process.env.VAPID_SUBJECT || "mailto:noreply@royaltan.no";
    webpush.setVapidDetails(subject, publicKey, privateKey);
    // Generer en signert VAPID-header for et hypotetisk endpoint —
    // dette tester nøkkel-formatet uten å sende en ekte push (som
    // ville krevet en aktiv subscription).
    const headers = webpush.getVapidHeaders(
      "https://fcm.googleapis.com",
      subject,
      publicKey,
      privateKey,
      "aes128gcm",
    );
    if (!headers.Authorization) {
      return {
        ok: false,
        message: "Klarte ikke generere VAPID-headers — sjekk nøkkel-format.",
      };
    }
    return {
      ok: true,
      message: `VAPID-nøkler er gyldige (subject: ${subject}). Push-flyter kan signere og sende.`,
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

async function testPostnord(): Promise<TestOutcome> {
  if (!postnordAdapter.isConfigured()) {
    return { ok: false, message: "POSTNORD_API_KEY mangler — fraktmodulen kjører i stub-modus." };
  }
  try {
    // Sender en Track-and-Trace-forespørsel med et test-id. PostNord
    // svarer 200 med tomt items-array når id-en ikke finnes — det
    // bekrefter at API-keyen er gyldig og base-URL nås.
    const r = await postnordAdapter.getTracking("TESTPACKAGE0000");
    if (r.isStub) {
      return { ok: false, message: "PostNord svarer i stub-modus — sjekk POSTNORD_API_KEY." };
    }
    return {
      ok: true,
      message: `PostNord svarte (status «${r.status}», ${r.events.length} hendelser for test-ID).`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    // 401/403 → auth_failed, alle andre er reelle feil
    if (msg.includes("auth feilet")) {
      return { ok: false, message: `PostNord avviste API-keyen: ${msg}` };
    }
    return { ok: false, message: msg };
  }
}

async function testBring(): Promise<TestOutcome> {
  if (!bringAdapter.isConfigured()) {
    return { ok: false, message: "BRING_API_UID eller BRING_API_KEY mangler." };
  }
  try {
    const r = await bringAdapter.getTracking("TESTPACKAGE0000");
    if (r.isStub) {
      return { ok: false, message: "Bring svarer i stub-modus — sjekk BRING_API_UID/KEY." };
    }
    return {
      ok: true,
      message: `Bring svarte (status «${r.status}», ${r.events.length} hendelser for test-ID).`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes("auth")) {
      return { ok: false, message: `Bring avviste credentials: ${msg}` };
    }
    return { ok: false, message: msg };
  }
}

const TEST_RUNNERS: Record<string, () => Promise<TestOutcome>> = {
  meta_capi: testMetaCapi,
  ga4: testGa4,
  vapid: testVapid,
  postnord: testPostnord,
  bring: testBring,
};

// ---------------------------------------------------------------------
// Endepunkter
// ---------------------------------------------------------------------

export function registerAdminTrackingConfigRoutes(app: Express): void {
  app.get("/api/admin/tracking-config", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const integrations = await listIntegrations();
      const summary = {
        total: integrations.length,
        on: integrations.filter((i) => i.status === "on").length,
        off: integrations.filter((i) => i.status === "off").length,
        error: integrations.filter((i) => i.status === "error").length,
      };
      res.json({ integrations, summary });
    } catch (err) {
      logger.error("AdminTrackingConfig", "list failed", {
        error: err instanceof Error ? err.message : String(err),
      });
      res.status(500).json({ error: "Kunne ikke hente tracking-status." });
    }
  });

  app.post(
    "/api/admin/tracking-config/:slug/test",
    requireAdmin,
    async (req: Request, res: Response) => {
      const slug = String(req.params.slug || "");
      const runner = TEST_RUNNERS[slug];
      if (!runner) {
        return res.status(404).json({ ok: false, message: `Ukjent integrasjon «${slug}»` });
      }
      try {
        const result = await runner();
        res.json(result);
      } catch (err) {
        logger.error("AdminTrackingConfig", `test ${slug} failed`, {
          error: err instanceof Error ? err.message : String(err),
        });
        res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : String(err),
        });
      }
    },
  );
}
