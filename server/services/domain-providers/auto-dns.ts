// Task #2581 — Auto-DNS-oppsett for en front.
//
// Beregner nødvendige records for å publisere en front:
//   - A/CNAME for storefront-domene (basert på FRONT_TARGET_CNAME / IP)
//   - Eventuelle TXT-verifikasjoner (utvidbart)
//   - SPF/DKIM/DMARC for sending-domene hvis brand sender e-post via Resend
//
// Returneres som `DnsRecordInput[]` slik at adapteret kan apply-e dem
// idempotent via `applyDnsRecords()`. UI bruker `previewAutoDns()` for
// å vise en diff før admin trykker «Kjør».

import { eq } from "drizzle-orm";
import { db } from "../../db";
import { fronts, emailSenderProfiles } from "@shared/schema/fronts";
import { expectedRecordsFor } from "../front-provisioning";
import type { DnsRecordInput } from "./types";

export interface AutoDnsRecord extends DnsRecordInput {
  /** Menneskelig forklaring som UI kan vise. */
  purpose: string;
  /** "storefront" | "admin" | "email". */
  category: "storefront" | "admin" | "email";
}

export interface AutoDnsPlan {
  frontId: string;
  fqdn: string | null;
  adminFqdn: string | null;
  records: AutoDnsRecord[];
  // Records-listen er gruppert per FQDN slik at UI lett kan vise dem
  // gruppert. `byFqdn` har én entry per (fqdn, records[]).
  byFqdn: Array<{ fqdn: string; records: AutoDnsRecord[] }>;
  warnings: string[];
}

/** Bygg planen for en front. `includeEmail=true` legger til SPF/DKIM/DMARC
 *  hvis fronten har et email_sender_profile mot Resend. */
export async function buildAutoDnsPlan(frontId: string, opts: { includeEmail?: boolean } = {}): Promise<AutoDnsPlan> {
  const [front] = await db.select().from(fronts).where(eq(fronts.id, frontId)).limit(1);
  if (!front) {
    return { frontId, fqdn: null, adminFqdn: null, records: [], byFqdn: [], warnings: [`Fant ikke front ${frontId}`] };
  }

  const records: AutoDnsRecord[] = [];
  const warnings: string[] = [];
  const groups: Map<string, AutoDnsRecord[]> = new Map();

  const pushFor = (fqdn: string, items: AutoDnsRecord[]) => {
    for (const r of items) {
      records.push(r);
      const prev = groups.get(fqdn) ?? [];
      prev.push(r);
      groups.set(fqdn, prev);
    }
  };

  const buildHostRecords = (fqdn: string, category: "storefront" | "admin"): AutoDnsRecord[] => {
    const expected = expectedRecordsFor(fqdn);
    if (expected.length === 0) {
      warnings.push(`FRONT_TARGET_CNAME/FRONT_TARGET_IPS er ikke satt — kan ikke foreslå records for ${fqdn}.`);
      return [];
    }
    return expected.map((r) => ({
      host: fqdn,
      type: r.type,
      data: r.value,
      ttl: 3600,
      purpose: category === "admin"
        ? `Peker hvit-merket admin-domene ${fqdn} mot MatrixCORE`
        : `Peker storefront ${fqdn} mot MatrixCORE`,
      category,
    }));
  };

  const fqdn = front.domain?.trim().toLowerCase() || null;
  const adminFqdn = front.customAdminDomain?.trim().toLowerCase() || null;

  if (fqdn) pushFor(fqdn, buildHostRecords(fqdn, "storefront"));
  if (adminFqdn) pushFor(adminFqdn, buildHostRecords(adminFqdn, "admin"));

  // E-post-records — SPF/DKIM/DMARC for sending-domene mot Resend.
  if (opts.includeEmail && front.emailSenderProfileId) {
    const [profile] = await db.select().from(emailSenderProfiles).where(eq(emailSenderProfiles.id, front.emailSenderProfileId)).limit(1);
    if (profile) {
      const emailDomain = (profile.fromEmail || "").split("@")[1]?.trim().toLowerCase() || "";
      if (emailDomain) {
        // SPF: tillat Resend å sende på vegne av domenet.
        const spf: AutoDnsRecord = {
          host: emailDomain,
          type: "TXT",
          data: "v=spf1 include:amazonses.com ~all",
          ttl: 3600,
          purpose: `SPF for ${emailDomain} — tillater Resend å sende e-post`,
          category: "email",
        };
        // DMARC: monitor-modus (rua kan settes senere fra admin).
        const dmarc: AutoDnsRecord = {
          host: `_dmarc.${emailDomain}`,
          type: "TXT",
          data: "v=DMARC1; p=none; sp=none; adkim=r; aspf=r",
          ttl: 3600,
          purpose: `DMARC-policy for ${emailDomain} (monitor-modus)`,
          category: "email",
        };
        pushFor(emailDomain, [spf]);
        pushFor(`_dmarc.${emailDomain}`, [dmarc]);

        // DKIM: hentes fra Resend hvis konfigurert. Hvis vi ikke har DKIM-verdi
        // tilgjengelig, varsler vi admin om å verifisere domenet i Resend først.
        // (Resend-domeneoppsett gir én DKIM-CNAME som admin må publisere.)
        warnings.push(
          `DKIM for ${emailDomain}: hent CNAME-verdien fra Resend-dashbordet (Domains → ${emailDomain}) og legg den til manuelt.`,
        );
      } else {
        warnings.push("Email-sender-profilen har ingen fra-e-post — kan ikke utlede sending-domene.");
      }
    }
  }

  const byFqdn = Array.from(groups.entries()).map(([fqdn, records]) => ({ fqdn, records }));
  return { frontId, fqdn, adminFqdn, records, byFqdn, warnings };
}
