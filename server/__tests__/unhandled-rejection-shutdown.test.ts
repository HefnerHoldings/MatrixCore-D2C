// Task #2969 — Verifiserer at en unhandled promise rejection trigger
// graceful shutdown (eller hopper over hvis `UNHANDLED_REJECTION_IGNORE`
// matcher reason-meldingen). Vi spawner et isolert Node-barn pr. case
// for å unngå å boote hele server/index.ts (og dens prosess-handlers)
// in-process — det ville både være tregt og forurense den kjørende
// test-prosessen med en gracefulShutdown-trigger.
//
// Harnessen i barneprosessen mirrer prod-handleren: den importerer
// `shouldIgnoreUnhandledRejection` fra `server/index.ts` og kjører
// samme `if (!ignore) shutdown()`-greinen. Vi observerer effekten via
// exit-koden:
//   - exit 0 ⇒ rejection ble ignorert (allowlist match)
//   - exit 42 ⇒ shutdown ble trigget (default-stien)

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HARNESS = path.resolve(HERE, "fixtures/unhandled-rejection-harness.ts");

function runHarness(env: NodeJS.ProcessEnv): Promise<{ code: number | null; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      ["--import", "tsx", HARNESS],
      {
        env: { ...process.env, ...env },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    let stderr = "";
    child.stderr.on("data", (b) => { stderr += String(b); });
    child.on("exit", (code) => resolve({ code, stderr }));
    // Sikkerhetsnett — barnet skal exit-e innen 5s.
    setTimeout(() => child.kill("SIGKILL"), 5000).unref();
  });
}

describe("unhandledRejection → gracefulShutdown (Task #2969)", () => {
  it("default: shutdown trigges for ukjente rejections (exit-kode 42)", async () => {
    const { code, stderr } = await runHarness({
      UNHANDLED_REJECTION_IGNORE: "",
      HARNESS_REJECTION_MESSAGE: "boom-from-test",
    });
    assert.equal(code, 42, `forventet exit 42 (shutdown trigget), fikk ${code}\nstderr:\n${stderr}`);
  });

  it("allowlist: matchende rejection ignoreres (exit-kode 0)", async () => {
    const { code, stderr } = await runHarness({
      UNHANDLED_REJECTION_IGNORE: "boom-from-test",
      HARNESS_REJECTION_MESSAGE: "boom-from-test ignorable",
    });
    assert.equal(code, 0, `forventet exit 0 (ignorert), fikk ${code}\nstderr:\n${stderr}`);
  });

  it("allowlist som ikke matcher: shutdown trigges (exit-kode 42)", async () => {
    const { code, stderr } = await runHarness({
      UNHANDLED_REJECTION_IGNORE: "ECONNRESET,ENOTFOUND",
      HARNESS_REJECTION_MESSAGE: "something completely different",
    });
    assert.equal(code, 42, `forventet exit 42, fikk ${code}\nstderr:\n${stderr}`);
  });
});
