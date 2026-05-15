// Task #2304 — /api/v1/realtime endpoints (SSE) + WebSocket attachment.
//
// SSE-fallback for klienter som ikke kan bruke WebSocket. Auth via API-
// nøkkel (Bearer mck_…) eller OAuth-token (Bearer mco_at_…). Klienten
// sender ?channels=orders,inventory og får `data: {…}\n\n`-frames pr.
// match.
import type { Express, Request, Response } from "express";
import { requireBaasKey } from "../middleware/api-key-auth";
import { baasRealtimeBus } from "./event-bus";
import { BAAS_REALTIME_CHANNELS, type BaasRealtimeChannel } from "@shared/schema";
import { sendProblem } from "../middleware/problem-details";

export function registerRealtimeV1(app: Express): void {
  app.get("/api/v1/realtime/sse", requireBaasKey, (req: Request, res: Response) => {
    const ctx = req.apiContext!;
    const requested = String(req.query.channels ?? "")
      .split(",").map((s) => s.trim()).filter(Boolean) as BaasRealtimeChannel[];
    const channels = (requested.length ? requested : [...BAAS_REALTIME_CHANNELS])
      .filter((c) => (BAAS_REALTIME_CHANNELS as readonly string[]).includes(c)) as BaasRealtimeChannel[];
    if (!channels.length) {
      return sendProblem(res, {
        type: "https://matrixcore.app/errors/bad_request",
        title: "No valid channels",
        status: 400,
        code: "no_channels",
        instance: req.originalUrl,
      });
    }
    res.status(200);
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();
    res.write(`: connected\n\n`);
    res.write(`event: ready\ndata: ${JSON.stringify({ channels, tenantId: ctx.tenantId })}\n\n`);

    const bus = baasRealtimeBus();
    const unsubs = channels.map((ch) =>
      bus.subscribe(ch, ctx.tenantId, (event) => {
        try {
          res.write(`event: ${event.type}\n`);
          res.write(`data: ${JSON.stringify(event)}\n\n`);
        } catch { /* socket gone */ }
      }),
    );
    const heartbeat = setInterval(() => {
      try { res.write(`: heartbeat ${Date.now()}\n\n`); } catch { /* ignore */ }
    }, 25_000);
    req.on("close", () => {
      clearInterval(heartbeat);
      unsubs.forEach((u) => u());
      try { res.end(); } catch { /* ignore */ }
    });
  });
}
