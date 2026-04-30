// Daglig konnektor-synk: kjør betalings-pull og kunde-pull for alle
// installerte konnektorer som har `autoSync=true` i config.
// Task #455. Trigges fra `runDailyTasks` i scheduler/index.ts.

import { db } from "../db";
import { eq, and } from "drizzle-orm";
import { accountingConnectors } from "@shared/schema";
import { pullPaymentsFromConnector } from "../services/accounting/payment-pull";
import { pullCustomersFromConnector, pushCustomersToConnector } from "../services/accounting/customer-sync";
import { logger } from "../logger";

const TAG = "AccountingSyncJob";

export interface ConnectorSyncSummary {
  connectorRowId: string;
  connectorId: string;
  paymentsPulled: number;
  paymentsMatched: number;
  customersPulled: number;
  customersPushed: number;
  errors: string[];
}

export async function processAccountingConnectorSync(): Promise<ConnectorSyncSummary[]> {
  const rows = await db
    .select()
    .from(accountingConnectors)
    .where(eq(accountingConnectors.isActive, true));

  const summaries: ConnectorSyncSummary[] = [];

  for (const row of rows) {
    const cfg = (row.config as Record<string, unknown>) ?? {};
    if (cfg.autoSync !== true) continue;

    const summary: ConnectorSyncSummary = {
      connectorRowId: row.id,
      connectorId: row.connectorId,
      paymentsPulled: 0,
      paymentsMatched: 0,
      customersPulled: 0,
      customersPushed: 0,
      errors: [],
    };

    if (cfg.autoSyncPayments !== false) {
      try {
        const r = await pullPaymentsFromConnector({ connectorRowId: row.id, triggeredBy: "scheduler" });
        summary.paymentsPulled = r.fetched;
        summary.paymentsMatched = r.matched;
      } catch (err) {
        summary.errors.push(`payments: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    if (cfg.autoSyncCustomers !== false) {
      try {
        const r = await pullCustomersFromConnector({ connectorRowId: row.id, triggeredBy: "scheduler" });
        summary.customersPulled = r.created + r.updated + r.linkedExisting;
      } catch (err) {
        summary.errors.push(`customers-pull: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    if (cfg.autoPushCustomers === true) {
      try {
        const r = await pushCustomersToConnector({ connectorRowId: row.id, triggeredBy: "scheduler" });
        summary.customersPushed = r.created + r.updated;
      } catch (err) {
        summary.errors.push(`customers-push: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    summaries.push(summary);
  }

  if (summaries.length > 0) {
    logger.info(TAG, `Accounting connector sync ferdig for ${summaries.length} konnektorer`);
  }
  return summaries;
}
