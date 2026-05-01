#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { createRequire } from "node:module";
const require_ = createRequire(import.meta.url);

// drizzle-kit 0.31.x intentionally hides `pgPushIntrospect` from its public
// `api` surface. We need it to introspect the live ephemeral DB after each
// migration, so we patch the bundled api.js once if the export is missing.
// The patch is non-invasive: it just adds the symbol to the existing export
// table that already references the function internally.
function ensurePgPushIntrospectExport() {
  const apiPath = require_.resolve("drizzle-kit/api");
  const src = readFileSync(apiPath, "utf8");
  if (src.includes("pgPushIntrospect: () => pgPushIntrospect")) return;
  const marker = "upPgSnapshot: () => upPgSnapshot";
  if (!src.includes(marker)) {
    throw new Error(
      "Could not find anchor to inject pgPushIntrospect export in drizzle-kit/api.js. " +
        "Adapt scripts/build_snapshots.mjs to a newer drizzle-kit."
    );
  }
  const patched = src.replace(
    marker,
    `${marker},\n  pgPushIntrospect: () => pgPushIntrospect`
  );
  writeFileSync(apiPath, patched);
  console.log("Patched drizzle-kit/api.js to expose pgPushIntrospect.");
}
ensurePgPushIntrospectExport();

const { generateMigration, pgPushIntrospect } = require_("drizzle-kit/api");

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const META = join(ROOT, "migrations", "meta");

const PG_BIN = "/nix/store/bgwr5i8jf8jpg75rr53rz3fqv5k8yrwp-postgresql-16.10/bin";
const PGDATA = "/tmp/snapshot_pg";
const PGSOCK = "/tmp/snapshot_pgsock";
const PGPORT = 5599;

function run(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, { encoding: "utf8", ...opts });
  if (res.status !== 0) {
    throw new Error(
      `${cmd} ${args.join(" ")} failed (status ${res.status}):\n${res.stdout}\n${res.stderr}`
    );
  }
  return res.stdout;
}

function startPg() {
  rmSync(PGDATA, { recursive: true, force: true });
  rmSync(PGSOCK, { recursive: true, force: true });
  mkdirSync(PGSOCK, { recursive: true });
  run(join(PG_BIN, "initdb"), ["-D", PGDATA, "-U", "postgres", "-A", "trust", "--no-locale", "--encoding=UTF8"]);
  // Tune for speed (ephemeral disposable DB).
  const out = spawnSync(join(PG_BIN, "pg_ctl"), [
    "-D", PGDATA,
    "-l", "/tmp/pg.log",
    "-o", `-k ${PGSOCK} -h '' -p ${PGPORT} -F -c synchronous_commit=off -c fsync=off -c full_page_writes=off`,
    "-w",
    "start",
  ], { encoding: "utf8" });
  if (out.status !== 0) throw new Error(`pg_ctl start failed:\n${out.stdout}\n${out.stderr}\n${readFileSync("/tmp/pg.log", "utf8")}`);
}

function stopPg() {
  try {
    spawnSync(join(PG_BIN, "pg_ctl"), ["-D", PGDATA, "-m", "immediate", "stop"], { encoding: "utf8" });
  } catch {}
}

async function makeClient(database) {
  const client = new Client({
    host: PGSOCK,
    port: PGPORT,
    user: "postgres",
    database,
  });
  await client.connect();
  return client;
}

async function applyMigrationFile(client, sqlPath) {
  const raw = readFileSync(sqlPath, "utf8");
  const stmts = raw.split("--> statement-breakpoint").map((s) => s.trim()).filter(Boolean);
  for (const stmt of stmts) {
    await client.query(stmt);
  }
}

async function introspect(client) {
  // Adapt pg client into the shape pgPushIntrospect expects.
  const db = {
    query: async (query, params) => {
      const res = await client.query(query, params);
      return res.rows;
    },
  };
  // Silence the spinner output drizzle-kit emits.
  const origStderr = process.stderr.write.bind(process.stderr);
  const origStdout = process.stdout.write.bind(process.stdout);
  process.stderr.write = () => true;
  process.stdout.write = (chunk, ...rest) => {
    const s = chunk?.toString?.() ?? "";
    if (s.includes("Pulling schema")) return true;
    return origStdout(chunk, ...rest);
  };
  try {
    const { schema } = await pgPushIntrospect(db, [], ["public"], undefined);
    return schema;
  } finally {
    process.stderr.write = origStderr;
    process.stdout.write = origStdout;
  }
}

const MIGRATIONS = [
  { idx: 0, tag: "0000_organic_blob" },
  { idx: 1, tag: "0001_lucky_silver_centurion" },
  { idx: 2, tag: "0002_sync_performance_analytics" },
  { idx: 3, tag: "0003_blueprints_and_visual_engine" },
  { idx: 4, tag: "0004_sync_remaining_schema_tables" },
  { idx: 5, tag: "0005_product_inventory" },
  { idx: 6, tag: "0006_order_items" },
  { idx: 7, tag: "0007_subscription_campaigns" },
  { idx: 8, tag: "0008_renewal_runs" },
  { idx: 9, tag: "0009_connector_foundation" },
  { idx: 10, tag: "0010_consent_log_is_current" },
  { idx: 11, tag: "0011_orders_invoicing_columns" },
];

const EMPTY_SNAPSHOT = {
  id: "00000000-0000-0000-0000-000000000000",
  prevId: "00000000-0000-0000-0000-000000000000",
  version: "7",
  dialect: "postgresql",
  tables: {},
  enums: {},
  schemas: {},
  sequences: {},
  roles: {},
  policies: {},
  views: {},
  _meta: { schemas: {}, tables: {}, columns: {} },
};

async function main() {
  console.log("Starting Postgres...");
  startPg();
  process.on("exit", stopPg);

  try {
    // Create db
    {
      const c = await makeClient("postgres");
      await c.query("DROP DATABASE IF EXISTS snap;");
      await c.query("CREATE DATABASE snap;");
      await c.end();
    }

    const dbUrl = `postgresql://postgres@localhost:${PGPORT}/snap?host=${PGSOCK}`;
    const client = await makeClient("snap");

    // Step 1: Generate 0000_organic_blob.sql from snapshot if missing
    const sql0000Path = join(ROOT, "migrations", "0000_organic_blob.sql");
    const snap0000 = JSON.parse(readFileSync(join(META, "0000_snapshot.json"), "utf8"));
    if (!existsSync(sql0000Path)) {
      console.log("Generating 0000_organic_blob.sql from snapshot...");
      const stmts = await generateMigration(EMPTY_SNAPSHOT, snap0000);
      const sql = stmts.join("\n--> statement-breakpoint\n") + (stmts.length ? "\n" : "");
      writeFileSync(sql0000Path, sql);
      console.log(`Wrote ${sql0000Path} (${stmts.length} statements)`);
    }

    // Step 2: Apply migrations and snapshot intermediate states
    // Existing ids for 0-2; we'll generate fresh deterministic ids for 3-11 only if needed
    // Reuse ids already on disk so resumed runs keep the chain stable. Only
    // mint fresh UUIDs for snapshots that have not been written yet.
    const allIds = {};
    for (let n = 0; n <= 11; n++) {
      const p = join(META, `${String(n).padStart(4, "0")}_snapshot.json`);
      if (existsSync(p)) {
        allIds[n] = JSON.parse(readFileSync(p, "utf8")).id;
      } else {
        allIds[n] = randomUUID();
      }
    }

    for (const m of MIGRATIONS) {
      const sqlPath = join(ROOT, "migrations", `${m.tag}.sql`);
      console.log(`Applying ${m.tag}...`);
      await applyMigrationFile(client, sqlPath);

      if (m.idx >= 3) {
        const outPath = join(META, `${String(m.idx).padStart(4, "0")}_snapshot.json`);
        if (existsSync(outPath)) {
          console.log(`Skipping ${outPath} (exists)`);
          continue;
        }
        const pulled = await introspect(client);
        const targetSnap = {
          ...pulled,
          id: allIds[m.idx],
          prevId: allIds[m.idx - 1],
        };
        writeFileSync(outPath, JSON.stringify(targetSnap, null, 2) + "\n");
        console.log(`Wrote ${outPath}`);
      }
    }

    await client.end();
    console.log("Done.");
  } finally {
    stopPg();
  }
}

main().catch((err) => {
  console.error(err);
  stopPg();
  process.exit(1);
});
