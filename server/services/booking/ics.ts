// Task #2875 — iCalendar (.ics) generator for booking-bekreftelser.
// Produserer en VCALENDAR/VEVENT som kunden kan importere i Apple
// Kalender, Google Calendar, Outlook m.fl. Brukes både som vedlegg i
// bekreftelses-e-post og som nedlastbar fil via signert offentlig URL
// (`/api/v1/bookings/:id/ics?token=...`).
//
// Standarden (RFC 5545):
//   - Linje-skift skal være CRLF.
//   - Lange linjer (>75 oktetter) bør foldes. Vi holder verdiene korte
//     ved å unnslippe newline/komma/semikolon i tekst-feltene heller
//     enn å folde — det er tilstrekkelig for vårt bruksområde.
//   - Tidsstempel som er "absolute UTC" får suffikset "Z".

import type { Booking, Service } from "@shared/schema";

export interface IcsInput {
  booking: Pick<Booking, "id" | "scheduledFor" | "endAt" | "contactName" | "contactEmail" | "notes" | "status">;
  service: Pick<Service, "name" | "description">;
  organizerEmail?: string | null;
  organizerName?: string | null;
  location?: string | null;
  cancelUrl?: string | null;
  rescheduleUrl?: string | null;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function toIcsUtc(d: Date): string {
  return (
    d.getUTCFullYear().toString() +
    pad2(d.getUTCMonth() + 1) +
    pad2(d.getUTCDate()) +
    "T" +
    pad2(d.getUTCHours()) +
    pad2(d.getUTCMinutes()) +
    pad2(d.getUTCSeconds()) +
    "Z"
  );
}

// VEVENT-tekstfelter må escape \, ; , og newline.
function escapeText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

export function buildBookingIcs(input: IcsInput): string {
  const { booking, service } = input;
  const dtStamp = toIcsUtc(new Date());
  const dtStart = toIcsUtc(new Date(booking.scheduledFor));
  const dtEnd = toIcsUtc(new Date(booking.endAt));
  const uid = `booking-${booking.id}@matrixcore`;
  const isCancelled = booking.status === "cancelled";
  const status = isCancelled ? "CANCELLED" : booking.status === "confirmed" ? "CONFIRMED" : "TENTATIVE";

  const descriptionParts: string[] = [];
  if (service.description) descriptionParts.push(service.description);
  if (booking.notes) descriptionParts.push(`Notat: ${booking.notes}`);
  if (input.rescheduleUrl) descriptionParts.push(`Endre tid: ${input.rescheduleUrl}`);
  if (input.cancelUrl) descriptionParts.push(`Avbestill: ${input.cancelUrl}`);
  const description = descriptionParts.join("\n");

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//MatrixCORE//Booking//NO",
    "CALSCALE:GREGORIAN",
    isCancelled ? "METHOD:CANCEL" : "METHOD:REQUEST",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTAMP:${dtStamp}`,
    `DTSTART:${dtStart}`,
    `DTEND:${dtEnd}`,
    `SUMMARY:${escapeText(service.name)}`,
    `STATUS:${status}`,
    `SEQUENCE:${(booking as { rescheduledCount?: number }).rescheduledCount ?? 0}`,
  ];
  if (description) lines.push(`DESCRIPTION:${escapeText(description)}`);
  if (input.location) lines.push(`LOCATION:${escapeText(input.location)}`);
  if (input.organizerEmail) {
    const cn = input.organizerName ? `;CN=${escapeText(input.organizerName)}` : "";
    lines.push(`ORGANIZER${cn}:mailto:${input.organizerEmail}`);
  }
  if (booking.contactEmail) {
    const cn = booking.contactName ? `;CN=${escapeText(booking.contactName)}` : "";
    lines.push(
      `ATTENDEE${cn};RSVP=TRUE;ROLE=REQ-PARTICIPANT;PARTSTAT=${
        booking.status === "confirmed" ? "ACCEPTED" : "NEEDS-ACTION"
      }:mailto:${booking.contactEmail}`,
    );
  }
  lines.push("END:VEVENT", "END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}
