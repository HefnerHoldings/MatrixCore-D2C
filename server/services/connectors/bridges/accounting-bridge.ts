// Task #481 — Accounting-bro. Wrapper eksisterende AccountingConnectorImpl-er
// (`server/services/accounting/connectors/registry.ts`) som BaseConnector
// så de dukker opp i Integrasjoner-panelet uten kodeendring i kjernen.
//
// Vi bytter ikke ut den eksisterende registry-en — push-jobber og
// admin-accounting-API-en bruker fortsatt sin egen `getConnector(id)`. Dette
// er bare en presentasjons- og lifecycle-bro.

import type {
  BaseConnector,
  ConnectorConfigField,
  ConnectorContext,
  ConnectorTestResult,
} from "../base-connector";
import { listAvailableConnectors, getConnector as getAccountingConnector } from "../../accounting/connectors/registry";
import type { ConnectorConfigField as AccountingField } from "../../accounting/connectors/types";
import { registerConnector } from "../registry";
import { getSecrets } from "../secret-store";

const SECRET_FIELD_KEYS = new Set(["password", "token", "api_key", "apiKey", "secret", "client_secret", "consumer_token", "employee_token"]);

function fieldToBaseField(f: AccountingField): ConnectorConfigField {
  // Felter som er semantisk "secret" markeres så Integrasjoner-UI lagrer dem
  // i SecretStore. Vi gjenkjenner via type=password eller velkjent navn.
  const isSecret = f.type === "password" || SECRET_FIELD_KEYS.has(f.key);
  return {
    key: f.key,
    label: f.label,
    type: isSecret ? "secret" : (f.type === "boolean" ? "boolean" : f.type === "select" ? "select" : f.type === "json" ? "json" : "text"),
    required: f.required,
    helpText: f.helpText,
    options: f.options,
    isSecret,
  };
}

function buildAccountingConnector(impl: ReturnType<typeof listAvailableConnectors>[number]): BaseConnector {
  const fields = impl.requiredConfigFields.map(fieldToBaseField);
  return {
    kind: "accounting",
    provider: impl.id,
    displayName: impl.displayName,
    description: impl.description,
    category: "Regnskap",
    requiredConfigFields: fields,
    supportsWebhooks: false,
    supportsTest: impl.supportsTest,
    async testConnection(ctx: ConnectorContext): Promise<ConnectorTestResult> {
      const real = getAccountingConnector(impl.id);
      if (!real) return { ok: false, message: `Ukjent regnskaps-connector: ${impl.id}` };
      // Slå sammen klartekst-secrets med config så testConnection får alt på ett sted.
      // Task #488: les SecretStore som primær kilde, men fall tilbake til
      // `ctx.config[key]` (klartekst-feltet i legacy-rader som ennå ikke
      // er migrert). `{ ...ctx.config, ...secrets }` gir oss akkurat det:
      // SecretStore overstyrer, men en config-verdi er fallback når
      // SecretStore er tom for nøkkelen.
      const secretKeys = fields.filter((f) => f.isSecret).map((f) => f.key);
      const secrets = await getSecrets(ctx.connectorId, secretKeys);
      const merged = { ...ctx.config, ...secrets };
      const res = await real.testConnection({
        config: merged,
        connectorRowId: ctx.connectorId,
        createdBy: null,
      });
      return { ok: res.ok, message: res.message, details: res.details };
    },
  };
}

/** Registrer alle accounting-connectors i base-registry-en. Idempotent. */
export function registerAccountingBridges(): void {
  for (const impl of listAvailableConnectors()) {
    registerConnector(buildAccountingConnector(impl));
  }
}
