// Task #2241 — Ekte status for regnskap-konnektor.
// Returnerer reell status fra DB i stedet for hardkodet `connected: true`:
//   - `connected` = finnes det en aktiv `accounting_connectors`-rad?
//   - `lastSync` = nyeste vellykkede sync på tvers av:
//       * `connector_payment_pulls.status='success'` (completedAt)
//       * `accounting_exports.kind='connector-push' AND status='success'` (createdAt)
//       * fallback: `accounting_connectors.last_test_at` hvis lastTestOk
//   - `lastError` = nyeste feilede pull/push, eller siste mislykkede test
// Brukes av admin-UI for å vise om regnskap faktisk er koblet opp.

import { and, desc, eq } from "drizzle-orm";
import { db } from "../../db";
import {
  accountingConnectors,
  accountingExports,
  connectorPaymentPulls,
} from "@shared/schema/accounting";

export type AccountingStatusSyncKind = "payment-pull" | "connector-push" | "test";

export interface AccountingStatusError {
  at: string;
  message: string;
  kind: AccountingStatusSyncKind;
}

export interface AccountingStatus {
  connected: boolean;
  connector: {
    id: string;
    connectorId: string;
    displayName: string;
    isDefault: boolean;
  } | null;
  lastSync: string | null;
  lastSyncKind: AccountingStatusSyncKind | null;
  lastError: AccountingStatusError | null;
}

function pickLater(
  a: { at: Date; kind: AccountingStatusSyncKind } | null,
  b: { at: Date; kind: AccountingStatusSyncKind } | null,
): { at: Date; kind: AccountingStatusSyncKind } | null {
  if (!a) return b;
  if (!b) return a;
  return a.at.getTime() >= b.at.getTime() ? a : b;
}

export async function getAccountingStatus(): Promise<AccountingStatus> {
  const [active] = await db
    .select()
    .from(accountingConnectors)
    .where(eq(accountingConnectors.isActive, true))
    .orderBy(desc(accountingConnectors.isDefault), desc(accountingConnectors.createdAt))
    .limit(1);

  if (!active) {
    return {
      connected: false,
      connector: null,
      lastSync: null,
      lastSyncKind: null,
      lastError: null,
    };
  }

  const [lastPull] = await db
    .select()
    .from(connectorPaymentPulls)
    .where(
      and(
        eq(connectorPaymentPulls.connectorRowId, active.id),
        eq(connectorPaymentPulls.status, "success"),
      ),
    )
    .orderBy(desc(connectorPaymentPulls.completedAt))
    .limit(1);

  const [lastPush] = await db
    .select()
    .from(accountingExports)
    .where(
      and(
        eq(accountingExports.connectorRowId, active.id),
        eq(accountingExports.kind, "connector-push"),
        eq(accountingExports.status, "success"),
      ),
    )
    .orderBy(desc(accountingExports.createdAt))
    .limit(1);

  let latest: { at: Date; kind: AccountingStatusSyncKind } | null = null;
  if (lastPull?.completedAt) {
    latest = pickLater(latest, { at: lastPull.completedAt, kind: "payment-pull" });
  }
  if (lastPush?.createdAt) {
    latest = pickLater(latest, { at: lastPush.createdAt, kind: "connector-push" });
  }
  if (!latest && active.lastTestAt && active.lastTestOk) {
    latest = { at: active.lastTestAt, kind: "test" };
  }

  const [failedPull] = await db
    .select()
    .from(connectorPaymentPulls)
    .where(
      and(
        eq(connectorPaymentPulls.connectorRowId, active.id),
        eq(connectorPaymentPulls.status, "failed"),
      ),
    )
    .orderBy(desc(connectorPaymentPulls.startedAt))
    .limit(1);

  const [failedPush] = await db
    .select()
    .from(accountingExports)
    .where(
      and(
        eq(accountingExports.connectorRowId, active.id),
        eq(accountingExports.kind, "connector-push"),
        eq(accountingExports.status, "failed"),
      ),
    )
    .orderBy(desc(accountingExports.createdAt))
    .limit(1);

  let lastError: AccountingStatusError | null = null;
  const failedPullAt = failedPull?.completedAt ?? failedPull?.startedAt ?? null;
  const failedPushAt = failedPush?.createdAt ?? null;
  if (failedPullAt && (!failedPushAt || failedPullAt.getTime() >= failedPushAt.getTime())) {
    lastError = {
      at: failedPullAt.toISOString(),
      message: failedPull?.errorMessage ?? "Ukjent feil under betalings-pull",
      kind: "payment-pull",
    };
  } else if (failedPushAt) {
    lastError = {
      at: failedPushAt.toISOString(),
      message: failedPush?.errorMessage ?? "Ukjent feil under konnektor-push",
      kind: "connector-push",
    };
  } else if (active.lastTestAt && active.lastTestOk === false) {
    lastError = {
      at: active.lastTestAt.toISOString(),
      message: active.lastTestMessage ?? "Tilkoblings-test feilet",
      kind: "test",
    };
  }

  return {
    connected: true,
    connector: {
      id: active.id,
      connectorId: active.connectorId,
      displayName: active.displayName,
      isDefault: active.isDefault,
    },
    lastSync: latest ? latest.at.toISOString() : null,
    lastSyncKind: latest ? latest.kind : null,
    lastError,
  };
}
