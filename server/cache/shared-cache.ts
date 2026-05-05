// Task #1070 — Delt cache-abstraksjon for storefront-cachene.
//
// Bakgrunn: Task #1052 (rating-aggregat) og Task #1061 (produkt-liste)
// la inn per-prosess `Map`-cacher i `server/storage/storefront.ts`.
// Det fungerer fint i én Node-prosess, men så snart vi skalerer
// horisontalt (blue/green deploy, autoscale med flere workers, fork
// per kjerne) får hver prosess sin egen kalde cache OG invaliderer
// kun sin egen kopi. En bulk-pris-import på node A vil servere
// utdaterte priser fra node B i opptil 60s.
//
// Denne fila gir en liten `SharedCache<V>` som:
//   - Holder verdiene lokalt (TTL-Map) — vi vil fortsatt ikke gå over
//     nettet for å lese hver request, det er hele poenget med cachen.
//   - Lytter på en pub/sub-kanal for invaliderings-events fra andre
//     prosesser. Når en annen prosess invaliderer en nøkkel (eller
//     hele cachen), fjerner vi den lokale kopien innen <1s.
//   - Publiserer egne invaliderings-events på samme kanal når vår
//     prosess kaller `invalidate()`. Vi merker meldinger med en
//     `instanceId` så vi ikke prosesserer våre egne ekko.
//
// Transport-laget er pluggbart bak `CacheTransport`. Standard er
// `InMemoryTransport` (samme oppførsel som før — én prosess, ingen
// pub/sub over nettet). Setter du `CACHE_TRANSPORT=postgres-notify`
// brukes Postgres `LISTEN/NOTIFY` mot pool-en i `server/db.ts`. Vi
// valgte Postgres-NOTIFY framfor Redis fordi vi allerede har en pool
// koblet til samme DB i alle prosesser, og fordi invaliderings-events
// er små, sjeldne og tåler "at-most-once"-leveranse (TTL-en er
// fallback hvis en NOTIFY skulle gå tapt under reconnect).
//
// TTL-kontrakten (60s) holdes uendret — invalideringen er kun en
// eksplisitt vei til raskere cache-bust på tvers av prosesser.

import { logger } from "../logger";
import { pool } from "../db";

// ---------------------------------------------------------------------
// Transport-laget
// ---------------------------------------------------------------------

export interface CacheTransport {
  /**
   * Send en invaliderings-melding til alle abonnenter på `channel`.
   * Implementasjonen må *ikke* levere meldingen synkront tilbake til
   * `subscribe`-handlerne i samme prosess — vi vil at flowen skal
   * speile cross-process-leveranse (asynkron), slik at `invalidate()`
   * ikke ender opp med å re-trigge sin egen handler i samme tick.
   */
  publish(channel: string, message: string): void;

  /** Abonner på `channel`. Handler kalles asynkront for hver melding. */
  subscribe(channel: string, handler: (message: string) => void): void;
}

class InMemoryTransport implements CacheTransport {
  private subs = new Map<string, Set<(m: string) => void>>();

  publish(channel: string, message: string): void {
    const set = this.subs.get(channel);
    if (!set || set.size === 0) return;
    // Asynkron leveranse — gjør at en `publish()` fra inni `invalidate()`
    // ikke ender opp i samme handler i samme tick (vi har uansett en
    // instanceId-filter, men dette holder kontrakten konsistent med
    // PostgresNotifyTransport).
    const handlers = [...set];
    queueMicrotask(() => {
      for (const h of handlers) {
        try {
          h(message);
        } catch (err) {
          logger.error("SharedCache", "InMemoryTransport handler threw", {
            err: err instanceof Error ? err.message : String(err),
          });
        }
      }
    });
  }

  subscribe(channel: string, handler: (m: string) => void): void {
    let set = this.subs.get(channel);
    if (!set) {
      set = new Set();
      this.subs.set(channel, set);
    }
    set.add(handler);
  }
}

// Sanitize channel-navn til en gyldig SQL-identifier for LISTEN.
// Alle kanal-navn vi bruker internt er hardkodet og passer allerede
// [a-zA-Z0-9_]; sanitizen er en sikkerhetsline mot framtidige
// callere som måtte sende inn noe annet.
function sanitizeChannel(channel: string): string {
  return channel.replace(/[^a-zA-Z0-9_]/g, "_");
}

class PostgresNotifyTransport implements CacheTransport {
  // Vi holder én dedikert client checked out av pool-en for LISTEN.
  // pg krever at samme client som kjører LISTEN holdes i live for å
  // motta NOTIFY-er; en client checked out fra pool-en for én query
  // ville blitt resirkulert.
  private clientPromise: Promise<import("pg").PoolClient> | null = null;
  private handlers = new Map<string, Set<(m: string) => void>>();
  // Sett av kanaler som *bør* være aktive (uavhengig av om dagens
  // client faktisk har kjørt LISTEN ennå). Brukes både til å unngå
  // dobbel-LISTEN i samme client OG til å re-LISTENe alt etter en
  // reconnect — uten dette ville cross-process-invalidering stille
  // dødd etter første transient connection-tap (TTL ville fortsatt
  // begrenset stale-vinduet til ~60s, men det er nettopp det vi
  // prøver å unngå).
  private wantedChannels = new Set<string>();

  private resetClientAndScheduleRelisten(reason: string): void {
    if (!this.clientPromise) return;
    this.clientPromise = null;
    if (this.wantedChannels.size === 0) return;
    logger.info("SharedCache", "PG LISTEN client lost — re-subscribing channels", {
      reason,
      channels: this.wantedChannels.size,
    });
    // Trigge ny client + LISTEN på alle kjente kanaler. Vi venter ikke
    // på resultatet — getClient() er idempotent og feil logges der.
    this.getClient()
      .then((client) =>
        Promise.all(
          [...this.wantedChannels].map((ch) =>
            client.query(`LISTEN "${sanitizeChannel(ch)}"`).catch((err: Error) => {
              logger.error("SharedCache", "PG re-LISTEN failed", { channel: ch, err: err.message });
            }),
          ),
        ),
      )
      .catch((err: Error) => {
        logger.error("SharedCache", "PG reconnect failed", { err: err.message });
      });
  }

  private async getClient(): Promise<import("pg").PoolClient> {
    if (!this.clientPromise) {
      this.clientPromise = pool.connect().then((client) => {
        client.on("notification", (msg) => {
          if (!msg.channel) return;
          const set = this.handlers.get(msg.channel);
          if (!set) return;
          const payload = msg.payload ?? "";
          for (const h of set) {
            try {
              h(payload);
            } catch (err) {
              logger.error("SharedCache", "PG notification handler threw", {
                err: err instanceof Error ? err.message : String(err),
              });
            }
          }
        });
        client.on("error", (err: Error) => {
          logger.error("SharedCache", "PG LISTEN client error", { err: err.message });
          this.resetClientAndScheduleRelisten("client_error");
        });
        client.on("end", () => {
          // Hvis pg eller pool-en lukker forbindelsen (f.eks. ved
          // serverside-restart) får vi `end` uten `error`. Vi må
          // fortsatt re-LISTENe.
          this.resetClientAndScheduleRelisten("client_end");
        });
        return client;
      });
    }
    return this.clientPromise;
  }

  publish(channel: string, message: string): void {
    // pg_notify() er trygt mot SQL-injeksjon (parameterisert) og
    // godtar vilkårlige strenger som payload (vs. NOTIFY-statementet
    // som krever litteral). Vi bruker derfor pg_notify uansett.
    pool.query("SELECT pg_notify($1, $2)", [channel, message]).catch((err: Error) => {
      logger.error("SharedCache", "pg_notify failed", { channel, err: err.message });
    });
  }

  subscribe(channel: string, handler: (m: string) => void): void {
    let set = this.handlers.get(channel);
    if (!set) {
      set = new Set();
      this.handlers.set(channel, set);
    }
    set.add(handler);
    if (!this.wantedChannels.has(channel)) {
      this.wantedChannels.add(channel);
      const safe = sanitizeChannel(channel);
      this.getClient()
        .then((client) => client.query(`LISTEN "${safe}"`))
        .catch((err: Error) => {
          logger.error("SharedCache", "PG LISTEN failed", { channel, err: err.message });
          // Behold kanalen i wantedChannels — neste reconnect vil
          // forsøke LISTEN på nytt. Det er tryggere enn å glemme den
          // (gammel oppførsel fjernet kanalen og lot cross-process-
          // invalidering stille dø).
        });
    }
  }
}

let defaultTransport: CacheTransport | null = null;

export function getDefaultCacheTransport(): CacheTransport {
  if (defaultTransport) return defaultTransport;
  const mode = (process.env.CACHE_TRANSPORT || "memory").toLowerCase();
  if (mode === "postgres-notify" || mode === "postgres" || mode === "pg") {
    logger.info("SharedCache", "Using postgres-notify transport for cross-process cache invalidation");
    defaultTransport = new PostgresNotifyTransport();
  } else {
    defaultTransport = new InMemoryTransport();
  }
  return defaultTransport;
}

/** Test-only: bytt ut transporten (eller nullstill til auto-deteksjon). */
export function _setDefaultCacheTransportForTests(t: CacheTransport | null): void {
  defaultTransport = t;
}

/** Test-only fabrikker — ikke en del av kontrakten utenfor tester. */
export function _createInMemoryTransportForTests(): CacheTransport {
  return new InMemoryTransport();
}

// ---------------------------------------------------------------------
// SharedCache<V>
// ---------------------------------------------------------------------
//
// Unik per-prosess id som merker invaliderings-meldinger. Brukes til å
// droppe vårt eget ekko når transporten leverer det tilbake (særlig i
// in-memory-modus der publish→subscribe skjer i samme prosess).

// Hver SharedCache får sin egen `instanceId` (vs. én per prosess) slik
// at flere instanser i samme prosess kan invalidere hverandre. I prod
// finnes det normalt bare én instans per cache per prosess, men per-
// instans-id-en gir oss også en testbar abstraksjon: vi kan koble to
// SharedCache-er på samme transport for å simulere to noder.
let nextInstanceCounter = 0;
function nextInstanceId(): string {
  nextInstanceCounter += 1;
  return `${process.pid}-${nextInstanceCounter}-${Math.random().toString(36).slice(2, 10)}`;
}

interface SharedCacheOptions {
  /** Brukes i logg-meldinger. */
  name: string;
  /** Pub/sub-kanal for invaliderings-events. Bør være globalt unik. */
  channel: string;
  /** Levetid per nøkkel i ms. */
  ttlMs: number;
  /** Override default transport (mest for tester). */
  transport?: CacheTransport;
  /** Hvor ofte vi skriver hit-rate-loggen (per `bumpLogCounter`-call). */
  logEvery?: number;
}

interface CacheEntry<V> {
  value: V;
  expiresAt: number;
}

interface InvalidateMessage {
  instanceId: string;
  key: string | null;
}

export class SharedCache<V> {
  private store = new Map<string, CacheEntry<V>>();
  private hits = 0;
  private misses = 0;
  private logCounter = 0;
  private readonly name: string;
  private readonly channel: string;
  private readonly ttlMs: number;
  private readonly transport: CacheTransport;
  private readonly logEvery: number;
  private readonly instanceId: string;

  constructor(opts: SharedCacheOptions) {
    this.name = opts.name;
    this.channel = opts.channel;
    this.ttlMs = opts.ttlMs;
    this.transport = opts.transport ?? getDefaultCacheTransport();
    this.logEvery = opts.logEvery ?? 50;
    this.instanceId = nextInstanceId();
    this.transport.subscribe(this.channel, (raw) => this.handleRemoteInvalidation(raw));
  }

  private handleRemoteInvalidation(raw: string): void {
    let msg: InvalidateMessage;
    try {
      msg = JSON.parse(raw) as InvalidateMessage;
    } catch {
      return;
    }
    if (!msg || typeof msg !== "object") return;
    if (msg.instanceId === this.instanceId) return;
    if (msg.key == null) {
      const size = this.store.size;
      this.store.clear();
      if (size > 0) {
        logger.info("SharedCache", `${this.name} cleared by remote invalidation`, { evicted: size });
      }
    } else {
      const existed = this.store.delete(msg.key);
      if (existed) {
        logger.info("SharedCache", `${this.name} entry evicted by remote invalidation`, { key: msg.key });
      }
    }
  }

  get(key: string): V | undefined {
    const now = Date.now();
    const entry = this.store.get(key);
    if (entry && entry.expiresAt > now) {
      this.hits++;
      return entry.value;
    }
    if (entry) this.store.delete(key);
    this.misses++;
    return undefined;
  }

  set(key: string, value: V): void {
    this.store.set(key, { value, expiresAt: Date.now() + this.ttlMs });
  }

  /**
   * Tøm en enkelt nøkkel (eller hele cachen hvis `key` er null/undefined).
   * Sender også en pub/sub-melding så andre prosesser tømmer sin lokale
   * kopi.
   */
  invalidate(key?: string | null): void {
    if (key == null) {
      const size = this.store.size;
      this.store.clear();
      if (size > 0) {
        logger.info("SharedCache", `${this.name} fully invalidated`, { evicted: size });
      }
    } else {
      const existed = this.store.delete(key);
      if (existed) {
        logger.info("SharedCache", `${this.name} entry invalidated`, { key });
      }
    }
    const msg: InvalidateMessage = { instanceId: this.instanceId, key: key ?? null };
    try {
      this.transport.publish(this.channel, JSON.stringify(msg));
    } catch (err) {
      logger.error("SharedCache", `${this.name} publish failed`, {
        err: err instanceof Error ? err.message : String(err),
      });
    }
  }

  /**
   * Øk hit-rate-log-telleren. Kall med antall logiske requests denne
   * batchen representerer (rating-cachen øker med antall slug-er per
   * request, list-cachen med 1 per request).
   */
  bumpLogCounter(by = 1): void {
    this.logCounter += by;
    if (this.logCounter >= this.logEvery) {
      const total = this.hits + this.misses;
      const hitRatePct = total > 0 ? Math.round((this.hits / total) * 1000) / 10 : 0;
      logger.info("SharedCache", `${this.name} stats`, {
        hits: this.hits,
        misses: this.misses,
        hitRate: `${hitRatePct}%`,
        size: this.store.size,
        ttlMs: this.ttlMs,
      });
      this.logCounter = 0;
    }
  }

  getStats(): { hits: number; misses: number; size: number; hitRate: number } {
    const total = this.hits + this.misses;
    return {
      hits: this.hits,
      misses: this.misses,
      size: this.store.size,
      hitRate: total > 0 ? this.hits / total : 0,
    };
  }

  /** Test-helper: nullstill alt (cache + tellere + log-counter). */
  _resetForTests(): void {
    this.store.clear();
    this.hits = 0;
    this.misses = 0;
    this.logCounter = 0;
  }
}
