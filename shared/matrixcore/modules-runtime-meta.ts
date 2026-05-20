// Task #2937 — SSoT for matrixCORE-modul-runtime-metadata.
//
// Brukes både av server-aggregator (`server/services/matrixcore/modules-health.ts`)
// og klient-katalogen (`client/src/pages/admin/_shell/matrixcore/backendModulesCatalog.ts`)
// for å garantere at runtime-helse-sjekken og admin-UI-en deler samme
// definisjon av hvilke env-vars / connectors / automation-kinds en modul
// avhenger av.
//
// Felter:
//   - runtimeEnvVars: env-var-navn som MÅ være satt i `process.env` for at
//     modulen skal regnes som `envOk: true`. Bare bare navn — ingen
//     beskrivelser eller fallback-noter. Catalog-en kan vise rikere tekst,
//     men runtime-sjekken bruker denne listen.
//   - automationKinds: `automation_runs.kind`-verdier modulen skriver til.
//   - connectorKind: hvilken `connectors_installed.kind` som styrer per-
//     tenant aktivering (returneres som `perTenantEnabled`).
//   - integrationIds: stabile Replit-integration-IDer som modulen bruker
//     (`resend`, `twilio`, `javascript_openai`, `javascript_object_storage`).
//     Brukes av admin-UI-et for å lenke til konfig.

export interface ModuleRuntimeMeta {
  runtimeEnvVars: string[];
  automationKinds: string[];
  connectorKind?: string;
  integrationIds?: string[];
}

export const MODULE_RUNTIME_META: Record<string, ModuleRuntimeMeta> = {
  baas: {
    runtimeEnvVars: ["POSTGRES_URL"],
    automationKinds: [],
  },
  "multi-channel": {
    runtimeEnvVars: [],
    automationKinds: ["channel_sync_status"],
  },
  "pim-dam": {
    runtimeEnvVars: ["OPENAI_API_KEY", "ANTHROPIC_API_KEY"],
    automationKinds: [],
    integrationIds: ["javascript_openai"],
  },
  b2b: {
    runtimeEnvVars: [],
    automationKinds: ["b2b_credit_recompute", "b2b_contract_volume_recompute"],
  },
  "booking-events": {
    runtimeEnvVars: [
      "TWILIO_ACCOUNT_SID",
      "TWILIO_AUTH_TOKEN",
      "TWILIO_PHONE_NUMBER",
      "RESEND_API_KEY",
      "STRIPE_SECRET_KEY",
    ],
    automationKinds: ["booking_reminder_email", "booking_reminder_sms"],
    integrationIds: ["twilio", "resend"],
  },
  membership: {
    runtimeEnvVars: [
      "STRIPE_SECRET_KEY",
      "VIPPS_CLIENT_ID",
      "VIPPS_CLIENT_SECRET",
    ],
    automationKinds: [],
    integrationIds: ["resend"],
  },
  "sok-anbefalinger": {
    runtimeEnvVars: ["TYPESENSE_HOST", "TYPESENSE_API_KEY"],
    automationKinds: ["recommendation_rebuild"],
  },
  cdp: {
    runtimeEnvVars: [],
    automationKinds: ["segment_recompute", "audience_anomaly_detection"],
  },
  helpdesk: {
    runtimeEnvVars: [
      "RESEND_API_KEY",
      "RESEND_WEBHOOK_SECRET",
      "ANTHROPIC_API_KEY",
    ],
    automationKinds: ["helpdesk_email_reply_retry", "helpdesk_dm_reply_retry"],
    integrationIds: ["resend", "javascript_openai"],
  },
  compliance: {
    runtimeEnvVars: [
      "PRIVATE_OBJECT_DIR",
      "PRIVATE_OBJECT_DIR_EU",
      "PRIVATE_OBJECT_DIR_US",
    ],
    automationKinds: ["wcag_scan", "dsar_request_processed"],
    integrationIds: ["javascript_object_storage"],
  },
  mobile: {
    runtimeEnvVars: [
      "VAPID_PUBLIC_KEY",
      "VAPID_PRIVATE_KEY",
      "VAPID_SUBJECT",
      "FCM_SERVICE_ACCOUNT_JSON",
      "APNS_AUTH_KEY",
      "APNS_KEY_ID",
      "APNS_TEAM_ID",
      "APNS_DEFAULT_BUNDLE_ID",
      "APPLE_IAP_SHARED_SECRET",
      "ASC_AUTH_KEY",
      "ASC_KEY_ID",
      "ASC_ISSUER_ID",
      "GOOGLE_PLAY_SERVICE_ACCOUNT_JSON",
    ],
    automationKinds: [],
    connectorKind: "notification",
    integrationIds: ["javascript_object_storage"],
  },
  "tax-currency": {
    runtimeEnvVars: ["TRIPLETEX_CONSUMER_TOKEN"],
    automationKinds: ["tax_rates_refresh", "oss_report"],
  },
  marketplace: {
    runtimeEnvVars: ["STRIPE_CONNECT_CLIENT_ID", "STRIPE_SECRET_KEY"],
    automationKinds: ["vendor_payouts"],
  },
  "app-marketplace": {
    runtimeEnvVars: ["APP_MARKETPLACE_ENABLED"],
    automationKinds: [],
  },
  observability: {
    runtimeEnvVars: [],
    automationKinds: [
      "daily_night_report",
      "automation_flow",
      "ai_pulse",
    ],
  },
};

export function getModuleRuntimeIds(): string[] {
  return Object.keys(MODULE_RUNTIME_META);
}
