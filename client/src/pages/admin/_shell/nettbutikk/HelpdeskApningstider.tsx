// Task #2445 — Helpdesk: åpningstider og helligdager.
import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, NerveShell, Card, nettbutikkNav } from "../shared/_shell";
import { fetchJson } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";

const accent = ACCENTS.amber;
const DAYS: Array<{ key: string; label: string }> = [
  { key: "mon", label: "Mandag" }, { key: "tue", label: "Tirsdag" }, { key: "wed", label: "Onsdag" },
  { key: "thu", label: "Torsdag" }, { key: "fri", label: "Fredag" }, { key: "sat", label: "Lørdag" }, { key: "sun", label: "Søndag" },
];

interface Interval { open: string; close: string }
interface BusinessHoursRes {
  timezone: string;
  weekly: Record<string, Interval[]>;
  defaultWeekly: Record<string, Interval[]>;
  holidays: string[];
}

export default function HelpdeskApningstider() {
  const qc = useQueryClient();
  const dataQ = useQuery({
    queryKey: ["/api/admin/helpdesk/business-hours"],
    queryFn: () => fetchJson<BusinessHoursRes>("/api/admin/helpdesk/business-hours"),
  });
  const [tz, setTz] = useState("Europe/Oslo");
  const [weekly, setWeekly] = useState<Record<string, Interval[]>>({});
  const [newHoliday, setNewHoliday] = useState("");
  const [holidayLabel, setHolidayLabel] = useState("");

  useEffect(() => {
    if (dataQ.data) {
      setTz(dataQ.data.timezone);
      const w: Record<string, Interval[]> = {};
      for (const d of DAYS) w[d.key] = dataQ.data.weekly[d.key] ?? dataQ.data.defaultWeekly[d.key] ?? [];
      setWeekly(w);
    }
  }, [dataQ.data]);

  const saveM = useMutation({
    mutationFn: async () => apiRequest("PUT", "/api/admin/helpdesk/business-hours", { timezone: tz, weekly }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/helpdesk/business-hours"] }),
  });
  const addHolidayM = useMutation({
    mutationFn: async () => apiRequest("POST", "/api/admin/helpdesk/business-holidays", { date: newHoliday, label: holidayLabel || null }),
    onSuccess: () => { setNewHoliday(""); setHolidayLabel(""); qc.invalidateQueries({ queryKey: ["/api/admin/helpdesk/business-hours"] }); },
  });
  const delHolidayM = useMutation({
    mutationFn: async (date: string) => apiRequest("DELETE", `/api/admin/helpdesk/business-holidays/${date}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/helpdesk/business-hours"] }),
  });

  return (
    <NerveShell
      brand="matrixCORE"
      productName="Kundeservice"
      pageCrumbs={["Nettbutikk","Kundeservice","Åpningstider"]}
      pageTitle="Åpningstider"
      pageSubtitle="Brukes til å pause SLA-klokken utenfor arbeidstid."
      nav={nettbutikkNav("helpdesk-apningstider")}
      accent={accent}
      activeHub="nettbutikk"
    >
      <div className="grid grid-cols-12 gap-4">
        <div className="col-span-12 lg:col-span-7">
          <Card title="Ukentlig">
            <label className="block text-xs mb-2">Tidssone
              <input data-testid="input-timezone" value={tz} onChange={(e) => setTz(e.target.value)} className="ml-2 rounded border border-amber-700/30 bg-black/20 px-2 py-1 text-sm" />
            </label>
            <table className="w-full text-sm">
              <thead className="text-xs text-amber-200/60 text-left">
                <tr><th className="py-1">Dag</th><th>Åpner</th><th>Stenger</th><th></th></tr>
              </thead>
              <tbody>
                {DAYS.map((d) => {
                  const intervals = weekly[d.key] ?? [];
                  if (intervals.length === 0) {
                    return (
                      <tr key={d.key} className="border-t border-amber-700/10">
                        <td className="py-1.5">{d.label}</td>
                        <td colSpan={2} className="text-amber-200/50">Stengt</td>
                        <td className="text-right">
                          <button className="text-xs underline" onClick={() => setWeekly({ ...weekly, [d.key]: [{ open: "09:00", close: "17:00" }] })}>Åpne</button>
                        </td>
                      </tr>
                    );
                  }
                  const i = intervals[0];
                  return (
                    <tr key={d.key} className="border-t border-amber-700/10">
                      <td className="py-1.5">{d.label}</td>
                      <td><input data-testid={`input-open-${d.key}`} value={i.open} onChange={(e) => setWeekly({ ...weekly, [d.key]: [{ ...i, open: e.target.value }] })} className="w-20 rounded border border-amber-700/30 bg-black/20 px-2 py-1" /></td>
                      <td><input data-testid={`input-close-${d.key}`} value={i.close} onChange={(e) => setWeekly({ ...weekly, [d.key]: [{ ...i, close: e.target.value }] })} className="w-20 rounded border border-amber-700/30 bg-black/20 px-2 py-1" /></td>
                      <td className="text-right"><button className="text-xs text-rose-300 underline" onClick={() => setWeekly({ ...weekly, [d.key]: [] })}>Steng</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <button data-testid="button-save-hours" onClick={() => saveM.mutate()} disabled={saveM.isPending} className="mt-3 rounded bg-amber-500/80 text-black px-3 py-1 text-sm disabled:opacity-40">{saveM.isPending ? "Lagrer…" : "Lagre"}</button>
          </Card>
        </div>
        <div className="col-span-12 lg:col-span-5">
          <Card title="Helligdager">
            <div className="flex gap-2 mb-3">
              <input data-testid="input-holiday-date" type="date" value={newHoliday} onChange={(e) => setNewHoliday(e.target.value)} className="rounded border border-amber-700/30 bg-black/20 px-2 py-1 text-sm" />
              <input data-testid="input-holiday-label" placeholder="Beskrivelse" value={holidayLabel} onChange={(e) => setHolidayLabel(e.target.value)} className="flex-1 rounded border border-amber-700/30 bg-black/20 px-2 py-1 text-sm" />
              <button data-testid="button-add-holiday" disabled={!newHoliday} onClick={() => addHolidayM.mutate()} className="rounded bg-amber-500/80 text-black px-2 py-1 text-sm disabled:opacity-40">Legg til</button>
            </div>
            <ul className="text-sm divide-y divide-amber-700/10">
              {(dataQ.data?.holidays ?? []).map((h) => (
                <li key={h} className="flex items-center justify-between py-1.5">
                  <span>{h}</span>
                  <button className="text-xs text-rose-300 underline" onClick={() => delHolidayM.mutate(h)}>Slett</button>
                </li>
              ))}
              {(dataQ.data?.holidays ?? []).length === 0 && <li className="py-2 text-amber-200/50">Ingen helligdager registrert.</li>}
            </ul>
          </Card>
        </div>
      </div>
    </NerveShell>
  );
}
