// Task #2490 — Min-side billett-visning med QR. URL:
//   /min-side/billetter/:id?token=<qrToken>
// Token er den hemmelige `qrToken` fra utstedelsen — fungerer som
// kvittering uten innlogging.

import { useEffect, useState } from "react";
import { useParams, useSearch } from "wouter";

interface TicketView {
  id: string;
  qrToken: string;
  status: string;
  holderName: string;
  holderEmail: string;
  eventName: string;
  eventStartsAt: string | null;
  venueName: string | null;
  ticketTypeName: string;
}

function qrImageUrl(id: string, token: string): string {
  // First-party QR — server rendrer PNG. qrToken sendes aldri til
  // tredjepart.
  return `/api/v1/tickets/${encodeURIComponent(id)}/qr.png?token=${encodeURIComponent(token)}`;
}

export default function BillettPage() {
  const { id } = useParams<{ id: string }>();
  const search = useSearch();
  const token = new URLSearchParams(search).get("token") || "";
  const [ticket, setTicket] = useState<TicketView | null>(null);
  const [error, setError] = useState<string>("");

  useEffect(() => {
    if (!id || !token) return;
    fetch(`/api/v1/tickets/${encodeURIComponent(id)}?token=${encodeURIComponent(token)}`)
      .then(async (r) => {
        if (!r.ok) throw new Error("ikke funnet");
        return r.json();
      })
      .then((d) => setTicket(d.ticket))
      .catch((e) => setError(String(e)));
  }, [id, token]);

  if (error) return <p data-testid="text-ticket-error">Kunne ikke hente billett.</p>;
  if (!ticket) return <p>Laster…</p>;

  return (
    <section style={{ textAlign: "center", display: "grid", gap: 12 }}>
      <h1 data-testid="text-ticket-event">{ticket.eventName}</h1>
      <p data-testid="text-ticket-when">
        {ticket.eventStartsAt ? new Date(ticket.eventStartsAt).toLocaleString("nb-NO") : ""}
      </p>
      {ticket.venueName && <p data-testid="text-ticket-venue">{ticket.venueName}</p>}
      <p data-testid="text-ticket-type">{ticket.ticketTypeName}</p>
      <img
        src={qrImageUrl(ticket.id, ticket.qrToken)}
        alt="QR"
        width={320}
        height={320}
        style={{ margin: "0 auto" }}
        data-testid="img-ticket-qr"
      />
      <p style={{ fontFamily: "monospace", fontSize: 12, wordBreak: "break-all" }} data-testid="text-ticket-token">
        {ticket.qrToken}
      </p>
      <p data-testid="text-ticket-status">Status: {ticket.status}</p>
      <p>
        <a
          href={`/api/v1/tickets/${encodeURIComponent(ticket.id)}/pdf?token=${encodeURIComponent(ticket.qrToken)}`}
          target="_blank"
          rel="noopener"
          data-testid="link-ticket-pdf"
        >
          Last ned PDF
        </a>
      </p>
      <p>
        {ticket.holderName} — {ticket.holderEmail}
      </p>
    </section>
  );
}
