// Task #2765 — Calendar-sync for booking. Lar ansatte koble Google
// Calendar (OAuth2) eller Outlook (Microsoft Graph) til sin admin-
// profil og få:
//
//   1) Push: nye/oppdaterte bookinger der ansatt er allokert ressurs
//      dyttes som event i kalenderen (med cancel ved avbestilling).
//   2) Pull: eksterne kalender-events leses inn som
//      `external_calendar_busy_blocks` og blokkerer slot i
//      tilgjengelighets-motoren.
//   3) Disconnect: setter status='disconnected' og fjerner tokens,
//      men beholder `booking_calendar_events`-rader så historiske
//      kalender-events ikke fjernes ved et uhell.
//
// OAuth-callback-flyten:
//   - Frontend åpner provider-spesifikk authorize-URL fra
//     `getAuthorizeUrl()`. Bruker logger inn og blir sendt tilbake
//     til en redirect_uri admin har satt opp.
//   - Frontend POSTer authorization-code + redirect_uri til
//     `/api/admin/me/calendar-sync/:provider/connect` som kaller
//     `connectProvider()` her — bytter code mot tokens og persisterer.
//
// Tokens lagres felt-kryptert i `staff_calendar_connections` (per-user,
// ikke per tenant — derfor ikke i `connector_secrets`-stordatabasen
// som er designet for tenant-scope). Vi bruker samme AES-256-GCM-
// primitiv som SecretStore via `calendar-token-crypto`: en
// `encv1:<base64-json>`-envelope skrives inn i de eksisterende
// `access_token`/`refresh_token`-kolonnene. Disconnect tømmer tokens.
// Eksisterende klartekst-rader migreres ved oppstart (Task #2801).

import { randomUUID, randomBytes } from "node:crypto";
import { and, eq, gte, inArray, isNotNull, lte } from "drizzle-orm";
import { encryptToken, decryptToken } from "./calendar-token-crypto";
import { db } from "../../db";
import {
  bookings,
  bookingCalendarEvents,
  bookingResourceAllocations,
  externalCalendarBusyBlocks,
  resources,
  services,
  staffCalendarConnections,
  type StaffCalendarConnection,
} from "@shared/schema";
import { logger } from "../../logger";
import { invalidateAvailabilityCache } from "./availability";

const TAG = "CalendarSync";

export type CalendarProvider = "google" | "outlook";

const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_API_BASE = "https://www.googleapis.com/calendar/v3";
const GOOGLE_SCOPES = [
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/userinfo.email",
].join(" ");

const MS_TOKEN_URL = "https://login.microsoftonline.com/common/oauth2/v2.0/token";
const MS_AUTHORIZE_URL = "https://login.microsoftonline.com/common/oauth2/v2.0/authorize";
const MS_API_BASE = "https://graph.microsoft.com/v1.0";
const MS_SCOPES = ["Calendars.ReadWrite", "User.Read", "offline_access"].join(" ");

const PULL_HORIZON_DAYS = 60;

// Task #2800 — webhook (push) i stedet for polling.
// Google watch: maks 30 dager. Vi fornyer ved ~25 dager igjen.
// Microsoft Graph /me/events subscription: maks ~70 timer. Vi setter
// 60 timer og fornyer ved < 24 timer igjen. Begge svinger pr. tjeneste
// så vi velger konservative buffer-vinduer.
const GOOGLE_WATCH_TTL_SEC = 25 * 24 * 3600; // 25 dager — fornyes før 30d-cap
const GRAPH_SUBSCRIPTION_TTL_HOURS = 60;
const RENEW_BEFORE_GOOGLE_MS = 24 * 3600 * 1000; // forny hvis < 24t igjen
const RENEW_BEFORE_GRAPH_MS = 12 * 3600 * 1000; // forny hvis < 12t igjen

function envFor(provider: CalendarProvider): { clientId?: string; clientSecret?: string } {
  if (provider === "google") {
    return {
      clientId: process.env.GOOGLE_CALENDAR_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CALENDAR_CLIENT_SECRET,
    };
  }
  return {
    clientId: process.env.MS_GRAPH_CLIENT_ID,
    clientSecret: process.env.MS_GRAPH_CLIENT_SECRET,
  };
}

// --------------------- Authorize-URL ----------------------------------
export function getAuthorizeUrl(
  provider: CalendarProvider,
  redirectUri: string,
  state: string,
): string {
  const { clientId } = envFor(provider);
  if (!clientId) {
    throw new Error(`${provider}_oauth_not_configured`);
  }
  if (provider === "google") {
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: GOOGLE_SCOPES,
      access_type: "offline",
      prompt: "consent",
      state,
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: MS_SCOPES,
    response_mode: "query",
    state,
  });
  return `${MS_AUTHORIZE_URL}?${params.toString()}`;
}

// --------------------- Token-utveksling -------------------------------
interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  token_type?: string;
}

async function exchangeCodeForTokens(
  provider: CalendarProvider,
  code: string,
  redirectUri: string,
): Promise<TokenResponse> {
  const { clientId, clientSecret } = envFor(provider);
  if (!clientId || !clientSecret) throw new Error(`${provider}_oauth_not_configured`);
  const url = provider === "google" ? GOOGLE_TOKEN_URL : MS_TOKEN_URL;
  const body = new URLSearchParams({
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri,
    grant_type: "authorization_code",
  });
  if (provider === "outlook") body.set("scope", MS_SCOPES);
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`token_exchange_failed: ${res.status} ${text.slice(0, 200)}`);
  }
  return (await res.json()) as TokenResponse;
}

async function refreshAccessToken(conn: StaffCalendarConnection): Promise<TokenResponse> {
  const refreshPlain = decryptToken(conn.refreshToken);
  if (!refreshPlain) throw new Error("no_refresh_token");
  const { clientId, clientSecret } = envFor(conn.provider as CalendarProvider);
  if (!clientId || !clientSecret) throw new Error(`${conn.provider}_oauth_not_configured`);
  const url = conn.provider === "google" ? GOOGLE_TOKEN_URL : MS_TOKEN_URL;
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshPlain,
    grant_type: "refresh_token",
  });
  if (conn.provider === "outlook") body.set("scope", MS_SCOPES);
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`token_refresh_failed: ${res.status} ${text.slice(0, 200)}`);
  }
  return (await res.json()) as TokenResponse;
}

// --------------------- Account-discovery -------------------------------
async function fetchAccountEmail(
  provider: CalendarProvider,
  accessToken: string,
): Promise<string | null> {
  try {
    if (provider === "google") {
      const res = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { email?: string };
      return data.email ?? null;
    }
    const res = await fetch(`${MS_API_BASE}/me`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { mail?: string; userPrincipalName?: string };
    return data.mail ?? data.userPrincipalName ?? null;
  } catch {
    return null;
  }
}

// --------------------- Public API: connect / disconnect ----------------
export async function connectProvider(input: {
  userId: string;
  provider: CalendarProvider;
  code: string;
  redirectUri: string;
}): Promise<StaffCalendarConnection> {
  const tokens = await exchangeCodeForTokens(input.provider, input.code, input.redirectUri);
  const accountEmail = await fetchAccountEmail(input.provider, tokens.access_token);
  const expiresAt = tokens.expires_in
    ? new Date(Date.now() + tokens.expires_in * 1000 - 60_000)
    : null;
  const calendarId = input.provider === "google" ? "primary" : "primary";

  const [existing] = await db
    .select()
    .from(staffCalendarConnections)
    .where(
      and(
        eq(staffCalendarConnections.userId, input.userId),
        eq(staffCalendarConnections.provider, input.provider),
      ),
    )
    .limit(1);

  let result: StaffCalendarConnection;
  if (existing) {
    const [updated] = await db
      .update(staffCalendarConnections)
      .set({
        status: "connected",
        accountEmail,
        calendarId,
        accessToken: encryptToken(tokens.access_token),
        // Microsoft Graph rotates refresh tokens — beholder gammel (allerede
        // kryptert) hvis ny mangler.
        refreshToken: tokens.refresh_token
          ? encryptToken(tokens.refresh_token)
          : existing.refreshToken,
        tokenExpiresAt: expiresAt,
        scope: tokens.scope ?? null,
        lastSyncError: null,
        disconnectedAt: null,
        updatedAt: new Date(),
      })
      .where(eq(staffCalendarConnections.id, existing.id))
      .returning();
    result = updated;
  } else {
    const [created] = await db
      .insert(staffCalendarConnections)
      .values({
        userId: input.userId,
        provider: input.provider,
        status: "connected",
        accountEmail,
        calendarId,
        accessToken: encryptToken(tokens.access_token),
        refreshToken: tokens.refresh_token ? encryptToken(tokens.refresh_token) : null,
        tokenExpiresAt: expiresAt,
        scope: tokens.scope ?? null,
      })
      .returning();
    result = created;
  }
  // Task #2800 — registrer webhook-kanal så vi får live-notifikasjoner i
  // stedet for å polle. Fire-and-forget: feiler det, fortsetter vi (polling
  // som fallback). Eventuell feil logges på raden.
  void registerWebhookForConnection(result.id).catch((err) =>
    logger.warn(TAG, "register webhook feilet", {
      connectionId: result.id,
      err: err instanceof Error ? err.message : String(err),
    }),
  );
  return result;
}

export async function disconnectProvider(
  userId: string,
  provider: CalendarProvider,
): Promise<void> {
  const [existing] = await db
    .select()
    .from(staffCalendarConnections)
    .where(
      and(
        eq(staffCalendarConnections.userId, userId),
        eq(staffCalendarConnections.provider, provider),
      ),
    )
    .limit(1);
  if (!existing) return;
  // Task #2800 — forsøk å avregistrere webhook-kanalen før vi tømmer tokens.
  // Feiler det er det greit — Google/Graph utløper kanalen uansett.
  if (existing.webhookChannelId) {
    try {
      await unregisterWebhookForConnectionRow(existing);
    } catch (err) {
      logger.warn(TAG, "unregister webhook feilet", {
        connectionId: existing.id,
        err: err instanceof Error ? err.message : String(err),
      });
    }
  }
  await db
    .update(staffCalendarConnections)
    .set({
      status: "disconnected",
      accessToken: null,
      refreshToken: null,
      tokenExpiresAt: null,
      webhookChannelId: null,
      webhookResourceId: null,
      webhookClientToken: null,
      webhookExpiresAt: null,
      webhookError: null,
      disconnectedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(staffCalendarConnections.id, existing.id));
  // Drop pulled busy-blocks så de ikke blokkerer tilgjengeligheten lenger.
  // Historiske `booking_calendar_events` beholdes per task-krav.
  await db
    .delete(externalCalendarBusyBlocks)
    .where(eq(externalCalendarBusyBlocks.connectionId, existing.id));
  invalidateAvailabilityCache();
  logger.info(TAG, "Frakoblet ekstern kalender", { userId, provider });
}

export async function listConnectionsForUser(
  userId: string,
): Promise<StaffCalendarConnection[]> {
  return db
    .select()
    .from(staffCalendarConnections)
    .where(eq(staffCalendarConnections.userId, userId));
}

// --------------------- Token-refresh-helper ----------------------------
async function ensureFreshAccessToken(
  conn: StaffCalendarConnection,
): Promise<{ accessToken: string; conn: StaffCalendarConnection } | null> {
  if (conn.status !== "connected" || !conn.accessToken) return null;
  const now = Date.now();
  const exp = conn.tokenExpiresAt ? conn.tokenExpiresAt.getTime() : 0;
  if (exp > now + 60_000) {
    const accessPlain = decryptToken(conn.accessToken);
    if (!accessPlain) return null;
    return { accessToken: accessPlain, conn };
  }
  if (!conn.refreshToken) return null;
  try {
    const fresh = await refreshAccessToken(conn);
    const expiresAt = fresh.expires_in
      ? new Date(Date.now() + fresh.expires_in * 1000 - 60_000)
      : null;
    const [updated] = await db
      .update(staffCalendarConnections)
      .set({
        accessToken: encryptToken(fresh.access_token),
        refreshToken: fresh.refresh_token ? encryptToken(fresh.refresh_token) : conn.refreshToken,
        tokenExpiresAt: expiresAt,
        scope: fresh.scope ?? conn.scope,
        updatedAt: new Date(),
      })
      .where(eq(staffCalendarConnections.id, conn.id))
      .returning();
    return { accessToken: fresh.access_token, conn: updated };
  } catch (err) {
    await markConnectionError(conn.id, err instanceof Error ? err.message : String(err));
    return null;
  }
}

async function markConnectionError(connectionId: string, message: string): Promise<void> {
  await db
    .update(staffCalendarConnections)
    .set({
      status: "error",
      lastSyncError: message.slice(0, 500),
      updatedAt: new Date(),
    })
    .where(eq(staffCalendarConnections.id, connectionId));
}

// --------------------- Push: booking → ekstern kalender ----------------
interface CalendarEventInput {
  summary: string;
  description?: string;
  startsAt: Date;
  endsAt: Date;
  location?: string | null;
  attendeeEmails?: string[];
}

async function createExternalEvent(
  provider: CalendarProvider,
  calendarId: string,
  accessToken: string,
  evt: CalendarEventInput,
): Promise<string> {
  if (provider === "google") {
    const body = {
      summary: evt.summary,
      description: evt.description,
      location: evt.location ?? undefined,
      start: { dateTime: evt.startsAt.toISOString() },
      end: { dateTime: evt.endsAt.toISOString() },
      attendees: evt.attendeeEmails?.map((email) => ({ email })),
    };
    const res = await fetch(
      `${GOOGLE_API_BASE}/calendars/${encodeURIComponent(calendarId)}/events`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      },
    );
    if (!res.ok) throw new Error(`google_event_create_failed: ${res.status}`);
    const data = (await res.json()) as { id?: string };
    if (!data.id) throw new Error("google_event_create_no_id");
    return data.id;
  }
  const body = {
    subject: evt.summary,
    body: { contentType: "Text", content: evt.description ?? "" },
    start: { dateTime: evt.startsAt.toISOString(), timeZone: "UTC" },
    end: { dateTime: evt.endsAt.toISOString(), timeZone: "UTC" },
    location: evt.location ? { displayName: evt.location } : undefined,
    attendees: evt.attendeeEmails?.map((email) => ({
      emailAddress: { address: email },
      type: "required",
    })),
  };
  const res = await fetch(`${MS_API_BASE}/me/events`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`outlook_event_create_failed: ${res.status}`);
  const data = (await res.json()) as { id?: string };
  if (!data.id) throw new Error("outlook_event_create_no_id");
  return data.id;
}

async function deleteExternalEvent(
  provider: CalendarProvider,
  calendarId: string,
  accessToken: string,
  externalEventId: string,
): Promise<void> {
  const url =
    provider === "google"
      ? `${GOOGLE_API_BASE}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(externalEventId)}`
      : `${MS_API_BASE}/me/events/${encodeURIComponent(externalEventId)}`;
  const res = await fetch(url, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  // 404/410 = allerede borte; godta som suksess.
  if (!res.ok && res.status !== 404 && res.status !== 410) {
    throw new Error(`${provider}_event_delete_failed: ${res.status}`);
  }
}

/** Push booking til alle ansattes koblede kalendere. Idempotent — eksisterende
 *  rad i `booking_calendar_events` betyr at vi ikke pusher på nytt. */
export async function pushBookingToCalendars(bookingId: string): Promise<void> {
  const [bk] = await db.select().from(bookings).where(eq(bookings.id, bookingId)).limit(1);
  if (!bk || bk.status === "cancelled") return;
  const allocs = await db
    .select()
    .from(bookingResourceAllocations)
    .where(eq(bookingResourceAllocations.bookingId, bookingId));
  if (allocs.length === 0) return;
  const resourceIds = allocs.map((a) => a.resourceId);
  const staffResources = await db
    .select()
    .from(resources)
    .where(inArray(resources.id, resourceIds));
  const userIds = staffResources
    .filter((r) => r.type === "staff" && r.userId)
    .map((r) => r.userId as string);
  if (userIds.length === 0) return;

  const conns = await db
    .select()
    .from(staffCalendarConnections)
    .where(
      and(
        inArray(staffCalendarConnections.userId, userIds),
        eq(staffCalendarConnections.status, "connected"),
      ),
    );
  if (conns.length === 0) return;

  const [svc] = await db.select().from(services).where(eq(services.id, bk.serviceId)).limit(1);
  const summary = `${svc?.name ?? "Booking"} — ${bk.contactName}`;
  const description = [
    `Booking-id: ${bk.id}`,
    bk.contactEmail ? `E-post: ${bk.contactEmail}` : null,
    bk.contactPhone ? `Tlf: ${bk.contactPhone}` : null,
    bk.notes ? `Notater: ${bk.notes}` : null,
  ]
    .filter(Boolean)
    .join("\n");

  for (const conn of conns) {
    const [already] = await db
      .select()
      .from(bookingCalendarEvents)
      .where(
        and(
          eq(bookingCalendarEvents.bookingId, bookingId),
          eq(bookingCalendarEvents.connectionId, conn.id),
        ),
      )
      .limit(1);
    if (already && already.status === "active") continue;

    const fresh = await ensureFreshAccessToken(conn);
    if (!fresh) continue;
    try {
      const externalId = await createExternalEvent(
        conn.provider as CalendarProvider,
        conn.calendarId ?? "primary",
        fresh.accessToken,
        {
          summary,
          description,
          startsAt: bk.scheduledFor,
          endsAt: bk.endAt,
        },
      );
      if (already) {
        await db
          .update(bookingCalendarEvents)
          .set({
            externalEventId: externalId,
            status: "active",
            lastPushedAt: new Date(),
            lastError: null,
          })
          .where(eq(bookingCalendarEvents.id, already.id));
      } else {
        await db.insert(bookingCalendarEvents).values({
          bookingId,
          connectionId: conn.id,
          provider: conn.provider,
          externalEventId: externalId,
          status: "active",
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.warn(TAG, "Push til kalender feilet", { bookingId, provider: conn.provider, err: msg });
      if (already) {
        await db
          .update(bookingCalendarEvents)
          .set({ status: "failed", lastError: msg, lastPushedAt: new Date() })
          .where(eq(bookingCalendarEvents.id, already.id));
      } else {
        await db.insert(bookingCalendarEvents).values({
          bookingId,
          connectionId: conn.id,
          provider: conn.provider,
          externalEventId: "",
          status: "failed",
          lastError: msg,
        });
      }
    }
  }
}

/** Slett pushede events for en booking (typisk ved cancel). Markerer
 *  `booking_calendar_events.status='cancelled'` — sletter ikke raden. */
export async function removeBookingFromCalendars(bookingId: string): Promise<void> {
  const rows = await db
    .select()
    .from(bookingCalendarEvents)
    .where(
      and(
        eq(bookingCalendarEvents.bookingId, bookingId),
        eq(bookingCalendarEvents.status, "active"),
      ),
    );
  for (const row of rows) {
    const [conn] = await db
      .select()
      .from(staffCalendarConnections)
      .where(eq(staffCalendarConnections.id, row.connectionId))
      .limit(1);
    if (!conn) continue;
    if (conn.status !== "connected") {
      // Bruker har koblet fra — la event-en ligge i deres kalender, marker
      // bare som cancelled hos oss så vi ikke prøver igjen.
      await db
        .update(bookingCalendarEvents)
        .set({ status: "cancelled", lastPushedAt: new Date() })
        .where(eq(bookingCalendarEvents.id, row.id));
      continue;
    }
    const fresh = await ensureFreshAccessToken(conn);
    if (!fresh || !row.externalEventId) continue;
    try {
      await deleteExternalEvent(
        conn.provider as CalendarProvider,
        conn.calendarId ?? "primary",
        fresh.accessToken,
        row.externalEventId,
      );
      await db
        .update(bookingCalendarEvents)
        .set({ status: "cancelled", lastPushedAt: new Date(), lastError: null })
        .where(eq(bookingCalendarEvents.id, row.id));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.warn(TAG, "Slett event feilet", { bookingId, err: msg });
      await db
        .update(bookingCalendarEvents)
        .set({ status: "failed", lastError: msg, lastPushedAt: new Date() })
        .where(eq(bookingCalendarEvents.id, row.id));
    }
  }
}

// --------------------- Pull: ekstern kalender → busy-blocks -----------
interface ExternalBusyEvent {
  externalEventId: string;
  summary: string | null;
  startsAt: Date;
  endsAt: Date;
}

async function listExternalBusyEvents(
  provider: CalendarProvider,
  calendarId: string,
  accessToken: string,
  fromIso: string,
  toIso: string,
): Promise<ExternalBusyEvent[]> {
  if (provider === "google") {
    const params = new URLSearchParams({
      timeMin: fromIso,
      timeMax: toIso,
      singleEvents: "true",
      orderBy: "startTime",
      maxResults: "250",
    });
    const res = await fetch(
      `${GOOGLE_API_BASE}/calendars/${encodeURIComponent(calendarId)}/events?${params.toString()}`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    if (!res.ok) throw new Error(`google_list_failed: ${res.status}`);
    const data = (await res.json()) as {
      items?: Array<{
        id: string;
        summary?: string;
        status?: string;
        transparency?: string;
        start?: { dateTime?: string; date?: string };
        end?: { dateTime?: string; date?: string };
      }>;
    };
    return (data.items ?? [])
      .filter((e) => e.status !== "cancelled" && e.transparency !== "transparent")
      .map((e) => {
        const start = e.start?.dateTime ?? (e.start?.date ? `${e.start.date}T00:00:00Z` : null);
        const end = e.end?.dateTime ?? (e.end?.date ? `${e.end.date}T00:00:00Z` : null);
        if (!start || !end) return null;
        return {
          externalEventId: e.id,
          summary: e.summary ?? null,
          startsAt: new Date(start),
          endsAt: new Date(end),
        };
      })
      .filter((x): x is ExternalBusyEvent => x !== null);
  }
  // Outlook: bruker /me/calendarView for å få utvidede recurrence-instanser.
  const url =
    `${MS_API_BASE}/me/calendarView?startDateTime=${encodeURIComponent(fromIso)}` +
    `&endDateTime=${encodeURIComponent(toIso)}&$top=250&$select=id,subject,start,end,showAs,isCancelled`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}`, Prefer: 'outlook.timezone="UTC"' },
  });
  if (!res.ok) throw new Error(`outlook_list_failed: ${res.status}`);
  const data = (await res.json()) as {
    value?: Array<{
      id: string;
      subject?: string;
      isCancelled?: boolean;
      showAs?: string;
      start?: { dateTime?: string };
      end?: { dateTime?: string };
    }>;
  };
  return (data.value ?? [])
    .filter((e) => !e.isCancelled && e.showAs !== "free")
    .map((e) => {
      if (!e.start?.dateTime || !e.end?.dateTime) return null;
      return {
        externalEventId: e.id,
        summary: e.subject ?? null,
        startsAt: new Date(e.start.dateTime + "Z"),
        endsAt: new Date(e.end.dateTime + "Z"),
      };
    })
    .filter((x): x is ExternalBusyEvent => x !== null);
}

/** Hent eksterne events for én tilkobling og oppdater
 *  `external_calendar_busy_blocks` for ALLE staff-ressurser som peker
 *  på denne brukeren. Avtegnes ved availability-cache-invalidering. */
export async function pullExternalBusyForConnection(
  connectionId: string,
): Promise<{ blocks: number; resources: number }> {
  const [conn] = await db
    .select()
    .from(staffCalendarConnections)
    .where(eq(staffCalendarConnections.id, connectionId))
    .limit(1);
  if (!conn || conn.status !== "connected") return { blocks: 0, resources: 0 };

  const staffRows = await db
    .select()
    .from(resources)
    .where(and(eq(resources.userId, conn.userId), eq(resources.type, "staff")));
  if (staffRows.length === 0) {
    await db
      .update(staffCalendarConnections)
      .set({ lastSyncAt: new Date(), lastSyncError: null, updatedAt: new Date() })
      .where(eq(staffCalendarConnections.id, conn.id));
    return { blocks: 0, resources: 0 };
  }

  const fresh = await ensureFreshAccessToken(conn);
  if (!fresh) return { blocks: 0, resources: 0 };

  const now = new Date();
  const horizon = new Date(now.getTime() + PULL_HORIZON_DAYS * 24 * 3600 * 1000);
  let events: ExternalBusyEvent[];
  try {
    events = await listExternalBusyEvents(
      conn.provider as CalendarProvider,
      conn.calendarId ?? "primary",
      fresh.accessToken,
      now.toISOString(),
      horizon.toISOString(),
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await db
      .update(staffCalendarConnections)
      .set({ lastSyncError: msg.slice(0, 500), updatedAt: new Date() })
      .where(eq(staffCalendarConnections.id, conn.id));
    return { blocks: 0, resources: 0 };
  }

  await db.transaction(async (tx) => {
    await tx
      .delete(externalCalendarBusyBlocks)
      .where(eq(externalCalendarBusyBlocks.connectionId, conn.id));
    if (events.length > 0) {
      const rows = staffRows.flatMap((r) =>
        events.map((e) => ({
          connectionId: conn.id,
          resourceId: r.id,
          externalEventId: e.externalEventId,
          summary: e.summary,
          busyFrom: e.startsAt,
          busyTo: e.endsAt,
        })),
      );
      // Chunk store inserts for å unngå parameter-grenser.
      const CHUNK = 500;
      for (let i = 0; i < rows.length; i += CHUNK) {
        await tx.insert(externalCalendarBusyBlocks).values(rows.slice(i, i + CHUNK));
      }
    }
    await tx
      .update(staffCalendarConnections)
      .set({ lastSyncAt: new Date(), lastSyncError: null, updatedAt: new Date() })
      .where(eq(staffCalendarConnections.id, conn.id));
  });

  // Tilgjengeligheten har endret seg for disse ressursene.
  invalidateAvailabilityCache();
  return { blocks: events.length, resources: staffRows.length };
}

/** Sjekker om en kandidat-slot kolliderer med ekstern-kalender-blokk
 *  for ressursen. Eksportert for `availability.ts`. */
export async function loadBusyBlocksForResources(
  resourceIds: string[],
  fromMs: number,
  toMs: number,
): Promise<Map<string, Array<{ from: number; to: number }>>> {
  const out = new Map<string, Array<{ from: number; to: number }>>();
  if (resourceIds.length === 0) return out;
  const rows = await db
    .select()
    .from(externalCalendarBusyBlocks)
    .where(
      and(
        inArray(externalCalendarBusyBlocks.resourceId, resourceIds),
        gte(externalCalendarBusyBlocks.busyTo, new Date(fromMs)),
        lte(externalCalendarBusyBlocks.busyFrom, new Date(toMs)),
      ),
    );
  for (const r of rows) {
    const arr = out.get(r.resourceId) ?? [];
    arr.push({ from: r.busyFrom.getTime(), to: r.busyTo.getTime() });
    out.set(r.resourceId, arr);
  }
  return out;
}

// =====================================================================
// Task #2800 — Live-webhook (push) i stedet for polling.
//
// Google Calendar: vi POST'er til /calendars/{id}/events/watch og får
//   tilbake `{ id, resourceId, expiration }`. Google sender da en
//   HTTP POST til vår `address` for hver endring. Sluttdato maks
//   30 dager. Vi fornyer ved < 24 timer igjen.
//
// Microsoft Graph: vi POST'er til /subscriptions med
//   resource='me/events' og får en subscription. Maks levetid for
//   /me/events er ~70 timer; vi velger 60 timer og fornyer ved < 12
//   timer igjen. Microsoft krever validation-handshake (vi må echo
//   ?validationToken=… plain-text når subscription opprettes).
//
// Webhook-URL bygges fra `STOREFRONT_ADMIN_BASE_URL` ev. `PUBLIC_BASE_URL`.
// Vi sjekker `webhookClientToken` mot innkommende request — kreves for
// at en angriper ikke skal kunne forfalske "endret"-notifikasjoner og
// dermed tvinge oss til å hamre Google/Graph.
// =====================================================================

function getWebhookBaseUrl(): string | null {
  const raw =
    process.env.STOREFRONT_ADMIN_BASE_URL ||
    process.env.PUBLIC_BASE_URL ||
    process.env.BASE_URL ||
    "";
  if (!raw) return null;
  return raw.replace(/\/+$/, "");
}

export function getWebhookCallbackUrl(provider: CalendarProvider): string | null {
  const base = getWebhookBaseUrl();
  if (!base) return null;
  return `${base}/api/webhooks/calendar/${provider}`;
}

async function googleWatchCalendar(
  calendarId: string,
  accessToken: string,
  channelId: string,
  callbackUrl: string,
  clientToken: string,
  ttlSec: number,
): Promise<{ resourceId: string; expirationMs: number }> {
  const body = {
    id: channelId,
    type: "web_hook",
    address: callbackUrl,
    token: clientToken,
    params: { ttl: String(ttlSec) },
  };
  const res = await fetch(
    `${GOOGLE_API_BASE}/calendars/${encodeURIComponent(calendarId)}/events/watch`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    },
  );
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`google_watch_failed: ${res.status} ${text.slice(0, 200)}`);
  }
  const data = (await res.json()) as { resourceId?: string; expiration?: string };
  if (!data.resourceId) throw new Error("google_watch_no_resource_id");
  const expirationMs = data.expiration
    ? Number(data.expiration)
    : Date.now() + ttlSec * 1000;
  return { resourceId: data.resourceId, expirationMs };
}

async function googleStopChannel(
  accessToken: string,
  channelId: string,
  resourceId: string,
): Promise<void> {
  const res = await fetch(`${GOOGLE_API_BASE}/channels/stop`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ id: channelId, resourceId }),
  });
  // 404 = allerede borte; godta som suksess.
  if (!res.ok && res.status !== 404) {
    const text = await res.text();
    throw new Error(`google_stop_failed: ${res.status} ${text.slice(0, 200)}`);
  }
}

async function graphCreateSubscription(
  accessToken: string,
  callbackUrl: string,
  clientToken: string,
  ttlHours: number,
): Promise<{ subscriptionId: string; expirationMs: number }> {
  const expiration = new Date(Date.now() + ttlHours * 3600 * 1000);
  const body = {
    changeType: "created,updated,deleted",
    notificationUrl: callbackUrl,
    resource: "me/events",
    expirationDateTime: expiration.toISOString(),
    clientState: clientToken,
  };
  const res = await fetch(`${MS_API_BASE}/subscriptions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`graph_subscribe_failed: ${res.status} ${text.slice(0, 200)}`);
  }
  const data = (await res.json()) as { id?: string; expirationDateTime?: string };
  if (!data.id) throw new Error("graph_subscribe_no_id");
  const expirationMs = data.expirationDateTime
    ? new Date(data.expirationDateTime).getTime()
    : expiration.getTime();
  return { subscriptionId: data.id, expirationMs };
}

async function graphRenewSubscription(
  accessToken: string,
  subscriptionId: string,
  ttlHours: number,
): Promise<number> {
  const expiration = new Date(Date.now() + ttlHours * 3600 * 1000);
  const res = await fetch(
    `${MS_API_BASE}/subscriptions/${encodeURIComponent(subscriptionId)}`,
    {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ expirationDateTime: expiration.toISOString() }),
    },
  );
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`graph_renew_failed: ${res.status} ${text.slice(0, 200)}`);
  }
  const data = (await res.json()) as { expirationDateTime?: string };
  return data.expirationDateTime
    ? new Date(data.expirationDateTime).getTime()
    : expiration.getTime();
}

async function graphDeleteSubscription(
  accessToken: string,
  subscriptionId: string,
): Promise<void> {
  const res = await fetch(
    `${MS_API_BASE}/subscriptions/${encodeURIComponent(subscriptionId)}`,
    { method: "DELETE", headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (!res.ok && res.status !== 404) {
    const text = await res.text();
    throw new Error(`graph_delete_failed: ${res.status} ${text.slice(0, 200)}`);
  }
}

async function markWebhookError(connectionId: string, message: string): Promise<void> {
  await db
    .update(staffCalendarConnections)
    .set({ webhookError: message.slice(0, 500), updatedAt: new Date() })
    .where(eq(staffCalendarConnections.id, connectionId));
}

/** Registrer (eller re-registrer) en webhook-kanal for en tilkobling.
 *  Idempotent: hvis en eksisterende kanal er registrert blir den
 *  stoppet/slettet før den nye opprettes. */
export async function registerWebhookForConnection(
  connectionId: string,
): Promise<{ registered: boolean; reason?: string }> {
  const [conn] = await db
    .select()
    .from(staffCalendarConnections)
    .where(eq(staffCalendarConnections.id, connectionId))
    .limit(1);
  if (!conn || conn.status !== "connected") {
    return { registered: false, reason: "not_connected" };
  }
  const callbackUrl = getWebhookCallbackUrl(conn.provider as CalendarProvider);
  if (!callbackUrl) {
    return { registered: false, reason: "no_public_base_url" };
  }
  const fresh = await ensureFreshAccessToken(conn);
  if (!fresh) return { registered: false, reason: "no_access_token" };

  // Stopp eksisterende kanal hvis det finnes (idempotent).
  if (conn.webhookChannelId) {
    try {
      await unregisterWebhookForConnectionRow(conn);
    } catch (err) {
      logger.warn(TAG, "stop gammel webhook feilet", {
        connectionId,
        err: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const clientToken = randomBytes(32).toString("hex");
  try {
    if (conn.provider === "google") {
      const channelId = randomUUID();
      const { resourceId, expirationMs } = await googleWatchCalendar(
        conn.calendarId ?? "primary",
        fresh.accessToken,
        channelId,
        callbackUrl,
        clientToken,
        GOOGLE_WATCH_TTL_SEC,
      );
      await db
        .update(staffCalendarConnections)
        .set({
          webhookChannelId: channelId,
          webhookResourceId: resourceId,
          webhookClientToken: clientToken,
          webhookExpiresAt: new Date(expirationMs),
          webhookError: null,
          updatedAt: new Date(),
        })
        .where(eq(staffCalendarConnections.id, connectionId));
    } else {
      const { subscriptionId, expirationMs } = await graphCreateSubscription(
        fresh.accessToken,
        callbackUrl,
        clientToken,
        GRAPH_SUBSCRIPTION_TTL_HOURS,
      );
      await db
        .update(staffCalendarConnections)
        .set({
          webhookChannelId: subscriptionId,
          webhookResourceId: null,
          webhookClientToken: clientToken,
          webhookExpiresAt: new Date(expirationMs),
          webhookError: null,
          updatedAt: new Date(),
        })
        .where(eq(staffCalendarConnections.id, connectionId));
    }
    return { registered: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await markWebhookError(connectionId, msg);
    return { registered: false, reason: msg };
  }
}

async function unregisterWebhookForConnectionRow(
  conn: StaffCalendarConnection,
): Promise<void> {
  if (!conn.webhookChannelId) return;
  const fresh = await ensureFreshAccessToken(conn);
  if (!fresh) return;
  if (conn.provider === "google") {
    if (!conn.webhookResourceId) return;
    await googleStopChannel(fresh.accessToken, conn.webhookChannelId, conn.webhookResourceId);
  } else {
    await graphDeleteSubscription(fresh.accessToken, conn.webhookChannelId);
  }
}

/** Forny webhook-kanaler som nærmer seg utløp. Kalt fra scheduler.
 *  Google: forny ved < 24t igjen. Graph: < 12t igjen. Re-registrerer
 *  ved utløp (stop + nytt watch) for Google siden watch ikke kan patches. */
export async function renewExpiringWebhooks(): Promise<{
  scanned: number;
  renewed: number;
  reregistered: number;
  failed: number;
}> {
  const now = new Date();
  const horizon = new Date(now.getTime() + Math.max(RENEW_BEFORE_GOOGLE_MS, RENEW_BEFORE_GRAPH_MS));
  const rows = await db
    .select()
    .from(staffCalendarConnections)
    .where(
      and(
        eq(staffCalendarConnections.status, "connected"),
        isNotNull(staffCalendarConnections.webhookChannelId),
        // Utløpt eller utløper innen renew-vinduet. Rader uten
        // `webhookExpiresAt` filtreres bort her — burde aldri skje når
        // `webhookChannelId` finnes, men er defensivt riktig.
        lte(staffCalendarConnections.webhookExpiresAt, horizon),
      ),
    );

  let renewed = 0;
  let reregistered = 0;
  let failed = 0;
  for (const conn of rows) {
    const expMs = conn.webhookExpiresAt ? conn.webhookExpiresAt.getTime() : 0;
    const buffer = conn.provider === "google" ? RENEW_BEFORE_GOOGLE_MS : RENEW_BEFORE_GRAPH_MS;
    if (expMs - now.getTime() > buffer) continue;

    if (conn.provider === "outlook" && expMs > now.getTime()) {
      // Graph støtter PATCH for å forlenge — gjør det først, fall til
      // re-create ved feil.
      const fresh = await ensureFreshAccessToken(conn);
      if (!fresh) {
        failed += 1;
        continue;
      }
      try {
        const newExp = await graphRenewSubscription(
          fresh.accessToken,
          conn.webhookChannelId!,
          GRAPH_SUBSCRIPTION_TTL_HOURS,
        );
        await db
          .update(staffCalendarConnections)
          .set({
            webhookExpiresAt: new Date(newExp),
            webhookError: null,
            updatedAt: new Date(),
          })
          .where(eq(staffCalendarConnections.id, conn.id));
        renewed += 1;
        continue;
      } catch (err) {
        logger.warn(TAG, "graph renew feilet — re-registrerer", {
          connectionId: conn.id,
          err: err instanceof Error ? err.message : String(err),
        });
      }
    }
    // Google støtter ikke renew — vi må stoppe og lage ny kanal. Samme
    // fallback hvis Graph PATCH feiler eller subscription har utløpt.
    const res = await registerWebhookForConnection(conn.id);
    if (res.registered) {
      reregistered += 1;
    } else {
      failed += 1;
    }
  }
  return { scanned: rows.length, renewed, reregistered, failed };
}

/** Hentes av webhook-routene for å verifisere innkommende notifikasjon
 *  og trigge pull. Tar både Google channel-id og Graph subscription-id.
 *  Returnerer false ved ukjent kanal eller feil client-token. */
export async function handleIncomingCalendarNotification(input: {
  provider: CalendarProvider;
  channelId: string;
  clientToken: string | null;
}): Promise<boolean> {
  const [conn] = await db
    .select()
    .from(staffCalendarConnections)
    .where(
      and(
        eq(staffCalendarConnections.provider, input.provider),
        eq(staffCalendarConnections.webhookChannelId, input.channelId),
      ),
    )
    .limit(1);
  if (!conn) return false;
  if (
    !conn.webhookClientToken ||
    input.clientToken !== conn.webhookClientToken
  ) {
    logger.warn(TAG, "webhook client-token mismatch", {
      connectionId: conn.id,
      provider: input.provider,
    });
    return false;
  }
  // Fire-and-forget pull — vi vil svare 200 raskt for å unngå retry-storm.
  void pullExternalBusyForConnection(conn.id).catch((err) =>
    logger.warn(TAG, "webhook-trigget pull feilet", {
      connectionId: conn.id,
      err: err instanceof Error ? err.message : String(err),
    }),
  );
  return true;
}
