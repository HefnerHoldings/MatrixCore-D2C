import { useCallback, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, LineChart, ACCENTS, useNerveNavSelect } from "./_shell";
import { MedlemDetaljDrawerOverlay, MedlemRecord } from "./MedlemDetaljDrawer";
import { useOverlayParam } from "./useOverlayParam";
import {
  useCustomerStats, useCustomers, useMonthlyRevenue,
  useLoyaltyPrograms, useLoyaltyRewards, adminModulesApi,
  customerName, customerInitials, formatNok, formatRelative,
  type CustomerRow, type LoyaltyProgramRow, type LoyaltyRewardRow,
} from "@/hooks/useAdminApi";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("loyal");

type NivaaKey = "Bronze" | "Silver" | "Gold" | "VIP";

const nivaPill: Record<NivaaKey, string> = {
  Bronze: "bg-amber-100 text-amber-800",
  Silver: "bg-slate-200 text-slate-700",
  Gold:   "bg-yellow-100 text-yellow-700",
  VIP:    "bg-violet-100 text-violet-700",
};

function StateNote({ children, testId, tone = "info" }: { children: React.ReactNode; testId: string; tone?: "info" | "warn" }) {
  const cls = tone === "warn"
    ? "bg-amber-50 border-amber-200 text-amber-800"
    : "bg-slate-50 border-slate-100 text-slate-500";
  return <div className={`text-[12px] px-3 py-2 border rounded ${cls}`} data-testid={testId}>{children}</div>;
}

function nivaForCustomer(c: CustomerRow): { niva: NivaaKey; nesteNiva: NivaaKey | "—"; progress: number; poeng: number } {
  const ltv = Number(c.totalRevenue || 0);
  if (ltv >= 50000 || c.rfmSegment === "champions") {
    return { niva: "VIP", nesteNiva: "—", progress: 100, poeng: Math.round(ltv / 10) };
  }
  if (ltv >= 25000 || c.rfmSegment === "loyal") {
    return { niva: "Gold", nesteNiva: "VIP", progress: Math.min(99, Math.round((ltv / 50000) * 100)), poeng: Math.round(ltv / 10) };
  }
  if (ltv >= 10000) {
    return { niva: "Silver", nesteNiva: "Gold", progress: Math.min(99, Math.round((ltv / 25000) * 100)), poeng: Math.round(ltv / 10) };
  }
  return { niva: "Bronze", nesteNiva: "Silver", progress: Math.min(99, Math.round((ltv / 10000) * 100)), poeng: Math.round(ltv / 10) };
}

const slugifyMedlem = (n: string) => n.replace(/\s+/g, "-").toLowerCase();

function NyttProgramDrawer({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [pointsPerNok, setPointsPerNok] = useState(10);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex" data-testid="overlay-program-drawer">
      <div className="flex-1 bg-black/40" onClick={onClose} />
      <div className="w-[420px] bg-white shadow-2xl p-6 overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold">Nytt lojalitetsprogram</h2>
          <button onClick={onClose} className="text-slate-500" data-testid="btn-close-drawer">✕</button>
        </div>
        <div className="space-y-4">
          <div>
            <label className="text-[11px] tracking-wider uppercase text-slate-500">Navn</label>
            <input value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2" data-testid="input-program-name" />
          </div>
          <div>
            <label className="text-[11px] tracking-wider uppercase text-slate-500">Beskrivelse</label>
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 min-h-[80px]" data-testid="input-program-desc" />
          </div>
          <div>
            <label className="text-[11px] tracking-wider uppercase text-slate-500">Poeng per NOK</label>
            <input type="number" value={pointsPerNok} onChange={(e) => setPointsPerNok(parseInt(e.target.value) || 0)} className="mt-1 w-32 text-sm border border-slate-200 rounded-md px-3 py-2 tabular-nums" data-testid="input-program-points" />
          </div>
          {error && <div className="text-[12px] text-rose-600">{error}</div>}
          <div className="flex justify-end gap-2 pt-4 border-t">
            <button onClick={onClose} className="text-sm border border-slate-200 rounded-md px-3 py-1.5">Avbryt</button>
            <button
              disabled={!name.trim() || saving}
              onClick={async () => {
                setSaving(true); setError(null);
                try {
                  await adminModulesApi.createLoyaltyProgram({ name: name.trim(), description: description || null, pointsPerNok, isActive: true });
                  onSaved(); onClose();
                  setName(""); setDescription(""); setPointsPerNok(10);
                } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setSaving(false); }
              }}
              className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5 disabled:opacity-50`}
              data-testid="btn-save-program"
            >{saving ? "Lagrer…" : "Opprett program"}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function NyBelonningDrawer({ open, onClose, onSaved, programId }: { open: boolean; onClose: () => void; onSaved: () => void; programId: string | null }) {
  const [name, setName] = useState("");
  const [pointsCost, setPointsCost] = useState(200);
  const [valueText, setValueText] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex" data-testid="overlay-reward-drawer">
      <div className="flex-1 bg-black/40" onClick={onClose} />
      <div className="w-[420px] bg-white shadow-2xl p-6 overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold">Ny belønning</h2>
          <button onClick={onClose} className="text-slate-500" data-testid="btn-close-reward-drawer">✕</button>
        </div>
        {!programId && <StateNote tone="warn" testId="state-no-program">Opprett et program først.</StateNote>}
        {programId && (
          <div className="space-y-4">
            <div>
              <label className="text-[11px] tracking-wider uppercase text-slate-500">Navn</label>
              <input value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2" data-testid="input-reward-name" />
            </div>
            <div>
              <label className="text-[11px] tracking-wider uppercase text-slate-500">Poeng-kost</label>
              <input type="number" value={pointsCost} onChange={(e) => setPointsCost(parseInt(e.target.value) || 0)} className="mt-1 w-32 text-sm border border-slate-200 rounded-md px-3 py-2 tabular-nums" data-testid="input-reward-cost" />
            </div>
            <div>
              <label className="text-[11px] tracking-wider uppercase text-slate-500">Verdi (tekst, valgfri)</label>
              <input value={valueText} onChange={(e) => setValueText(e.target.value)} placeholder="kr 100, gratis frakt …" className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2" data-testid="input-reward-value" />
            </div>
            {error && <div className="text-[12px] text-rose-600">{error}</div>}
            <div className="flex justify-end gap-2 pt-4 border-t">
              <button onClick={onClose} className="text-sm border border-slate-200 rounded-md px-3 py-1.5">Avbryt</button>
              <button
                disabled={!name.trim() || saving}
                onClick={async () => {
                  setSaving(true); setError(null);
                  try {
                    await adminModulesApi.createLoyaltyReward({ programId, name: name.trim(), kind: "coupon", pointsCost, valueText: valueText || null, isActive: true });
                    onSaved(); onClose();
                    setName(""); setValueText(""); setPointsCost(200);
                  } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setSaving(false); }
                }}
                className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5 disabled:opacity-50`}
                data-testid="btn-save-reward"
              >{saving ? "Lagrer…" : "Opprett belønning"}</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function Lojalitetsprogram() {
  const qc = useQueryClient();
  const statsQ = useCustomerStats();
  const customersQ = useCustomers({ limit: 10 });
  const revenueQ = useMonthlyRevenue(12);
  const programsQ = useLoyaltyPrograms({ page: 1 });
  const programs = programsQ.data?.rows ?? [];
  const activeProgramId = programs[0]?.id ?? null;
  const rewardsQ = useLoyaltyRewards(activeProgramId ?? undefined);
  const rewards = rewardsQ.data?.rows ?? [];

  const [openProgramDrawer, setOpenProgramDrawer] = useState(false);
  const [openRewardDrawer, setOpenRewardDrawer] = useState(false);

  const stats = statsQ.data;
  const allCustomers = customersQ.data || [];
  const revenue = revenueQ.data;

  const totalActive = stats ? stats.total - stats.blocked : 0;

  const nivaaer = useMemo(() => {
    const champions = stats?.champions ?? 0;
    const loyal = stats?.loyal ?? 0;
    const atRisk = stats?.atRisk ?? 0;
    const restBronze = Math.max(0, totalActive - champions - loyal - atRisk);
    const total = totalActive || 1;
    return [
      { key: "Bronze" as NivaaKey, range: "Aktive ikke-segmentert",  rabatt: "5%",  ekstra: "Velkomst-pakke",     medlemmer: restBronze, bg: "bg-amber-100",  ring: "ring-amber-300",  fg: "text-amber-800",  pct: Math.round((restBronze / total) * 100) },
      { key: "Silver" as NivaaKey, range: "RFM at_risk",             rabatt: "10%", ekstra: "Bursdag-bonus",       medlemmer: atRisk,    bg: "bg-slate-200",  ring: "ring-slate-400",  fg: "text-slate-700",  pct: Math.round((atRisk / total) * 100) },
      { key: "Gold"   as NivaaKey, range: "RFM loyal",               rabatt: "15%", ekstra: "Gratis frakt",        medlemmer: loyal,     bg: "bg-yellow-100", ring: "ring-yellow-400", fg: "text-yellow-700", pct: Math.round((loyal / total) * 100) },
      { key: "VIP"    as NivaaKey, range: "RFM champions",           rabatt: "20%", ekstra: "Tidlig-tilgang + invitasjon", medlemmer: champions, bg: "bg-violet-100", ring: "ring-violet-400", fg: "text-violet-700", pct: Math.round((champions / total) * 100) },
    ];
  }, [stats, totalActive]);

  const topp = useMemo(() => allCustomers.slice(0, 8), [allCustomers]);

  const buildMedlem = useCallback((c: CustomerRow): MedlemRecord => {
    const niv = nivaForCustomer(c);
    return {
      id: c.id, navn: customerName(c), initialer: customerInitials(c),
      niva: niv.niva, poeng: niv.poeng,
      livstid: `kr ${formatNok(Number(c.totalRevenue || 0))}`,
      siste: formatRelative(c.lastOrderAt),
      progress: niv.progress, nesteNiva: niv.nesteNiva,
    };
  }, []);

  const resolveMedlem = useCallback((id: string): MedlemRecord | null => {
    const c = allCustomers.find((x) => x.id === id);
    return c ? buildMedlem(c) : null;
  }, [allCustomers, buildMedlem]);

  const [valgtMedlem, setValgtMedlem] = useOverlayParam<MedlemRecord>("medlem", resolveMedlem);
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");

  const refreshAll = () => {
    qc.invalidateQueries({ queryKey: ["/api/admin/loyalty/programs"] });
    qc.invalidateQueries({ queryKey: ["/api/admin/loyalty/rewards"] });
  };

  const deleteReward = async (r: LoyaltyRewardRow) => {
    if (!confirm(`Slette belønningen «${r.name}»?`)) return;
    await adminModulesApi.deleteLoyaltyReward(r.id);
    refreshAll();
  };
  const deleteProgram = async (p: LoyaltyProgramRow) => {
    if (!confirm(`Slette programmet «${p.name}» og alle belønningene?`)) return;
    await adminModulesApi.deleteLoyaltyProgram(p.id);
    refreshAll();
  };

  return (
    <>
    <NerveShell
      activeHub="nettbutikk" brand="Royal Tan" productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Lojalitetsprogram"]}
      pageTitle="Lojalitetsprogram"
      pageSubtitle="Royal Tan Club — poeng, nivåer og medlems-fordeler"
      nav={nav} accent={accent}
      headerActions={
        <>
          <button onClick={() => setOpenProgramDrawer(true)} className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-nytt-program">+ Nytt program</button>
          <button onClick={() => setOpenRewardDrawer(true)} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-ny-belonning">+ Ny belønning</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">Royal Tan Club</div>
        <div className="text-sm text-slate-500 mt-0.5">
          {stats ? `${totalActive} aktive medlemmer · ${stats.champions} VIP · ${stats.loyal} Gull` : "Henter kunde-statistikk…"}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="AKTIVE MEDLEMMER" value={stats ? String(totalActive) : "—"} sub="alle aktive kunder" delta={stats ? `${stats.blocked} blokkert` : "—"} deltaTone="up" icon="◉" />
        <KpiCard accent={accent} label="VIP (CHAMPIONS)"  value={stats ? String(stats.champions) : "—"} sub="høyeste RFM-segment" delta={stats && totalActive > 0 ? `${Math.round((stats.champions / totalActive) * 100)} %` : "—"} deltaTone="up" icon="★" />
        <KpiCard accent={accent} label="GULL (LOYAL)"     value={stats ? String(stats.loyal) : "—"} sub="loyal-segment" delta={stats && totalActive > 0 ? `${Math.round((stats.loyal / totalActive) * 100)} %` : "—"} deltaTone="up" icon="✓" />
        <KpiCard accent={accent} label="SØLV (AT_RISK)"   value={stats ? String(stats.atRisk) : "—"} sub="trenger oppmerksomhet" delta={stats && totalActive > 0 ? `${Math.round((stats.atRisk / totalActive) * 100)} %` : "—"} deltaTone="down" icon="◈" />
      </div>

      <AiInsightRow
        items={[
          { tone: "advarsel", label: "WIN-BACK",
            text: stats ? `${stats.atRisk} kunder i at_risk — vurder eksklusiv kampanje` : "Henter…",
            sub: "Send «Vi savner deg»-flow med 10 % rabatt.",
            onClick: goto("kunder"), testId: "ai-loyal-0" },
          { tone: "mulighet", label: "VIP-PILOT",
            text: stats ? `${stats.champions} champions kan testes som VIP-pilot` : "Henter…",
            sub: "Tidlig tilgang + ambassadør-program for høyest verdi-skapere.",
            onClick: goto("kunder"), testId: "ai-loyal-1" },
          { tone: "mulighet", label: "PROGRAMMER",
            text: programsQ.isSuccess ? `${programs.length} aktive programmer · ${rewards.length} belønninger` : "Henter…",
            sub: "Opprett flere programmer for ulike fronter.", onClick: () => setOpenProgramDrawer(true), testId: "ai-loyal-2" },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card title="Nivåer (RFM-mapping)" subtitle={stats ? `${totalActive} aktive` : "—"} className="col-span-4">
          {statsQ.isLoading && <StateNote testId="state-niva-loading">Henter…</StateNote>}
          {statsQ.isError && <StateNote testId="state-niva-error" tone="warn">Feil: {(statsQ.error as Error).message}</StateNote>}
          {stats && (
            <ul className="space-y-3">
              {nivaaer.map((n) => (
                <li key={n.key} className={`rounded-md border border-slate-200 p-3 ${n.bg}/40`} data-testid={`niva-${n.key.toLowerCase()}`}>
                  <div className="flex items-center justify-between mb-1">
                    <div className="flex items-center gap-2">
                      <span className={`text-[10px] font-bold tracking-wider px-2 py-0.5 rounded ${n.bg} ${n.fg}`}>{n.key.toUpperCase()}</span>
                      <span className="text-[11px] text-slate-500">{n.range}</span>
                    </div>
                    <span className="text-[12px] font-semibold tabular-nums text-slate-700">{n.medlemmer.toLocaleString("nb-NO")}</span>
                  </div>
                  <div className="text-[12px] text-slate-700"><span className="font-semibold">{n.rabatt} rabatt</span><span className="text-slate-500"> · {n.ekstra}</span></div>
                  <div className="mt-2 h-1 bg-white/70 rounded-full overflow-hidden"><div className={`h-full ${n.fg} bg-current`} style={{ width: `${n.pct}%`, opacity: 0.6 }} /></div>
                  <div className="text-[10px] text-slate-500 mt-1">{n.pct}% av medlemsbasen</div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Topp-medlemmer" subtitle="Sortert etter livstidsverdi" className="col-span-8">
          {customersQ.isLoading && <StateNote testId="state-cust-loading">Henter kunder…</StateNote>}
          {customersQ.isError && <StateNote testId="state-cust-error" tone="warn">Feil: {(customersQ.error as Error).message}</StateNote>}
          {customersQ.isSuccess && topp.length === 0 && <StateNote testId="state-cust-empty">Ingen kunder.</StateNote>}
          {topp.length > 0 && (
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr><th className="text-left py-2">Medlem</th><th className="text-left">Nivå</th><th className="text-right">Poeng (est)</th><th className="text-right">Livstid</th><th className="text-right">Sist</th><th className="text-left pl-4">Til neste nivå</th><th className="text-right">Handling</th></tr>
              </thead>
              <tbody>
                {topp.map((c) => {
                  const m = buildMedlem(c);
                  const slug = slugifyMedlem(m.navn);
                  const activate = () => setValgtMedlem(m, m.id);
                  return (
                    <tr key={c.id} className="border-b border-slate-50 last:border-0 cursor-pointer hover:bg-slate-50 focus:outline-none focus:bg-slate-100 transition"
                      onClick={activate} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); activate(); } }}
                      role="button" tabIndex={0} aria-label={`Åpne medlems-detaljer for ${m.navn}`} data-testid={`row-medlem-${slug}`}>
                      <td className="py-2.5"><div className="flex items-center gap-2"><div className={`w-7 h-7 rounded-full ${accent.bg} text-white text-[10px] grid place-items-center font-semibold`}>{m.initialer}</div><span className="font-medium text-slate-800">{m.navn}</span></div></td>
                      <td><span className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${nivaPill[m.niva]}`}>{m.niva}</span></td>
                      <td className="text-right font-semibold tabular-nums">{m.poeng.toLocaleString("nb-NO")}</td>
                      <td className="text-right tabular-nums text-slate-700">{m.livstid}</td>
                      <td className="text-right text-slate-500 text-[12px]">{m.siste}</td>
                      <td className="pl-4"><div className="flex items-center gap-2 max-w-[160px]"><div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden"><div className={`h-full ${accent.bg}`} style={{ width: `${m.progress}%` }} /></div><span className="text-[11px] tabular-nums text-slate-500">{m.nesteNiva === "—" ? "Topp" : `${m.progress}% → ${m.nesteNiva}`}</span></div></td>
                      <td className="text-right"><button onClick={(e) => { e.stopPropagation(); activate(); }} className={`text-[11px] ${accent.text} font-medium hover:underline`} data-testid={`btn-tilbud-${slug}`}>Vis →</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>
      </div>

      <div className="grid grid-cols-12 gap-4">
        <Card title="Lojalitets-programmer" subtitle={programsQ.isSuccess ? `${programs.length} programmer` : "—"} className="col-span-7"
          action={<button onClick={() => setOpenProgramDrawer(true)} className={`text-[11px] ${accent.text} font-medium`} data-testid="btn-add-program-card">+ Nytt program</button>}>
          {programsQ.isLoading && <StateNote testId="state-prog-loading">Henter programmer…</StateNote>}
          {programsQ.isError && <StateNote testId="state-prog-error" tone="warn">Feil: {(programsQ.error as Error).message}</StateNote>}
          {programsQ.isSuccess && programs.length === 0 && (
            <div className="py-10 text-center" data-testid="empty-programs">
              <div className="text-sm text-slate-700 font-medium">Ingen programmer ennå.</div>
              <div className="text-[12px] text-slate-500 mt-1 mb-3">Opprett ditt første lojalitetsprogram for å begynne å belønne kundene.</div>
              <button onClick={() => setOpenProgramDrawer(true)} className={`text-sm ${accent.bg} text-white rounded-md px-4 py-2`} data-testid="btn-empty-create-program">Opprett din første lojalitetsprogram</button>
            </div>
          )}
          {programs.length > 0 && (
            <ul className="divide-y divide-slate-100">
              {programs.map((p) => (
                <li key={p.id} className="py-3 first:pt-0 last:pb-0 flex items-center gap-3" data-testid={`row-program-${p.id}`}>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-slate-800">{p.name}</div>
                    <div className="text-[11px] text-slate-500">{p.pointsPerNok} poeng per NOK · {p.isActive ? "Aktivt" : "Pauset"}</div>
                  </div>
                  <button onClick={() => deleteProgram(p)} className="text-[11px] text-rose-600 hover:underline" data-testid={`btn-delete-program-${p.id}`}>Slett</button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Belønnings-katalog" subtitle={activeProgramId ? `For ${programs[0]?.name}` : "Velg program"} className="col-span-5"
          action={<button disabled={!activeProgramId} onClick={() => setOpenRewardDrawer(true)} className={`text-[11px] ${accent.text} font-medium disabled:opacity-50`} data-testid="btn-add-reward-card">+ Ny belønning</button>}>
          {!activeProgramId && <StateNote testId="state-rew-noprog">Opprett et program først for å legge til belønninger.</StateNote>}
          {activeProgramId && rewardsQ.isLoading && <StateNote testId="state-rew-loading">Henter belønninger…</StateNote>}
          {activeProgramId && rewardsQ.isSuccess && rewards.length === 0 && (
            <div className="py-8 text-center" data-testid="empty-rewards">
              <div className="text-[12px] text-slate-500 mb-3">Ingen belønninger ennå.</div>
              <button onClick={() => setOpenRewardDrawer(true)} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-empty-create-reward">Opprett din første belønning</button>
            </div>
          )}
          {rewards.length > 0 && (
            <ul className="divide-y divide-slate-100">
              {rewards.map((r) => (
                <li key={r.id} className="py-3 flex items-center gap-3 first:pt-0 last:pb-0" data-testid={`row-belonning-${r.id}`}>
                  <div className={`w-9 h-9 rounded-md ${accent.soft} ${accent.text} grid place-items-center text-sm shrink-0`}>★</div>
                  <div className="flex-1 min-w-0">
                    <div className="text-[13px] font-medium text-slate-800">{r.name}</div>
                    <div className="text-[11px] text-slate-500">{r.pointsCost === 0 ? "Auto-tildeles" : `${r.pointsCost} pt`}{r.valueText ? ` · ${r.valueText}` : ""}</div>
                  </div>
                  <button onClick={() => deleteReward(r)} className="text-[11px] text-rose-600 hover:underline" data-testid={`btn-delete-reward-${r.id}`}>Slett</button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card title="Omsetnings-trend som proxy for poeng-aktivitet" subtitle="Siste 12 mnd (kNOK)" className="col-span-12">
        {revenueQ.isLoading && <StateNote testId="state-rev-loading">Henter omsetning…</StateNote>}
        {revenueQ.isError && <StateNote testId="state-rev-error" tone="warn">Feil: {(revenueQ.error as Error).message}</StateNote>}
        {revenue && <LineChart series={revenue.current.map((v) => Math.round(v / 1000))} color={accent.hex} labels={revenue.labels.map((l) => l.slice(0, 3))} />}
      </Card>
    </NerveShell>
    {valgtMedlem && <MedlemDetaljDrawerOverlay record={valgtMedlem} onClose={() => setValgtMedlem(null)} />}
    <NyttProgramDrawer open={openProgramDrawer} onClose={() => setOpenProgramDrawer(false)} onSaved={refreshAll} />
    <NyBelonningDrawer open={openRewardDrawer} onClose={() => setOpenRewardDrawer(false)} onSaved={refreshAll} programId={activeProgramId} />
    </>
  );
}
