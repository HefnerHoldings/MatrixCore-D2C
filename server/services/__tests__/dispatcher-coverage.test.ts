// Task #1758 — Dispatcher-coverage-guard.
//
// Forhindrer regresjoner der ny kode kaller direkte på provider-funksjonene
// `sendAndLogFacebookEvent` / `uploadEnhancedConversion` utenfor
// dispatcher.fire(). Kun et lite sett kjente fallback-stier er hvitelistet
// (delayed-conversion / routes/tracking har dokumenterte fallback-paths
// for når det ikke finnes en lokal orderId å gate-sjekke mot).
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filenameLocal = fileURLToPath(import.meta.url);
const __dirnameLocal = path.dirname(__filenameLocal);
const ROOT = path.resolve(__dirnameLocal, "../..");
const ALLOWED = new Set([
  // dispatcher selv + provider-modulene
  "services/tracking-dispatcher.ts",
  "facebook.ts",
  "google-ads.ts",
  // Dokumenterte fallback-paths (no-orderId branch)
  "delayed-conversion.ts",
  "routes/tracking.ts",
]);

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (entry === "node_modules" || entry === "__tests__" || entry.endsWith(".test.ts")) continue;
    const st = statSync(full);
    if (st.isDirectory()) walk(full, out);
    else if (entry.endsWith(".ts")) out.push(full);
  }
  return out;
}

describe("Task #1758 — dispatcher coverage-guard", () => {
  it("ingen ny direkte-bruk av sendAndLogFacebookEvent / uploadEnhancedConversion utenfor whitelist", () => {
    const offenders: string[] = [];
    for (const file of walk(ROOT)) {
      const rel = path.relative(ROOT, file).replace(/\\/g, "/");
      if (ALLOWED.has(rel)) continue;
      const src = readFileSync(file, "utf8");
      const patterns: Array<[RegExp, string]> = [
        [/\bsendAndLogFacebookEvent\s*\(/, "sendAndLogFacebookEvent"],
        [/\bsendFacebookEvent\s*\(/,        "sendFacebookEvent (Meta CAPI)"],
        [/\buploadEnhancedConversion\s*\(/, "uploadEnhancedConversion (Google EC)"],
        [/\bsendTikTokEvent\s*\(/,          "sendTikTokEvent (TikTok CAPI)"],
        [/\bsendGa4ServerEvent\s*\(/,       "sendGa4ServerEvent (GA4 server-side)"],
      ];
      for (const [re, name] of patterns) {
        if (re.test(src)) {
          offenders.push(`${rel} :: ${name}`);
        }
      }
    }
    assert.deepEqual(
      offenders,
      [],
      `Direkte provider-kall funnet utenfor TrackingDispatcher: ${offenders.join(", ")}. Bruk dispatcher.fire(...) i stedet.`,
    );
  });
});
