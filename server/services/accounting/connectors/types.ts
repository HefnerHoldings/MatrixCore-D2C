// Konnektor-interface — alle eksterne regnskaps-system-implementasjoner
// må følge denne shape. Lagt til i T7 (Task #228), utvidet i Task #455
// med toveis-sync (attach/fetch/syncCustomer/closePeriod) slik at vi
// støtter hele Tripletex-flyten + generaliserer til Fiken/PowerOffice/
// Visma uten kodeendringer i kjernen.
//
// Se `docs/architecture/10-reports-and-saft.md`.

import type { PeriodCloseReport, CustomerLedgerExport } from "../report-service";

export interface ConnectorConfigField {
  key: string;
  label: string;
  // 'json' brukes for kontoplan-mapping og andre fritekst-JSON-objekter;
  // UI-en rendrer en monospace-textarea og sender innholdet videre uten
  // å parse det.
  type: "text" | "password" | "select" | "boolean" | "json";
  required: boolean;
  helpText?: string;
  options?: Array<{ value: string; label: string }>;
}

export interface PushContext {
  config: Record<string, unknown>;
  connectorRowId: string;
  createdBy: string | null;
}

export interface PushResult {
  ok: boolean;
  externalRef?: string;
  voucherCount: number;
  errorMessage?: string;
  raw?: unknown;
}

export interface TestResult {
  ok: boolean;
  message: string;
  details?: Record<string, unknown>;
}

export interface RemoteAccount {
  code: string;
  name: string;
  kind?: string;
}

export interface CustomerExport {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  orgNumber?: string | null;
}

// =====================================================================
// Toveis-sync-typer (Task #455)
// =====================================================================

/** Innbetaling pulled inn fra eksternt regnskaps-system. */
export interface RemotePayment {
  /** Ekstern ID (Tripletex postingId, Fiken transactionId, etc.). */
  externalId: string;
  /** Verdidato på betalingen (YYYY-MM-DD). */
  valueDate: string;
  /** Beløp i øre — positivt for innbetaling. */
  amountOre: number;
  currency: string;
  kid?: string | null;
  payerName?: string | null;
  payerAccount?: string | null;
  /** Ekstern faktura-ref hvis regnskaps-systemet selv har koblet betalingen. */
  externalInvoiceRef?: string | null;
  reference?: string | null;
  raw?: unknown;
}

/** Kunde slik den representeres i ekstern regnskaps-system. */
export interface RemoteCustomer {
  externalId: string;
  name: string;
  email: string | null;
  phone: string | null;
  orgNumber: string | null;
  /** Tidspunkt sist endret i ekstern system (for konflikt-løsning). */
  remoteUpdatedAt: string | null;
  raw?: unknown;
}

export interface AttachVoucherInput {
  /** Ekstern voucher-ID (returnert av tidligere `pushJournal`/`postVoucher`). */
  externalVoucherRef: string;
  /** Filnavn å bruke i ekstern system (vanligvis fakturanummer.pdf). */
  filename: string;
  contentType: string;
  pdf: Buffer;
  /** Hint om hva slags vedlegg dette er. */
  kind: "invoice" | "credit_note" | "receipt" | "other";
  /** Lokal faktura-ID for sporbarhet. */
  invoiceId?: string;
}

export interface SyncCustomerInput {
  customer: CustomerExport;
  /** Hvis admin allerede har et eksternt-ID-mapping, sender vi det inn så
   *  konnektoren kan oppdatere i stedet for å opprette. */
  externalId?: string | null;
}

export interface SyncCustomerResult {
  ok: boolean;
  externalId: string | null;
  /** 'created' | 'updated' | 'no_change' | 'failed' */
  action: "created" | "updated" | "no_change" | "failed";
  errorMessage?: string;
  raw?: unknown;
}

export interface ClosePeriodInput {
  /** YYYY-MM. */
  period: string;
  /** Tilleggsinformasjon admin har skrevet inn (sendes med som notat). */
  note?: string;
}

export interface ClosePeriodResult {
  ok: boolean;
  /** 'closed' | 'pending_review' | 'already_closed' | 'failed' */
  status: "closed" | "pending_review" | "already_closed" | "failed";
  externalRef?: string | null;
  message?: string;
  raw?: unknown;
}

export interface FetchPaymentsInput {
  /** ISO-dato (YYYY-MM-DD). Hentes alle betalinger registrert siden denne datoen. */
  since: string;
  until?: string;
}

export interface FetchPaymentsResult {
  ok: boolean;
  payments: RemotePayment[];
  /** Cursor admin lagrer for neste pull (vanligvis "until"). */
  nextSince?: string;
  errorMessage?: string;
  raw?: unknown;
}

export interface FetchCustomersInput {
  /** ISO-dato — bare endrede siden. */
  since?: string;
}

export interface FetchCustomersResult {
  ok: boolean;
  customers: RemoteCustomer[];
  errorMessage?: string;
  raw?: unknown;
}

export interface AccountingConnectorImpl {
  readonly id: string;
  readonly displayName: string;
  readonly description: string;
  readonly requiredConfigFields: ConnectorConfigField[];
  readonly supportsTest: boolean;
  /**
   * True hvis denne konnektoren er en placeholder uten ekte ekstern-API-kall.
   * Stub-konnektorer kan brukes i dev for å teste data-modell, men blokkeres
   * fra aktivering i prod (NODE_ENV=production) av admin-API-et.
   * Default: false (ekte konnektor).
   */
  readonly isStub?: boolean;

  // ---------- Push (oss → eksternt) ----------
  pushJournal(report: PeriodCloseReport, ctx: PushContext): Promise<PushResult>;
  pushCustomers(customers: CustomerExport[], ctx: PushContext): Promise<PushResult>;
  pushCustomerLedger?(ledger: CustomerLedgerExport, ctx: PushContext): Promise<PushResult>;

  // ---------- Toveis (Task #455) ----------
  /**
   * Last opp PDF (faktura/kvittering/kreditnota) som vedlegg på en allerede
   * pushet voucher. Tripletex bruker `/v2/ledger/voucher/{id}/attachment`,
   * Fiken `/companies/{slug}/invoices/{id}/attachments`, etc.
   */
  attachVoucherFile?(input: AttachVoucherInput, ctx: PushContext): Promise<PushResult>;

  /**
   * Pull ferske betalinger fra eksternt regnskaps-system. Brukes for å
   * lukke restkontroll når admin har registrert innbetalinger direkte i
   * regnskaps-systemet.
   */
  fetchPayments?(input: FetchPaymentsInput, ctx: PushContext): Promise<FetchPaymentsResult>;

  /**
   * Pull endrede kunder fra eksternt regnskaps-system. Brukes til toveis
   * kunde-sync (admin oppretter i Tripletex, det dukker opp hos oss).
   */
  fetchCustomers?(input: FetchCustomersInput, ctx: PushContext): Promise<FetchCustomersResult>;

  /**
   * Push én kunde og returner det eksterne IDen så vi kan lagre mapping.
   * Kalles fra toveis-sync-jobben.
   */
  syncCustomer?(input: SyncCustomerInput, ctx: PushContext): Promise<SyncCustomerResult>;

  /**
   * Lukk en regnskaps-periode i eksternt system etter at vår avstemming
   * er ferdig (Tripletex `accountingPeriod/{id}/close`).
   */
  closePeriod?(input: ClosePeriodInput, ctx: PushContext): Promise<ClosePeriodResult>;

  // ---------- Read-only ----------
  fetchChartOfAccounts(ctx: PushContext): Promise<RemoteAccount[]>;
  testConnection(ctx: PushContext): Promise<TestResult>;
}
