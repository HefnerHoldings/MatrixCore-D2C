export class TTLCache {
  private store = new Map<string, { value: unknown; expiresAt: number }>();
  private defaultTTL: number;

  constructor(defaultTTLSeconds: number = 90) {
    this.defaultTTL = defaultTTLSeconds * 1000;
  }

  get<T>(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value as T;
  }

  set<T>(key: string, value: T, ttlSeconds?: number): void {
    const ttl = (ttlSeconds ?? this.defaultTTL / 1000) * 1000;
    this.store.set(key, { value, expiresAt: Date.now() + ttl });
  }

  invalidate(key: string): void {
    this.store.delete(key);
  }

  invalidatePrefix(prefix: string): void {
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) {
        this.store.delete(key);
      }
    }
  }

  invalidateAll(): void {
    this.store.clear();
  }

  get size(): number {
    return this.store.size;
  }
}

export const statsCache = new TTLCache(90);

export const CACHE_KEYS = {
  ORDER_STATS: "stats:orders",
  ARTICLE_STATS: "stats:articles",
  CUSTOMER_STATS: "stats:customers",
  NEWSLETTER_STATS: "stats:newsletter",
} as const;

export function invalidateOrderCaches(): void {
  statsCache.invalidatePrefix(CACHE_KEYS.ORDER_STATS);
  statsCache.invalidate(CACHE_KEYS.CUSTOMER_STATS);
}

export function invalidateArticleCaches(): void {
  statsCache.invalidate(CACHE_KEYS.ARTICLE_STATS);
}

export function invalidateNewsletterCaches(): void {
  statsCache.invalidate(CACHE_KEYS.NEWSLETTER_STATS);
}

export function invalidateAllStatsCaches(): void {
  statsCache.invalidateAll();
}
