// Task #481 — Mapping-evaluator. Tar et JSONPath-aktig uttrykk og en
// payload, og returnerer verdien (skalar) eller en liste (når `[*]` brukes).
//
// Subset av JSONPath som støttes:
//   `$`                 = root
//   `.foo`              = property
//   `["foo bar"]`       = property med spesialtegn
//   `[0]`               = array-index
//   `[*]`               = alle elementer (gir array)
//
// Eksempler:
//   `$.data.email_id`             → string
//   `$.items[0].sku`              → string
//   `$.items[*].sku`              → string[]
//   `$["meta data"].order-id`     → string
//
// Transform-funksjoner: identity | uppercase | lowercase | trim | to_int |
// to_bool | iso_date.

export type Transform =
  | "identity"
  | "uppercase"
  | "lowercase"
  | "trim"
  | "to_int"
  | "to_bool"
  | "iso_date";

interface Token {
  kind: "prop" | "index" | "wildcard";
  value?: string | number;
}

function tokenize(path: string): Token[] {
  let p = path.trim();
  if (!p.startsWith("$")) {
    throw new Error(`mapping-path må starte med '$' (fikk "${path}")`);
  }
  p = p.slice(1);
  const tokens: Token[] = [];
  let i = 0;
  while (i < p.length) {
    const ch = p[i];
    if (ch === ".") {
      i++;
      let name = "";
      while (i < p.length && p[i] !== "." && p[i] !== "[") {
        name += p[i++];
      }
      if (name.length === 0) throw new Error(`tomt property-navn etter '.' i "${path}"`);
      tokens.push({ kind: "prop", value: name });
      continue;
    }
    if (ch === "[") {
      const close = p.indexOf("]", i);
      if (close < 0) throw new Error(`mangler ']' i "${path}"`);
      const inner = p.slice(i + 1, close).trim();
      if (inner === "*") {
        tokens.push({ kind: "wildcard" });
      } else if (/^-?\d+$/.test(inner)) {
        tokens.push({ kind: "index", value: Number.parseInt(inner, 10) });
      } else if ((inner.startsWith('"') && inner.endsWith('"')) || (inner.startsWith("'") && inner.endsWith("'"))) {
        tokens.push({ kind: "prop", value: inner.slice(1, -1) });
      } else {
        throw new Error(`ugyldig segment '${inner}' i "${path}"`);
      }
      i = close + 1;
      continue;
    }
    throw new Error(`uventet tegn '${ch}' i "${path}"`);
  }
  return tokens;
}

export function extractValue(payload: unknown, path: string): unknown {
  const tokens = tokenize(path);
  let current: unknown[] = [payload];
  let isList = false;

  for (const tok of tokens) {
    const next: unknown[] = [];
    for (const node of current) {
      if (node === null || node === undefined) continue;
      if (tok.kind === "prop") {
        if (typeof node === "object") {
          const v = (node as Record<string, unknown>)[tok.value as string];
          if (v !== undefined) next.push(v);
        }
      } else if (tok.kind === "index") {
        if (Array.isArray(node)) {
          const idx = tok.value as number;
          const real = idx < 0 ? node.length + idx : idx;
          if (real >= 0 && real < node.length) next.push(node[real]);
        }
      } else if (tok.kind === "wildcard") {
        isList = true;
        if (Array.isArray(node)) {
          for (const item of node) next.push(item);
        } else if (node && typeof node === "object") {
          for (const v of Object.values(node)) next.push(v);
        }
      }
    }
    current = next;
  }

  if (isList) return current;
  return current[0];
}

export function applyTransform(value: unknown, transform: Transform): unknown {
  if (value === undefined || value === null) return value;
  switch (transform) {
    case "identity":
      return value;
    case "uppercase":
      return String(value).toUpperCase();
    case "lowercase":
      return String(value).toLowerCase();
    case "trim":
      return String(value).trim();
    case "to_int": {
      const n = Number.parseInt(String(value), 10);
      return Number.isNaN(n) ? null : n;
    }
    case "to_bool": {
      const s = String(value).toLowerCase().trim();
      if (s === "true" || s === "1" || s === "yes" || s === "y") return true;
      if (s === "false" || s === "0" || s === "no" || s === "n" || s === "") return false;
      return Boolean(value);
    }
    case "iso_date": {
      const d = value instanceof Date ? value : new Date(String(value));
      return Number.isNaN(d.getTime()) ? null : d.toISOString();
    }
    default:
      return value;
  }
}

export interface MappingRule {
  sourceEventType: string;          // '*' eller konkret type
  sourcePath: string;
  targetEvent: string;              // 'order.created.id', 'customer.email', …
  transform: Transform;
}

/** Bygg event-objekt fra rå payload + et sett mapping-regler. Regler hvor
 *  sourceEventType er '*' eller matcher `incomingEventType` brukes. */
export function applyMappings(
  payload: unknown,
  incomingEventType: string,
  rules: MappingRule[],
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const rule of rules) {
    if (rule.sourceEventType !== "*" && rule.sourceEventType !== incomingEventType) continue;
    let raw: unknown;
    try { raw = extractValue(payload, rule.sourcePath); }
    catch { continue; }
    const transformed = applyTransform(raw, rule.transform);
    setDeep(out, rule.targetEvent, transformed);
  }
  return out;
}

function setDeep(obj: Record<string, unknown>, path: string, value: unknown): void {
  const parts = path.split(".");
  let cur: Record<string, unknown> = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const k = parts[i];
    if (typeof cur[k] !== "object" || cur[k] === null) cur[k] = {};
    cur = cur[k] as Record<string, unknown>;
  }
  cur[parts[parts.length - 1]] = value;
}
