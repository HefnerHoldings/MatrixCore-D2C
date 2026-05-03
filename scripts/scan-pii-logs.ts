#!/usr/bin/env tsx
/**
 * scan-pii-logs.ts
 *
 * Scans known log directories for PII that may have leaked from the legacy
 * unauthenticated endpoints `/api/order/lookup` and
 * `/api/abandoned-cart/recover/:token` (pre Task #788).
 *
 * Targets:
 *   - Norwegian/international phone numbers
 *   - Email addresses
 *   - Recovery tokens (long hex/base64url strings appearing on the
 *     /recover/:token path or in `recoveryToken`/`token` JSON fields)
 *
 * Modes:
 *   --dry-run (default) : only report findings
 *   --redact            : rewrite files in-place, masking matches
 *   --delete-line       : drop matching lines entirely
 *
 * Output:
 *   - JSON report to stdout (and to `--report <path>` if given)
 *   - Per-file backups with `.prepii.bak` suffix when redacting
 *
 * Exit codes:
 *   0  no PII found
 *   1  PII found (useful in CI)
 *   2  invocation / IO error
 */

import { promises as fs } from "node:fs";
import * as path from "node:path";
import * as process from "node:process";

type Mode = "dry-run" | "redact" | "delete-line";

interface Finding {
  file: string;
  line: number;
  kind: "email" | "phone" | "recovery_token" | "lookup_token_field";
  sample: string;
}

interface FileReport {
  file: string;
  bytes: number;
  lines: number;
  findings: number;
  byKind: Record<string, number>;
  redactedLines: number;
  deletedLines: number;
}

interface Report {
  startedAt: string;
  finishedAt: string;
  mode: Mode;
  roots: string[];
  filesScanned: number;
  filesWithFindings: number;
  totalFindings: number;
  byKind: Record<string, number>;
  files: FileReport[];
  examples: Finding[];
  ioErrors: Array<{ file: string; error: string }>;
}

const DEFAULT_ROOTS = ["/tmp/logs", "logs", "var/log"];
const LOG_EXT = new Set([".log", ".ndjson", ".jsonl", ".txt", ".out", ".err"]);
const SKIP_DIR = new Set([
  "node_modules",
  ".git",
  "dist",
  ".cache",
  ".upm",
  "attached_assets",
]);
const BACKUP_SUFFIX = ".prepii.bak";

// Email — RFC-lite, good enough for log scrubbing.
const EMAIL_RE =
  /[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/g;

// Phone numbers: international (+xx ...) or 8+ digit local with optional spaces/dashes.
// We require boundaries to avoid eating timestamps / IDs.
const PHONE_RE =
  /(?<![\w])(?:\+\d{1,3}[\s\-]?)?(?:\(?\d{2,4}\)?[\s\-]?){2,5}\d{2,4}(?![\w])/g;

// Recovery token in URL paths.
const URL_RECOVER_RE =
  /\/api\/abandoned-cart\/recover\/([A-Za-z0-9_\-]{16,})/g;

// JSON-style "recoveryToken":"xxx" / "token":"xxx" / "lookupToken":"xxx".
const TOKEN_FIELD_RE =
  /"(recoveryToken|recovery_token|lookupToken|lookup_token|token)"\s*:\s*"([A-Za-z0-9_\-\.]{16,})"/g;

function parseArgs(argv: string[]): {
  mode: Mode;
  roots: string[];
  reportPath?: string;
  minPhoneDigits: number;
  noBackup: boolean;
} {
  let mode: Mode = "dry-run";
  const roots: string[] = [];
  let reportPath: string | undefined;
  let minPhoneDigits = 8;
  let noBackup = false;
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--dry-run") mode = "dry-run";
    else if (a === "--redact") mode = "redact";
    else if (a === "--delete-line") mode = "delete-line";
    else if (a === "--report") reportPath = argv[++i];
    else if (a === "--root") roots.push(argv[++i]);
    else if (a === "--min-phone-digits") minPhoneDigits = Number(argv[++i]);
    else if (a === "--no-backup") noBackup = true;
    else if (a === "-h" || a === "--help") {
      printHelp();
      process.exit(0);
    } else {
      console.error(`Unknown arg: ${a}`);
      printHelp();
      process.exit(2);
    }
  }
  return {
    mode,
    roots: roots.length ? roots : DEFAULT_ROOTS,
    reportPath,
    minPhoneDigits,
    noBackup,
  };
}

function printHelp(): void {
  console.log(`Usage: tsx scripts/scan-pii-logs.ts [options]

Options:
  --dry-run              Report only (default).
  --redact               Mask matches in place. Originals saved as *.prepii.bak.
  --delete-line          Delete matching lines (with backup).
  --root <dir>           Add a root to scan (repeatable). Defaults: ${DEFAULT_ROOTS.join(", ")}.
  --report <path>        Write JSON report to this path (in addition to stdout).
  --min-phone-digits N   Minimum digit count to treat as a phone (default 8).
  --no-backup            Skip writing *${BACKUP_SUFFIX} backup files. Use only when
                         the original PII must not be retained on disk
                         (e.g. production cleanup after offline verification).
  -h, --help             Show this help.

Exit codes:
  0  no PII found
  1  PII found
  2  invocation / IO error
`);
}

async function* walk(dir: string): AsyncGenerator<string> {
  let entries: Array<{ name: string; isDir: boolean; isFile: boolean }>;
  try {
    const dirents = await fs.readdir(dir, { withFileTypes: true });
    entries = dirents.map((d) => ({
      name: d.name,
      isDir: d.isDirectory(),
      isFile: d.isFile(),
    }));
  } catch {
    return;
  }
  for (const e of entries) {
    if (e.isDir) {
      if (SKIP_DIR.has(e.name)) continue;
      yield* walk(path.join(dir, e.name));
    } else if (e.isFile) {
      const full = path.join(dir, e.name);
      if (full.endsWith(BACKUP_SUFFIX)) continue;
      const ext = path.extname(e.name).toLowerCase();
      if (LOG_EXT.has(ext) || /(^|\.)log(\.\d+)?(\.gz)?$/.test(e.name)) {
        // Skip gzipped — we don't unpack, but warn via name.
        if (full.endsWith(".gz")) continue;
        yield full;
      }
    }
  }
}

function countDigits(s: string): number {
  let n = 0;
  for (const c of s) if (c >= "0" && c <= "9") n++;
  return n;
}

function maskEmail(m: string): string {
  const [u, d] = m.split("@");
  const head = u.length <= 2 ? u[0] ?? "" : u.slice(0, 2);
  return `${head}***@${d.replace(/[^.]/g, "*")}`;
}

function maskPhone(m: string): string {
  const digits = m.replace(/\D/g, "");
  const tail = digits.slice(-2);
  return `***${tail}`;
}

function maskToken(_m: string): string {
  return "[REDACTED_TOKEN]";
}

function scanLine(
  line: string,
  fileRel: string,
  lineNo: number,
  minPhoneDigits: number,
  findings: Finding[],
  examples: Finding[],
): { newLine: string; matched: boolean; perKind: Record<string, number> } {
  const perKind: Record<string, number> = {};
  let matched = false;
  let out = line;

  out = out.replace(URL_RECOVER_RE, (_full, tok: string) => {
    matched = true;
    perKind.recovery_token = (perKind.recovery_token ?? 0) + 1;
    const f: Finding = {
      file: fileRel,
      line: lineNo,
      kind: "recovery_token",
      sample: `…/recover/${tok.slice(0, 4)}…`,
    };
    findings.push(f);
    if (examples.length < 25) examples.push(f);
    return `/api/abandoned-cart/recover/[REDACTED_TOKEN]`;
  });

  out = out.replace(TOKEN_FIELD_RE, (_full, key: string, _val: string) => {
    matched = true;
    perKind.lookup_token_field = (perKind.lookup_token_field ?? 0) + 1;
    const f: Finding = {
      file: fileRel,
      line: lineNo,
      kind: "lookup_token_field",
      sample: `"${key}":"…"`,
    };
    findings.push(f);
    if (examples.length < 25) examples.push(f);
    return `"${key}":"[REDACTED_TOKEN]"`;
  });

  out = out.replace(EMAIL_RE, (m) => {
    matched = true;
    perKind.email = (perKind.email ?? 0) + 1;
    const f: Finding = {
      file: fileRel,
      line: lineNo,
      kind: "email",
      sample: maskEmail(m),
    };
    findings.push(f);
    if (examples.length < 25) examples.push(f);
    return maskEmail(m);
  });

  out = out.replace(PHONE_RE, (m) => {
    if (countDigits(m) < minPhoneDigits) return m;
    // Skip obvious timestamps/IPs.
    if (/^\d{4}-\d{2}-\d{2}/.test(m) || /^\d{1,3}(\.\d{1,3}){3}$/.test(m)) {
      return m;
    }
    matched = true;
    perKind.phone = (perKind.phone ?? 0) + 1;
    const f: Finding = {
      file: fileRel,
      line: lineNo,
      kind: "phone",
      sample: maskPhone(m),
    };
    findings.push(f);
    if (examples.length < 25) examples.push(f);
    return maskPhone(m);
  });

  return { newLine: out, matched, perKind };
}

async function processFile(
  file: string,
  mode: Mode,
  minPhoneDigits: number,
  examples: Finding[],
  noBackup: boolean,
): Promise<FileReport> {
  const stat = await fs.stat(file);
  const text = await fs.readFile(file, "utf8");
  const lines = text.split(/\r?\n/);
  const findings: Finding[] = [];
  const byKind: Record<string, number> = {};
  const outLines: string[] = [];
  let redactedLines = 0;
  let deletedLines = 0;

  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    const { newLine, matched, perKind } = scanLine(
      ln,
      file,
      i + 1,
      minPhoneDigits,
      findings,
      examples,
    );
    for (const k of Object.keys(perKind))
      byKind[k] = (byKind[k] ?? 0) + perKind[k];

    if (!matched) {
      outLines.push(ln);
      continue;
    }
    if (mode === "delete-line") {
      deletedLines++;
      continue;
    }
    if (mode === "redact") {
      redactedLines++;
      outLines.push(newLine);
      continue;
    }
    outLines.push(ln); // dry-run: untouched
  }

  if (mode !== "dry-run" && (redactedLines > 0 || deletedLines > 0)) {
    if (!noBackup) {
      await fs.copyFile(file, file + BACKUP_SUFFIX);
    }
    await fs.writeFile(file, outLines.join("\n"), "utf8");
  }

  return {
    file,
    bytes: stat.size,
    lines: lines.length,
    findings: findings.length,
    byKind,
    redactedLines,
    deletedLines,
  };
}

async function main(): Promise<void> {
  const { mode, roots, reportPath, minPhoneDigits, noBackup } =
    parseArgs(process.argv);
  const startedAt = new Date().toISOString();
  const examples: Finding[] = [];
  const fileReports: FileReport[] = [];
  const ioErrors: Array<{ file: string; error: string }> = [];

  for (const root of roots) {
    try {
      await fs.access(root);
    } catch {
      continue;
    }
    for await (const file of walk(root)) {
      try {
        const r = await processFile(
          file,
          mode,
          minPhoneDigits,
          examples,
          noBackup,
        );
        fileReports.push(r);
      } catch (err) {
        const msg = (err as Error).message;
        console.error(`error processing ${file}:`, msg);
        ioErrors.push({ file, error: msg });
      }
    }
  }

  const byKind: Record<string, number> = {};
  let total = 0;
  let withFindings = 0;
  for (const f of fileReports) {
    if (f.findings > 0) withFindings++;
    total += f.findings;
    for (const k of Object.keys(f.byKind))
      byKind[k] = (byKind[k] ?? 0) + f.byKind[k];
  }

  const report: Report = {
    startedAt,
    finishedAt: new Date().toISOString(),
    mode,
    roots,
    filesScanned: fileReports.length,
    filesWithFindings: withFindings,
    totalFindings: total,
    byKind,
    files: fileReports,
    examples,
    ioErrors,
  };

  const json = JSON.stringify(report, null, 2);
  console.log(json);
  if (reportPath) {
    await fs.mkdir(path.dirname(reportPath), { recursive: true });
    await fs.writeFile(reportPath, json, "utf8");
  }

  // Exit precedence:
  //   2 = invocation/IO error (incl. any per-file failure — incident-response
  //       runs must not silently skip unreadable logs)
  //   1 = PII findings present
  //   0 = clean
  if (ioErrors.length > 0) process.exit(2);
  process.exit(total > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(2);
});
