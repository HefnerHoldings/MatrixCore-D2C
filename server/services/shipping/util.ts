import { createHash } from "node:crypto";
import { logger } from "../../logger";
import { ShippingError } from "./types";

interface FetchOpts extends RequestInit {
  timeoutMs?: number;
}

export async function fetchWithTimeout(url: string, opts: FetchOpts = {}): Promise<Response> {
  const { timeoutMs = 15_000, signal: passedSignal, ...rest } = opts;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  if (passedSignal) {
    if (passedSignal.aborted) controller.abort();
    else passedSignal.addEventListener("abort", () => controller.abort(), { once: true });
  }
  try {
    return await fetch(url, { ...rest, signal: controller.signal });
  } catch (err: unknown) {
    if ((err as { name?: string })?.name === "AbortError") {
      throw new ShippingError("carrier_unavailable", "Forespørselen mot fraktselskap tidsavbrutt", { carrier: "postnord", retryable: true });
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export interface RetryOpts {
  tag: string;
  label: string;
  attempts?: number;
  baseDelayMs?: number;
}

// Lett retry-wrapper. Vi prøver bare på nytt for retryable feil (5xx,
// rate-limit, timeouts). Validering/auth-feil kastes umiddelbart.
export async function withRetry<T>(fn: () => Promise<T>, opts: RetryOpts): Promise<T> {
  const attempts = opts.attempts ?? 3;
  const baseDelayMs = opts.baseDelayMs ?? 400;
  let lastErr: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await fn();
    } catch (err: unknown) {
      lastErr = err;
      const retryable = err instanceof ShippingError ? err.retryable : true;
      if (!retryable || attempt === attempts) {
        if (err instanceof ShippingError) {
          logger.warn(opts.tag, `${opts.label} feilet (${err.code})`, { attempt, message: err.message });
        } else {
          logger.error(opts.tag, `${opts.label} kastet uventet feil`, { attempt, error: String(err) });
        }
        throw err;
      }
      const delay = baseDelayMs * Math.pow(2, attempt - 1);
      logger.info(opts.tag, `${opts.label} retry ${attempt}/${attempts - 1} om ${delay}ms`, { reason: err instanceof Error ? err.message : String(err) });
      await sleep(delay);
    }
  }
  throw lastErr;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function deterministicId(seed: string, length: number): string {
  return createHash("sha256").update(seed).digest("hex").slice(0, length);
}

export async function readJson(res: Response): Promise<Record<string, unknown>> {
  try {
    const data = await res.json();
    if (data && typeof data === "object" && !Array.isArray(data)) {
      return data as Record<string, unknown>;
    }
    return {};
  } catch {
    return {};
  }
}

export function pick(obj: Record<string, unknown> | null | undefined, key: string): unknown {
  if (!obj || typeof obj !== "object") return undefined;
  return (obj as Record<string, unknown>)[key];
}

export function stringOrEmpty(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return "";
}
