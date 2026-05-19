// Task #2302 — POS-terminaler: opprett, par, åpne/lukke skift, se historikk.
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { NerveShell, ACCENTS, nettbutikkNav, Card, StatusPill } from "../shared/_shell";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import {
  buildTestReceipt,
  getProfile,
  listProfiles,
  printReceipt,
  readPrinterSettings,
  type PrinterProfileId,
  type PrinterTransport,
} from "@/pages/pos/printerProfiles";

const accent = ACCENTS.cyan;
const nav = nettbutikkNav("pos-terminaler");

interface TerminalRow {
  id: string; name: string; location: string | null; kind: string;
  status: "pending_pairing" | "active" | "disabled";
  pairingToken: string | null; pairedAt: string | null; lastSeenAt: string | null;
  settings?: Record<string, unknown> | null;
}
interface ShiftRow {
  id: string; terminalId: string; terminalName: string;
  openedAt: string; closedAt: string | null;
  openingCashOre: number; closingCashOre: number | null;
  expectedCashOre: number | null; totalSalesOre: number; transactionCount: number;
}

const STATUS_TONE = { active: "ok", pending_pairing: "warn", disabled: "neutral" } as const;

function fmtKr(ore: number | null | undefined) {
  if (typeof ore !== "number") return "—";
  return `${(ore / 100).toFixed(2)} kr`;
}

export default function PosTerminaler() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [form, setForm] = useState({ name: "", location: "", kind: "pwa" });
  const [pairToken, setPairToken] = useState<string | null>(null);

  const termsQ = useQuery<{ terminals: TerminalRow[] }>({ queryKey: ["/api/admin/pos/terminals"] });
  const shiftsQ = useQuery<{ shifts: ShiftRow[] }>({ queryKey: ["/api/admin/pos/shifts"] });

  const createM = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/admin/pos/terminals", form)).json(),
    onSuccess: (data: { terminal: TerminalRow }) => {
      toast({ title: "Terminal opprettet" });
      setForm({ name: "", location: "", kind: "pwa" });
      setPairToken(data.terminal.pairingToken);
      qc.invalidateQueries({ queryKey: ["/api/admin/pos/terminals"] });
    },
    onError: (e: Error) => toast({ title: "Feil", description: e.message, variant: "destructive" }),
  });

  const openShiftM = useMutation({
    mutationFn: async (vars: { terminalId: string; openingCashOre: number }) =>
      (await apiRequest("POST", "/api/admin/pos/shifts", vars)).json(),
    onSuccess: () => {
      toast({ title: "Skift åpnet" });
      qc.invalidateQueries({ queryKey: ["/api/admin/pos/shifts"] });
    },
    onError: (e: Error) => toast({ title: "Feil", description: e.message, variant: "destructive" }),
  });

  const closeShiftM = useMutation({
    mutationFn: async (vars: { id: string; closingCashOre: number; notes?: string }) =>
      (await apiRequest("POST", `/api/admin/pos/shifts/${vars.id}/close`, { closingCashOre: vars.closingCashOre, notes: vars.notes })).json(),
    onSuccess: (data: { expectedCashOre: number; varianceOre: number }) => {
      toast({
        title: "Skift lukket",
        description: `Forventet kasse: ${fmtKr(data.expectedCashOre)} · Avvik: ${fmtKr(data.varianceOre)}`,
      });
      qc.invalidateQueries({ queryKey: ["/api/admin/pos/shifts"] });
    },
    onError: (e: Error) => toast({ title: "Feil", description: e.message, variant: "destructive" }),
  });

  const deleteM = useMutation({
    mutationFn: async (id: string) => (await apiRequest("DELETE", `/api/admin/pos/terminals/${id}`)).json(),
    onSuccess: () => {
      toast({ title: "Slettet" });
      qc.invalidateQueries({ queryKey: ["/api/admin/pos/terminals"] });
    },
  });

  const updateSettingsM = useMutation({
    mutationFn: async (vars: { id: string; settings: Record<string, unknown> }) =>
      (await apiRequest("PATCH", `/api/admin/pos/terminals/${vars.id}`, { settings: vars.settings })).json(),
    onSuccess: () => {
      toast({ title: "Skriver-profil lagret" });
      qc.invalidateQueries({ queryKey: ["/api/admin/pos/terminals"] });
    },
    onError: (e: Error) => toast({ title: "Feil", description: e.message, variant: "destructive" }),
  });

  async function runTestPrint(t: TerminalRow) {
    const settings = readPrinterSettings(t.settings);
    const profile = getProfile(settings.profile);
    try {
      const r = await printReceipt(buildTestReceipt(t.name, profile.label), settings);
      toast({
        title: "Test-utskrift sendt",
        description: `${profile.label} (${r.transport === "usb" ? "USB" : "Bluetooth"})`,
      });
    } catch (err) {
      toast({
        title: "Test-utskrift feilet",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    }
  }

  function savePrinter(t: TerminalRow, patch: { profile?: PrinterProfileId; transport?: PrinterTransport }) {
    const current = readPrinterSettings(t.settings);
    const prevSettings = (t.settings && typeof t.settings === "object" ? t.settings : {}) as Record<string, unknown>;
    const printer = {
      profile: patch.profile ?? current.profile ?? "generic",
      transport: patch.transport ?? current.transport ?? "bluetooth",
      ...(current.widthChars ? { widthChars: current.widthChars } : {}),
    };
    updateSettingsM.mutate({ id: t.id, settings: { ...prevSettings, printer } });
  }

  const terminals = termsQ.data?.terminals ?? [];
  const shifts = shiftsQ.data?.shifts ?? [];

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="MatrixCORE"
      productName="MATRIXCORE"
      pageCrumbs={["Nettbutikk", "POS-terminaler"]}
      pageTitle="POS-terminaler"
      pageSubtitle="Fysiske og virtuelle kasser. Aktivér via pairing-token i POS-PWA-en."
      nav={nav}
      accent={accent}
    >
      <div className="col-span-12 grid grid-cols-12 gap-4" data-testid="container-pos-terminaler">
        <Card className="col-span-12">
          <div className="text-xs uppercase tracking-wider text-stone-500 mb-3">Ny terminal</div>
          <div className="flex flex-wrap gap-2 items-end">
            <label className="flex flex-col flex-1 min-w-[200px]">
              <span className="text-xs text-stone-500">Navn</span>
              <input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Bergen butikk – Kasse 1"
                className="px-2 py-1 border border-stone-300 rounded text-sm"
                data-testid="input-terminal-name"
              />
            </label>
            <label className="flex flex-col">
              <span className="text-xs text-stone-500">Lokasjon</span>
              <input
                value={form.location}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
                placeholder="Bergen"
                className="px-2 py-1 border border-stone-300 rounded text-sm"
                data-testid="input-terminal-location"
              />
            </label>
            <label className="flex flex-col">
              <span className="text-xs text-stone-500">Type</span>
              <select
                value={form.kind}
                onChange={(e) => setForm({ ...form, kind: e.target.value })}
                className="px-2 py-1 border border-stone-300 rounded text-sm"
                data-testid="select-terminal-kind"
              >
                <option value="pwa">PWA</option>
                <option value="kiosk">Kiosk</option>
                <option value="tablet">Tablet</option>
                <option value="stripe_terminal">Stripe Terminal</option>
              </select>
            </label>
            <button
              onClick={() => createM.mutate()}
              disabled={createM.isPending || !form.name}
              className="px-3 py-1.5 text-sm rounded bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-50"
              data-testid="button-create-terminal"
            >
              Opprett
            </button>
          </div>
          {pairToken && (
            <div className="mt-3 p-2 rounded border border-amber-300 bg-amber-50 text-xs">
              <div className="font-medium">Pairing-token (vises kun én gang):</div>
              <code className="text-amber-900" data-testid="text-pairing-token">{pairToken}</code>
              <div className="mt-1 text-amber-800">Lim inn i POS-PWA-en for å aktivere terminalen.</div>
            </div>
          )}
        </Card>

        <Card className="col-span-12 lg:col-span-6">
          <div className="text-xs uppercase tracking-wider text-stone-500 mb-3">Terminaler</div>
          {termsQ.isLoading && <div className="text-sm text-stone-500">Laster…</div>}
          <ul className="divide-y divide-stone-200">
            {terminals.map((t) => {
              const pr = readPrinterSettings(t.settings);
              const profileId = pr.profile ?? "generic";
              const transport = pr.transport ?? "bluetooth";
              return (
              <li key={t.id} className="py-3 flex flex-col gap-2 text-sm" data-testid={`row-terminal-${t.id}`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="font-medium flex items-center gap-2 flex-wrap">
                      {t.name}
                      <StatusPill tone={STATUS_TONE[t.status]}>{t.status}</StatusPill>
                      <span className="text-xs text-stone-500">{t.kind}</span>
                    </div>
                    <div className="text-xs text-stone-500">
                      {t.location ?? "—"} · {t.pairedAt ? `Aktivert ${new Date(t.pairedAt).toLocaleDateString("nb-NO")}` : "Ikke aktivert"}
                    </div>
                  </div>
                  <div className="flex gap-1">
                    {t.status === "active" && (
                      <button
                        onClick={() => {
                          const cash = Number(prompt("Åpningskasse (kr):", "0") ?? "0");
                          if (!Number.isFinite(cash)) return;
                          openShiftM.mutate({ terminalId: t.id, openingCashOre: Math.round(cash * 100) });
                        }}
                        className="px-2 py-1 text-xs rounded bg-emerald-100 hover:bg-emerald-200 text-emerald-800"
                        data-testid={`button-open-shift-${t.id}`}
                      >
                        Åpne skift
                      </button>
                    )}
                    <button
                      onClick={() => { if (confirm(`Slette ${t.name}?`)) deleteM.mutate(t.id); }}
                      className="px-2 py-1 text-xs rounded bg-rose-100 hover:bg-rose-200 text-rose-700"
                      data-testid={`button-delete-terminal-${t.id}`}
                    >
                      Slett
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap items-end gap-2 text-xs bg-stone-50 border border-stone-200 rounded p-2">
                  <label className="flex flex-col">
                    <span className="text-stone-500">Skriver-profil</span>
                    <select
                      value={profileId}
                      onChange={(e) => savePrinter(t, { profile: e.target.value as PrinterProfileId })}
                      className="px-2 py-1 border border-stone-300 rounded text-xs"
                      data-testid={`select-printer-profile-${t.id}`}
                    >
                      {listProfiles().map((p) => (
                        <option key={p.id} value={p.id}>{p.label}</option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col">
                    <span className="text-stone-500">Tilkobling</span>
                    <select
                      value={transport}
                      onChange={(e) => savePrinter(t, { transport: e.target.value as PrinterTransport })}
                      className="px-2 py-1 border border-stone-300 rounded text-xs"
                      data-testid={`select-printer-transport-${t.id}`}
                    >
                      <option value="bluetooth">Bluetooth (BLE)</option>
                      <option value="usb">USB (WebUSB)</option>
                    </select>
                  </label>
                  <button
                    onClick={() => runTestPrint(t)}
                    className="px-2 py-1 rounded bg-stone-200 hover:bg-stone-300 text-stone-800"
                    data-testid={`button-test-print-${t.id}`}
                  >
                    Test-utskrift
                  </button>
                  <span className="text-stone-400 ml-auto" data-testid={`text-printer-summary-${t.id}`}>
                    {getProfile(profileId).description}
                  </span>
                </div>
              </li>
            );})}
            {terminals.length === 0 && !termsQ.isLoading && (
              <li className="py-2 text-xs text-stone-500">Ingen terminaler enda.</li>
            )}
          </ul>
        </Card>

        <Card className="col-span-12 lg:col-span-6">
          <div className="text-xs uppercase tracking-wider text-stone-500 mb-3">Siste skift</div>
          {shiftsQ.isLoading && <div className="text-sm text-stone-500">Laster…</div>}
          <ul className="divide-y divide-stone-200">
            {shifts.map((s) => (
              <li key={s.id} className="py-2 text-xs" data-testid={`row-shift-${s.id}`}>
                <div className="font-medium flex items-center gap-2">
                  {s.terminalName}
                  <StatusPill tone={s.closedAt ? "neutral" : "ok"}>{s.closedAt ? "Lukket" : "Åpen"}</StatusPill>
                </div>
                <div className="text-stone-500">
                  Åpnet {new Date(s.openedAt).toLocaleString("nb-NO")}
                  {s.closedAt && ` · Lukket ${new Date(s.closedAt).toLocaleString("nb-NO")}`}
                  {" · "}Salg: {fmtKr(s.totalSalesOre)} ({s.transactionCount} tx)
                </div>
                {!s.closedAt && (
                  <button
                    onClick={() => {
                      const cash = Number(prompt("Telt sluttkasse (kr):", "0") ?? "0");
                      if (!Number.isFinite(cash)) return;
                      const notes = prompt("Notater (valgfritt):", "") ?? "";
                      closeShiftM.mutate({ id: s.id, closingCashOre: Math.round(cash * 100), notes });
                    }}
                    className="mt-1 px-2 py-1 text-xs rounded bg-amber-100 hover:bg-amber-200 text-amber-900"
                    data-testid={`button-close-shift-${s.id}`}
                  >
                    Lukk skift
                  </button>
                )}
              </li>
            ))}
            {shifts.length === 0 && !shiftsQ.isLoading && (
              <li className="py-2 text-xs text-stone-500">Ingen skift registrert enda.</li>
            )}
          </ul>
        </Card>
      </div>
    </NerveShell>
  );
}
