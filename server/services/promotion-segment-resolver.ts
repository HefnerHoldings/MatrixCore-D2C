// Task #1965 — Promotion-paraply + segment-targeting (R-3).
//
// Felles audience-resolver som tar et `audienceRules`-objekt fra en
// promotion (kupong eller auto-rabatt) + en kunde-snapshot, og
// returnerer:
//   - `match`: true/false (alle satte regler må passere)
//   - `reasons`: én linje per regel med pass/fail + menneskelesbar
//                begrunnelse (driver "Test mot kunde"-debug i admin-
//                drawer)
//
// Holdes bevisst pure og DB-fri så den kan testes i isolasjon. DB-
// oppslaget for å bygge `CustomerSnapshot` lever i
// `loadCustomerSnapshot()` lenger ned og kalles fra route-laget.

import { sql } from "drizzle-orm";
import { db } from "../db";
import type { PromotionAudienceRules } from "@shared/schema";

export interface CustomerSnapshot {
  customerId: string | null;
  email: string | null;
  phone: string | null;
  totalOrders: number;
  rfmSegment: string | null;
  hasActiveSubscription: boolean;
  countryCode: string | null;
  // Marketing-tags (fra `customer_segments`-medlemskap eller
  // `marketing_audiences`). Tom liste = ingen tags.
  tags: string[];
  // Custom segment-IDer kunden er medlem av.
  segmentIds: string[];
}

export interface AudienceRuleResult {
  rule: string;
  ok: boolean;
  reason: string;
}

export interface AudienceMatchResult {
  match: boolean;
  reasons: AudienceRuleResult[];
}

/**
 * Pure rule-evaluator. Tom/null `rules` ⇒ alltid match (bakover-
 * kompatibel for koder uten audience-konfig).
 *
 * Alle regler er AND-kombinert: én feilende regel ⇒ no-match.
 */
export function evaluateAudienceRules(
  rules: PromotionAudienceRules | null | undefined,
  customer: CustomerSnapshot | null,
): AudienceMatchResult {
  const reasons: AudienceRuleResult[] = [];
  if (!rules || Object.keys(rules).length === 0) {
    return {
      match: true,
      reasons: [{ rule: "alle", ok: true, reason: "Ingen audience-regler — alle kunder matcher" }],
    };
  }

  const c = customer;
  let ok = true;
  const fail = (rule: string, reason: string) => {
    ok = false;
    reasons.push({ rule, ok: false, reason });
  };
  const pass = (rule: string, reason: string) => {
    reasons.push({ rule, ok: true, reason });
  };

  if (rules.firstOrderOnly) {
    if (!c) {
      pass("firstOrderOnly", "Gjest uten kunde-historikk regnes som førstegangskjøp");
    } else if ((c.totalOrders ?? 0) === 0) {
      pass("firstOrderOnly", "Kunden har ingen tidligere ordre");
    } else {
      fail("firstOrderOnly", `Kunden har ${c.totalOrders} tidligere ordre — kun førstegangskjøp tillatt`);
    }
  }

  if (rules.minOrderCount != null && rules.minOrderCount > 0) {
    const have = c?.totalOrders ?? 0;
    if (have >= rules.minOrderCount) {
      pass("minOrderCount", `Kunden har ${have} ordre (krav ≥ ${rules.minOrderCount})`);
    } else {
      fail("minOrderCount", `Kunden har bare ${have} ordre (krav ≥ ${rules.minOrderCount})`);
    }
  }

  if (rules.rfmTier && rules.rfmTier.length > 0) {
    const seg = c?.rfmSegment ?? null;
    // Task #1965 — RFM-segmenter er case-/whitespace-insensitive: admin
    // kan skrive "Loyal Customers" / "loyal_customers" / "LOYAL" og
    // matche samme rad. Vi normaliserer begge sider til lowercase +
    // collapsed whitespace/underscore for deterministisk match.
    const norm = (s: string) => s.trim().toLowerCase().replace(/[\s_-]+/g, "");
    const segN = seg ? norm(seg) : null;
    const allowed = rules.rfmTier.map(norm);
    if (segN && allowed.includes(segN)) {
      pass("rfmTier", `Kunden er i RFM-segment "${seg}"`);
    } else {
      fail("rfmTier", `Kunden er i "${seg ?? "ingen"}" — krever ${rules.rfmTier.join(" / ")}`);
    }
  }

  if (rules.hasActiveSubscription != null) {
    const have = c?.hasActiveSubscription ?? false;
    if (have === rules.hasActiveSubscription) {
      pass("hasActiveSubscription",
        rules.hasActiveSubscription
          ? "Kunden har aktivt abonnement"
          : "Kunden har ikke aktivt abonnement");
    } else {
      fail("hasActiveSubscription",
        rules.hasActiveSubscription
          ? "Krever aktivt abonnement — kunden har ingen"
          : "Krever ingen aktivt abonnement — kunden har et");
    }
  }

  if (rules.geoCountry && rules.geoCountry.length > 0) {
    const cc = (c?.countryCode ?? "").toUpperCase();
    const allowed = rules.geoCountry.map((s) => s.toUpperCase());
    if (cc && allowed.includes(cc)) {
      pass("geoCountry", `Land "${cc}" er i listen`);
    } else {
      fail("geoCountry", `Land "${cc || "ukjent"}" — krever ${allowed.join(", ")}`);
    }
  }

  if (rules.customerTags && rules.customerTags.length > 0) {
    const tags = new Set((c?.tags ?? []).map((t) => t.toLowerCase()));
    const required = rules.customerTags.map((t) => t.toLowerCase());
    const matched = required.filter((t) => tags.has(t));
    if (matched.length > 0) {
      pass("customerTags", `Tag-match: ${matched.join(", ")}`);
    } else {
      fail("customerTags", `Mangler tag (${rules.customerTags.join(" / ")})`);
    }
  }

  if (rules.customerSegmentId) {
    const segs = c?.segmentIds ?? [];
    if (segs.includes(rules.customerSegmentId)) {
      pass("customerSegmentId", "Kunden er medlem av segmentet");
    } else {
      fail("customerSegmentId", "Kunden er ikke medlem av segmentet");
    }
  }

  return { match: ok, reasons };
}

/**
 * Bygger en CustomerSnapshot for en gitt identitet. Brukes både fra
 * "Test mot kunde"-drawer og fra checkout-pipelinen / apply-route når
 * vi har en kjent kunde.
 *
 * Toleranter manglende identitet: returnerer null, og caller kan
 * behandle gjeste-flyten som "ingen historikk" — det er førstegangs-
 * kunde-vinduet vårt.
 */
export async function loadCustomerSnapshot(input: {
  customerId?: string | null;
  email?: string | null;
  phone?: string | null;
  countryHint?: string | null;
}): Promise<CustomerSnapshot | null> {
  const { customerId } = input;
  const emailNorm = input.email ? input.email.trim().toLowerCase() : null;
  const phoneNorm = input.phone ? input.phone.replace(/\D/g, "") : null;
  if (!customerId && !emailNorm && !phoneNorm) return null;

  // Slå opp kunden via id, ellers e-post/telefon. LIMIT 1 — ved
  // duplikater (sjelden) plukker vi den nyeste.
  const conds: ReturnType<typeof sql>[] = [];
  if (customerId) conds.push(sql`id = ${customerId}`);
  if (emailNorm) conds.push(sql`lower(email) = ${emailNorm}`);
  if (phoneNorm) conds.push(sql`regexp_replace(coalesce(phone, ''), '\\D', '', 'g') = ${phoneNorm}`);
  const orExpr = conds.reduce((acc, cur, i) => (i === 0 ? cur : sql`${acc} OR ${cur}`));
  const rows = await db.execute<{
    id: string; email: string | null; phone: string | null;
    total_orders: number | null; rfm_segment: string | null;
    subscription_status: string | null; country_code: string | null;
  }>(sql`
    SELECT id, email, phone, total_orders, rfm_segment, subscription_status, country_code
    FROM customers
    WHERE ${orExpr}
    ORDER BY last_order_at DESC NULLS LAST, id DESC
    LIMIT 1
  `);
  const row = ((rows as { rows?: typeof rows }).rows ?? (rows as unknown as Array<typeof rows[0]>))?.[0] ?? null;
  if (!row) {
    // Vi har en identitet, men ingen kunde-rad: gjest. Returner et
    // tomt snapshot så regler som `firstOrderOnly` fortsatt kan
    // evalueres deterministisk (gjest = ingen tidligere ordre).
    return {
      customerId: null,
      email: emailNorm,
      phone: phoneNorm,
      totalOrders: 0,
      rfmSegment: null,
      hasActiveSubscription: false,
      countryCode: input.countryHint?.toUpperCase() ?? null,
      tags: [],
      segmentIds: [],
    };
  }

  // Tags + segmenter (fra customer_segments — best-effort, finnes
  // ikke i alle deployments).
  let tags: string[] = [];
  let segmentIds: string[] = [];
  try {
    const segRows = await db.execute<{ segment_id: string; tags: string[] | null }>(sql`
      SELECT csm.segment_id, cs.tags
      FROM customer_segment_members csm
      LEFT JOIN customer_segments cs ON cs.id = csm.segment_id
      WHERE csm.customer_id = ${row.id}
    `);
    const list = (segRows as { rows?: Array<{ segment_id: string; tags: string[] | null }> }).rows
      ?? (segRows as unknown as Array<{ segment_id: string; tags: string[] | null }>);
    if (Array.isArray(list)) {
      segmentIds = list.map((r) => r.segment_id).filter(Boolean);
      const tagSet = new Set<string>();
      for (const r of list) {
        for (const t of r.tags ?? []) if (t) tagSet.add(t);
      }
      tags = Array.from(tagSet);
    }
  } catch {
    // Tabellene finnes ikke / DB-driver feilet — fortsett uten tags.
  }

  return {
    customerId: row.id,
    email: row.email,
    phone: row.phone,
    totalOrders: Number(row.total_orders ?? 0),
    rfmSegment: row.rfm_segment ?? null,
    hasActiveSubscription: row.subscription_status === "active",
    countryCode: (row.country_code ?? input.countryHint ?? null)?.toUpperCase() ?? null,
    tags,
    segmentIds,
  };
}

// Hjelpefunksjon brukt av checkout-pipelinen + apply-routen for å
// avgjøre om en promotion gjelder gjeldende kontekst (engangs vs.
// abonnement). 'all' matcher alt.
export function appliesToMatches(
  appliesTo: string | null | undefined,
  context: "one_time" | "subscription",
): boolean {
  const a = (appliesTo ?? "all") as string;
  if (a === "all") return true;
  return a === context;
}
