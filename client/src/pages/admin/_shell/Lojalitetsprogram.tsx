import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, LineChart, ACCENTS, useNerveNavSelect, useEscClose } from "./_shell";
import { MedlemDetaljDrawerOverlay, MedlemRecord } from "./MedlemDetaljDrawer";
import { useOverlayParam } from "./useOverlayParam";
import { useToast } from "@/hooks/use-toast";
import {
  useCustomerStats, useCustomers, useMonthlyRevenue,
  useLoyaltyPrograms, useLoyaltyRewards, adminModulesApi,
  customerName, customerInitials, formatNok, formatOreAsKr, formatRelative,
  type CustomerRow, type LoyaltyProgramRow, type LoyaltyRewardRow,
  type LoyaltyTierConfigRow,
} from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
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

// Felles høyre-side-drawer for begge create-skjemaer.
//
// - Lytter på Escape og låser bakgrunns-scroll via useEscClose (samme oppførsel
//   som de andre overlayene i admin-en).
// - Setter `role="dialog"` + `aria-modal` + `aria-labelledby` slik at
//   skjermlesere kunngjør drawer-en som et modalt vindu.
// - Auto-fokuserer første interaktive felt når drawer-en åpnes; ved Escape
//   eller backdrop-klikk returnerer fokus til triggeren via `returnFocus`.
function DrawerShell({
  titleId,
  title,
  testId,
  closeTestId,
  onClose,
  initialFocusRef,
  children,
}: {
  titleId: string;
  title: string;
  testId: string;
  closeTestId: string;
  onClose: () => void;
  initialFocusRef?: React.RefObject<HTMLElement | null>;
  children: React.ReactNode;
}) {
  useEscClose(onClose);
  useEffect(() => {
    const t = window.setTimeout(() => initialFocusRef?.current?.focus(), 0);
    return () => window.clearTimeout(t);
  }, [initialFocusRef]);
  return (
    <div className="fixed inset-0 z-50 flex" data-testid={testId} role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <div className="flex-1 bg-black/40" onClick={onClose} data-testid={`${testId}-backdrop`} />
      <div className="w-[420px] bg-white shadow-2xl p-6 overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <h2 id={titleId} className="text-lg font-semibold">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-500 hover:text-slate-700 rounded p-1 -m-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
            aria-label="Lukk"
            data-testid={closeTestId}
          >✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

// Tall-felt der tom verdi tillates under skriving men oversettes til 0
// ved lagring. Unngår "stuck at 0"-bug-en der `parseInt(e.target.value)||0`
// nullstiller cursor-en hver gang feltet tømmes.
function useNumberFieldState(initial: number, min = 0): {
  raw: string;
  setRaw: (s: string) => void;
  numeric: number;
  reset: () => void;
} {
  const [raw, setRaw] = useState(String(initial));
  const numeric = useMemo(() => {
    const n = parseInt(raw, 10);
    if (!Number.isFinite(n)) return min;
    return Math.max(min, n);
  }, [raw, min]);
  const reset = useCallback(() => setRaw(String(initial)), [initial]);
  return { raw, setRaw, numeric, reset };
}

function NyttProgramDrawer({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) {
  const { toast } = useToast();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const points = useNumberFieldState(10, 0);
  const nameRef = useRef<HTMLInputElement>(null);

  const reset = useCallback(() => {
    setName("");
    setDescription("");
    points.reset();
  }, [points]);

  // Reset alle felter når drawer-en lukkes så neste åpning starter blank.
  useEffect(() => { if (!open) reset(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [open]);

  // onSaved trigger-ar parent sin refreshAll (invalidate-ar både programs og
  // rewards), så ingen ekstra invalidateQueries her — unngår dobbelt-fetch.
  const createProgram = useMutation({
    mutationFn: (body: { name: string; description: string | null; pointsPerNok: number }) =>
      adminModulesApi.createLoyaltyProgram({ ...body, isActive: true }),
    onSuccess: (saved) => {
      onSaved();
      toast({ title: "Program opprettet", description: saved.name });
      onClose();
    },
    onError: (err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      toast({ title: t("lojalitetsprogram:kunneIkkeOppretteProgram"), description: message, variant: "destructive" });
    },
  });

  if (!open) return null;
  const trimmedName = name.trim();
  const canSave = trimmedName.length > 0 && !createProgram.isPending;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSave) return;
    createProgram.mutate({
      name: trimmedName,
      description: description.trim() || null,
      pointsPerNok: points.numeric,
    });
  };

  return (
    <DrawerShell
      titleId="drawer-program-title"
      title="Nytt lojalitetsprogram"
      testId="overlay-program-drawer"
      closeTestId="btn-close-drawer"
      onClose={onClose}
      initialFocusRef={nameRef}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="program-name" className="text-[11px] tracking-wider uppercase text-slate-500">Navn</label>
          <input
            id="program-name"
            ref={nameRef}
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            maxLength={120}
            className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-blue-500"
            data-testid="input-program-name"
          />
        </div>
        <div>
          <label htmlFor="program-desc" className="text-[11px] tracking-wider uppercase text-slate-500">Beskrivelse</label>
          <textarea
            id="program-desc"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={500}
            className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 min-h-[80px] focus:outline-none focus:ring-1 focus:ring-blue-500"
            data-testid="input-program-desc"
          />
        </div>
        <div>
          <label htmlFor="program-points" className="text-[11px] tracking-wider uppercase text-slate-500">Poeng per NOK</label>
          <input
            id="program-points"
            type="number"
            inputMode="numeric"
            min={0}
            value={points.raw}
            onChange={(e) => points.setRaw(e.target.value)}
            className="mt-1 w-32 text-sm border border-slate-200 rounded-md px-3 py-2 tabular-nums focus:outline-none focus:ring-1 focus:ring-blue-500"
            data-testid="input-program-points"
          />
          <div className="text-[11px] text-slate-500 mt-1">Hvor mange poeng en kunde tjener per krone brukt.</div>
        </div>
        {createProgram.isError && (
          <div className="text-[12px] text-rose-600" data-testid="text-program-error">
            {(createProgram.error as Error)?.message ?? "Ukjent feil"}
          </div>
        )}
        <div className="flex justify-end gap-2 pt-4 border-t">
          <button
            type="button"
            onClick={onClose}
            className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50"
            data-testid="btn-cancel-program"
          >{t("lojalitetsprogram:avbryt")}<//button>
          <button
            type="submit"
            disabled={!canSave}
            className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5 disabled:opacity-50 disabled:cursor-not-allowed`}
            data-testid="btn-save-program"
          >{createProgram.isPending ? t("lojalitetsprogram:lagrer") : "Opprett program"}</button>
        </div>
      </form>
    </DrawerShell>
  );
}

function NyBelonningDrawer({ open, onClose, onSaved, programId }: { open: boolean; onClose: () => void; onSaved: () => void; programId: string | null }) {
  const { toast } = useToast();
  const [name, setName] = useState("");
  const points = useNumberFieldState(200, 0);
  const [valueText, setValueText] = useState("");
  const nameRef = useRef<HTMLInputElement>(null);

  const reset = useCallback(() => {
    setName("");
    setValueText("");
    points.reset();
  }, [points]);

  useEffect(() => { if (!open) reset(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [open]);

  // Som over: onSaved håndterer cache-invalidering globalt.
  const createReward = useMutation({
    mutationFn: (body: { programId: string; name: string; pointsCost: number; valueText: string | null }) =>
      adminModulesApi.createLoyaltyReward({ ...body, kind: "coupon", isActive: true }),
    onSuccess: (saved) => {
      onSaved();
      toast({ title: t("lojalitetsprogram:beloenningOpprettet"), description: saved.name });
      onClose();
    },
    onError: (err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      toast({ title: t("lojalitetsprogram:kunneIkkeOppretteBeloenning"), description: message, variant: "destructive" });
    },
  });

  if (!open) return null;
  const trimmedName = name.trim();
  const canSave = !!programId && trimmedName.length > 0 && !createReward.isPending;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSave || !programId) return;
    createReward.mutate({
      programId,
      name: trimmedName,
      pointsCost: points.numeric,
      valueText: valueText.trim() || null,
    });
  };

  return (
    <DrawerShell
      titleId="drawer-reward-title"
      title={t("lojalitetsprogram:nyBeloenning")}
      testId="overlay-reward-drawer"
      closeTestId="btn-close-reward-drawer"
      onClose={onClose}
      initialFocusRef={programId ? nameRef : undefined}
    >
      {!programId && (
        <div className="space-y-4">
          <StateNote tone="warn" testId="state-no-program">
            {t("lojalitetsprogram:duMaaOppretteEtLojalitetsprogram")}
          </StateNote>
          <div className="flex justify-end pt-4 border-t">
            <button
              type="button"
              onClick={onClose}
              className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50"
              data-testid="btn-cancel-reward"
            >Lukk</button>
          </div>
        </div>
      )}
      {programId && (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="reward-name" className="text-[11px] tracking-wider uppercase text-slate-500">Navn</label>
            <input
              id="reward-name"
              ref={nameRef}
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              maxLength={120}
              className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-blue-500"
              data-testid="input-reward-name"
            />
          </div>
          <div>
            <label htmlFor="reward-cost" className="text-[11px] tracking-wider uppercase text-slate-500">Poeng-kost</label>
            <input
              id="reward-cost"
              type="number"
              inputMode="numeric"
              min={0}
              value={points.raw}
              onChange={(e) => points.setRaw(e.target.value)}
              className="mt-1 w-32 text-sm border border-slate-200 rounded-md px-3 py-2 tabular-nums focus:outline-none focus:ring-1 focus:ring-blue-500"
              data-testid="input-reward-cost"
            />
            <div className="text-[11px] text-slate-500 mt-1">{t("lojalitetsprogram:sett0ForBeloenningerSom")}</div>
          </div>
          <div>
            <label htmlFor="reward-value" className="text-[11px] tracking-wider uppercase text-slate-500">Verdi (tekst, valgfri)</label>
            <input
              id="reward-value"
              value={valueText}
              onChange={(e) => setValueText(e.target.value)}
              placeholder="kr 100, gratis frakt …"
              maxLength={120}
              className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-blue-500"
              data-testid="input-reward-value"
            />
          </div>
          {createReward.isError && (
            <div className="text-[12px] text-rose-600" data-testid="text-reward-error">
              {(createReward.error as Error)?.message ?? "Ukjent feil"}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-4 border-t">
            <button
              type="button"
              onClick={onClose}
              className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50"
              data-testid="btn-cancel-reward"
            >{t("lojalitetsprogram:avbryt")}<//button>
            <button
              type="submit"
              disabled={!canSave}
              className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5 disabled:opacity-50 disabled:cursor-not-allowed`}
              data-testid="btn-save-reward"
            >{createReward.isPending ? "Lagrer…" : t("lojalitetsprogram:opprettBeloenning")}</button>
          </div>
        </form>
      )}
    </DrawerShell>
  );
}

export default function Lojalitetsprogram() {
  const qc = useQueryClient();
  const { toast } = useToast();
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
      livstid: `kr ${formatOreAsKr(Number(c.totalRevenue || 0))}`,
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

  const refreshAll = useCallback(() => {
    qc.invalidateQueries({ queryKey: ["/api/admin/loyalty/programs"] });
    qc.invalidateQueries({ queryKey: ["/api/admin/loyalty/rewards"] });
  }, [qc]);

  // Slett-handlere bruker fortsatt window.confirm for å holde flow-en enkel,
  // men gir nå tydelig toast-tilbakemelding på suksess/feil i stedet for å
  // svelge feil i bakgrunnen.
  const deleteReward = useCallback(async (r: LoyaltyRewardRow) => {
    if (!window.confirm( t("lojalitetsprogram:sletteBeloenningenRname", { rname: r.name }))) return;
    try {
      await adminModulesApi.deleteLoyaltyReward(r.id);
      refreshAll();
      toast({ title: t("lojalitetsprogram:beloenningSlettet"), description: r.name });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      toast({ title: "Sletting feilet", description: message, variant: "destructive" });
    }
  }, [refreshAll, toast]);

  const deleteProgram = useCallback(async (p: LoyaltyProgramRow) => {
    if (!window.confirm(t("lojalitetsprogram:sletteProgrammetPnameOgAlle", { pname: p.name }))) return;
    try {
      await adminModulesApi.deleteLoyaltyProgram(p.id);
      refreshAll();
      toast({ title: "Program slettet", description: p.name });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      toast({ title: "Sletting feilet", description: message, variant: "destructive" });
    }
  }, [refreshAll, toast]);

  return (
    <>
    <NerveShell
      activeHub="nettbutikk" brand="Royal Tan" productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Lojalitetsprogram"]}
      pageTitle="Lojalitetsprogram"
      pageSubtitle={t("lojalitetsprogram:royalTanClubPoengNivaaer")}
      nav={nav} accent={accent}
      headerActions={
        <>
          <button
            type="button"
            onClick={() => setOpenProgramDrawer(true)}
            className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50"
            data-testid="btn-nytt-program"
          >+ Nytt program</button>
          <button
            type="button"
            onClick={() => setOpenRewardDrawer(true)}
            disabled={!activeProgramId}
            title={activeProgramId ? t("lojalitetsprogram:opprettNyBeloenning") : t("lojalitetsprogram:opprettEtProgramFoerst")}
            className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5 disabled:opacity-50 disabled:cursor-not-allowed`}
            data-testid="btn-ny-belonning"
          >{t("lojalitetsprogram:nyBeloenning2")}</button>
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
        <KpiCard accent={accent} label="VIP (CHAMPIONS)"  value={stats ? String(stats.champions) : "—"} sub={t("lojalitetsprogram:hoeyesteRfmSegment")} delta={stats && totalActive > 0 ? `${Math.round((stats.champions / totalActive) * 100)} %` : "—"} deltaTone="up" icon="★" />
        <KpiCard accent={accent} label="GULL (LOYAL)"     value={stats ? String(stats.loyal) : "—"} sub={t("lojalitetsprogram:loyalSegment")} delta={stats && totalActive > 0 ? `${Math.round((stats.loyal / totalActive) * 100)} %` : "—"} deltaTone="up" icon="✓" />
        <KpiCard accent={accent} label={t("lojalitetsprogram:soelvAtRisk")} value={stats ? String(stats.atRisk) : "—"} sub={t("lojalitetsprogram:trengOppmerksomhet")} delta={stats && totalActive > 0 ? `${Math.round((stats.atRisk / totalActive) * 100)} %` : "—"} deltaTone="down" icon="◈" />
      </div>

      <AiInsightRow
        items={[
          { tone: "advarsel", label: "WIN-BACK",
            text: stats ? `${stats.atRisk} kunder i at_risk — vurder eksklusiv kampanje` : "Henter…",
            sub: "Send «Vi savner deg»-flow med 10 % rabatt.",
            {t("lojalitetsprogram:onClickGotoKunderTestidAi")}
          { tone: "mulighet", label: "VIP-PILOT",
            text: stats ? `${stats.champions} champions kan testes som VIP-pilot` : "Henter…",
            sub: t("lojalitetsprogram:tidligTilgangAmbassadoerProgramFor"),
            {t("lojalitetsprogram:onClickGotoKunderTestidAi2")}
          { tone: "mulighet", label: "PROGRAMMER",
            text: programsQ.isSuccess ? `${programs.length} aktive programmer · ${rewards.length} belønninger` : "Henter…",
            sub: "Opprett flere programmer for ulike fronter.", onClick: () => setOpenProgramDrawer(true), testId: "ai-loyal-2" },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card title={t("lojalitetsprogram:nivaerRfm")} subtitle={stats ? t("lojalitetsprogram:totalActiveAktive", { totalActive }) : "—"} className="col-span-4">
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
          {customersQ.isLoading && <StateNote testId="state-cust-loading">{t("lojalitetsprogram:henterKunder")}</StateNote>}
          {customersQ.isError && <StateNote testId="state-cust-error" tone="warn">Feil: {(customersQ.error as Error).message}</StateNote>}
          {customersQ.isSuccess && topp.length === 0 && <StateNote testId="state-cust-empty">{t("lojalitetsprogram:ingenKunder")}</StateNote>}
          {topp.length > 0 && (
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr><th className="text-left py-2">Medlem</th><th className="text-left">{t("lojalitetsprogram:nivaa")}</th><th className="text-right">Poeng (est)</th><th className="text-right">Livstid</th><th className="text-right">Sist</th><th className="text-left pl-4">{t("lojalitetsprogram:tilNesteNivaa")}</th><th className="text-right">Handling</th></tr>
              </thead>
              <tbody>
                {topp.map((c) => {
                  const m = buildMedlem(c);
                  const slug = slugifyMedlem(m.navn);
                  const activate = () => setValgtMedlem(m, m.id);
                  return (
                    <tr key={c.id} className="border-b border-slate-50 last:border-0 cursor-pointer hover:bg-slate-50 focus:outline-none focus:bg-slate-100 transition"
                      onClick={activate} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); activate(); } }}
                      role="button" tabIndex={0} aria-label={t("lojalitetsprogram:aapneMedlemsDetaljerFor", { mnavn: m.navn })} data-testid={`row-medlem-${slug}`}>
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
              <div className="text-sm text-slate-700 font-medium">{t("lojalitetsprogram:ingenProgrammerEnnaa")}</div>
              <div className="text-[12px] text-slate-500 mt-1 mb-3">{t("lojalitetsprogram:opprettDittFoersteLojalitetsprogramFor")}</div>
              <button onClick={() => setOpenProgramDrawer(true)} className={`text-sm ${accent.bg} text-white rounded-md px-4 py-2`} data-testid="btn-empty-create-program">{t("lojalitetsprogram:opprettDinFoersteLojalitetsprogram")}</button>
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
                  <button onClick={() => deleteProgram(p)} className="text-[11px] text-rose-600 hover:underline" data-testid={`btn-delete-program-${p.id}`}>{t("lojalitetsprogram:slett")}</button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title={t("lojalitetsprogram:belonningsKatalog")} subtitle={activeProgramId ? t("lojalitetsprogram:forProgramNavn", { name: programs[0]?.name }) : t("lojalitetsprogram:velgProgram")} className="col-span-5"
          action={<button disabled={!activeProgramId} onClick={() => setOpenRewardDrawer(true)} className={`text-[11px] ${accent.text} font-medium disabled:opacity-50`} data-testid="btn-add-reward-card">+ {t("lojalitetsprogram:nyBelonning")}</button>}>
          {!activeProgramId && <StateNote testId="state-rew-noprog">{t("lojalitetsprogram:opprettEtProgramFoerstFor")}</StateNote>}
          {activeProgramId && rewardsQ.isLoading && <StateNote testId="state-rew-loading">{t("lojalitetsprogram:henterBeloenninger")}</StateNote>}
          {activeProgramId && rewardsQ.isSuccess && rewards.length === 0 && (
            <div className="py-8 text-center" data-testid="empty-rewards">
              <div className="text-[12px] text-slate-500 mb-3">{t("lojalitetsprogram:ingenBeloenningerEnnaa")}</div>
              <button onClick={() => setOpenRewardDrawer(true)} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-empty-create-reward">{t("lojalitetsprogram:opprettDinFoersteBelonning")}</button>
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
                  <button onClick={() => deleteReward(r)} className="text-[11px] text-rose-600 hover:underline" data-testid={`btn-delete-reward-${r.id}`}>{t("lojalitetsprogram:slett")}</button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <TierConfigCard programId={activeProgramId} accent={accent} />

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

// Task #453 — Tier-stigen-editor (Bronze→Silver→Gold→VIP) per program. Brukes
// av earn-engine til å beregne nivå + multiplikator ved poeng-tildeling.
function TierConfigCard({ programId, accent }: { programId: string | null; accent: typeof ACCENTS[keyof typeof ACCENTS] }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const tiersQ = useQuery({
    queryKey: ["/api/admin/loyalty/tier-configs", programId],
    queryFn: () => adminModulesApi.loyaltyTierConfigs(programId ?? undefined),
    enabled: !!programId,
  });
  const tiers = tiersQ.data?.rows ?? [];
  const refresh = () => qc.invalidateQueries({ queryKey: ["/api/admin/loyalty/tier-configs", programId] });

  const create = useMutation({
    mutationFn: (body: Record<string, unknown>) => adminModulesApi.createLoyaltyTierConfig({ programId, ...body }),
    onSuccess: () => { toast({ title: "Tier opprettet" }); refresh(); },
    onError: (e: Error) => toast({ title: t("lojalitetsprogram:kunneIkkeOpprette"), description: e.message, variant: "destructive" }),
  });
  const update = useMutation({
    mutationFn: (args: { id: string; body: Record<string, unknown> }) =>
      adminModulesApi.updateLoyaltyTierConfig(args.id, args.body),
    onSuccess: () => { toast({ title: "Tier oppdatert" }); refresh(); },
    onError: (e: Error) => toast({ title: "Kunne ikke oppdatere", description: e.message, variant: "destructive" }),
  });
  const remove = useMutation({
    mutationFn: (id: string) => adminModulesApi.deleteLoyaltyTierConfig(id),
    onSuccess: () => { toast({ title: "Tier slettet" }); refresh(); },
    onError: (e: Error) => toast({ title: "Kunne ikke slette", description: e.message, variant: "destructive" }),
  });

  const [draftName, setDraftName] = useState("");
  const [draftPoints, setDraftPoints] = useState(0);
  const [draftMultiplier, setDraftMultiplier] = useState(10000);

  if (!programId) {
    return (
      <Card title="Tier-stige (Bronze → VIP)" subtitle={t("lojalitetsprogram:velgEllerOpprettEtProgram")}>
        <StateNote testId="state-tier-noprog">{t("lojalitetsprogram:tierStigenStyrerHvorMange")}</StateNote>
      </Card>
    );
  }

  return (
    <Card
      title="Tier-stige (Bronze → VIP)"
      subtitle={t("lojalitetsprogram:tierslengthNivaaerPoengTersklerOg", { tierslength: tiers.length })}
     
    >
      {tiersQ.isLoading && <StateNote testId="state-tier-loading">{t("lojalitetsprogram:henterNivaaer")}</StateNote>}
      {tiers.length > 0 && (
        <div className="overflow-x-auto mb-4">
          <table className="min-w-full text-sm">
            <thead className="text-[11px] uppercase tracking-wider text-slate-500">
              <tr>
                <th className="text-left py-2">Sekvens</th>
                <th className="text-left">Navn</th>
                <th className="text-right">Poeng-terskel</th>
                <th className="text-right">Multiplikator (bps)</th>
                <th className="text-left pl-2">Badge</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {tiers.map((t: LoyaltyTierConfigRow) => (
                <TierRow key={t.id} tier={t} onSave={(body) => update.mutate({ id: t.id, body })} onDelete={() => remove.mutate(t.id)} />
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="border-t border-slate-100 pt-4">
        <div className="text-[11px] uppercase tracking-wider text-slate-500 mb-2">{t("lojalitetsprogram:nyttNivaa")}</div>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <input
            placeholder="Navn (f.eks. Gold)"
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            className="text-sm border border-slate-200 rounded-md px-3 py-2"
            data-testid="input-tier-name"
          />
          <input
            type="number"
            min={0}
            placeholder="Poeng-terskel"
            value={draftPoints}
            onChange={(e) => setDraftPoints(Number.parseInt(e.target.value, 10) || 0)}
            className="text-sm border border-slate-200 rounded-md px-3 py-2"
            data-testid="input-tier-points"
          />
          <input
            type="number"
            min={0}
            placeholder="Multiplikator (10000 = 1×)"
            value={draftMultiplier}
            onChange={(e) => setDraftMultiplier(Number.parseInt(e.target.value, 10) || 0)}
            className="text-sm border border-slate-200 rounded-md px-3 py-2"
            data-testid="input-tier-multiplier"
          />
          <button
            type="button"
            disabled={create.isPending || !draftName.trim()}
            onClick={() => {
              create.mutate({
                name: draftName.trim(),
                pointsRequired: draftPoints,
                rewardMultiplierBps: draftMultiplier,
                sequence: tiers.length + 1,
              });
              setDraftName("");
              setDraftPoints(0);
              setDraftMultiplier(10000);
            }}
            className={`text-sm ${accent.bg} text-white px-3 py-2 rounded-md disabled:opacity-50`}
            data-testid="button-add-tier"
          >{t("lojalitetsprogram:leggTilNivaa")}</button>
        </div>
        <p className="text-[11px] text-slate-500 mt-2">Multiplikator i basispoeng: 10000 = 1×, 12500 = 1,25×, 15000 = 1,5×.</p>
      </div>
    </Card>
  );
}

function TierRow({ tier, onSave, onDelete }: { tier: LoyaltyTierConfigRow; onSave: (b: Record<string, unknown>) => void; onDelete: () => void }) {
  const [points, setPoints] = useState(tier.pointsRequired);
  const [mult, setMult] = useState(tier.rewardMultiplierBps);
  const [name, setName] = useState(tier.name);
  const dirty = points !== tier.pointsRequired || mult !== tier.rewardMultiplierBps || name !== tier.name;
  return (
    <tr className="border-b border-slate-50 last:border-0" data-testid={`row-tier-${tier.id}`}>
      <td className="py-2 text-xs text-slate-500">#{tier.sequence}</td>
      <td className="py-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="text-sm border border-slate-200 rounded px-2 py-1 w-28"
          data-testid={`input-tier-name-${tier.id}`}
        />
      </td>
      <td className="py-2 text-right">
        <input
          type="number"
          min={0}
          value={points}
          onChange={(e) => setPoints(Number.parseInt(e.target.value, 10) || 0)}
          className="text-sm border border-slate-200 rounded px-2 py-1 w-28 text-right"
          data-testid={`input-tier-points-${tier.id}`}
        />
      </td>
      <td className="py-2 text-right">
        <input
          type="number"
          min={0}
          value={mult}
          onChange={(e) => setMult(Number.parseInt(e.target.value, 10) || 0)}
          className="text-sm border border-slate-200 rounded px-2 py-1 w-28 text-right"
          data-testid={`input-tier-mult-${tier.id}`}
        />
      </td>
      <td className="pl-2">
        <span
          className="inline-block w-3 h-3 rounded-full"
          style={{ background: tier.badgeColor ?? "#94a3b8" }}
          data-testid={`badge-tier-${tier.id}`}
        />
      </td>
      <td className="text-right space-x-2">
        <button
          type="button"
          disabled={!dirty}
          onClick={() => onSave({ name, pointsRequired: points, rewardMultiplierBps: mult })}
          className="text-[11px] text-emerald-700 disabled:text-slate-300 hover:underline"
          data-testid={`button-save-tier-${tier.id}`}
        >{t("lojalitetsprogram:lagre")}<//button>
        <button
          type="button"
          onClick={onDelete}
          className="text-[11px] text-rose-600 hover:underline"
          data-testid={`button-delete-tier-${tier.id}`}
        >{t("lojalitetsprogram:slett")}<//button>
      </td>
    </tr>
  );
}
