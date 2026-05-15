// Task #2298 — Booking-kalender (admin-oversikt).
// Viser dagens og kommende bookinger med status og hurtig-handlinger.

import { useEffect, useMemo, useState } from "react";
import { NerveShell, nettbutikkNav, KpiCard, Card, ACCENTS, StatusPill } from "./_shell";
import { useToast } from "@/hooks/use-toast";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("booking-kalender");

interface Booking {
  id: string;
  serviceId: string;
  status: string;
  scheduledFor: string;
  endAt: string | null;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  totalOre: number | null;
  depositPaidOre: number | null;
  notes: string | null;
}

function fmt(dt: string | null): string {
  if (!dt) return "—";
  const d = new Date(dt);
  return d.toLocaleString("nb-NO", { dateStyle: "short", timeStyle: "short" });
}

function statusTone(s: string): "info" | "warn" | "ok" | "neutral" | "crit" {
  if (s === "confirmed" || s === "completed") return "ok";
  if (s === "pending") return "warn";
  if (s === "no_show" || s === "cancelled") return "crit";
  return "neutral";
}

export default function BookingKalender() {
  const { toast } = useToast();
  const [rows, setRows] = useState<Booking[]>([]);
  const [from, setFrom] = useState(() => new Date().toISOString().slice(0, 10));
  const [to, setTo] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 14);
    return d.toISOString().slice(0, 10);
  });
  const [loading, setLoading] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const r = await fetch(`/api/admin/booking/bookings?from=${from}&to=${to}`, { credentials: "include" });
      const j = await r.json();
      setRows(j.bookings ?? []);
    } catch (err) {
      toast({ title: "Feil", description: String(err), variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, [from, to]);

  async function act(id: string, action: "confirm" | "cancel" | "no-show") {
    try {
      const r = await fetch(`/api/admin/booking/bookings/${id}/${action}`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!r.ok) throw new Error(await r.text());
      toast({ title: "OK", description: `Booking ${action}` });
      void load();
    } catch (err) {
      toast({ title: "Feil", description: String(err), variant: "destructive" });
    }
  }

  const counts = useMemo(() => {
    const c = { pending: 0, confirmed: 0, completed: 0, no_show: 0, cancelled: 0 };
    for (const r of rows) (c as Record<string, number>)[r.status] = ((c as Record<string, number>)[r.status] ?? 0) + 1;
    return c;
  }, [rows]);

  return (
    <NerveShell activeHub="nettbutikk" activeNavId="booking-kalender" pageTitle="Booking-kalender" nav={nav} accent={accent}>
      <div className="grid grid-cols-1 md:grid-cols-5 gap-3 mb-4">
        <KpiCard label="Avventer" value={String(counts.pending)} />
        <KpiCard label="Bekreftet" value={String(counts.confirmed)} />
        <KpiCard label="Gjennomført" value={String(counts.completed)} />
        <KpiCard label="No-show" value={String(counts.no_show)} />
        <KpiCard label="Avbestilt" value={String(counts.cancelled)} />
      </div>

      <Card className="p-4 mb-4">
        <div className="flex flex-wrap gap-3 items-end">
          <div>
            <label className="block text-xs opacity-70 mb-1">Fra</label>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="bg-transparent border rounded px-2 py-1" data-testid="input-from" />
          </div>
          <div>
            <label className="block text-xs opacity-70 mb-1">Til</label>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="bg-transparent border rounded px-2 py-1" data-testid="input-to" />
          </div>
          <button onClick={load} className="px-3 py-1 border rounded" disabled={loading} data-testid="button-refresh">{loading ? "Laster…" : "Oppdater"}</button>
        </div>
      </Card>

      <Card className="p-0 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="opacity-70">
            <tr>
              <th className="text-left px-3 py-2">Tidspunkt</th>
              <th className="text-left px-3 py-2">Kunde</th>
              <th className="text-left px-3 py-2">Kontakt</th>
              <th className="text-left px-3 py-2">Status</th>
              <th className="text-right px-3 py-2">Beløp (kr)</th>
              <th className="text-right px-3 py-2">Handlinger</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={6} className="text-center px-3 py-6 opacity-60">Ingen bookinger i perioden</td></tr>
            )}
            {rows.map((b) => (
              <tr key={b.id} className="border-t" data-testid={`row-booking-${b.id}`}>
                <td className="px-3 py-2">{fmt(b.scheduledFor)}</td>
                <td className="px-3 py-2">{b.contactName ?? "—"}</td>
                <td className="px-3 py-2 opacity-80">{b.contactEmail ?? ""}<br/>{b.contactPhone ?? ""}</td>
                <td className="px-3 py-2"><StatusPill tone={statusTone(b.status)}>{b.status}</StatusPill></td>
                <td className="px-3 py-2 text-right">{b.totalOre ? (b.totalOre / 100).toFixed(2) : "—"}</td>
                <td className="px-3 py-2 text-right space-x-2">
                  {b.status === "pending" && (
                    <button onClick={() => act(b.id, "confirm")} className="px-2 py-1 border rounded text-xs" data-testid={`button-confirm-${b.id}`}>Bekreft</button>
                  )}
                  {b.status !== "cancelled" && b.status !== "no_show" && b.status !== "completed" && (
                    <>
                      <button onClick={() => act(b.id, "cancel")} className="px-2 py-1 border rounded text-xs" data-testid={`button-cancel-${b.id}`}>Avbestill</button>
                      <button onClick={() => act(b.id, "no-show")} className="px-2 py-1 border rounded text-xs" data-testid={`button-noshow-${b.id}`}>No-show</button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </NerveShell>
  );
}
