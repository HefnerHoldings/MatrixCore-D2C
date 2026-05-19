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

// =====================================================================
// Task #2498 — ekte Discord/Slack adapters (config-driven).
// =====================================================================
// Adapters bygges per-tenant fra `community_bridges.config` slik at en
// admin kan koble til Discord/Slack uten kode-endring. Vi snakker
// HTTP direkte (ingen ekstra SDKs) og holder requests små.
//
// Discord-config:
//   { botToken: string, guildId: string, roleMap?: Record<string,string> }
//   roleMap mapper logisk rolle ("member", "tier:gold") → Discord role-id.
// Slack-config:
//   { botToken: string, teamId?: string, groupMap?: Record<string,string> }
//   groupMap mapper logisk rolle → Slack usergroup-id (S….).
// =====================================================================

// Resolver: gitt en logisk rolle-streng ("member", "tier:gold"), finn
// faktisk provider-id. Først via eksplisitt mapping, ellers ved å lete
// etter en provider-rolle hvis navn matcher logikken (case-insensitive).
function resolveByMapOrName(
  desired: string[],
  mapping: Record<string, string> | undefined,
  providerRoles: Array<{ id: string; name: string }>,
): { assigned: string[]; managedAll: string[] } {
  const map = mapping ?? {};
  const byName = new Map<string, string>();
  for (const r of providerRoles) byName.set(r.name.toLowerCase().trim(), r.id);
  const assigned = new Set<string>();
  for (const role of desired) {
    if (map[role]) { assigned.add(map[role]); continue; }
    const hit = byName.get(role.toLowerCase());
    if (hit) { assigned.add(hit); continue; }
    // tier:gold → "Gold"
    const slug = role.startsWith("tier:") ? role.slice(5) : role;
    const slugHit = byName.get(slug.toLowerCase());
    if (slugHit) assigned.add(slugHit);
  }
  // Sett av alle rolle-ider som BRO-en eier (alt vi har en mapping/navn
  // for) — brukes for å vite hva vi kan trygt fjerne ved revocation.
  const managedAll = new Set<string>(Object.values(map));
  for (const r of providerRoles) {
    const lower = r.name.toLowerCase();
    if (lower === "member" || lower.startsWith("tier:") || /^(gold|silver|bronze|premium|vip|basic)$/.test(lower)) {
      managedAll.add(r.id);
    }
  }
  return { assigned: Array.from(assigned), managedAll: Array.from(managedAll) };
}

class DiscordRoleAdapter implements ProviderRoleAdapter {
  constructor(private cfg: { botToken: string; guildId: string; roleMap?: Record<string, string> }) {}
  async syncRoles(args: { externalUserId: string; desiredRoles: string[] }) {
    if (!this.cfg.botToken || !this.cfg.guildId) {
      return { ok: false, assignedRoles: [], error: "missing_discord_config" };
    }
    const memberUrl = `https://discord.com/api/v10/guilds/${encodeURIComponent(this.cfg.guildId)}/members/${encodeURIComponent(args.externalUserId)}`;
    try {
      // Hent guild-roller for navne-resolusjon.
      const rolesRes = await fetch(`https://discord.com/api/v10/guilds/${encodeURIComponent(this.cfg.guildId)}/roles`, {
        headers: { Authorization: `Bot ${this.cfg.botToken}` },
      });
      const guildRoles: Array<{ id: string; name: string }> = rolesRes.ok ? await rolesRes.json() : [];
      const { assigned, managedAll } = resolveByMapOrName(args.desiredRoles, this.cfg.roleMap, guildRoles);

      const memberRes = await fetch(memberUrl, {
        headers: { Authorization: `Bot ${this.cfg.botToken}` },
      });
      if (!memberRes.ok) return { ok: false, assignedRoles: [], error: `discord_member_${memberRes.status}` };
      const member = (await memberRes.json()) as { roles?: string[] };
      const managed = new Set<string>(managedAll);
      // Behold alle roller utenfor vårt management-domene (custom server-roles)
      const keptForeign = (member.roles ?? []).filter((r) => !managed.has(r));
      const nextRoles = Array.from(new Set([...keptForeign, ...assigned]));
      const patchRes = await fetch(memberUrl, {
        method: "PATCH",
        headers: { Authorization: `Bot ${this.cfg.botToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ roles: nextRoles }),
      });
      if (!patchRes.ok) return { ok: false, assignedRoles: [], error: `discord_patch_${patchRes.status}` };
      return { ok: true, assignedRoles: assigned };
    } catch (err) {
      return { ok: false, assignedRoles: [], error: `discord_exception:${String(err)}` };
    }
  }
}

class SlackRoleAdapter implements ProviderRoleAdapter {
  constructor(private cfg: { botToken: string; groupMap?: Record<string, string> }) {}
  async syncRoles(args: { externalUserId: string; desiredRoles: string[] }) {
    if (!this.cfg.botToken) return { ok: false, assignedRoles: [], error: "missing_slack_token" };
    try {
      // Hent alle usergroups for å støtte navn-basert resolusjon + revocation.
      const listAllRes = await fetch("https://slack.com/api/usergroups.list", {
        headers: { Authorization: `Bearer ${this.cfg.botToken}` },
      });
      const listAllJson = (await listAllRes.json()) as { ok?: boolean; usergroups?: Array<{ id: string; handle: string; name: string }> };
      if (!listAllJson.ok) return { ok: false, assignedRoles: [], error: "slack_usergroups_list_failed" };
      const groupRoles = (listAllJson.usergroups ?? []).map((g) => ({ id: g.id, name: g.handle || g.name }));
      const { assigned: desiredGroups, managedAll } = resolveByMapOrName(args.desiredRoles, this.cfg.groupMap, groupRoles);
      const desiredSet = new Set(desiredGroups);
      const managedSet = new Set(managedAll);

      const finalAssigned: string[] = [];
      // For HVER managed gruppe: hvis ønsket → sørg for medlemskap;
      // hvis IKKE ønsket → fjern brukeren (revocation).
      for (const groupId of managedSet) {
        const listRes = await fetch(`https://slack.com/api/usergroups.users.list?usergroup=${encodeURIComponent(groupId)}`, {
          headers: { Authorization: `Bearer ${this.cfg.botToken}` },
        });
        const listJson = (await listRes.json()) as { ok?: boolean; users?: string[] };
        if (!listJson.ok) continue;
        const current = new Set(listJson.users ?? []);
        const isMember = current.has(args.externalUserId);
        const shouldBeMember = desiredSet.has(groupId);
        if (shouldBeMember && isMember) { finalAssigned.push(groupId); continue; }
        if (shouldBeMember && !isMember) current.add(args.externalUserId);
        else if (!shouldBeMember && isMember) current.delete(args.externalUserId);
        else continue;
        // Slack krever minst én bruker — hvis vi tømmer gruppa, hopp over.
        if (current.size === 0) continue;
        const updRes = await fetch("https://slack.com/api/usergroups.users.update", {
          method: "POST",
          headers: { Authorization: `Bearer ${this.cfg.botToken}`, "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ usergroup: groupId, users: Array.from(current).join(",") }).toString(),
        });
        const updJson = (await updRes.json()) as { ok?: boolean };
        if (updJson.ok && shouldBeMember) finalAssigned.push(groupId);
      }
      return { ok: true, assignedRoles: finalAssigned };
    } catch (err) {
      return { ok: false, assignedRoles: [], error: `slack_exception:${String(err)}` };
    }
  }
}

function buildAdapterFromBridge(provider: string, config: Record<string, unknown>): ProviderRoleAdapter | null {
  if (provider === "discord") {
    const botToken = String(config.botToken ?? "");
    const guildId = String(config.guildId ?? "");
    const roleMap = (config.roleMap as Record<string, string> | undefined) ?? undefined;
    if (!botToken || !guildId) return null;
    return new DiscordRoleAdapter({ botToken, guildId, roleMap });
  }
  if (provider === "slack") {
    const botToken = String(config.botToken ?? "");
    const groupMap = (config.groupMap as Record<string, string> | undefined) ?? undefined;
    if (!botToken) return null;
    return new SlackRoleAdapter({ botToken, groupMap });
  }
  // Discourse-rolle-sync håndteres typisk via SSO-payload, ikke API-call.
  return null;
}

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
  // Task #2323 — past_due regnes IKKE som community-entitlet. Når
  // betalingen feiler skal Discord/Slack-tilgang ryddes umiddelbart;
  // tilgangen kan komme tilbake når kunden betaler og status flippes
  // til active igjen. Trialing beholder tilgang inntil trial_ends_at.
  if (!ent.tierId || !["trialing", "active"].includes(ent.status)) return [];
  const roles = new Set<string>(["member"]);
  if (ent.tierSlug) roles.add(`tier:${ent.tierSlug}`);
  for (const [k, v] of Object.entries(ent.features)) {
    if (k.startsWith("community_role:") && v === "true") {
      roles.add(k.slice("community_role:".length));
    }
  }
  return Array.from(roles);
}

// Task #2323 — eksplisitt revocation av én provider-link, uavhengig av
// link-status. Brukes av disconnect-flyten i storefront slik at vi får
// ryddet roller på Discord/Slack FØR vi setter status='revoked' (etter
// at link er revoked vil syncMembershipRoles hoppe over den).
export async function revokeProviderLink(args: {
  tenantId: string;
  provider: string;
  externalUserId: string;
}): Promise<{ ok: boolean; error?: string }> {
  let adapter = getProviderAdapter(args.provider);
  const bridge = await membershipStore.getCommunityBridge(args.tenantId, args.provider);
  if (bridge && bridge.status !== "disabled") {
    const built = buildAdapterFromBridge(args.provider, (bridge.config ?? {}) as Record<string, unknown>);
    if (built) adapter = built;
  }
  if (!adapter) return { ok: false, error: "no_adapter" };
  const result = await adapter.syncRoles({
    externalUserId: args.externalUserId,
    desiredRoles: [],
  });
  return { ok: result.ok, error: result.error };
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
    let adapter = getProviderAdapter(link.provider);
    // Hvis ingen adapter er global-registrert (eller bare stub), bygg
    // en ekte fra tenant-spesifikk community_bridges.config.
    const bridge = await membershipStore.getCommunityBridge(tenantId, link.provider);
    if (bridge && bridge.status !== "disabled") {
      const built = buildAdapterFromBridge(link.provider, (bridge.config ?? {}) as Record<string, unknown>);
      if (built) adapter = built;
    }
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
