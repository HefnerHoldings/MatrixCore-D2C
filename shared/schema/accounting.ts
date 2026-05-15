// Regnskap — Task #223 (T2). NS 4102-kontoplan, doble bokførings-rader,
// periode-låsing, bank-import. Se `docs/architecture/06-accounting.md`.

import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, integer, bigint, boolean, index, uniqueIndex, jsonb, date } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// =====================================================================
// accounting_accounts — NS 4102-kontoplan. Seedes ved oppstart.
// =====================================================================
export const accountingAccounts = pgTable("accounting_accounts", {
  code: text("code").primaryKey(),
  name: text("name").notNull(),
  kind: text("kind").notNull(), // asset|liability|income|expense|equity
  vatRate: integer("vat_rate"), // null = ikke MVA-konto
  isActive: integer("is_active").default(1),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export type AccountingAccount = typeof accountingAccounts.$inferSelect;

// =====================================================================
// accounting_periods — år/måned med åpen/lukket-status. Lukking
// låser entries og produserer journal-eksport (CSV/SIE/SAF-T).
// =====================================================================
export const accountingPeriods = pgTable("accounting_periods", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  year: integer("year").notNull(),
  month: integer("month").notNull(),
  status: text("status").notNull().default("open"), // open|closed
  closedAt: timestamp("closed_at"),
  closedBy: text("closed_by"),
  journalReportPath: text("journal_report_path"),
  csvPath: text("csv_path"),
  siePath: text("sie_path"),
  safTPath: text("saf_t_path"),
  controlSum: bigint("control_sum", { mode: "number" }), // sum debet (= sum kredit)
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("accounting_periods_ym_uq").on(table.year, table.month),
  index("accounting_periods_status_idx").on(table.status),
]);

export const insertAccountingPeriodSchema = createInsertSchema(accountingPeriods).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertAccountingPeriod = z.infer<typeof insertAccountingPeriodSchema>;
export type AccountingPeriod = typeof accountingPeriods.$inferSelect;

// =====================================================================
// accounting_entries — doble bokførings-rader. UEndret når perioden er
// lukket — sjekkes i service-laget før insert.
// =====================================================================
export const accountingEntries = pgTable("accounting_entries", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  periodId: varchar("period_id").notNull(),
  entryDate: date("entry_date").notNull(),
  voucherNumber: text("voucher_number").notNull(), // V-{year}-{seq}
  account: text("account").notNull(),
  debit: bigint("debit", { mode: "number" }).notNull().default(0),
  credit: bigint("credit", { mode: "number" }).notNull().default(0),
  currency: text("currency").default("NOK"),
  description: text("description"),
  dimensionFront: varchar("dimension_front"),
  invoiceId: varchar("invoice_id"),
  paymentEventId: varchar("payment_event_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("accounting_entries_period_idx").on(table.periodId),
  index("accounting_entries_account_idx").on(table.account),
  index("accounting_entries_invoice_idx").on(table.invoiceId),
  index("accounting_entries_voucher_idx").on(table.voucherNumber),
  index("accounting_entries_date_idx").on(table.entryDate),
]);

export const insertAccountingEntrySchema = createInsertSchema(accountingEntries).omit({
  id: true,
  createdAt: true,
});
export type InsertAccountingEntry = z.infer<typeof insertAccountingEntrySchema>;
export type AccountingEntry = typeof accountingEntries.$inferSelect;

// =====================================================================
// accounting_voucher_seq — sekvensiell voucher-tildeling per år.
// =====================================================================
export const accountingVoucherSeq = pgTable("accounting_voucher_seq", {
  year: integer("year").primaryKey(),
  nextNumber: integer("next_number").notNull().default(1),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// =====================================================================
// bank_imports — råupplasting av OCR/CAMT.054. Faktisk matching mot
// KID kommer i T6.
// =====================================================================
export const bankImports = pgTable("bank_imports", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  filename: text("filename").notNull(),
  format: text("format").notNull(), // ocr|camt054|bbs_giro|other
  uploadedBy: text("uploaded_by"),
  uploadedAt: timestamp("uploaded_at").defaultNow().notNull(),
  rawPath: text("raw_path"),
  rawSize: integer("raw_size"),
  parsedAt: timestamp("parsed_at"),
  lineCount: integer("line_count").default(0),
  unmatchedCount: integer("unmatched_count").default(0),
  totalAmount: bigint("total_amount", { mode: "number" }).default(0),
  status: text("status").default("uploaded"), // uploaded|parsed|matched|error
  error: text("error"),
}, (table) => [
  index("bank_imports_status_idx").on(table.status),
  index("bank_imports_uploaded_idx").on(table.uploadedAt),
]);

export const insertBankImportSchema = createInsertSchema(bankImports).omit({
  id: true,
  uploadedAt: true,
});
export type InsertBankImport = z.infer<typeof insertBankImportSchema>;
export type BankImport = typeof bankImports.$inferSelect;

// =====================================================================
// unmatched_payments — én rad per linje i bank-importen. Matching mot
// invoices.kid kommer i T6.
// =====================================================================
export const unmatchedPayments = pgTable("unmatched_payments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  bankImportId: varchar("bank_import_id").notNull(),
  valueDate: date("value_date"),
  amount: bigint("amount", { mode: "number" }).notNull(),
  currency: text("currency").default("NOK"),
  kid: text("kid"),
  payerName: text("payer_name"),
  payerAccount: text("payer_account"),
  reference: text("reference"),
  raw: jsonb("raw"),
  matchedInvoiceId: varchar("matched_invoice_id"),
  matchedAt: timestamp("matched_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("unmatched_payments_import_idx").on(table.bankImportId),
  index("unmatched_payments_kid_idx").on(table.kid),
  index("unmatched_payments_matched_idx").on(table.matchedInvoiceId),
]);

export const insertUnmatchedPaymentSchema = createInsertSchema(unmatchedPayments).omit({
  id: true,
  createdAt: true,
});
export type InsertUnmatchedPayment = z.infer<typeof insertUnmatchedPaymentSchema>;
export type UnmatchedPayment = typeof unmatchedPayments.$inferSelect;

// =====================================================================
// accounting_connectors — admins valg av eksternt regnskapssystem.
// `config` inneholder konnektor-spesifikke felter (bruker-ID, API-token,
// org-ID, etc). Hemmeligheter krypteres via plattformens secret-API
// før de skrives. Task #228.
// =====================================================================
export const accountingConnectors = pgTable("accounting_connectors", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  connectorId: text("connector_id").notNull(),       // 'csv' | 'sie4' | 'tripletex' | ...
  displayName: text("display_name").notNull(),
  config: jsonb("config").notNull().default(sql`'{}'::jsonb`),
  isActive: boolean("is_active").notNull().default(true),
  isDefault: boolean("is_default").notNull().default(false),
  autoExportOnClose: boolean("auto_export_on_close").notNull().default(false),
  lastTestAt: timestamp("last_test_at"),
  lastTestOk: boolean("last_test_ok"),
  lastTestMessage: text("last_test_message"),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("accounting_connectors_active_idx").on(table.isActive),
  index("accounting_connectors_connector_id_idx").on(table.connectorId),
]);

export const insertAccountingConnectorSchema = createInsertSchema(accountingConnectors).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  lastTestAt: true,
  lastTestOk: true,
  lastTestMessage: true,
});
export type InsertAccountingConnector = z.infer<typeof insertAccountingConnectorSchema>;
export type AccountingConnector = typeof accountingConnectors.$inferSelect;

// =====================================================================
// accounting_exports — audit-trail. Hver eksport (CSV/PDF/SAF-T eller
// push til eksternt regnskapssystem) logges her med hash av payload,
// antall bilag, ekstern referanse-ID og status. Brukes for sporbarhet
// og duplikatsjekk. Task #228.
// =====================================================================
export const accountingExports = pgTable("accounting_exports", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  // 'restkontroll' | 'aldersfordeling' | 'mva-grunnlag' | 'salgsjournal'
  // | 'kundespesifikasjon' | 'periodeavslutning' | 'saf-t' | 'connector-push'
  kind: text("kind").notNull(),
  // 'pdf' | 'csv' | 'xml' | 'json' | 'api'
  format: text("format").notNull(),
  // periode-spec: 'YYYY-MM' for måned, 'YYYY-Q1' for kvartal, 'asof:YYYY-MM-DD' for snapshot
  periodSpec: text("period_spec"),
  // null hvis det er en lokal nedlasting (PDF/CSV); satt hvis pushet til konnektor
  connectorId: text("connector_id"),
  connectorRowId: varchar("connector_row_id"),
  voucherCount: integer("voucher_count").default(0),
  payloadHash: text("payload_hash"),                 // sha256 hex
  payloadSize: integer("payload_size"),              // bytes
  storagePath: text("storage_path"),                 // /.private/accounting/exports/<id>.<ext>
  externalRef: text("external_ref"),                 // ID returnert fra ekstern API
  status: text("status").notNull().default("success"), // 'success' | 'failed' | 'partial' | 'pending'
  errorMessage: text("error_message"),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("accounting_exports_kind_idx").on(table.kind),
  index("accounting_exports_period_idx").on(table.periodSpec),
  index("accounting_exports_connector_idx").on(table.connectorId),
  index("accounting_exports_status_idx").on(table.status),
  index("accounting_exports_hash_idx").on(table.payloadHash),
  index("accounting_exports_created_idx").on(table.createdAt),
]);

export const insertAccountingExportSchema = createInsertSchema(accountingExports).omit({
  id: true,
  createdAt: true,
});
export type InsertAccountingExport = z.infer<typeof insertAccountingExportSchema>;
export type AccountingExport = typeof accountingExports.$inferSelect;

// =====================================================================
// connector_customer_links — toveis kunde-mapping (Task #455).
// Én rad per kunde + konnektor med eksternt ID. Brukes både ved push
// (vi vet hvilket eksternt ID som tilhører kunden) og pull (vi unngår
// duplikater når Tripletex/Fiken pusher tilbake til oss).
// =====================================================================
export const connectorCustomerLinks = pgTable("connector_customer_links", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  connectorRowId: varchar("connector_row_id").notNull(),
  customerId: varchar("customer_id").notNull(),
  externalId: text("external_id").notNull(),
  // 'to_remote' = sist pushet av oss; 'from_remote' = sist pullet inn.
  lastSyncDirection: text("last_sync_direction").notNull().default("to_remote"),
  lastSyncAt: timestamp("last_sync_at").defaultNow().notNull(),
  // Snapshot av siste payload — brukes for konflikt-deteksjon (siste-vinner).
  payload: jsonb("payload").default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("connector_customer_links_uq").on(table.connectorRowId, table.customerId),
  uniqueIndex("connector_customer_links_external_uq").on(table.connectorRowId, table.externalId),
  index("connector_customer_links_customer_idx").on(table.customerId),
]);

export const insertConnectorCustomerLinkSchema = createInsertSchema(connectorCustomerLinks).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertConnectorCustomerLink = z.infer<typeof insertConnectorCustomerLinkSchema>;
export type ConnectorCustomerLink = typeof connectorCustomerLinks.$inferSelect;

// =====================================================================
// connector_period_locks — admin-trigger for å lukke en regnskaps-
// periode i eksternt system (Tripletex `accountingPeriod/{id}/close`).
// Audit-rad per (connector, periode). Task #455.
// =====================================================================
export const connectorPeriodLocks = pgTable("connector_period_locks", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  connectorRowId: varchar("connector_row_id").notNull(),
  period: text("period").notNull(),                   // 'YYYY-MM'
  status: text("status").notNull().default("pending"), // pending|closed|already_closed|failed
  externalRef: text("external_ref"),
  message: text("message"),
  errorMessage: text("error_message"),
  requestedBy: text("requested_by"),
  requestedAt: timestamp("requested_at").defaultNow().notNull(),
  completedAt: timestamp("completed_at"),
}, (table) => [
  uniqueIndex("connector_period_locks_uq").on(table.connectorRowId, table.period),
  index("connector_period_locks_status_idx").on(table.status),
]);

export const insertConnectorPeriodLockSchema = createInsertSchema(connectorPeriodLocks).omit({
  id: true,
  requestedAt: true,
});
export type InsertConnectorPeriodLock = z.infer<typeof insertConnectorPeriodLockSchema>;
export type ConnectorPeriodLock = typeof connectorPeriodLocks.$inferSelect;

// =====================================================================
// connector_payment_pulls — audit per pull-jobb (manuell trigger eller
// scheduler). Brukes både for sporbarhet og som cursor for neste pull.
// Task #455.
// =====================================================================
export const connectorPaymentPulls = pgTable("connector_payment_pulls", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  connectorRowId: varchar("connector_row_id").notNull(),
  since: date("since").notNull(),
  until: date("until"),
  fetchedCount: integer("fetched_count").default(0),
  matchedCount: integer("matched_count").default(0),
  bankImportId: varchar("bank_import_id"),            // referanse til opprettet bank_imports-rad
  status: text("status").notNull().default("running"), // running|success|failed
  errorMessage: text("error_message"),
  triggeredBy: text("triggered_by").default("system"), // 'system' | admin-username
  startedAt: timestamp("started_at").defaultNow().notNull(),
  completedAt: timestamp("completed_at"),
}, (table) => [
  index("connector_payment_pulls_connector_idx").on(table.connectorRowId),
  index("connector_payment_pulls_status_idx").on(table.status),
  index("connector_payment_pulls_started_idx").on(table.startedAt),
]);

export const insertConnectorPaymentPullSchema = createInsertSchema(connectorPaymentPulls).omit({
  id: true,
  startedAt: true,
});
export type InsertConnectorPaymentPull = z.infer<typeof insertConnectorPaymentPullSchema>;
export type ConnectorPaymentPull = typeof connectorPaymentPulls.$inferSelect;

// =====================================================================
// connector_invoice_vouchers — eksplisitt mapping mellom lokal faktura
// og ekstern voucher-/bilags-ID i regnskapssystemet. Settes når en
// per-faktura push (eller manuell mapping fra admin) lykkes, og brukes
// av PDF-attach-flyten for å hekte vedlegget på riktig bilag i stedet
// for siste periode-push. Task #455.
// =====================================================================
export const connectorInvoiceVouchers = pgTable("connector_invoice_vouchers", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  connectorRowId: varchar("connector_row_id").notNull(),
  invoiceId: varchar("invoice_id").notNull(),
  externalVoucherRef: text("external_voucher_ref").notNull(),
  source: text("source").notNull().default("push"), // 'push' | 'manual' | 'import'
  createdBy: text("created_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("connector_invoice_vouchers_uq").on(table.connectorRowId, table.invoiceId),
  index("connector_invoice_vouchers_invoice_idx").on(table.invoiceId),
]);

export const insertConnectorInvoiceVoucherSchema = createInsertSchema(connectorInvoiceVouchers).omit({
  id: true,
  createdAt: true,
});
export type InsertConnectorInvoiceVoucher = z.infer<typeof insertConnectorInvoiceVoucherSchema>;
export type ConnectorInvoiceVoucher = typeof connectorInvoiceVouchers.$inferSelect;

// =====================================================================
// accounting_sync_log — generell idempotens-logg for ekstern push.
// (kind, ref) er unik per connector; lagrer ekstern ID + tidsstempel
// slik at retry av samme push aldri dobbel-bokfører i regnskaps-systemet.
// Brukes av Tripletex-konnektoren (Task #2376) for voucher / customer /
// attachment / period-close, og er åpen for andre konnektorer.
// =====================================================================
export const accountingSyncLog = pgTable("accounting_sync_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  connectorRowId: varchar("connector_row_id").notNull(),
  kind: text("kind").notNull(),                     // 'voucher' | 'customer' | 'attachment' | 'period_close' | 'payments_pull'
  ref: text("ref").notNull(),                       // lokal nøkkel (voucherNumber, customerId, invoiceId, periodSpec)
  externalId: text("external_id"),                  // ID fra Tripletex
  syncedAt: timestamp("synced_at").defaultNow().notNull(),
  status: text("status").notNull().default("ok"),   // 'ok' | 'failed'
  errorMessage: text("error_message"),
  payload: jsonb("payload"),                        // request- eller response-shape, debug
}, (table) => [
  uniqueIndex("accounting_sync_log_uq").on(table.connectorRowId, table.kind, table.ref),
  index("accounting_sync_log_kind_idx").on(table.connectorRowId, table.kind, table.syncedAt),
]);

export type AccountingSyncLogRow = typeof accountingSyncLog.$inferSelect;
