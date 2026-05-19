// Task #2298 — Events-administrasjon (kveld/show + billett-typer).

import { useEffect, useState } from "react";
import { NerveShell, nettbutikkNav, Card, ACCENTS, StatusPill } from "../shared/_shell";
import { useToast } from "@/hooks/use-toast";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("events");

interface EventRow {
  id: string;
  slug: string;
  name: string;
  status: string;
  startsAt: string;
  endsAt: string;
  venueName: string | null;
  capacity: number;
}

interface TicketType {
  id: string;
  name: string;
  priceOre: number;
  maxQuantity: number;
  soldQuantity: number;
  isActive: boolean;
}

function fmt(dt: string): string {
  return new Date(dt).toLocaleString("nb-NO", { dateStyle: "short", timeStyle: "short" });
}

export default function Events() {
  const { toast } = useToast();
  const [events, setEvents] = useState<EventRow[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [types, setTypes] = useState<TicketType[]>([]);
  const [newEvent, setNewEvent] = useState({
    slug: "", name: "", startsAt: "", endsAt: "", venueName: "", capacity: 100, status: "draft",
  });
  const [newType, setNewType] = useState({ name: "", priceOre: 0, maxQuantity: 0 });

  async function load() {
    const r = await fetch("/api/admin/events", { credentials: "include" });
    const j = await r.json();
    setEvents(j.events ?? []);
  }
  async function loadTypes(eid: string) {
    const r = await fetch(`/api/admin/events/${eid}/ticket-types`, { credentials: "include" });
    const j = await r.json();
    setTypes(j.ticketTypes ?? []);
  }
  useEffect(() => { void load(); }, []);
  useEffect(() => { if (selected) void loadTypes(selected); }, [selected]);

  async function createEvent() {
    try {
      const r = await fetch("/api/admin/events", {
        method: "POST", credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(newEvent),
      });
      if (!r.ok) throw new Error(await r.text());
      toast({ title: "Event opprettet" });
      setNewEvent({ slug: "", name: "", startsAt: "", endsAt: "", venueName: "", capacity: 100, status: "draft" });
      void load();
    } catch (err) { toast({ title: "Feil", description: String(err), variant: "destructive" }); }
  }

  async function publish(id: string) {
    await fetch(`/api/admin/events/${id}`, {
      method: "PUT", credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status: "published" }),
    });
    void load();
  }

  async function delEvent(id: string) {
    if (!confirm("Slett event?")) return;
    await fetch(`/api/admin/events/${id}`, { method: "DELETE", credentials: "include" });
    if (selected === id) setSelected(null);
    void load();
  }

  async function createType() {
    if (!selected) return;
    try {
      const r = await fetch(`/api/admin/events/${selected}/ticket-types`, {
        method: "POST", credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(newType),
      });
      if (!r.ok) throw new Error(await r.text());
      setNewType({ name: "", priceOre: 0, maxQuantity: 0 });
      void loadTypes(selected);
    } catch (err) { toast({ title: "Feil", description: String(err), variant: "destructive" }); }
  }

  return (
    <NerveShell activeHub="nettbutikk" activeNavId="events" pageTitle="Events" nav={nav} accent={accent}>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card className="p-4">
          <h2 className="text-lg mb-3">Nytt event</h2>
          <div className="grid grid-cols-2 gap-2 mb-3">
            <input placeholder="Slug" value={newEvent.slug} onChange={(e) => setNewEvent({ ...newEvent, slug: e.target.value })} className="bg-transparent border rounded px-2 py-1" data-testid="input-event-slug" />
            <input placeholder="Navn" value={newEvent.name} onChange={(e) => setNewEvent({ ...newEvent, name: e.target.value })} className="bg-transparent border rounded px-2 py-1" data-testid="input-event-name" />
            <input type="datetime-local" placeholder="Start" value={newEvent.startsAt} onChange={(e) => setNewEvent({ ...newEvent, startsAt: e.target.value })} className="bg-transparent border rounded px-2 py-1" />
            <input type="datetime-local" placeholder="Slutt" value={newEvent.endsAt} onChange={(e) => setNewEvent({ ...newEvent, endsAt: e.target.value })} className="bg-transparent border rounded px-2 py-1" />
            <input placeholder="Lokale" value={newEvent.venueName} onChange={(e) => setNewEvent({ ...newEvent, venueName: e.target.value })} className="bg-transparent border rounded px-2 py-1" />
            <input type="number" placeholder="Kapasitet" value={newEvent.capacity} onChange={(e) => setNewEvent({ ...newEvent, capacity: Number(e.target.value) })} className="bg-transparent border rounded px-2 py-1" />
          </div>
          <button onClick={createEvent} className="px-3 py-1 border rounded" data-testid="button-create-event">Opprett event</button>

          <h3 className="text-md mt-6 mb-2">Eksisterende events</h3>
          <ul className="space-y-1 text-sm">
            {events.map((e) => (
              <li key={e.id} className={`border-t py-2 cursor-pointer ${selected === e.id ? "opacity-100" : "opacity-80"}`} onClick={() => setSelected(e.id)} data-testid={`row-event-${e.id}`}>
                <div className="flex justify-between items-center">
                  <span>{e.name} <span className="opacity-60">({fmt(e.startsAt)})</span></span>
                  <StatusPill tone={e.status === "published" ? "ok" : "warn"}>{e.status}</StatusPill>
                </div>
                <div className="flex gap-2 mt-1">
                  {e.status !== "published" && <button onClick={(ev) => { ev.stopPropagation(); void publish(e.id); }} className="text-xs px-2 py-0.5 border rounded">Publiser</button>}
                  <button onClick={(ev) => { ev.stopPropagation(); void delEvent(e.id); }} className="text-xs px-2 py-0.5 border rounded">Slett</button>
                </div>
              </li>
            ))}
            {events.length === 0 && <li className="opacity-60">Ingen events ennå</li>}
          </ul>
        </Card>

        <Card className="p-4">
          <h2 className="text-lg mb-3">Billett-typer {selected ? "" : "(velg event)"}</h2>
          {selected && (
            <>
              <div className="grid grid-cols-3 gap-2 mb-3">
                <input placeholder="Navn" value={newType.name} onChange={(e) => setNewType({ ...newType, name: e.target.value })} className="bg-transparent border rounded px-2 py-1" data-testid="input-tt-name" />
                <input type="number" placeholder="Pris (øre)" value={newType.priceOre} onChange={(e) => setNewType({ ...newType, priceOre: Number(e.target.value) })} className="bg-transparent border rounded px-2 py-1" />
                <input type="number" placeholder="Maks antall" value={newType.maxQuantity} onChange={(e) => setNewType({ ...newType, maxQuantity: Number(e.target.value) })} className="bg-transparent border rounded px-2 py-1" />
              </div>
              <button onClick={createType} className="px-3 py-1 border rounded mb-3" data-testid="button-create-tt">Legg til billett-type</button>
              <ul className="space-y-1 text-sm">
                {types.map((t) => (
                  <li key={t.id} className="border-t py-1">
                    {t.name} — {(t.priceOre/100).toFixed(2)} kr · solgt {t.soldQuantity}/{t.maxQuantity || "∞"}
                  </li>
                ))}
                {types.length === 0 && <li className="opacity-60">Ingen billett-typer</li>}
              </ul>
            </>
          )}
        </Card>
      </div>
    </NerveShell>
  );
}
