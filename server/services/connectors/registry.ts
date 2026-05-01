// Task #481 — Connector-registry. In-process register av alle
// BaseConnector-implementasjoner. Connectors registrerer seg ved boot
// (se `boot.ts`).

import type { BaseConnector, ConnectorAction, ConnectorKind } from "./base-connector";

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

/**
 * Task #484 — flat liste av alle action-noder fra alle registrerte
 * connectors. Workflow-builderen viser denne listen i node-bibliotek-
 * sidepanelet.
 */
export interface ConnectorActionDescriptor {
  connectorKind: ConnectorKind;
  connectorProvider: string;
  connectorDisplayName: string;
  action: ConnectorAction;
}

export function listConnectorActions(): ConnectorActionDescriptor[] {
  const out: ConnectorActionDescriptor[] = [];
  for (const c of REGISTRY.values()) {
    if (!c.actions || c.actions.length === 0) continue;
    for (const action of c.actions) {
      out.push({
        connectorKind: c.kind,
        connectorProvider: c.provider,
        connectorDisplayName: c.displayName,
        action,
      });
    }
  }
  return out;
}

export function getConnectorAction(
  kind: ConnectorKind,
  provider: string,
  actionKey: string,
): ConnectorAction | null {
  const c = getConnector(kind, provider);
  if (!c?.actions) return null;
  return c.actions.find((a) => a.key === actionKey) ?? null;
}
