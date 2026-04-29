// Task #225 — IdentityGraphService.
//
// Bygger og spør identitets-grafen: noder per normalisert telefon/
// e-post/adresse/navn, kanter mellom dem per ordre, mutasjons-deteksjon
// mot eksisterende graf. Returnerer score-delta + flag-liste som legges
// oppå basis-fraudScore fra `server/fraud-engine.ts`.
import { db } from "../db";
import { sql, eq, and, inArray } from "drizzle-orm";
import {
  identityNodes,
  identityEdges,
  identityMutationLog,
  phoneBlacklist,
  type IdentityNodeKind,
} from "@shared/schema/checkout";
import { logger } from "../logger";
import {
  normalizePhone,
  normalizeEmail,
  normalizeAddress,
  normalizeFullName,
} from "../checkout/normalize";

// =====================================================================
// Mutasjons-vekter — sentralisert så de kan vises i admin og dokumenteres
// uten å måtte lese gjennom service-koden.
// =====================================================================
export const MUTATION_WEIGHTS = {
  phone_new_address: 25,
  phone_new_email: 15,
  email_reused_diff_phone: 35,
  address_reused_diff_name: 40,
  address_reused_diff_phone_and_name: 60,
  phone_high_velocity: 20,
  email_high_velocity: 25,
  name_collision_with_flagged_node: 50,
  geo_no_delivery_foreign_ip: 20,
  phone_blacklist_hit: 100,
} as const;

export type MutationKind = keyof typeof MUTATION_WEIGHTS;

export interface IdentityGraphInput {
  orderId?: string | null;          // null før ordre er opprettet — for evaluation-only
  customerId?: string | null;
  phone: string;
  email: string;
  firstName: string;
  lastName: string;
  address: string;
  zipCode: string;
  city: string;
  ipCountry?: string | null;
}

export interface IdentityGraphResult {
  scoreDelta: number;
  flags: string[];
  mutations: Array<{
    kind: MutationKind;
    weight: number;
    details: Record<string, unknown>;
  }>;
  nodeIds: Record<IdentityNodeKind, string | null>;
}

interface NodeRow {
  id: string;
  kind: string;
  normalizedValue: string;
}

async function getOrCreateNode(kind: IdentityNodeKind, normalizedValue: string, rawValue: string): Promise<NodeRow | null> {
  if (!normalizedValue) return null;
  const existing = await db
    .select({ id: identityNodes.id, kind: identityNodes.kind, normalizedValue: identityNodes.normalizedValue })
    .from(identityNodes)
    .where(and(eq(identityNodes.kind, kind), eq(identityNodes.normalizedValue, normalizedValue)))
    .limit(1);
  if (existing[0]) {
    // Bump occurrence + lastSeen
    await db
      .update(identityNodes)
      .set({
        occurrenceCount: sql`${identityNodes.occurrenceCount} + 1`,
        lastSeenAt: new Date(),
      })
      .where(eq(identityNodes.id, existing[0].id));
    return existing[0];
  }
  const inserted = await db
    .insert(identityNodes)
    .values({ kind, normalizedValue, rawValue })
    .returning({ id: identityNodes.id, kind: identityNodes.kind, normalizedValue: identityNodes.normalizedValue });
  return inserted[0] ?? null;
}

async function findNodeOnly(kind: IdentityNodeKind, normalizedValue: string): Promise<NodeRow | null> {
  if (!normalizedValue) return null;
  const rows = await db
    .select({ id: identityNodes.id, kind: identityNodes.kind, normalizedValue: identityNodes.normalizedValue })
    .from(identityNodes)
    .where(and(eq(identityNodes.kind, kind), eq(identityNodes.normalizedValue, normalizedValue)))
    .limit(1);
  return rows[0] ?? null;
}

async function getOtherKindsForNode(nodeId: string, otherKind: IdentityNodeKind): Promise<NodeRow[]> {
  // Returner alle noder av `otherKind` som har vært observert i samme
  // ordre/kunde som `nodeId` (via identity_edges).
  const rows = await db.execute(sql`
    SELECT n.id, n.kind, n.normalized_value as "normalizedValue"
    FROM ${identityEdges} e
    JOIN ${identityNodes} n ON (n.id = CASE WHEN e.node_a_id = ${nodeId} THEN e.node_b_id ELSE e.node_a_id END)
    WHERE (e.node_a_id = ${nodeId} OR e.node_b_id = ${nodeId})
      AND n.kind = ${otherKind}
    GROUP BY n.id, n.kind, n.normalized_value
  `);
  return rows.rows as unknown as NodeRow[];
}

async function isPhoneBlacklisted(phone: string): Promise<{ blocked: boolean; reason?: string }> {
  if (!phone) return { blocked: false };
  const rows = await db
    .select()
    .from(phoneBlacklist)
    .where(and(eq(phoneBlacklist.phone, phone), eq(phoneBlacklist.isActive, true)))
    .limit(1);
  if (rows[0]) return { blocked: true, reason: rows[0].reason };
  return { blocked: false };
}

/**
 * Hovedmetoden: registrerer noder + kanter for ordren og scorer mutasjons-
 * signaler mot eksisterende graf. Hvis `orderId` er null: ren evaluering
 * uten å skrive kanter (brukes når vi vil estimere fraudScore før vi vet
 * om vi tør å skrive ordren).
 */
export async function recordOrderAndEvaluate(input: IdentityGraphInput): Promise<IdentityGraphResult> {
  const phoneN = normalizePhone(input.phone);
  const emailN = normalizeEmail(input.email);
  const addrN = normalizeAddress({ address: input.address, zipCode: input.zipCode, city: input.city });
  const nameN = normalizeFullName(input.firstName, input.lastName);

  const flags: string[] = [];
  let scoreDelta = 0;
  const mutations: IdentityGraphResult["mutations"] = [];

  // 1) Blacklist-sjekk — hard +100. Resten av grafen evalueres uansett
  //    så vi får full audit-trail.
  const blacklist = await isPhoneBlacklisted(phoneN);
  if (blacklist.blocked) {
    scoreDelta += MUTATION_WEIGHTS.phone_blacklist_hit;
    flags.push(`Telefon i blacklist (${blacklist.reason ?? "ukjent grunn"})`);
    mutations.push({
      kind: "phone_blacklist_hit",
      weight: MUTATION_WEIGHTS.phone_blacklist_hit,
      details: { phone: phoneN, reason: blacklist.reason },
    });
  }

  // 2) Geo-sjekk: norsk leveranse + utenlandsk IP = +20.
  //    NO-leveranse identifiseres ved at adresse-zipCode er 4-sifret norsk.
  if (input.ipCountry && input.ipCountry !== "NO" && /^\d{4}$/.test(addrN.zipCode)) {
    scoreDelta += MUTATION_WEIGHTS.geo_no_delivery_foreign_ip;
    flags.push(`Norsk leveranse + utenlandsk IP (${input.ipCountry})`);
    mutations.push({
      kind: "geo_no_delivery_foreign_ip",
      weight: MUTATION_WEIGHTS.geo_no_delivery_foreign_ip,
      details: { ipCountry: input.ipCountry, zipCode: addrN.zipCode },
    });
  }

  // 3) Slå opp eksisterende noder (uten å opprette) — behov for å vite
  //    hva som er nytt før vi inkrementer occurrenceCount.
  const [existingPhone, existingEmail, existingAddress, existingName] = await Promise.all([
    findNodeOnly("phone", phoneN),
    findNodeOnly("email", emailN),
    findNodeOnly("address", addrN.combined),
    findNodeOnly("name", nameN),
  ]);

  // 4) phone_new_address / phone_new_email
  if (existingPhone) {
    const knownAddrs = await getOtherKindsForNode(existingPhone.id, "address");
    if (addrN.combined && !knownAddrs.some((a) => a.normalizedValue === addrN.combined)) {
      scoreDelta += MUTATION_WEIGHTS.phone_new_address;
      flags.push("Kjent telefon med ny adresse");
      mutations.push({
        kind: "phone_new_address",
        weight: MUTATION_WEIGHTS.phone_new_address,
        details: { phone: phoneN, knownAddressCount: knownAddrs.length, newAddress: addrN.combined },
      });
    }
    const knownEmails = await getOtherKindsForNode(existingPhone.id, "email");
    if (emailN && !knownEmails.some((e) => e.normalizedValue === emailN)) {
      scoreDelta += MUTATION_WEIGHTS.phone_new_email;
      flags.push("Kjent telefon med ny e-post");
      mutations.push({
        kind: "phone_new_email",
        weight: MUTATION_WEIGHTS.phone_new_email,
        details: { phone: phoneN, knownEmailCount: knownEmails.length, newEmail: emailN },
      });
    }
  }

  // 5) email_reused_diff_phone
  if (existingEmail) {
    const knownPhones = await getOtherKindsForNode(existingEmail.id, "phone");
    if (phoneN && knownPhones.length > 0 && !knownPhones.some((p) => p.normalizedValue === phoneN)) {
      scoreDelta += MUTATION_WEIGHTS.email_reused_diff_phone;
      flags.push("E-post brukt med ny telefon");
      mutations.push({
        kind: "email_reused_diff_phone",
        weight: MUTATION_WEIGHTS.email_reused_diff_phone,
        details: { email: emailN, knownPhoneCount: knownPhones.length, newPhone: phoneN },
      });
    }
  }

  // 6) address_reused_diff_name (+ kombinert med diff_phone)
  if (existingAddress) {
    const knownNames = await getOtherKindsForNode(existingAddress.id, "name");
    const knownPhones = await getOtherKindsForNode(existingAddress.id, "phone");
    const newName = nameN && knownNames.length > 0 && !knownNames.some((n) => n.normalizedValue === nameN);
    const newPhone = phoneN && knownPhones.length > 0 && !knownPhones.some((p) => p.normalizedValue === phoneN);
    if (newName && newPhone) {
      scoreDelta += MUTATION_WEIGHTS.address_reused_diff_phone_and_name;
      flags.push("Adresse gjenbrukt med både nytt navn og telefon");
      mutations.push({
        kind: "address_reused_diff_phone_and_name",
        weight: MUTATION_WEIGHTS.address_reused_diff_phone_and_name,
        details: { address: addrN.combined, newName: nameN, newPhone: phoneN },
      });
    } else if (newName) {
      scoreDelta += MUTATION_WEIGHTS.address_reused_diff_name;
      flags.push("Adresse gjenbrukt med nytt navn");
      mutations.push({
        kind: "address_reused_diff_name",
        weight: MUTATION_WEIGHTS.address_reused_diff_name,
        details: { address: addrN.combined, newName: nameN },
      });
    }
  }

  // 7) name collision med flagget node
  if (existingName) {
    const flagged = await db
      .select({ id: identityNodes.id })
      .from(identityNodes)
      .where(and(eq(identityNodes.id, existingName.id), eq(identityNodes.isFlagged, true)))
      .limit(1);
    if (flagged.length > 0) {
      scoreDelta += MUTATION_WEIGHTS.name_collision_with_flagged_node;
      flags.push("Navn matcher manuelt flagget node");
      mutations.push({
        kind: "name_collision_with_flagged_node",
        weight: MUTATION_WEIGHTS.name_collision_with_flagged_node,
        details: { name: nameN, nodeId: existingName.id },
      });
    }
  }

  // 8) Nå: opprett/inkrementer noder og lagre kanter (kun hvis vi har orderId)
  const phoneNode = phoneN ? await getOrCreateNode("phone", phoneN, input.phone) : null;
  const emailNode = emailN ? await getOrCreateNode("email", emailN, input.email) : null;
  const addrNode = addrN.combined ? await getOrCreateNode("address", addrN.combined, [input.address, input.zipCode, input.city].filter(Boolean).join(", ")) : null;
  const nameNode = nameN ? await getOrCreateNode("name", nameN, [input.firstName, input.lastName].filter(Boolean).join(" ")) : null;

  if (input.orderId) {
    const ids = [phoneNode?.id, emailNode?.id, addrNode?.id, nameNode?.id].filter(Boolean) as string[];
    const pairs: Array<[string, string]> = [];
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        pairs.push([ids[i], ids[j]]);
      }
    }
    if (pairs.length > 0) {
      await db.insert(identityEdges).values(
        pairs.map(([a, b]) => ({
          nodeAId: a,
          nodeBId: b,
          orderId: input.orderId ?? null,
          customerId: input.customerId ?? null,
          weight: 1,
        }))
      );
    }
    // Logg mutasjoner
    if (mutations.length > 0) {
      await db.insert(identityMutationLog).values(
        mutations.map((m) => ({
          orderId: input.orderId ?? null,
          customerId: input.customerId ?? null,
          mutationKind: m.kind,
          triggeringNodeId: phoneNode?.id ?? null,
          relatedNodeIds: ids,
          scoreDelta: m.weight,
          details: m.details as Record<string, unknown>,
        }))
      );
    }
  }

  return {
    scoreDelta,
    flags,
    mutations,
    nodeIds: {
      phone: phoneNode?.id ?? null,
      email: emailNode?.id ?? null,
      address: addrNode?.id ?? null,
      name: nameNode?.id ?? null,
    },
  };
}

/**
 * Konvenient: legg til auto-blacklist-hint hvis review markerer som
 * confirmed_fraud. Brukes av admin når en ordre flagges som svindel.
 */
export async function autoExtendBlacklistFromOrder(orderId: string, addedBy: string, reason: string): Promise<void> {
  try {
    const order = (await db.execute(sql`SELECT phone FROM orders WHERE id = ${orderId} LIMIT 1`)).rows[0] as { phone?: string } | undefined;
    if (!order?.phone) return;
    const phoneN = normalizePhone(order.phone);
    if (!phoneN) return;
    await db
      .insert(phoneBlacklist)
      .values({
        phone: phoneN,
        reason,
        source: "auto_fraud",
        addedBy,
        relatedOrderId: orderId,
        isActive: true,
      })
      .onConflictDoNothing({ target: phoneBlacklist.phone });
  } catch (err) {
    logger.warn("IdentityGraph", "autoExtendBlacklistFromOrder failed", {
      orderId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
