// Task #507 — Ende-til-ende-test for at gamle integrasjoner fortsetter
// å fungere ETTER at `migrateExistingSecrets` har flyttet password-
// feltene ut av legacy-tabellene og inn i SecretStore.
//
// Bakgrunn (jf. task-beskrivelsen):
//   * Migreringen fjerner password-feltene fra `accounting_connectors.config`
//     og nuller `payment_providers.secret_key`/`webhook_secret` (+ utvalgte
//     config-felter som `subscriptionKey` for Vipps).
//   * Hvis en konnektor- eller PSP-implementasjon fortsatt leser
//     `ctx.config.<password>` direkte — uten å gå via resolverne /
//     `mergeRowWithSecretStore` — vil push-jobber, sync-jobber eller
//     webhook-verifisering knekke i produksjon.
//   * Vi har eksisterende integrasjons-tester for SecretStore-bridgene
//     (`migrate-existing-secrets.test.ts` dekker accounting + Vipps for
//     én-rad-eksempelet), men ingen test som bevisst _kombinerer_
//     migrering med push-/webhook-stien for hver registrerte connector.
//
// Denne testen seeder én rad per registrerte accounting-connector
// (Tripletex, Fiken, PowerOffice, Visma, Conta) og én rad per
// payment-provider (Stripe, Vipps), kjører `migrateExistingSecrets`,
// og verifiserer at:
//
//   ACCOUNTING (per connector)
//     1. `resolveAccountingConnectorConfig(row)` slår sammen
//        SecretStore + gjenværende config og leverer alle password-
//        feltene tilbake i full klartekst — slik som push-jobben /
//        sync-jobben / connector-attach gjør i runtime.
//     2. Stub-runtime-stien (`pushJournal` + `syncCustomer` +
//        `attachVoucherFile` + `fetchPayments` + `closePeriod`) kjører
//        uten å kaste — selv om legacy-config er tom etter migrering.
//        Hvis en stub plutselig krevde `ctx.config.password` direkte
//        ville den kastet/returnert ok=false her.
//     3. Tripletex-spesifikt: `testConnection` returnerer ok=true
//        siden `hasTokens()` krever begge consumer/employee tokens,
//        og de skal nå komme fra SecretStore via resolveren.
//
//   PAYMENTS (Stripe + Vipps)
//     1. `resolveProvider(frontId, provider)` lykkes — det betyr at
//        registry-en har slått opp hemmeligheter via `getSecrets`,
//        slått dem sammen med rad-config og konstruert adapteren
//        (konstruktørene kaster hvis credentials mangler).
//     2. Adapterens `verifyWebhook` aksepterer en payload signert med
//        de _opprinnelige_ webhook-secrets (som nå lever i SecretStore).
//        Dette er den faktiske runtime-verifikasjonen som webhook-
//        rutene gjør på `/api/webhooks/stripe/:frontId` og
//        `/api/webhooks/vipps/:frontId`.
//     3. Adapterens `verifyWebhook` avviser feil signatur — sanity-
//        sjekk på at vi faktisk bruker secret-en og ikke bare returnerer
//        ok for alt.
//
// Alle tester gated bak HAS_DB.

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import Stripe from "stripe";
import { eq, inArray } from "drizzle-orm";

import { db } from "../../db";
import { accountingConnectors } from "@shared/schema/accounting";
import { paymentProviders } from "@shared/schema/payments";
import { connectorSecrets, connectorAuditLog } from "@shared/schema/connectors";
import { migrateExistingSecrets } from "./migrate-existing-secrets";
import { _resetCachedKeyForTests } from "./secret-store";
import { resolveAccountingConnectorConfig } from "../accounting/resolve-config";
import { getConnector as getAccountingConnector } from "../accounting/connectors/registry";
import { resolveProvider, clearProviderCache } from "../payments/registry";
import type { StripeAdapter } from "../payments/stripe-adapter";
import type { VippsAdapter } from "../payments/vipps-adapter";
import { PaymentProviderError } from "../payments/payment-provider";
import type { PeriodCloseReport } from "../accounting/report-service";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

// =====================================================================
// Test-fikstur per accounting-connector. Hver innførsel beskriver hvilke
// password-felt fra `requiredConfigFields` vi seeder med klartekst-verdier
// før migrering. `extraConfig` er ikke-secret-felter som skal forbli i
// `accounting_connectors.config` etter migrering.
// =====================================================================
interface AccountingFixture {
  connectorId: string;
  passwords: Record<string, string>;
  extraConfig: Record<string, unknown>;
}

const ACCOUNTING_FIXTURES: AccountingFixture[] = [
  {
    connectorId: "tripletex",
    passwords: {
      consumerToken: "ct_e2e_tripletex_001",
      employeeToken: "et_e2e_tripletex_001",
    },
    extraConfig: { companyId: "999111", testMode: true },
  },
  {
    connectorId: "fiken",
    passwords: { apiToken: "fk_e2e_apitoken_001" },
    extraConfig: { companySlug: "e2e-as" },
  },
  {
    connectorId: "poweroffice",
    passwords: {
      applicationKey: "po_e2e_app_001",
      subscriptionKey: "po_e2e_sub_001",
    },
    extraConfig: { clientKey: "client-e2e" },
  },
  {
    connectorId: "visma",
    passwords: {
      clientSecret: "vi_e2e_secret_001",
      refreshToken: "vi_e2e_refresh_001",
    },
    extraConfig: { clientId: "visma-client-e2e" },
  },
  {
    connectorId: "conta",
    passwords: { apiToken: "co_e2e_apitoken_001" },
    extraConfig: {},
  },
];

// =====================================================================
// Test-fikstur for payment-providers. Vi bruker en unik `frontId` per
// rad slik at vi kan kalle `resolveProvider(frontId, provider)` og være
// sikre på at vi treffer akkurat vår seed-rad — uavhengig av hva andre
// integrasjons-tester eller eksisterende rader i DB gjør.
// =====================================================================
const RUN_ID = `t507_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

interface PaymentFixture {
  provider: "stripe" | "vipps";
  frontId: string;
  /** Lagres i payment_providers.secretKey-kolonnen. */
  secretKey: string;
  /** Lagres i payment_providers.webhookSecret-kolonnen. */
  webhookSecret: string;
  /** Top-level publishable_key (Stripe) eller dummy (Vipps bruker den ikke). */
  publishableKey: string;
  /** Ikke-secret config + (Vipps) subscriptionKey som skal migreres. */
  config: Record<string, unknown>;
}

const PAYMENT_FIXTURES: PaymentFixture[] = [
  {
    provider: "stripe",
    frontId: `${RUN_ID}_front_stripe`,
    // Stripe-adapteren krever bare `secretKey.length >= 8` ved konstruksjon
    // og treffer aldri Stripe-API-et i denne testen.
    secretKey: `sk_test_dummy_${RUN_ID}`,
    webhookSecret: `whsec_test_${RUN_ID}`,
    publishableKey: `pk_test_dummy_${RUN_ID}`,
    config: {},
  },
  {
    provider: "vipps",
    frontId: `${RUN_ID}_front_vipps`,
    // Vipps-adapteren krever clientId/clientSecret/subscriptionKey/MSN
    // ved konstruksjon. clientSecret = paymentProviders.secretKey.
    secretKey: `vipps_clientsecret_${RUN_ID}`,
    webhookSecret: `vipps_whsec_${RUN_ID}`,
    publishableKey: "vipps_pub_dummy",
    config: {
      clientId: `vipps_clientid_${RUN_ID}`,
      merchantSerialNumber: "987654",
      subscriptionKey: `vipps_subkey_${RUN_ID}`,
    },
  },
];

// =====================================================================
// Helpers
// =====================================================================

function buildTinyReport(period = "2099-01"): PeriodCloseReport {
  return {
    meta: {
      generatedAt: new Date().toISOString(),
      company: { name: "E2E Test", orgNumber: null, address: null, postalCode: null, city: null },
    },
    period,
    year: 2099,
    month: 1,
    periodId: null,
    status: null,
    aggregates: [],
    vouchers: [
      {
        voucherNumber: "V-1",
        date: "2099-01-31",
        description: "E2E sanity",
        lines: [
          { account: "1500", debit: 1000, credit: 0, description: "kunde", dimensionFront: null, invoiceId: null },
          { account: "3000", debit: 0, credit: 1000, description: "salg", dimensionFront: null, invoiceId: null },
        ],
      },
    ],
    controlSum: { totalDebit: 1000, totalCredit: 1000, balanced: true },
  };
}

function stripeSign(secret: string, payloadJson: string): string {
  return Stripe.webhooks.generateTestHeaderString({
    payload: payloadJson,
    secret,
    timestamp: Math.floor(Date.now() / 1000),
  });
}

function vippsSign(secret: string, body: string): string {
  return "HMAC " + crypto.createHmac("sha256", secret).update(body, "utf8").digest("base64");
}

// =====================================================================
// Test-suite
// =====================================================================

describe("Task #507 — gamle integrasjoner fungerer etter migrering", { skip: SKIP }, () => {
  const accountingIds = new Map<string, string>(); // connectorId -> row.id
  const paymentIds = new Map<string, string>();    // provider    -> row.id

  before(async () => {
    delete process.env.CONNECTOR_MASTER_KEY;
    if (process.env.NODE_ENV === "production") process.env.NODE_ENV = "test";
    _resetCachedKeyForTests();

    // Seed accounting-rader med klartekst-passwords i config.
    for (const fx of ACCOUNTING_FIXTURES) {
      const [row] = await db.insert(accountingConnectors).values({
        connectorId: fx.connectorId,
        displayName: `E2E ${fx.connectorId} (${RUN_ID})`,
        config: { ...fx.passwords, ...fx.extraConfig },
      }).returning();
      accountingIds.set(fx.connectorId, row.id);
    }

    // Seed payment-rader med klartekst-secrets på top-level + i config.
    for (const fx of PAYMENT_FIXTURES) {
      const [row] = await db.insert(paymentProviders).values({
        frontId: fx.frontId,
        provider: fx.provider,
        mode: "test",
        accountLabel: `E2E ${fx.provider} (${RUN_ID})`,
        publishableKey: fx.publishableKey,
        secretKey: fx.secretKey,
        webhookSecret: fx.webhookSecret,
        config: fx.config,
        isActive: true,
      }).returning();
      paymentIds.set(fx.provider, row.id);
      // Sikre at registry ikke serverer en evt. cached pre-migrasjons-adapter.
      clearProviderCache(fx.frontId, fx.provider);
    }

    // Kjør migreringen én gang for hele suite-en.
    const report = await migrateExistingSecrets();
    // Sanity: vi forventer å ha skannet minst våre 5+2 = 7 rader. Andre
    // integrasjons-tester kan ha lagt til flere rader i samme DB-run.
    assert.ok(
      report.scannedRows >= ACCOUNTING_FIXTURES.length + PAYMENT_FIXTURES.length,
      `forventet >= ${ACCOUNTING_FIXTURES.length + PAYMENT_FIXTURES.length} skannede rader, fikk ${report.scannedRows}`,
    );
  });

  after(async () => {
    const allConnectorIds = [...accountingIds.values(), ...paymentIds.values()];
    if (allConnectorIds.length > 0) {
      await db.delete(connectorSecrets).where(inArray(connectorSecrets.connectorId, allConnectorIds));
      await db.delete(connectorAuditLog).where(inArray(connectorAuditLog.connectorId, allConnectorIds));
    }
    for (const id of accountingIds.values()) {
      await db.delete(accountingConnectors).where(eq(accountingConnectors.id, id));
    }
    for (const [provider, id] of paymentIds.entries()) {
      await db.delete(paymentProviders).where(eq(paymentProviders.id, id));
      const fx = PAYMENT_FIXTURES.find((f) => f.provider === provider);
      if (fx) clearProviderCache(fx.frontId, provider);
    }
  });

  // -------------------------------------------------------------------
  // Accounting — per registrert connector
  // -------------------------------------------------------------------
  for (const fx of ACCOUNTING_FIXTURES) {
    describe(`accounting/${fx.connectorId}`, () => {
      it("config-passwords er fjernet fra raden etter migrering", async () => {
        const id = accountingIds.get(fx.connectorId)!;
        const [row] = await db.select().from(accountingConnectors).where(eq(accountingConnectors.id, id));
        const cfg = (row.config as Record<string, unknown>) ?? {};
        for (const key of Object.keys(fx.passwords)) {
          assert.equal(cfg[key], undefined, `${key} skal ikke ligge igjen i config`);
        }
        for (const [k, v] of Object.entries(fx.extraConfig)) {
          assert.deepEqual(cfg[k], v, `ikke-secret felt ${k} skal beholdes i config`);
        }
      });

      it("resolveAccountingConnectorConfig rehydrerer alle passwords fra SecretStore", async () => {
        const id = accountingIds.get(fx.connectorId)!;
        const [row] = await db.select().from(accountingConnectors).where(eq(accountingConnectors.id, id));
        const resolved = await resolveAccountingConnectorConfig(row);
        for (const [key, expected] of Object.entries(fx.passwords)) {
          assert.equal(
            resolved[key],
            expected,
            `${key} skal hentes fra SecretStore via resolveren — ellers vil push-/sync-jobben mangle credential`,
          );
        }
        // Ikke-secret felter skal også være med (resolveren merger).
        for (const [k, v] of Object.entries(fx.extraConfig)) {
          assert.deepEqual(resolved[k], v, `ikke-secret felt ${k} skal være med etter resolve`);
        }
      });

      it("push/sync/attach-runtime-stien kjører uten å kaste når kun SecretStore har secrets", async () => {
        const id = accountingIds.get(fx.connectorId)!;
        const [row] = await db.select().from(accountingConnectors).where(eq(accountingConnectors.id, id));
        const resolved = await resolveAccountingConnectorConfig(row);
        const ctx = { config: resolved, connectorRowId: id, createdBy: null };

        const impl = getAccountingConnector(fx.connectorId);
        assert.ok(impl, `connector-impl finnes for ${fx.connectorId}`);

        // 1) pushJournal — hovedsti for periode-eksport.
        const push = await impl!.pushJournal(buildTinyReport(), ctx);
        assert.equal(push.ok, true, "pushJournal skal returnere ok=true etter migrering");

        // 2) Toveis-metoder (Task #455). Ikke alle har dem — bare kall
        //    der de er definert. Vi sjekker bare at de ikke kaster, ikke
        //    at de gir spesifikt resultat (stub-modus returnerer ok=true).
        if (impl!.attachVoucherFile) {
          const att = await impl!.attachVoucherFile(
            {
              externalVoucherRef: "ext-1",
              filename: "test.pdf",
              contentType: "application/pdf",
              pdf: Buffer.from("%PDF-1.4 e2e"),
              kind: "invoice",
            },
            ctx,
          );
          assert.equal(att.ok, true, "attachVoucherFile skal ok=true");
        }
        if (impl!.fetchPayments) {
          const fp = await impl!.fetchPayments({ since: "2099-01-01" }, ctx);
          assert.equal(fp.ok, true, "fetchPayments skal ok=true");
        }
        if (impl!.fetchCustomers) {
          const fc = await impl!.fetchCustomers({ since: "2099-01-01" }, ctx);
          assert.equal(fc.ok, true, "fetchCustomers skal ok=true");
        }
        if (impl!.syncCustomer) {
          const sc = await impl!.syncCustomer(
            {
              customer: {
                id: "cust-e2e",
                name: "E2E Customer",
                email: "e2e@test.local",
                phone: null,
                orgNumber: null,
              },
              externalId: null,
            },
            ctx,
          );
          assert.equal(sc.ok, true, "syncCustomer skal ok=true");
        }
        if (impl!.closePeriod) {
          const cp = await impl!.closePeriod({ period: "2099-01" }, ctx);
          assert.equal(cp.ok, true, "closePeriod skal ok=true");
        }
      });
    });
  }

  // -------------------------------------------------------------------
  // Tripletex har ekte token-validering i testConnection — den beviser
  // at consumer/employee-tokens faktisk ble rehydrert fra SecretStore
  // og ikke bare ligger igjen som tomme strings i config etter
  // migrering. (Stub-connectorene returnerer alltid ok=true uavhengig
  // av config og kan ikke skille mellom "secrets satt" og "secrets
  // mangler".)
  // -------------------------------------------------------------------
  it("tripletex.testConnection returnerer ok=true etter migrering (krever begge tokens)", async () => {
    const id = accountingIds.get("tripletex")!;
    const [row] = await db.select().from(accountingConnectors).where(eq(accountingConnectors.id, id));
    const resolved = await resolveAccountingConnectorConfig(row);
    const impl = getAccountingConnector("tripletex")!;
    const result = await impl.testConnection({ config: resolved, connectorRowId: id, createdBy: null });
    assert.equal(
      result.ok,
      true,
      `tripletex.testConnection ok=false betyr at hasTokens() feiler — tokens ble ikke rehydrert. Melding: ${result.message}`,
    );
  });

  // -------------------------------------------------------------------
  // Payments — Stripe
  // -------------------------------------------------------------------
  describe("payments/stripe", () => {
    it("legacy-kolonnene secret_key + webhook_secret er nullet ut", async () => {
      const id = paymentIds.get("stripe")!;
      const [row] = await db.select().from(paymentProviders).where(eq(paymentProviders.id, id));
      assert.equal(row.secretKey, null, "secret_key skal være migrert (= null)");
      assert.equal(row.webhookSecret, null, "webhook_secret skal være migrert (= null)");
    });

    it("resolveProvider konstruerer adapteren med secrets fra SecretStore", async () => {
      const fx = PAYMENT_FIXTURES.find((f) => f.provider === "stripe")!;
      clearProviderCache(fx.frontId, "stripe");
      // Konstruktøren til StripeAdapter kaster `stripe_secret_missing`
      // hvis secretKey er kortere enn 8 tegn. Hvis migrering hadde
      // brutt sti'en ville denne resolve-en kastet.
      const adapter = (await resolveProvider(fx.frontId, "stripe")) as StripeAdapter;
      assert.equal(adapter.name, "stripe");
    });

    it("verifyWebhook godtar payload signert med opprinnelig webhook-secret (= nå i SecretStore)", async () => {
      const fx = PAYMENT_FIXTURES.find((f) => f.provider === "stripe")!;
      const adapter = (await resolveProvider(fx.frontId, "stripe")) as StripeAdapter;
      const eventBody = JSON.stringify({
        id: `evt_${RUN_ID}`,
        object: "event",
        type: "customer.created",
        created: Math.floor(Date.now() / 1000),
        data: { object: { id: `cus_${RUN_ID}`, object: "customer" } },
      });
      const sig = stripeSign(fx.webhookSecret, eventBody);
      const verified = adapter.verifyWebhook(eventBody, sig);
      assert.equal(verified.eventId, `evt_${RUN_ID}`);
      assert.equal(verified.eventType, "customer.created");
    });

    it("verifyWebhook avviser forfalsket signatur (sanity — beviser at vi faktisk verifiserer)", async () => {
      const fx = PAYMENT_FIXTURES.find((f) => f.provider === "stripe")!;
      const adapter = (await resolveProvider(fx.frontId, "stripe")) as StripeAdapter;
      const eventBody = JSON.stringify({ id: "evt_bad", type: "x" });
      const sig = stripeSign(`whsec_wrong_${RUN_ID}`, eventBody);
      assert.throws(
        () => adapter.verifyWebhook(eventBody, sig),
        (err: unknown) =>
          err instanceof PaymentProviderError && err.code === "webhook_signature_invalid",
      );
    });
  });

  // -------------------------------------------------------------------
  // Payments — Vipps. Vi sjekker også at `subscriptionKey` (config-
  // hemmelighet) ble migrert riktig — uten den vil Vipps-adapter-
  // konstruktøren kaste `vipps_credentials_missing`.
  // -------------------------------------------------------------------
  describe("payments/vipps", () => {
    it("legacy-felter (kolonner + config.subscriptionKey) er nullet/fjernet", async () => {
      const id = paymentIds.get("vipps")!;
      const [row] = await db.select().from(paymentProviders).where(eq(paymentProviders.id, id));
      assert.equal(row.secretKey, null, "secret_key skal være migrert");
      assert.equal(row.webhookSecret, null, "webhook_secret skal være migrert");
      const cfg = (row.config as Record<string, unknown>) ?? {};
      assert.equal(cfg.subscriptionKey, undefined, "subscriptionKey skal være fjernet fra config");
      // Ikke-secret config beholdes
      assert.equal(cfg.clientId, `vipps_clientid_${RUN_ID}`);
      assert.equal(cfg.merchantSerialNumber, "987654");
    });

    it("resolveProvider konstruerer Vipps-adapter (krever clientId/clientSecret/subscriptionKey/MSN)", async () => {
      const fx = PAYMENT_FIXTURES.find((f) => f.provider === "vipps")!;
      clearProviderCache(fx.frontId, "vipps");
      const adapter = (await resolveProvider(fx.frontId, "vipps")) as VippsAdapter;
      assert.equal(adapter.name, "vipps");
    });

    it("verifyWebhook godtar HMAC-signert payload med opprinnelig webhook-secret", async () => {
      const fx = PAYMENT_FIXTURES.find((f) => f.provider === "vipps")!;
      const adapter = (await resolveProvider(fx.frontId, "vipps")) as VippsAdapter;
      const eventBody = JSON.stringify({
        idempotencyKey: `idem_${RUN_ID}`,
        eventType: "epayments.payment.captured.v1",
        reference: `ref_${RUN_ID}`,
        timestamp: new Date().toISOString(),
      });
      const sig = vippsSign(fx.webhookSecret, eventBody);
      const verified = adapter.verifyWebhook(eventBody, sig);
      assert.equal(verified.eventId, `idem_${RUN_ID}`);
      assert.equal(verified.eventType, "epayments.payment.captured.v1");
    });

    it("verifyWebhook avviser forfalsket HMAC", async () => {
      const fx = PAYMENT_FIXTURES.find((f) => f.provider === "vipps")!;
      const adapter = (await resolveProvider(fx.frontId, "vipps")) as VippsAdapter;
      const eventBody = JSON.stringify({ idempotencyKey: "idem_x", eventType: "x" });
      const sig = vippsSign(`vipps_wrong_${RUN_ID}`, eventBody);
      assert.throws(
        () => adapter.verifyWebhook(eventBody, sig),
        (err: unknown) =>
          err instanceof PaymentProviderError && err.code === "webhook_signature_invalid",
      );
    });
  });
});
