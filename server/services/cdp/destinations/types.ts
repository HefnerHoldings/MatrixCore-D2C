// Task #2305 — Felles DestinationAdapter-grensesnitt for CDP V2.
//
// Hver destinasjon (Meta, Google, TikTok, Klaviyo, Mailchimp, Brevo,
// generisk webhook) implementerer dette interfacet. Reverse-ETL-
// orchestratoren plukker riktig adapter via type-feltet på
// `cdp_destinations` og kaller `sync()` med en suppression-filtrert
// liste av audience-medlemmer.
import { createHash } from "crypto";
import type { CdpDestination } from "@shared/schema";

export interface AudienceMember {
  profileId: string;
  customerId: string | null;
  email: string | null;
  phone: string | null;
  firstName: string | null;
  lastName: string | null;
  countryCode: string | null;
}

export interface SyncResult {
  sent: number;
  failed: number;
  errors: Array<{ memberId: string; message: string }>;
  remoteAudienceId?: string | null;
}

// Task #2325 — delta-modus for realtime-sync. `added` skal legges til
// audience-state, `removed` skal fjernes. Adapteren rapporterer hvor
// mange av hver som faktisk gikk gjennom (for audit i
// `cdp_destination_syncs`). Adaptere som ikke støtter remove returnerer
// `removedFailed=removed.length` med error `delete_unsupported`.
export interface DeltaResult {
  addedSent: number;
  addedFailed: number;
  removedSent: number;
  removedFailed: number;
  errors: Array<{ memberId: string; message: string }>;
}

export interface DestinationAdapter {
  type: string;
  /** Validerer at credentials/settings er komplett. Kastes hvis ikke. */
  validate(destination: CdpDestination): void;
  /** Sender medlemslisten til destinasjonen. Skal være idempotent
   *  (samme membership ⇒ samme audience-state). */
  sync(destination: CdpDestination, members: AudienceMember[]): Promise<SyncResult>;
  /** Task #2325 — sender en inkrementell delta. Hvis adapteren ikke
   *  implementerer dette, faller reverse-ETL tilbake til `sync(added)`
   *  og logger en advarsel for `removed`. */
  syncDelta?(
    destination: CdpDestination,
    delta: { added: AudienceMember[]; removed: AudienceMember[] },
  ): Promise<DeltaResult>;
}

// ---------------------------------------------------------------------
// Hash-PII helpers. Meta + Google + TikTok krever SHA-256 hex av
// e-post (lowercase, trim) og telefon (E.164, kun siffer + ledende +).
// ---------------------------------------------------------------------
export function normalizeEmail(email: string | null): string | null {
  if (!email) return null;
  const trimmed = email.trim().toLowerCase();
  return trimmed.length > 0 ? trimmed : null;
}

export function normalizePhone(phone: string | null): string | null {
  if (!phone) return null;
  // E.164: behold ledende +, strip alt annet enn siffer.
  const stripped = phone.replace(/[^\d+]/g, "");
  if (!stripped) return null;
  return stripped.startsWith("+") ? stripped : `+${stripped}`;
}

export function sha256Hex(value: string | null): string | null {
  if (!value) return null;
  return createHash("sha256").update(value).digest("hex");
}

export function hashedEmail(email: string | null): string | null {
  return sha256Hex(normalizeEmail(email));
}

export function hashedPhone(phone: string | null): string | null {
  // Meta/Google forventer hashet E.164 uten "+".
  const norm = normalizePhone(phone);
  if (!norm) return null;
  const stripped = norm.startsWith("+") ? norm.slice(1) : norm;
  return sha256Hex(stripped);
}

export function hashedName(name: string | null): string | null {
  if (!name) return null;
  return sha256Hex(name.trim().toLowerCase());
}
