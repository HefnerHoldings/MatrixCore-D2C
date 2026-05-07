// Task #709 — Tester for DNS-provisjonereren.
//
// Vi mocker `globalThis.fetch` så vi aldri snakker mot ekte API-er. Vi
// styrer leverandørvalg, kreds og base-domene via process.env og setter
// dem tilbake etter hver test for å unngå lekkasje på tvers.

import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";

import {
  isValidPartnerSlug,
  getConfiguredProvider,
  partnerSubdomainFor,
  getPartnerSubdomainBase,
  getPartnerSubdomainTarget,
  isDnsProviderConfigured,
  provisionPartnerSubdomain,
  removePartnerSubdomain,
} from "./dns-provisioner";

// Snapshot env-vars vi tukler med, så hver test kan starte fra et kjent state.
const ENV_KEYS = [
  "DNS_PROVIDER",
  "PARTNER_SUBDOMAIN_BASE",
  "PARTNER_SUBDOMAIN_TARGET",
  "FRONT_TARGET_CNAME",
  "CLOUDFLARE_API_TOKEN",
  "CLOUDFLARE_ZONE_ID",
  "VERCEL_API_TOKEN",
  "VERCEL_PROJECT_ID",
  "VERCEL_TEAM_ID",
] as const;

let envSnapshot: Record<string, string | undefined> = {};
const originalFetch = globalThis.fetch;

function setEnv(env: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>>): void {
  for (const key of ENV_KEYS) {
    if (key in env) {
      const v = env[key];
      if (v === undefined) delete process.env[key];
      else process.env[key] = v;
    } else {
      delete process.env[key];
    }
  }
}

interface MockCall {
  url: string;
  init?: RequestInit;
}

function installFetchMock(handler: (call: MockCall) => Response | Promise<Response>): MockCall[] {
  const calls: MockCall[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const call: MockCall = { url, init };
    calls.push(call);
    return handler(call);
  }) as typeof fetch;
  return calls;
}

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: { "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
}

beforeEach(() => {
  envSnapshot = {};
  for (const k of ENV_KEYS) envSnapshot[k] = process.env[k];
});

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (envSnapshot[k] === undefined) delete process.env[k];
    else process.env[k] = envSnapshot[k]!;
  }
  globalThis.fetch = originalFetch;
});

describe("isValidPartnerSlug", () => {
  it("godtar normale slugs", () => {
    assert.equal(isValidPartnerSlug("vita-pura"), true);
    assert.equal(isValidPartnerSlug("acme"), true);
    assert.equal(isValidPartnerSlug("a1"), true);
    assert.equal(isValidPartnerSlug("partner-123"), true);
  });

  it("avviser ugyldige slugs", () => {
    assert.equal(isValidPartnerSlug(""), false);
    assert.equal(isValidPartnerSlug("-leading"), false);
    assert.equal(isValidPartnerSlug("trailing-"), false);
    assert.equal(isValidPartnerSlug("med mellomrom"), false);
    assert.equal(isValidPartnerSlug("under_score"), false);
    assert.equal(isValidPartnerSlug("UPPER"), false);
    assert.equal(isValidPartnerSlug("a".repeat(64)), false);
  });
});

describe("env-helpers", () => {
  it("getConfiguredProvider defaulter til noop", () => {
    setEnv({});
    assert.equal(getConfiguredProvider(), "noop");
  });

  it("getConfiguredProvider leser cloudflare/vercel", () => {
    setEnv({ DNS_PROVIDER: "cloudflare" });
    assert.equal(getConfiguredProvider(), "cloudflare");
    setEnv({ DNS_PROVIDER: "VERCEL" });
    assert.equal(getConfiguredProvider(), "vercel");
    setEnv({ DNS_PROVIDER: "ukjent" });
    assert.equal(getConfiguredProvider(), "noop");
  });

  it("partnerSubdomainFor bruker default-basen", () => {
    setEnv({});
    assert.equal(partnerSubdomainFor("acme"), "acme.partner.matrixcore.no");
    assert.equal(getPartnerSubdomainBase(), "partner.matrixcore.no");
  });

  it("partnerSubdomainFor respekterer PARTNER_SUBDOMAIN_BASE", () => {
    setEnv({ PARTNER_SUBDOMAIN_BASE: "partner.example.com" });
    assert.equal(partnerSubdomainFor("acme"), "acme.partner.example.com");
  });

  it("getPartnerSubdomainTarget faller tilbake fra FRONT_TARGET_CNAME", () => {
    setEnv({ FRONT_TARGET_CNAME: "fronts.example.com" });
    assert.equal(getPartnerSubdomainTarget(), "fronts.example.com");
    setEnv({ PARTNER_SUBDOMAIN_TARGET: "explicit.example.com", FRONT_TARGET_CNAME: "annen.example.com" });
    assert.equal(getPartnerSubdomainTarget(), "explicit.example.com");
  });

  it("isDnsProviderConfigured ser etter creds", () => {
    setEnv({ DNS_PROVIDER: "cloudflare" });
    assert.equal(isDnsProviderConfigured(), false);
    setEnv({ DNS_PROVIDER: "cloudflare", CLOUDFLARE_API_TOKEN: "x", CLOUDFLARE_ZONE_ID: "z" });
    assert.equal(isDnsProviderConfigured(), true);
    setEnv({ DNS_PROVIDER: "vercel", VERCEL_API_TOKEN: "x", VERCEL_PROJECT_ID: "p" });
    assert.equal(isDnsProviderConfigured(), true);
    setEnv({ DNS_PROVIDER: "noop" });
    assert.equal(isDnsProviderConfigured(), false);
  });
});

describe("provisionPartnerSubdomain — noop / unconfigured", () => {
  it("noop-provider returnerer status=skipped uten å treffe nettverket", async () => {
    setEnv({});
    const calls = installFetchMock(() => jsonResponse({}));
    const res = await provisionPartnerSubdomain("acme");
    assert.equal(res.status, "skipped");
    assert.equal(res.provider, "noop");
    assert.equal(res.fqdn, "acme.partner.matrixcore.no");
    assert.equal(calls.length, 0);
  });

  it("ukonfigurert cloudflare → skipped (ingen nettverkskall)", async () => {
    setEnv({ DNS_PROVIDER: "cloudflare" });
    const calls = installFetchMock(() => jsonResponse({}));
    const res = await provisionPartnerSubdomain("acme");
    assert.equal(res.status, "skipped");
    assert.equal(res.provider, "cloudflare");
    assert.equal(calls.length, 0);
  });

  it("ugyldig slug → skipped med error-melding", async () => {
    setEnv({ DNS_PROVIDER: "cloudflare", CLOUDFLARE_API_TOKEN: "x", CLOUDFLARE_ZONE_ID: "z" });
    const calls = installFetchMock(() => jsonResponse({}));
    const res = await provisionPartnerSubdomain("UGYLDIG SLUG");
    assert.equal(res.status, "skipped");
    assert.match(res.error ?? "", /Ugyldig slug/);
    assert.equal(calls.length, 0);
  });
});

describe("provisionPartnerSubdomain — cloudflare", () => {
  beforeEach(() => {
    setEnv({
      DNS_PROVIDER: "cloudflare",
      CLOUDFLARE_API_TOKEN: "tok",
      CLOUDFLARE_ZONE_ID: "zone-1",
    });
  });

  it("oppretter ny CNAME — status=created med record-id", async () => {
    const calls = installFetchMock((call) => {
      // Første kall: lookup → ingen treff. Andre kall: POST → opprettet.
      if (call.init?.method === "POST") {
        return jsonResponse({ success: true, result: { id: "rec-42", name: "acme.partner.matrixcore.no", type: "CNAME", content: "fronts.matrixcore.no" } });
      }
      return jsonResponse({ success: true, result: [] });
    });
    const res = await provisionPartnerSubdomain("acme");
    assert.equal(res.status, "created");
    assert.equal(res.provider, "cloudflare");
    assert.equal(res.fqdn, "acme.partner.matrixcore.no");
    assert.equal(res.target, "fronts.matrixcore.no");
    assert.equal(res.recordId, "rec-42");
    assert.equal(calls.length, 2);
    // Auth-header må ligge på begge kall.
    for (const c of calls) {
      const headers = (c.init?.headers ?? {}) as Record<string, string>;
      assert.equal(headers["Authorization"], "Bearer tok");
    }
    // POST-bodyet må inneholde rett type, navn og content.
    const postCall = calls.find((c) => c.init?.method === "POST")!;
    const body = JSON.parse(String(postCall.init?.body));
    assert.equal(body.type, "CNAME");
    assert.equal(body.name, "acme.partner.matrixcore.no");
    assert.equal(body.content, "fronts.matrixcore.no");
    assert.equal(body.proxied, false);
  });

  it("eksisterende record (lookup-treff) → status=exists uten POST", async () => {
    const calls = installFetchMock(() =>
      jsonResponse({ success: true, result: [{ id: "rec-1", name: "acme.partner.matrixcore.no", type: "CNAME", content: "fronts.matrixcore.no" }] }),
    );
    const res = await provisionPartnerSubdomain("acme");
    assert.equal(res.status, "exists");
    assert.equal(res.recordId, "rec-1");
    assert.equal(calls.length, 1);
    assert.ok(!calls[0].init || calls[0].init.method === undefined || calls[0].init.method === "GET");
  });

  it("eksisterende record peker mot annet mål → status=mismatch (ikke exists)", async () => {
    const calls = installFetchMock(() =>
      jsonResponse({
        success: true,
        result: [{ id: "rec-7", name: "acme.partner.matrixcore.no", type: "CNAME", content: "annen-host.example.com." }],
      }),
    );
    const res = await provisionPartnerSubdomain("acme");
    assert.equal(res.status, "mismatch");
    assert.equal(res.recordId, "rec-7");
    assert.match(res.error ?? "", /annen-host\.example\.com/);
    assert.equal(calls.length, 1);
  });

  it("eksisterende record (POST race, error-kode 81057) → status=exists", async () => {
    const calls = installFetchMock((call) => {
      if (call.init?.method === "POST") {
        return jsonResponse({ success: false, errors: [{ code: 81057, message: "Record already exists." }] }, { status: 400 });
      }
      return jsonResponse({ success: true, result: [] });
    });
    const res = await provisionPartnerSubdomain("acme");
    assert.equal(res.status, "exists");
    assert.equal(calls.length, 2);
  });

  it("API-feil → status=failed med menneske-lesbar error", async () => {
    installFetchMock((call) => {
      if (call.init?.method === "POST") {
        return jsonResponse({ success: false, errors: [{ code: 9103, message: "Unknown X-Auth-Key or X-Auth-Email" }] }, { status: 403 });
      }
      return jsonResponse({ success: true, result: [] });
    });
    const res = await provisionPartnerSubdomain("acme");
    assert.equal(res.status, "failed");
    assert.match(res.error ?? "", /9103.*Unknown/);
  });

  it("nettverksfeil under POST → status=failed (ikke kast)", async () => {
    installFetchMock((call) => {
      if (call.init?.method === "POST") throw new Error("ECONNRESET");
      return jsonResponse({ success: true, result: [] });
    });
    const res = await provisionPartnerSubdomain("acme");
    assert.equal(res.status, "failed");
    assert.match(res.error ?? "", /ECONNRESET/);
  });

  it("hengende API-kall avbrytes via AbortController → status=failed", async () => {
    // Sett en kort timeout så vi ikke trenger å vente. Vi må re-importere
    // modulen for at det nye env-leset skal ta effekt — men i dette tilfellet
    // simulerer vi heller en abort direkte: fetch kaster AbortError når
    // signalet fyres.
    installFetchMock((call) => {
      const sig = (call.init as { signal?: AbortSignal } | undefined)?.signal;
      return new Promise<Response>((_resolve, reject) => {
        if (sig) {
          sig.addEventListener("abort", () => {
            const err = new Error("aborted") as Error & { name: string };
            err.name = "AbortError";
            reject(err);
          });
        }
        // Aldri resolve — vi venter på at controlleren aborterer.
      });
    });
    // Vi tester at fetchWithTimeout-veien faktisk slår inn. Sett en svært
    // kort timeout for testen ved å stubbe env og re-importere.
    process.env.DNS_PROVIDER_TIMEOUT_MS = "20";
    // Re-import for å fange ny FETCH_TIMEOUT_MS-konstant.
    const fresh = await import(`./dns-provisioner.ts?cb=${Date.now()}`);
    const res = await fresh.provisionPartnerSubdomain("acme");
    assert.equal(res.status, "failed");
    assert.match(res.error ?? "", /abort/i);
  });
});

describe("provisionPartnerSubdomain — vercel", () => {
  beforeEach(() => {
    setEnv({
      DNS_PROVIDER: "vercel",
      VERCEL_API_TOKEN: "vtok",
      VERCEL_PROJECT_ID: "proj-1",
    });
  });

  it("oppretter domene → status=created", async () => {
    const calls = installFetchMock(() =>
      jsonResponse({ name: "acme.partner.matrixcore.no", verified: true }),
    );
    const res = await provisionPartnerSubdomain("acme");
    assert.equal(res.status, "created");
    assert.equal(res.provider, "vercel");
    assert.equal(calls.length, 1);
    const headers = (calls[0].init?.headers ?? {}) as Record<string, string>;
    assert.equal(headers["Authorization"], "Bearer vtok");
    assert.match(calls[0].url, /\/projects\/proj-1\/domains/);
    const body = JSON.parse(String(calls[0].init?.body));
    assert.equal(body.name, "acme.partner.matrixcore.no");
  });

  it("teamId legges på som query når satt", async () => {
    setEnv({ DNS_PROVIDER: "vercel", VERCEL_API_TOKEN: "vtok", VERCEL_PROJECT_ID: "proj-1", VERCEL_TEAM_ID: "team-9" });
    const calls = installFetchMock(() => jsonResponse({ name: "acme.partner.matrixcore.no" }));
    await provisionPartnerSubdomain("acme");
    assert.match(calls[0].url, /teamId=team-9/);
  });

  it("409 / domain_already_in_use → status=exists", async () => {
    installFetchMock(() =>
      jsonResponse({ error: { code: "domain_already_in_use", message: "in use" } }, { status: 409 }),
    );
    const res = await provisionPartnerSubdomain("acme");
    assert.equal(res.status, "exists");
  });

  it("ukjent feil → status=failed", async () => {
    installFetchMock(() =>
      jsonResponse({ error: { code: "forbidden", message: "Token mangler scope" } }, { status: 403 }),
    );
    const res = await provisionPartnerSubdomain("acme");
    assert.equal(res.status, "failed");
    assert.match(res.error ?? "", /Token mangler/);
  });
});

// ---------------------------------------------------------------------------
// Task #1035 — DNS-rydding ved sletting av en front
// ---------------------------------------------------------------------------

describe("removePartnerSubdomain — noop / unconfigured / ugyldig slug", () => {
  it("noop-provider returnerer status=skipped uten å treffe nettverket", async () => {
    setEnv({});
    const calls = installFetchMock(() => jsonResponse({}));
    const res = await removePartnerSubdomain("acme", "rec-1");
    assert.equal(res.status, "skipped");
    assert.equal(res.provider, "noop");
    assert.equal(res.fqdn, "acme.partner.matrixcore.no");
    assert.equal(calls.length, 0);
  });

  it("ukonfigurert cloudflare → skipped (ingen nettverkskall)", async () => {
    setEnv({ DNS_PROVIDER: "cloudflare" });
    const calls = installFetchMock(() => jsonResponse({}));
    const res = await removePartnerSubdomain("acme", "rec-1");
    assert.equal(res.status, "skipped");
    assert.equal(calls.length, 0);
  });

  it("ugyldig slug → skipped med error-melding", async () => {
    setEnv({ DNS_PROVIDER: "cloudflare", CLOUDFLARE_API_TOKEN: "x", CLOUDFLARE_ZONE_ID: "z" });
    const calls = installFetchMock(() => jsonResponse({}));
    const res = await removePartnerSubdomain("UGYLDIG SLUG", "rec-1");
    assert.equal(res.status, "skipped");
    assert.match(res.error ?? "", /Ugyldig slug/);
    assert.equal(calls.length, 0);
  });
});

describe("removePartnerSubdomain — cloudflare", () => {
  beforeEach(() => {
    setEnv({
      DNS_PROVIDER: "cloudflare",
      CLOUDFLARE_API_TOKEN: "tok",
      CLOUDFLARE_ZONE_ID: "zone-1",
    });
  });

  it("sletter direkte via record-id → status=removed (ett DELETE-kall)", async () => {
    const calls = installFetchMock(() => jsonResponse({ success: true, result: { id: "rec-42" } }));
    const res = await removePartnerSubdomain("acme", "rec-42");
    assert.equal(res.status, "removed");
    assert.equal(res.provider, "cloudflare");
    assert.equal(res.fqdn, "acme.partner.matrixcore.no");
    assert.equal(res.recordId, "rec-42");
    assert.equal(calls.length, 1);
    assert.equal(calls[0].init?.method, "DELETE");
    assert.match(calls[0].url, /\/zones\/zone-1\/dns_records\/rec-42$/);
    const headers = (calls[0].init?.headers ?? {}) as Record<string, string>;
    assert.equal(headers["Authorization"], "Bearer tok");
  });

  it("404 på record-id-DELETE og tomt lookup → status=absent (idempotent)", async () => {
    const calls = installFetchMock((call) => {
      if (call.init?.method === "DELETE") {
        return jsonResponse({ success: false, errors: [{ code: 7003, message: "Could not route" }] }, { status: 404 });
      }
      return jsonResponse({ success: true, result: [] });
    });
    const res = await removePartnerSubdomain("acme", "rec-stale");
    assert.equal(res.status, "absent");
    // Først DELETE by id, så lookup-by-name.
    assert.equal(calls.length, 2);
    assert.equal(calls[0].init?.method, "DELETE");
    assert.match(calls[1].url, /name=acme\.partner\.matrixcore\.no/);
  });

  it("uten record-id: lookup → DELETE alle treff → status=removed", async () => {
    let lookupCount = 0;
    const calls = installFetchMock((call) => {
      if (call.init?.method === "DELETE") {
        return jsonResponse({ success: true, result: { id: "rec-x" } });
      }
      lookupCount += 1;
      return jsonResponse({
        success: true,
        result: [
          { id: "rec-a", name: "acme.partner.matrixcore.no", type: "CNAME", content: "fronts.matrixcore.no" },
          { id: "rec-b", name: "acme.partner.matrixcore.no", type: "CNAME", content: "fronts.matrixcore.no" },
        ],
      });
    });
    const res = await removePartnerSubdomain("acme");
    assert.equal(res.status, "removed");
    assert.equal(lookupCount, 1);
    // 1 lookup + 2 DELETE = 3 kall.
    assert.equal(calls.length, 3);
    const deletes = calls.filter((c) => c.init?.method === "DELETE");
    assert.equal(deletes.length, 2);
    assert.match(deletes[0].url, /\/dns_records\/rec-a$/);
    assert.match(deletes[1].url, /\/dns_records\/rec-b$/);
  });

  it("uten record-id og tomt lookup → status=absent", async () => {
    const calls = installFetchMock(() => jsonResponse({ success: true, result: [] }));
    const res = await removePartnerSubdomain("acme");
    assert.equal(res.status, "absent");
    assert.equal(calls.length, 1);
  });

  it("API-feil ved lookup → status=failed med menneske-lesbar error", async () => {
    installFetchMock(() =>
      jsonResponse({ success: false, errors: [{ code: 9103, message: "Unknown X-Auth-Key" }] }, { status: 403 }),
    );
    const res = await removePartnerSubdomain("acme");
    assert.equal(res.status, "failed");
    assert.match(res.error ?? "", /9103.*Unknown/);
  });

  it("nettverksfeil under DELETE → status=failed (kaster ikke)", async () => {
    installFetchMock(() => {
      throw new Error("ECONNRESET");
    });
    const res = await removePartnerSubdomain("acme", "rec-1");
    assert.equal(res.status, "failed");
    assert.match(res.error ?? "", /ECONNRESET/);
  });
});

describe("removePartnerSubdomain — vercel", () => {
  beforeEach(() => {
    setEnv({
      DNS_PROVIDER: "vercel",
      VERCEL_API_TOKEN: "vtok",
      VERCEL_PROJECT_ID: "proj-1",
    });
  });

  it("sletter domene via DELETE /v9 → status=removed", async () => {
    const calls = installFetchMock(() => new Response(null, { status: 204 }));
    const res = await removePartnerSubdomain("acme");
    assert.equal(res.status, "removed");
    assert.equal(res.provider, "vercel");
    assert.equal(res.fqdn, "acme.partner.matrixcore.no");
    assert.equal(calls.length, 1);
    assert.equal(calls[0].init?.method, "DELETE");
    assert.match(calls[0].url, /^https:\/\/api\.vercel\.com\/v9\/projects\/proj-1\/domains\/acme\.partner\.matrixcore\.no/);
    const headers = (calls[0].init?.headers ?? {}) as Record<string, string>;
    assert.equal(headers["Authorization"], "Bearer vtok");
  });

  it("teamId legges på som query når satt", async () => {
    setEnv({ DNS_PROVIDER: "vercel", VERCEL_API_TOKEN: "vtok", VERCEL_PROJECT_ID: "proj-1", VERCEL_TEAM_ID: "team-9" });
    const calls = installFetchMock(() => new Response(null, { status: 204 }));
    await removePartnerSubdomain("acme");
    assert.match(calls[0].url, /teamId=team-9/);
  });

  it("404 → status=absent (idempotent)", async () => {
    installFetchMock(() => jsonResponse({ error: { code: "not_found", message: "Domain not found" } }, { status: 404 }));
    const res = await removePartnerSubdomain("acme");
    assert.equal(res.status, "absent");
  });

  it("body.error.code=not_found med 200 → status=absent", async () => {
    installFetchMock(() => jsonResponse({ error: { code: "domain_not_found", message: "gone" } }, { status: 400 }));
    const res = await removePartnerSubdomain("acme");
    assert.equal(res.status, "absent");
  });

  it("ukjent feil → status=failed med leverandørmelding", async () => {
    installFetchMock(() => jsonResponse({ error: { code: "forbidden", message: "Token mangler scope" } }, { status: 403 }));
    const res = await removePartnerSubdomain("acme");
    assert.equal(res.status, "failed");
    assert.match(res.error ?? "", /Token mangler/);
  });

  it("nettverksfeil → status=failed (kaster ikke)", async () => {
    installFetchMock(() => {
      throw new Error("ETIMEDOUT");
    });
    const res = await removePartnerSubdomain("acme");
    assert.equal(res.status, "failed");
    assert.match(res.error ?? "", /ETIMEDOUT/);
  });
});
