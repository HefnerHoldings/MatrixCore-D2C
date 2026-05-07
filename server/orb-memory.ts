import { db } from "./db";
import { sql } from "drizzle-orm";
import { logger } from "./logger";

export interface OrbMemoryEntry {
  key: string;
  value: string;
  category: string;
  confidence?: number;
}

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export async function getOrbMemory(category?: string, limit = 20): Promise<OrbMemoryEntry[]> {
  try {
    const rows = category
      ? (await db.execute(sql`
          SELECT key, value, category, confidence FROM orb_memory
          WHERE category = ${category}
          ORDER BY updated_at DESC LIMIT ${limit}
        `)).rows
      : (await db.execute(sql`
          SELECT key, value, category, confidence FROM orb_memory
          ORDER BY updated_at DESC LIMIT ${limit}
        `)).rows;
    return (rows || []) as unknown as OrbMemoryEntry[];
  } catch (err: unknown) {
    logger.error("OrbMemory", `getOrbMemory error: ${errMsg(err)}`);
    return [];
  }
}

export async function searchOrbMemory(query: string, limit = 10): Promise<OrbMemoryEntry[]> {
  try {
    const rows = (await db.execute(sql`
      SELECT key, value, category, confidence FROM orb_memory
      WHERE key ILIKE ${"%" + query + "%"} OR value ILIKE ${"%" + query + "%"}
      ORDER BY confidence DESC, updated_at DESC LIMIT ${limit}
    `)).rows || [];
    return rows as unknown as OrbMemoryEntry[];
  } catch (err: unknown) {
    logger.error("OrbMemory", `searchOrbMemory error: ${errMsg(err)}`);
    return [];
  }
}

export async function upsertOrbMemory(entry: OrbMemoryEntry): Promise<void> {
  try {
    await db.execute(sql`
      INSERT INTO orb_memory (key, value, category, confidence, updated_at)
      VALUES (${entry.key}, ${entry.value}, ${entry.category}, ${entry.confidence ?? 1.0}, NOW())
      ON CONFLICT (key) DO UPDATE
      SET value = EXCLUDED.value, category = EXCLUDED.category,
          confidence = EXCLUDED.confidence, updated_at = NOW()
    `);
  } catch (err: unknown) {
    const msg = errMsg(err);
    if (msg.includes("orb_memory")) {
      await ensureOrbTables();
      try {
        await db.execute(sql`
          INSERT INTO orb_memory (key, value, category, confidence, updated_at)
          VALUES (${entry.key}, ${entry.value}, ${entry.category}, ${entry.confidence ?? 1.0}, NOW())
          ON CONFLICT (key) DO UPDATE
          SET value = EXCLUDED.value, category = EXCLUDED.category,
              confidence = EXCLUDED.confidence, updated_at = NOW()
        `);
      } catch (retryErr: unknown) {
        logger.warn("OrbMemory", `upsertOrbMemory retry failed: ${errMsg(retryErr)}`);
      }
    }
    logger.error("OrbMemory", `upsertOrbMemory error: ${msg}`);
  }
}

export async function getTopMemories(limit = 10): Promise<OrbMemoryEntry[]> {
  try {
    const rows = (await db.execute(sql`
      SELECT key, value, category, confidence FROM orb_memory
      ORDER BY confidence DESC, updated_at DESC LIMIT ${limit}
    `)).rows || [];
    return rows as unknown as OrbMemoryEntry[];
  } catch {
    return [];
  }
}

// Task #1538 — `recipientUserId` filtrerer feeden slik at en innlogget
// admin bare ser sine egne målrettede varsler + bredspektrede varsler
// (recipient_user_id IS NULL). Hvis ingen userId sendes inn (f.eks.
// interne kall), returneres bare bredspektrede varsler for å unngå
// utilsiktet lekkasje av brukerspesifikke varsler.
export async function getOrbNotifications(
  unreadOnly = true,
  recipientUserId?: string | null,
): Promise<Array<Record<string, unknown>>> {
  try {
    const userId = recipientUserId ?? null;
    // Task #1640 — Inkluder `acknowledged_by` / `acknowledged_at` slik at
    // orb-feeden i header-dropdownen kan vise "Kvittert ut av X kl. Y" i
    // stedet for å bare skjule raden når en annen admin tar ansvar. For
    // unread-feeden tar vi også med rader som nylig (siste 24t) er kvittert
    // ut, slik at hele teamet får samme situasjonsforståelse.
    const rows = unreadOnly
      ? (await db.execute(sql`
          SELECT id, type, title, message, severity, metadata, recipient_user_id,
                 created_at, acknowledged_at, acknowledged_by
          FROM orb_notifications
          WHERE (recipient_user_id IS NULL OR recipient_user_id = ${userId})
            AND (
              read = false
              OR acknowledged_at > NOW() - INTERVAL '24 hours'
            )
          ORDER BY (acknowledged_at IS NULL) DESC, created_at DESC
          LIMIT 10
        `)).rows
      : (await db.execute(sql`
          SELECT id, type, title, message, severity, metadata, recipient_user_id,
                 created_at, acknowledged_at, acknowledged_by
          FROM orb_notifications
          WHERE (recipient_user_id IS NULL OR recipient_user_id = ${userId})
          ORDER BY created_at DESC LIMIT 20
        `)).rows;
    return (rows || []) as Record<string, unknown>[];
  } catch {
    return [];
  }
}

// Task #1538 — Kvitterer ut alle orb-varsler knyttet til en gitt entitet
// (artikkel/ad_campaign). Brukes når redaktør åpner Article Hub /
// Kampanje-Hub eller skrur auto-sync på igjen. Returnerer antall rader
// som faktisk ble oppdatert. `recipientUserId` scoper ack til varsler
// som enten er bredspektret (NULL) eller eid av denne brukeren — slik
// at én admin ikke kvitterer ut en annen redaktørs private varsel.
export async function acknowledgeOrbNotificationsByEntity(
  entityType: "article" | "ad_campaign",
  entityId: string,
  type?: string,
  recipientUserId?: string | null,
  acknowledgedBy?: string | null,
): Promise<number> {
  try {
    const userId = recipientUserId ?? null;
    // Task #1607 — Hvis kalleren ikke eksplisitt sender `acknowledgedBy`
    // faller vi tilbake på `recipientUserId` siden hub-/un-pause-rutene
    // bruker innlogget bruker både til scoping og som ack-aktør.
    const ackBy = acknowledgedBy ?? recipientUserId ?? null;
    const res = type
      ? await db.execute(sql`
          UPDATE orb_notifications
          SET read = true,
              acknowledged_at = COALESCE(acknowledged_at, NOW()),
              acknowledged_by = COALESCE(acknowledged_by, ${ackBy})
          WHERE read = false
            AND type = ${type}
            AND metadata->>'entityType' = ${entityType}
            AND metadata->>'entityId' = ${entityId}
            AND (recipient_user_id IS NULL OR recipient_user_id = ${userId})
        `)
      : await db.execute(sql`
          UPDATE orb_notifications
          SET read = true,
              acknowledged_at = COALESCE(acknowledged_at, NOW()),
              acknowledged_by = COALESCE(acknowledged_by, ${ackBy})
          WHERE read = false
            AND metadata->>'entityType' = ${entityType}
            AND metadata->>'entityId' = ${entityId}
            AND (recipient_user_id IS NULL OR recipient_user_id = ${userId})
        `);
    return Number((res as unknown as { rowCount?: number }).rowCount ?? 0);
  } catch (err: unknown) {
    logger.warn("OrbMemory", `acknowledgeOrbNotificationsByEntity failed: ${errMsg(err)}`);
    return 0;
  }
}

// Task #1538 — Bredspektret «marker alle som lest» scopes også til
// kallerens varsler (egne + NULL-recipient).
export async function markNotificationsRead(recipientUserId?: string | null): Promise<void> {
  try {
    const userId = recipientUserId ?? null;
    await db.execute(sql`
      UPDATE orb_notifications SET read = true
      WHERE read = false
        AND (recipient_user_id IS NULL OR recipient_user_id = ${userId})
    `);
  } catch (err: unknown) {
    logger.warn("OrbMemory", `markNotificationsRead failed: ${errMsg(err)}`);
  }
}

export async function createOrbNotification(
  type: string,
  title: string,
  message: string,
  severity = "info",
  metadata?: Record<string, unknown>,
  recipientUserId?: string | null,
): Promise<void> {
  try {
    await db.execute(sql`
      INSERT INTO orb_notifications (type, title, message, severity, metadata, recipient_user_id)
      VALUES (
        ${type},
        ${title},
        ${message},
        ${severity},
        ${metadata ? JSON.stringify(metadata) : null}::jsonb,
        ${recipientUserId ?? null}
      )
    `);
  } catch (err: unknown) {
    logger.error("OrbMemory", `createOrbNotification error: ${errMsg(err)}`);
  }
}

export async function getOrbHistory(sessionId: string, limit = 30): Promise<Array<{ role: string; content: string }>> {
  try {
    const rows = (await db.execute(sql`
      SELECT role, content FROM orb_conversations
      WHERE session_id = ${sessionId}
      ORDER BY created_at DESC LIMIT ${limit}
    `)).rows || [];
    return (rows as Array<{ role: string; content: string }>).reverse();
  } catch {
    return [];
  }
}

export async function saveOrbMessage(sessionId: string, role: string, content: string, toolCalls?: unknown, metadata?: unknown): Promise<void> {
  try {
    await db.execute(sql`
      INSERT INTO orb_conversations (session_id, role, content, tool_calls, metadata)
      VALUES (${sessionId}, ${role}, ${content}, ${toolCalls ? JSON.stringify(toolCalls) : null}::jsonb, ${metadata ? JSON.stringify(metadata) : null}::jsonb)
    `);
  } catch (err: unknown) {
    logger.error("OrbMemory", `saveOrbMessage error: ${errMsg(err)}`);
  }
}

export async function ensureOrbTables(): Promise<void> {
  try {
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS orb_memory (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        key TEXT NOT NULL UNIQUE,
        value TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'general',
        confidence REAL DEFAULT 1.0,
        created_at TIMESTAMP DEFAULT NOW() NOT NULL,
        updated_at TIMESTAMP DEFAULT NOW() NOT NULL
      )
    `);
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS orb_conversations (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        session_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        tool_calls JSONB,
        metadata JSONB,
        created_at TIMESTAMP DEFAULT NOW() NOT NULL
      )
    `);
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS orb_notifications (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        type TEXT NOT NULL,
        title TEXT NOT NULL,
        message TEXT NOT NULL,
        severity TEXT NOT NULL DEFAULT 'info',
        read BOOLEAN NOT NULL DEFAULT false,
        metadata JSONB,
        created_at TIMESTAMP DEFAULT NOW() NOT NULL
      )
    `);
    // Task #666 — `acknowledged_at` lar admin manuelt kvittere ut et
    // varsel og samtidig nullstille tidsbasert cooldown for varsel-typen
    // (se `isInCooldown` i scheduler/novelty-quality-alerts.ts). Vi
    // bruker ALTER TABLE ADD COLUMN IF NOT EXISTS slik at eksisterende
    // miljøer migreres uten å kreve egne migrasjons-skript.
    await db.execute(sql`
      ALTER TABLE orb_notifications
        ADD COLUMN IF NOT EXISTS acknowledged_at TIMESTAMP
    `);
    // Task #1538 — `recipient_user_id` lar oss målrette varsler til
    // én bestemt admin (typisk siste editor av kilden) i stedet for å
    // spamme hele teamet. NULL = bredspektret (eksisterende oppførsel).
    await db.execute(sql`
      ALTER TABLE orb_notifications
        ADD COLUMN IF NOT EXISTS recipient_user_id VARCHAR
    `);
    // Task #1607 / Task #983 — `acknowledged_by` sporer hvilken admin
    // som faktisk kvitterte ut varselet (manuell eller auto-ack via
    // hub-åpning). Brukes for revisjon i superadmin-flaten OG for å
    // vise "kvittert ut av <bruker>" i QualityAlertsWidget slik at
    // andre admins ser hvem som tok ansvar. NULL = ikke ack'et enda
    // eller ack'et av et internt kall uten brukerkontekst.
    await db.execute(sql`
      ALTER TABLE orb_notifications
        ADD COLUMN IF NOT EXISTS acknowledged_by VARCHAR
    `);
    await db.execute(sql`
      CREATE INDEX IF NOT EXISTS orb_notifications_recipient_idx
        ON orb_notifications(recipient_user_id)
    `);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS orb_memory_key_idx ON orb_memory(key)`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS orb_conversations_session_idx ON orb_conversations(session_id)`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS orb_notifications_read_idx ON orb_notifications(read)`);
  } catch (err: unknown) {
    logger.error("OrbMemory", `ensureOrbTables error: ${errMsg(err)}`);
  }
}

/** Task #666 — Manuell ack av et orb-varsel. Setter både `read=true`
 *  (slik at varselet forsvinner fra unread-feeden) og
 *  `acknowledged_at = NOW()` slik at tidsbasert cooldown for samme type
 *  blir nullstilt (se `isInCooldown`). Returnerer antallet rader som
 *  faktisk ble oppdatert (0 hvis ID-en ikke fantes eller allerede var
 *  ack'et) — det lar API-et returnere 404/no-op-info til UI-en. */
export interface AcknowledgeOrbResult {
  /** Antall rader som faktisk ble oppdatert (0 hvis ID ikke fantes
   *  eller varselet allerede var ack'et). */
  rowCount: number;
  /** Tidspunktet varselet ble (eller tidligere har blitt) ack'et. */
  acknowledgedAt: string | null;
  /** Hvem som kvitterte ut (display name / e-post / userId). */
  acknowledgedBy: string | null;
}

/** Task #666 / Task #1607 / Task #983 — Manuell ack av et orb-varsel.
 *  Setter `read=true`, `acknowledged_at = NOW()` (slik at tidsbasert
 *  cooldown for samme type nullstilles, se `isInCooldown`) og lagrer
 *  hvem som kvitterte ut i `acknowledged_by` slik at superadmin og
 *  andre admins kan se navnet i UI-en. Returnerer ack-info så API-laget
 *  kan broadcaste videre. */
export async function acknowledgeOrbNotification(
  id: string,
  acknowledgedBy?: string | null,
): Promise<AcknowledgeOrbResult> {
  try {
    const actor = acknowledgedBy && acknowledgedBy.trim() ? acknowledgedBy.trim() : null;
    const res = await db.execute(sql`
      UPDATE orb_notifications
      SET read = true,
          acknowledged_at = COALESCE(acknowledged_at, NOW()),
          acknowledged_by = COALESCE(acknowledged_by, ${actor})
      WHERE id = ${id}
        AND acknowledged_at IS NULL
      RETURNING acknowledged_at, acknowledged_by
    `);
    const rowCount = Number((res as unknown as { rowCount?: number }).rowCount ?? 0);
    const updatedRow = (res.rows?.[0] ?? null) as
      | { acknowledged_at: Date | string | null; acknowledged_by: string | null }
      | null;

    let ackAt: Date | null = null;
    let ackBy: string | null = null;
    if (updatedRow) {
      ackAt = updatedRow.acknowledged_at
        ? (updatedRow.acknowledged_at instanceof Date
            ? updatedRow.acknowledged_at
            : new Date(updatedRow.acknowledged_at))
        : null;
      ackBy = updatedRow.acknowledged_by ?? null;
    } else {
      // Allerede ack'et: hent eksisterende verdier slik at vi kan
      // returnere dem til UI-laget uten en ekstra round-trip.
      const existingRes = await db.execute(sql`
        SELECT acknowledged_at, acknowledged_by
        FROM orb_notifications
        WHERE id = ${id}
        LIMIT 1
      `);
      const existing = (existingRes.rows?.[0] ?? null) as
        | { acknowledged_at: Date | string | null; acknowledged_by: string | null }
        | null;
      if (existing) {
        ackAt = existing.acknowledged_at
          ? (existing.acknowledged_at instanceof Date
              ? existing.acknowledged_at
              : new Date(existing.acknowledged_at))
          : null;
        ackBy = existing.acknowledged_by ?? null;
      }
    }

    return {
      rowCount,
      acknowledgedAt: ackAt && !Number.isNaN(ackAt.getTime()) ? ackAt.toISOString() : null,
      acknowledgedBy: ackBy,
    };
  } catch (err: unknown) {
    logger.error("OrbMemory", `acknowledgeOrbNotification error: ${errMsg(err)}`);
    return { rowCount: 0, acknowledgedAt: null, acknowledgedBy: null };
  }
}
