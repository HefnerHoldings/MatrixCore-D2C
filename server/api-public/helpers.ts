// Felles helpers for /api/v1/*-handlers.
import type { Request } from "express";
import { ApiProblem } from "./middleware/problem-details";

export interface ListParams {
  limit: number;
  cursor: string | null;
  fields: string[] | null;
  expand: string[];
  filters: Record<string, string>;
}

export function parseListParams(req: Request, opts?: { maxLimit?: number; defaultLimit?: number }): ListParams {
  const max = opts?.maxLimit ?? 100;
  const def = opts?.defaultLimit ?? 25;
  const rawLimit = parseInt(String(req.query.limit ?? def), 10);
  const limit = Math.min(Math.max(1, isNaN(rawLimit) ? def : rawLimit), max);
  const cursor = req.query.cursor ? String(req.query.cursor) : null;
  const fields = req.query.fields
    ? String(req.query.fields).split(",").map((s) => s.trim()).filter(Boolean)
    : null;
  const expand = req.query.expand
    ? String(req.query.expand).split(",").map((s) => s.trim()).filter(Boolean)
    : [];
  const filters: Record<string, string> = {};
  for (const [k, v] of Object.entries(req.query)) {
    if (k.startsWith("filter[") && k.endsWith("]")) {
      filters[k.slice(7, -1)] = String(v);
    }
  }
  return { limit, cursor, fields, expand, filters };
}

export function encodeCursor(value: { id: string; ts?: string | Date | null }): string {
  const ts = value.ts instanceof Date ? value.ts.toISOString() : value.ts ?? null;
  return Buffer.from(JSON.stringify({ id: value.id, ts }), "utf8").toString("base64url");
}

export function decodeCursor(raw: string | null): { id: string; ts: string | null } | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    if (typeof parsed?.id !== "string") return null;
    return { id: parsed.id, ts: typeof parsed.ts === "string" ? parsed.ts : null };
  } catch {
    return null;
  }
}

export function projectFields<T extends Record<string, unknown>>(row: T, fields: string[] | null): Partial<T> {
  if (!fields || fields.length === 0) return row;
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    if (f in row) out[f] = (row as Record<string, unknown>)[f];
  }
  return out as Partial<T>;
}

export function requireApiContext(req: Request) {
  const ctx = req.apiContext;
  if (!ctx) {
    throw new ApiProblem({
      status: 401,
      code: "not_authenticated",
      title: "Not authenticated",
    });
  }
  return ctx;
}
