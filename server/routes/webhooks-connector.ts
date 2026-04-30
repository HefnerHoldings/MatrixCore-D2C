// Task #481 — Generisk webhook-mottak. Én rute, alle connectors:
//
//   POST /api/webhooks/connector/:kind/:id
//
// :kind = connector-kategori ('payment' | 'email' | 'crm' | …)
// :id   = connectors_installed.id (UUID)
//
// Vi bruker det reserverte underprefikset `/connector/` for å unngå
// kollisjon med eksisterende PSP-spesifikke ruter som
// `/api/webhooks/stripe/:frontId`, `/api/webhooks/vipps/:frontId`,
// `/api/webhooks/klarna/:frontId`, `/api/webhooks/twilio-dlr` osv.
//
// Den globale `express.json({ verify })` i server/index.ts fanger alltid
// rå body inn i `req.rawBody`. Vi bruker den her — det betyr at
// signaturverifisering alltid ser eksakt samme bytes som klienten sendte,
// uavhengig av Content-Type.

import type { Express, Request, Response } from "express";
import { ingestWebhook } from "../services/connectors/webhook-runner";
import { logger } from "../logger";

const TAG = "WebhookConnector";

export function registerConnectorWebhookRoutes(app: Express): void {
  app.post("/api/webhooks/connector/:kind/:id", async (req: Request, res: Response) => {
    const { kind, id } = req.params;

    // Hent rå body fra global verify-hook. Hvis den ikke er tilgjengelig
    // (f.eks. tom body), faller vi tilbake til en tom buffer slik at
    // signaturverifisering vil feile deterministisk.
    const captured = (req as unknown as { rawBody?: unknown }).rawBody;
    let rawBody: Buffer;
    if (Buffer.isBuffer(captured)) {
      rawBody = captured;
    } else if (typeof captured === "string") {
      rawBody = Buffer.from(captured, "utf8");
    } else {
      rawBody = Buffer.alloc(0);
    }

    try {
      const result = await ingestWebhook({
        kind,
        connectorId: id,
        rawBody,
        headers: req.headers as Record<string, string | string[] | undefined>,
      });

      if (result.status === "rejected") {
        // 401 for signaturfeil, 400 for andre client-feil
        const isSig = result.message?.includes("signatur");
        return res.status(isSig ? 401 : 400).json({ ok: false, error: result.message });
      }
      if (result.status === "duplicate") {
        return res.status(200).json({ ok: true, deduped: true });
      }
      return res.status(202).json({ ok: true, inboxId: result.inboxId });
    } catch (err: unknown) {
      logger.error(TAG, "ingest failed", { kind, id, error: String(err) });
      return res.status(500).json({ ok: false, error: "intern feil" });
    }
  });
}
