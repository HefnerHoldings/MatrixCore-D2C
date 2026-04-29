// Identitets-graf-bygging for Kunde-360 (T6). Henter alle noder/kanter
// som er knyttet til en kunde via identity_edges, traverserer 1 hopp ut
// for å vise relaterte kunder. Read-only — grafen bygges av T4-pipelinen
// fra ordre-data.

import { db } from "../../db";
import { identityNodes, identityEdges, identityMutationLog } from "@shared/schema";
import { eq, inArray, or, sql } from "drizzle-orm";

export interface GraphNode {
  id: string;
  kind: string;
  value: string;
  flagged: boolean;
  occurrences: number;
  lastSeenAt: string | null;
}

export interface GraphEdge {
  from: string;
  to: string;
  weight: number;
  lastSeenAt: string | null;
}

export interface GraphMutation {
  id: string;
  kind: string;
  scoreDelta: number;
  createdAt: string;
  details: unknown;
}

export interface IdentityGraphResult {
  nodes: GraphNode[];
  edges: GraphEdge[];
  mutations: GraphMutation[];
  relatedCustomerIds: string[];
}

/**
 * Bygg grafen for én kunde. Inkluderer alle noder kunden er observert
 * sammen med + 1 hopp ut for relaterte kunder.
 */
export async function buildIdentityGraphForCustomer(customerId: string): Promise<IdentityGraphResult> {
  // 1) Alle kanter der kunden er observert.
  const myEdges = await db
    .select()
    .from(identityEdges)
    .where(eq(identityEdges.customerId, customerId));

  const nodeIds = new Set<string>();
  for (const edge of myEdges) {
    nodeIds.add(edge.nodeAId);
    nodeIds.add(edge.nodeBId);
  }

  if (nodeIds.size === 0) {
    return { nodes: [], edges: [], mutations: [], relatedCustomerIds: [] };
  }

  // 2) Hent alle noder.
  const nodeList = await db
    .select()
    .from(identityNodes)
    .where(inArray(identityNodes.id, Array.from(nodeIds)));

  // 3) Andre kunder som deler én eller flere av disse nodene (1 hopp ut).
  const otherEdges = await db
    .select()
    .from(identityEdges)
    .where(
      or(
        inArray(identityEdges.nodeAId, Array.from(nodeIds)),
        inArray(identityEdges.nodeBId, Array.from(nodeIds)),
      )!,
    );

  const relatedCustomerIds = new Set<string>();
  for (const edge of otherEdges) {
    if (edge.customerId && edge.customerId !== customerId) {
      relatedCustomerIds.add(edge.customerId);
    }
  }

  // 4) Mutasjoner i grafen knyttet til kunden.
  const mutations = await db
    .select()
    .from(identityMutationLog)
    .where(eq(identityMutationLog.customerId, customerId));

  // 5) Reduser kanter til unike par + summer vekt (deduplicerer mange-til-mange).
  const edgeKey = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const edgeMap = new Map<string, GraphEdge>();
  for (const e of myEdges) {
    const key = edgeKey(e.nodeAId, e.nodeBId);
    const existing = edgeMap.get(key);
    if (existing) {
      existing.weight += e.weight ?? 1;
      const ts = e.observedAt?.toISOString() ?? null;
      if (ts && (!existing.lastSeenAt || existing.lastSeenAt < ts)) existing.lastSeenAt = ts;
    } else {
      edgeMap.set(key, {
        from: e.nodeAId,
        to: e.nodeBId,
        weight: e.weight ?? 1,
        lastSeenAt: e.observedAt?.toISOString() ?? null,
      });
    }
  }

  return {
    nodes: nodeList.map((n) => ({
      id: n.id,
      kind: n.kind,
      value: n.rawValue ?? n.normalizedValue,
      flagged: n.isFlagged ?? false,
      occurrences: n.occurrenceCount ?? 1,
      lastSeenAt: n.lastSeenAt?.toISOString() ?? null,
    })),
    edges: Array.from(edgeMap.values()),
    mutations: mutations.map((m) => ({
      id: m.id,
      kind: m.mutationKind,
      scoreDelta: m.scoreDelta ?? 0,
      createdAt: m.createdAt?.toISOString() ?? new Date().toISOString(),
      details: m.details,
    })),
    relatedCustomerIds: Array.from(relatedCustomerIds),
  };
}

/**
 * Liste kunder som deler en spesifikk identity-node (for "andre kunder
 * med samme telefon/adresse/epost"-popup).
 */
export async function customersByNode(nodeId: string): Promise<{ customerId: string; orderCount: number }[]> {
  const rows = await db.execute(sql`
    SELECT customer_id AS "customerId",
           COUNT(DISTINCT order_id)::int AS "orderCount"
    FROM identity_edges
    WHERE customer_id IS NOT NULL
      AND (node_a_id = ${nodeId} OR node_b_id = ${nodeId})
    GROUP BY customer_id
    ORDER BY "orderCount" DESC
    LIMIT 50
  `);
  return rows.rows as { customerId: string; orderCount: number }[];
}
