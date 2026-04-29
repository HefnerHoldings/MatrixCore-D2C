// Admin "Tjenester"-side: én samlet oversikt over alle eksterne
// tjenester appen bruker (SMS, e-post, AI, lagring, betalinger),
// med live-status, hvor credentials kommer fra, og en "Test
// tilkobling"-handling per tjeneste.
//
// Tre credential-mekanismer:
//   1. "replit_connector" — Replit-konnektor (Twilio/Resend/OpenAI/
//       Object Storage). Aktiveres ved å logge inn via Replit
//       Connectors-panelet i workspace.
//   2. "env_var"          — vanlig miljøvariabel (Anthropic).
//       Aktiveres via Replit Secrets-panelet.
//   3. "db_row"           — rad i `payment_providers` per front
//       (Stripe/Vipps/Klarna). Aktiveres via skjema i admin.

import type { Express, Request, Response } from "express";
import { db } from "../db";
import { paymentProviders } from "@shared/schema/payments";
import { eq } from "drizzle-orm";
import { requireAdmin } from "../auth";
import { logger } from "../logger";

type CredentialKind = "replit_connector" | "env_var" | "db_row";
type ServiceStatus = "connected" | "missing" | "error";

interface ServiceDescriptor {
  slug: string;
  name: string;
  category: "kommunikasjon" | "ai" | "lagring" | "betaling";
  description: string;
  credentialKind: CredentialKind;
  /** For env_var: navnet på miljøvariabelen kunden må sette. */
  envVarName?: string;
  /** For replit_connector: konnektor-navn (matcher Replit Connectors). */
  connectorName?: string;
  /** Lenke til relevant intern admin-side hvis tjenesten konfigureres der. */
  manageUrl?: string;
  /** Kort instruksjon for å aktivere — vises i UI hvis ikke tilkoblet. */
  setupHint: string;
}

const SERVICES: ServiceDescriptor[] = [
  {
    slug: "twilio",
    name: "SMS — Twilio",
    category: "kommunikasjon",
    description:
      "Sender SMS-engangskoder for Min side, ordrebekreftelser og varsler om abonnement.",
    credentialKind: "replit_connector",
    connectorName: "twilio",
    setupHint:
      "Åpne Replit Connectors-panelet og koble til Twilio-kontoen din. Telefonnummer hentes automatisk.",
  },
  {
    slug: "resend",
    name: "E-post — Resend",
    category: "kommunikasjon",
    description:
      "Sender alle transaksjons-e-poster: ordrebekreftelse, fakturaer, Min side-varsler.",
    credentialKind: "replit_connector",
    connectorName: "resend",
    setupHint:
      "Åpne Replit Connectors-panelet og koble til Resend. Avsender-adressen settes der.",
  },
  {
    slug: "anthropic",
    name: "AI — Anthropic Claude",
    category: "ai",
    description:
      "Hovedleverandør for AI-tekst (artikkelgenerering, AI-assistent, automatiseringer).",
    credentialKind: "env_var",
    envVarName: "ANTHROPIC_API_KEY",
    setupHint:
      "Lim inn API-key fra console.anthropic.com nedenfor. Lagres som hemmelighet.",
  },
  {
    slug: "openai",
    name: "AI — OpenAI",
    category: "ai",
    description:
      "Reserveleverandør for AI-tekst når Anthropic feiler eller kreditt er tom.",
    credentialKind: "replit_connector",
    connectorName: "openai",
    setupHint:
      "Åpne Replit Connectors-panelet og koble til OpenAI, eller sett OPENAI_API_KEY som hemmelighet.",
  },
  {
    slug: "object_storage",
    name: "Filopplasting — Replit Object Storage",
    category: "lagring",
    description:
      "Lagrer produktbilder, fakturaer, signerte dokumenter og kundeopplastinger.",
    credentialKind: "replit_connector",
    connectorName: "object_storage",
    setupHint:
      "Åpne Object Storage-panelet i workspace og opprett en bucket. Stier settes automatisk.",
  },
  {
    slug: "stripe",
    name: "Betalinger — Stripe",
    category: "betaling",
    description:
      "Kortbetaling og månedlig fakturering. Konfigureres per front (multi-tenant).",
    credentialKind: "db_row",
    manageUrl: "/admin/koblinger/stripe",
    setupHint:
      "Legg inn Stripe-credentials per front (publishable key + secret key + webhook-secret).",
  },
  {
    slug: "vipps",
    name: "Betalinger — Vipps",
    category: "betaling",
    description:
      "Vipps eCom og Vipps Recurring (automatiske trekk for abonnement).",
    credentialKind: "db_row",
    manageUrl: "/admin/koblinger/vipps",
    setupHint:
      "Legg inn Vipps-credentials per front (clientId, clientSecret, MSN, subscription-key).",
  },
  {
    slug: "klarna",
    name: "Betalinger — Klarna",
    category: "betaling",
    description: "Faktura- og delbetaling via Klarna.",
    credentialKind: "db_row",
    manageUrl: "/admin/koblinger/klarna",
    setupHint:
      "Legg inn Klarna-credentials per front (username, password, region).",
  },
];

interface ServiceState {
  slug: string;
  name: string;
  category: ServiceDescriptor["category"];
  description: string;
  credentialKind: CredentialKind;
  envVarName?: string;
  connectorName?: string;
  manageUrl?: string;
  setupHint: string;
  status: ServiceStatus;
  /** Kort menneske-vennlig statustekst som komplementer status-fargen. */
  statusDetail: string;
  /** Antall fronts som har en aktiv konfig (kun for db_row). */
  configuredFrontsCount?: number;
  /** Hvilke fronts som mangler konfig (kun for db_row). */
  missingFronts?: { id: string; name: string | null }[];
}

// ---------------------------------------------------------------------
// Statusberegning per tjeneste
// ---------------------------------------------------------------------

async function checkConnectorReachable(
  connectorName: string,
): Promise<{ ok: boolean; detail: string }> {
  const hostname = process.env.REPLIT_CONNECTORS_HOSTNAME;
  const xReplitToken = process.env.REPL_IDENTITY
    ? "repl " + process.env.REPL_IDENTITY
    : process.env.WEB_REPL_RENEWAL
      ? "depl " + process.env.WEB_REPL_RENEWAL
      : null;

  if (!hostname || !xReplitToken) {
    return { ok: false, detail: "Replit Connectors er ikke tilgjengelig i dette miljøet." };
  }

  try {
    const response = await fetch(
      `https://${hostname}/api/v2/connection?include_secrets=true&connector_names=${connectorName}`,
      { headers: { Accept: "application/json", X_REPLIT_TOKEN: xReplitToken } },
    );
    if (!response.ok) {
      return { ok: false, detail: `Replit Connectors svarte ${response.status}.` };
    }
    const data = (await response.json()) as { items?: Array<{ settings?: Record<string, unknown> }> };
    const item = data.items?.[0];
    if (!item || !item.settings) {
      return { ok: false, detail: "Ingen konnektor er koblet til ennå." };
    }
    return { ok: true, detail: "Tilkoblet via Replit Connectors." };
  } catch (err) {
    return {
      ok: false,
      detail: `Klarte ikke nå Replit Connectors: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

async function checkEnvVar(name: string): Promise<{ ok: boolean; detail: string }> {
  const value = process.env[name];
  if (!value) {
    return { ok: false, detail: `Mangler hemmelighet ${name}.` };
  }
  if (value.length < 8) {
    return { ok: false, detail: `${name} er satt, men ser ut til å være ufullstendig.` };
  }
  return { ok: true, detail: `${name} er satt (${value.length} tegn).` };
}

async function checkObjectStorage(): Promise<{ ok: boolean; detail: string }> {
  // Replit Object Storage konfigureres via to env-vars som settes
  // automatisk når en bucket er opprettet. Vi sjekker bare at de finnes;
  // selve klienten (Google Cloud Storage SDK) brukes ved opplasting.
  const publicPaths = process.env.PUBLIC_OBJECT_SEARCH_PATHS;
  const privateDir = process.env.PRIVATE_OBJECT_DIR;
  if (!publicPaths && !privateDir) {
    return { ok: false, detail: "Ingen bucket er opprettet ennå." };
  }
  if (!privateDir) {
    return { ok: false, detail: "Mangler PRIVATE_OBJECT_DIR (ikke alle features virker)." };
  }
  return { ok: true, detail: "Bucket konfigurert." };
}

async function checkPaymentProvider(
  provider: "stripe" | "vipps" | "klarna",
): Promise<{
  ok: boolean;
  detail: string;
  configuredFrontsCount: number;
}> {
  try {
    const rows = await db
      .select({ frontId: paymentProviders.frontId, isActive: paymentProviders.isActive })
      .from(paymentProviders)
      .where(eq(paymentProviders.provider, provider));
    const active = rows.filter((r) => r.isActive);
    if (active.length === 0) {
      return {
        ok: false,
        detail: rows.length > 0
          ? `Konfigurert for ${rows.length} front(er), men ingen er aktive.`
          : "Ingen front har credentials lagret.",
        configuredFrontsCount: 0,
      };
    }
    return {
      ok: true,
      detail: `Aktiv på ${active.length} front${active.length === 1 ? "" : "er"}.`,
      configuredFrontsCount: active.length,
    };
  } catch (err) {
    return {
      ok: false,
      detail: `DB-feil: ${err instanceof Error ? err.message : String(err)}`,
      configuredFrontsCount: 0,
    };
  }
}

async function describeService(svc: ServiceDescriptor): Promise<ServiceState> {
  const base: ServiceState = {
    slug: svc.slug,
    name: svc.name,
    category: svc.category,
    description: svc.description,
    credentialKind: svc.credentialKind,
    envVarName: svc.envVarName,
    connectorName: svc.connectorName,
    manageUrl: svc.manageUrl,
    setupHint: svc.setupHint,
    status: "missing",
    statusDetail: "Ikke konfigurert.",
  };

  try {
    if (svc.credentialKind === "replit_connector" && svc.connectorName) {
      if (svc.connectorName === "object_storage") {
        const r = await checkObjectStorage();
        return { ...base, status: r.ok ? "connected" : "missing", statusDetail: r.detail };
      }
      const r = await checkConnectorReachable(svc.connectorName);
      // OpenAI har env-fallback (OPENAI_API_KEY) — godta den hvis konnektor mangler
      // slik at status og live-test gir samme svar.
      if (!r.ok && svc.slug === "openai" && process.env.OPENAI_API_KEY) {
        return {
          ...base,
          status: "connected",
          statusDetail: `Tilkoblet via OPENAI_API_KEY (${process.env.OPENAI_API_KEY.length} tegn).`,
        };
      }
      return { ...base, status: r.ok ? "connected" : "missing", statusDetail: r.detail };
    }
    if (svc.credentialKind === "env_var" && svc.envVarName) {
      // Anthropic er env_var, men vi tillater også at OpenAI faller
      // tilbake til env_var hvis konnektoren ikke er satt.
      const r = await checkEnvVar(svc.envVarName);
      return { ...base, status: r.ok ? "connected" : "missing", statusDetail: r.detail };
    }
    if (svc.credentialKind === "db_row") {
      const provider = svc.slug as "stripe" | "vipps" | "klarna";
      const r = await checkPaymentProvider(provider);
      return {
        ...base,
        status: r.ok ? "connected" : "missing",
        statusDetail: r.detail,
        configuredFrontsCount: r.configuredFrontsCount,
      };
    }
  } catch (err) {
    return {
      ...base,
      status: "error",
      statusDetail: err instanceof Error ? err.message : String(err),
    };
  }
  return base;
}

// ---------------------------------------------------------------------
// Live-test per tjeneste — gjør et faktisk kall mot leverandøren.
// ---------------------------------------------------------------------

async function liveTestService(
  slug: string,
): Promise<{ ok: boolean; message: string }> {
  switch (slug) {
    case "twilio": {
      try {
        const { default: twilio } = await import("twilio");
        const hostname = process.env.REPLIT_CONNECTORS_HOSTNAME;
        const xReplitToken = process.env.REPL_IDENTITY
          ? "repl " + process.env.REPL_IDENTITY
          : process.env.WEB_REPL_RENEWAL
            ? "depl " + process.env.WEB_REPL_RENEWAL
            : null;
        if (!hostname || !xReplitToken) {
          return { ok: false, message: "Replit Connectors er ikke tilgjengelig." };
        }
        const r = await fetch(
          `https://${hostname}/api/v2/connection?include_secrets=true&connector_names=twilio`,
          { headers: { Accept: "application/json", X_REPLIT_TOKEN: xReplitToken } },
        );
        const data = (await r.json()) as { items?: Array<{ settings?: Record<string, unknown> }> };
        const settings = data.items?.[0]?.settings as
          | { account_sid?: string; api_key?: string; api_key_secret?: string }
          | undefined;
        if (!settings?.account_sid || !settings.api_key || !settings.api_key_secret) {
          return { ok: false, message: "Twilio-konnektoren er ikke koblet til." };
        }
        const client = twilio(settings.api_key, settings.api_key_secret, {
          accountSid: settings.account_sid,
        });
        const account = await client.api.accounts(settings.account_sid).fetch();
        return { ok: true, message: `Tilkoblet Twilio-konto «${account.friendlyName}» (${account.status}).` };
      } catch (err) {
        return { ok: false, message: err instanceof Error ? err.message : String(err) };
      }
    }
    case "resend": {
      try {
        const { Resend } = await import("resend");
        const hostname = process.env.REPLIT_CONNECTORS_HOSTNAME;
        const xReplitToken = process.env.REPL_IDENTITY
          ? "repl " + process.env.REPL_IDENTITY
          : process.env.WEB_REPL_RENEWAL
            ? "depl " + process.env.WEB_REPL_RENEWAL
            : null;
        if (!hostname || !xReplitToken) {
          return { ok: false, message: "Replit Connectors er ikke tilgjengelig." };
        }
        const r = await fetch(
          `https://${hostname}/api/v2/connection?include_secrets=true&connector_names=resend`,
          { headers: { Accept: "application/json", X_REPLIT_TOKEN: xReplitToken } },
        );
        const data = (await r.json()) as { items?: Array<{ settings?: Record<string, unknown> }> };
        const settings = data.items?.[0]?.settings as
          | { api_key?: string; from_email?: string }
          | undefined;
        if (!settings?.api_key) {
          return { ok: false, message: "Resend-konnektoren er ikke koblet til." };
        }
        const client = new Resend(settings.api_key);
        const list = await client.domains.list();
        if ((list as { error?: unknown }).error) {
          return { ok: false, message: "Resend svarte med feil." };
        }
        const fromEmail = settings.from_email || "(ikke satt)";
        return { ok: true, message: `Tilkoblet Resend. Avsender: ${fromEmail}.` };
      } catch (err) {
        return { ok: false, message: err instanceof Error ? err.message : String(err) };
      }
    }
    case "anthropic": {
      const key = process.env.ANTHROPIC_API_KEY;
      if (!key) return { ok: false, message: "ANTHROPIC_API_KEY er ikke satt." };
      try {
        const r = await fetch("https://api.anthropic.com/v1/models", {
          headers: { "x-api-key": key, "anthropic-version": "2023-06-01" },
        });
        if (r.status === 401 || r.status === 403) {
          return { ok: false, message: "Anthropic avviste API-keyen (401/403)." };
        }
        if (!r.ok) {
          return { ok: false, message: `Anthropic svarte ${r.status}.` };
        }
        return { ok: true, message: "Tilkoblet Anthropic." };
      } catch (err) {
        return { ok: false, message: err instanceof Error ? err.message : String(err) };
      }
    }
    case "openai": {
      try {
        const hostname = process.env.REPLIT_CONNECTORS_HOSTNAME;
        const xReplitToken = process.env.REPL_IDENTITY
          ? "repl " + process.env.REPL_IDENTITY
          : process.env.WEB_REPL_RENEWAL
            ? "depl " + process.env.WEB_REPL_RENEWAL
            : null;
        let key: string | undefined = process.env.OPENAI_API_KEY;
        let source = "OPENAI_API_KEY";
        if (!key && hostname && xReplitToken) {
          const r = await fetch(
            `https://${hostname}/api/v2/connection?include_secrets=true&connector_names=openai`,
            { headers: { Accept: "application/json", X_REPLIT_TOKEN: xReplitToken } },
          );
          const data = (await r.json()) as { items?: Array<{ settings?: Record<string, unknown> }> };
          const settings = data.items?.[0]?.settings as { api_key?: string } | undefined;
          key = settings?.api_key;
          source = "Replit Connector";
        }
        if (!key) return { ok: false, message: "Ingen OpenAI-key funnet." };
        const r = await fetch("https://api.openai.com/v1/models", {
          headers: { Authorization: `Bearer ${key}` },
        });
        if (r.status === 401 || r.status === 403) {
          return { ok: false, message: "OpenAI avviste API-keyen." };
        }
        if (!r.ok) return { ok: false, message: `OpenAI svarte ${r.status}.` };
        return { ok: true, message: `Tilkoblet OpenAI via ${source}.` };
      } catch (err) {
        return { ok: false, message: err instanceof Error ? err.message : String(err) };
      }
    }
    case "object_storage": {
      try {
        const { objectStorageClient } = await import(
          "../replit_integrations/object_storage/objectStorage"
        );
        const privateDir = process.env.PRIVATE_OBJECT_DIR;
        if (!privateDir) return { ok: false, message: "Bucket er ikke konfigurert." };
        // privateDir er på formen "/<bucket>/<path>". Vi henter bucket-navnet
        // og verifiserer at den finnes ved å lese metadata.
        const bucketName = privateDir.split("/").filter(Boolean)[0];
        if (!bucketName) return { ok: false, message: "PRIVATE_OBJECT_DIR har uventet format." };
        const [exists] = await objectStorageClient.bucket(bucketName).exists();
        if (!exists) return { ok: false, message: `Bucket «${bucketName}» finnes ikke.` };
        return { ok: true, message: `Tilkoblet bucket «${bucketName}».` };
      } catch (err) {
        return { ok: false, message: err instanceof Error ? err.message : String(err) };
      }
    }
    case "stripe":
    case "vipps":
    case "klarna": {
      // For DB-baserte returnerer vi bare antall aktive fronts. Selve
      // tilkoblingstesten gjøres via webhook-replay og PSP-spesifikke
      // sider (allerede til stede i admin).
      const r = await checkPaymentProvider(slug);
      if (!r.ok) return { ok: false, message: r.detail };
      return { ok: true, message: r.detail };
    }
    default:
      return { ok: false, message: "Ukjent tjeneste." };
  }
}

// ---------------------------------------------------------------------
// Endepunkter
// ---------------------------------------------------------------------

export function registerAdminServicesRoutes(app: Express): void {
  app.get("/api/admin/services", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const states = await Promise.all(SERVICES.map(describeService));
      const summary = {
        connected: states.filter((s) => s.status === "connected").length,
        missing: states.filter((s) => s.status === "missing").length,
        error: states.filter((s) => s.status === "error").length,
        total: states.length,
      };
      res.json({ services: states, summary });
    } catch (err) {
      logger.error(
        "AdminServices",
        "list failed",
        { error: err instanceof Error ? err.message : String(err) },
      );
      res.status(500).json({ error: "Kunne ikke hente tjeneste-status." });
    }
  });

  app.post(
    "/api/admin/services/:slug/test",
    requireAdmin,
    async (req: Request, res: Response) => {
      const slug = String(req.params.slug || "");
      const known = SERVICES.find((s) => s.slug === slug);
      if (!known) {
        return res.status(404).json({ ok: false, message: "Ukjent tjeneste." });
      }
      try {
        const result = await liveTestService(slug);
        res.json(result);
      } catch (err) {
        res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : String(err),
        });
      }
    },
  );
}
