#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const TARGET_ROOT = path.join(
  ROOT,
  "artifacts/mockup-sandbox/src/components/mockups",
);

const METHOD_DEFAULTS = {
  toLowerCase: '""',
  toUpperCase: '""',
  toFixed: "0",
  split: '""',
  map: "[]",
};

const TARGET_DIRS = ["admin-nerve-variants"].concat(
  fs
    .readdirSync(TARGET_ROOT)
    .filter((d) => d.startsWith("admin-nerve-variants-copy-")),
);

function isWordChar(c) {
  return /[A-Za-z0-9_$]/.test(c);
}

function findStringStart(content, quoteIdx) {
  const q = content[quoteIdx];
  let j = quoteIdx - 1;
  while (j >= 0) {
    if (content[j] === q) {
      let bs = 0;
      let k = j - 1;
      while (k >= 0 && content[k] === "\\") {
        bs++;
        k--;
      }
      if (bs % 2 === 0) return j;
    }
    j--;
  }
  return -1;
}

function walkBackBracketed(content, closeIdx, openCh, closeCh) {
  let depth = 1;
  let j = closeIdx - 1;
  while (j >= 0 && depth > 0) {
    const c = content[j];
    if (c === '"' || c === "'" || c === "`") {
      const start = findStringStart(content, j);
      if (start < 0) return -1;
      j = start - 1;
      continue;
    }
    if (c === closeCh) depth++;
    else if (c === openCh) {
      depth--;
      if (depth === 0) return j;
    }
    j--;
  }
  return -1;
}

function walkBackChain(content, endIdx) {
  let i = endIdx;
  while (i >= 0) {
    const c = content[i];
    if (isWordChar(c)) {
      i--;
    } else if (c === ".") {
      const prev = i > 0 ? content[i - 1] : "";
      const prev2 = i > 1 ? content[i - 2] : "";
      if (prev === "." && prev2 === ".") {
        return i + 1;
      }
      if (prev === "?") {
        i -= 2;
      } else {
        i--;
      }
    } else if (c === "]") {
      const open = walkBackBracketed(content, i, "[", "]");
      if (open < 0) return i + 1;
      i = open - 1;
    } else if (c === ")") {
      const open = walkBackBracketed(content, i, "(", ")");
      if (open < 0) return i + 1;
      i = open - 1;
      while (i >= 0 && /\s/.test(content[i])) i--;
      if (i < 0 || (!isWordChar(content[i]) && content[i] !== ".")) {
        return i + 1;
      }
    } else {
      return i + 1;
    }
  }
  return 0;
}

function shouldSkipReceiver(content, recvStart, recvEnd) {
  const receiver = content.slice(recvStart, recvEnd).trim();
  if (!receiver) return true;
  if (/^["'`]/.test(receiver)) return true;
  if (/^\[/.test(receiver)) return true;
  if (/^\d/.test(receiver)) return true;
  if (/^\(/.test(receiver) && /\)$/.test(receiver)) return true;
  if (/^Array\.from\b/.test(receiver)) return true;
  if (/^Object\.(keys|values|entries)\b/.test(receiver)) return true;
  if (/^JSON\.(parse|stringify)\b/.test(receiver)) return true;
  if (/^new\s+(Set|Map|Array)\b/.test(receiver)) return true;
  return false;
}

function processFile(content) {
  let changed = false;
  for (const [method, def] of Object.entries(METHOD_DEFAULTS)) {
    const re = new RegExp(`\\.${method}\\(`, "g");
    const matches = [];
    let m;
    while ((m = re.exec(content)) !== null) matches.push(m.index);
    for (let i = matches.length - 1; i >= 0; i--) {
      const dotIdx = matches[i];
      let j = dotIdx - 1;
      while (j >= 0 && /\s/.test(content[j])) j--;
      if (j < 0) continue;
      const prevCh = content[j];

      if (prevCh === ")" || prevCh === '"' || prevCh === "'" || prevCh === "`") {
        continue;
      }
      if (prevCh === "]") {
        const open = walkBackBracketed(content, j, "[", "]");
        if (open < 0) continue;
        let k = open - 1;
        while (k >= 0 && /\s/.test(content[k])) k--;
        if (k < 0 || (!isWordChar(content[k]) && content[k] !== ")" && content[k] !== "]")) {
          continue;
        }
      }
      if (!isWordChar(prevCh) && prevCh !== "]") continue;

      const recvStart = walkBackChain(content, j);
      const recvEnd = j + 1;
      if (recvStart >= recvEnd) continue;
      if (shouldSkipReceiver(content, recvStart, recvEnd)) continue;

      const receiver = content.slice(recvStart, recvEnd);
      const wrapped = `(${receiver} ?? ${def})`;
      content =
        content.slice(0, recvStart) + wrapped + content.slice(recvEnd);
      changed = true;
    }
  }
  return { content, changed };
}

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.isFile() && /\.tsx?$/.test(entry.name)) out.push(full);
  }
  return out;
}

const checkOnly = process.argv.includes("--check");

let totalChanged = 0;
const offenders = [];
const files = [];
for (const dir of TARGET_DIRS) {
  files.push(...walk(path.join(TARGET_ROOT, dir)));
}
for (const f of files) {
  const orig = fs.readFileSync(f, "utf8");
  const { content, changed } = processFile(orig);
  if (changed && content !== orig) {
    if (checkOnly) {
      offenders.push(path.relative(ROOT, f));
    } else {
      fs.writeFileSync(f, content, "utf8");
      totalChanged++;
    }
  }
}
if (checkOnly) {
  if (offenders.length > 0) {
    console.error(
      `Found ${offenders.length} mockup file(s) with unsafe direct calls (.toLowerCase / .toUpperCase / .toFixed / .split / .map on potentially null/undefined values).`,
    );
    console.error("Run `node scripts/null-safe-mockup-codemod.mjs` to auto-fix.");
    console.error("Offenders:");
    for (const o of offenders) console.error(`  - ${o}`);
    process.exit(1);
  }
  console.log(`OK — ${files.length} mockup files are null-safe.`);
} else {
  console.log(
    `Codemod processed ${files.length} files, modified ${totalChanged}.`,
  );
}
