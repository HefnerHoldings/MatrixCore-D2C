// Tracking-binding. Skjellet sender events videre til CDP via det
// eksisterende `/api/v1/track`-endepunktet (når det er tilgjengelig).
// Hvis ikke — events bufres i minne og kan flushes senere.

import type { MobileClient } from "./client";

export interface TrackEvent {
  event: string;
  properties?: Record<string, unknown>;
  userId?: string | null;
  anonymousId?: string;
  timestamp?: string;
}

const buffer: TrackEvent[] = [];
const MAX_BUFFER = 100;

export async function track(client: MobileClient, evt: TrackEvent): Promise<void> {
  buffer.push({ ...evt, timestamp: evt.timestamp ?? new Date().toISOString() });
  if (buffer.length > MAX_BUFFER) buffer.shift();
  await flush(client).catch(() => { /* swallow — events forblir i buffer */ });
}

export async function identify(client: MobileClient, userId: string, traits?: Record<string, unknown>): Promise<void> {
  await client.request("/api/v1/profiles/identify", {
    method: "POST",
    body: JSON.stringify({ userId, traits }),
  }).catch(() => { /* identify er best-effort */ });
}

async function flush(client: MobileClient): Promise<void> {
  if (buffer.length === 0) return;
  const batch = buffer.splice(0, buffer.length);
  try {
    await client.request("/api/v1/track", {
      method: "POST",
      body: JSON.stringify({ events: batch }),
    });
  } catch (err) {
    // Returnér events til buffer ved feil så vi kan retry'e neste flush.
    buffer.unshift(...batch);
    throw err;
  }
}
