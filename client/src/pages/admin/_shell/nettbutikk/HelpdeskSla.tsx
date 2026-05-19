// Task #2445 — Helpdesk: SLA-policy-redaktør.
import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, NerveShell, Card, nettbutikkNav } from "../shared/_shell";
import { fetchJson } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";

const accent = ACCENTS.amber;
const PRIORITIES = ["low","normal","high","urgent"] as const;

interface Targets { firstResponseMin: number; resolutionMin: number }
interface Policy {
  id: string;
  name: string;
  isDefault: boolean;
  pauseOutsideBusinessHours: boolean;
  targets: Record<string, Targets>;
}

export default function HelpdeskSla() {
  const qc = useQueryClient();
  const slaQ = useQuery({
    queryKey: ["/api/admin/helpdesk/sla"],
    queryFn: () => fetchJson<{ policies: Policy[]; defaultTargets: Record<string, Targets> }>("/api/admin/helpdesk/sla"),
  });
  const [draft, setDraft] = useState<Policy | null>(null);

  useEffect(() => {
    if (!draft && slaQ.data?.policies?.[0]) setDraft(JSON.parse(JSON.stringify(slaQ.data.policies[0])));
  }, [slaQ.data, draft]);

  const saveM = useMutation({
    mutationFn: async (p: Policy) => apiRequest("PUT", `/api/admin/helpdesk/sla/${p.id}`, {
      name: p.name, isDefault: p.isDefault, pauseOutsideBusinessHours: p.pauseOutsideBusinessHours, targets: p.targets,
    }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/helpdesk/sla"] }),
  });

  return (
    <NerveShell
      brand="matrixCORE"
      productName="Kundeservice"
      pageCrumbs={["Nettbutikk","Kundeservice","SLA"]}
      pageTitle="SLA-policy"
      pageSubtitle="Tid til første-svar og oppløsning per prioritet. Når 'pause utenfor åpningstid' er på, teller ikke klokken når kontoret er stengt."
      nav={nettbutikkNav("helpdesk-sla")}
      accent={accent}
      activeHub="nettbutikk"
    >
      <div className="grid grid-cols-12 gap-4">
        <div className="col-span-12 lg:col-span-4">
          <Card title="Policyer">
            <ul className="text-sm divide-y divide-amber-700/10">
              {(slaQ.data?.policies ?? []).map((p) => (
                <li key={p.id} className={`p-2 cursor-pointer ${draft?.id === p.id ? "bg-amber-500/10" : ""}`} data-testid={`policy-${p.id}`} onClick={() => setDraft(JSON.parse(JSON.stringify(p)))}>
                  <div className="font-medium">{p.name}</div>
                  <div className="text-xs text-amber-200/60">{p.isDefault ? "Standard" : "Tilleggspolicy"}</div>
                </li>
              ))}
            </ul>
          </Card>
        </div>
        <div className="col-span-12 lg:col-span-8">
          {draft ? (
            <Card title={`Rediger: ${draft.name}`}>
              <div className="space-y-3 text-sm">
                <input data-testid="input-name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className="w-full rounded border border-amber-700/30 bg-black/20 px-2 py-1" />
                <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={draft.isDefault} onChange={(e) => setDraft({ ...draft, isDefault: e.target.checked })} /> Standard policy</label>
                <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={draft.pauseOutsideBusinessHours} onChange={(e) => setDraft({ ...draft, pauseOutsideBusinessHours: e.target.checked })} /> Pause utenfor åpningstid</label>
                <table className="w-full text-sm">
                  <thead className="text-xs text-amber-200/60 text-left">
                    <tr><th className="py-1">Prioritet</th><th>Første-svar (min)</th><th>Oppløsning (min)</th></tr>
                  </thead>
                  <tbody>
                    {PRIORITIES.map((p) => {
                      const t = draft.targets[p] ?? { firstResponseMin: 60, resolutionMin: 480 };
                      return (
                        <tr key={p} className="border-t border-amber-700/10">
                          <td className="py-1.5 capitalize">{p}</td>
                          <td><input type="number" data-testid={`input-fr-${p}`} value={t.firstResponseMin} onChange={(e) => setDraft({ ...draft, targets: { ...draft.targets, [p]: { ...t, firstResponseMin: Number(e.target.value) } } })} className="w-24 rounded border border-amber-700/30 bg-black/20 px-2 py-1" /></td>
                          <td><input type="number" data-testid={`input-res-${p}`} value={t.resolutionMin} onChange={(e) => setDraft({ ...draft, targets: { ...draft.targets, [p]: { ...t, resolutionMin: Number(e.target.value) } } })} className="w-24 rounded border border-amber-700/30 bg-black/20 px-2 py-1" /></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <button data-testid="button-save-sla" onClick={() => saveM.mutate(draft)} disabled={saveM.isPending} className="rounded bg-amber-500/80 text-black px-3 py-1 text-sm disabled:opacity-40">{saveM.isPending ? "Lagrer…" : "Lagre"}</button>
              </div>
            </Card>
          ) : (
            <Card title="Velg en policy"><div className="text-sm text-amber-200/60">Velg en policy fra listen for å redigere.</div></Card>
          )}
        </div>
      </div>
    </NerveShell>
  );
}
