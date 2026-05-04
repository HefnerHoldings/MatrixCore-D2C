// Task #801 — Enhetstester for `resolveEnvironmentHosts`. Verifiserer at
// presedensen `site_settings` → ENV_*-variabel → REPLIT-fallback fungerer
// for hvert miljø, og at manglende verdier returnerer `null` (slik at
// klienten kan vise "ikke konfigurert" i stedet for å lyve med en placeholder).
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { resolveEnvironmentHosts } from "./admin-settings";

test("resolveEnvironmentHosts: settings vinner over env og fallback", () => {
  const result = resolveEnvironmentHosts(
    {
      envProdHost: "prod.example.com",
      envStagingHost: "staging.example.com",
      envDevHost: "dev.example.com",
    },
    {
      ENV_PROD_HOST: "should-be-ignored",
      REPLIT_DOMAINS: "ignored.replit.app",
    } as NodeJS.ProcessEnv,
  );
  assert.deepEqual(result, [
    { key: "prod", host: "prod.example.com" },
    { key: "staging", host: "staging.example.com" },
    { key: "dev", host: "dev.example.com" },
  ]);
});

test("resolveEnvironmentHosts: ENV_*-variabler vinner over REPLIT-fallback", () => {
  const result = resolveEnvironmentHosts(
    {},
    {
      ENV_PROD_HOST: "prod.from-env.com",
      ENV_STAGING_HOST: "staging.from-env.com",
      ENV_DEV_HOST: "dev.from-env.com",
      REPLIT_DOMAINS: "first.replit.app,second.replit.app",
      REPLIT_DEV_DOMAIN: "replit-dev.app",
    } as NodeJS.ProcessEnv,
  );
  assert.equal(result[0].host, "prod.from-env.com");
  assert.equal(result[1].host, "staging.from-env.com");
  assert.equal(result[2].host, "dev.from-env.com");
});

test("resolveEnvironmentHosts: faller tilbake til REPLIT_DOMAINS for prod og staging", () => {
  const result = resolveEnvironmentHosts(
    {},
    {
      REPLIT_DOMAINS: "primary.replit.app, secondary.replit.app",
      REPLIT_DEV_DOMAIN: "dev.replit.app",
    } as NodeJS.ProcessEnv,
  );
  assert.equal(result[0].host, "primary.replit.app");
  assert.equal(result[1].host, "secondary.replit.app");
  assert.equal(result[2].host, "dev.replit.app");
});

test("resolveEnvironmentHosts: manglende konfig gir null (ikke '—'-placeholder)", () => {
  const result = resolveEnvironmentHosts({}, {} as NodeJS.ProcessEnv);
  assert.equal(result[0].host, null);
  assert.equal(result[1].host, null);
  assert.equal(result[2].host, null);
});

test("resolveEnvironmentHosts: tom streng i settings blir tolket som ikke-satt", () => {
  const result = resolveEnvironmentHosts(
    { envProdHost: "   ", envStagingHost: "", envDevHost: null },
    {
      ENV_PROD_HOST: "prod.fallback.com",
      REPLIT_DOMAINS: "first.replit.app,second.replit.app",
      REPLIT_DEV_DOMAIN: "dev.replit.app",
    } as NodeJS.ProcessEnv,
  );
  assert.equal(result[0].host, "prod.fallback.com");
  assert.equal(result[1].host, "second.replit.app");
  assert.equal(result[2].host, "dev.replit.app");
});

test("resolveEnvironmentHosts: kun ett REPLIT-domene gir staging=null", () => {
  const result = resolveEnvironmentHosts(
    {},
    { REPLIT_DOMAINS: "only.replit.app" } as NodeJS.ProcessEnv,
  );
  assert.equal(result[0].host, "only.replit.app");
  assert.equal(result[1].host, null);
  assert.equal(result[2].host, null);
});

test("resolveEnvironmentHosts: rekkefølgen er alltid prod, staging, dev", () => {
  const result = resolveEnvironmentHosts({}, {} as NodeJS.ProcessEnv);
  assert.deepEqual(result.map((r) => r.key), ["prod", "staging", "dev"]);
});
