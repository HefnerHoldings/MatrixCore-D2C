// Task #488 — Test for migrateExistingSecrets:
//   - Migrerer accounting/payment-secrets fra legacy-tabeller inn i SecretStore.
//   - Masker legacy-feltene (null-out / fjerner config-nøkler).
//   - Idempotent: ny kjøring oppdager 'already' i stedet for å skrive på nytt.
//   - Skriver audit-rad per migrert nøkkel.
//
// Krever DATABASE_URL — hopper over hvis ikke satt.

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { eq, and } from "drizzle-orm";

import { db } from "../../db";
import { accountingConnectors } from "@shared/schema/accounting";
import { paymentProviders } from "@shared/schema/payments";
import { connectorSecrets, connectorAuditLog } from "@shared/schema/connectors";
import { migrateExistingSecrets } from "./migrate-existing-secrets";
import { getSecret, _resetCachedKeyForTests } from "./secret-store";
import { resolveAccountingConnectorConfig } from "../accounting/resolve-config";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

describe("migrateExistingSecrets: legacy → SecretStore", { skip: SKIP }, () => {
  let accountingId = "";
  let paymentId = "";

  before(async () => {
    delete process.env.CONNECTOR_MASTER_KEY;
    if (process.env.NODE_ENV === "production") process.env.NODE_ENV = "test";
    _resetCachedKeyForTests();

    // Sett opp en accounting-rad med plain-text tokens i config.
    const [acc] = await db.insert(accountingConnectors).values({
      connectorId: "tripletex",
      displayName: "Test Tripletex (migration)",
      config: {
        consumerToken: "ct_PLAIN_secret_001",
        employeeToken: "et_PLAIN_secret_001",
        companyId: "12345",          // ikke secret — skal forbli
        testMode: true,
      },
    }).returning();
    accountingId = acc.id;

    // Sett opp en payment-rad med top-level secret_key/webhook_secret + config.subscriptionKey.
    const [pay] = await db.insert(paymentProviders).values({
      provider: "vipps",
      mode: "test",
      accountLabel: "Vipps test (migration)",
      publishableKey: "pub_test",
      secretKey: "sk_PLAIN_vipps_001",
      webhookSecret: "whsec_PLAIN_001",
      config: {
        clientId: "cid-1",                        // ikke secret
        merchantSerialNumber: "987654",           // ikke secret
        subscriptionKey: "subkey_PLAIN_secret_x", // skal migreres
      },
      isActive: true,
    }).returning();
    paymentId = pay.id;
  });

  after(async () => {
    if (paymentId) {
      await db.delete(connectorSecrets).where(eq(connectorSecrets.connectorId, paymentId));
      await db.delete(connectorAuditLog).where(eq(connectorAuditLog.connectorId, paymentId));
      await db.delete(paymentProviders).where(eq(paymentProviders.id, paymentId));
    }
    if (accountingId) {
      await db.delete(connectorSecrets).where(eq(connectorSecrets.connectorId, accountingId));
      await db.delete(connectorAuditLog).where(eq(connectorAuditLog.connectorId, accountingId));
      await db.delete(accountingConnectors).where(eq(accountingConnectors.id, accountingId));
    }
  });

  it("migrerer accounting-tokens og masker config", async () => {
    const report = await migrateExistingSecrets();
    assert.ok(report.scannedRows >= 2, "skal ha skannet minst de to nye rader");

    // SecretStore har klartekst-versjonene
    assert.equal(await getSecret(accountingId, "consumerToken"), "ct_PLAIN_secret_001");
    assert.equal(await getSecret(accountingId, "employeeToken"), "et_PLAIN_secret_001");

    // Config har ikke lenger token-feltene, men beholder ikke-secret
    const [accAfter] = await db.select().from(accountingConnectors).where(eq(accountingConnectors.id, accountingId));
    const cfg = (accAfter.config as Record<string, unknown>) ?? {};
    assert.equal(cfg.consumerToken, undefined);
    assert.equal(cfg.employeeToken, undefined);
    assert.equal(cfg.companyId, "12345");
    assert.equal(cfg.testMode, true);
  });

  it("migrerer payment_providers-secrets og nuller kolonnene", async () => {
    // Migrering har allerede kjørt i forrige test, men idempotens-sjekken
    // dekker dette eksplisitt i siste test. Her sjekker vi tilstanden.
    assert.equal(await getSecret(paymentId, "secret_key"), "sk_PLAIN_vipps_001");
    assert.equal(await getSecret(paymentId, "webhook_secret"), "whsec_PLAIN_001");
    assert.equal(await getSecret(paymentId, "subscriptionKey"), "subkey_PLAIN_secret_x");

    const [payAfter] = await db.select().from(paymentProviders).where(eq(paymentProviders.id, paymentId));
    assert.equal(payAfter.secretKey, null, "secret_key kolonnen skal nulles ut");
    assert.equal(payAfter.webhookSecret, null, "webhook_secret kolonnen skal nulles ut");
    const cfg = (payAfter.config as Record<string, unknown>) ?? {};
    assert.equal(cfg.subscriptionKey, undefined, "subscriptionKey skal være fjernet fra config");
    assert.equal(cfg.clientId, "cid-1", "ikke-secret config beholdes");
    assert.equal(cfg.merchantSerialNumber, "987654", "ikke-secret config beholdes");
  });

  it("skriver audit-rader for hver migrerte nøkkel", async () => {
    const accAudit = await db.select().from(connectorAuditLog).where(
      and(eq(connectorAuditLog.connectorId, accountingId), eq(connectorAuditLog.action, "secret_set")),
    );
    const accKeys = accAudit.map((r) => (r.details as Record<string, unknown>).key);
    assert.ok(accKeys.includes("consumerToken"));
    assert.ok(accKeys.includes("employeeToken"));
    for (const r of accAudit) {
      assert.equal((r.details as Record<string, unknown>).migration, true);
    }

    const payAudit = await db.select().from(connectorAuditLog).where(
      and(eq(connectorAuditLog.connectorId, paymentId), eq(connectorAuditLog.action, "secret_set")),
    );
    const payKeys = payAudit.map((r) => (r.details as Record<string, unknown>).key);
    assert.ok(payKeys.includes("secret_key"));
    assert.ok(payKeys.includes("webhook_secret"));
    assert.ok(payKeys.includes("subscriptionKey"));
  });

  it("resolveAccountingConnectorConfig rehydrerer secrets etter migrering (post-migrasjon-runtime)", async () => {
    // Etter migreringen er token-feltene fjernet fra
    // `accounting_connectors.config`. Resolveren brukt av admin-routes,
    // payment-pull, customer-sync og connector-attach skal slå opp
    // tokens fra SecretStore og levere et komplett config-objekt slik
    // at connector-implementasjonen kan kalle ut til Tripletex som før.
    const [accAfter] = await db.select().from(accountingConnectors).where(eq(accountingConnectors.id, accountingId));
    const resolved = await resolveAccountingConnectorConfig(accAfter);
    assert.equal(resolved.consumerToken, "ct_PLAIN_secret_001", "tokens skal hentes fra SecretStore");
    assert.equal(resolved.employeeToken, "et_PLAIN_secret_001", "tokens skal hentes fra SecretStore");
    assert.equal(resolved.companyId, "12345", "ikke-secret felt fra config beholdes");
    assert.equal(resolved.testMode, true, "ikke-secret felt fra config beholdes");
  });

  it("idempotent: ny kjøring rapporterer 'already' i stedet for å skrive på nytt", async () => {
    const before = await db.select().from(connectorAuditLog).where(
      and(eq(connectorAuditLog.connectorId, accountingId), eq(connectorAuditLog.action, "secret_set")),
    );
    const beforeCount = before.length;

    const report = await migrateExistingSecrets();
    // Ingen 'migrated' for våre rader denne gang — alt er ferdig fra forrige
    // kjøring. (Andre rader i DB kan migreres første gang her, så vi ser
    // bare etter våre egne id-er.)
    const ours = report.details.filter((d) => d.rowId === accountingId || d.rowId === paymentId);
    const reMigrated = ours.filter((d) => d.status === "migrated");
    assert.equal(reMigrated.length, 0, "ingen felter skal re-migreres");

    const after = await db.select().from(connectorAuditLog).where(
      and(eq(connectorAuditLog.connectorId, accountingId), eq(connectorAuditLog.action, "secret_set")),
    );
    assert.equal(after.length, beforeCount, "ingen nye audit-rader fra idempotent kjøring");
  });
});
