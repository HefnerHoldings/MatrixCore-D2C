// Task #3116 — Tester for daglig prod-snapshot-jobben.
//
// Vi unngår å treffe ekte pg_dump eller driftsko-DB ved å injisere stubs
// via `__setSpawnForTesting` / `__setDispatcherForTesting` / `__setClockForTesting`.

import { test as nodeTest } from "node:test";
import { strict as assert } from "node:assert";
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  existsSync,
  rmSync,
} from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";

import {
  processProdSnapshotRefresh,
  __setSpawnForTesting,
  __setDispatcherForTesting,
  __setClockForTesting,
  __setBucketUploaderForTesting,
  __resetForTesting,
  type BucketUploaderLike,
} from "./prod-snapshot-refresh";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");

// --- Wiring-tester ---------------------------------------------------------

nodeTest("scheduler/index.ts importerer og kaller processProdSnapshotRefresh i runDailyTasks", () => {
  const src = readFileSync(path.join(ROOT, "server/scheduler/index.ts"), "utf8");
  assert.match(
    src,
    /await import\("\.\/prod-snapshot-refresh"\)\)\.processProdSnapshotRefresh\(\)|processProdSnapshotRefresh\b[\s\S]{0,200}prod-snapshot-refresh/,
    "scheduler/index.ts må importere og kalle processProdSnapshotRefresh",
  );
});

nodeTest("scheduler-listen registrerer ProdSnapshotRefresh i daily tasks-listen", () => {
  const src = readFileSync(path.join(ROOT, "server/scheduler/index.ts"), "utf8");
  assert.match(src, /"ProdSnapshotRefresh"/);
});

nodeTest("processRlsNightlyDryRun kaller processProdSnapshotRefresh før refresh-cmd", () => {
  const src = readFileSync(path.join(ROOT, "server/scheduler/rls-nightly-dry-run.ts"), "utf8");
  assert.match(src, /processProdSnapshotRefresh\s*\(/, "dry-run må kalle snapshot inline for ordering");
});

nodeTest("AlertKind prod_snapshot_failed er registrert i ALERT_KINDS", () => {
  const src = readFileSync(path.join(ROOT, "server/services/notifications/driftsko-alerts.ts"), "utf8");
  assert.match(src, /"prod_snapshot_failed"/);
  assert.match(src, /prod_snapshot_failed:\s*"Prod-snapshot feilet to dager på rad"/);
});

nodeTest("refresh-shadow-from-snapshot.sh finnes og er kjørbar", () => {
  const scriptPath = path.join(ROOT, "scripts/refresh-shadow-from-snapshot.sh");
  assert.ok(existsSync(scriptPath));
  const content = readFileSync(scriptPath, "utf8");
  assert.match(content, /pg_restore/);
  // Må peke på pointer-filen snapshot-jobben skriver.
  assert.match(content, /latest\.path/);
});

nodeTest("Task #3131 — refresh-shadow-skriptet håndterer signed URL i pointer-fila", () => {
  const scriptPath = path.join(ROOT, "scripts/refresh-shadow-from-snapshot.sh");
  const content = readFileSync(scriptPath, "utf8");
  // URL-case må trigge curl-nedlasting før pg_restore.
  assert.match(content, /http:\/\/\*\|https:\/\/\*/);
  assert.match(content, /curl[^a-zA-Z]/);
});

// --- Atferds-tester --------------------------------------------------------

function withEnv<T>(overrides: Record<string, string | undefined>, fn: () => Promise<T>): Promise<T> {
  const prev: Record<string, string | undefined> = {};
  for (const k of Object.keys(overrides)) prev[k] = process.env[k];
  for (const [k, v] of Object.entries(overrides)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  return fn().finally(() => {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
}

function freshTmpDir(prefix: string): string {
  const dir = path.join(os.tmpdir(), `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  mkdirSync(dir, { recursive: true });
  return dir;
}

nodeTest("hopper over når PROD_SNAPSHOT_ENABLED er false", async () => {
  __resetForTesting();
  const result = await withEnv(
    { PROD_SNAPSHOT_ENABLED: "false", PROD_SNAPSHOT_SOURCE_DB_URL: undefined },
    () => processProdSnapshotRefresh(),
  );
  assert.equal(result.status, "skipped");
});

nodeTest("hopper over når source-URL mangler", async () => {
  __resetForTesting();
  const result = await withEnv(
    { PROD_SNAPSHOT_ENABLED: "true", PROD_SNAPSHOT_SOURCE_DB_URL: undefined },
    () => processProdSnapshotRefresh(),
  );
  assert.equal(result.status, "skipped");
  assert.match(result.reason ?? "", /SOURCE_DB_URL/);
});

nodeTest("nekter å dumpe DB-navn som ser ut som shadow/test", async () => {
  __resetForTesting();
  const result = await withEnv(
    {
      PROD_SNAPSHOT_ENABLED: "true",
      PROD_SNAPSHOT_SOURCE_DB_URL: "postgresql://localhost/matrixcore_rls_shadow",
    },
    () => processProdSnapshotRefresh(),
  );
  assert.equal(result.status, "skipped");
  assert.match(result.reason ?? "", /shadow/);
});

nodeTest("kjører pg_dump med custom-format, exclude-table-data og latest-pointer", async () => {
  __resetForTesting();
  const tmpDir = freshTmpDir("prod-snap-ok");

  let spawnedCmd = "";
  let spawnedArgs: string[] = [];
  __setSpawnForTesting(async (cmd, args) => {
    spawnedCmd = cmd;
    spawnedArgs = args;
    // Simuler at pg_dump skrev en ekte fil.
    const fileArg = args.find((a) => a.startsWith("--file="));
    if (fileArg) {
      writeFileSync(fileArg.slice("--file=".length), "PGDMP-fake-dump");
    }
    return { code: 0, stdout: "", stderr: "" };
  });
  __setDispatcherForTesting(async () => ({ status: "sent", channels: [], errors: [] }));
  __setClockForTesting({ now: () => new Date("2026-05-23T03:00:00Z") });

  try {
    const result = await withEnv(
      {
        PROD_SNAPSHOT_ENABLED: "true",
        PROD_SNAPSHOT_SOURCE_DB_URL: "postgresql://prod-host/matrixcore_prod",
        PROD_SNAPSHOT_DEST_DIR: tmpDir,
        PROD_SNAPSHOT_EXCLUDE_TABLE_DATA: "connector_secrets,api_tokens",
      },
      () => processProdSnapshotRefresh(),
    );
    assert.equal(result.status, "ok");
    assert.equal(spawnedCmd, "pg_dump");
    assert.ok(spawnedArgs.includes("--format=custom"));
    assert.ok(spawnedArgs.includes("--exclude-table-data=connector_secrets"));
    assert.ok(spawnedArgs.includes("--exclude-table-data=api_tokens"));
    assert.ok(spawnedArgs.some((a) => a.startsWith("--file=") && a.includes("snapshot-")));
    // Latest-pointer skal peke på den nye dumpen.
    const pointer = readFileSync(path.join(tmpDir, "latest.path"), "utf8").trim();
    assert.ok(pointer.includes("snapshot-"));
    assert.equal(existsSync(pointer), true);
    // State.json skal nullstille consecutiveFailures.
    const state = JSON.parse(readFileSync(path.join(tmpDir, "state.json"), "utf8"));
    assert.equal(state.consecutiveFailures, 0);
    assert.equal(state.lastSuccessPath, pointer);
  } finally {
    __resetForTesting();
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

nodeTest("idempotent — andre kall samme UTC-dag returnerer already_done uten å re-dumpe", async () => {
  __resetForTesting();
  const tmpDir = freshTmpDir("prod-snap-idem");

  let spawnCount = 0;
  __setSpawnForTesting(async (_cmd, args) => {
    spawnCount += 1;
    const fileArg = args.find((a) => a.startsWith("--file="));
    if (fileArg) writeFileSync(fileArg.slice("--file=".length), "x");
    return { code: 0, stdout: "", stderr: "" };
  });
  __setDispatcherForTesting(async () => ({ status: "sent", channels: [], errors: [] }));
  __setClockForTesting({ now: () => new Date("2026-05-23T05:00:00Z") });

  try {
    const env = {
      PROD_SNAPSHOT_ENABLED: "true",
      PROD_SNAPSHOT_SOURCE_DB_URL: "postgresql://prod-host/matrixcore_prod",
      PROD_SNAPSHOT_DEST_DIR: tmpDir,
    };
    const first = await withEnv(env, () => processProdSnapshotRefresh());
    const second = await withEnv(env, () => processProdSnapshotRefresh());
    assert.equal(first.status, "ok");
    assert.equal(second.status, "already_done");
    assert.equal(spawnCount, 1, "andre kall samme dag skal IKKE re-spawne pg_dump");
  } finally {
    __resetForTesting();
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

nodeTest("teller consecutiveFailures, INGEN alarm ved første feil", async () => {
  __resetForTesting();
  const tmpDir = freshTmpDir("prod-snap-fail1");

  __setSpawnForTesting(async () => ({ code: 1, stdout: "", stderr: "kunne ikke koble til" }));
  const dispatchCalls: number[] = [];
  __setDispatcherForTesting(async () => {
    dispatchCalls.push(1);
    return { status: "sent", channels: [], errors: [] };
  });
  __setClockForTesting({ now: () => new Date("2026-05-23T03:00:00Z") });

  try {
    const result = await withEnv(
      {
        PROD_SNAPSHOT_ENABLED: "true",
        PROD_SNAPSHOT_SOURCE_DB_URL: "postgresql://prod-host/matrixcore_prod",
        PROD_SNAPSHOT_DEST_DIR: tmpDir,
      },
      () => processProdSnapshotRefresh(),
    );
    assert.equal(result.status, "failed");
    assert.equal(result.consecutiveFailures, 1);
    assert.equal(dispatchCalls.length, 0, "ingen alarm ved 1. feil — først ved 2. dag");
    const state = JSON.parse(readFileSync(path.join(tmpDir, "state.json"), "utf8"));
    assert.equal(state.consecutiveFailures, 1);
  } finally {
    __resetForTesting();
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

nodeTest("dispatcher prod_snapshot_failed når feiler to dager på rad", async () => {
  __resetForTesting();
  const tmpDir = freshTmpDir("prod-snap-fail2");

  // Seed state med 1 tidligere feil.
  writeFileSync(
    path.join(tmpDir, "state.json"),
    JSON.stringify({
      lastSuccessAt: null,
      lastSuccessPath: null,
      lastSuccessBytes: null,
      lastFailureAt: "2026-05-22T03:00:00Z",
      lastFailureMessage: "pg_dump exit 1",
      consecutiveFailures: 1,
    }),
  );

  __setSpawnForTesting(async () => ({ code: 1, stdout: "", stderr: "host unreachable" }));
  const dispatchCalls: Array<Record<string, unknown>> = [];
  __setDispatcherForTesting(async (params) => {
    dispatchCalls.push(params as unknown as Record<string, unknown>);
    return { status: "sent", channels: ["email"], errors: [] };
  });
  __setClockForTesting({ now: () => new Date("2026-05-23T03:00:00Z") });

  try {
    const result = await withEnv(
      {
        PROD_SNAPSHOT_ENABLED: "true",
        PROD_SNAPSHOT_SOURCE_DB_URL: "postgresql://prod-host/matrixcore_prod",
        PROD_SNAPSHOT_DEST_DIR: tmpDir,
      },
      () => processProdSnapshotRefresh(),
    );
    assert.equal(result.status, "failed");
    assert.equal(result.consecutiveFailures, 2);
    assert.equal(dispatchCalls.length, 1, "skal dispatche nøyaktig én alarm ved 2 feil på rad");
    const alert = dispatchCalls[0]!;
    assert.equal(alert.kind, "prod_snapshot_failed");
    assert.match(String(alert.entityKey), /^prod-snapshot\|\d{4}-\d{2}-\d{2}$/);
    assert.match(String(alert.message), /2 dager på rad/);
  } finally {
    __resetForTesting();
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

// --- Task #3131: bucket-opplasting ----------------------------------------

interface FakeBucket {
  uploader: BucketUploaderLike;
  uploads: Array<{ localPath: string; bucketName: string; objectName: string }>;
  signed: Array<{ bucketName: string; objectName: string; expiresAt: Date }>;
  deletes: Array<{ bucketName: string; objectName: string }>;
  existingObjects: string[];
  signFailures: number;
  uploadFailures: number;
}

function makeFakeBucketUploader(): FakeBucket {
  const fake = {
    uploads: [] as Array<{ localPath: string; bucketName: string; objectName: string }>,
    signed: [] as Array<{ bucketName: string; objectName: string; expiresAt: Date }>,
    deletes: [] as Array<{ bucketName: string; objectName: string }>,
    existingObjects: [] as string[],
    signFailures: 0,
    uploadFailures: 0,
  } as FakeBucket;
  fake.uploader = {
    async upload(localPath, t) {
      if (fake.uploadFailures > 0) {
        fake.uploadFailures -= 1;
        throw new Error("simulert opplastings-feil");
      }
      fake.uploads.push({ localPath, bucketName: t.bucketName, objectName: t.objectName });
      fake.existingObjects.push(t.objectName);
    },
    async signReadUrl(t) {
      if (fake.signFailures > 0) {
        fake.signFailures -= 1;
        throw new Error("simulert sign-feil");
      }
      fake.signed.push({ bucketName: t.bucketName, objectName: t.objectName, expiresAt: t.expiresAt });
      return `https://storage.googleapis.com/${t.bucketName}/${t.objectName}?X-Goog-Signature=fake`;
    },
    async listObjects({ prefix }) {
      return fake.existingObjects
        .filter((n) => n.startsWith(prefix))
        .map((n) => ({ name: n }));
    },
    async deleteObject(t) {
      fake.deletes.push(t);
      fake.existingObjects = fake.existingObjects.filter((n) => n !== t.objectName);
    },
  };
  return fake;
}

nodeTest("Task #3131 — laster opp til bucket og skriver signed URL i latest.path", async () => {
  __resetForTesting();
  const tmpDir = freshTmpDir("prod-snap-bucket-ok");

  __setSpawnForTesting(async (_cmd, args) => {
    const fileArg = args.find((a) => a.startsWith("--file="));
    if (fileArg) writeFileSync(fileArg.slice("--file=".length), "PGDMP");
    return { code: 0, stdout: "", stderr: "" };
  });
  __setDispatcherForTesting(async () => ({ status: "sent", channels: [], errors: [] }));
  __setClockForTesting({ now: () => new Date("2026-05-23T03:00:00Z") });

  const fake = makeFakeBucketUploader();
  __setBucketUploaderForTesting(fake.uploader);

  try {
    const result = await withEnv(
      {
        PROD_SNAPSHOT_ENABLED: "true",
        PROD_SNAPSHOT_SOURCE_DB_URL: "postgresql://prod-host/matrixcore_prod",
        PROD_SNAPSHOT_DEST_DIR: tmpDir,
        PROD_SNAPSHOT_OBJECT_STORAGE_PREFIX: "/my-bucket/prod-snapshots",
      },
      () => processProdSnapshotRefresh(),
    );
    assert.equal(result.status, "ok");
    assert.equal(fake.uploads.length, 1);
    assert.equal(fake.uploads[0]!.bucketName, "my-bucket");
    assert.match(fake.uploads[0]!.objectName, /^prod-snapshots\/snapshot-.*\.dump$/);
    assert.equal(fake.signed.length, 1);
    assert.equal(result.bucketObjectName, fake.uploads[0]!.objectName);
    assert.ok(result.signedUrl?.startsWith("https://"));
    // latest.path skal nå inneholde signed URL — ikke lokal sti.
    const pointer = readFileSync(path.join(tmpDir, "latest.path"), "utf8").trim();
    assert.equal(pointer, result.signedUrl);
    assert.ok(pointer.startsWith("https://"));
    // state.json reflekterer signed URL.
    const state = JSON.parse(readFileSync(path.join(tmpDir, "state.json"), "utf8"));
    assert.equal(state.lastSuccessPath, pointer);
    assert.equal(state.consecutiveFailures, 0);
  } finally {
    __resetForTesting();
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

nodeTest("Task #3131 — pruner gamle bucket-objekter til retention-count", async () => {
  __resetForTesting();
  const tmpDir = freshTmpDir("prod-snap-bucket-prune");

  __setSpawnForTesting(async (_cmd, args) => {
    const fileArg = args.find((a) => a.startsWith("--file="));
    if (fileArg) writeFileSync(fileArg.slice("--file=".length), "PGDMP");
    return { code: 0, stdout: "", stderr: "" };
  });
  __setDispatcherForTesting(async () => ({ status: "sent", channels: [], errors: [] }));
  __setClockForTesting({ now: () => new Date("2026-05-23T03:00:00Z") });

  const fake = makeFakeBucketUploader();
  // Pre-seed bucket med 5 eksisterende objekter (lex-sorterbare).
  fake.existingObjects.push(
    "prod-snapshots/snapshot-20260518T000000Z.dump",
    "prod-snapshots/snapshot-20260519T000000Z.dump",
    "prod-snapshots/snapshot-20260520T000000Z.dump",
    "prod-snapshots/snapshot-20260521T000000Z.dump",
    "prod-snapshots/snapshot-20260522T000000Z.dump",
  );
  __setBucketUploaderForTesting(fake.uploader);

  try {
    const result = await withEnv(
      {
        PROD_SNAPSHOT_ENABLED: "true",
        PROD_SNAPSHOT_SOURCE_DB_URL: "postgresql://prod-host/matrixcore_prod",
        PROD_SNAPSHOT_DEST_DIR: tmpDir,
        PROD_SNAPSHOT_OBJECT_STORAGE_PREFIX: "/my-bucket/prod-snapshots",
        PROD_SNAPSHOT_RETENTION_COUNT: "3",
      },
      () => processProdSnapshotRefresh(),
    );
    assert.equal(result.status, "ok");
    // 5 gamle + 1 ny = 6. Beholde 3 nyeste = slett 3.
    assert.equal(result.prunedBucketObjects, 3);
    assert.equal(fake.deletes.length, 3);
    // De tre eldste skal være slettet.
    const deletedNames = fake.deletes.map((d) => d.objectName).sort();
    assert.deepEqual(deletedNames, [
      "prod-snapshots/snapshot-20260518T000000Z.dump",
      "prod-snapshots/snapshot-20260519T000000Z.dump",
      "prod-snapshots/snapshot-20260520T000000Z.dump",
    ]);
  } finally {
    __resetForTesting();
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

nodeTest("Task #3131 — bucket-opplastings-feil markerer jobben som failed og teller consecutive", async () => {
  __resetForTesting();
  const tmpDir = freshTmpDir("prod-snap-bucket-fail");

  __setSpawnForTesting(async (_cmd, args) => {
    const fileArg = args.find((a) => a.startsWith("--file="));
    if (fileArg) writeFileSync(fileArg.slice("--file=".length), "PGDMP");
    return { code: 0, stdout: "", stderr: "" };
  });
  __setDispatcherForTesting(async () => ({ status: "sent", channels: [], errors: [] }));
  __setClockForTesting({ now: () => new Date("2026-05-23T03:00:00Z") });

  const fake = makeFakeBucketUploader();
  fake.uploadFailures = 1;
  __setBucketUploaderForTesting(fake.uploader);

  try {
    const result = await withEnv(
      {
        PROD_SNAPSHOT_ENABLED: "true",
        PROD_SNAPSHOT_SOURCE_DB_URL: "postgresql://prod-host/matrixcore_prod",
        PROD_SNAPSHOT_DEST_DIR: tmpDir,
        PROD_SNAPSHOT_OBJECT_STORAGE_PREFIX: "/my-bucket/prod-snapshots",
      },
      () => processProdSnapshotRefresh(),
    );
    assert.equal(result.status, "failed");
    assert.match(result.reason ?? "", /bucket_upload_failed/);
    assert.equal(result.consecutiveFailures, 1);
    const state = JSON.parse(readFileSync(path.join(tmpDir, "state.json"), "utf8"));
    assert.equal(state.consecutiveFailures, 1);
    assert.match(state.lastFailureMessage, /bucket_upload_failed/);
  } finally {
    __resetForTesting();
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

nodeTest("Task #3131 — ugyldig prefix faller tilbake til lokal-fil-modus", async () => {
  __resetForTesting();
  const tmpDir = freshTmpDir("prod-snap-bucket-badpref");

  __setSpawnForTesting(async (_cmd, args) => {
    const fileArg = args.find((a) => a.startsWith("--file="));
    if (fileArg) writeFileSync(fileArg.slice("--file=".length), "PGDMP");
    return { code: 0, stdout: "", stderr: "" };
  });
  __setDispatcherForTesting(async () => ({ status: "sent", channels: [], errors: [] }));
  __setClockForTesting({ now: () => new Date("2026-05-23T03:00:00Z") });

  // Sett uploader for å fange opp utilsiktet bruk.
  const fake = makeFakeBucketUploader();
  __setBucketUploaderForTesting(fake.uploader);

  try {
    const result = await withEnv(
      {
        PROD_SNAPSHOT_ENABLED: "true",
        PROD_SNAPSHOT_SOURCE_DB_URL: "postgresql://prod-host/matrixcore_prod",
        PROD_SNAPSHOT_DEST_DIR: tmpDir,
        // Mangler ledende '/', skal bli ignorert med warning.
        PROD_SNAPSHOT_OBJECT_STORAGE_PREFIX: "my-bucket/prod-snapshots",
      },
      () => processProdSnapshotRefresh(),
    );
    assert.equal(result.status, "ok");
    assert.equal(fake.uploads.length, 0, "ingen opplasting når prefix er ugyldig");
    assert.equal(result.signedUrl, undefined);
    // latest.path skal være lokal sti.
    const pointer = readFileSync(path.join(tmpDir, "latest.path"), "utf8").trim();
    assert.ok(pointer.includes("snapshot-"));
    assert.equal(existsSync(pointer), true);
  } finally {
    __resetForTesting();
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

nodeTest("Task #3131 — idempotent same-day re-run når lastSuccessPath er signed URL", async () => {
  __resetForTesting();
  const tmpDir = freshTmpDir("prod-snap-bucket-idem");

  // Seed state med en signed URL fra "tidligere i dag".
  writeFileSync(
    path.join(tmpDir, "state.json"),
    JSON.stringify({
      lastSuccessAt: "2026-05-23T01:00:00Z",
      lastSuccessPath: "https://storage.googleapis.com/my-bucket/prod-snapshots/snapshot-20260523T010000Z.dump?sig=x",
      lastSuccessBytes: 1234,
      lastFailureAt: null,
      lastFailureMessage: null,
      consecutiveFailures: 0,
    }),
  );

  let spawnCount = 0;
  __setSpawnForTesting(async () => {
    spawnCount += 1;
    return { code: 0, stdout: "", stderr: "" };
  });
  __setDispatcherForTesting(async () => ({ status: "sent", channels: [], errors: [] }));
  __setClockForTesting({ now: () => new Date("2026-05-23T05:00:00Z") });

  try {
    const result = await withEnv(
      {
        PROD_SNAPSHOT_ENABLED: "true",
        PROD_SNAPSHOT_SOURCE_DB_URL: "postgresql://prod-host/matrixcore_prod",
        PROD_SNAPSHOT_DEST_DIR: tmpDir,
        PROD_SNAPSHOT_OBJECT_STORAGE_PREFIX: "/my-bucket/prod-snapshots",
      },
      () => processProdSnapshotRefresh(),
    );
    assert.equal(result.status, "already_done");
    assert.equal(spawnCount, 0, "skal ikke re-dumpe når URL-pointer fra samme dag finnes");
  } finally {
    __resetForTesting();
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

nodeTest("pruner gamle snapshot-er — beholder retention-count nyeste", async () => {
  __resetForTesting();
  const tmpDir = freshTmpDir("prod-snap-prune");

  // Pre-skap 5 eksisterende snapshots — lex sortable timestamps.
  for (const ts of ["20260518T000000Z", "20260519T000000Z", "20260520T000000Z", "20260521T000000Z", "20260522T000000Z"]) {
    writeFileSync(path.join(tmpDir, `snapshot-${ts}.dump`), "old");
  }

  __setSpawnForTesting(async (_cmd, args) => {
    const fileArg = args.find((a) => a.startsWith("--file="));
    if (fileArg) writeFileSync(fileArg.slice("--file=".length), "new");
    return { code: 0, stdout: "", stderr: "" };
  });
  __setDispatcherForTesting(async () => ({ status: "sent", channels: [], errors: [] }));
  __setClockForTesting({ now: () => new Date("2026-05-23T03:00:00Z") });

  try {
    const result = await withEnv(
      {
        PROD_SNAPSHOT_ENABLED: "true",
        PROD_SNAPSHOT_SOURCE_DB_URL: "postgresql://prod-host/matrixcore_prod",
        PROD_SNAPSHOT_DEST_DIR: tmpDir,
        PROD_SNAPSHOT_RETENTION_COUNT: "3",
      },
      () => processProdSnapshotRefresh(),
    );
    assert.equal(result.status, "ok");
    // Etter prune: 3 nyeste + den nye = 3. (Vi har 6 totalt, beholder 3.)
    assert.equal(result.prunedSnapshots, 3);
    assert.equal(existsSync(path.join(tmpDir, "snapshot-20260518T000000Z.dump")), false);
    assert.equal(existsSync(path.join(tmpDir, "snapshot-20260522T000000Z.dump")), true);
  } finally {
    __resetForTesting();
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
