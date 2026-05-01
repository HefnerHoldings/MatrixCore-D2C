// Henter PDF-bytes fra en fraktlapp-URL for bruk som e-postvedlegg.
// Carrier-adapterene returnerer enten en `data:application/pdf;base64,...`
// (stub-modus) eller en HTTPS-URL (PostNord/Bring i produksjon). Begge
// formatene må kunne konverteres til en Buffer som EmailDispatcher kan
// laste opp og sende videre. Holdes som egen modul slik at både admin-
// flyten i `routes/orders.ts` og retur-flyten i `routes/customer-portal.ts`
// kan dele logikk.

import { logger } from "../../logger";

const TAG = "ShippingLabelAttachment";

const CARRIER_LABEL: Record<string, string> = {
  postnord: "PostNord",
  bring: "Bring",
  helthjem: "Helthjem",
  manual: "Manuell forsendelse",
};

export function carrierDisplayName(carrier: string | null | undefined): string {
  if (!carrier) return "Fraktselskap";
  const key = carrier.toLowerCase();
  return CARRIER_LABEL[key] ?? carrier;
}

export async function fetchLabelPdfBytes(labelUrl: string | null | undefined): Promise<Buffer | null> {
  if (!labelUrl) return null;
  try {
    if (labelUrl.startsWith("data:")) {
      const commaIdx = labelUrl.indexOf(",");
      if (commaIdx === -1) return null;
      const meta = labelUrl.slice(5, commaIdx);
      const payload = labelUrl.slice(commaIdx + 1);
      if (meta.includes("base64")) {
        return Buffer.from(payload, "base64");
      }
      return Buffer.from(decodeURIComponent(payload), "utf8");
    }
    if (labelUrl.startsWith("http://") || labelUrl.startsWith("https://")) {
      const res = await fetch(labelUrl);
      if (!res.ok) {
        logger.warn(TAG, "Label PDF fetch returnerte non-2xx", { status: res.status, labelUrl });
        return null;
      }
      const ab = await res.arrayBuffer();
      return Buffer.from(ab);
    }
    logger.warn(TAG, "Ukjent labelUrl-protokoll", { labelUrl: labelUrl.slice(0, 32) });
    return null;
  } catch (err) {
    logger.warn(TAG, "Klarte ikke å hente label-PDF", { error: String(err) });
    return null;
  }
}

export function shippingLabelFilename(opts: {
  trackingNumber?: string | null;
  prefix?: string;
}): string {
  const prefix = opts.prefix ?? "fraktlapp";
  const safe = (opts.trackingNumber ?? "").replace(/[^a-zA-Z0-9_-]/g, "");
  return safe ? `${prefix}-${safe}.pdf` : `${prefix}.pdf`;
}
