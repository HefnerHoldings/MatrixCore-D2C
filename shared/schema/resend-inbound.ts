// Task #2981 — Resend inbound e-post pipeline.
//
// Lagrer rådata fra Resend inbound-webhook for PM-agentens e-post-signal.
// Tabellen fungerer som staging-area: webhook-handleren skriver hit, og
// email-signal-adapteren leser herfra for AI-klassifisering og oppgave-
// oppretting. tenant_id er nullable — inbound mail uten kjent tenant bindes
// til default-tenant av signal-adapteren ved oppgave-opprettelse.

import { sql } from "drizzle-orm";
import { pgTable, varchar, timestamp, jsonb, index, text } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const resendInboundEmails = pgTable(
  "resend_inbound_emails",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: varchar("tenant_id"),
    fromAddress: text("from_address"),
    toAddress: text("to_address"),
    subject: text("subject"),
    payload: jsonb("payload").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("resend_inbound_emails_tenant_id_idx").on(t.tenantId),
    index("resend_inbound_emails_created_at_idx").on(t.createdAt),
  ],
);

export const insertResendInboundEmailSchema = createInsertSchema(resendInboundEmails).omit({
  id: true,
  createdAt: true,
});
export type InsertResendInboundEmail = z.infer<typeof insertResendInboundEmailSchema>;
export type ResendInboundEmail = typeof resendInboundEmails.$inferSelect;
