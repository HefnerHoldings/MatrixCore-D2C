// Task #2445 — Helpdesk: makro-bibliotek (svar-templater).
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, NerveShell, Card, nettbutikkNav } from "../shared/_shell";
import { fetchJson } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";

const accent = ACCENTS.amber;

interface Macro {
  id: string;
  name: string;
  description: string | null;
  bodyTemplate: string;
  isActive: boolean;
  usageCount: number;
}

interface Draft { id?: string; name: string; description: string; bodyTemplate: string; isActive: boolean }
const EMPTY: Draft = { name: "", description: "", bodyTemplate: "", isActive: true };

export default function HelpdeskMakroer() {
  const qc = useQueryClient();
  const [draft, setDraft] = useState<Draft | null>(null);

  const macrosQ = useQuery({
    queryKey: ["/api/admin/helpdesk/macros"],
    queryFn: () => fetchJson<{ macros: Macro[] }>("/api/admin/helpdesk/macros"),
  });

  const saveM = useMutation({
    mutationFn: async (d: Draft) => {
      if (d.id) return apiRequest("PATCH", `/api/admin/helpdesk/macros/${d.id}`, d);
      return apiRequest("POST", "/api/admin/helpdesk/macros", d);
    },
    onSuccess: () => { setDraft(null); qc.invalidateQueries({ queryKey: ["/api/admin/helpdesk/macros"] }); },
  });

  const delM = useMutation({
    mutationFn: async (id: string) => apiRequest("DELETE", `/api/admin/helpdesk/macros/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/helpdesk/macros"] }),
  });

  const macros = macrosQ.data?.macros ?? [];

  return (
    <NerveShell
      brand="matrixCORE"
      productName="Kundeservice"
      pageCrumbs={["Nettbutikk","Kundeservice","Makroer"]}
      pageTitle="Helpdesk-makroer"
      pageSubtitle="Gjenbrukbare svar-templater. Bruk {{contactName}}, {{ticketNumber}} osv. for å flette inn data fra saken."
      nav={nettbutikkNav("helpdesk-makroer")}
      accent={accent}
      activeHub="nettbutikk"
    >
      <div className="grid grid-cols-12 gap-4">
        <div className="col-span-12 lg:col-span-7">
          <Card title="Makroer" action={<button data-testid="button-new-macro" className="text-xs rounded bg-amber-500/80 text-black px-2 py-1" onClick={() => setDraft({ ...EMPTY })}>Ny makro</button>}>
            <table className="w-full text-sm">
              <thead className="text-xs text-amber-200/60 text-left">
                <tr><th className="py-1">Navn</th><th>Bruk</th><th>Aktiv</th><th></th></tr>
              </thead>
              <tbody>
                {macros.map((m) => (
                  <tr key={m.id} data-testid={`macro-row-${m.id}`} className="border-t border-amber-700/10">
                    <td className="py-1.5">{m.name}</td>
                    <td>{m.usageCount}</td>
                    <td>{m.isActive ? "Ja" : "Nei"}</td>
                    <td className="text-right">
                      <button className="text-xs underline mr-2" onClick={() => setDraft({ id: m.id, name: m.name, description: m.description ?? "", bodyTemplate: m.bodyTemplate, isActive: m.isActive })}>Rediger</button>
                      <button className="text-xs text-rose-300 underline" onClick={() => { if (confirm(`Slett "${m.name}"?`)) delM.mutate(m.id); }}>Slett</button>
                    </td>
                  </tr>
                ))}
                {macros.length === 0 && <tr><td colSpan={4} className="py-4 text-amber-200/50">Ingen makroer ennå.</td></tr>}
              </tbody>
            </table>
          </Card>
        </div>
        <div className="col-span-12 lg:col-span-5">
          {draft ? (
            <Card title={draft.id ? "Rediger makro" : "Ny makro"}>
              <div className="space-y-2 text-sm">
                <input data-testid="input-name" placeholder="Navn" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className="w-full rounded border border-amber-700/30 bg-black/20 px-2 py-1" />
                <input data-testid="input-description" placeholder="Beskrivelse (valgfritt)" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} className="w-full rounded border border-amber-700/30 bg-black/20 px-2 py-1" />
                <textarea data-testid="input-body" placeholder="Hei {{contactName}}, ..." value={draft.bodyTemplate} onChange={(e) => setDraft({ ...draft, bodyTemplate: e.target.value })} rows={8} className="w-full rounded border border-amber-700/30 bg-black/20 px-2 py-2" />
                <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={draft.isActive} onChange={(e) => setDraft({ ...draft, isActive: e.target.checked })} /> Aktiv</label>
                <div className="flex gap-2">
                  <button data-testid="button-save-macro" disabled={!draft.name || !draft.bodyTemplate} onClick={() => saveM.mutate(draft)} className="rounded bg-amber-500/80 text-black px-3 py-1 text-sm disabled:opacity-40">Lagre</button>
                  <button onClick={() => setDraft(null)} className="rounded border border-amber-700/30 px-3 py-1 text-sm">Avbryt</button>
                </div>
              </div>
            </Card>
          ) : (
            <Card title="Tips"><div className="text-sm text-amber-200/60">Variabler i {`{{krøllparentes}}`} byttes ut når makroen settes inn på en sak. Tilgjengelig: contactName, contactEmail, ticketNumber, subject.</div></Card>
          )}
        </div>
      </div>
    </NerveShell>
  );
}
