// Task #454 — Backup-kjører for kritiske tabeller.
//
// Hver backup leser et begrenset utsnitt (siste 90 dager / 1 år) fra
// kilden og lagrer CSV-en direkte i `backup_jobs.content` for nedlastning
// fra admin-UI. Vi holder bare 30 nyeste pr. type — eldre slettes ved
// hver kjøring så DB-en ikke vokser ukontrollert.
import { db } from "../db";
import { eq, desc, sql } from "drizzle-orm";
import { backupJobs, type BackupJob, type BackupKind } from "@shared/schema";
import { createHash } from "crypto";
import { logger } from "../logger";

const KEEP_RECENT = 30;

interface BackupSpec {
  fileName: (date: Date) => string;
  fetch: () => Promise<Array<Record<string, unknown>>>;
}

const SPECS: Record<BackupKind, BackupSpec> = {
  orders: {
    fileName: (d) => `ordre-${iso(d)}.csv`,
    async fetch() {
      const rows = await db.execute(sql`
        SELECT id, order_number, phone, email, first_name, last_name,
               order_value, status, source, created_at
        FROM orders
        WHERE created_at > NOW() - INTERVAL '90 days'
        ORDER BY created_at DESC
        LIMIT 50000
      `);
      return rows.rows as Array<Record<string, unknown>>;
    },
  },
  customers: {
    fileName: (d) => `kunder-${iso(d)}.csv`,
    async fetch() {
      const rows = await db.execute(sql`
        SELECT id, phone, email, first_name, last_name, total_orders,
               total_revenue, rfm_segment, created_at
        FROM customers
        ORDER BY created_at DESC
        LIMIT 100000
      `);
      return rows.rows as Array<Record<string, unknown>>;
    },
  },
  accounting: {
    fileName: (d) => `regnskap-${iso(d)}.csv`,
    async fetch() {
      // accounting_journal er den primære bilagstabellen i denne plattformen.
      // Hvis tabellen ikke finnes (ikke pushet enda) returnerer vi tom liste.
      try {
        const rows = await db.execute(sql`
          SELECT * FROM accounting_journal
          WHERE created_at > NOW() - INTERVAL '365 days'
          ORDER BY created_at DESC
          LIMIT 50000
        `);
        return rows.rows as Array<Record<string, unknown>>;
      } catch (err) {
        logger.warn("DriftBackup", "accounting_journal mangler — eksporterer 0 rader", { error: String(err) });
        return [];
      }
    },
  },
};

function iso(d: Date): string {
  return d.toISOString().replace(/[:.]/g, "-").replace("T", "_").slice(0, 19);
}

function toCsv(rows: Array<Record<string, unknown>>): string {
  if (rows.length === 0) return "";
  const cols = Object.keys(rows[0]);
  const escape = (v: unknown): string => {
    if (v === null || v === undefined) return "";
    const s = v instanceof Date ? v.toISOString() : String(v);
    if (s.includes(",") || s.includes('"') || s.includes("\n")) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const lines = [cols.join(",")];
  for (const r of rows) lines.push(cols.map((c) => escape(r[c])).join(","));
  return lines.join("\n");
}

export async function runBackup(kind: BackupKind, triggeredBy: string = "manual"): Promise<BackupJob> {
  const spec = SPECS[kind];
  if (!spec) throw new Error(`Ukjent backup-type: ${kind}`);

  const startedAt = new Date();
  const [job] = await db.insert(backupJobs).values({
    kind,
    status: "running",
    triggeredBy,
    startedAt,
  }).returning();

  try {
    const rows = await spec.fetch();
    const csv = toCsv(rows);
    const sha = createHash("sha256").update(csv).digest("hex");
    const completedAt = new Date();
    const fileName = spec.fileName(startedAt);
    const [updated] = await db.update(backupJobs)
      .set({
        status: "ok",
        fileName,
        content: csv,
        sizeBytes: Buffer.byteLength(csv, "utf8"),
        rowCount: rows.length,
        contentSha256: sha,
        completedAt,
      })
      .where(eq(backupJobs.id, job.id))
      .returning();

    // Behold kun de KEEP_RECENT nyeste pr. type.
    await pruneOlder(kind);
    return updated;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const [updated] = await db.update(backupJobs)
      .set({ status: "failed", error: msg, completedAt: new Date() })
      .where(eq(backupJobs.id, job.id))
      .returning();
    throw Object.assign(new Error(msg), { backup: updated });
  }
}

async function pruneOlder(kind: BackupKind): Promise<void> {
  const all = await db.select({ id: backupJobs.id })
    .from(backupJobs)
    .where(eq(backupJobs.kind, kind))
    .orderBy(desc(backupJobs.startedAt));
  const toDelete = all.slice(KEEP_RECENT).map((r) => r.id);
  if (toDelete.length === 0) return;
  await db.execute(sql`DELETE FROM backup_jobs WHERE id = ANY(${toDelete})`);
}

export async function getBackupContent(id: string): Promise<{ fileName: string; content: string } | null> {
  const [row] = await db.select().from(backupJobs).where(eq(backupJobs.id, id));
  if (!row || !row.content) return null;
  return { fileName: row.fileName ?? `${row.kind}.csv`, content: row.content };
}

export async function getLatestBackupPerKind(): Promise<Record<BackupKind, BackupJob | null>> {
  const out: Record<BackupKind, BackupJob | null> = { orders: null, customers: null, accounting: null };
  for (const kind of Object.keys(SPECS) as BackupKind[]) {
    const [row] = await db.select()
      .from(backupJobs)
      .where(eq(backupJobs.kind, kind))
      .orderBy(desc(backupJobs.startedAt))
      .limit(1);
    out[kind] = row ?? null;
  }
  return out;
}
