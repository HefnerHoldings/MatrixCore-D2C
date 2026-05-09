// Task #1861 — Lett in-process bus for ordre-relaterte varsler. Brukes av
// `POST /api/admin/orders/:id/shipping-label` for å returnere etikett-
// payloaden så snart `shipments`-raden er på plass, og kjøre PDF-fetch +
// e-post + SMS i bakgrunnen. Dispatcheren under (`sendOrderEmail` /
// `sendOrderSms`) er allerede idempotent på `(orderId, kind)` og persisterer
// til `email_outbox`/`sms_outbox`, så hvis prosessen dør mellom vår enqueue
// og selve send-kallet vil scheduler-jobben fortsatt plukke opp outbox-raden
// neste gang. Det betyr: ingen separat "queue table" trengs her — denne
// modulen holder bare jobben utenfor request-flyten.
import { logger } from "../logger";

interface ShippingLabelNotification {
  orderId: string;
  carrier: "postnord" | "bring";
  trackingNumber: string | null;
  trackingUrl: string | null;
  labelUrl: string | null;
  labelId: string | null;
  isStub: boolean;
}

let pendingCount = 0;

export function pendingNotificationCount(): number {
  return pendingCount;
}

export function enqueueShippingLabelNotification(payload: ShippingLabelNotification): void {
  pendingCount += 1;
  // setImmediate gjør at responsen sendes først, og varsel-jobben kjører
  // etter at handler-en har returnert. Vi catch-er alle feil her — denne
  // banen må aldri kunne crashe prosessen.
  setImmediate(async () => {
    try {
      await dispatchShippingLabelNotification(payload);
    } catch (err) {
      logger.error("OrderNotificationQueue", "shipping-label notification failed", {
        orderId: payload.orderId,
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      pendingCount = Math.max(0, pendingCount - 1);
    }
  });
}

async function dispatchShippingLabelNotification(payload: ShippingLabelNotification): Promise<void> {
  const { sendOrderEmail } = await import("./email/dispatcher");
  const { sendOrderSms } = await import("./sms/dispatcher");
  const { fetchLabelPdfBytes, carrierDisplayName, shippingLabelFilename } = await import(
    "./email/shipping-label-attachment"
  );

  const carrierName = carrierDisplayName(payload.carrier);

  // E-post med PDF-vedlegg.
  try {
    const pdfBytes = payload.labelUrl ? await fetchLabelPdfBytes(payload.labelUrl) : null;
    await sendOrderEmail({
      kind: "shipping_label_ready",
      orderId: payload.orderId,
      variables: {
        trackingNumber: payload.trackingNumber ?? "",
        trackingUrl: payload.trackingUrl ?? "",
        carrierName,
      },
      attachments: pdfBytes
        ? [{
            kind: "shipping_label",
            pdf: pdfBytes,
            filename: shippingLabelFilename({ trackingNumber: payload.trackingNumber, prefix: "fraktlapp" }),
            metadata: {
              carrier: payload.carrier,
              trackingNumber: payload.trackingNumber,
              labelId: payload.labelId,
              isStub: payload.isStub,
            },
          }]
        : undefined,
    });
  } catch (emailErr) {
    logger.warn("OrderNotificationQueue", "shipping-label email failed", {
      orderId: payload.orderId,
      error: emailErr instanceof Error ? emailErr.message : String(emailErr),
    });
  }

  // SMS med tracking-lenke.
  try {
    await sendOrderSms({
      kind: "shipping_label_ready_sms",
      orderId: payload.orderId,
      variables: {
        carrierName,
        carrier: payload.carrier,
        trackingNumber: payload.trackingNumber ?? "",
        trackingUrl: payload.trackingUrl ?? "",
      },
    });
  } catch (smsErr) {
    logger.warn("OrderNotificationQueue", "shipping-label sms failed", {
      orderId: payload.orderId,
      error: smsErr instanceof Error ? smsErr.message : String(smsErr),
    });
  }
}
