// Konnektor-interface — alle eksterne regnskaps-system-implementasjoner
// må følge denne shape. Lagt til i T7 (Task #228). Se
// `docs/architecture/10-reports-and-saft.md` for begrunnelse.

import type { PeriodCloseReport, CustomerLedgerExport } from "../report-service";

export interface ConnectorConfigField {
  key: string;
  label: string;
  type: "text" | "password" | "select" | "boolean";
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
}

export interface AccountingConnectorImpl {
  readonly id: string;
  readonly displayName: string;
  readonly description: string;
  readonly requiredConfigFields: ConnectorConfigField[];
  readonly supportsTest: boolean;

  pushJournal(report: PeriodCloseReport, ctx: PushContext): Promise<PushResult>;
  pushCustomers(customers: CustomerExport[], ctx: PushContext): Promise<PushResult>;
  pushCustomerLedger?(ledger: CustomerLedgerExport, ctx: PushContext): Promise<PushResult>;
  fetchChartOfAccounts(ctx: PushContext): Promise<RemoteAccount[]>;
  testConnection(ctx: PushContext): Promise<TestResult>;
}
