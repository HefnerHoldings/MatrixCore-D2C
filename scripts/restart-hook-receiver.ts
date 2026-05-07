// Task #1381 — Innebygd webhook-mottaker for storefront-restart-hooken.
//
// Drift-guiden (docs/architecture/15-storefront-restart-hook.md) anbefaler å
// eksponere orchestratoren bak en HTTPS-endepunkt. For team som ikke har
// Replit Deployments redeploy API tilgjengelig (selv-hostet PM2 / systemd /
// docker compose) gir denne mottakeren et ferdig stykke kode de kan kjøre på
// orchestrator-VM-en. Den:
//
//   1. Lytter på et konfigurerbart HTTP-port og path.
//   2. Validerer Bearer-token mot RESTART_HOOK_RECEIVER_TOKEN.
//   3. Logger payload-feltene + user-agent til stdout (strukturert JSON)
//      og til en append-only audit-fil (RESTART_HOOK_RECEIVER_AUDIT_LOG).
//   4. Kjører en konfigurerbar restart-kommando (RESTART_HOOK_RECEIVER_COMMAND),
//      f.eks. `systemctl restart storefront-royal-tan` eller
//      `pm2 restart storefront`.
//   5. Svarer 202 Accepted før kommandoen er ferdig (admin venter selv på
//      /healthz etterpå), eller 4xx/5xx hvis valideringen feiler.
//
// HTTPS-terminering forutsettes gjort av en reverse proxy (nginx/Caddy/
// Cloudflare) foran mottakeren — admin-SSRF-guarden krever https:// på
// hook-URL-en. Dette holder mottaker-koden enkel og lett-revisert.
//
// Bruk:
//   RESTART_HOOK_RECEIVER_TOKEN="<32+ tegn token>" \
//   RESTART_HOOK_RECEIVER_COMMAND="systemctl restart storefront-royal-tan" \
//   RESTART_HOOK_RECEIVER_PORT=8910 \
//   npx tsx scripts/restart-hook-receiver.ts
//
// Konfigurer admin-deploymentens secrets:
//   STOREFRONT_RESTART_HOOK_URL="https://ops.royaltan.no/hooks/storefront-restart"
//   STOREFRONT_RESTART_HOOK_TOKEN="<samme token som RESTART_HOOK_RECEIVER_TOKEN>"
//
// Payload-format som matches (server/routes/admin-storefront-deploy.ts):
//   { reason, adminUser, adminBaseUrl, frontSlug, requestedAt }

import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { spawn } from "node:child_process";
import { appendFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";

interface ReceiverConfig {
  port: number;
  host: string;
  path: string;
  token: string | null;
  command: string;
  shell: string;
  method: string;
  auditLogPath: string;
  rateLimitPerMinute: number;
  bodyLimitBytes: number;
}

function readConfig(): ReceiverConfig {
  const port = Number.parseInt(process.env.RESTART_HOOK_RECEIVER_PORT ?? "8910", 10);
  if (!Number.isFinite(port) || port < 1 || port > 65535) {
    throw new Error(`Ugyldig RESTART_HOOK_RECEIVER_PORT: ${process.env.RESTART_HOOK_RECEIVER_PORT}`);
  }
  const command = (process.env.RESTART_HOOK_RECEIVER_COMMAND ?? "").trim();
  if (!command) {
    throw new Error(
      "RESTART_HOOK_RECEIVER_COMMAND er påkrevd (f.eks. 'systemctl restart storefront-royal-tan').",
    );
  }
  const token = (process.env.RESTART_HOOK_RECEIVER_TOKEN ?? "").trim() || null;
  if (!token) {
    // Bevisst fail-loud: en hook uten token er en åpen restart-knapp på internett.
    throw new Error(
      "RESTART_HOOK_RECEIVER_TOKEN er påkrevd (≥ 32 tegn anbefales). Sett samme verdi som STOREFRONT_RESTART_HOOK_TOKEN på admin-deploymenten.",
    );
  }
  if (token.length < 16) {
    throw new Error("RESTART_HOOK_RECEIVER_TOKEN må være minst 16 tegn (32+ anbefales).");
  }
  return {
    port,
    host: process.env.RESTART_HOOK_RECEIVER_HOST ?? "0.0.0.0",
    path: process.env.RESTART_HOOK_RECEIVER_PATH ?? "/hooks/storefront-restart",
    token,
    command,
    shell: process.env.RESTART_HOOK_RECEIVER_SHELL ?? "/bin/sh",
    method: (process.env.RESTART_HOOK_RECEIVER_METHOD ?? "POST").toUpperCase(),
    auditLogPath:
      process.env.RESTART_HOOK_RECEIVER_AUDIT_LOG ?? "./logs/restart-hook-receiver.log",
    rateLimitPerMinute: Math.max(
      1,
      Number.parseInt(process.env.RESTART_HOOK_RECEIVER_RATE_LIMIT ?? "10", 10) || 10,
    ),
    bodyLimitBytes: Math.max(
      1024,
      Number.parseInt(process.env.RESTART_HOOK_RECEIVER_BODY_LIMIT ?? "16384", 10) || 16384,
    ),
  };
}

function jsonLog(level: "info" | "warn" | "error", message: string, extra: Record<string, unknown> = {}): void {
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    level,
    tag: "RestartHookReceiver",
    message,
    ...extra,
  });
  if (level === "error") console.error(line);
  else console.log(line);
}

async function appendAudit(path: string, entry: Record<string, unknown>): Promise<void> {
  try {
    await mkdir(dirname(path), { recursive: true });
    await appendFile(path, `${JSON.stringify({ ts: new Date().toISOString(), ...entry })}\n`, "utf8");
  } catch (err) {
    jsonLog("error", "Kunne ikke skrive audit-log", {
      path,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

function clientIp(req: IncomingMessage): string {
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.length > 0) return fwd.split(",")[0]!.trim();
  return req.socket.remoteAddress ?? "unknown";
}

function timingSafeEqualString(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function extractBearer(req: IncomingMessage): string | null {
  const auth = req.headers.authorization;
  if (typeof auth !== "string") return null;
  const m = auth.match(/^Bearer\s+(.+)$/i);
  return m ? m[1]!.trim() : null;
}

async function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on("data", (chunk: Buffer) => {
      total += chunk.length;
      if (total > limit) {
        reject(new Error(`Body overskred ${limit} bytes`));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function runRestartCommand(
  cfg: ReceiverConfig,
  requestId: string,
  payload: Record<string, unknown>,
): void {
  // Kjør asynkront slik at HTTP-svaret kan returnere før kommandoen er ferdig.
  // En restart kan drepe denne mottaker-prosessen selv — det er greit, vi
  // har allerede svart 202 og skrevet audit-loggen.
  const child = spawn(cfg.shell, ["-c", cfg.command], {
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      RESTART_HOOK_REQUEST_ID: requestId,
      RESTART_HOOK_REASON: String(payload.reason ?? ""),
      RESTART_HOOK_ADMIN_USER: String(payload.adminUser ?? ""),
      RESTART_HOOK_ADMIN_BASE_URL: String(payload.adminBaseUrl ?? ""),
      RESTART_HOOK_FRONT_SLUG: String(payload.frontSlug ?? ""),
    },
  });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (b: Buffer) => {
    stdout += b.toString("utf8");
    if (stdout.length > 8192) stdout = stdout.slice(-8192);
  });
  child.stderr.on("data", (b: Buffer) => {
    stderr += b.toString("utf8");
    if (stderr.length > 8192) stderr = stderr.slice(-8192);
  });
  child.on("error", (err) => {
    jsonLog("error", "Restart-kommando feilet å starte", {
      requestId,
      error: err.message,
    });
    void appendAudit(cfg.auditLogPath, {
      requestId,
      event: "command_spawn_failed",
      error: err.message,
    });
  });
  child.on("exit", (code, signal) => {
    const ok = code === 0;
    jsonLog(ok ? "info" : "warn", "Restart-kommando ferdig", {
      requestId,
      exitCode: code,
      signal,
      stdoutTail: stdout.slice(-500),
      stderrTail: stderr.slice(-500),
    });
    void appendAudit(cfg.auditLogPath, {
      requestId,
      event: ok ? "command_completed" : "command_failed",
      exitCode: code,
      signal,
      stdoutTail: stdout.slice(-500),
      stderrTail: stderr.slice(-500),
    });
  });
}

class RateLimiter {
  private hits: number[] = [];
  constructor(private readonly perMinute: number) {}
  allow(): boolean {
    const now = Date.now();
    const cutoff = now - 60_000;
    this.hits = this.hits.filter((t) => t > cutoff);
    if (this.hits.length >= this.perMinute) return false;
    this.hits.push(now);
    return true;
  }
}

function send(res: ServerResponse, status: number, body: Record<string, unknown>): void {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(json),
    "Cache-Control": "no-store",
  });
  res.end(json);
}

export function startReceiver(cfg: ReceiverConfig = readConfig()): { stop: () => Promise<void> } {
  const limiter = new RateLimiter(cfg.rateLimitPerMinute);

  const server = createServer(async (req, res) => {
    const requestId = randomUUID();
    const ip = clientIp(req);
    const url = req.url ?? "/";
    const baseLog = { requestId, ip, method: req.method, url };

    // Health-endepunkt så drift kan verifisere at mottakeren kjører uten
    // å trigge en ekte restart. Returnerer kun "ok" — ingen config.
    if (req.method === "GET" && (url === "/healthz" || url === "/health")) {
      send(res, 200, { ok: true });
      return;
    }

    if (url.split("?")[0] !== cfg.path) {
      send(res, 404, { error: "Ukjent endepunkt" });
      return;
    }
    if (req.method !== cfg.method) {
      send(res, 405, { error: `Forventet ${cfg.method}` });
      return;
    }

    const presented = extractBearer(req);
    if (!presented || !timingSafeEqualString(presented, cfg.token!)) {
      jsonLog("warn", "Avvist: ugyldig eller manglende token", baseLog);
      void appendAudit(cfg.auditLogPath, {
        ...baseLog,
        event: "auth_rejected",
        hasToken: Boolean(presented),
      });
      send(res, 401, { error: "Ugyldig eller manglende Bearer-token" });
      return;
    }

    if (!limiter.allow()) {
      jsonLog("warn", "Rate-limit truffet", baseLog);
      void appendAudit(cfg.auditLogPath, { ...baseLog, event: "rate_limited" });
      send(res, 429, { error: "Rate limit overskredet" });
      return;
    }

    let payload: Record<string, unknown> = {};
    if (cfg.method !== "GET" && cfg.method !== "HEAD") {
      let raw: Buffer;
      try {
        raw = await readBody(req, cfg.bodyLimitBytes);
      } catch (err) {
        send(res, 413, { error: err instanceof Error ? err.message : "Body for stor" });
        return;
      }
      if (raw.length > 0) {
        try {
          payload = JSON.parse(raw.toString("utf8")) as Record<string, unknown>;
        } catch {
          send(res, 400, { error: "Ugyldig JSON i body" });
          return;
        }
      }
    }

    jsonLog("info", "Restart-hook trigget", {
      ...baseLog,
      reason: payload.reason,
      adminUser: payload.adminUser,
      adminBaseUrl: payload.adminBaseUrl,
      frontSlug: payload.frontSlug,
      requestedAt: payload.requestedAt,
    });
    await appendAudit(cfg.auditLogPath, {
      ...baseLog,
      event: "restart_triggered",
      payload,
      userAgent: req.headers["user-agent"] ?? null,
    });

    // Svar først, kjør deretter — admin venter på /healthz uansett.
    send(res, 202, {
      ok: true,
      requestId,
      message: "Restart-kommando startet",
    });

    runRestartCommand(cfg, requestId, payload);
  });

  server.listen(cfg.port, cfg.host, () => {
    jsonLog("info", "Restart-hook-mottaker lytter", {
      host: cfg.host,
      port: cfg.port,
      path: cfg.path,
      method: cfg.method,
      rateLimitPerMinute: cfg.rateLimitPerMinute,
      auditLogPath: cfg.auditLogPath,
    });
  });

  const stop = () =>
    new Promise<void>((resolve) => {
      server.close(() => resolve());
    });

  for (const sig of ["SIGTERM", "SIGINT"] as const) {
    process.once(sig, () => {
      jsonLog("info", `Mottok ${sig}, stenger`, {});
      void stop().then(() => process.exit(0));
    });
  }

  return { stop };
}

// ESM-equivalent of `require.main === module`: kun start serveren når
// scriptet kjøres direkte, ikke når det importeres fra en test.
const isDirectRun = (() => {
  try {
    const entry = process.argv[1] ?? "";
    return entry.endsWith("restart-hook-receiver.ts") || entry.endsWith("restart-hook-receiver.js");
  } catch {
    return false;
  }
})();

if (isDirectRun) {
  try {
    startReceiver();
  } catch (err) {
    jsonLog("error", "Kunne ikke starte mottaker", {
      error: err instanceof Error ? err.message : String(err),
    });
    process.exit(1);
  }
}
