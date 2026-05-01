// Task #481 — Payments-bro. Eksisterende StripeAdapter/VippsAdapter/
// KlarnaAdapter har ingen metadata-API, så vi beskriver feltene her én gang
// og lar Integrasjoner-UI generere konfig-form. resolveProvider() i
// `services/payments/registry.ts` blir uberørt — denne broen handler kun
// om presentasjon i Integrasjoner-panelet og lifecycle (test/install).

import type {
  BaseConnector,
  ConnectorConfigField,
  ConnectorContext,
  ConnectorTestResult,
} from "../base-connector";
import { registerConnector } from "../registry";
import { getSecrets } from "../secret-store";

interface PaymentBridgeSpec {
  provider: string;
  displayName: string;
  description: string;
  fields: ConnectorConfigField[];
}

const SPECS: PaymentBridgeSpec[] = [
  {
    provider: "stripe",
    displayName: "Stripe",
    description: "Stripe Payments + Billing. Krever API-nøkkel og webhook-secret.",
    fields: [
      { key: "mode", label: "Modus", type: "select", required: true, options: [{ value: "test", label: "Test" }, { value: "live", label: "Live" }] },
      { key: "publishable_key", label: "Publishable key", type: "text", required: true, placeholder: "pk_test_…" },
      { key: "secret_key", label: "Secret key", type: "secret", required: true, isSecret: true, helpText: "Lagres kryptert i SecretStore." },
      { key: "webhook_secret", label: "Webhook signing secret", type: "secret", required: true, isSecret: true, placeholder: "whsec_…" },
    ],
  },
  {
    provider: "vipps",
    displayName: "Vipps MobilePay",
    description: "Vipps ePayment + Recurring. Krever client-id, client-secret, subscription-key og MSN.",
    fields: [
      { key: "mode", label: "Modus", type: "select", required: true, options: [{ value: "test", label: "Test" }, { value: "live", label: "Live" }] },
      { key: "merchant_serial_number", label: "MSN", type: "text", required: true },
      { key: "client_id", label: "Client ID", type: "text", required: true },
      { key: "client_secret", label: "Client secret", type: "secret", required: true, isSecret: true },
      { key: "subscription_key", label: "Subscription key", type: "secret", required: true, isSecret: true },
      { key: "webhook_secret", label: "Webhook signing secret", type: "secret", required: true, isSecret: true },
    ],
  },
  {
    provider: "klarna",
    displayName: "Klarna",
    description: "Klarna Checkout + Order Management. Krever username/passord og webhook-secret.",
    fields: [
      { key: "mode", label: "Modus", type: "select", required: true, options: [{ value: "test", label: "Test" }, { value: "live", label: "Live" }] },
      { key: "region", label: "Region", type: "select", required: true, options: [{ value: "eu", label: "EU" }, { value: "na", label: "NA" }, { value: "oc", label: "OC" }] },
      { key: "username", label: "Username", type: "text", required: true },
      { key: "password", label: "Password", type: "secret", required: true, isSecret: true },
      { key: "webhook_secret", label: "Webhook signing secret", type: "secret", required: true, isSecret: true },
    ],
  },
];

function buildPaymentConnector(spec: PaymentBridgeSpec): BaseConnector {
  return {
    kind: "payment",
    provider: spec.provider,
    displayName: spec.displayName,
    description: spec.description,
    category: "Betaling",
    requiredConfigFields: spec.fields,
    // PSP-spesifikk webhook-verifisering bor fortsatt i de eksisterende
    // payment-rutene (Stripe-, Vipps-, Klarna-handler) på
    // /api/webhooks/{stripe,vipps,klarna}/:frontId. Den generiske ruten
    // /api/webhooks/connector/:kind/:id brukes ikke for disse providerne
    // før vi har implementert verifyWebhookSignature/parseWebhookEvent her.
    supportsWebhooks: false,
    supportsTest: true,
    async testConnection(ctx: ConnectorContext): Promise<ConnectorTestResult> {
      // Lett "smoke-test": sjekk at alle påkrevde felter har verdi og at
      // secrets-navnene faktisk er lagret. Vi kjører ikke et faktisk
      // PSP-kall her — det gjør resolveProvider() når PSP-en faktisk
      // brukes (og oppdager feilkonfig der).
      const missingConfig = spec.fields
        .filter((f) => f.required && !f.isSecret)
        .filter((f) => ctx.config[f.key] === undefined || ctx.config[f.key] === null || ctx.config[f.key] === "")
        .map((f) => f.key);
      const secretKeys = spec.fields.filter((f) => f.isSecret && f.required).map((f) => f.key);
      const secrets = await getSecrets(ctx.connectorId, secretKeys);
      // Task #488: legacy-fallback. Hvis SecretStore er tom for en
      // påkrevd nøkkel — typisk fordi raden ennå ikke er migrert fra
      // payment_providers — godta verdien fra ctx.config slik at admin
      // ikke får falske "missing"-feil under overgangsperioden.
      const missingSecrets = secretKeys.filter((k) => {
        if (secrets[k]) return false;
        const fallback = ctx.config[k];
        return !(typeof fallback === "string" && fallback.length > 0);
      });
      const missing = [...missingConfig, ...missingSecrets];
      if (missing.length > 0) {
        return { ok: false, message: `Mangler felt: ${missing.join(", ")}` };
      }
      return { ok: true, message: "Konfig validert. PSP-kall verifiseres ved første bruk." };
    },
  };
}

export function registerPaymentBridges(): void {
  for (const spec of SPECS) {
    registerConnector(buildPaymentConnector(spec));
  }
}
