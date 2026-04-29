// Task #301 — Signatur-matching (lag #4).
// Slår opp behavioral_signatures der status='active' og finner treff
// basert på fingerprint-hash, IP-prefix eller kontakt-hash. Hver match
// gir et bidrag basert på `precision` (0–100).
import crypto from "crypto";
import { db } from "../../db";
import { sql } from "drizzle-orm";

export interface SignatureMatch {
  signatureId: string;
  signatureHash: string;
  matchedOn: ("fingerprint" | "ip_prefix" | "contact")[];
  precision: number; // 0–100
  observationCount: number;
  fraudHitCount: number;
}

export interface SignatureResult {
  score: number; // 0–100
  matches: SignatureMatch[];
}

function ipPrefix24(ip?: string | null): string | null {
  if (!ip) return null;
  // IPv4 only — IPv6 ville krevd egen prefix-strategi
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(ip);
  if (!m) return null;
  return `${m[1]}.${m[2]}.${m[3]}.0/24`;
}

export function hashContact(value: string): string {
  return crypto.createHash("sha256").update(value.trim().toLowerCase()).digest("hex");
}

export async function matchSignatures(input: {
  tenantId: string;
  visitorId: string;
  fingerprintHash?: string | null;
  ipAddress?: string | null;
  email?: string | null;
  phone?: string | null;
}): Promise<SignatureResult> {
  const fp = input.fingerprintHash ?? null;
  const ipPfx = ipPrefix24(input.ipAddress);
  const contactHashes: string[] = [];
  if (input.email) contactHashes.push(hashContact(input.email));
  if (input.phone) contactHashes.push(hashContact(input.phone));

  const rows = await db.execute<{
    id: string;
    signature_hash: string;
    fingerprint_hashes: string[] | null;
    ip_prefixes: string[] | null;
    contact_hashes: string[] | null;
    precision: number | null;
    observation_count: number | null;
    fraud_hit_count: number | null;
  }>(sql`
    SELECT id, signature_hash, fingerprint_hashes, ip_prefixes, contact_hashes,
           precision, observation_count, fraud_hit_count
      FROM behavioral_signatures
      WHERE tenant_id = ${input.tenantId}
        AND status = 'active'
        AND (
          (${fp}::text IS NOT NULL AND ${fp}::text = ANY(fingerprint_hashes))
          OR (${ipPfx}::text IS NOT NULL AND ${ipPfx}::text = ANY(ip_prefixes))
          OR (${contactHashes.length > 0 ? sql`contact_hashes && ${contactHashes}::text[]` : sql`FALSE`})
        )
      LIMIT 50
  `);

  const matches: SignatureMatch[] = [];
  let scoreAcc = 0;
  for (const r of rows.rows as Array<{
    id: string;
    signature_hash: string;
    fingerprint_hashes: string[] | null;
    ip_prefixes: string[] | null;
    contact_hashes: string[] | null;
    precision: number | null;
    observation_count: number | null;
    fraud_hit_count: number | null;
  }>) {
    const matchedOn: ("fingerprint" | "ip_prefix" | "contact")[] = [];
    if (fp && r.fingerprint_hashes?.includes(fp)) matchedOn.push("fingerprint");
    if (ipPfx && r.ip_prefixes?.includes(ipPfx)) matchedOn.push("ip_prefix");
    if (contactHashes.some((h) => r.contact_hashes?.includes(h))) matchedOn.push("contact");
    const precision = r.precision ?? 50;
    matches.push({
      signatureId: r.id,
      signatureHash: r.signature_hash,
      matchedOn,
      precision,
      observationCount: r.observation_count ?? 0,
      fraudHitCount: r.fraud_hit_count ?? 0,
    });
    scoreAcc += precision; // hver match bidrar med sin precision
  }

  return { score: Math.min(100, scoreAcc), matches };
}
