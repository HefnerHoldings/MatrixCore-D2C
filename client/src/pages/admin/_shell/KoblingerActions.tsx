import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { useEscClose } from "./_shell";
import { adminModulesApi, SourceHealthTestResult } from "@/hooks/useAdminApi";
import { useTranslation } from "react-i18next";

// Felles overlay-bakgrunn brukt av begge dialogene. Klikk utenfor lukker.
// Fokus-håndtering: når dialogen åpnes flyttes tastatur-fokus inn i panelet,
// Tab/Shift+Tab holdes innenfor (focus trap), og ved lukking returnerer fokus
// til elementet som åpnet dialogen. Dette gjør modal-oppførselen konsistent
// med `aria-modal="true"` for tastatur- og skjermleser-brukere.
function Overlay({ onClose, children, label }: { onClose: () => void; children: React.ReactNode; label: string }) {
  useEscClose(onClose);
  const panelRef = useRef<HTMLDivElement>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    // Husk hvilket element som hadde fokus før dialogen åpnet, så vi kan
    // returnere dit ved lukking (anbefalt mønster for tilgjengelige modaler).
    previouslyFocusedRef.current = document.activeElement as HTMLElement | null;

    // Flytt fokus inn i dialogen: foretrekk lukkeknappen, fall tilbake på
    // selve panelet (som har tabIndex=-1 for å være fokuserbart).
    const panel = panelRef.current;
    if (panel) {
      const lukk = panel.querySelector<HTMLElement>('[data-testid="btn-dialog-close"]');
      (lukk ?? panel).focus();
    }

    return () => {
      previouslyFocusedRef.current?.focus?.();
    };
  }, []);

  // Fang Tab/Shift+Tab så fokus aldri forlater dialogen mens den er åpen.
  function handleKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key !== "Tab") return;
    const panel = panelRef.current;
    if (!panel) return;
    const fokuserbare = panel.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    );
    if (fokuserbare.length === 0) {
      e.preventDefault();
      panel.focus();
      return;
    }
    const first = fokuserbare[0];
    const last = fokuserbare[fokuserbare.length - 1];
    const aktiv = document.activeElement as HTMLElement | null;
    if (e.shiftKey && aktiv === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && aktiv === last) {
      e.preventDefault();
      first.focus();
    }
  }

  return (
    <div
      className="fixed inset-0 z-[110] flex items-start justify-center pt-[10vh] px-4"
      style={{ background: "rgba(5,5,8,0.62)", backdropFilter: "blur(6px)" }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      role="dialog"
      aria-modal="true"
      aria-label={label}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        onKeyDown={handleKeyDown}
        className="w-full max-w-[760px] rounded-xl overflow-hidden outline-none"
        style={{
          background: "linear-gradient(180deg, #0e0e13 0%, #08080c 100%)",
          boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.08), 0 30px 80px -20px rgba(0,0,0,0.8)",
        }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>
  );
}

function DialogHeader({ title, subtitle, onClose }: { title: string; subtitle?: string; onClose: () => void }) {
  return (
    <div className="flex items-start justify-between px-5 py-4 border-b border-white/5">
      <div>
        <div className="text-[10px] font-mono tracking-[0.25em] text-zinc-500 uppercase">matrixCORE</div>
        <div className="text-[15px] font-semibold text-zinc-100 mt-1">{title}</div>
        {subtitle && <div className="text-[12px] text-zinc-400 mt-0.5">{subtitle}</div>}
      </div>
      <button
        type="button"
        onClick={onClose}
        className="text-zinc-500 hover:text-zinc-200 text-lg leading-none px-2 py-1"
        aria-label="Lukk"
        data-testid="btn-dialog-close"
      >
        ×
      </button>
    </div>
  );
}

// =================== NY KOBLING ===================

type SetupStatus = "klar" | "manuell" | "kommer";

type KoblingsType = {
  id: string;
  navn: string;
  beskrivelse: string;
  kategori: "Nettbutikk" | t("koblingerActions:markedsfoering") | "Infrastruktur" | "E-post & SMS";
  status: SetupStatus;
  // Hva som skjer ved klikk (én av disse må være satt for status="klar"|"manuell")
  navigateTo?: string;
  openWooPanel?: boolean;
  openFrontWizard?: boolean;
};

const KATALOG: KoblingsType[] = [
  // --- Nettbutikker ---
  {
    id: "ny-front",
    navn: "Ny nettbutikk-front",
    beskrivelse: "Sett opp en ny butikk-front med firma, domene, betaling og e-post i én flyt.",
    kategori: "Nettbutikk",
    status: "klar",
    openFrontWizard: true,
  },
  {
    id: "woocommerce",
    navn: "WooCommerce-tilkobling",
    beskrivelse: t("koblingerActions:kobleEnEksisterendeWoocommerceButikk"),
    kategori: "Nettbutikk",
    status: "klar",
    openWooPanel: true,
  },
  {
    id: "shopify",
    navn: "Shopify",
    beskrivelse: "OAuth-tilkobling for Shopify-butikker.",
    kategori: "Nettbutikk",
    status: "kommer",
  },
  {
    id: "magento",
    navn: "Magento",
    beskrivelse: "REST-API-tilkobling for Magento 2.",
    kategori: "Nettbutikk",
    status: "kommer",
  },
  {
    id: "bigcommerce",
    navn: "BigCommerce",
    beskrivelse: "API-tilkobling for BigCommerce-butikker.",
    kategori: "Nettbutikk",
    status: "kommer",
  },
  {
    // CSV-import er IKKE implementert i nåværende build — KilderPane viser
    // banner "CSV-import er ikke aktivert / Det finnes ingen CSV-importør i
    // nåværende build". Denne oppføringen må derfor være "kommer", ikke
    // "manuell", ellers lover vi noe brukeren ikke kan fullføre.
    id: "custom-csv",
    navn: "CSV-import",
    beskrivelse: "Last opp ordre og produkter fra en CSV-fil.",
    kategori: "Nettbutikk",
    status: "kommer",
  },

  // --- Markedsføring ---
  {
    id: "meta",
    navn: "Meta — Facebook & Instagram",
    beskrivelse: t("koblingerActions:kobleAnnonseKontoOgSpor"),
    kategori: t("koblingerActions:markedsfoering"),
    status: "manuell",
    navigateTo: "/admin/koblinger?hub=marked&source=meta",
  },
  {
    id: "google",
    navn: "Google Ads & Analytics",
    beskrivelse: t("koblingerActions:kobleAnnonseKontoOgBesoeks"),
    kategori: t("koblingerActions:markedsfoering"),
    status: "manuell",
    navigateTo: "/admin/koblinger?hub=marked&source=google",
  },
  {
    id: "tiktok",
    navn: "TikTok Ads",
    beskrivelse: t("koblingerActions:kobleAnnonseKontoOgSpor2"),
    kategori: t("koblingerActions:markedsfoering"),
    status: "manuell",
    navigateTo: "/admin/koblinger?hub=marked&source=tiktok",
  },
  {
    id: "klaviyo",
    navn: "Klaviyo",
    beskrivelse: t("koblingerActions:sendAutomatiskeEPosterOg"),
    kategori: t("koblingerActions:markedsfoering"),
    status: "kommer",
  },

  // --- Infrastruktur ---
  {
    id: "webhook",
    navn: "Webhook",
    beskrivelse: t("koblingerActions:laEksternePlattformerVarsleMatrixcore"),
    kategori: "Infrastruktur",
    status: "klar",
    navigateTo: "/admin/koblinger/webhooks",
  },
  {
    id: "apinokkel",
    navn: t("koblingerActions:aPINoekkel"),
    beskrivelse: t("koblingerActions:generRNoeklerSaaAndre"),
    kategori: "Infrastruktur",
    status: "klar",
    navigateTo: "/admin/koblinger/apinokler",
  },

  // --- E-post & SMS ---
  {
    id: "resend",
    navn: "Resend (e-post)",
    beskrivelse: "Send transaksjonelle e-poster (ordre-bekreftelser, varsler).",
    kategori: "E-post & SMS",
    status: "manuell",
    navigateTo: "/admin/instillinger?tab=email",
  },
  {
    id: "twilio",
    navn: "Twilio (SMS)",
    beskrivelse: t("koblingerActions:sendSmsVarslerTilKunder"),
    kategori: "E-post & SMS",
    status: "manuell",
    navigateTo: "/admin/instillinger?tab=sms",
  },
];

function statusBadge(status: SetupStatus, t: (k: string) => string): { label: string; bg: string; color: string } {
  if (status === "klar") return { label: t("adminPages.koblingerActions.badgeReady"), bg: "rgba(16,185,129,0.12)", color: "#10B981" };
  if (status === "manuell") return { label: t("adminPages.koblingerActions.badgeManual"), bg: "rgba(245,158,11,0.12)", color: "#F59E0B" };
  return { label: t("adminPages.koblingerActions.badgeNotEnabled"), bg: "rgba(148,163,184,0.10)", color: "#94A3B8" };
}

export function NyKoblingDialog({
  onClose,
  onOpenFrontWizard,
  onOpenWooPanel,
}: {
  onClose: () => void;
  onOpenFrontWizard: () => void;
  onOpenWooPanel: () => void;
}) {
  const { t } = useTranslation();
  const [, navigate] = useLocation();
  const [filter, setFilter] = useState<"alle" | "Nettbutikk" | t("koblingerActions:markedsfoering") | "Infrastruktur" | "E-post & SMS">("alle");

  const items = useMemo(
    () => (filter === "alle" ? KATALOG : KATALOG.filter((k) => k.kategori === filter)),
    [filter],
  );

  function handleClick(item: KoblingsType) {
    if (item.status === "kommer") return; // ikke-aktiv
    if (item.openFrontWizard) {
      onClose();
      onOpenFrontWizard();
      return;
    }
    if (item.openWooPanel) {
      onClose();
      onOpenWooPanel();
      return;
    }
    if (item.navigateTo) {
      onClose();
      navigate(item.navigateTo);
    }
  }

  const kategorier: ("alle" | KoblingsType["kategori"])[] = [
    "alle",
    "Nettbutikk",
    t("koblingerActions:markedsfoering"),
    "Infrastruktur",
    "E-post & SMS",
  ];

  return (
    <Overlay onClose={onClose} label={t("adminPages.koblingerActions.newConnTitle")}>
      <DialogHeader
        title={t("adminPages.koblingerActions.newConnTitle")}
        subtitle={t("adminPages.koblingerActions.newConnSubtitle")}
        onClose={onClose}
      />

      <div className="px-5 pt-4 pb-3 border-b border-white/5 flex items-center gap-2 flex-wrap">
        {kategorier.map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setFilter(k)}
            className="text-[10px] font-mono tracking-wider px-3 py-1.5 rounded-md transition"
            style={{
              background: filter === k ? "rgba(255,255,255,0.10)" : "rgba(255,255,255,0.03)",
              color: filter === k ? "#fafafa" : "#a1a1aa",
              boxShadow: filter === k ? "inset 0 0 0 1px rgba(255,255,255,0.15)" : "inset 0 0 0 1px rgba(255,255,255,0.05)",
            }}
            data-testid={`filter-kategori-${k}`}
          >
            {k.toUpperCase()}
          </button>
        ))}
      </div>

      <div className="max-h-[55vh] overflow-y-auto p-3" data-testid="list-koblings-katalog">
        <div className="grid grid-cols-2 gap-2">
          {items.map((item) => {
            const badge = statusBadge(item.status, t);
            const aktiv = item.status !== "kommer";
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleClick(item)}
                disabled={!aktiv}
                className="text-left p-3 rounded-md transition disabled:cursor-not-allowed"
                style={{
                  background: "rgba(255,255,255,0.02)",
                  boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.05)",
                  opacity: aktiv ? 1 : 0.55,
                }}
                onMouseEnter={(e) => {
                  if (aktiv) e.currentTarget.style.background = "rgba(255,255,255,0.05)";
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = "rgba(255,255,255,0.02)";
                }}
                data-testid={ t("koblingerActions:btnVelgKoblingItemid", { itemid: item.id })}
              >
                <div className="flex items-start justify-between gap-2 mb-1.5">
                  <div className="text-[13px] font-semibold text-zinc-100 leading-tight">{item.navn}</div>
                  <span
                    className="text-[8px] font-mono tracking-wider px-1.5 py-0.5 rounded shrink-0"
                    style={{ background: badge.bg, color: badge.color }}
                  >
                    {badge.label}
                  </span>
                </div>
                <div className="text-[11px] text-zinc-400 leading-snug">{item.beskrivelse}</div>
                <div className="text-[9px] font-mono tracking-wider text-zinc-600 mt-2 uppercase">
                  {item.kategori}
                </div>
              </button>
            );
          })}
        </div>
        {items.length === 0 && (
          <div className="text-center py-8 text-[12px] text-zinc-500">{t("adminPages.koblingerActions.noResults")}</div>
        )}
      </div>

      <div className="border-t border-white/5 px-5 py-2.5 flex items-center justify-between text-[10px] font-mono text-zinc-500 tracking-wider">
        <span>{items.length} {items.length === 1 ? t("adminPages.koblingerActions.options") : t("adminPages.koblingerActions.optionsPlural")}</span>
        <span>{t("adminPages.koblingerActions.clickToStart")}</span>
      </div>
    </Overlay>
  );
}

// =================== TEST ALLE SYNCER ===================

type TestbarKilde = { id: string; navn: string };

type TestState =
  | { fase: "venter" }
  // `nummer` er 1-basert posisjon i køen (hvilken kilde testes nå),
  // `fullført` er antall faktisk ferdig (brukes til progress-bar bredde).
  | { fase: "kjoerer"; nummer: number; fullført: number; total: number; nåværende: string }
  | { fase: "ferdig"; resultater: SourceHealthTestResult[] };

export function TestAlleDialog({
  onClose,
  kilder,
}: {
  onClose: () => void;
  kilder: TestbarKilde[];
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [state, setState] = useState<TestState>({ fase: "venter" });
  const cancelRef = useRef(false);

  // Stopp alle pågående tester hvis brukeren lukker dialogen midt i en runde.
  useEffect(() => {
    return () => {
      cancelRef.current = true;
    };
  }, []);

  async function startTest() {
    if (kilder.length === 0) return;
    // Re-entry-guard: hvis brukeren raskt dobbeltklikker "Start" eller "Test
    // igjen" mens en runde allerede kjører, ignorer det andre kallet — ellers
    // ville to løkker oppdatert state samtidig og gitt rotete resultater.
    if (state.fase === t("koblingerActions:kjoerer")) return;
    cancelRef.current = false;
    const resultater: SourceHealthTestResult[] = [];
    for (let i = 0; i < kilder.length; i++) {
      if (cancelRef.current) return;
      const k = kilder[i];
      // `nummer = i + 1` (1-basert posisjon brukeren leser),
      // `fullført = i` (antall ferdige FØR vi starter denne — bar fyller seg
      // gradvis: 0% under første, voksende etter hvert som hver fullføres).
      setState({
        fase: t("koblingerActions:kjoerer"),
        nummer: i + 1,
        fullført: i,
        total: kilder.length,
        nåværende: k.navn,
      });
      try {
        const result = await adminModulesApi.testSourceHealthNow(k.id);
        resultater.push(result);
      } catch (err) {
        resultater.push({
          sourceId: k.id,
          sourceName: k.navn,
          status: "crit",
          note: err instanceof Error ? err.message : String(err),
          durationMs: 0,
        });
      }
    }
    if (cancelRef.current) return;
    // Refresh alle helse-relaterte queries så hub-en oppdaterer prikkene.
    await qc.invalidateQueries({ queryKey: ["/api/admin/sources/health-summary"] });
    await qc.invalidateQueries({ queryKey: ["/api/admin/sidebar-counts"] });
    setState({ fase: "ferdig", resultater });
  }

  const sammendrag = useMemo(() => {
    if (state.fase !== "ferdig") return null;
    const ok = state.resultater.filter((r) => r.status === "ok").length;
    const warn = state.resultater.filter((r) => r.status === "warn").length;
    const crit = state.resultater.filter((r) => r.status === "crit").length;
    return { ok, warn, crit, total: state.resultater.length };
  }, [state]);

  return (
    <Overlay onClose={onClose} label={t("adminPages.koblingerActions.testAllTitle")}>
      <DialogHeader
        title={t("adminPages.koblingerActions.testAllTitle")}
        subtitle={
          kilder.length === 0
            ? t("adminPages.koblingerActions.testAllNoSources")
            : (kilder.length === 1
                ? t("adminPages.koblingerActions.testAllSubtitle", { count: kilder.length })
                : t("adminPages.koblingerActions.testAllSubtitlePlural", { count: kilder.length }))
        }
        onClose={onClose}
      />

      <div className="p-5 space-y-4">
        {state.fase === "venter" && (
          <>
            <div className="text-[12px] text-zinc-400">
              {t("adminPages.koblingerActions.testAllIntro")}
            </div>
            {kilder.length > 0 && (
              <div className="border border-white/5 rounded-md p-3 max-h-[28vh] overflow-y-auto">
                <div className="text-[10px] font-mono tracking-wider text-zinc-500 uppercase mb-2">{t("adminPages.koblingerActions.willTest")}</div>
                <ul className="space-y-1">
                  {kilder.map((k) => (
                    <li key={k.id} className="text-[12px] text-zinc-300 font-mono" data-testid={`text-kilde-${k.id}`}>
                      • {k.navn}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="text-[11px] font-mono tracking-wider px-3 py-1.5 rounded-md text-zinc-400 hover:text-zinc-200"
                data-testid="btn-avbryt-test"
              >
                {t("adminPages.koblingerActions.cancel")}
              </button>
              <button
                type="button"
                onClick={startTest}
                disabled={kilder.length === 0}
                className="text-[11px] font-mono tracking-wider px-4 py-1.5 rounded-md text-white disabled:opacity-40"
                style={{ background: "#10B981" }}
                data-testid="btn-start-test"
              >
                {t("adminPages.koblingerActions.startTest")}
              </button>
            </div>
          </>
        )}

        {state.fase === "kjoerer" && (
          <div className="space-y-3" data-testid="status-test-running">
            <div className="text-[12px] text-zinc-300">
              {t("adminPages.koblingerActions.checkingSource", { n: state.nummer, total: state.total })} <span className="font-mono text-emerald-400">{state.nåværende}</span> …
            </div>
            <div className="w-full h-2 rounded-full overflow-hidden" style={{ background: "rgba(255,255,255,0.06)" }}>
              <div
                className="h-full transition-all"
                style={{
                  width: `${Math.round((state.fullført / state.total) * 100)}%`,
                  background: "#10B981",
                }}
              />
            </div>
            <div className="text-[10px] font-mono tracking-wider text-zinc-500 text-center">
              {t("adminPages.koblingerActions.doneOf", { done: state.fullført, total: state.total })}
            </div>
          </div>
        )}

        {state.fase === "ferdig" && sammendrag && (
          <div className="space-y-3" data-testid="status-test-done">
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-md p-3 text-center" style={{ background: "rgba(16,185,129,0.10)" }}>
                <div className="text-[9px] font-mono tracking-wider text-emerald-400 uppercase">{t("adminPages.koblingerActions.ok")}</div>
                <div className="text-2xl font-semibold text-emerald-400 mt-1" data-testid="text-resultat-ok">{sammendrag.ok}</div>
              </div>
              <div className="rounded-md p-3 text-center" style={{ background: "rgba(245,158,11,0.10)" }}>
                <div className="text-[9px] font-mono tracking-wider text-amber-400 uppercase">{t("adminPages.koblingerActions.slow")}</div>
                <div className="text-2xl font-semibold text-amber-400 mt-1" data-testid="text-resultat-warn">{sammendrag.warn}</div>
              </div>
              <div className="rounded-md p-3 text-center" style={{ background: "rgba(244,63,94,0.10)" }}>
                <div className="text-[9px] font-mono tracking-wider text-rose-400 uppercase">{t("adminPages.koblingerActions.failed")}</div>
                <div className="text-2xl font-semibold text-rose-400 mt-1" data-testid="text-resultat-crit">{sammendrag.crit}</div>
              </div>
            </div>
            <div className="border border-white/5 rounded-md max-h-[35vh] overflow-y-auto divide-y divide-white/5">
              {state.resultater.map((r) => {
                const farge = r.status === "ok" ? "#10B981" : r.status === "warn" ? "#F59E0B" : "#F43F5E";
                return (
                  <div key={r.sourceId} className="p-2.5 flex items-start gap-3" data-testid={`row-resultat-${r.sourceId}`}>
                    <span
                      className="inline-block w-2 h-2 rounded-full mt-1.5 shrink-0"
                      style={{ background: farge, boxShadow: `0 0 6px ${farge}` }}
                    />
                    <div className="flex-1 min-w-0">
                      <div className="text-[12px] text-zinc-100 font-medium truncate">{r.sourceName}</div>
                      <div className="text-[11px] text-zinc-500 mt-0.5">{r.note}</div>
                    </div>
                    <div className="text-[10px] font-mono text-zinc-500 shrink-0">{r.durationMs} ms</div>
                  </div>
                );
              })}
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setState({ fase: "venter" })}
                className="text-[11px] font-mono tracking-wider px-3 py-1.5 rounded-md text-zinc-300 hover:text-white"
                style={{ boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.10)" }}
                data-testid="btn-test-igjen"
              >
                {t("adminPages.koblingerActions.testAgain")}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="text-[11px] font-mono tracking-wider px-4 py-1.5 rounded-md text-white"
                style={{ background: "#10B981" }}
                data-testid="btn-lukk-resultater"
              >
                {t("adminPages.koblingerActions.close")}
              </button>
            </div>
          </div>
        )}
      </div>
    </Overlay>
  );
}
