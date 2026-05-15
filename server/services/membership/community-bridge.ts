// Community-bridge — Task #2299.
// Brokopling mot Discord/Slack/Discourse for å tildele/fjerne roller
// basert på medlemskaps-tier. Selve API-kallene mot Discord/Slack er
// stub'et bak en provider-interface — ekte token-håndtering kommer i
// oppfølger med integrations-skill (Slack-connector, Discord-bot).
//
// Bruks-mønster:
//   - Når memberships.tierId endres → kall syncMembershipRoles().
//   - Brokoblingen leser community_links og kaller riktig provider-adapter.

import * as membershipStore from "../../storage/membership";
import { resolveEntitlements } from "./entitlements";

export type ProviderRoleAdapter = {
  // Tildeler/oppdaterer roller for en bruker. Implementasjoner skal
  // være idempotente — kall med samme roleSet flere ganger = no-op.
  syncRoles(args: {
    externalUserId: string;
    desiredRoles: string[];
  }): Promise<{ ok: boolean; assignedRoles: string[]; error?: string }>;
};

// Stub-adapter — logger forespørselen, returnerer desiredRoles uendret.
// Brukes i dev/test og som fallback hvis ekte adapter ikke er konfigurert.
export class StubRoleAdapter implements ProviderRoleAdapter {
  constructor(private label: string) {}
  async syncRoles(args: { externalUserId: string; desiredRoles: string[] }) {
    // eslint-disable-next-line no-console
    console.info(`[community-bridge:${this.label}] sync ${args.externalUserId} → [${args.desiredRoles.join(", ")}]`);
    return { ok: true, assignedRoles: args.desiredRoles };
  }
}

const adapters: Record<string, ProviderRoleAdapter> = {
  discord: new StubRoleAdapter("discord"),
  slack: new StubRoleAdapter("slack"),
  discourse: new StubRoleAdapter("discourse"),
};

export function registerProviderAdapter(provider: string, adapter: ProviderRoleAdapter): void {
  adapters[provider] = adapter;
}

export function getProviderAdapter(provider: string): ProviderRoleAdapter | null {
  return adapters[provider] ?? null;
}

// Beregner ønsket rolle-sett basert på tier. Konvensjon:
//   - "member"  alle aktive medlemmer
//   - "tier:<slug>" tier-spesifikk rolle
// Tenants kan utvide via tier_features (key starts med "community_role:").
export async function computeDesiredRoles(tenantId: string, customerId: string): Promise<string[]> {
  const ent = await resolveEntitlements(tenantId, customerId);
  if (!ent.tierId || !["trialing", "active", "past_due"].includes(ent.status)) return [];
  const roles = new Set<string>(["member"]);
  if (ent.tierSlug) roles.add(`tier:${ent.tierSlug}`);
  for (const [k, v] of Object.entries(ent.features)) {
    if (k.startsWith("community_role:") && v === "true") {
      roles.add(k.slice("community_role:".length));
    }
  }
  return Array.from(roles);
}

// Synker alle koblede community-providere for en kunde. Kalles fra
// route-handlere og scheduler-jobben ved tier-endringer.
export async function syncMembershipRoles(tenantId: string, customerId: string): Promise<{
  synced: Array<{ provider: string; roles: string[] }>;
  skipped: Array<{ provider: string; reason: string }>;
}> {
  const links = await membershipStore.listCommunityLinks(tenantId, customerId);
  const desired = await computeDesiredRoles(tenantId, customerId);
  const synced: Array<{ provider: string; roles: string[] }> = [];
  const skipped: Array<{ provider: string; reason: string }> = [];
  for (const link of links) {
    if (link.status !== "linked") {
      skipped.push({ provider: link.provider, reason: link.status });
      continue;
    }
    const adapter = getProviderAdapter(link.provider);
    if (!adapter) {
      skipped.push({ provider: link.provider, reason: "no_adapter" });
      continue;
    }
    const result = await adapter.syncRoles({ externalUserId: link.externalUserId, desiredRoles: desired });
    if (result.ok) {
      await membershipStore.upsertCommunityLink({
        tenantId,
        customerId,
        provider: link.provider,
        externalUserId: link.externalUserId,
        assignedRoles: result.assignedRoles,
        status: "linked",
      });
      synced.push({ provider: link.provider, roles: result.assignedRoles });
    } else {
      skipped.push({ provider: link.provider, reason: result.error ?? "sync_failed" });
    }
  }
  return { synced, skipped };
}
