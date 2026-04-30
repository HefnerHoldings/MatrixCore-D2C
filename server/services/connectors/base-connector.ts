// Task #481 — BaseConnector. Universelt interface for alle eksterne
// connectors. Resten av plattformen forholder seg utelukkende til
// dette interfacet via `connector-registry.ts`.
//
// Hver connector-implementasjon (intern wrapper rundt eksisterende
// AccountingConnector, eller ny-skrevet for Shopify/Klaviyo/etc.)
// registrerer seg ved boot. Admin-UI-en henter `requiredConfigFields`
// for å rendre konfig-form, og webhook-ingestoren slår opp connectoren
// for å verifisere signaturer og parse events.

export type ConnectorKind =
  | "accounting"
  | "payment"
  | "email"
  | "sms"
  | "crm"
  | "shipping"
  | "email_marketing"
  | "notification"
  | "data"
  | "esign"
  | "storage";

export interface ConnectorFieldOption { value: string; label: string; }

export interface ConnectorConfigField {
  key: string;
  label: string;
  // 'secret' = går til SecretStore (kryptert), aldri returneres i klartekst.
  type: "text" | "password" | "secret" | "select" | "boolean" | "number" | "json";
  required: boolean;
  helpText?: string;
  placeholder?: string;
  options?: ConnectorFieldOption[];
  // Når satt: feltet vises i konfig-form, men lagres i `connector_secrets`.
  // For 'secret' og 'password' settes dette automatisk til true.
  isSecret?: boolean;
}

export interface ConnectorTestResult {
  ok: boolean;
  message: string;
  details?: Record<string, unknown>;
}

export interface ConnectorContext {
  /** Installasjons-ID (`connectors_installed.id`). */
  connectorId: string;
  frontId: string | null;
  /** Ikke-hemmelige config-felter. */
  config: Record<string, unknown>;
  /** Hentet ferskt fra SecretStore før kallet. */
  secrets: Record<string, string>;
}

export interface ParsedWebhookEvent {
  /** Vendor sin event-id (for dedupe). Hvis vendor ikke gir oss en, lag
   *  en deterministisk id basert på payload-innhold (aldri Date.now()). */
  eventId: string;
  eventType: string;
  occurredAt: Date;
  /** Strukturert data klar for dispatch på intern event-buss. */
  data: unknown;
}

export interface VerifyContext {
  rawBody: Buffer;
  headers: Record<string, string | string[] | undefined>;
  /** Hentet fra SecretStore. Connectoren velger hvilken key (typisk
   *  'webhook_secret'). */
  secrets: Record<string, string>;
}

export interface BaseConnector {
  readonly kind: ConnectorKind;
  readonly provider: string;            // unik registry-key, f.eks. 'tripletex'
  readonly displayName: string;
  readonly description: string;
  /** Brukes av admin-UI-en for å gruppere connectors visuelt. */
  readonly category?: string;
  /** Felter som vises i konfig-form. */
  readonly requiredConfigFields: ConnectorConfigField[];
  /** Når true: /api/webhooks/connector/:kind/:id aktiveres for denne. */
  readonly supportsWebhooks: boolean;
  /** Når true: testConnection-knapp vises i UI. */
  readonly supportsTest: boolean;

  /** Kalles når admin lagrer konfig + secrets og trykker "test". */
  testConnection(ctx: ConnectorContext): Promise<ConnectorTestResult>;

  /** Verifiser webhook-signatur. Kast feil hvis ugyldig. */
  verifyWebhookSignature?(ctx: VerifyContext): boolean | Promise<boolean>;

  /** Konverter rå payload til strukturert event. */
  parseWebhookEvent?(rawBody: Buffer, headers: Record<string, string | string[] | undefined>, ctx: ConnectorContext): ParsedWebhookEvent | Promise<ParsedWebhookEvent>;

  /** Lifecycle-hooks. Kalles av registry/admin-tjenesten. */
  onInstall?(ctx: ConnectorContext): Promise<void>;
  onUpgrade?(ctx: ConnectorContext, fromVersion: number, toVersion: number): Promise<void>;
  onUninstall?(ctx: ConnectorContext): Promise<void>;
}

export class ConnectorError extends Error {
  constructor(message: string, public code: string, public httpStatus: number = 400) {
    super(message);
    this.name = "ConnectorError";
  }
}
