// Konnektor-registry. Hver konnektor registrerer seg ved import.
// Frontend henter listen via `GET /api/admin/accounting/connectors/available`.
// Push-jobber slår opp `id` -> implementasjon her.

import type { AccountingConnectorImpl } from "./types";
import { csvFallbackConnector } from "./csv-fallback";
import { sie4Connector } from "./sie4";
import { tripletexConnector } from "./tripletex";
import { fikenConnector } from "./fiken";
import { powerofficeConnector, vismaConnector, contaConnector } from "./stubs";

const REGISTRY = new Map<string, AccountingConnectorImpl>();

function register(c: AccountingConnectorImpl) {
  REGISTRY.set(c.id, c);
}

register(csvFallbackConnector);
register(sie4Connector);
register(tripletexConnector);
register(fikenConnector);
register(powerofficeConnector);
register(vismaConnector);
register(contaConnector);

export function getConnector(id: string): AccountingConnectorImpl | null {
  return REGISTRY.get(id) ?? null;
}

export function listAvailableConnectors(): Array<{
  id: string;
  displayName: string;
  description: string;
  supportsTest: boolean;
  isStub: boolean;
  requiredConfigFields: AccountingConnectorImpl["requiredConfigFields"];
}> {
  return Array.from(REGISTRY.values()).map((c) => ({
    id: c.id,
    displayName: c.displayName,
    description: c.description,
    supportsTest: c.supportsTest,
    isStub: c.isStub === true,
    requiredConfigFields: c.requiredConfigFields,
  }));
}

export const DEFAULT_CONNECTOR_ID = "csv";
