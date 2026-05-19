// Task #2298 — Tjenester (services) + ressurser for booking-systemet.
// Inkluderer redigering av tjeneste-krav (resource requirements),
// ressurs-timeplan (ukentlig) og ressurs-overstyring (sperring/special
// hours per dato).

import { useEffect, useMemo, useState } from "react";
import { NerveShell, nettbutikkNav, Card, ACCENTS } from "../shared/_shell";
import { useToast } from "@/hooks/use-toast";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("booking-tjenester");

interface ScheduleEntry { id?: string; dayOfWeek: number; opensAt: string; closesAt: string }
interface OverrideEntry { id: string; overrideDate: string; isClosed: boolean; opensAt?: string | null; closesAt?: string | null; note?: string | null }
interface Resource { id: string; name: string; type: string; capacity: number; isActive: boolean; schedule?: ScheduleEntry[]; overrides?: OverrideEntry[] }
interface Requirement { resourceType: string; quantity: number }
interface Service { id: string; slug: string; name: string; durationMinutes: number; priceOre: number; depositOre: number | null; paymentMode: string; isActive: boolean; requirements?: Requirement[] }

const DAYS = ["Søn", "Man", "Tir", "Ons", "Tor", "Fre", "Lør"];
const PAYMENT_MODES: Array<{ value: string; label: string }> = [
  { value: "full", label: "Full forskudd" },
  { value: "deposit", label: "Depositum" },
  { value: "on_site", label: "Betal ved oppmøte" },
];

export default function BookingTjenester() {
  const { toast } = useToast();
  const [services, setServices] = useState<Service[]>([]);
  const [resources, setResources] = useState<Resource[]>([]);
  const [newService, setNewService] = useState({ slug: "", name: "", durationMinutes: 60, priceOre: 0, depositOre: 0, paymentMode: "on_site" });
  const [newResource, setNewResource] = useState({ name: "", type: "staff", capacity: 1 });
  const [expandedService, setExpandedService] = useState<string | null>(null);
  const [expandedResource, setExpandedResource] = useState<string | null>(null);
  const [reqDraft, setReqDraft] = useState<Requirement[]>([]);
  const [schedDraft, setSchedDraft] = useState<ScheduleEntry[]>([]);
  const [newOverride, setNewOverride] = useState({ overrideDate: "", isClosed: true, opensAt: "", closesAt: "", note: "" });

  const resourceTypes = useMemo(() => Array.from(new Set(resources.map((r) => r.type))), [resources]);

  async function load() {
    const [s, r] = await Promise.all([
      fetch("/api/admin/booking/services", { credentials: "include" }).then((x) => x.json()),
      fetch("/api/admin/booking/resources", { credentials: "include" }).then((x) => x.json()),
    ]);
    setServices(s.services ?? []);
    setResources(r.resources ?? []);
  }

  useEffect(() => { void load(); }, []);

  async function api(path: string, init: RequestInit): Promise<Response> {
    const r = await fetch(path, { credentials: "include", headers: { "content-type": "application/json" }, ...init });
    if (!r.ok) throw new Error(await r.text());
    return r;
  }

  async function createService() {
    try {
      await api("/api/admin/booking/services", { method: "POST", body: JSON.stringify(newService) });
      toast({ title: "Tjeneste opprettet" });
      setNewService({ slug: "", name: "", durationMinutes: 60, priceOre: 0, depositOre: 0, paymentMode: "on_site" });
      void load();
    } catch (err) { toast({ title: "Feil", description: String(err), variant: "destructive" }); }
  }

  async function createResource() {
    try {
      await api("/api/admin/booking/resources", { method: "POST", body: JSON.stringify(newResource) });
      toast({ title: "Ressurs opprettet" });
      setNewResource({ name: "", type: "staff", capacity: 1 });
      void load();
    } catch (err) { toast({ title: "Feil", description: String(err), variant: "destructive" }); }
  }

  async function del(kind: "services" | "resources", id: string) {
    if (!confirm("Slett?")) return;
    await fetch(`/api/admin/booking/${kind}/${id}`, { method: "DELETE", credentials: "include" });
    void load();
  }

  function openServiceEditor(s: Service) {
    setExpandedService(expandedService === s.id ? null : s.id);
    setReqDraft(s.requirements ?? []);
  }

  async function saveRequirements(serviceId: string) {
    try {
      await api(`/api/admin/booking/services/${serviceId}/requirements`, {
        method: "PUT",
        body: JSON.stringify({ requirements: reqDraft }),
      });
      toast({ title: "Tjeneste-krav lagret" });
      void load();
    } catch (err) { toast({ title: "Feil", description: String(err), variant: "destructive" }); }
  }

  function openResourceEditor(r: Resource) {
    setExpandedResource(expandedResource === r.id ? null : r.id);
    // Fyll med eksisterende eller default 7-dager 09:00-17:00
    const existing = r.schedule ?? [];
    const merged: ScheduleEntry[] = Array.from({ length: 7 }, (_, dow) => {
      const found = existing.find((e) => e.dayOfWeek === dow);
      return found ?? { dayOfWeek: dow, opensAt: "09:00", closesAt: "17:00" };
    });
    setSchedDraft(merged);
    setNewOverride({ overrideDate: "", isClosed: true, opensAt: "", closesAt: "", note: "" });
  }

  async function saveSchedule(resourceId: string, enabledDays: Set<number>) {
    try {
      const list = schedDraft.filter((s) => enabledDays.has(s.dayOfWeek));
      await api(`/api/admin/booking/resources/${resourceId}/schedule`, {
        method: "PUT",
        body: JSON.stringify({ schedule: list }),
      });
      toast({ title: "Timeplan lagret" });
      void load();
    } catch (err) { toast({ title: "Feil", description: String(err), variant: "destructive" }); }
  }

  async function addOverride(resourceId: string) {
    try {
      const body: Record<string, unknown> = {
        overrideDate: newOverride.overrideDate,
        isClosed: newOverride.isClosed,
      };
      if (!newOverride.isClosed) {
        body.opensAt = newOverride.opensAt;
        body.closesAt = newOverride.closesAt;
      }
      if (newOverride.note) body.note = newOverride.note;
      await api(`/api/admin/booking/resources/${resourceId}/overrides`, {
        method: "POST",
        body: JSON.stringify(body),
      });
      toast({ title: "Overstyring lagt til" });
      setNewOverride({ overrideDate: "", isClosed: true, opensAt: "", closesAt: "", note: "" });
      void load();
    } catch (err) { toast({ title: "Feil", description: String(err), variant: "destructive" }); }
  }

  async function deleteOverride(resourceId: string, overrideId: string) {
    try {
      await api(`/api/admin/booking/resources/${resourceId}/overrides/${overrideId}`, { method: "DELETE" });
      void load();
    } catch (err) { toast({ title: "Feil", description: String(err), variant: "destructive" }); }
  }

  return (
    <NerveShell activeHub="nettbutikk" activeNavId="booking-tjenester" pageTitle="Booking-tjenester" nav={nav} accent={accent}>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card className="p-4">
          <h2 className="text-lg mb-3">Tjenester</h2>
          <div className="grid grid-cols-2 gap-2 mb-3">
            <input placeholder="Slug" value={newService.slug} onChange={(e) => setNewService({ ...newService, slug: e.target.value })} className="bg-transparent border rounded px-2 py-1" data-testid="input-service-slug" />
            <input placeholder="Navn" value={newService.name} onChange={(e) => setNewService({ ...newService, name: e.target.value })} className="bg-transparent border rounded px-2 py-1" data-testid="input-service-name" />
            <input type="number" placeholder="Varighet (min)" value={newService.durationMinutes} onChange={(e) => setNewService({ ...newService, durationMinutes: Number(e.target.value) })} className="bg-transparent border rounded px-2 py-1" />
            <input type="number" placeholder="Pris (øre)" value={newService.priceOre} onChange={(e) => setNewService({ ...newService, priceOre: Number(e.target.value) })} className="bg-transparent border rounded px-2 py-1" />
            <input type="number" placeholder="Depositum (øre)" value={newService.depositOre} onChange={(e) => setNewService({ ...newService, depositOre: Number(e.target.value) })} className="bg-transparent border rounded px-2 py-1" />
            <select value={newService.paymentMode} onChange={(e) => setNewService({ ...newService, paymentMode: e.target.value })} className="bg-transparent border rounded px-2 py-1" data-testid="select-payment-mode">
              {PAYMENT_MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
            </select>
          </div>
          <button onClick={createService} className="px-3 py-1 border rounded mb-3" data-testid="button-create-service">Opprett tjeneste</button>
          <ul className="space-y-1 text-sm">
            {services.map((s) => (
              <li key={s.id} className="border-t py-1">
                <div className="flex justify-between items-center">
                  <button onClick={() => openServiceEditor(s)} className="text-left flex-1" data-testid={`button-edit-service-${s.id}`}>
                    {s.name} <span className="opacity-60">({s.durationMinutes} min · {(s.priceOre/100).toFixed(2)} kr · {s.paymentMode})</span>
                  </button>
                  <button onClick={() => del("services", s.id)} className="text-xs opacity-70 hover:opacity-100" data-testid={`button-delete-service-${s.id}`}>Slett</button>
                </div>
                {expandedService === s.id && (
                  <div className="mt-2 pl-3 border-l space-y-2" data-testid={`editor-requirements-${s.id}`}>
                    <div className="text-xs opacity-70">Ressurs-krav (hva må være ledig for at slot er bookbar):</div>
                    {reqDraft.map((req, idx) => (
                      <div key={idx} className="flex gap-2 items-center">
                        <input list={`restypes-${s.id}`} value={req.resourceType} onChange={(e) => setReqDraft(reqDraft.map((r, i) => i === idx ? { ...r, resourceType: e.target.value } : r))} placeholder="Type (staff/room/...)" className="bg-transparent border rounded px-2 py-1 text-xs flex-1" />
                        <input type="number" min={1} value={req.quantity} onChange={(e) => setReqDraft(reqDraft.map((r, i) => i === idx ? { ...r, quantity: Number(e.target.value) } : r))} className="bg-transparent border rounded px-2 py-1 text-xs w-16" />
                        <button onClick={() => setReqDraft(reqDraft.filter((_, i) => i !== idx))} className="text-xs opacity-70">×</button>
                      </div>
                    ))}
                    <datalist id={`restypes-${s.id}`}>{resourceTypes.map((t) => <option key={t} value={t} />)}</datalist>
                    <div className="flex gap-2">
                      <button onClick={() => setReqDraft([...reqDraft, { resourceType: "staff", quantity: 1 }])} className="px-2 py-1 border rounded text-xs">Legg til krav</button>
                      <button onClick={() => saveRequirements(s.id)} className="px-2 py-1 border rounded text-xs" data-testid={`button-save-requirements-${s.id}`}>Lagre krav</button>
                    </div>
                  </div>
                )}
              </li>
            ))}
            {services.length === 0 && <li className="opacity-60">Ingen tjenester ennå</li>}
          </ul>
        </Card>

        <Card className="p-4">
          <h2 className="text-lg mb-3">Ressurser</h2>
          <div className="grid grid-cols-3 gap-2 mb-3">
            <input placeholder="Navn" value={newResource.name} onChange={(e) => setNewResource({ ...newResource, name: e.target.value })} className="bg-transparent border rounded px-2 py-1" data-testid="input-resource-name" />
            <select value={newResource.type} onChange={(e) => setNewResource({ ...newResource, type: e.target.value })} className="bg-transparent border rounded px-2 py-1">
              <option value="staff">Ansatt</option>
              <option value="room">Rom</option>
              <option value="equipment">Utstyr</option>
            </select>
            <input type="number" placeholder="Kapasitet" value={newResource.capacity} onChange={(e) => setNewResource({ ...newResource, capacity: Number(e.target.value) })} className="bg-transparent border rounded px-2 py-1" />
          </div>
          <button onClick={createResource} className="px-3 py-1 border rounded mb-3" data-testid="button-create-resource">Opprett ressurs</button>
          <ul className="space-y-1 text-sm">
            {resources.map((r) => (
              <li key={r.id} className="border-t py-1">
                <div className="flex justify-between items-center">
                  <button onClick={() => openResourceEditor(r)} className="text-left flex-1" data-testid={`button-edit-resource-${r.id}`}>
                    {r.name} <span className="opacity-60">({r.type} · kapasitet {r.capacity})</span>
                  </button>
                  <button onClick={() => del("resources", r.id)} className="text-xs opacity-70 hover:opacity-100" data-testid={`button-delete-resource-${r.id}`}>Slett</button>
                </div>
                {expandedResource === r.id && (
                  <ResourceEditor
                    schedDraft={schedDraft}
                    setSchedDraft={setSchedDraft}
                    onSaveSchedule={(enabled) => saveSchedule(r.id, enabled)}
                    overrides={r.overrides ?? []}
                    newOverride={newOverride}
                    setNewOverride={setNewOverride}
                    onAddOverride={() => addOverride(r.id)}
                    onDeleteOverride={(oid) => deleteOverride(r.id, oid)}
                    resourceId={r.id}
                  />
                )}
              </li>
            ))}
            {resources.length === 0 && <li className="opacity-60">Ingen ressurser ennå</li>}
          </ul>
        </Card>
      </div>
    </NerveShell>
  );
}

function ResourceEditor(props: {
  schedDraft: ScheduleEntry[];
  setSchedDraft: (s: ScheduleEntry[]) => void;
  onSaveSchedule: (enabled: Set<number>) => void;
  overrides: OverrideEntry[];
  newOverride: { overrideDate: string; isClosed: boolean; opensAt: string; closesAt: string; note: string };
  setNewOverride: (o: { overrideDate: string; isClosed: boolean; opensAt: string; closesAt: string; note: string }) => void;
  onAddOverride: () => void;
  onDeleteOverride: (oid: string) => void;
  resourceId: string;
}) {
  const { schedDraft, setSchedDraft, onSaveSchedule, overrides, newOverride, setNewOverride, onAddOverride, onDeleteOverride, resourceId } = props;
  const [enabled, setEnabled] = useState<Set<number>>(new Set([1, 2, 3, 4, 5]));

  function toggleDay(dow: number) {
    const n = new Set(enabled);
    if (n.has(dow)) n.delete(dow); else n.add(dow);
    setEnabled(n);
  }

  return (
    <div className="mt-2 pl-3 border-l space-y-3" data-testid={`editor-resource-${resourceId}`}>
      <div>
        <div className="text-xs opacity-70 mb-1">Ukentlig timeplan:</div>
        <div className="space-y-1">
          {schedDraft.map((row) => (
            <div key={row.dayOfWeek} className="flex gap-2 items-center text-xs">
              <label className="flex items-center gap-1 w-20">
                <input type="checkbox" checked={enabled.has(row.dayOfWeek)} onChange={() => toggleDay(row.dayOfWeek)} />
                {DAYS[row.dayOfWeek]}
              </label>
              <input type="time" value={row.opensAt} onChange={(e) => setSchedDraft(schedDraft.map((s) => s.dayOfWeek === row.dayOfWeek ? { ...s, opensAt: e.target.value } : s))} className="bg-transparent border rounded px-2 py-1" />
              <span>–</span>
              <input type="time" value={row.closesAt} onChange={(e) => setSchedDraft(schedDraft.map((s) => s.dayOfWeek === row.dayOfWeek ? { ...s, closesAt: e.target.value } : s))} className="bg-transparent border rounded px-2 py-1" />
            </div>
          ))}
        </div>
        <button onClick={() => onSaveSchedule(enabled)} className="mt-2 px-2 py-1 border rounded text-xs" data-testid={`button-save-schedule-${resourceId}`}>Lagre timeplan</button>
      </div>

      <div>
        <div className="text-xs opacity-70 mb-1">Overstyring (sperre dato eller spesielle åpningstider):</div>
        <ul className="space-y-1 text-xs">
          {overrides.map((o) => (
            <li key={o.id} className="flex justify-between items-center">
              <span>
                {o.overrideDate} {o.isClosed ? "(stengt)" : `(${o.opensAt}–${o.closesAt})`}
                {o.note ? ` — ${o.note}` : ""}
              </span>
              <button onClick={() => onDeleteOverride(o.id)} className="opacity-70 hover:opacity-100">×</button>
            </li>
          ))}
          {overrides.length === 0 && <li className="opacity-60">Ingen overstyringer</li>}
        </ul>
        <div className="grid grid-cols-2 gap-1 mt-2 text-xs">
          <input type="date" value={newOverride.overrideDate} onChange={(e) => setNewOverride({ ...newOverride, overrideDate: e.target.value })} className="bg-transparent border rounded px-2 py-1" />
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={newOverride.isClosed} onChange={(e) => setNewOverride({ ...newOverride, isClosed: e.target.checked })} />
            Stengt
          </label>
          {!newOverride.isClosed && (
            <>
              <input type="time" value={newOverride.opensAt} onChange={(e) => setNewOverride({ ...newOverride, opensAt: e.target.value })} className="bg-transparent border rounded px-2 py-1" />
              <input type="time" value={newOverride.closesAt} onChange={(e) => setNewOverride({ ...newOverride, closesAt: e.target.value })} className="bg-transparent border rounded px-2 py-1" />
            </>
          )}
          <input placeholder="Notat" value={newOverride.note} onChange={(e) => setNewOverride({ ...newOverride, note: e.target.value })} className="bg-transparent border rounded px-2 py-1 col-span-2" />
        </div>
        <button onClick={onAddOverride} disabled={!newOverride.overrideDate} className="mt-2 px-2 py-1 border rounded text-xs disabled:opacity-50" data-testid={`button-add-override-${resourceId}`}>Legg til overstyring</button>
      </div>
    </div>
  );
}
