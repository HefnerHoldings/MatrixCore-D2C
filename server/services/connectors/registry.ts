// Task #481 — Connector-registry. In-process register av alle
// BaseConnector-implementasjoner. Connectors registrerer seg ved boot
// (se `boot.ts`).

import type { BaseConnector, ConnectorKind } from "./base-connector";

const REGISTRY = new Map<string, BaseConnector>();

function key(kind: ConnectorKind, provider: string): string {
  return `${kind}:${provider}`;
}

export function registerConnector(connector: BaseConnector): void {
  REGISTRY.set(key(connector.kind, connector.provider), connector);
}

export function getConnector(kind: ConnectorKind, provider: string): BaseConnector | null {
  return REGISTRY.get(key(kind, provider)) ?? null;
}

export function listConnectors(filter?: { kind?: ConnectorKind }): BaseConnector[] {
  const all = Array.from(REGISTRY.values());
  if (!filter?.kind) return all;
  return all.filter((c) => c.kind === filter.kind);
}

export function listConnectorMetadata(filter?: { kind?: ConnectorKind }): Array<{
  kind: ConnectorKind;
  provider: string;
  displayName: string;
  description: string;
  category?: string;
  supportsWebhooks: boolean;
  supportsTest: boolean;
  requiredConfigFields: BaseConnector["requiredConfigFields"];
}> {
  return listConnectors(filter).map((c) => ({
    kind: c.kind,
    provider: c.provider,
    displayName: c.displayName,
    description: c.description,
    category: c.category,
    supportsWebhooks: c.supportsWebhooks,
    supportsTest: c.supportsTest,
    requiredConfigFields: c.requiredConfigFields,
  }));
}

export function clearRegistryForTests(): void {
  REGISTRY.clear();
}
