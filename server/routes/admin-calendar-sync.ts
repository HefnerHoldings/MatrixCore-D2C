// Task #2765 — Endepunkter for at den innloggede admin-brukeren skal
// kunne koble sin Google Calendar / Outlook til booking-systemet.
//
//   GET    /api/admin/me/calendar-sync                       — liste
//   GET    /api/admin/me/calendar-sync/:provider/authorize   — bygg authorize-URL
//   POST   /api/admin/me/calendar-sync/:provider/connect     — bytt code mot tokens
//   POST   /api/admin/me/calendar-sync/:provider/disconnect  — koble fra
//   POST   /api/admin/me/calendar-sync/:provider/sync        — pull busy-blocks nå
//
// Per-user route (ikke tenant-scoped). Bruker `req.session.userId`.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { requireAdmin } from "../auth";
import { asyncHandler } from "./shared";
import { logger } from "../logger";
import {
  connectProvider,
  disconnectProvider,
  getAuthorizeUrl,
  listConnectionsForUser,
  pullExternalBusyForConnection,
  type CalendarProvider,
} from "../services/booking/calendar-sync";
import { migrateExistingCalendarTokens } from "../services/booking/calendar-token-crypto";
import { db } from "../db";
import { and, eq } from "drizzle-orm";
import { staffCalendarConnections } from "@shared/schema";

let calendarTokenMigrationStarted = false;

const PROVIDERS = new Set<CalendarProvider>(["google", "outlook"]);

function parseProvider(req: Request): CalendarProvider | null {
  const p = String(req.params.provider ?? "").toLowerCase();
  return PROVIDERS.has(p as CalendarProvider) ? (p as CalendarProvider) : null;
}

function requireUserId(req: Request, res: Response): string | null {
  const uid = req.session?.userId;
  if (!uid) {
    res.status(401).json({ error: "Ikke autorisert" });
    return null;
  }
  return uid;
}

// Vi maskerer tokens i listing-responsen.
function publicShape(row: {
  id: string;
  provider: string;
  status: string;
  accountEmail: string | null;
  calendarId: string | null;
  scope: string | null;
  lastSyncAt: Date | null;
  lastSyncError: string | null;
  webhookExpiresAt?: Date | null;
  webhookError?: string | null;
  webhookChannelId?: string | null;
  connectedAt: Date;
  disconnectedAt: Date | null;
}) {
  return {
    id: row.id,
    provider: row.provider,
    status: row.status,
    accountEmail: row.accountEmail,
    calendarId: row.calendarId,
    scope: row.scope,
    lastSyncAt: row.lastSyncAt,
    lastSyncError: row.lastSyncError,
    // Task #2800 — vis push-status så admin ser at live-sync er aktiv.
    webhookActive: !!row.webhookChannelId,
    webhookExpiresAt: row.webhookExpiresAt ?? null,
    webhookError: row.webhookError ?? null,
    connectedAt: row.connectedAt,
    disconnectedAt: row.disconnectedAt,
  };
}

const connectBodySchema = z.object({
  code: z.string().min(8),
  redirectUri: z.string().url(),
});

const authorizeQuerySchema = z.object({
  redirectUri: z.string().url(),
  state: z.string().min(8).max(256),
});

export function registerAdminCalendarSyncRoutes(app: Express): void {
  // Task #2801 — engangs-migrering av eksisterende klartekst-tokens i
  // `staff_calendar_connections` inn i felt-kryptert envelope-format.
  // Fire-and-forget: vi blokkerer ikke server-oppstart. Idempotent —
  // rader som allerede er kryptert hoppes over.
  if (!calendarTokenMigrationStarted && process.env.NODE_ENV !== "test") {
    calendarTokenMigrationStarted = true;
    migrateExistingCalendarTokens().catch((err) => {
      logger.warn("AdminCalendarSync", "token-migrering feilet", {
        error: err instanceof Error ? err.message : String(err),
      });
    });
  }

  app.get(
    "/api/admin/me/calendar-sync",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const uid = requireUserId(req, res);
      if (!uid) return;
      const rows = await listConnectionsForUser(uid);
      res.json({
        connections: rows.map(publicShape),
        configured: {
          google: !!process.env.GOOGLE_CALENDAR_CLIENT_ID,
          outlook: !!process.env.MS_GRAPH_CLIENT_ID,
        },
      });
    }),
  );

  app.get(
    "/api/admin/me/calendar-sync/:provider/authorize",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const uid = requireUserId(req, res);
      if (!uid) return;
      const provider = parseProvider(req);
      if (!provider) return res.status(400).json({ error: "ukjent_provider" });
      const parsed = authorizeQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        return res.status(400).json({ error: "ugyldig_input", details: parsed.error.issues });
      }
      try {
        const url = getAuthorizeUrl(provider, parsed.data.redirectUri, parsed.data.state);
        res.json({ url });
      } catch (err) {
        res.status(503).json({
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }),
  );

  app.post(
    "/api/admin/me/calendar-sync/:provider/connect",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const uid = requireUserId(req, res);
      if (!uid) return;
      const provider = parseProvider(req);
      if (!provider) return res.status(400).json({ error: "ukjent_provider" });
      const parsed = connectBodySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "ugyldig_input", details: parsed.error.issues });
      }
      try {
        const conn = await connectProvider({
          userId: uid,
          provider,
          code: parsed.data.code,
          redirectUri: parsed.data.redirectUri,
        });
        // Pull først gang så bruker ser umiddelbar effekt.
        void pullExternalBusyForConnection(conn.id).catch((err) =>
          logger.warn("AdminCalendarSync", "initial pull feilet", {
            userId: uid,
            err: err instanceof Error ? err.message : String(err),
          }),
        );
        res.json({ connection: publicShape(conn) });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const status = msg.includes("oauth_not_configured") ? 503 : 400;
        res.status(status).json({ error: msg });
      }
    }),
  );

  app.post(
    "/api/admin/me/calendar-sync/:provider/disconnect",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const uid = requireUserId(req, res);
      if (!uid) return;
      const provider = parseProvider(req);
      if (!provider) return res.status(400).json({ error: "ukjent_provider" });
      await disconnectProvider(uid, provider);
      res.json({ ok: true });
    }),
  );

  app.post(
    "/api/admin/me/calendar-sync/:provider/sync",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const uid = requireUserId(req, res);
      if (!uid) return;
      const provider = parseProvider(req);
      if (!provider) return res.status(400).json({ error: "ukjent_provider" });
      const [conn] = await db
        .select()
        .from(staffCalendarConnections)
        .where(
          and(
            eq(staffCalendarConnections.userId, uid),
            eq(staffCalendarConnections.provider, provider),
          ),
        )
        .limit(1);
      if (!conn) return res.status(404).json({ error: "ikke_koblet" });
      const result = await pullExternalBusyForConnection(conn.id);
      res.json({ ok: true, ...result });
    }),
  );
}
