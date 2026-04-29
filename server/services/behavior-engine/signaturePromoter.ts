// Task #301 — Signaturpromoteringsjobb (kjøres daglig).
//
// Strategi (enkelt v1):
//  1. Finn klynger av profiler markert `confirmed_fraud` siste 30 dager.
//  2. For hver visitor i klyngen: les fingerprint/ip-historikk fra
//     order_fingerprints + orders og lim sammen til en candidate-signatur.
//  3. Hvis 2+ uavhengige fraud-bekreftelser deler samme signatur-hash →
//     opprett/promoter behavioral_signatures til status='active'.
//  4. Allerede aktive signaturer hvis precision faller under 30 → retire.
import crypto from "crypto";
import { db } from "../../db";
import { sql } from "drizzle-orm";
import { logger } from "../../logger";

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

interface ProfileEvidence {
  visitor_id: string;
  fingerprint_hashes: string[];
  ip_prefixes: string[];
  contact_hashes: string[];
}

function hashSignature(parts: { fp: string[]; ip: string[]; contact: string[] }): string {
  const flat = [
    [...parts.fp].sort().join(","),
    [...parts.ip].sort().join(","),
    [...parts.contact].sort().join(","),
  ].join("|");
  return crypto.createHash("sha256").update(flat).digest("hex");
}

function ipPrefix24(ip: string | null | undefined): string | null {
  if (!ip) return null;
  const m = /^(\d+)\.(\d+)\.(\d+)\.\d+$/.exec(ip);
  if (!m) return null;
  return `${m[1]}.${m[2]}.${m[3]}.0/24`;
}

export interface PromotionPreviewItem {
  signatureHash: string;
  visitorIds: string[];
  fraudHits: number;
  fingerprintCount: number;
  ipPrefixCount: number;
  contactCount: number;
  projectedStatus: "active" | "candidate";
  alreadyExists: boolean;
  currentStatus: string | null;
}

export interface PromoteSignaturesResult {
  promoted: number;
  retired: number;
  candidates: number;
  dryRun?: boolean;
  preview?: PromotionPreviewItem[];
}

export async function promoteSignatures(opts?: { tenantId?: string; dryRun?: boolean }): Promise<PromoteSignaturesResult> {
  const tenantId = opts?.tenantId ?? "matrixcore";
  const dryRun = opts?.dryRun === true;
  let promoted = 0;
  let retired = 0;
  let candidates = 0;

  try {
    // Hent confirmed_fraud-profiler siste 30 dager
    const fraudRows = await db.execute<{ visitor_id: string }>(sql`
      SELECT visitor_id
        FROM behavioral_profiles
       WHERE tenant_id = ${tenantId}
         AND manual_label = 'confirmed_fraud'
         AND labeled_at > NOW() - INTERVAL '30 days'
    `);
    const visitorIds = (fraudRows.rows as { visitor_id: string }[]).map((r) => r.visitor_id);
    if (visitorIds.length === 0) return { promoted: 0, retired: 0, candidates: 0 };

    // For hver visitor: bygg evidens fra orders + order_fingerprints
    const evidenceByVisitor = new Map<string, ProfileEvidence>();
    for (const visitorId of visitorIds) {
      const evRows = await db.execute<{
        fingerprint_hash: string | null;
        ip_address: string | null;
        email: string | null;
        phone: string | null;
      }>(sql`
        SELECT of.canvas_hash AS fingerprint_hash,
               of.ip_address,
               o.email,
               o.phone
          FROM orders o
          LEFT JOIN order_fingerprints of ON of.order_id = o.id
          WHERE o.visitor_id = ${visitorId}
          LIMIT 50
      `);
      const fps = new Set<string>();
      const ips = new Set<string>();
      const contacts = new Set<string>();
      for (const e of evRows.rows as Array<{
        fingerprint_hash: string | null; ip_address: string | null; email: string | null; phone: string | null;
      }>) {
        if (e.fingerprint_hash) fps.add(e.fingerprint_hash);
        const pfx = ipPrefix24(e.ip_address);
        if (pfx) ips.add(pfx);
        if (e.email) contacts.add(crypto.createHash("sha256").update(e.email.trim().toLowerCase()).digest("hex"));
        if (e.phone) contacts.add(crypto.createHash("sha256").update(e.phone.trim().toLowerCase()).digest("hex"));
      }
      if (fps.size + ips.size + contacts.size === 0) continue;
      evidenceByVisitor.set(visitorId, {
        visitor_id: visitorId,
        fingerprint_hashes: [...fps],
        ip_prefixes: [...ips],
        contact_hashes: [...contacts],
      });
    }

    // Bygg signatur-hash per visitor og group-by
    const grouped = new Map<string, { evidence: ProfileEvidence; visitors: Set<string> }>();
    for (const ev of Array.from(evidenceByVisitor.values())) {
      const hash = hashSignature({ fp: ev.fingerprint_hashes, ip: ev.ip_prefixes, contact: ev.contact_hashes });
      if (!grouped.has(hash)) {
        grouped.set(hash, { evidence: ev, visitors: new Set() });
      }
      grouped.get(hash)!.visitors.add(ev.visitor_id);
    }

    candidates = grouped.size;

    if (dryRun) {
      const preview: PromotionPreviewItem[] = [];
      const hashes = Array.from(grouped.keys());
      const existing = hashes.length > 0
        ? await db.execute<{ signature_hash: string; status: string }>(sql`
            SELECT signature_hash, status FROM behavioral_signatures
              WHERE tenant_id = ${tenantId}
                AND signature_hash = ANY(${hashes}::text[])
          `)
        : { rows: [] as Array<{ signature_hash: string; status: string }> };
      const existingMap = new Map<string, string>();
      for (const r of existing.rows as Array<{ signature_hash: string; status: string }>) {
        existingMap.set(r.signature_hash, r.status);
      }
      for (const [hash, { evidence, visitors }] of Array.from(grouped.entries())) {
        const fraudHits = visitors.size;
        const projected: "active" | "candidate" = fraudHits >= 2 ? "active" : "candidate";
        const currentStatus = existingMap.get(hash) ?? null;
        preview.push({
          signatureHash: hash,
          visitorIds: Array.from(visitors),
          fraudHits,
          fingerprintCount: evidence.fingerprint_hashes.length,
          ipPrefixCount: evidence.ip_prefixes.length,
          contactCount: evidence.contact_hashes.length,
          projectedStatus: projected,
          alreadyExists: currentStatus !== null,
          currentStatus,
        });
      }
      const wouldRetireRes = await db.execute<{ id: string }>(sql`
        SELECT id FROM behavioral_signatures
          WHERE tenant_id = ${tenantId}
            AND status = 'active'
            AND precision < 30
            AND promoted_at < NOW() - INTERVAL '7 days'
      `);
      const wouldRetire = (wouldRetireRes.rows as { id: string }[]).length;
      const wouldPromote = preview.filter((p) => p.projectedStatus === "active" && (!p.alreadyExists || p.currentStatus === "candidate")).length;
      return {
        promoted: wouldPromote,
        retired: wouldRetire,
        candidates,
        dryRun: true,
        preview,
      };
    }

    // Promoter / opprett signaturer
    for (const [hash, { evidence, visitors }] of Array.from(grouped.entries())) {
      const fraudHits = visitors.size;
      const status = fraudHits >= 2 ? "active" : "candidate";
      // Precision = true-positiv-rate. Ved første promotering er alle observasjoner
      // bekreftet svindel, så vi starter på 100 og lar signatureMatcher senere
      // dra denne ned ved å øke observation_count uten å bumpe fraud_hit_count.
      // (ON CONFLICT-grenen lavere bruker LEAST(100, EXCLUDED.precision) — vi
      // beregner derfor en ekte ratio mot eventuell eksisterende observasjons-
      // historikk i UPDATE-grenen via SQL i stedet, men for INSERT er 100 OK.)
      const precision = 100;

      const insertRes = await db.execute<{ id: string; status: string }>(sql`
        INSERT INTO behavioral_signatures (
          tenant_id, signature_hash,
          fingerprint_hashes, ip_prefixes, contact_hashes,
          status, observation_count, fraud_hit_count, precision,
          promoted_at
        ) VALUES (
          ${tenantId}, ${hash},
          ${evidence.fingerprint_hashes}::text[],
          ${evidence.ip_prefixes}::text[],
          ${evidence.contact_hashes}::text[],
          ${status}, ${fraudHits}, ${fraudHits}, ${precision},
          ${status === "active" ? sql`NOW()` : null}
        )
        ON CONFLICT (tenant_id, signature_hash) DO UPDATE
          SET fraud_hit_count = behavioral_signatures.fraud_hit_count + EXCLUDED.fraud_hit_count,
              -- True-positiv-rate: fraud-treff / total observasjoner (×100, klippet 0–100).
              precision = LEAST(100, GREATEST(0, ROUND(
                ((behavioral_signatures.fraud_hit_count + EXCLUDED.fraud_hit_count)::numeric
                  / NULLIF(GREATEST(behavioral_signatures.observation_count,
                                    behavioral_signatures.fraud_hit_count + EXCLUDED.fraud_hit_count), 0)
                ) * 100
              ))::int),
              status = CASE WHEN behavioral_signatures.status = 'retired' THEN 'retired'
                            WHEN behavioral_signatures.fraud_hit_count + EXCLUDED.fraud_hit_count >= 2 THEN 'active'
                            ELSE behavioral_signatures.status END,
              promoted_at = COALESCE(behavioral_signatures.promoted_at,
                                     CASE WHEN behavioral_signatures.fraud_hit_count + EXCLUDED.fraud_hit_count >= 2 THEN NOW() ELSE NULL END),
              updated_at = NOW()
        RETURNING id, status
      `);
      const row = insertRes.rows[0] as { id: string; status: string } | undefined;
      if (row?.status === "active") promoted += 1;
    }

    // Retire signaturer med precision < 30 og som har vært aktive >= 7 dager
    const retiredRes = await db.execute<{ id: string }>(sql`
      UPDATE behavioral_signatures
        SET status = 'retired', retired_at = NOW(), updated_at = NOW()
        WHERE tenant_id = ${tenantId}
          AND status = 'active'
          AND precision < 30
          AND promoted_at < NOW() - INTERVAL '7 days'
        RETURNING id
    `);
    retired = (retiredRes.rows as { id: string }[]).length;

    logger.info("SignaturePromoter", `promoted=${promoted} retired=${retired} candidates=${candidates}`);
    return { promoted, retired, candidates };
  } catch (err) {
    logger.error("SignaturePromoter", errMsg(err));
    return { promoted, retired, candidates };
  }
}
