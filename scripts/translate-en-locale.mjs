import fs from 'node:fs';
import OpenAI from 'openai';

const enPath = 'client/src/i18n/locales/en.json';
const nbPath = 'client/src/i18n/locales/nb.json';

function flattenPaths(obj, prefix = [], out = []) {
  if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
    for (const k of Object.keys(obj)) flattenPaths(obj[k], [...prefix, k], out);
  } else {
    out.push({ path: prefix, value: obj });
  }
  return out;
}
function setAt(obj, path, v) {
  let c = obj;
  for (let i = 0; i < path.length - 1; i++) {
    if (!c[path[i]] || typeof c[path[i]] !== 'object') c[path[i]] = {};
    c = c[path[i]];
  }
  c[path[path.length - 1]] = v;
}
function log(s) { process.stdout.write(s + '\n'); }

const en = JSON.parse(fs.readFileSync(enPath, 'utf8'));
const nb = JSON.parse(fs.readFileSync(nbPath, 'utf8'));

const enFlat = flattenPaths(en);
const nbMap = new Map();
for (const { path, value } of flattenPaths(nb)) nbMap.set(path.join('\u0001'), value);

const skip = (s) =>
  /^[\s\-–—_.,:;!?()[\]{}<>+/\\#@%&*=|0-9]+$/.test(s) ||
  /^https?:\/\//.test(s) ||
  s.length === 0;

const candidates = [];
for (const { path, value } of enFlat) {
  const k = path.join('\u0001');
  const nbVal = nbMap.get(k);
  if (typeof value === 'string' && value === nbVal && !skip(value)) {
    candidates.push({ path, value });
  }
}
log(`Candidates to translate: ${candidates.length}`);

const MAX_BATCHES = parseInt(process.env.MAX_BATCHES || '999', 10);
const OFFSET = parseInt(process.env.OFFSET || '0', 10);
const BATCH = 40;
const all = [];
for (let i = 0; i < candidates.length; i += BATCH) all.push(candidates.slice(i, i + BATCH));
const batches = all.slice(OFFSET, OFFSET + MAX_BATCHES);
log(`Total batches: ${all.length}, processing offset=${OFFSET} count=${batches.length}`);

if (!process.env.OPENAI_API_KEY) { log('OPENAI_API_KEY missing'); process.exit(1); }
const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

async function translateBatch(batch, attempt = 1) {
  const numbered = batch.map((it, idx) => `${idx + 1}. ${it.value}`).join('\n');
  const system = [
    'You are a professional Norwegian→English translator for an e-commerce admin UI.',
    'Translate each numbered Norwegian string to natural, concise UI English.',
    'Preserve any {{placeholders}}, HTML/JSX tags, leading/trailing punctuation and arrow symbols (→, …) exactly.',
    'If a string is already in English, a proper noun, brand, code, or unit, return it unchanged.',
    'Do NOT add quotes, explanations or numbering — return ONLY a JSON object.',
    'Output strictly: {"translations": [{"i": 1, "t": "..."}, ...]} with one entry per input line.',
  ].join(' ');

  try {
    const completion = await client.chat.completions.create({
      model: 'gpt-4o-mini',
      temperature: 0.1,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: numbered },
      ],
    });
    const raw = completion.choices[0]?.message?.content ?? '{}';
    const parsed = JSON.parse(raw);
    const out = new Map();
    for (const e of parsed.translations ?? []) {
      if (typeof e.i === 'number' && typeof e.t === 'string') {
        const item = batch[e.i - 1];
        if (item) out.set(item, e.t.trim());
      }
    }
    return out;
  } catch (e) {
    if (attempt < 4) {
      log(`retry batch attempt ${attempt}: ${e.message}`);
      await new Promise((r) => setTimeout(r, 1500 * attempt));
      return translateBatch(batch, attempt + 1);
    }
    log(`batch FAILED permanently: ${e.message}`);
    return new Map();
  }
}

const results = [];
let nextIdx = 0;
let done = 0;
const CONCURRENCY = parseInt(process.env.CONC || '8', 10);

async function worker(wid) {
  while (true) {
    const myIdx = nextIdx++;
    if (myIdx >= batches.length) return;
    const r = await translateBatch(batches[myIdx]);
    results.push(r);
    done++;
    log(`[w${wid}] ${done}/${batches.length}`);
  }
}

const t0 = Date.now();
await Promise.all(Array.from({ length: CONCURRENCY }, (_, i) => worker(i)));
log(`Done batches: ${done} in ${((Date.now() - t0) / 1000).toFixed(1)}s`);

let applied = 0;
for (const r of results) {
  for (const [item, val] of r) {
    if (val && val !== item.value) {
      setAt(en, item.path, val);
      applied++;
    }
  }
}
log(`Applied ${applied} translations`);
fs.writeFileSync(enPath, JSON.stringify(en, null, 2) + '\n', 'utf8');
log(`Wrote ${enPath}`);
