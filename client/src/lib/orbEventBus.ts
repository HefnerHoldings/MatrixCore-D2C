// Task #2181 — Orb telemetri-buss.
//
// Typed pub/sub for orb-relevante hendelser (ordre, jobber, fraud, deploy,
// SMS, abandoned carts, varsler). Bussen er rate-limited (maks 6 events
// per sekund) og dropper duplikater i samme tick for å unngå puls-storm.
//
// Bussen eksponerer en stabil API som `useOrbTelemetry` (og dermed orben
// sin canvas-render) konsumerer. Render-laget endres ikke i denne tasken
// — bare plumbingen.

export type OrbEventType =
  | "order.created"
  | "order.failed"
  | "job.started"
  | "job.completed"
  | "fraud.flagged"
  | "sms.delivered"
  | "cart.abandoned"
  | "deploy.rolling"
  | "notification.new";

export type OrbSeverity = 0 | 1 | 2 | 3;

export interface OrbEvent {
  type: OrbEventType;
  severity: OrbSeverity;
  color: string;
  source?: string;
  payload?: Record<string, unknown>;
  ts: number;
  dedupKey?: string;
}

export type OrbEventInput = Omit<OrbEvent, "ts" | "color" | "severity"> & {
  ts?: number;
  color?: string;
  severity?: OrbSeverity;
};

const DEFAULT_SEVERITY: Record<OrbEventType, OrbSeverity> = {
  "order.created": 1,
  "order.failed": 2,
  "job.started": 0,
  "job.completed": 0,
  "fraud.flagged": 3,
  "sms.delivered": 0,
  "cart.abandoned": 1,
  "deploy.rolling": 1,
  "notification.new": 2,
};

// Task #2183 — Royal Tan-luksuspalett:
//   gull for revenue-events (order.created), burgunder for feil/svindel.
const DEFAULT_COLOR: Record<OrbEventType, string> = {
  "order.created": "#d4af37",
  "order.failed": "#8b1e3f",
  "job.started": "#94a3b8",
  "job.completed": "#64748b",
  "fraud.flagged": "#a01a3a",
  "sms.delivered": "#0ea5e9",
  "cart.abandoned": "#f59e0b",
  "deploy.rolling": "#a855f7",
  "notification.new": "#eab308",
};

export type OrbEventListener = (event: OrbEvent) => void;

const RATE_LIMIT_PER_SECOND = 6;
const RATE_LIMIT_WINDOW_MS = 1000;
const DEDUP_WINDOW_MS = 16; // ~1 frame @ 60fps

interface BusOptions {
  ratePerSecond?: number;
  dedupWindowMs?: number;
  now?: () => number;
}

export class OrbEventBus {
  private listeners = new Set<OrbEventListener>();
  private typed = new Map<OrbEventType, Set<OrbEventListener>>();
  private timestamps: number[] = [];
  private recentDedup = new Map<string, number>();
  private readonly ratePerSecond: number;
  private readonly dedupWindowMs: number;
  private readonly now: () => number;
  private droppedRate = 0;
  private droppedDedup = 0;

  constructor(opts: BusOptions = {}) {
    this.ratePerSecond = opts.ratePerSecond ?? RATE_LIMIT_PER_SECOND;
    this.dedupWindowMs = opts.dedupWindowMs ?? DEDUP_WINDOW_MS;
    this.now = opts.now ?? (() => Date.now());
  }

  subscribe(listener: OrbEventListener): () => void;
  subscribe(type: OrbEventType, listener: OrbEventListener): () => void;
  subscribe(
    typeOrListener: OrbEventType | OrbEventListener,
    listener?: OrbEventListener,
  ): () => void {
    if (typeof typeOrListener === "function") {
      this.listeners.add(typeOrListener);
      return () => this.listeners.delete(typeOrListener);
    }
    const fn = listener!;
    let set = this.typed.get(typeOrListener);
    if (!set) {
      set = new Set();
      this.typed.set(typeOrListener, set);
    }
    set.add(fn);
    return () => set!.delete(fn);
  }

  emit(input: OrbEventInput): boolean {
    const ts = input.ts ?? this.now();

    // Dedup window — samme dedupKey innen DEDUP_WINDOW_MS slettes.
    if (input.dedupKey) {
      const last = this.recentDedup.get(input.dedupKey);
      if (last !== undefined && ts - last < this.dedupWindowMs) {
        this.droppedDedup++;
        return false;
      }
      this.recentDedup.set(input.dedupKey, ts);
      // Liten GC: rydd nøkler eldre enn 1s.
      if (this.recentDedup.size > 64) {
        for (const [k, v] of this.recentDedup) {
          if (ts - v > RATE_LIMIT_WINDOW_MS) this.recentDedup.delete(k);
        }
      }
    }

    // Rate limit — token-bucket (siste sekund).
    this.timestamps = this.timestamps.filter(
      (t) => ts - t < RATE_LIMIT_WINDOW_MS,
    );
    if (this.timestamps.length >= this.ratePerSecond) {
      this.droppedRate++;
      return false;
    }
    this.timestamps.push(ts);

    const event: OrbEvent = {
      type: input.type,
      severity: input.severity ?? DEFAULT_SEVERITY[input.type],
      color: input.color ?? DEFAULT_COLOR[input.type],
      source: input.source,
      payload: input.payload,
      ts,
      dedupKey: input.dedupKey,
    };

    for (const fn of this.listeners) {
      try { fn(event); } catch {}
    }
    const set = this.typed.get(event.type);
    if (set) {
      for (const fn of set) {
        try { fn(event); } catch {}
      }
    }
    return true;
  }

  getStats() {
    return {
      droppedRate: this.droppedRate,
      droppedDedup: this.droppedDedup,
      activeListeners: this.listeners.size,
    };
  }

  reset() {
    this.timestamps = [];
    this.recentDedup.clear();
    this.droppedRate = 0;
    this.droppedDedup = 0;
  }
}

// Singleton — hele admin-klienten deler én buss.
export const orbEventBus = new OrbEventBus();
