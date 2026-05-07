// Task #449 — Admin-kø for GDPR-saker (DSAR).
// MatrixCore → GDPR-saker. Lister export- og delete-saker, viser SLA-
// nedtelling (30 dager), og lar admin behandle dem (eksporter / slett /
// avvis / notat).

import { useMemo, useState } from "react";
import { HubTabs, ORG_HUB_TABS } from "./HubTabs";
import { useQuery, useMutation } from "@tanstack/react-query";
import { NerveShell, matrixcoreNav, KpiCard, Card, StatusPill, ACCENTS, useNerveNavSelect } from "./_shell";
import { queryClient } from "@/lib/queryClient";
import { fetchJson } from "@/hooks/useAdminApi";
import { AdminEmptyState } from "./_states";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "react-i18next";

const accent = ACCENTS.violet;
const nav = matrixcoreNav("gdpr");

interface DsarRow {
  dsar: {
    id: string;
    customerId: string | null;
    email: string | null;
    phone: string | null;
    frontId: string | null;
    kind: "export" | "delete";
    status: "pending" | "in_progress" | "completed" | "cancelled" | "rejected";
    requestedAt: string;
    completedAt: string | null;
    slaDeadline: string;
    scheduledDeleteAt: string | null;
    exportDocumentId: string | null;
    adminNote: string | null;
    rejectReason: string | null;
    processedBy: string | null;
  };
  customer: { id: string; firstName: string | null; lastName: string | null; email: string | null; phone: string } | null;
}

const statusLabel: Record<string, string> = {
  pending: "Mottatt",
  in_progress: "Under arbeid",
  completed: "Ferdig",
  cancelled: t("gdprSaker:trukketTilbake"),
  rejected: "Avvist",
};

const statusTone: Record<string, "info" | "warn" | "ok" | "neutral" | "crit"> = {
  pending: "warn",
  in_progress: "info",
  completed: "ok",
  cancelled: "neutral",
  rejected: "crit",
};

function daysLeft(deadline: string): number {
  return Math.ceil((new Date(deadline).getTime() - Date.now()) / 86400000);
}

function StateNote({ children, testId, tone = "info" }: { children: React.ReactNode; testId: string; tone?: "info" | "warn" }) {
  const cls = tone === "warn"
    ? "bg-amber-50 border-amber-200 text-amber-800"
    : "bg-slate-50 border-slate-100 text-slate-500";
  return <div className={`text-[12px] px-3 py-2 border rounded ${cls}`} data-testid={testId}>{children}</div>;
}

export default function GdprSaker() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const onNavSelect = useNerveNavSelect();
  void onNavSelect;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [adminNote, setAdminNote] = useState("");
  const [rejectReason, setRejectReason] = useState("");

  const listQ = useQuery<{ requests: DsarRow[] }>({
    queryKey: ["/api/admin/dsar"],
    queryFn: () => fetchJson<{ requests: DsarRow[] }>("/api/admin/dsar"),
  });

  const requests = listQ.data?.requests ?? [];
  const pending = requests.filter((r) => r.dsar.status === "pending" || r.dsar.status === "in_progress");
  const completed = requests.filter((r) => r.dsar.status === "completed");
  const exports = requests.filter((r) => r.dsar.kind === "export");
  const deletes = requests.filter((r) => r.dsar.kind === "delete");
  const overdue = pending.filter((r) => daysLeft(r.dsar.slaDeadline) <= 0);

  const selected = useMemo(() => requests.find((r) => r.dsar.id === selectedId) ?? null, [requests, selectedId]);

  const actionMut = useMutation({
    mutationFn: async (vars: { id: string; action: "process_export" | "process_delete" | "reject" | "note"; rejectReason?: string; adminNote?: string }) => {
      const res = await fetch(`/api/admin/dsar/${vars.id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: vars.action,
          adminNote: vars.adminNote,
          rejectReason: vars.rejectReason,
          processedBy: "admin",
        }),
      });
      if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/dsar"] });
      toast({ title: "Lagret" });
      setAdminNote("");
      setRejectReason("");
    },
    onError: (err: Error) => toast({ title: "Feilet", description: err.message, variant: "destructive" }),
  });

  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["MatrixCore", "GDPR-saker"]}
      pageTitle={t("gdpr.cases.title")}
      pageSubtitle={t("gdpr.cases.subtitle")}
      nav={nav}
      accent={accent}
    >
      <HubTabs activeId="gdpr" tabs={ORG_HUB_TABS} />
      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="UBEHANDLEDE" value={String(pending.length)} sub={t("gdprSaker:venterPaaBehandling")} delta={t("gdprSaker:requestsLengthTotalt", { count: requests.length })} deltaTone="neutral" icon="⏳" />
        <KpiCard accent={accent} label="OVER SLA" value={String(overdue.length)} sub="30-dagers frist passert" delta={overdue.length > 0 ? "kritisk" : "ok"} deltaTone={overdue.length > 0 ? "down" : "up"} icon="!" />
        <KpiCard accent={accent} label="EKSPORTER" value={String(exports.length)} sub="ned-lasting av data" delta={`${exports.filter((r) => r.dsar.status === "completed").length} ferdig`} deltaTone="neutral" icon="↓" />
        <KpiCard accent={accent} label="SLETTINGER" value={String(deletes.length)} sub="anonymisering" delta={`${deletes.filter((r) => r.dsar.status === "completed").length} ferdig`} deltaTone="neutral" icon="✕" />
      </div>

      <Card title="Aktive saker" subtitle={t("gdprSaker:pendinglengthVenterSortertEldsteFoerst", { pendinglength: pending.length })}>
        {listQ.isLoading && <StateNote testId="state-dsar-loading">Henter saker…</StateNote>}
        {listQ.isError && <StateNote testId="state-dsar-error" tone="warn">Feil: {(listQ.error as Error).message}</StateNote>}
        {listQ.isSuccess && requests.length === 0 && <AdminEmptyState />}
        {requests.length > 0 && (
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">Mottatt</th>
                <th className="text-left">Kunde</th>
                <th className="text-left">Type</th>
                <th className="text-left">Status</th>
                <th className="text-left">SLA</th>
                <th className="text-right">Handling</th>
              </tr>
            </thead>
            <tbody>
              {requests.map(({ dsar: d, customer: c }) => {
                const navn = c ? `${c.firstName ?? ""} ${c.lastName ?? ""}`.trim() || c.email || c.phone : (d.email ?? d.phone ?? "—");
                const left = daysLeft(d.slaDeadline);
                return (
                  <tr key={d.id} className="border-b border-slate-50 last:border-0" data-testid={`row-dsar-${d.id}`}>
                    <td className="py-2.5 text-[11px] text-slate-500" data-testid={`text-dsar-requested-${d.id}`}>{new Date(d.requestedAt).toLocaleDateString("nb-NO")}</td>
                    <td className="text-slate-800 text-[13px]" data-testid={`text-dsar-customer-${d.id}`}>{navn}</td>
                    <td><StatusPill tone={d.kind === "delete" ? "crit" : "info"}>{d.kind === "delete" ? t("gdprSaker:slett") : "Eksporter"}</StatusPill></td>
                    <td><StatusPill tone={statusTone[d.status] ?? "neutral"}>{statusLabel[d.status] ?? d.status}</StatusPill></td>
                    <td className="text-[12px]" data-testid={`text-dsar-sla-${d.id}`}>
                      {d.status === "completed" || d.status === "cancelled" || d.status === "rejected"
                        ? <span className="text-slate-400">—</span>
                        : left <= 0
                          ? <span className="text-red-600 font-medium">{Math.abs(left)} dager over</span>
                          : left <= 7
                            ? <span className="text-amber-600 font-medium">{left} dager igjen</span>
                            : <span className="text-slate-600">{left} dager igjen</span>}
                    </td>
                    <td className="text-right">
                      <button className={`text-[11px] ${accent.text} font-medium hover:underline`} onClick={() => { setSelectedId(d.id); setAdminNote(d.adminNote ?? ""); setRejectReason(d.rejectReason ?? ""); }} data-testid={`btn-open-dsar-${d.id}`}>{t("gdprSaker:aapne")}</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>

      {selected && (
        <Card title={`Sak ${selected.dsar.id.slice(0, 8)} — ${selected.dsar.kind === "delete" ? "Sletting" : "Eksport"}`} subtitle={`Status: ${statusLabel[selected.dsar.status] ?? selected.dsar.status}`}>
          <div className="grid grid-cols-2 gap-4 text-sm">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-500">Kunde</div>
              <div className="text-slate-800" data-testid="text-detail-customer">{selected.customer ? `${selected.customer.firstName ?? ""} ${selected.customer.lastName ?? ""}`.trim() || selected.customer.email : (selected.dsar.email ?? "—")}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-500">Kontakt</div>
              <div className="text-slate-700">{selected.dsar.email ?? "—"} · {selected.dsar.phone ?? "—"}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-500">Mottatt</div>
              <div className="text-slate-700">{new Date(selected.dsar.requestedAt).toLocaleString("nb-NO")}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-500">Frist (30 dager)</div>
              <div className="text-slate-700" data-testid="text-detail-sla">{new Date(selected.dsar.slaDeadline).toLocaleDateString("nb-NO")}</div>
            </div>
            {selected.dsar.processedBy && (
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-500">Behandlet av</div>
                <div className="text-slate-700">{selected.dsar.processedBy}</div>
              </div>
            )}
            {selected.dsar.completedAt && (
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-500">Ferdigstilt</div>
                <div className="text-slate-700">{new Date(selected.dsar.completedAt).toLocaleString("nb-NO")}</div>
              </div>
            )}
          </div>

          <div className="mt-4 space-y-3">
            <div>
              <Label htmlFor="admin-note" className="text-xs">Admin-notat</Label>
              <Textarea id="admin-note" rows={3} value={adminNote} onChange={(e) => setAdminNote(e.target.value)} className="mt-1" data-testid="input-admin-note" />
            </div>
            {(selected.dsar.status === "pending" || selected.dsar.status === "in_progress") && (
              <div>
                <Label htmlFor="reject-reason" className="text-xs">Avvis-grunn (valgfritt)</Label>
                <Textarea id="reject-reason" rows={2} value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} className="mt-1" data-testid="input-reject-reason" />
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              {(selected.dsar.status === "pending" || selected.dsar.status === "in_progress") && (
                <>
                  {selected.dsar.kind === "export" && (
                    <Button onClick={() => actionMut.mutate({ id: selected.dsar.id, action: "process_export", adminNote })} disabled={actionMut.isPending} className="bg-emerald-600 hover:bg-emerald-700 text-white" data-testid="btn-process-export">
                      Generer eksport →
                    </Button>
                  )}
                  {selected.dsar.kind === "delete" && (
                    <Button onClick={() => { if (confirm("Er du sikker? Dette anonymiserer kunden permanent.")) actionMut.mutate({ id: selected.dsar.id, action: "process_delete", adminNote }); }} disabled={actionMut.isPending} className="bg-red-600 hover:bg-red-700 text-white" data-testid="btn-process-delete">
                      Anonymiser kunde →
                    </Button>
                  )}
                  <Button variant="outline" onClick={() => actionMut.mutate({ id: selected.dsar.id, action: "reject", rejectReason: rejectReason || "Ikke spesifisert", adminNote })} disabled={actionMut.isPending} data-testid="btn-reject">
                    Avvis
                  </Button>
                </>
              )}
              <Button variant="outline" onClick={() => actionMut.mutate({ id: selected.dsar.id, action: "note", adminNote })} disabled={actionMut.isPending} data-testid="btn-save-note">
                {t("gdprSaker:lagreNotat")}
              </Button>
              <Button variant="ghost" onClick={() => setSelectedId(null)} data-testid="btn-close-detail">
                Lukk
              </Button>
            </div>
            {selected.dsar.exportDocumentId && (
              <div className="text-[12px] text-slate-500" data-testid="text-export-link">
                Eksport tilgjengelig for kunden via Min side → Mine data.
              </div>
            )}
          </div>
        </Card>
      )}
    </NerveShell>
  );
}
