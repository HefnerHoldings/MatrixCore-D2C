// Task #2800 — Offentlige webhook-endepunkter for live-notifikasjoner
// fra Google Calendar (push-channel) og Microsoft Graph (subscription).
//
//   POST /api/webhooks/calendar/google   — Google watch-notifikasjon
//   POST /api/webhooks/calendar/outlook  — Graph subscription-notifikasjon
//
// Disse rutene må være offentlige (ingen auth) men er beskyttet av
// `client-token` (Google: `X-Goog-Channel-Token`, Graph: `clientState`)
// som vi har registrert per tilkobling. Innkommende request matches mot
// kanal-id; bare match + korrekt token trigger pull.

import type { Express, Request, Response } from "express";
import { asyncHandler } from "./shared";
import { logger } from "../logger";
import { handleIncomingCalendarNotification } from "../services/booking/calendar-sync";

const TAG = "CalendarWebhook";

interface GraphNotification {
  subscriptionId: string;
  clientState?: string;
  changeType?: string;
  resource?: string;
}

export function registerCalendarSyncWebhookRoutes(app: Express): void {
  // Google: sender ingen body — alle metadata i headere. Vi må svare
  // 2xx raskt; ellers retry-er Google og kan stoppe kanalen ved for
  // mange feil. Pull kjøres som fire-and-forget i service-laget.
  app.post(
    "/api/webhooks/calendar/google",
    asyncHandler(async (req: Request, res: Response) => {
      const channelId = req.header("x-goog-channel-id") ?? "";
      const clientToken = req.header("x-goog-channel-token") ?? null;
      const resourceState = req.header("x-goog-resource-state") ?? "";
      // `sync` sendes én gang når kanalen opprettes — kvitter med 200,
      // men ikke trigg pull (det er bare en bekreftelse).
      if (resourceState === "sync") {
        res.status(200).end();
        return;
      }
      if (!channelId) {
        res.status(400).end();
        return;
      }
      const ok = await handleIncomingCalendarNotification({
        provider: "google",
        channelId,
        clientToken,
      });
      if (!ok) {
        // Ukjent kanal eller dårlig token — svar 200 så Google ikke
        // retry-er og stopper kanalen for resten av kundene. Logg det.
        logger.warn(TAG, "google notifikasjon avvist", { channelId });
      }
      res.status(200).end();
    }),
  );

  // Microsoft Graph: krever validation-handshake. Når subscription
  // opprettes sender Graph en GET/POST med ?validationToken=… som vi
  // må echo plain-text innen 10 sekunder. Etter det kommer JSON-body
  // med `value: [{ subscriptionId, clientState, … }]`.
  app.post(
    "/api/webhooks/calendar/outlook",
    asyncHandler(async (req: Request, res: Response) => {
      const validationToken =
        (req.query.validationToken as string | undefined) ??
        (req.query.validationtoken as string | undefined);
      if (validationToken) {
        res
          .status(200)
          .type("text/plain")
          .send(validationToken);
        return;
      }
      const body = (req.body ?? {}) as { value?: GraphNotification[] };
      const notifications = Array.isArray(body.value) ? body.value : [];
      if (notifications.length === 0) {
        res.status(202).end();
        return;
      }
      // Dedup pr. subscriptionId — vi triggrer kun én pull pr. kanal.
      const seen = new Set<string>();
      for (const n of notifications) {
        if (!n.subscriptionId || seen.has(n.subscriptionId)) continue;
        seen.add(n.subscriptionId);
        const ok = await handleIncomingCalendarNotification({
          provider: "outlook",
          channelId: n.subscriptionId,
          clientToken: n.clientState ?? null,
        });
        if (!ok) {
          logger.warn(TAG, "graph notifikasjon avvist", {
            subscriptionId: n.subscriptionId,
          });
        }
      }
      // Graph forventer 202 Accepted innen 30 sekunder.
      res.status(202).end();
    }),
  );
}
