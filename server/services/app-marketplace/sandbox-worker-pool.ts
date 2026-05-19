// Task #2814 — Isolert worker-pool for sandbox-koden.
//
// Tidligere kjørte vi tredjeparts app-kode med `vm.runInContext` rett i
// admin-prosessen. CPU-timeout ble håndhevet av `vm.Script(..., {timeout})`,
// men minne-bruk var kun en best-effort delta-måling etter-faktum. Dette
// betydde at en ondsinnet app i prinsippet kunne spise heap eller blokkere
// event-loopen i admin-prosessen før vi rakk å reagere.
//
// Denne modulen flytter selve kjøringen til en pool av `worker_threads`
// med harde V8-grenser (`resourceLimits.maxOldGenerationSizeMb`). Hver
// worker har egen V8-isolate og eget heap-tak — går workeren OOM, krasjer
// den trygt med `ERR_WORKER_OUT_OF_MEMORY` uten å påvirke admin-API-et.
// `host-api`-kall serialiseres tilbake til foreldreprosessen via IPC,
// slik at DB-tilgang, scope-sjekk og audit-logg fortsatt skjer i admin-
// prosessen (workeren har ingen DB- eller secret-tilgang).
//
// Pool-størrelse: `SANDBOX_WORKER_POOL_SIZE` (default 2). Workere
// gjenbrukes på tvers av kall; ved error/OOM eller hard timeout blir
// workeren terminert og fjernet fra poolen.

import { Worker } from "node:worker_threads";

import { logger } from "../../logger";

// Bootstrap-skript som kjører inni hver worker. Holdes som streng slik at
// vi ikke trenger å bygge en separat fil i `dist/`-bundlen — workeren
// startes med `eval: true` og har full tilgang til Node sin innebygde
// `require()` siden default-modus er CommonJS.
const WORKER_SCRIPT = `
'use strict';
const vm = require('node:vm');
const { parentPort } = require('node:worker_threads');

let callSeq = 0;
const pending = new Map();

function safeJson(v) {
  try { return JSON.stringify(v); } catch { return String(v); }
}

function buildMatrixcore(scopes, installation, schema) {
  const callHost = (path, args) => new Promise((resolve, reject) => {
    const callId = ++callSeq;
    pending.set(callId, { resolve, reject });
    try {
      parentPort.postMessage({ type: 'host_call', callId, path, args });
    } catch (err) {
      pending.delete(callId);
      reject(err);
    }
  });
  const api = {
    scopes: scopes.slice(),
    installation: installation,
  };
  for (const key of Object.keys(schema)) {
    const node = schema[key];
    if (node === true) {
      api[key] = function () {
        return callHost([key], Array.prototype.slice.call(arguments));
      };
    } else if (Array.isArray(node)) {
      const ns = {};
      for (const m of node) {
        ns[m] = function () {
          return callHost([key, m], Array.prototype.slice.call(arguments));
        };
      }
      api[key] = ns;
    }
  }
  return api;
}

function sendResult(msg) {
  try {
    parentPort.postMessage(msg);
  } catch (err) {
    parentPort.postMessage({
      type: 'result',
      reqId: msg.reqId,
      ok: false,
      reason: 'script_error',
      error: 'result_not_serializable: ' + (err && err.message || String(err)),
      logs: [],
      memoryDeltaBytes: 0,
    });
  }
}

async function handleInvoke(msg) {
  const { reqId, code, input, scopes, installation, schema, cpuLimitMs } = msg;
  const startMem = process.memoryUsage().heapUsed;
  const logs = [];
  const matrixcore = buildMatrixcore(scopes, installation, schema);
  const sandbox = {
    matrixcore: matrixcore,
    __input: input,
    console: {
      log: function () {
        if (logs.length >= 100) return;
        const parts = Array.prototype.slice.call(arguments);
        const text = parts
          .map(function (p) { return typeof p === 'string' ? p : safeJson(p); })
          .join(' ')
          .slice(0, 1000);
        logs.push(text);
      },
    },
  };
  const ctx = vm.createContext(sandbox, {
    name: 'matrixcore-app-sandbox',
    codeGeneration: { strings: false, wasm: false },
  });
  let script;
  try {
    script = new vm.Script(code, { filename: 'extension.js' });
  } catch (err) {
    sendResult({
      type: 'result',
      reqId: reqId,
      ok: false,
      reason: 'compile_error',
      error: err && err.message || String(err),
      logs: logs,
      memoryDeltaBytes: 0,
    });
    return;
  }

  let result;
  let failure = null;
  try {
    const sync = script.runInContext(ctx, {
      timeout: cpuLimitMs,
      breakOnSigint: true,
    });
    if (sync && typeof sync.then === 'function') {
      result = await Promise.race([
        Promise.resolve(sync),
        new Promise(function (_, reject) {
          setTimeout(function () {
            reject(new Error('script execution timed out'));
          }, cpuLimitMs);
        }),
      ]);
    } else {
      result = sync;
    }
  } catch (err) {
    const m = err && err.message || String(err);
    let reason = 'script_error';
    if (err && err.code === 'scope_denied') reason = 'scope_denied';
    else if (/timed out|Script execution timed out/i.test(m)) reason = 'timeout';
    failure = { reason: reason, error: m };
  }

  const memoryDeltaBytes = process.memoryUsage().heapUsed - startMem;
  if (failure) {
    sendResult({
      type: 'result',
      reqId: reqId,
      ok: false,
      reason: failure.reason,
      error: failure.error,
      logs: logs,
      memoryDeltaBytes: memoryDeltaBytes,
    });
  } else {
    sendResult({
      type: 'result',
      reqId: reqId,
      ok: true,
      result: result,
      logs: logs,
      memoryDeltaBytes: memoryDeltaBytes,
    });
  }
}

parentPort.on('message', function (msg) {
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'host_reply') {
    const p = pending.get(msg.callId);
    if (!p) return;
    pending.delete(msg.callId);
    if (msg.ok) {
      p.resolve(msg.result);
    } else {
      const e = new Error(msg.error || 'host_call_failed');
      if (msg.code) e.code = msg.code;
      p.reject(e);
    }
    return;
  }
  if (msg.type === 'invoke') {
    handleInvoke(msg).catch(function (err) {
      sendResult({
        type: 'result',
        reqId: msg.reqId,
        ok: false,
        reason: 'script_error',
        error: err && err.message || String(err),
        logs: [],
        memoryDeltaBytes: 0,
      });
    });
  }
});
`;

export type HostCallDispatcher = (
  path: string[],
  args: unknown[],
) => Promise<unknown>;

export interface RunInWorkerArgs {
  code: string;
  input: unknown;
  scopes: string[];
  installation: { id: string; tenantId: string };
  /** Schema som beskriver hvilke host-API-funksjoner workeren skal
   *  eksponere på `matrixcore`. Verdier: `true` for top-level
   *  funksjoner (f.eks. `matrixcore.log`), `string[]` for navnerom
   *  med metode-navn (f.eks. `catalog: ["listProducts"]`). */
  schema: Record<string, true | string[]>;
  cpuLimitMs: number;
  hardTimeoutMs: number;
  memoryLimitMb: number;
  hostDispatch: HostCallDispatcher;
}

export type WorkerFailureReason =
  | "timeout"
  | "memory_exceeded"
  | "scope_denied"
  | "script_error"
  | "compile_error";

export interface RunInWorkerResult {
  ok: boolean;
  reason?: WorkerFailureReason;
  result?: unknown;
  error?: string;
  logs: string[];
  memoryDeltaBytes: number;
}

interface PoolEntry {
  worker: Worker;
  busy: boolean;
  errored: boolean;
  oom: boolean;
}

class SandboxWorkerPool {
  private pool: PoolEntry[] = [];
  private waiting: Array<() => void> = [];
  private reqSeq = 0;

  constructor(private readonly maxSize: number) {}

  private createEntry(memoryLimitMb: number): PoolEntry {
    const worker = new Worker(WORKER_SCRIPT, {
      eval: true,
      resourceLimits: {
        maxOldGenerationSizeMb: memoryLimitMb,
        maxYoungGenerationSizeMb: Math.max(16, Math.floor(memoryLimitMb / 4)),
      },
    });
    // unref slik at en idle worker ikke holder prosessen i live (viktig
    // for `node:test`-suiten og for graceful shutdown av admin).
    worker.unref();
    const entry: PoolEntry = { worker, busy: true, errored: false, oom: false };
    worker.on("error", (err: NodeJS.ErrnoException) => {
      entry.errored = true;
      if (err.code === "ERR_WORKER_OUT_OF_MEMORY") entry.oom = true;
      logger.warn("sandbox-worker/error", err.message || String(err));
    });
    worker.on("exit", () => {
      entry.errored = true;
      this.removeEntry(entry);
      this.notifyWaiter();
    });
    return entry;
  }

  private removeEntry(entry: PoolEntry) {
    const i = this.pool.indexOf(entry);
    if (i >= 0) this.pool.splice(i, 1);
  }

  private notifyWaiter() {
    const next = this.waiting.shift();
    if (next) next();
  }

  private async acquire(memoryLimitMb: number): Promise<PoolEntry> {
    while (true) {
      const free = this.pool.find((e) => !e.busy && !e.errored);
      if (free) {
        free.busy = true;
        return free;
      }
      if (this.pool.length < this.maxSize) {
        const entry = this.createEntry(memoryLimitMb);
        this.pool.push(entry);
        return entry;
      }
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    }
  }

  private release(entry: PoolEntry) {
    if (entry.errored) {
      this.removeEntry(entry);
    } else {
      entry.busy = false;
    }
    this.notifyWaiter();
  }

  async run(args: RunInWorkerArgs): Promise<RunInWorkerResult> {
    const entry = await this.acquire(args.memoryLimitMb);
    const reqId = ++this.reqSeq;

    return await new Promise<RunInWorkerResult>((resolve) => {
      let settled = false;

      const finish = (r: RunInWorkerResult) => {
        if (settled) return;
        settled = true;
        clearTimeout(hardTimer);
        entry.worker.off("message", onMessage);
        entry.worker.off("error", onError);
        if (entry.errored || entry.oom) {
          try {
            entry.worker.terminate().catch(() => {});
          } catch {}
          this.removeEntry(entry);
          this.notifyWaiter();
        } else {
          this.release(entry);
        }
        resolve(r);
      };

      const onMessage = (msg: any) => {
        if (!msg || typeof msg !== "object") return;
        if (msg.type === "host_call") {
          (async () => {
            try {
              const result = await args.hostDispatch(msg.path, msg.args || []);
              entry.worker.postMessage({
                type: "host_reply",
                callId: msg.callId,
                ok: true,
                result,
              });
            } catch (err: any) {
              entry.worker.postMessage({
                type: "host_reply",
                callId: msg.callId,
                ok: false,
                error: err?.message || String(err),
                code: err?.code,
              });
            }
          })();
          return;
        }
        if (msg.type === "result" && msg.reqId === reqId) {
          finish({
            ok: !!msg.ok,
            reason: msg.reason,
            result: msg.result,
            error: msg.error,
            logs: Array.isArray(msg.logs) ? msg.logs : [],
            memoryDeltaBytes: Number(msg.memoryDeltaBytes) || 0,
          });
        }
      };

      const onError = (err: NodeJS.ErrnoException) => {
        entry.errored = true;
        if (err.code === "ERR_WORKER_OUT_OF_MEMORY") entry.oom = true;
        finish({
          ok: false,
          reason: entry.oom ? "memory_exceeded" : "script_error",
          error: err.message || String(err),
          logs: [],
          memoryDeltaBytes: 0,
        });
      };

      const hardTimer = setTimeout(() => {
        entry.errored = true;
        try {
          entry.worker.terminate().catch(() => {});
        } catch {}
        finish({
          ok: false,
          reason: "timeout",
          error: "sandbox worker hard timeout",
          logs: [],
          memoryDeltaBytes: 0,
        });
      }, args.hardTimeoutMs);

      entry.worker.on("message", onMessage);
      entry.worker.on("error", onError);

      // Hold workeren i live så lenge vi venter på et resultat. `unref`
      // ble satt ved opprettelse for å unngå at idle-workere blokkerer
      // prosess-shutdown — under aktivt kall må vi `ref()` for at
      // event-loopen ikke skal avslutte før workeren svarer.
      try { entry.worker.ref(); } catch {}

      try {
        entry.worker.postMessage({
          type: "invoke",
          reqId,
          code: args.code,
          input: args.input,
          scopes: args.scopes,
          installation: args.installation,
          schema: args.schema,
          cpuLimitMs: args.cpuLimitMs,
        });
      } catch (err: any) {
        entry.errored = true;
        finish({
          ok: false,
          reason: "script_error",
          error: "invoke_post_failed: " + (err?.message || String(err)),
          logs: [],
          memoryDeltaBytes: 0,
        });
      }
    }).finally(() => {
      // Slipp prosess-referansen igjen så snart kallet er ferdig.
      try { entry.worker.unref(); } catch {}
    });
  }

  async shutdown(): Promise<void> {
    const entries = this.pool.splice(0);
    for (const e of entries) {
      try { await e.worker.terminate(); } catch {}
    }
    this.waiting.splice(0).forEach((n) => n());
  }
}

const DEFAULT_POOL_SIZE = Number(process.env.SANDBOX_WORKER_POOL_SIZE) || 2;

export const sandboxWorkerPool = new SandboxWorkerPool(DEFAULT_POOL_SIZE);
