// Task #2866 — Storefront-API metering middleware.
//
// Teller API-kall (kategori `api`) og respons-bytes (kategori
// `bandwidth`) pr. tenant for trafikk mot `/api/storefront/v1/*` og
// `/api/v1/cdp/*`. Hooker `res.on("finish")` slik at vi måler etter
// at responsen er sendt, og bruker `req.front.tenantId` for tenant-
// attribusjon. Helt best-effort — feiler aldri requesten.
//
// Aggregator: prisen for API er 1 øre / 1000 kall. Hvis vi emitter
// én DB-event pr. request blir avrundingen alltid 0 (1/1000 → 0). Vi
// akkumulerer derfor pr. (tenant, front) i prosess-minnet og flusher
// hvert FLUSH_INTERVAL_MS eller når akkumulert antall passerer
// FLUSH_QUANTITY. Bandwidth-events flushes likt og bruker faktisk
// byte-sum (presis prising selv ved flush).
import type { Request, Response, NextFunction } from "express";
import { recordTenantCost } from "../services/observability/tenant-cost-emitter";

const STOREFRONT_PREFIXES = ["/api/storefront/v1/", "/api/v1/cdp/"];
const STOREFRONT_EXACT = new Set(["/api/storefront/v1", "/api/v1/cdp"]);
const FLUSH_INTERVAL_MS = 60_000;
const FLUSH_QUANTITY = 1000; // ved 1000 kall flush-er vi umiddelbart.

interface Bucket {
  tenantId: string;
  organizationId: string | null;
  frontId: string | null;
  calls: number;
  bytes: number;
  flushing: boolean;
}

const buckets = new Map<string, Bucket>();
let flushTimer: NodeJS.Timeout | null = null;

function keyFor(b: Pick<Bucket, "tenantId" | "frontId">): string {
  return `${b.tenantId}::${b.frontId ?? ""}`;
}

// Volume-eksakt: vi flusher ALLE akkumulerte kall pr. tick (qty = faktisk
// antall). Prising (1 øre / 1000 kall) beregnes ved aggregat-tid i
// `tenant_cost_rollups` slik at lav-volum-tenants (<1000 kall pr. tick)
// ikke mister synlighet og at amount_ore alltid er CEIL(SUM(qty)/1000)
// pr. dag. Bandwidth-bytes flushes likt (presis pris pr. byte).
// Per-bucket flush-lock: hvis to ticks ber om flush samtidig (timer +
// hard-flush ved >=1000), må ikke begge lese b.calls og emittere de
// samme tallene. Vi setter `flushing=true` og "drainer" feltene ATOMISK
// før vi awaiter DB-skrivingen. Nye events under flush legges på bucket
// og tas med i neste flush. `opts.force` påvirker ikke lenger logikken
// (beholdes for backwards-compat).
async function flushBucket(b: Bucket, _opts?: { force?: boolean }): Promise<void> {
  if (b.flushing) return;
  b.flushing = true;
  // Drain atomisk FØR await — ingen annen kjøring kan se de samme tallene.
  const callsToBill = b.calls;
  const bytesToBill = b.bytes;
  if (callsToBill > 0) b.calls = 0;
  if (bytesToBill > 0) b.bytes = 0;
  try {
    if (callsToBill > 0) {
      await recordTenantCost({
        tenantId: b.tenantId,
        organizationId: b.organizationId,
        frontId: b.frontId,
        category: "api",
        subCategory: "storefront",
        quantity: callsToBill,
        unit: "calls",
      });
    }
    if (bytesToBill > 0) {
      await recordTenantCost({
        tenantId: b.tenantId,
        organizationId: b.organizationId,
        frontId: b.frontId,
        category: "bandwidth",
        subCategory: "storefront",
        quantity: bytesToBill,
        unit: "bytes",
      });
    }
  } finally {
    b.flushing = false;
  }
}

async function flushAll(opts?: { force?: boolean }): Promise<void> {
  const snapshot = Array.from(buckets.entries());
  for (const [k, b] of snapshot) {
    try { await flushBucket(b, opts); } catch { /* best-effort */ }
    if (b.calls === 0 && b.bytes === 0) buckets.delete(k);
  }
}

function ensureTimer(): void {
  if (flushTimer) return;
  flushTimer = setInterval(() => { void flushAll(); }, FLUSH_INTERVAL_MS);
  if (typeof flushTimer.unref === "function") flushTimer.unref();
}

function record(tenantId: string, orgId: string | null, frontId: string | null, bytes: number): void {
  const k = keyFor({ tenantId, frontId });
  let b = buckets.get(k);
  if (!b) {
    b = { tenantId, organizationId: orgId, frontId, calls: 0, bytes: 0, flushing: false };
    buckets.set(k, b);
  }
  b.calls += 1;
  b.bytes += bytes;
  ensureTimer();
  if (b.calls >= FLUSH_QUANTITY) {
    void flushBucket(b);
    if (b.calls === 0 && b.bytes === 0) buckets.delete(k);
  }
}

function shouldMeter(path: string): boolean {
  if (STOREFRONT_EXACT.has(path)) return true;
  return STOREFRONT_PREFIXES.some((p) => path.startsWith(p));
}

export function storefrontApiMeter(req: Request, res: Response, next: NextFunction): void {
  if (!shouldMeter(req.path)) return next();

  let bytes = 0;
  const origWrite = res.write.bind(res);
  const origEnd = res.end.bind(res);
  res.write = ((chunk: unknown, ...rest: unknown[]) => {
    if (chunk) {
      try { bytes += Buffer.isBuffer(chunk) ? chunk.length : Buffer.byteLength(String(chunk)); } catch { /* noop */ }
    }
    return (origWrite as (...a: unknown[]) => boolean)(chunk, ...rest);
  }) as Response["write"];
  res.end = ((chunk?: unknown, ...rest: unknown[]) => {
    if (chunk) {
      try { bytes += Buffer.isBuffer(chunk) ? chunk.length : Buffer.byteLength(String(chunk)); } catch { /* noop */ }
    }
    return (origEnd as (...a: unknown[]) => Response)(chunk, ...rest);
  }) as Response["end"];

  res.on("finish", () => {
    try {
      const front = req.front;
      const tenantId = (front?.front as { tenantId?: string | null } | undefined)?.tenantId ?? null;
      if (!tenantId) return;
      const orgId = (front?.front as { organizationId?: string | null } | undefined)?.organizationId ?? null;
      const frontId = (front?.front as { id?: string } | undefined)?.id ?? null;
      record(tenantId, orgId, frontId, bytes);
    } catch {
      // Best-effort.
    }
  });

  next();
}

// Test-/admin-hook: tving flush umiddelbart. Brukes av integration-
// tester slik at vi ikke må vente FLUSH_INTERVAL_MS, samt fra invoice-
// endepunktene for å sikre at også in-memory-rester av inneværende
// minutt kommer med i CSV-en.
export async function flushStorefrontApiMeter(opts?: { force?: boolean }): Promise<void> {
  await flushAll(opts);
}
