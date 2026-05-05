import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CODEMOD = path.resolve(__dirname, "null-safe-mockup-codemod.mjs");

test("admin-nerve mockup screens are null-safe (Task #744 guard)", () => {
  const result = spawnSync("node", [CODEMOD, "--check"], {
    encoding: "utf8",
  });
  if (result.status !== 0) {
    const out = `${result.stdout ?? ""}\n${result.stderr ?? ""}`.trim();
    assert.fail(
      `Unsafe direct calls detected in artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants*.\n` +
        `Run \`node scripts/null-safe-mockup-codemod.mjs\` to auto-fix.\n\n${out}`,
    );
  }
  assert.equal(result.status, 0);
});
