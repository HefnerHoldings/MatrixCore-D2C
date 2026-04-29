// Regnskap — Task #223 (T2). NS 4102-kontoplan, doble bokførings-rader,
// periode-låsing, bank-import. Se `docs/architecture/06-accounting.md`.

import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, integer, bigint, index, uniqueIndex, jsonb, date } from "drizzle-orm/pg-core";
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
