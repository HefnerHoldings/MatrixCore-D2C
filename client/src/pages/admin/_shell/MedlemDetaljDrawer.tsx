import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEscClose } from "./_shell";
import { useToast } from "@/hooks/use-toast";
import {
  adminModulesApi,
  useLoyaltyCustomerLedger,
  type LoyaltyLedgerEventKind,
  type LoyaltyLedgerRow,
} from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
function FadedParent() {
  return (
    <div aria-hidden className="absolute inset-0 opacity-30 pointer-events-none">
      <div className="h-12 bg-zinc-900" />
      <div className="flex">
        <div className="w-56 h-screen bg-white border-r border-slate-200" />
        <div className="flex-1 p-8 space-y-3">
          <div className="h-6 w-72 bg-slate-200 rounded" />
          <div className="space-y-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-12 bg-white rounded border border-slate-200" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export type MedlemRecord = {
  id: string;
  navn: string;
  initialer: string;
  niva: "Bronze" | "Silver" | "Gold" | "VIP";
  poeng: number;
  livstid: string;
  siste: string;
  progress: number;
  nesteNiva: "Bronze" | "Silver" | "Gold" | "VIP" | "—";
};

const standardRecord: MedlemRecord = {
  id: "0",
  navn: "—",
  initialer: "—",
  niva: "Bronze",
  poeng: 0,
  livstid: "—",
  siste: "—",
  progress: 0,
  nesteNiva: "—",
};

const nivaPill: Record<MedlemRecord["niva"], string> = {
  Bronze: "bg-amber-100 text-amber-800",
  Silver: "bg-slate-200 text-slate-700",
  Gold: "bg-yellow-100 text-yellow-700",
  VIP: "bg-violet-100 text-violet-700",
};

const eventLabel: Record<LoyaltyLedgerEventKind, string> = {
  purchase: t("medlemDetaljDrawer:kjoep"),
  review: "Anmeldelse",
  referral_signup: "Verving registrert",
  referral_completed: t("medlemDetaljDrawer:vervingFullfoert"),
  redeem: t("medlemDetaljDrawer:innloesning"),
  manual_adjust: "Manuell justering",
  expire: t("medlemDetaljDrawer:utloept"),
};

const eventTone: Record<LoyaltyLedgerEventKind, string> = {
  purchase: "bg-emerald-50 text-emerald-700",
  review: "bg-sky-50 text-sky-700",
  referral_signup: "bg-violet-50 text-violet-700",
  referral_completed: "bg-violet-50 text-violet-700",
  redeem: "bg-amber-50 text-amber-700",
  manual_adjust: "bg-blue-50 text-blue-700",
  expire: "bg-slate-100 text-slate-600",
};

function formatLedgerDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("nb-NO", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// Lite skjema som dukker opp inni kundekortet når admin trykker "Juster
// saldo". Krever heltall ulik 0 og et notat (server-en validerer det
// samme, men vi sjekker klient-side også for raskere feedback).
function AdjustForm({
  customerId,
  onClose,
  onSaved,
}: {
  customerId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const [pointsRaw, setPointsRaw] = useState("");
  const [note, setNote] = useState("");
  const pointsRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const t = window.setTimeout(() => pointsRef.current?.focus(), 0);
    return () => window.clearTimeout(t);
  }, []);

  const points = useMemo(() => {
    const n = Number.parseInt(pointsRaw, 10);
    return Number.isFinite(n) ? n : 0;
  }, [pointsRaw]);

  const trimmedNote = note.trim();
  const adjust = useMutation({
    mutationFn: (body: { points: number; note: string }) =>
      adminModulesApi.loyaltyAdjustCustomer(customerId, body),
    onSuccess: () => {
      toast({
        title: "Saldo justert",
        description: `${points > 0 ? "+" : ""}${points} poeng lagt til ledger`,
      });
      onSaved();
      onClose();
    },
    onError: (err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      toast({ title: "Justering feilet", description: message, variant: "destructive" });
    },
  });

  const canSave = points !== 0 && trimmedNote.length > 0 && !adjust.isPending;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSave) return;
    adjust.mutate({ points, note: trimmedNote });
  };

  return (
    <form
      onSubmit={submit}
      className="border border-blue-200 bg-blue-50/40 rounded-md p-3 space-y-3"
      data-testid="form-adjust-points"
    >
      <div className="flex items-center justify-between">
        <div className="text-[12px] font-semibold text-slate-800">Juster lojalitetspoeng</div>
        <button
          type="button"
          onClick={onClose}
          className="text-[11px] text-slate-500 hover:text-slate-800"
          data-testid="btn-cancel-adjust"
        >{t("medlemDetaljDrawer:avbryt")}<//button>
      </div>
      <div>
        <label htmlFor="adjust-points" className="text-[10px] tracking-wider uppercase text-slate-500">
          {t("medlemDetaljDrawer:poengNegativtForAaTrekke")}
        </label>
        <input
          id="adjust-points"
          ref={pointsRef}
          type="number"
          inputMode="numeric"
          value={pointsRaw}
          onChange={(e) => setPointsRaw(e.target.value)}
          placeholder="f.eks. 250 eller -100"
          className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 tabular-nums focus:outline-none focus:ring-1 focus:ring-blue-500"
          data-testid="input-adjust-points"
        />
      </div>
      <div>
        <label htmlFor="adjust-note" className="text-[10px] tracking-wider uppercase text-slate-500">
          {t("medlemDetaljDrawer:notatPaakrevd")}
        </label>
        <textarea
          id="adjust-note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          required
          maxLength={500}
          placeholder="Hvorfor justeres saldoen?"
          className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 min-h-[60px] focus:outline-none focus:ring-1 focus:ring-blue-500"
          data-testid="input-adjust-note"
        />
      </div>
      {adjust.isError && (
        <div className="text-[12px] text-rose-600" data-testid="text-adjust-error">
          {(adjust.error as Error)?.message ?? "Ukjent feil"}
        </div>
      )}
      <div className="flex justify-end">
        <button
          type="submit"
          disabled={!canSave}
          className="text-sm bg-blue-600 text-white rounded-md px-3 py-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
          data-testid="btn-save-adjust"
        >{adjust.isPending ? t("medlemDetaljDrawer:lagrer") : t("medlemDetaljDrawer:lagreJustering")}</button>
      </div>
    </form>
  );
}

// Reverserings-noter starter alltid med "Reverserer #<id>: ...". Vi
// bruker dette mønsteret både til å plukke ut hvilke rader som allerede
// er reversert, og til å hindre at en reverserings-rad reverseres igjen.
const REVERSAL_PREFIX_RE = /^Reverserer #([^:\s]+):/;

function reversalTargetId(note: string | null): string | null {
  if (!note) return null;
  const m = note.match(REVERSAL_PREFIX_RE);
  return m ? m[1] : null;
}

function ConfirmReverseModal({
  row,
  pending,
  errorMessage,
  onConfirm,
  onCancel,
}: {
  row: LoyaltyLedgerRow;
  pending: boolean;
  errorMessage: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const reversedPoints = -row.points;
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center" data-testid="modal-confirm-reverse">
      <div className="absolute inset-0 bg-black/40" onClick={pending ? undefined : onCancel} />
      <div className="relative bg-white rounded-lg shadow-xl border border-slate-200 w-[420px] max-w-[92vw] p-5 space-y-4">
        <div>
          <div className="text-base font-semibold text-slate-900">Reverser justering?</div>
          <div className="text-[12px] text-slate-500 mt-1">
            {t("medlemDetaljDrawer:detteOppreterEnNyManuelJustering")}{" "}
            <span className="font-semibold tabular-nums">
              {reversedPoints > 0 ? "+" : ""}{reversedPoints.toLocaleString("nb-NO")} poeng
            </span>{" "}
            som nuller ut original-raden.
          </div>
        </div>
        <div className="border border-slate-200 rounded-md p-3 bg-slate-50 text-[12px] space-y-1">
          <div className="text-slate-500 text-[10px] uppercase tracking-wider">Original-justering</div>
          <div className="text-slate-700">{row.note ?? "—"}</div>
          <div className="flex justify-between text-slate-500 text-[11px]">
            <span>{formatLedgerDate(row.createdAt)}</span>
            <span className="tabular-nums font-semibold">
              {row.points > 0 ? "+" : ""}{row.points.toLocaleString("nb-NO")} poeng
            </span>
          </div>
        </div>
        {errorMessage && (
          <div className="text-[12px] text-rose-600" data-testid="text-reverse-error">{errorMessage}</div>
        )}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={pending}
            className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 text-slate-700 disabled:opacity-50"
            data-testid="btn-cancel-reverse"
          >{t("medlemDetaljDrawer:avbryt")}<//button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={pending}
            className="text-sm bg-rose-600 text-white rounded-md px-3 py-1.5 hover:bg-rose-700 disabled:opacity-50"
            data-testid="btn-confirm-reverse"
          >{pending ? "Reverserer…" : "Reverser justering"}</button>
        </div>
      </div>
    </div>
  );
}

function LedgerList({
  rows,
  customerId,
  onSaved,
}: {
  rows: LoyaltyLedgerRow[];
  customerId: string | null;
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const [confirmRow, setConfirmRow] = useState<LoyaltyLedgerRow | null>(null);

  const reversedIds = useMemo(() => {
    const set = new Set<string>();
    for (const r of rows) {
      const target = reversalTargetId(r.note);
      if (target) set.add(target);
    }
    return set;
  }, [rows]);

  const reverse = useMutation({
    mutationFn: (row: LoyaltyLedgerRow) => {
      if (!customerId) throw new Error("Mangler kunde-id");
      const note = `Reverserer #${row.id}: ${row.note ?? ""}`.trim();
      return adminModulesApi.loyaltyAdjustCustomer(customerId, {
        points: -row.points,
        note,
      });
    },
    onSuccess: (_data, row) => {
      toast({
        title: "Justering reversert",
        description: `${-row.points > 0 ? "+" : ""}${(-row.points).toLocaleString("nb-NO")} poeng lagt til ledger`,
      });
      setConfirmRow(null);
      onSaved();
    },
    onError: (err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      toast({ title: "Reversering feilet", description: message, variant: "destructive" });
    },
  });

  if (rows.length === 0) {
    return (
      <div className="text-[12px] text-slate-500 px-3 py-4 border border-dashed border-slate-200 rounded-md text-center" data-testid="state-ledger-empty">
        {t("medlemDetaljDrawer:ingenLedgerAktivitetEnnaa")}
      </div>
    );
  }
  return (
    <>
      <ul className="divide-y divide-slate-100 border border-slate-100 rounded-md" data-testid="list-ledger">
        {rows.map((row) => {
          const positive = row.points > 0;
          const isReversal = reversalTargetId(row.note) !== null;
          const isReversed = reversedIds.has(row.id);
          const canReverse = row.eventKind === "manual_adjust" && !isReversal && !isReversed && !!customerId;
          return (
            <li key={row.id} className="px-3 py-2 flex items-start gap-3" data-testid={`row-ledger-${row.id}`}>
              <span
                className={`text-[10px] font-semibold px-2 py-0.5 rounded uppercase tracking-wider ${eventTone[row.eventKind] ?? "bg-slate-100 text-slate-600"}`}
                data-testid={`badge-ledger-kind-${row.id}`}
              >
                {eventLabel[row.eventKind] ?? row.eventKind}
              </span>
              <div className="flex-1 min-w-0">
                <div
                  className={`text-[12px] truncate ${isReversed ? "line-through text-slate-400" : "text-slate-700"}`}
                  title={row.note ?? ""}
                  data-testid={`text-ledger-note-${row.id}`}
                >
                  {row.note ?? "—"}
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5 flex items-center gap-2">
                  <span>{formatLedgerDate(row.createdAt)}</span>
                  {isReversed && (
                    <span
                      className="text-[10px] font-semibold uppercase tracking-wider text-rose-600"
                      data-testid={`badge-ledger-reversed-${row.id}`}
                    >Reversert</span>
                  )}
                </div>
              </div>
              <div className="text-right shrink-0 flex flex-col items-end gap-1">
                <div
                  className={`text-sm font-semibold tabular-nums ${isReversed ? "line-through text-slate-400" : positive ? "text-emerald-700" : "text-rose-700"}`}
                  data-testid={`text-ledger-points-${row.id}`}
                >{positive ? "+" : ""}{row.points.toLocaleString("nb-NO")}</div>
                <div className="text-[10px] text-slate-500 tabular-nums">Saldo {row.balanceAfter.toLocaleString("nb-NO")}</div>
                {row.eventKind === "manual_adjust" && (row.adminUserName || row.adminUserId) && (
                  <div
                    className="text-[10px] text-slate-600"
                    data-testid={`text-ledger-admin-${row.id}`}
                  >
                    Justert av {row.adminUserName ?? row.adminUserId}
                  </div>
                )}
                {canReverse && (
                  <button
                    type="button"
                    onClick={() => setConfirmRow(row)}
                    className="text-[11px] text-rose-600 font-medium hover:underline"
                    data-testid={`btn-reverse-${row.id}`}
                  >Reverser</button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {confirmRow && (
        <ConfirmReverseModal
          row={confirmRow}
          pending={reverse.isPending}
          errorMessage={reverse.isError ? ((reverse.error as Error)?.message ?? "Ukjent feil") : null}
          onConfirm={() => reverse.mutate(confirmRow)}
          onCancel={() => {
            if (reverse.isPending) return;
            reverse.reset();
            setConfirmRow(null);
          }}
        />
      )}
    </>
  );
}

export function MedlemDetaljDrawerOverlay({ onClose, record }: { onClose: () => void; record?: MedlemRecord }) {
  useEscClose(onClose);
  const r = record ?? standardRecord;
  const qc = useQueryClient();
  const ledgerQ = useLoyaltyCustomerLedger(record?.id ?? null, 100);
  const [adjustOpen, setAdjustOpen] = useState(false);

  // Server-snapshot er sannhets-kilden for poeng/livstid. Faller tilbake
  // til record-en (RFM-estimat) hvis ingen ledger-data finnes ennå.
  const liveBalance = ledgerQ.data?.balance ?? null;
  const liveLifetime = ledgerQ.data?.lifetimePoints ?? null;
  const ledgerRows = ledgerQ.data?.history ?? [];

  const refetchLedger = () => {
    qc.invalidateQueries({ queryKey: ["/api/admin/loyalty/customers/ledger", record?.id ?? null] });
  };

  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-medlem-detalj">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-medlem-detalj" />
      <div className="absolute right-0 top-0 bottom-0 w-[560px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid="drawer-medlem-detalj">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-blue-600 text-white text-[12px] grid place-items-center font-semibold">{r.initialer}</div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-semibold text-slate-900" data-testid="text-medlem-navn">{r.navn}</span>
                <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${nivaPill[r.niva]}`}>{r.niva}</span>
              </div>
              <div className="text-[12px] text-slate-500 mt-0.5">Sist aktiv {r.siste}</div>
            </div>
          </div>
          <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-drawer">Lukk</button>
        </div>

        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          <section className="grid grid-cols-3 gap-4">
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Saldo</div>
              <div className="text-[22px] font-semibold text-slate-900 tabular-nums" data-testid="text-medlem-poeng">
                {liveBalance !== null ? liveBalance.toLocaleString("nb-NO") : ledgerQ.isLoading ? "…" : r.poeng.toLocaleString("nb-NO")}
              </div>
              {liveBalance === null && !ledgerQ.isLoading && (
                <div className="text-[10px] text-slate-400 mt-0.5">RFM-estimat</div>
              )}
            </div>
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Livstidspoeng</div>
              <div className="text-[22px] font-semibold text-slate-900 tabular-nums" data-testid="text-medlem-lifetime">
                {liveLifetime !== null ? liveLifetime.toLocaleString("nb-NO") : ledgerQ.isLoading ? "…" : "—"}
              </div>
            </div>
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Livstidsverdi</div>
              <div className="text-[22px] font-semibold text-blue-600 tabular-nums">{r.livstid}</div>
            </div>
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">{t("medlemDetaljDrawer:tilNesteNivaa")}</div>
            <div className="flex items-center gap-3">
              <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                <div className="h-full bg-blue-600" style={{ width: `${r.progress}%` }} />
              </div>
              <span className="text-[12px] tabular-nums text-slate-600 w-32 text-right">{r.nesteNiva === "—" ? t("medlemDetaljDrawer:toppNivaa") : `${r.progress}% → ${r.nesteNiva}`}</span>
            </div>
          </section>

          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="text-[11px] tracking-wider text-slate-500 uppercase">Poeng-historikk (siste 100)</div>
              {!adjustOpen && record && (
                <button
                  type="button"
                  onClick={() => setAdjustOpen(true)}
                  className="text-[11px] text-blue-600 font-medium hover:underline"
                  data-testid="btn-open-adjust"
                >+ Juster saldo</button>
              )}
            </div>
            {adjustOpen && record && (
              <AdjustForm
                customerId={record.id}
                onClose={() => setAdjustOpen(false)}
                onSaved={refetchLedger}
              />
            )}
            {ledgerQ.isLoading && (
              <div className="text-[12px] text-slate-500 px-3 py-4 border border-dashed border-slate-200 rounded-md text-center" data-testid="state-ledger-loading">
                Henter ledger…
              </div>
            )}
            {ledgerQ.isError && (
              <div className="text-[12px] text-rose-600 px-3 py-2 border border-rose-200 bg-rose-50 rounded-md" data-testid="state-ledger-error">
                Feil: {(ledgerQ.error as Error).message}
              </div>
            )}
            {ledgerQ.isSuccess && (
              <LedgerList rows={ledgerRows} customerId={record?.id ?? null} onSaved={refetchLedger} />
            )}
          </section>
        </div>

        <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60">
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 text-slate-700" data-testid="btn-vis-historikk">Vis historikk</button>
          <button className="text-sm bg-blue-600 text-white rounded-md px-3 py-1.5 hover:bg-blue-700" data-testid="btn-send-tilbud">Send tilbud</button>
        </div>
      </div>
    </div>
  );
}

export default function MedlemDetaljDrawer() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <MedlemDetaljDrawerOverlay onClose={() => {}} />
    </div>
  );
}
