// Task #2006 (RR-4) — Kunde-vendt retur-status-side på Ditt Produkt.

import { useEffect, useState } from "react";
import { useRoute } from "wouter";
import { sdk } from "../lib/sdk";
import type { ReturnStatusResponse } from "@shared/contracts/storefront-v1";

const STATUS_LABELS: Record<ReturnStatusResponse["status"], string> = {
  pending: "Mottatt — venter på godkjenning",
  approved: "Godkjent — vi venter på pakka",
  in_transit: "Pakka er underveis tilbake til oss",
  received: "Pakka er kommet frem",
  received_inspecting: "Pakka inspiseres på lageret",
  refunded: "Refundert — pengene er sendt",
  rejected: "Avslått",
  expired: "Utløpt — fristen er gått ut",
};

const METHOD_LABELS: Record<NonNullable<ReturnStatusResponse["method"]>, string> = {
  printable_label: "Printbar fraktlapp",
  dropoff_qr: "QR-kode på Posten",
  pickup_at_home: "Henting hjemme",
  mail_to_address: "Send til vår returadresse",
};

function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("nb-NO", { day: "numeric", month: "long", year: "numeric" });
}

export default function ReturStatus() {
  const [, params] = useRoute<{ token: string }>("/retur/status/:token");
  const token = params?.token ?? "";
  const [data, setData] = useState<ReturnStatusResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    sdk.getReturnStatus(token)
      .then((r) => { if (!cancelled) setData(r); })
      .catch((e: unknown) => { if (!cancelled) setError(String(e)); });
    return () => { cancelled = true; };
  }, [token]);

  if (error) {
    return (
      <section className="rt-card" style={{ maxWidth: 640, margin: "40px auto" }}>
        <h1 data-testid="text-return-status-title">Vi finner ikke saken</h1>
        <p data-testid="text-return-status-error">
          Lenken er enten utløpt eller ugyldig. Kontakt kundeservice hvis du
          tror dette er en feil.
        </p>
      </section>
    );
  }
  if (!data) {
    return <section className="rt-card" style={{ maxWidth: 640, margin: "40px auto" }}>Laster …</section>;
  }

  return (
    <section className="rt-card" style={{ maxWidth: 640, margin: "40px auto" }}>
      <h1 data-testid="text-return-status-title">Status for retur</h1>
      <p style={{ color: "var(--rt-muted, #777)" }}>Ordre #{data.orderRef}</p>

      <div data-testid="status-return-current" style={{
        marginTop: 16, padding: 16, background: "rgba(0,0,0,0.04)", borderRadius: 8,
      }}>
        <strong>{STATUS_LABELS[data.status]}</strong>
        {data.method ? (
          <div data-testid="text-return-method" style={{ marginTop: 8 }}>
            Valgt metode: <strong>{METHOD_LABELS[data.method]}</strong>
          </div>
        ) : null}
      </div>

      <dl style={{ marginTop: 24, display: "grid", gridTemplateColumns: "max-content 1fr", gap: "8px 16px" }}>
        {data.approvedAt && (<>
          <dt>Godkjent</dt><dd data-testid="text-return-approved-at">{fmtDate(data.approvedAt)}</dd>
        </>)}
        {data.deadlineAt && data.status !== "refunded" && data.status !== "rejected" && (<>
          <dt>Frist</dt><dd data-testid="text-return-deadline">{fmtDate(data.deadlineAt)}</dd>
        </>)}
        {data.carrierName && (<>
          <dt>Transportør</dt><dd>{data.carrierName}</dd>
        </>)}
        {data.trackingNumber && (<>
          <dt>Sporings-nr.</dt><dd data-testid="text-return-tracking">{data.trackingNumber}</dd>
        </>)}
        {data.receivedAt && (<>
          <dt>Mottatt</dt><dd data-testid="text-return-received-at">{fmtDate(data.receivedAt)}</dd>
        </>)}
        {data.refundedAt && (<>
          <dt>Refundert</dt><dd data-testid="text-return-refunded-at">{fmtDate(data.refundedAt)}</dd>
        </>)}
        {data.refundAmountFormatted && (<>
          <dt>Beløp</dt><dd data-testid="text-return-refund-amount">{data.refundAmountFormatted}</dd>
        </>)}
      </dl>

      {data.shippingLabelUrl && (
        <p style={{ marginTop: 16 }}>
          <a
            href={data.shippingLabelUrl}
            target="_blank"
            rel="noreferrer"
            data-testid="link-return-label"
          >Last ned fraktlappen (PDF)</a>
        </p>
      )}

      {data.method === "mail_to_address" && data.returnAddress && (
        <div style={{ marginTop: 16, padding: 16, background: "rgba(0,0,0,0.03)", borderRadius: 8 }}>
          <strong>Returadresse</strong>
          <pre data-testid="text-return-address" style={{
            marginTop: 8, fontFamily: "inherit", whiteSpace: "pre-wrap",
          }}>{data.returnAddress}</pre>
        </div>
      )}

      {data.events.length > 0 && (
        <div data-testid="list-return-events" style={{ marginTop: 24 }}>
          <strong>Tidslinje</strong>
          <ol style={{ marginTop: 8, paddingLeft: 20 }}>
            {data.events.map((ev, i) => (
              <li key={i} data-testid={`event-return-${ev.kind}-${i}`} style={{ marginBottom: 4 }}>
                <span style={{ color: "var(--rt-muted, #777)" }}>{fmtDate(ev.at)}</span> — {ev.label}
              </li>
            ))}
          </ol>
        </div>
      )}

      {data.status === "rejected" && data.rejectionReason && (
        <p data-testid="text-return-rejection" style={{ marginTop: 16, color: "#a00" }}>
          Begrunnelse: {data.rejectionReason}
        </p>
      )}
    </section>
  );
}
