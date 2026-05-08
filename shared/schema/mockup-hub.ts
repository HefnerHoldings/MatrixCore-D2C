// Persistent storage for the mockup-sandbox hub data (notes, refund
// comments, article drafts). Tidligere lå dette som en JSON-fil under
// `node_modules/.cache/mockup-hub/state.json` på dev-serveren, men den
// forsvant ved `npm install`, deploy og horisontal skalering. Nå holder
// vi tilstanden i Postgres slik at den overlever omstart og kan deles
// mellom flere server-instanser.
import { sql } from "drizzle-orm";
import { jsonb, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";

export const mockupHubRecords = pgTable(
  "mockup_hub_records",
  {
    resource: text("resource").notNull(),
    recordId: text("record_id").notNull(),
    payload: jsonb("payload").notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.resource, t.recordId] })],
);

export type MockupHubRecord = typeof mockupHubRecords.$inferSelect;
export type InsertMockupHubRecord = typeof mockupHubRecords.$inferInsert;

// Rå SQL-string slik at både Drizzle (`db.execute(sql.raw(...))`) og hub-api-
// pluginen (som bruker `pg` direkte uten drizzle) kan dele én og samme DDL.
export const MOCKUP_HUB_TABLE_DDL_SQL = `
  CREATE TABLE IF NOT EXISTS mockup_hub_records (
    resource text NOT NULL,
    record_id text NOT NULL,
    payload jsonb NOT NULL,
    updated_at timestamp NOT NULL DEFAULT NOW(),
    PRIMARY KEY (resource, record_id)
  );
`;

export const MOCKUP_HUB_TABLE_DDL = sql.raw(MOCKUP_HUB_TABLE_DDL_SQL);
