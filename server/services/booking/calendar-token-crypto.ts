// Task #2801 — Felt-kryptering for ansattes kalender-tokens i
// `staff_calendar_connections`. Bruker samme primitiv som
// `connectors/secret-store.ts` (AES-256-GCM + `CONNECTOR_MASTER_KEY`),
// men lagrer ciphertext direkte i `access_token`/`refresh_token`-
// kolonnene som en envelope-streng:
//
//   encv1:<base64-utf8-json({iv,authTag,ciphertext,keyVersion})>
//
// Vi bruker en envelope (i stedet for å legge til nye kolonner) for å
// holde migrasjonen så lett som mulig — kolonnene er allerede `text`
// og fylles bare ved connect/refresh. Eksisterende klartekst-rader
// detekteres ved at de mangler `encv1:`-prefikset, dekrypterings-
// helperen passerer dem gjennom uforandret, og en engangs-migrering
// ved oppstart krypterer dem på plass.

import { db } from "../../db";
import { eq, isNotNull, and, or } from "drizzle-orm";
import { sql } from "drizzle-orm";
import { staffCalendarConnections } from "@shared/schema";
import { logger } from "../../logger";
import { encryptValue, decryptValue } from "../connectors/secret-store";

const TAG = "CalendarTokenCrypto";
const ENVELOPE_PREFIX = "encv1:";

interface Envelope {
  iv: string;
  authTag: string;
  ciphertext: string;
  keyVersion: number;
}

export function isEncryptedToken(value: string | null | undefined): boolean {
  return typeof value === "string" && value.startsWith(ENVELOPE_PREFIX);
}

/** Krypter en token-streng til envelope-format. Returnerer `null`/tom
 *  uforandret slik at kolonnene fortsatt kan settes til null. */
export function encryptToken(plaintext: string | null | undefined): string | null {
  if (plaintext === null || plaintext === undefined || plaintext === "") return null;
  if (isEncryptedToken(plaintext)) return plaintext;
  const rec = encryptValue(plaintext);
  const envelope: Envelope = {
    iv: rec.iv,
    authTag: rec.authTag,
    ciphertext: rec.ciphertext,
    keyVersion: rec.keyVersion,
  };
  return ENVELOPE_PREFIX + Buffer.from(JSON.stringify(envelope), "utf8").toString("base64");
}

/** Dekrypter envelope-token. Legacy klartekst (ingen prefiks) returneres
 *  uforandret slik at en pågående migrasjon ikke bryter sync. */
export function decryptToken(stored: string | null | undefined): string | null {
  if (stored === null || stored === undefined || stored === "") return null;
  if (!isEncryptedToken(stored)) return stored;
  try {
    const raw = Buffer.from(stored.slice(ENVELOPE_PREFIX.length), "base64").toString("utf8");
    const env = JSON.parse(raw) as Envelope;
    return decryptValue(env);
  } catch (err: unknown) {
    logger.error(TAG, "kunne ikke dekryptere kalender-token", { error: String(err) });
    return null;
  }
}

/** Engangs-migrering: krypter alle eksisterende klartekst-tokens i
 *  `staff_calendar_connections`. Idempotent — rader med envelope-
 *  prefiks hoppes over. Kjøres ved server-oppstart. */
export async function migrateExistingCalendarTokens(): Promise<{
  scanned: number;
  encrypted: number;
  skipped: number;
  failed: number;
}> {
  const startedAt = Date.now();
  let scanned = 0;
  let encrypted = 0;
  let skipped = 0;
  let failed = 0;
  try {
    const rows = await db
      .select({
        id: staffCalendarConnections.id,
        accessToken: staffCalendarConnections.accessToken,
        refreshToken: staffCalendarConnections.refreshToken,
      })
      .from(staffCalendarConnections)
      .where(
        or(
          isNotNull(staffCalendarConnections.accessToken),
          isNotNull(staffCalendarConnections.refreshToken),
        ),
      );
    scanned = rows.length;
    for (const row of rows) {
      const accessNeeds =
        typeof row.accessToken === "string" &&
        row.accessToken.length > 0 &&
        !isEncryptedToken(row.accessToken);
      const refreshNeeds =
        typeof row.refreshToken === "string" &&
        row.refreshToken.length > 0 &&
        !isEncryptedToken(row.refreshToken);
      if (!accessNeeds && !refreshNeeds) {
        skipped += 1;
        continue;
      }
      try {
        const patch: { accessToken?: string | null; refreshToken?: string | null; updatedAt: Date } = {
          updatedAt: new Date(),
        };
        if (accessNeeds) patch.accessToken = encryptToken(row.accessToken);
        if (refreshNeeds) patch.refreshToken = encryptToken(row.refreshToken);
        await db
          .update(staffCalendarConnections)
          .set(patch)
          .where(
            and(
              eq(staffCalendarConnections.id, row.id),
              // Bekreft at vi krypterer den samme klartekst-verdien vi leste
              // (ingen konkurrerende refresh har overskrevet).
              accessNeeds
                ? eq(staffCalendarConnections.accessToken, row.accessToken as string)
                : sql`TRUE`,
              refreshNeeds
                ? eq(staffCalendarConnections.refreshToken, row.refreshToken as string)
                : sql`TRUE`,
            ),
          );
        encrypted += 1;
      } catch (err: unknown) {
        failed += 1;
        logger.warn(TAG, "kryptering av rad feilet", {
          rowId: row.id,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
  } catch (err: unknown) {
    logger.error(TAG, "migrering kunne ikke lese tabell", { error: String(err) });
  }
  if (scanned > 0) {
    logger.info(TAG, "token-migrering ferdig", {
      durationMs: Date.now() - startedAt,
      scanned,
      encrypted,
      skipped,
      failed,
    });
  }
  return { scanned, encrypted, skipped, failed };
}
