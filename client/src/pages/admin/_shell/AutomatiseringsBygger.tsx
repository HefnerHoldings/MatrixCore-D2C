// Task #636 — Visuell flow-bygger med ekte runtime-engine bak.
// CRUD via /api/admin/automation/flows + "Kjør nå" via
// /api/admin/automation/flows/:id/run. Run-history vises fra
// /api/admin/automation/runs?kind=automation_flow&referenceId=<id>.
//
// Task #641 — Drag-and-drop canvas: admin tegner triggere → handlinger
// (med if/else-forgrening) visuelt og lagrer rett mot
// automation_flows.nodes/.edges. Engine (walkGraph i runner-fila)
// traverserer grafen, så nodene må ha `type: 'trigger'|'action'|'branch'`
// + `kind` + `config`. Branch-noder evalueres på `{ field, equals }`
// i config og edges fra branch-noder bærer en `branch: 'true'|'false'`-
// markør. Vi legger på `x/y/label` for canvas-rendering — runner
// ignorerer disse feltene. Etter "Kjør nå" leser vi siste run-detaljer
// og fargelegger noder som faktisk ble besøkt.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { HubTabs, AUTOMATISERING_HUB_TABS } from "./HubTabs";
import { useQueryClient } from "@tanstack/react-query";
import {
  NerveShell, KpiCard, AiInsightRow, Card, StatusPill, ACCENTS, matrixcoreNav, runStatusPill,
} from "./_shell";
import {
  useAutomationFlows, useAutomationRuns, adminModulesApi,
  type AutomationFlowRow, type AutomationRunRow,
} from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.cyan;

const TRIGGERS = [
  { value: "manual", label: t("automatiseringsBygger:manuellUtloesesFraKjoerNaa") },
  { value: "order_created", label: "Ordre opprettet" },
  { value: "cart_abandoned", label: "Forlatt handlevogn" },
];

function StateNote({ children, testId, tone = "info" }: { children: React.ReactNode; testId: string; tone?: "info" | "warn" }) {
  const cls = tone === "warn" ? "bg-amber-50 border-amber-200 text-amber-800" : "bg-slate-50 border-slate-100 text-slate-500";
  return <div className={`text-[12px] px-3 py-2 border rounded ${cls}`} data-testid={testId}>{children}</div>;
}

function statusTone(s: AutomationRunRow["status"]): "ok" | "warn" | "crit" | "neutral" {
  if (s === "completed") return "ok";
  if (s === "failed") return "crit";
  if (s === "skipped") return "neutral";
  return "warn";
}

function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("nb-NO", { dateStyle: "short", timeStyle: "short" });
  } catch { return iso; }
}

function FlowDrawer({ open, onClose, onSaved, editing }: {
  open: boolean; onClose: () => void; onSaved: () => void; editing: AutomationFlowRow | null;
}) {
  const [name, setName] = useState(editing?.name ?? "");
  const [trigger, setTrigger] = useState(editing?.trigger ?? "manual");
  const [description, setDescription] = useState(editing?.description ?? "");
  const [isActive, setIsActive] = useState(editing?.isActive ?? true);
  // Task #680 — Terskel for streak-varsling: send admin-notifikasjon når
  // flow-en har feilet N påfølgende kjøringer. Lagres på
  // settings.failureStreakThreshold; default 3, klamp [2, 20] (server-side).
  const initialThreshold = (() => {
    const s = editing?.settings as Record<string, unknown> | undefined;
    const v = s && typeof s.failureStreakThreshold === "number" ? s.failureStreakThreshold : 3;
    return Math.max(2, Math.min(20, Math.floor(v)));
  })();
  const [failureStreakThreshold, setFailureStreakThreshold] = useState<number>(initialThreshold);
  // Task #1313 — Pause-bryter for streak-varsling. Lagres på
  // settings.failureStreakAlertsPaused og brukes av runner-en til å
  // hoppe over maybeNotifyFailureStreak helt. Selve flowen kjører
  // som vanlig — det er kun varslingen som er pauset.
  const initialAlertsPaused = (() => {
    const s = editing?.settings as Record<string, unknown> | undefined;
    return s?.failureStreakAlertsPaused === true;
  })();
  const [failureStreakAlertsPaused, setFailureStreakAlertsPaused] = useState<boolean>(initialAlertsPaused);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex" data-testid="overlay-autoflow-drawer">
      <div className="flex-1 bg-black/40" onClick={onClose} />
      <div className="w-[460px] bg-white shadow-2xl p-6 overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold">{editing ? t("automatiseringsBygger:redigerAutomatisering") : "Ny automatisering"}</h2>
          <button onClick={onClose} className="text-slate-500" data-testid="btn-close-autoflow-drawer">✕</button>
        </div>
        <div className="space-y-4">
          <div>
            <label className="text-[11px] tracking-wider uppercase text-slate-500">Navn</label>
            <input value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2" data-testid="input-autoflow-name" />
          </div>
          <div>
            <label className="text-[11px] tracking-wider uppercase text-slate-500">Trigger</label>
            <select value={trigger} onChange={(e) => setTrigger(e.target.value)} className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 bg-white" data-testid="select-autoflow-trigger">
              {TRIGGERS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
          </div>
          <div>
            <label className="text-[11px] tracking-wider uppercase text-slate-500">Beskrivelse</label>
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 min-h-[80px]" data-testid="input-autoflow-desc" />
          </div>
          <label className="flex items-center gap-3 text-sm text-slate-700">
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} data-testid="checkbox-autoflow-active" />
            {t("automatiseringsBygger:aktivRAutomatiseringKjoeresAv")}
          </label>
          <div>
            <label className="text-[11px] tracking-wider uppercase text-slate-500">{t("automatiseringsBygger:varselEtterFeilPaaRad")}</label>
            <input
              type="number"
              min={2}
              max={20}
              value={failureStreakThreshold}
              disabled={failureStreakAlertsPaused}
              onChange={(e) => {
                const n = Math.floor(Number(e.target.value));
                if (Number.isFinite(n)) setFailureStreakThreshold(Math.max(2, Math.min(20, n)));
              }}
              className="mt-1 w-32 text-sm border border-slate-200 rounded-md px-3 py-2 disabled:bg-slate-50 disabled:text-slate-400"
              data-testid="input-autoflow-failure-streak-threshold"
            />
            <div className="text-[11px] text-slate-500 mt-1">{t("automatiseringsBygger:sendAdminVarselNaarFlow")}</div>
            <label className="mt-3 flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={failureStreakAlertsPaused}
                onChange={(e) => setFailureStreakAlertsPaused(e.target.checked)}
                data-testid="checkbox-autoflow-failure-streak-paused"
              />
              Pause streak-varsling
            </label>
            <div className="text-[11px] text-slate-500 mt-1">
              {t("automatiseringsBygger:slaaPaaForTestflowsEller")}
            </div>
          </div>
          {error && <div className="text-[12px] text-rose-600" data-testid="text-autoflow-error">{error}</div>}
          <div className="flex justify-end gap-2 pt-4 border-t">
            <button onClick={onClose} className="text-sm border border-slate-200 rounded-md px-3 py-1.5">{t("automatiseringsBygger:avbryt")}<//button>
            <button
              disabled={!name.trim() || !trigger.trim() || saving}
              onClick={async () => {
                setSaving(true); setError(null);
                try {
                  // Merger inn eksisterende settings så andre nøkler
                  // (f.eks. canvas-areas fra Task #694) ikke overskrives.
                  const existingSettings = (editing?.settings && typeof editing.settings === "object")
                    ? (editing.settings as Record<string, unknown>)
                    : {};
                  const settings = { ...existingSettings, failureStreakThreshold, failureStreakAlertsPaused };
                  const body = { name: name.trim(), trigger, description: description || null, isActive, settings };
                  if (editing) await adminModulesApi.updateAutomationFlow(editing.id, body);
                  else await adminModulesApi.createAutomationFlow(body);
                  onSaved(); onClose();
                } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setSaving(false); }
              }}
              className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5 disabled:opacity-50`}
              data-testid="btn-save-autoflow"
            >{saving ? t("automatiseringsBygger:lagrer") : editing ? t("automatiseringsBygger:lagre") : "Opprett automatisering"}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

// =====================================================================
// Drag-and-drop flow-editor (Task #641)
// =====================================================================
//
// Lagres som JSON-graf rett på automation_flows.nodes/.edges. Engine
// (server/scheduler/automation-flows-runner.ts) bruker `type/kind/config`
// — `x/y/label` er kun UI og ignoreres ved kjøring.

type CanvasNode = {
  id: string;
  type: "trigger" | "action" | "branch" | "delay";
  kind?: string;          // for trigger: "order_created" | "cart_abandoned" | "manual"
                           // for action:  "send_email" | "send_sms" | "log"
                           // for branch:  "if" (kun én variant per nå)
                           // for delay:   "wait" (config: { amount, unit })
  label?: string;
  config?: Record<string, unknown>;
  x: number;
  y: number;
  // Task #689 — Per-node størrelse. Når satt overstyrer disse NODE_W/NODE_H
  // i UI-rendring, edge-tegning og overlap-/snap-beregninger. Lagres på
  // automation_flows.nodes som vanlig — engine ignorerer dem.
  w?: number;
  h?: number;
  // Task #697 — Eksplisitt medlemskap i et område. Settes/nulles automatisk
  // når en node slippes innenfor (eller utenfor) et område, og brukes
  // primært (foran ren geometri-sjekk) ved område-drag og visuell markering
  // slik at gruppering blir forutsigbar og synlig. Engine ignorerer feltet.
  areaId?: string;
};
// `branch` på edge: kun satt for kanter ut av branch-noder. Engine
// følger bare den grenen som matcher evalueringsresultatet.
type CanvasEdge = { from: string; to: string; branch?: "true" | "false" };

// Task #694 — Områder/grupper. Et område er et navngitt, fargekodet
// rektangel som visuelt kan omslutte flere noder. Når område-headeren
// dras, flyttes alle noder hvis bbox ligger inni området ved drag-start
// sammen med rektangelet (delta-flytting). Resize bruker samme
// snap-til-nabo + hjelpelinjer som enkelt-noder. Områdene lagres på
// `automation_flows.settings.areas` (separate fra nodes/edges) slik at
// runner-en — som kun leser nodes/edges + type/kind/config — ignorerer
// dem helt. Engine-feltet «settings» eksisterer allerede i schema og
// passerer rett gjennom PATCH-endepunktet via insertAutomationFlowSchema.
type CanvasArea = {
  id: string;
  name: string;
  color: string;   // hex: "#06b6d4" osv. Headeren bruker den rene fargen,
                    // kroppen får en alpha-tonet versjon (areaBodyBg).
  x: number;
  y: number;
  w: number;
  h: number;
};

// Min-størrelser holder navn lesbart og garanterer plass til minst én
// node + headeren. Tall valgt som multipler av GRID_SIZE (24) slik at
// resize alltid lander på grid uten ekstra justeringer.
const MIN_AREA_W = 240;       // 10 * GRID_SIZE
const MIN_AREA_H = 168;       // 7  * GRID_SIZE — header (28) + node (92) + luft
const DEFAULT_AREA_W = 384;   // 16 * GRID_SIZE — komfortabel for 1–2 nodebredder
const DEFAULT_AREA_H = 240;   // 10 * GRID_SIZE — passer to NODE_H + header
const AREA_HEADER_H = 28;     // høyden på drag-handle-stripen øverst i området

// En liten, kuratert palett — admin slipper å slite med fargevalg, og
// likhet mellom områder blir tydelig (samme farge = samme «tema»).
const AREA_COLORS: Array<{ value: string; label: string }> = [
  { value: "#06b6d4", label: "Cyan" },
  { value: "#10b981", label: t("automatiseringsBygger:groenn") },
  { value: "#a855f7", label: "Lilla" },
  { value: "#f59e0b", label: "Gul" },
  { value: "#ef4444", label: t("automatiseringsBygger:roed") },
  { value: "#64748b", label: "Skifer" },
];
const DEFAULT_AREA_COLOR = AREA_COLORS[0].value;

// Bbox-containment med 0-toleranse — noden må ligge HELT inni området
// for å regnes som medlem ved område-drag. Bevisst strengt: en node som
// stikker ut blir ikke med, slik at admin enkelt kan «trekke ut» en
// node ved å flytte den litt over kanten før område-dragen.
function nodeIsInsideArea(n: CanvasNode, a: CanvasArea): boolean {
  return n.x >= a.x
      && n.y >= a.y
      && n.x + nodeW(n) <= a.x + a.w
      && n.y + nodeH(n) <= a.y + a.h;
}

// Hex-farge → rgba med ~10 % alpha for kropp-bakgrunnen. Holder området
// tydelig synlig uten å maskere noder eller edge-stilene under.
function areaBodyBg(hex: string): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return "rgba(148,163,184,0.10)";
  const num = parseInt(m[1], 16);
  const r = (num >> 16) & 0xff, g = (num >> 8) & 0xff, b = num & 0xff;
  return `rgba(${r}, ${g}, ${b}, 0.10)`;
}

const ACTION_PALETTE: Array<{ kind: string; label: string; icon: string; hint: string }> = [
  { kind: "send_email", label: "Send e-post", icon: "✉", hint: "Resend-integrasjon" },
  { kind: "send_sms",   label: "Send SMS",    icon: "✆", hint: "Twilio-integrasjon" },
  { kind: "log",        label: "Logg / no-op", icon: "≡", hint: "Audit-trail uten side-effekt" },
];
const BRANCH_PALETTE: Array<{ kind: string; label: string; icon: string; hint: string }> = [
  { kind: "if", label: "Sjekk (if/else)", icon: "?", hint: t("automatiseringsBygger:forgrenBasertPaaContextFelt") },
];
// Task #656 — Vent-noder. Engine pauser flow-en på en delay-node og
// scheduler-jobben (`processPendingAutomationStepsJob`) plukker opp
// fortsettelsene når `scheduledAt` har passert. Config: { amount, unit }.
const DELAY_PALETTE: Array<{ kind: string; label: string; icon: string; hint: string }> = [
  { kind: "wait", label: "Vent (timer/dager)", icon: "⏱", hint: t("automatiseringsBygger:sovFlowEnFoerNeste") },
];
const TRIGGER_LABELS: Record<string, string> = {
  manual: "Manuell",
  order_created: "Ordre opprettet",
  cart_abandoned: "Forlatt handlevogn",
};
const NODE_W = 220;
const NODE_H = 92;
// Task #689 — Min-størrelse for resize. Holder etiketten lesbar og
// hindrer at handle-knappen bommer på node-kortet selv på små skjermer.
// 24-deler (3·24 = 72) sikrer at min-verdien fortsatt er på grid.
const MIN_NODE_W = 168;  // 7 * GRID_SIZE
const MIN_NODE_H = 72;   // 3 * GRID_SIZE
// Task #689 — Hjelpere som leser per-node størrelse med fallback til
// standard NODE_W/NODE_H. Brukes i overlap-, snap-, edge- og render-
// beregningene slik at samme kall fungerer for både gamle (uten w/h)
// og nye resizede noder.
function nodeW(n: { w?: number }): number { return n.w ?? NODE_W; }
function nodeH(n: { h?: number }): number { return n.h ?? NODE_H; }

// Task #694 — Generisk «rektangel» som dekker både CanvasNode og
// CanvasArea i snap-/guide-helperne. id er obligatorisk slik at vi
// kan ekskludere det dratte/resizede objektet fra naboliste-iterasjon
// uten å sammenligne på objektreferanse.
type SnapRect = { id: string; x: number; y: number; w?: number; h?: number };
// Task #658 — Snap-til-rutenett. Matcher background-size:24px_24px på
// canvas-en, så noder klikker visuelt mot bakgrunnen og JSON-en holdes ren
// (heltall på 24-grid i stedet for vilkårlige musekoordinater).
const GRID_SIZE = 24;
// Auto-layout kolonne/rad — multipler av GRID_SIZE slik at resultatet
// allerede er snappet. NODE_W=220 → kolonne 264 (11·24) gir 44px luft.
// NODE_H=92  → rad 144 (6·24) gir 52px luft.
const AUTO_COL_W = 264;
const AUTO_ROW_H = 144;
const AUTO_X0 = 48;  // 2 * GRID_SIZE
const AUTO_Y0 = 72;  // 3 * GRID_SIZE

function snapToGrid(v: number): number {
  return Math.max(0, Math.round(v / GRID_SIZE) * GRID_SIZE);
}

// Task #670 — Bounding-box overlap mellom to noder. Etter snap-til-grid
// kan to noder fortsatt havne i overlappende celler hvis brukeren har
// dratt en node nærme en annen — vi bruker dette til både statisk rød
// ring (overlap finnes) og live drag-feedback.
// Task #689 — Bruker nå per-node w/h med fallback til NODE_W/NODE_H slik
// at også resizede noder oppdager kollisjon korrekt.
function nodesOverlap(
  a: { x: number; y: number; w?: number; h?: number },
  b: { x: number; y: number; w?: number; h?: number },
): boolean {
  const aw = nodeW(a), ah = nodeH(a);
  const bw = nodeW(b), bh = nodeH(b);
  return a.x < b.x + bw && b.x < a.x + aw
      && a.y < b.y + bh && b.y < a.y + ah;
}

// Task #685 — Når en node slippes oppå en annen, prøver vi å flytte
// den til nærmeste ledige (kolonne, rad)-celle på auto-layout-griddet
// før vi gir opp og ruller tilbake. BFS-søker utover fra dropp-cellen
// (samme rutenett som autoLayoutNodes bruker), slik at admin ikke får
// en uleselig overlapping graf bare fordi pekeren havnet litt skjevt.
// MAX_BUMP_RADIUS holder søket innenfor 6 celler i hver retning så vi
// ikke kaster noden langt vekk fra der admin hadde tenkt seg.
const MAX_BUMP_RADIUS = 6;
function findFreeGridCell(
  dragged: CanvasNode,
  others: CanvasNode[],
): { x: number; y: number } | null {
  const peers = others.filter((n) => n.id !== dragged.id);
  // Start fra cellen som er nærmest dropp-posisjonen — runder opp/ned
  // til nærmeste auto-layout-celle. Vi tillater negativ kolonne/rad i
  // søket, men klemmer kandidaten til (>= 0, >= 0) før vi sjekker.
  const col0 = Math.round((dragged.x - AUTO_X0) / AUTO_COL_W);
  const row0 = Math.round((dragged.y - AUTO_Y0) / AUTO_ROW_H);
  for (let r = 0; r <= MAX_BUMP_RADIUS; r++) {
    // Sjekker celler i en kvadratisk «ring» med Chebyshev-radius r,
    // sortert slik at vi prøver de nærmeste først (r=0 er bare den
    // ene cellen vi opprinnelig landet i).
    const candidates: Array<{ dc: number; dr: number }> = [];
    if (r === 0) {
      candidates.push({ dc: 0, dr: 0 });
    } else {
      for (let dc = -r; dc <= r; dc++) {
        for (let dr = -r; dr <= r; dr++) {
          if (Math.max(Math.abs(dc), Math.abs(dr)) === r) candidates.push({ dc, dr });
        }
      }
      // Prøv nær-aksene først (mindre Manhattan-avstand) for et mer
      // intuitivt resultat — admin oppfatter små horisontale/vertikale
      // bump som mer naturlige enn diagonale.
      candidates.sort((a, b) => (Math.abs(a.dc) + Math.abs(a.dr)) - (Math.abs(b.dc) + Math.abs(b.dr)));
    }
    for (const { dc, dr } of candidates) {
      // Klemmer (col, row) — ikke (x, y) — slik at kandidaten alltid
      // havner på en faktisk auto-layout-anker; ellers kunne (0,0)
      // havne off-grid nær canvas-kanten.
      const col = Math.max(0, col0 + dc);
      const row = Math.max(0, row0 + dr);
      const x = AUTO_X0 + col * AUTO_COL_W;
      const y = AUTO_Y0 + row * AUTO_ROW_H;
      const probe = { x, y };
      if (peers.every((p) => !nodesOverlap(probe, p))) return probe;
    }
  }
  return null;
}

// Toleranse for snap-guides under drag. Når den dratte nodens kant/midte
// er innenfor disse pikselene fra en annen nodes kant/midte, viser vi
// en stiplet hjelpelinje. 4px gir lett "lim" uten falske positiver.
const GUIDE_TOLERANCE = 4;

// Task #688 — Vi sporer hvilken kant av den dratte noden som faktisk
// låste seg mot hver hjelpelinje, slik at vi kan tegne en markør med
// V/M/H (venstre/midt/høyre) eller T/M/B (topp/midt/bunn) på linjen.
// Når flere kanter snapper til samme linje samtidig (f.eks. både V og M)
// signaliserer vi det med en distinkt farge så det er åpenbart hvorfor
// noden ikke beveger seg lenger.
type VerticalGuideEdge = "V" | "M" | "H";
type HorizontalGuideEdge = "T" | "M" | "B";
// Task #692 — Hver guide vet hvilke nabo-noder som bidro (samme x/y som
// guiden), slik at canvas-renderingen kan ringe inn akkurat de naboene
// admin er på linje med. Når flere noder ligger på samme linje får alle
// en ring og admin ser hele "kjeden".
// Task #699 — Per-nabo lagrer vi også HVILKEN av naboens egne kanter
// (V/M/H eller T/M/B) som faktisk traff hjelpelinjen. Når en nabo har
// ulik bredde/høyde enn den dratte noden er det ikke åpenbart om
// "H"-kanten av draget snappet mot naboens venstre, midt eller høyre
// kant — denne informasjonen lar canvas-renderingen tegne en liten
// markør på naboens matchende kant så hele matchen blir synlig.
type GuideNeighborMatch<E extends string> = { id: string; edges: E[] };
type VerticalGuide = {
  x: number;
  edges: VerticalGuideEdge[];
  neighbors: GuideNeighborMatch<VerticalGuideEdge>[];
};
type HorizontalGuide = {
  y: number;
  edges: HorizontalGuideEdge[];
  neighbors: GuideNeighborMatch<HorizontalGuideEdge>[];
};
type DragGuides = {
  vertical: VerticalGuide[];
  horizontal: HorizontalGuide[];
  draggedX: number;
  draggedY: number;
  draggedW: number;
  draggedH: number;
  // Task #698 — Sekundære hjelpelinjer for medlems-noder under område-
  // drag. Disse inneholder kun rå koordinater (ingen edge-/nabo-meta) og
  // gjengis med tynnere/dottet stil slik at admin ser hvilke individuelle
  // medlemmer som kolliderer med naboer uten at det kveler den primære
  // område-rammen sin signalering.
  memberVertical?: number[];
  memberHorizontal?: number[];
};

const VERTICAL_EDGE_ORDER: VerticalGuideEdge[] = ["V", "M", "H"];
const HORIZONTAL_EDGE_ORDER: HorizontalGuideEdge[] = ["T", "M", "B"];

// Task #693 — Retning for resize. 4 hjørner + 4 kanter, akkurat som
// Figma/Miro. Kant-retninger flytter kun én side; hjørne-retninger
// flytter to. Strengen brukes både som lookup ("e" inkluderer "e",
// "ne" inkluderer både "n" og "e") og som data-attribut/test-id.
type ResizeDir = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

function computeDragGuides(dragged: SnapRect, others: SnapRect[]): DragGuides {
  // Task #688 + #689 — Sporer hvilken kant av den dratte noden som låste
  // seg mot hver hjelpelinje (V/M/H eller T/M/B), og bruker per-node
  // størrelse via nodeW/nodeH slik at resizable noder også gir korrekte
  // guides langs sine egne kanter.
  // Task #694 — Tar nå generisk SnapRect slik at både noder og områder
  // kan beregnes mot hverandre med samme helper.
  // Task #692 — Sporer også hvilke nabo-noder som bidro til hver guide,
  // slik at vi kan tegne en ring rundt akkurat de naboene admin er på
  // linje med (ikke bare en linje uten avsender).
  // Task #699 — Per nabo registrerer vi også hvilke av naboens egne
  // kanter (V/M/H, T/M/B) som faktisk satt i hjelpelinjen. Vi bruker
  // Map<id, Set<edge>> per guide slik at flere kanter på samme nabo
  // (f.eks. "H" + "M" hvis nabo og drag har samme bredde) registreres
  // korrekt.
  type VertEntry = { edges: Set<VerticalGuideEdge>; neighbors: Map<string, Set<VerticalGuideEdge>> };
  type HorzEntry = { edges: Set<HorizontalGuideEdge>; neighbors: Map<string, Set<HorizontalGuideEdge>> };
  const vertMap = new Map<number, VertEntry>();
  const horzMap = new Map<number, HorzEntry>();
  const dw = nodeW(dragged), dh = nodeH(dragged);
  const dragXs: { edge: VerticalGuideEdge; value: number }[] = [
    { edge: "V", value: dragged.x },
    { edge: "M", value: dragged.x + dw / 2 },
    { edge: "H", value: dragged.x + dw },
  ];
  const dragYs: { edge: HorizontalGuideEdge; value: number }[] = [
    { edge: "T", value: dragged.y },
    { edge: "M", value: dragged.y + dh / 2 },
    { edge: "B", value: dragged.y + dh },
  ];
  for (const o of others) {
    if (o.id === dragged.id) continue;
    const ow = nodeW(o), oh = nodeH(o);
    const oXs: { edge: VerticalGuideEdge; value: number }[] = [
      { edge: "V", value: o.x },
      { edge: "M", value: o.x + ow / 2 },
      { edge: "H", value: o.x + ow },
    ];
    const oYs: { edge: HorizontalGuideEdge; value: number }[] = [
      { edge: "T", value: o.y },
      { edge: "M", value: o.y + oh / 2 },
      { edge: "B", value: o.y + oh },
    ];
    for (const dx of dragXs) for (const ox of oXs) {
      if (Math.abs(dx.value - ox.value) <= GUIDE_TOLERANCE) {
        let entry = vertMap.get(ox.value);
        if (!entry) { entry = { edges: new Set(), neighbors: new Map() }; vertMap.set(ox.value, entry); }
        entry.edges.add(dx.edge);
        let neighborEdges = entry.neighbors.get(o.id);
        if (!neighborEdges) { neighborEdges = new Set(); entry.neighbors.set(o.id, neighborEdges); }
        neighborEdges.add(ox.edge);
      }
    }
    for (const dy of dragYs) for (const oy of oYs) {
      if (Math.abs(dy.value - oy.value) <= GUIDE_TOLERANCE) {
        let entry = horzMap.get(oy.value);
        if (!entry) { entry = { edges: new Set(), neighbors: new Map() }; horzMap.set(oy.value, entry); }
        entry.edges.add(dy.edge);
        let neighborEdges = entry.neighbors.get(o.id);
        if (!neighborEdges) { neighborEdges = new Set(); entry.neighbors.set(o.id, neighborEdges); }
        neighborEdges.add(oy.edge);
      }
    }
  }
  const vertical: VerticalGuide[] = [...vertMap.entries()].map(([x, entry]) => ({
    x,
    edges: VERTICAL_EDGE_ORDER.filter((e) => entry.edges.has(e)),
    neighbors: [...entry.neighbors].map(([id, edges]) => ({
      id,
      edges: VERTICAL_EDGE_ORDER.filter((e) => edges.has(e)),
    })),
  }));
  const horizontal: HorizontalGuide[] = [...horzMap.entries()].map(([y, entry]) => ({
    y,
    edges: HORIZONTAL_EDGE_ORDER.filter((e) => entry.edges.has(e)),
    neighbors: [...entry.neighbors].map(([id, edges]) => ({
      id,
      edges: HORIZONTAL_EDGE_ORDER.filter((e) => edges.has(e)),
    })),
  }));
  return {
    vertical,
    horizontal,
    draggedX: dragged.x,
    draggedY: dragged.y,
    draggedW: dw,
    draggedH: dh,
  };
}

// Task #698 — Lette hjelpelinjer for medlems-noder under område-drag.
// Gir kun deduplikerte x-/y-koordinater der minst én av medlemmene
// snapper mot kantene/midten til en utenfor-rekt (annet område eller
// ikke-medlems-node). Vi sporer ikke edge/nabo-metadata her — disse
// linjene er sekundære og rendres i en tynnere stil. Vi filtrerer også
// ut x-/y-verdier som allerede vises som primær (område-)hjelpelinje
// slik at samme linje ikke tegnes to ganger.
function computeMemberDragGuides(
  members: SnapRect[],
  others: SnapRect[],
  excludeX: Set<number>,
  excludeY: Set<number>,
): { vertical: number[]; horizontal: number[] } {
  const vertSet = new Set<number>();
  const horzSet = new Set<number>();
  if (members.length === 0 || others.length === 0) return { vertical: [], horizontal: [] };
  // Pre-bygger member-id-sett så vi raskt kan utelukke medlemmer fra
  // others-listen (de skal ikke snappe mot seg selv eller hverandre).
  const memberIds = new Set(members.map((m) => m.id));
  const filteredOthers = others.filter((o) => !memberIds.has(o.id));
  for (const m of members) {
    const mw = nodeW(m), mh = nodeH(m);
    const mXs = [m.x, m.x + mw / 2, m.x + mw];
    const mYs = [m.y, m.y + mh / 2, m.y + mh];
    for (const o of filteredOthers) {
      const ow = nodeW(o), oh = nodeH(o);
      const oXs = [o.x, o.x + ow / 2, o.x + ow];
      const oYs = [o.y, o.y + oh / 2, o.y + oh];
      for (const mx of mXs) for (const ox of oXs) {
        if (Math.abs(mx - ox) <= GUIDE_TOLERANCE) vertSet.add(ox);
      }
      for (const my of mYs) for (const oy of oYs) {
        if (Math.abs(my - oy) <= GUIDE_TOLERANCE) horzSet.add(oy);
      }
    }
  }
  return {
    vertical: [...vertSet].filter((x) => !excludeX.has(x)),
    horizontal: [...horzSet].filter((y) => !excludeY.has(y)),
  };
}

// Task #689 — Hjelpelinjer mens en node resizes. I motsetning til
// computeDragGuides (som flytter hele bbox-en) er det bare én eller to
// kanter som faktisk beveger seg under en resize. Vi viser derfor kun
// guides for de kantene som er aktive — fastlåste kanter er ikke
// interessante.
// Task #693 — Tar nå en `dir`-parameter slik at resize fra alle åtte
// håndtak (4 hjørner + 4 kanter) får riktige hjelpelinjer:
//   - hasE → høyre-kant + midt-X bidrar
//   - hasW → venstre-kant + midt-X bidrar
//   - hasS → bunn-kant + midt-Y bidrar
//   - hasN → topp-kant + midt-Y bidrar
// `resized` er den live-oppdaterte noden, så resized.x/y/w/h reflekterer
// allerede den pågående resizen.
// Task #688 — Returnerer samme strukturerte form som computeDragGuides
// slik at badgene viser hvilken kant (V/M/H eller T/M/B) som faktisk
// traff. Vi bygger candidate-lister dynamisk basert på `dir` slik at en
// kant som ikke er aktiv (f.eks. V når vi kun resizer fra E) ikke kan
// vises som en guide.
// Task #694 — Tar nå generisk SnapRect så områder kan resizes mot
// andre områder med samme helper (områder bruker kun "se"-håndtak).
// Task #692 — Også resize-guides registrerer hvilke naboer linjen
// matcher mot, slik at ring-rendringen er konsistent uansett om noden
// dras eller resizes.
function computeResizeGuides(
  resized: SnapRect,
  others: SnapRect[],
  dir: ResizeDir,
): DragGuides {
  // Task #699 — Samme nabo-kant-tracking som i computeDragGuides slik at
  // edge-markørene på nabo-noden vises også under resize-snap.
  type VertEntry = { edges: Set<VerticalGuideEdge>; neighbors: Map<string, Set<VerticalGuideEdge>> };
  type HorzEntry = { edges: Set<HorizontalGuideEdge>; neighbors: Map<string, Set<HorizontalGuideEdge>> };
  const vertMap = new Map<number, VertEntry>();
  const horzMap = new Map<number, HorzEntry>();
  const w = nodeW(resized), h = nodeH(resized);
  const hasE = dir.includes("e");
  const hasW = dir.includes("w");
  const hasS = dir.includes("s");
  const hasN = dir.includes("n");
  const resizeXs: { edge: VerticalGuideEdge; value: number }[] = [];
  if (hasW) resizeXs.push({ edge: "V", value: resized.x });
  if (hasE || hasW) resizeXs.push({ edge: "M", value: resized.x + w / 2 });
  if (hasE) resizeXs.push({ edge: "H", value: resized.x + w });
  const resizeYs: { edge: HorizontalGuideEdge; value: number }[] = [];
  if (hasN) resizeYs.push({ edge: "T", value: resized.y });
  if (hasS || hasN) resizeYs.push({ edge: "M", value: resized.y + h / 2 });
  if (hasS) resizeYs.push({ edge: "B", value: resized.y + h });
  for (const o of others) {
    if (o.id === resized.id) continue;
    const ow = nodeW(o), oh = nodeH(o);
    const oXs: { edge: VerticalGuideEdge; value: number }[] = [
      { edge: "V", value: o.x },
      { edge: "M", value: o.x + ow / 2 },
      { edge: "H", value: o.x + ow },
    ];
    const oYs: { edge: HorizontalGuideEdge; value: number }[] = [
      { edge: "T", value: o.y },
      { edge: "M", value: o.y + oh / 2 },
      { edge: "B", value: o.y + oh },
    ];
    for (const rx of resizeXs) for (const ox of oXs) {
      if (Math.abs(rx.value - ox.value) <= GUIDE_TOLERANCE) {
        let entry = vertMap.get(ox.value);
        if (!entry) { entry = { edges: new Set(), neighbors: new Map() }; vertMap.set(ox.value, entry); }
        entry.edges.add(rx.edge);
        let neighborEdges = entry.neighbors.get(o.id);
        if (!neighborEdges) { neighborEdges = new Set(); entry.neighbors.set(o.id, neighborEdges); }
        neighborEdges.add(ox.edge);
      }
    }
    for (const ry of resizeYs) for (const oy of oYs) {
      if (Math.abs(ry.value - oy.value) <= GUIDE_TOLERANCE) {
        let entry = horzMap.get(oy.value);
        if (!entry) { entry = { edges: new Set(), neighbors: new Map() }; horzMap.set(oy.value, entry); }
        entry.edges.add(ry.edge);
        let neighborEdges = entry.neighbors.get(o.id);
        if (!neighborEdges) { neighborEdges = new Set(); entry.neighbors.set(o.id, neighborEdges); }
        neighborEdges.add(oy.edge);
      }
    }
  }
  const vertical: VerticalGuide[] = [...vertMap.entries()].map(([x, entry]) => ({
    x,
    edges: VERTICAL_EDGE_ORDER.filter((e) => entry.edges.has(e)),
    neighbors: [...entry.neighbors].map(([id, edges]) => ({
      id,
      edges: VERTICAL_EDGE_ORDER.filter((e) => edges.has(e)),
    })),
  }));
  const horizontal: HorizontalGuide[] = [...horzMap.entries()].map(([y, entry]) => ({
    y,
    edges: HORIZONTAL_EDGE_ORDER.filter((e) => entry.edges.has(e)),
    neighbors: [...entry.neighbors].map(([id, edges]) => ({
      id,
      edges: HORIZONTAL_EDGE_ORDER.filter((e) => edges.has(e)),
    })),
  }));
  return {
    vertical,
    horizontal,
    draggedX: resized.x,
    draggedY: resized.y,
    draggedW: w,
    draggedH: h,
  };
}

// Task #684 — Når en hjelpelinje (computeDragGuides) ville vist seg for
// venstre/midt/høyre eller topp/midt/bunn, snapper vi posisjonen helt
// presist til den linjen i stedet for til 24 px-rutenettet. Slik blir
// rader og kolonner pikselperfekte uten at brukeren må sikte selv.
// Velger nærmeste guide per akse (innenfor GUIDE_TOLERANCE) og faller
// tilbake til snapToGrid hvis ingen guide finnes.
function snapDragPosition(
  rawX: number,
  rawY: number,
  draggedId: string,
  others: SnapRect[],
): { x: number; y: number } {
  // Task #689 — Bruker den dratte nodens egen w/h så snap-offsetene til
  // midt/høyre/bunn matcher faktisk størrelse hvis noden er resized.
  const dragged = others.find((n) => n.id === draggedId);
  const dw = dragged ? nodeW(dragged) : NODE_W;
  const dh = dragged ? nodeH(dragged) : NODE_H;
  const dragXs = [
    { offset: 0, value: rawX },
    { offset: dw / 2, value: rawX + dw / 2 },
    { offset: dw, value: rawX + dw },
  ];
  const dragYs = [
    { offset: 0, value: rawY },
    { offset: dh / 2, value: rawY + dh / 2 },
    { offset: dh, value: rawY + dh },
  ];
  let bestX: { dist: number; x: number } | null = null;
  let bestY: { dist: number; y: number } | null = null;
  for (const o of others) {
    if (o.id === draggedId) continue;
    const ow = nodeW(o), oh = nodeH(o);
    const oXs = [o.x, o.x + ow / 2, o.x + ow];
    const oYs = [o.y, o.y + oh / 2, o.y + oh];
    for (const dx of dragXs) for (const ox of oXs) {
      const dist = Math.abs(dx.value - ox);
      if (dist <= GUIDE_TOLERANCE && (!bestX || dist < bestX.dist)) {
        bestX = { dist, x: ox - dx.offset };
      }
    }
    for (const dy of dragYs) for (const oy of oYs) {
      const dist = Math.abs(dy.value - oy);
      if (dist <= GUIDE_TOLERANCE && (!bestY || dist < bestY.dist)) {
        bestY = { dist, y: oy - dy.offset };
      }
    }
  }
  return {
    x: Math.max(0, bestX ? bestX.x : snapToGrid(rawX)),
    y: Math.max(0, bestY ? bestY.y : snapToGrid(rawY)),
  };
}

// Task #689 — Snap for resize. Faller tilbake til 24px-grid hvis ingen
// guide treffer, og klemmer alltid mot MIN_NODE_W/MIN_NODE_H slik at
// noden aldri kollapser.
// Task #693 — Generalisert til alle åtte retninger. Tar nå hele bbox-en
// (rawX/Y/W/H) og en `dir` som forteller hvilke kanter som beveger seg.
// For hver bevegelig akse genererer vi snap-kandidater både for kanten
// og midten — der midten må kompensere for at det er motsatt fastlåste
// kant som er anker:
//   - hasE+!hasW: venstre er anker (rawX), høyre + midt-X flyttes
//   - hasW+!hasE: høyre er anker (rawX+rawW), venstre + midt-X flyttes
//   - tilsvarende for N/S
// Hvis snap-kandidaten ville krasjet under min-størrelse, eller skubbet
// venstre/topp-anker negativt, avviser vi den og lar grid-fallback +
// post-clamp håndtere det. Output er { x, y, w, h } siden venstre/topp-
// ankeret kan ha flyttet seg (W/N/NW/NE/SW-retninger).
function snapResizeSize(
  rawX: number,
  rawY: number,
  rawW: number,
  rawH: number,
  dir: ResizeDir,
  resized: SnapRect,
  others: SnapRect[],
  // Task #694 — minW/minH kommer som parameter slik at områder kan
  // bruke MIN_AREA_W/MIN_AREA_H uten å duplisere helperen.
  minW: number = MIN_NODE_W,
  minH: number = MIN_NODE_H,
): { x: number; y: number; w: number; h: number } {
  const hasE = dir.includes("e");
  const hasW = dir.includes("w");
  const hasS = dir.includes("s");
  const hasN = dir.includes("n");
  // Fastlåste kanter — disse beveger seg ikke under denne resizen, og
  // skal beholde sin nøyaktige verdi etter både snap og clamp. Avledet
  // av rawX/Y/W/H som ennå har samme verdi som start.x/y/w/h på den
  // ikke-bevegelige siden (pointer-move-handleren rører bare den siden
  // som matcher dir).
  const fixedLeft = hasW ? null : rawX;
  const fixedRight = hasE ? null : rawX + rawW;
  const fixedTop = hasN ? null : rawY;
  const fixedBottom = hasS ? null : rawY + rawH;

  type XCand = { value: number; apply: (t: number) => { x: number; w: number } };
  type YCand = { value: number; apply: (t: number) => { y: number; h: number } };
  const xCandidates: XCand[] = [];
  const yCandidates: YCand[] = [];
  if (hasE) {
    const fx = rawX;
    xCandidates.push({ value: rawX + rawW, apply: (t) => ({ x: fx, w: t - fx }) });
    xCandidates.push({ value: rawX + rawW / 2, apply: (t) => ({ x: fx, w: (t - fx) * 2 }) });
  }
  if (hasW) {
    const fr = rawX + rawW;
    xCandidates.push({ value: rawX, apply: (t) => ({ x: t, w: fr - t }) });
    // midX = (newX + fr) / 2 = t  →  newX = 2t - fr
    xCandidates.push({
      value: rawX + rawW / 2,
      apply: (t) => {
        const newX = 2 * t - fr;
        return { x: newX, w: fr - newX };
      },
    });
  }
  if (hasS) {
    const fy = rawY;
    yCandidates.push({ value: rawY + rawH, apply: (t) => ({ y: fy, h: t - fy }) });
    yCandidates.push({ value: rawY + rawH / 2, apply: (t) => ({ y: fy, h: (t - fy) * 2 }) });
  }
  if (hasN) {
    const fb = rawY + rawH;
    yCandidates.push({ value: rawY, apply: (t) => ({ y: t, h: fb - t }) });
    yCandidates.push({
      value: rawY + rawH / 2,
      apply: (t) => {
        const newY = 2 * t - fb;
        return { y: newY, h: fb - newY };
      },
    });
  }
  let bestX: { dist: number; x: number; w: number } | null = null;
  let bestY: { dist: number; y: number; h: number } | null = null;
  for (const o of others) {
    if (o.id === resized.id) continue;
    const ow = nodeW(o), oh = nodeH(o);
    const oXs = [o.x, o.x + ow / 2, o.x + ow];
    const oYs = [o.y, o.y + oh / 2, o.y + oh];
    for (const c of xCandidates) for (const ox of oXs) {
      const dist = Math.abs(c.value - ox);
      if (dist > GUIDE_TOLERANCE) continue;
      const r = c.apply(ox);
      if (r.w < minW) continue;
      if (r.x < 0) continue;
      if (!bestX || dist < bestX.dist) bestX = { dist, ...r };
    }
    for (const c of yCandidates) for (const oy of oYs) {
      const dist = Math.abs(c.value - oy);
      if (dist > GUIDE_TOLERANCE) continue;
      const r = c.apply(oy);
      if (r.h < minH) continue;
      if (r.y < 0) continue;
      if (!bestY || dist < bestY.dist) bestY = { dist, ...r };
    }
  }

  // Bestem x/w. Hvis snap traff: bruk det. Ellers grid-snap den/de
  // bevegelige kantene og hold den fastlåste kanten eksakt.
  let resX = rawX;
  let resW = rawW;
  if (bestX) {
    resX = bestX.x;
    resW = bestX.w;
  } else if (hasE && !hasW) {
    const right = snapToGrid(rawX + rawW);
    resX = rawX;
    resW = right - rawX;
  } else if (hasW && !hasE) {
    const right = fixedRight!;
    const left = snapToGrid(rawX);
    resX = left;
    resW = right - left;
  }
  // Min-størrelse + canvas-clamp, alltid med fastlåst anker bevart.
  if (resW < minW) {
    if (hasW && !hasE) {
      resX = (fixedRight ?? rawX + rawW) - minW;
    }
    resW = minW;
  }
  if (resX < 0) {
    if (hasW && fixedRight !== null) {
      resW = Math.max(minW, fixedRight - 0);
    }
    resX = 0;
  }
  if (fixedLeft !== null) resX = fixedLeft;
  if (fixedRight !== null && !hasW) resW = fixedRight - resX;

  // Tilsvarende for y/h.
  let resY = rawY;
  let resH = rawH;
  if (bestY) {
    resY = bestY.y;
    resH = bestY.h;
  } else if (hasS && !hasN) {
    const bottom = snapToGrid(rawY + rawH);
    resY = rawY;
    resH = bottom - rawY;
  } else if (hasN && !hasS) {
    const bottom = fixedBottom!;
    const top = snapToGrid(rawY);
    resY = top;
    resH = bottom - top;
  }
  if (resH < minH) {
    if (hasN && !hasS) {
      resY = (fixedBottom ?? rawY + rawH) - minH;
    }
    resH = minH;
  }
  if (resY < 0) {
    if (hasN && fixedBottom !== null) {
      resH = Math.max(minH, fixedBottom - 0);
    }
    resY = 0;
  }
  if (fixedTop !== null) resY = fixedTop;
  if (fixedBottom !== null && !hasN) resH = fixedBottom - resY;

  return { x: resX, y: resY, w: resW, h: resH };
}

function newId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `n_${Math.random().toString(36).slice(2, 10)}`;
}

// Deterministisk BFS-layering: trigger(e) helt til venstre i kolonne 0,
// barn på neste kolonne, osv. Ingen overlapper fordi alle havner i
// (kolonne, rad)-celler. Røtter = trigger-noder + alle noder uten
// inn-kanter (fanger frittstående noder admin har lagt inn). Stabil
// sortering på id sikrer at samme graf alltid layoutes likt.
function autoLayoutNodes(nodes: CanvasNode[], edges: CanvasEdge[]): CanvasNode[] {
  if (nodes.length === 0) return nodes;
  const adj = new Map<string, string[]>();
  const incoming = new Set<string>();
  for (const e of edges) {
    if (!adj.has(e.from)) adj.set(e.from, []);
    adj.get(e.from)!.push(e.to);
    incoming.add(e.to);
  }
  const level = new Map<string, number>();
  const queue: string[] = [];
  const roots = nodes.filter((n) => n.type === "trigger" || !incoming.has(n.id));
  // Hvis grafen er en ren syklus uten triggere: bruk første node som rot.
  const seedRoots = roots.length > 0 ? roots : [nodes[0]];
  for (const r of [...seedRoots].sort((a, b) => a.id.localeCompare(b.id))) {
    if (!level.has(r.id)) {
      level.set(r.id, 0);
      queue.push(r.id);
    }
  }
  while (queue.length > 0) {
    const id = queue.shift()!;
    const d = level.get(id)!;
    for (const next of adj.get(id) ?? []) {
      const cur = level.get(next);
      if (cur === undefined || cur < d + 1) {
        level.set(next, d + 1);
        queue.push(next);
      }
    }
  }
  // Noder vi aldri nådde (f.eks. isolerte syklusrester) får level 0.
  for (const n of nodes) if (!level.has(n.id)) level.set(n.id, 0);

  const byLevel = new Map<number, CanvasNode[]>();
  for (const n of nodes) {
    const d = level.get(n.id)!;
    if (!byLevel.has(d)) byLevel.set(d, []);
    byLevel.get(d)!.push(n);
  }
  for (const arr of byLevel.values()) arr.sort((a, b) => a.id.localeCompare(b.id));

  return nodes.map((n) => {
    const d = level.get(n.id)!;
    const col = byLevel.get(d)!;
    const row = col.indexOf(n);
    return { ...n, x: AUTO_X0 + d * AUTO_COL_W, y: AUTO_Y0 + row * AUTO_ROW_H };
  });
}

function defaultGraph(flow: AutomationFlowRow): { nodes: CanvasNode[]; edges: CanvasEdge[]; areas: CanvasArea[] } {
  const triggerLabel = TRIGGER_LABELS[flow.trigger] ?? flow.trigger;
  return {
    nodes: [{ id: newId(), type: "trigger", kind: flow.trigger, label: triggerLabel, x: AUTO_X0, y: AUTO_Y0, config: {} }],
    edges: [],
    areas: [],
  };
}

// Task #694 — Plukker ut områder fra `flow.settings.areas`. Saneres
// hardt: navn fallbackes til "Område", farge må være i AREA_COLORS,
// og w/h klemmes til MIN_AREA_W/H slik at en korrupt rad aldri kan
// rendre et 0-piksel område som blir umulig å klikke.
function normaliseAreas(flow: AutomationFlowRow): CanvasArea[] {
  const settings = (flow.settings && typeof flow.settings === "object")
    ? (flow.settings as Record<string, unknown>)
    : {};
  const raw = Array.isArray(settings.areas) ? (settings.areas as Array<Record<string, unknown>>) : [];
  const validColors = new Set(AREA_COLORS.map((c) => c.value));
  return raw
    .map((a, i): CanvasArea | null => {
      if (typeof a.x !== "number" || typeof a.y !== "number") return null;
      const w = typeof a.w === "number" ? Math.max(MIN_AREA_W, snapToGrid(a.w)) : DEFAULT_AREA_W;
      const h = typeof a.h === "number" ? Math.max(MIN_AREA_H, snapToGrid(a.h)) : DEFAULT_AREA_H;
      const colorRaw = typeof a.color === "string" ? a.color : DEFAULT_AREA_COLOR;
      const color = validColors.has(colorRaw) ? colorRaw : DEFAULT_AREA_COLOR;
      return {
        id: typeof a.id === "string" ? a.id : `area_${i}`,
        name: typeof a.name === "string" && a.name.trim().length > 0 ? a.name : t("automatiseringsBygger:omraade"),
        color,
        x: Math.max(0, snapToGrid(a.x)),
        y: Math.max(0, snapToGrid(a.y)),
        w,
        h,
      };
    })
    .filter((a): a is CanvasArea => a !== null);
}

function normaliseGraph(flow: AutomationFlowRow): { nodes: CanvasNode[]; edges: CanvasEdge[]; areas: CanvasArea[] } {
  const rawNodes = Array.isArray(flow.nodes) ? (flow.nodes as Array<Record<string, unknown>>) : [];
  const rawEdges = Array.isArray(flow.edges) ? (flow.edges as Array<Record<string, unknown>>) : [];
  const areas = normaliseAreas(flow);
  if (rawNodes.length === 0) return { ...defaultGraph(flow), areas };
  // Track whether any imported node mangler x/y — i så fall auto-layouter
  // vi hele grafen i stedet for å sprute fallback-koordinater (som lett
  // overlapper med eksisterende noder som hadde x/y).
  let needsAutoLayout = false;
  const nodes: CanvasNode[] = rawNodes.map((n, i) => {
    const rawType = n.type === "trigger" || n.type === "branch" || n.type === "delay" ? n.type : "action";
    const type = rawType as CanvasNode["type"];
    const fallbackKind = type === "trigger"
      ? flow.trigger
      : type === "branch"
        ? "if"
        : type === "delay"
          ? "wait"
          : "log";
    const hasX = typeof n.x === "number";
    const hasY = typeof n.y === "number";
    if (!hasX || !hasY) needsAutoLayout = true;
    // Task #689 — Bevar lagret w/h hvis present og innenfor min-grensen.
    // Eldre rader uten w/h fortsetter å rendres i NODE_W/NODE_H via
    // nodeW/nodeH-fallbacken, så ingen migrasjon trengs.
    const rawW = typeof n.w === "number" && n.w >= MIN_NODE_W ? (n.w as number) : undefined;
    const rawH = typeof n.h === "number" && n.h >= MIN_NODE_H ? (n.h as number) : undefined;
    // Task #697 — Bevar lagret areaId hvis present. Vi validerer mot
    // faktiske områder lenger ned slik at en stale id (f.eks. etter at
    // et område er slettet utenfor UI-en) ikke gir en "død" markør.
    const rawAreaId = typeof n.areaId === "string" ? (n.areaId as string) : undefined;
    return {
      id: typeof n.id === "string" ? n.id : `n_${i}`,
      type,
      kind: typeof n.kind === "string" ? n.kind : fallbackKind,
      label: typeof n.label === "string" ? n.label : undefined,
      config: (n.config && typeof n.config === "object") ? (n.config as Record<string, unknown>) : {},
      x: hasX ? (n.x as number) : 0,
      y: hasY ? (n.y as number) : 0,
      ...(rawW !== undefined ? { w: rawW } : {}),
      ...(rawH !== undefined ? { h: rawH } : {}),
      ...(rawAreaId !== undefined ? { areaId: rawAreaId } : {}),
    };
  });
  const validIds = new Set(nodes.map((n) => n.id));
  const edges: CanvasEdge[] = rawEdges
    .filter((e) => typeof e.from === "string" && typeof e.to === "string" && validIds.has(e.from as string) && validIds.has(e.to as string))
    .map((e) => {
      const branch = e.branch === "true" || e.branch === "false" ? (e.branch as "true" | "false") : undefined;
      return branch
        ? { from: e.from as string, to: e.to as string, branch }
        : { from: e.from as string, to: e.to as string };
    });
  // Task #697 — Sanitiser areaId mot faktiske områder. Stale referanser
  // (f.eks. til et område som er slettet utenfor UI-en, eller via en
  // eldre lagring) tømmes så vi ikke ender opp med node-ringer i en
  // farge som ikke svarer til noe synlig område.
  const validAreaIds = new Set(areas.map((a) => a.id));
  const sanitisedNodes = nodes.map((n) =>
    n.areaId && !validAreaIds.has(n.areaId) ? { ...n, areaId: undefined } : n,
  );
  const finalNodes = needsAutoLayout ? autoLayoutNodes(sanitisedNodes, edges) : sanitisedNodes;
  return { nodes: finalNodes, edges, areas };
}

// Task #697 — Sentralt oppslag for hvilket område en node tilhører:
//   1) Hvis noden har et `areaId` som matcher et eksisterende område,
//      vinner det. Dette gjør medlemskapet eksplisitt og overlever
//      f.eks. resize av et område som strekker seg utenfor noden.
//   2) Ellers faller vi tilbake til geometri-sjekk (`nodeIsInsideArea`).
//      Hvis flere områder dekker noden vinner det første matchende
//      i `areas`-rekkefølgen — godt nok for visuell markering.
function resolveAreaForNode(n: CanvasNode, areas: CanvasArea[]): CanvasArea | null {
  if (n.areaId) {
    const explicit = areas.find((a) => a.id === n.areaId);
    if (explicit) return explicit;
  }
  return areas.find((a) => nodeIsInsideArea(n, a)) ?? null;
}

function nodeLabel(n: CanvasNode): string {
  if (n.label) return n.label;
  if (n.type === "trigger") return TRIGGER_LABELS[n.kind ?? "manual"] ?? n.kind ?? "Trigger";
  if (n.type === "branch") return BRANCH_PALETTE.find((b) => b.kind === n.kind)?.label ?? "Sjekk";
  if (n.type === "delay") return DELAY_PALETTE.find((d) => d.kind === n.kind)?.label ?? "Vent";
  const found = ACTION_PALETTE.find((a) => a.kind === n.kind);
  return found ? found.label : (n.kind ?? "Handling");
}

function nodeIcon(n: CanvasNode): string {
  if (n.type === "trigger") return "◉";
  if (n.type === "branch") return "?";
  if (n.type === "delay") return DELAY_PALETTE.find((d) => d.kind === n.kind)?.icon ?? "⏱";
  return ACTION_PALETTE.find((a) => a.kind === n.kind)?.icon ?? "▢";
}

function nodeTypeLabel(t: CanvasNode["type"]): string {
  if (t === "trigger") return "Trigger";
  if (t === "branch") return "Sjekk";
  if (t === "delay") return "Vent";
  return "Handling";
}

function FlowEditor({ flow, onClose, onSaved, initialTab }: {
  flow: AutomationFlowRow; onClose: () => void; onSaved: () => void;
  // Task #680 — Streak-varselet sender admin hit via deep-link
  // (`?flowId=…&tab=runs`); parent oversetter `tab=runs` til `initialTab="runs"`
  // slik at editoren åpner direkte på Kjørings-logg-fanen.
  initialTab?: "canvas" | "runs";
}) {
  const initial = useMemo(() => normaliseGraph(flow), [flow.id]);
  const [nodes, setNodes] = useState<CanvasNode[]>(initial.nodes);
  const [edges, setEdges] = useState<CanvasEdge[]>(initial.edges);
  const [selectedId, setSelectedId] = useState<string | null>(initial.nodes[0]?.id ?? null);
  // Task #696 — Multi-select-state. selectedIds er settet av noder som er
  // markert (typisk via Shift/Cmd-klikk). selectedId er fortsatt den
  // primære/inspector-noden og ligger alltid i selectedIds når satt.
  // Når selectedIds.size > 1 kan resize fra ett håndtak skalere alle
  // valgte noder rundt samme anker (Figma/Miro-stil).
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() =>
    initial.nodes[0] ? new Set([initial.nodes[0].id]) : new Set(),
  );
  function selectSingleNode(id: string) {
    setSelectedId(id);
    setSelectedIds(new Set([id]));
    setSelectedAreaId(null);
  }
  function toggleNodeSelection(id: string) {
    setSelectedAreaId(null);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      // Hold selectedId synkronisert: foretrekk klikket node hvis det
      // fortsatt er i settet, ellers bruk en gjenværende node, ellers null.
      if (next.has(id)) {
        setSelectedId(id);
      } else if (next.size > 0) {
        const arr = Array.from(next);
        setSelectedId(arr[arr.length - 1]);
      } else {
        setSelectedId(null);
      }
      return next;
    });
  }
  function clearSelection() {
    setSelectedId(null);
    setSelectedIds(new Set());
  }
  // Task #694 — Områder (grupper) som visuelt rammer inn noder. Lagres i
  // `flow.settings.areas` slik at runner-en (som kun leser nodes/edges +
  // type/kind/config) ignorerer dem fullstendig. selectedAreaId er
  // gjensidig utelukkende med selectedId for inspector-visning: å
  // klikke en node nullstiller selectedAreaId og omvendt.
  const [areas, setAreas] = useState<CanvasArea[]>(initial.areas);
  const [selectedAreaId, setSelectedAreaId] = useState<string | null>(null);
  const [dragAreaId, setDragAreaId] = useState<string | null>(null);
  const [resizeAreaId, setResizeAreaId] = useState<string | null>(null);
  // Pointer-offset i world-koords ved drag-start. dragAreaStartRef
  // husker hvilke noder som lå innenfor området ved drag-start (snapshot
  // av medlemmer) slik at områdets bevegelse drar dem med uten å re-
  // beregne medlemskap underveis (et nabo-område som tilfeldigvis
  // krysser banen ville ellers «stjålet» noder midt i draget).
  const areaDragOffset = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
  const dragAreaStartRef = useRef<{
    areaId: string;
    areaX: number;
    areaY: number;
    memberIds: string[];
    memberOriginById: Record<string, { x: number; y: number }>;
  } | null>(null);
  const resizeAreaStartRef = useRef<{
    id: string; w: number; h: number; pointerX: number; pointerY: number;
  } | null>(null);
  // Branch-aware connect-state: når brukeren klikker «Koble →» på en
  // branch-node må vi vite hvilken gren (true/false) den nye edge-en
  // representerer. For andre noder er branch-feltet null.
  const [connect, setConnect] = useState<{ from: string; branch: "true" | "false" | null } | null>(null);
  const [visited, setVisited] = useState<Set<string>>(new Set());
  const [runSummary, setRunSummary] = useState<{ matched: number; executed: number; failures: number; ts: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const dragOffset = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
  // Task #689 — Resize-state. resizeId er id-en på noden som er under
  // aktiv resize; resizeStartRef holder pointer-startposisjon + nodens
  // start-størrelse, slik at vi kan beregne ny w/h og rulle tilbake hvis
  // resultatet overlapper en nabo.
  const [resizeId, setResizeId] = useState<string | null>(null);
  // Task #693 — Husker også start-x/y og hvilken retning resizen kom fra,
  // slik at pointer-move-handleren kan beregne riktig delta for venstre/
  // topp-anker (ikke bare bredde/høyde) og kjøre snap mot riktig kant.
  const resizeStartRef = useRef<{
    id: string;
    x: number;
    y: number;
    w: number;
    h: number;
    pointerX: number;
    pointerY: number;
    dir: ResizeDir;
  } | null>(null);
  // Task #696 — Multi-resize-state. Settes når resize-håndtaket på en
  // node som ligger i selectedIds (og selectedIds.size > 1) klikkes.
  // Holder gruppe-bbox-en + per-node start-x/y/w/h slik at vi kan
  // skalere alle valgte noder proporsjonalt rundt det fastlåste hjørnet
  // (anchor) — samme oppførsel som Figma/Miro når flere noder er valgt.
  const multiResizeStartRef = useRef<{
    ids: string[];
    origIds: Set<string>;
    dir: ResizeDir;
    pointerX: number;
    pointerY: number;
    gx: number; gy: number; gw: number; gh: number;
    anchorX: number; anchorY: number;
    perNode: Record<string, { x: number; y: number; w: number; h: number }>;
  } | null>(null);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  // Task #687 — Mini-kart. canvasSize sporer canvas-elementets faktiske
  // viewport-bredde/høyde slik at vi kan tegne en ramme rundt det
  // synlige området i mini-kartet og rotere ev. resize. minimapVisible
  // styrer skjul/vis (lagres ikke — admin sin lokale preferanse pr.
  // editor-økt). minimapDragRef holder pågående drag i mini-kartet
  // (klikk eller drag = pan i hovedcanvas).
  const [canvasSize, setCanvasSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [minimapVisible, setMinimapVisible] = useState(true);
  const minimapDragRef = useRef<{ active: boolean } | null>(null);
  // Task #657 — Kjørings-logg-fane. Per-flow runs leses via samme
  // /api/admin/automation/runs-endepunkt (limit=50, referenceId=flow.id).
  // Parent kaller refresh() → invalidate("/api/admin/automation/runs")
  // som matcher denne queryn også, så Lagre/Kjør-knappene oppdaterer
  // listen automatisk uten ekstra wiring.
  const [tab, setTab] = useState<"canvas" | "runs">(initialTab ?? "canvas");
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  // Flash-highlight når admin hopper fra log → node i canvas. Auto-
  // forsvinner etter 1.8s slik at det ikke maskerer normalt selektert-
  // ring. Ikke samme som `visited` (som er kjøringsspor).
  const [flashId, setFlashId] = useState<string | null>(null);
  // Task #678 — Filter-strip + ekte offset-paginering. Vi henter én side
  // (50 runs) om gangen og akkumulerer i `accumulatedRuns` lokalt slik
  // at "Last flere" kan gå forbi server-takets `limit`-cap (200) og
  // hente vilkårlig dypt bakover i historikken. Filter-bytte og flow-
  // bytte tømmer akkumulatoren og nullstiller offset.
  type RunsFilter = "all" | "failed" | "last24h" | "last7d";
  const [runsFilter, setRunsFilter] = useState<RunsFilter>("all");
  const [runsPage, setRunsPage] = useState(0); // 0-indeksert side
  const [accumulatedRuns, setAccumulatedRuns] = useState<AutomationRunRow[]>([]);
  const PAGE_SIZE = 50;
  useEffect(() => {
    setRunsPage(0);
    setAccumulatedRuns([]);
  }, [runsFilter, flow.id]);
  const runsSince = useMemo(() => {
    if (runsFilter === "last24h") return new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    if (runsFilter === "last7d") return new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    return undefined;
  }, [runsFilter]);
  const runsStatus = runsFilter === "failed" ? "failed" : undefined;
  const runsOffset = runsPage * PAGE_SIZE;
  const runsQ = useAutomationRuns({
    kind: "automation_flow",
    referenceId: flow.id,
    limit: PAGE_SIZE,
    offset: runsOffset,
    status: runsStatus,
    since: runsSince,
  });
  // Akkumulér rader når en ny side er hentet. Side 0 erstatter (slik at
  // refresh() invalidate fortsatt kan oppdatere de nyeste runsene), mens
  // senere sider appendes med id-dedup for å håndtere overlapp dersom
  // nye runs skyves inn mellom sidene.
  const runsRows = runsQ.data?.rows;
  useEffect(() => {
    if (!runsRows) return;
    setAccumulatedRuns((prev) => {
      if (runsOffset === 0) return runsRows;
      const seen = new Set(prev.map((r) => r.id));
      const merged = [...prev];
      for (const r of runsRows) if (!seen.has(r.id)) merged.push(r);
      return merged;
    });
  }, [runsRows, runsOffset]);
  const flowRuns = accumulatedRuns;
  const flowRunsTotal = runsQ.data?.total ?? flowRuns.length;
  const selectedRun = flowRuns.find((r) => r.id === selectedRunId) ?? flowRuns[0] ?? null;
  const canLoadMoreRuns = flowRuns.length < flowRunsTotal && !runsQ.isFetching;
  const onLoadMoreRuns = () => {
    if (!canLoadMoreRuns) return;
    setRunsPage((p) => p + 1);
  };
  // Task #671 — Zoom/pan i flow-canvas. Vi transformer en indre "world"-
  // div via translate+scale slik at SVG-edges, noder og rutenettet beveger
  // seg sammen. Pan: hold mellomromstast + drag eller middle-mouse-knapp.
  // Snap-til-grid og koble-funksjonen virker uendret fordi vi konverterer
  // viewport-koordinater til world-koordinater før vi bruker dem.
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [spaceDown, setSpaceDown] = useState(false);
  const spaceDownRef = useRef(false);
  useEffect(() => { spaceDownRef.current = spaceDown; }, [spaceDown]);
  // Task #687 — Hold canvasSize i synk med faktisk DOM-størrelse, slik
  // at mini-kartets viewport-ramme er korrekt også når vinduet
  // resizes eller inspector-panelet endrer bredde.
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const update = () => {
      const r = el.getBoundingClientRect();
      setCanvasSize({ w: r.width, h: r.height });
    };
    update();
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(update);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  const panStateRef = useRef<{ startX: number; startY: number; panX: number; panY: number } | null>(null);
  // Baseline-snapshot for dirty-deteksjon. Oppdateres etter vellykket
  // lagring slik at "Save → Run nå" kan kjøres uten å lukke editoren.
  const [baseline, setBaseline] = useState<string>(() => JSON.stringify(initial));
  // Task #669 — Liten undo/redo-stack for node-posisjoner og auto-layout.
  // Vi snapshotter bare `nodes` (posisjoner + felt) — config-redigering går
  // gjennom egne input-felt og dekkes ikke av Ctrl+Z (samme oppførsel som
  // f.eks. Figma der formularverdier har sin egen undo-historikk).
  const UNDO_LIMIT = 50;
  // Task #694 — Snapshots inkluderer både noder og områder slik at en
  // område-flytting (som drar med seg medlems-noder) kan rulles tilbake
  // i én operasjon.
  // Task #683 — …og kanter, slik at addNode, removeNode (som rydder
  // kanter knyttet til noden), removeEdge og tryFinishConnect kan
  // rulles tilbake i én operasjon. Typen er deklarert her — før
  // useState — slik at stack-typene ikke avhenger av en hoistet
  // type-alias inne i komponentkroppen.
  type EditorSnapshot = { nodes: CanvasNode[]; areas: CanvasArea[]; edges: CanvasEdge[] };
  const [undoStack, setUndoStack] = useState<EditorSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<EditorSnapshot[]>([]);
  // Snapshot av `nodes` ved drag-start. Brukes til å pushe ÉN entry per
  // dra-operasjon (i stedet for én per pointermove) når brukeren slipper.
  const dragStartNodesRef = useRef<CanvasNode[] | null>(null);
  // Task #685 — Origo-posisjon for noden vi drar. Holder vi dette adskilt
  // fra dragStartNodesRef sparer vi en lookup når vi må rulle tilbake et
  // overlapp-drop, og det dokumenterer intensjonen.
  const dragOriginRef = useRef<{ id: string; x: number; y: number } | null>(null);
  // Task #685 — Kort, transient melding som forklarer hvorfor vi flyttet
  // eller rullet tilbake et drop. Vises som en badge i topplinjen og
  // ryddes opp av en timer (~3s). null = ingen melding.
  // Task #691 — `revert` (valgfritt) lar admin rulle bumpen tilbake med
  // ett klikk via en sekundær handling i badgen. Settes kun for "snapped"
  // siden de andre tilstandene allerede er rullet tilbake til origo.
  // `undoLenAfter` er undo-stack-lengden RETT ETTER at bumpens drag-
  // snapshot ble pushet — vi bruker den til å verifisere at bump-entryen
  // fortsatt er på toppen når brukeren klikker. Hvis admin har gjort en
  // annen undo-bar handling i mellomtiden, faller vi tilbake til å
  // behandle reverten som en helt ny operasjon (push eget snapshot)
  // i stedet for å poppe en urelatert entry og korrupte historikken.
  const [bumpInfo, setBumpInfo] = useState<{
    kind: "snapped" | "rolledback" | "resize-rolledback";
    ts: number;
    revert?: { nodeId: string; x: number; y: number; undoLenAfter: number };
  } | null>(null);
  const bumpTimerRef = useRef<number | null>(null);
  function flashBump(
    kind: "snapped" | "rolledback" | "resize-rolledback",
    revert?: { nodeId: string; x: number; y: number; undoLenAfter: number },
  ) {
    setBumpInfo({ kind, ts: Date.now(), revert });
    if (bumpTimerRef.current !== null) window.clearTimeout(bumpTimerRef.current);
    bumpTimerRef.current = window.setTimeout(() => {
      setBumpInfo(null);
      bumpTimerRef.current = null;
    }, 3000);
  }
  // Task #691 — Rull en bump tilbake til pre-drag-posisjon med ett klikk.
  // To stier:
  //   (a) Hvis bump-entryen fortsatt er på toppen av undo-stacken (admin
  //       har ikke gjort noe annet siden), popper vi den entryen — da
  //       blir nettoeffekten av drag+revert null i historikken og admin
  //       slipper å ende opp med en "tom" Ctrl+Z-entry.
  //   (b) Hvis stacken har vokst videre (annen flytting/resize/edit etter
  //       bumpen, men før badgen forsvant), behandler vi reverten som en
  //       ny operasjon og pusher eget snapshot. Da bevares historikkens
  //       rekkefølge intakt og senere Ctrl+Z fungerer deterministisk.
  function undoBump() {
    if (!bumpInfo?.revert) return;
    const { nodeId, x, y, undoLenAfter } = bumpInfo.revert;
    if (undoStack.length === undoLenAfter) {
      setNodes((prev) => prev.map((n) => (n.id === nodeId ? { ...n, x, y } : n)));
      setUndoStack((s) => s.slice(0, -1));
    } else {
      pushUndoSnapshot(nodes);
      setNodes((prev) => prev.map((n) => (n.id === nodeId ? { ...n, x, y } : n)));
    }
    if (bumpTimerRef.current !== null) {
      window.clearTimeout(bumpTimerRef.current);
      bumpTimerRef.current = null;
    }
    setBumpInfo(null);
  }
  useEffect(() => () => {
    if (bumpTimerRef.current !== null) window.clearTimeout(bumpTimerRef.current);
  }, []);
  // Resync baseline hvis flow.id endres (åpne en annen flow uten unmount).
  // Stacken nullstilles også, ellers ville Ctrl+Z fra én flow snikt seg
  // inn i en annen.
  useEffect(() => {
    setBaseline(JSON.stringify(initial));
    setUndoStack([]);
    setRedoStack([]);
  }, [initial]);
  // Task #694 — Inkluderer areas i dirty-sjekken slik at lagre-knappen
  // også reagerer på områder (opprett/flytt/resize/navnebytte/farge).
  const dirty = JSON.stringify({ nodes, edges, areas }) !== baseline;

  function snapshotNodes(arr: CanvasNode[]): CanvasNode[] {
    return arr.map((n) => ({ ...n, config: { ...(n.config ?? {}) } }));
  }
  // Task #694/#683 — Undo/redo-snapshot-bygger. Selve EditorSnapshot-
  // typen er deklarert lenger oppe (ved useState) slik at stack-typene
  // er entydige uten å lene seg på TS-hoisting. snapshotEdges kopierer
  // hver edge slik at senere mutasjoner i `edges`-arrayen ikke endrer
  // historikken.
  function snapshotEdges(arr: CanvasEdge[]): CanvasEdge[] {
    return arr.map((e) => ({ ...e }));
  }
  function snapshotState(): EditorSnapshot {
    return {
      nodes: snapshotNodes(nodes),
      areas: areas.map((a) => ({ ...a })),
      edges: snapshotEdges(edges),
    };
  }
  function pushUndoSnapshot(_prev: CanvasNode[]) {
    setUndoStack((s) => {
      const next = [...s, snapshotState()];
      if (next.length > UNDO_LIMIT) next.splice(0, next.length - UNDO_LIMIT);
      return next;
    });
    setRedoStack([]);
  }
  function undo() {
    if (undoStack.length === 0) return;
    const last = undoStack[undoStack.length - 1];
    setRedoStack((r) => {
      const next = [...r, snapshotState()];
      if (next.length > UNDO_LIMIT) next.splice(0, next.length - UNDO_LIMIT);
      return next;
    });
    setUndoStack((s) => s.slice(0, -1));
    setNodes(last.nodes);
    setAreas(last.areas);
    setEdges(last.edges);
  }
  function redo() {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setUndoStack((s) => {
      const out = [...s, snapshotState()];
      if (out.length > UNDO_LIMIT) out.splice(0, out.length - UNDO_LIMIT);
      return out;
    });
    setRedoStack((r) => r.slice(0, -1));
    setNodes(next.nodes);
    setAreas(next.areas);
    setEdges(next.edges);
  }

  // Task #670 — Hjelpelinjer + kollisjons-feedback.
  // overlapIds beregnes alltid (ikke bare under drag) slik at noder som
  // havnet oppå hverandre — også fra eldre lagrede grafer eller fra et
  // tidligere drop — er synlig markert helt til admin enten flytter dem
  // eller kjører Auto-layout. Auto-layout bruker BFS-grid og rydder opp
  // garantert (alle noder havner i unike (kolonne, rad)-celler).
  const overlapIds = useMemo<Set<string>>(() => {
    const out = new Set<string>();
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        if (nodesOverlap(nodes[i], nodes[j])) {
          out.add(nodes[i].id);
          out.add(nodes[j].id);
        }
      }
    }
    return out;
  }, [nodes]);

  // dragGuides beregnes mens en node faktisk dras — ellers vises ingen
  // stiplede linjer. Task #689: gjelder også for resize. Hvis resizeId er
  // satt prioriterer vi resize-guides (kun høyre/midt/bunn-kanten flytter
  // seg under resize). Bruker dragId/resizeId + nodes som dependencies,
  // så linjene oppdateres på hver pointer-move.
  const dragGuides = useMemo<DragGuides | null>(() => {
    // Task #694 — Område-resize/-drag bruker andre områder som
    // snap-naboer. Det matcher snap-logikken i pointer-move-handleren
    // og lar admin justere et område presist mot et annet.
    if (resizeAreaId) {
      const r = areas.find((a) => a.id === resizeAreaId);
      if (!r) return null;
      return computeResizeGuides(r, areas.filter((a) => a.id !== resizeAreaId), "se");
    }
    if (dragAreaId) {
      const d = areas.find((a) => a.id === dragAreaId);
      if (!d) return null;
      const base = computeDragGuides(d, areas);
      // Task #698 — Hvis admin drar et område med medlems-noder, vis
      // også sekundære hjelpelinjer for de individuelle medlemmene mot
      // naboområder og ikke-medlems-noder. Medlemskap låses ved drag-
      // start i dragAreaStartRef (samme regel som snap-deltaen), så et
      // nabo-område som krysses underveis ikke "stjeler" noder her
      // heller. Vi ekskluderer x/y som allerede vises som primær
      // område-linje for å unngå dobbel-render.
      const memberIds = dragAreaStartRef.current?.areaId === dragAreaId
        ? dragAreaStartRef.current?.memberIds ?? []
        : [];
      if (memberIds.length === 0) return base;
      const memberSet = new Set(memberIds);
      const members = nodes.filter((n) => memberSet.has(n.id));
      const otherAreas = areas.filter((a) => a.id !== dragAreaId);
      const nonMemberNodes = nodes.filter((n) => !memberSet.has(n.id));
      const excludeX = new Set(base.vertical.map((g) => g.x));
      const excludeY = new Set(base.horizontal.map((g) => g.y));
      const member = computeMemberDragGuides(
        members,
        [...nonMemberNodes, ...otherAreas],
        excludeX,
        excludeY,
      );
      return { ...base, memberVertical: member.vertical, memberHorizontal: member.horizontal };
    }
    if (resizeId) {
      // Task #696 — Hvis multi-resize er aktiv, bygg en syntetisk gruppe-
      // bbox av alle valgte noder og snap mot ikke-valgte naboer. Slik
      // får admin de samme stiplede hjelpelinjene mot ikke-valgte
      // naboer som ved enkelt-resize.
      const m = multiResizeStartRef.current;
      if (m) {
        const sel = nodes.filter((n) => m.origIds.has(n.id));
        if (sel.length === 0) return null;
        const gx = Math.min(...sel.map((s) => s.x));
        const gy = Math.min(...sel.map((s) => s.y));
        const gxMax = Math.max(...sel.map((s) => s.x + nodeW(s)));
        const gyMax = Math.max(...sel.map((s) => s.y + nodeH(s)));
        const synthetic: SnapRect = { id: "__multi_resize__", x: gx, y: gy, w: gxMax - gx, h: gyMax - gy };
        const others = nodes.filter((n) => !m.origIds.has(n.id));
        return computeResizeGuides(synthetic, others, m.dir);
      }
      const r = nodes.find((n) => n.id === resizeId);
      if (!r) return null;
      // Task #693 — Bruker faktisk retning fra resizeStartRef slik at vi
      // kun viser hjelpelinjer for kanter som faktisk er i bevegelse.
      const dir = resizeStartRef.current?.dir ?? "se";
      return computeResizeGuides(r, nodes, dir);
    }
    if (!dragId) return null;
    const dragged = nodes.find((n) => n.id === dragId);
    if (!dragged) return null;
    return computeDragGuides(dragged, nodes);
  }, [dragId, resizeId, dragAreaId, resizeAreaId, nodes, areas]);

  // Task #692 — Per-nabo ring-fargen følger hjelpelinjens farge: cyan
  // når kun én kant av den dratte noden låser seg mot naboen, amber når
  // flere kanter snapper samtidig (samme regel som badgen på linjen).
  // Hvis samme nabo bidrar til flere guides og minst én er amber, viser
  // vi amber — den sterkeste signaliseringen "vinner". Slik ser admin
  // umiddelbart hvilken konkret node de er på linje med, og hele
  // "kjeden" blir markert hvis flere noder ligger på samme guide.
  // Task #699 — Vi samler også opp HVILKE av naboens egne kanter
  // (V/M/H, T/M/B) som faktisk traff hjelpelinjen, slik at canvas-
  // renderingen kan tegne en kort strek på den/de matchende kantene.
  // Tone (cyan/amber) bestemmes fortsatt av antall dratte-node-kanter
  // som låser seg mot guiden — slik får ringen og kant-markøren samme
  // farge.
  type NeighborMatch = {
    tone: "cyan" | "amber";
    vert: Set<VerticalGuideEdge>;
    horz: Set<HorizontalGuideEdge>;
  };
  const matchedNeighbors = useMemo<Map<string, NeighborMatch>>(() => {
    const out = new Map<string, NeighborMatch>();
    if (!dragGuides) return out;
    const ensure = (id: string): NeighborMatch => {
      let m = out.get(id);
      if (!m) { m = { tone: "cyan", vert: new Set(), horz: new Set() }; out.set(id, m); }
      return m;
    };
    for (const g of dragGuides.vertical) {
      const tone = g.edges.length > 1 ? "amber" : "cyan";
      for (const n of g.neighbors) {
        const m = ensure(n.id);
        if (tone === "amber") m.tone = "amber";
        for (const e of n.edges) m.vert.add(e);
      }
    }
    for (const g of dragGuides.horizontal) {
      const tone = g.edges.length > 1 ? "amber" : "cyan";
      for (const n of g.neighbors) {
        const m = ensure(n.id);
        if (tone === "amber") m.tone = "amber";
        for (const e of n.edges) m.horz.add(e);
      }
    }
    return out;
  }, [dragGuides]);

  // Task #690 — Live "hvem blokkerer dropp-cellen"-overlay.
  // Mens admin drar en node viser vi en svak skygge over alle andre
  // noders bbox (de cellene som er opptatt), og en sterkere rose-tone
  // over de som den dratte noden faktisk overlapper akkurat nå —
  // altså de som ville utløst auto-bump fra Task #685 hvis admin
  // slapp her. Den dratte noden får i tillegg en grønn (ok) eller
  // rose (blokkert) ramme rundt sin egen bbox + et lite badge over
  // toppkanten, slik at signalet er åpenbart før slipp i stedet for
  // etter at noden allerede har hoppet. Beregnes kun under drag, så
  // overlayen forsvinner automatisk når dragId nullstilles i
  // onPointerUpCanvas.
  const dragBlockOverlay = useMemo(() => {
    if (!dragId) return null;
    const dragged = nodes.find((n) => n.id === dragId);
    if (!dragged) return null;
    const dw = nodeW(dragged), dh = nodeH(dragged);
    const occupied = nodes
      .filter((n) => n.id !== dragId)
      .map((n) => ({
        id: n.id,
        x: n.x,
        y: n.y,
        w: nodeW(n),
        h: nodeH(n),
        blocking: nodesOverlap(dragged, n),
      }));
    const blockerCount = occupied.reduce((acc, o) => acc + (o.blocking ? 1 : 0), 0);
    return {
      dragged: { x: dragged.x, y: dragged.y, w: dw, h: dh },
      occupied,
      ok: blockerCount === 0,
      blockerCount,
    };
  }, [dragId, nodes]);

  // Forhåndshent siste run for å vise besøkte noder fra forrige kjøring.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await adminModulesApi.automationRuns({ kind: "automation_flow", referenceId: flow.id, limit: 1 });
        const r = res.rows[0];
        if (!r || cancelled) return;
        applyRunDetails(r);
      } catch { /* ignorer — visning er valgfri */ }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flow.id]);

  function applyRunDetails(r: AutomationRunRow) {
    const det = (r.details ?? {}) as {
      executed?: Array<{ actionId?: string }>;
      visited?: string[];
      matched?: number;
      executedCount?: number;
      failures?: number;
    };
    const ids = new Set<string>();
    // Foretrekk full `visited`-listen fra runner — den dekker trigger,
    // branch- OG action-noder. Faller tilbake til (trigger + executed)
    // for eldre run-rader som ikke har visited-feltet enda.
    if (Array.isArray(det.visited) && det.visited.length > 0) {
      for (const id of det.visited) if (id) ids.add(id);
    } else {
      for (const n of nodes) if (n.type === "trigger") ids.add(n.id);
      for (const e of (det.executed ?? [])) if (e.actionId) ids.add(e.actionId);
    }
    setVisited(ids);
    setRunSummary({
      matched: det.matched ?? 0,
      executed: det.executedCount ?? det.executed?.length ?? 0,
      failures: det.failures ?? 0,
      ts: r.startedAt,
    });
  }

  const selected = nodes.find((n) => n.id === selectedId) ?? null;

  function addNode(type: CanvasNode["type"], kind: string) {
    const id = newId();
    const label = type === "trigger"
      ? (TRIGGER_LABELS[kind] ?? kind)
      : type === "branch"
        ? (BRANCH_PALETTE.find((b) => b.kind === kind)?.label ?? "Sjekk")
        : type === "delay"
          ? (DELAY_PALETTE.find((d) => d.kind === kind)?.label ?? "Vent")
          : (ACTION_PALETTE.find((a) => a.kind === kind)?.label ?? kind);
    // Default-config per node-type. Delay får 1 time som trygg startverdi
    // — admin må bevisst sette dager hvis de vil ha lange ventetider.
    const defaultConfig: Record<string, unknown> =
      type === "branch" ? { field: "", equals: "" }
        : type === "delay" ? { amount: 1, unit: "hours" }
        : {};
    const n: CanvasNode = {
      id, type, kind, label,
      // Snap-fallback: nye noder havner på grid-cellene som auto-layout
      // bruker, så de ikke står "off-grid" når brukeren slipper dem.
      x: snapToGrid(72 + (nodes.length % 3) * AUTO_COL_W),
      y: snapToGrid(72 + Math.floor(nodes.length / 3) * AUTO_ROW_H),
      config: defaultConfig,
    };
    // Task #683 — Snapshot pre-mutasjon slik at admin kan angre et
    // node-tillegg fra paletten med Ctrl+Z. Vi snapshotter før
    // setNodes — closure-en `nodes` er fremdeles pre-add her.
    pushUndoSnapshot(nodes);
    setNodes((prev) => [...prev, n]);
    selectSingleNode(id);
  }

  function updateNode(id: string, patch: Partial<CanvasNode>) {
    setNodes((prev) => prev.map((n) => (n.id === id ? { ...n, ...patch } : n)));
  }
  function updateNodeConfig(id: string, key: string, value: string) {
    setNodes((prev) => prev.map((n) => (n.id === id ? { ...n, config: { ...(n.config ?? {}), [key]: value } } : n)));
  }

  function removeNode(id: string) {
    // Task #683 — Slett av noder fjerner også alle tilknyttede kanter,
    // så vi snapshotter både noder og kanter pre-mutasjon. Da gjenoppretter
    // Ctrl+Z noden samtidig som de tilknyttede kantene kommer tilbake.
    pushUndoSnapshot(nodes);
    setNodes((prev) => prev.filter((n) => n.id !== id));
    setEdges((prev) => prev.filter((e) => e.from !== id && e.to !== id));
    if (selectedId === id) setSelectedId(null);
    setSelectedIds((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }

  // ── Task #694 — Områder (grupper) ──────────────────────────────────────
  // addArea: Plasserer et nytt område nær venstre-topp av synlig viewport
  // i world-koordinater. Vi bruker pan/zoom slik at det dukker opp et
  // sted admin faktisk ser, ikke i (0,0) hvis canvas er pannet langt vekk.
  function addArea() {
    const rect = canvasRef.current?.getBoundingClientRect();
    const baseX = rect ? Math.max(0, snapToGrid((-pan.x + 80) / zoom)) : 80;
    const baseY = rect ? Math.max(0, snapToGrid((-pan.y + 80) / zoom)) : 80;
    const id = newId();
    const next: CanvasArea = {
      id,
      name: t("automatiseringsBygger:omraadeAreaslength1", { areaslength1: areas.length + 1 }),
      color: DEFAULT_AREA_COLOR,
      x: baseX,
      y: baseY,
      w: DEFAULT_AREA_W,
      h: DEFAULT_AREA_H,
    };
    pushUndoSnapshot(nodes);
    setAreas((prev) => [...prev, next]);
    // Task #697 — Adopter alle noder hvis bbox allerede ligger inni det
    // nye områdets ramme. Vi rører kun noder som ikke allerede har et
    // eksplisitt `areaId` (mister ikke en bevisst gruppering ved at et
    // nytt område legges oppå et eldre).
    setNodes((prev) => prev.map((n) => {
      if (n.areaId) return n;
      return nodeIsInsideArea(n, next) ? { ...n, areaId: id } : n;
    }));
    setSelectedAreaId(id);
    setSelectedId(null);
    setSelectedIds(new Set());
  }
  function updateArea(id: string, patch: Partial<CanvasArea>) {
    setAreas((prev) => prev.map((a) => (a.id === id ? { ...a, ...patch } : a)));
  }
  // Task #1022 — Undo for navne- og fargeendringer på områder.
  // For navnet vil vi ikke pushe én undo-entry per tastetrykk (det ville
  // fylt stacken med små steg). I stedet snapper vi navnet ved fokus og
  // pusher én snapshot ved blur/Enter — men kun hvis navnet faktisk
  // endret seg. Snapshotet inneholder det GAMLE navnet slik at Ctrl+Z
  // ruller hele commit-en tilbake i én operasjon.
  const areaNameEditBaselineRef = useRef<{ id: string; name: string } | null>(null);
  function beginAreaNameEdit(id: string, name: string) {
    areaNameEditBaselineRef.current = { id, name };
  }
  function commitAreaNameEdit(id: string) {
    const baseline = areaNameEditBaselineRef.current;
    areaNameEditBaselineRef.current = null;
    if (!baseline || baseline.id !== id) return;
    const current = areas.find((a) => a.id === id);
    if (!current || current.name === baseline.name) return;
    // Bygg snapshot som reflekterer pre-edit-tilstand (gammelt navn) —
    // vi kan ikke bare kalle pushUndoSnapshot() siden `areas` allerede
    // er oppdatert med det nye navnet.
    const snapshot: EditorSnapshot = {
      nodes: snapshotNodes(nodes),
      areas: areas.map((a) => (a.id === id ? { ...a, name: baseline.name } : { ...a })),
      edges: snapshotEdges(edges),
    };
    setUndoStack((s) => {
      const next = [...s, snapshot];
      if (next.length > UNDO_LIMIT) next.splice(0, next.length - UNDO_LIMIT);
      return next;
    });
    setRedoStack([]);
  }
  // Fargevalg er en diskret handling (klikk på en swatch), så vi pusher
  // pre-snapshot synkront før vi skriver. Hopp over hvis fargen ikke
  // faktisk endrer seg, slik at undo-stacken ikke får tomme entries.
  function changeAreaColor(id: string, color: string) {
    const current = areas.find((a) => a.id === id);
    if (!current || current.color === color) return;
    pushUndoSnapshot(nodes);
    updateArea(id, { color });
  }
  function removeArea(id: string) {
    pushUndoSnapshot(nodes);
    setAreas((prev) => prev.filter((a) => a.id !== id));
    // Task #697 — Frigjør medlemsnoder slik at de ikke beholder en stale
    // farget ring etter at området er borte.
    setNodes((prev) => prev.map((n) => (n.areaId === id ? { ...n, areaId: undefined } : n)));
    if (selectedAreaId === id) setSelectedAreaId(null);
  }

  // Pointer-down på område-headeren: starter drag og snapshotter både
  // områdets startposisjon og posisjonene til alle medlemsnoder. Vi
  // bruker `nodeIsInsideArea` med startposisjonene slik at medlemskap
  // er låst til drag-start (et nabo-område som krysses underveis
  // skal ikke «stjele» noder).
  function onPointerDownAreaHeader(e: React.PointerEvent, a: CanvasArea) {
    if ((e.target as HTMLElement).closest("[data-no-drag]")) return;
    if (spaceDownRef.current || e.button === 1) return;
    e.stopPropagation();
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const worldX = (e.clientX - rect.left - pan.x) / zoom;
    const worldY = (e.clientY - rect.top - pan.y) / zoom;
    areaDragOffset.current = { dx: worldX - a.x, dy: worldY - a.y };
    const memberIds: string[] = [];
    const memberOriginById: Record<string, { x: number; y: number }> = {};
    // Task #697 — Medlemskap er primært drevet av eksplisitt `areaId`,
    // med geometri-sjekk som fallback for noder som ennå ikke er
    // adoptert (f.eks. nyopprettet eller importert fra eldre rader).
    // Resultatet er at en node som er bevisst gruppert blir med selv
    // om den senere er resizet til å stikke utenfor området.
    for (const n of nodes) {
      const matchesId = n.areaId === a.id;
      const matchesGeom = !n.areaId && nodeIsInsideArea(n, a);
      if (matchesId || matchesGeom) {
        memberIds.push(n.id);
        memberOriginById[n.id] = { x: n.x, y: n.y };
      }
    }
    dragAreaStartRef.current = {
      areaId: a.id,
      areaX: a.x,
      areaY: a.y,
      memberIds,
      memberOriginById,
    };
    setDragAreaId(a.id);
    setSelectedAreaId(a.id);
    setSelectedId(null);
    setSelectedIds(new Set());
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  }
  // Pointer-down på område-resize-handtaket. Symmetrisk med node-resize.
  function onPointerDownAreaResize(e: React.PointerEvent, a: CanvasArea) {
    e.stopPropagation();
    e.preventDefault();
    setResizeAreaId(a.id);
    setSelectedAreaId(a.id);
    setSelectedId(null);
    setSelectedIds(new Set());
    resizeAreaStartRef.current = {
      id: a.id,
      w: a.w,
      h: a.h,
      pointerX: e.clientX,
      pointerY: e.clientY,
    };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  }

  function startConnect(id: string, branch: "true" | "false" | null = null) {
    setConnect((prev) => (prev && prev.from === id && prev.branch === branch ? null : { from: id, branch }));
  }
  function tryFinishConnect(targetId: string) {
    if (!connect || connect.from === targetId) return;
    // Self-loop og duplikater forhindres for å holde grafen kjørbar
    // (engine har BFS med visited-set, men edges blir støy uten det).
    // For branch-edges anses (from,to,branch) som unik.
    // Task #683 — Sjekk for duplikat før vi pusher undo-snapshot, slik
    // at en "no-op" connect (f.eks. dobbeltklikk på samme target) ikke
    // forurenser undo-stacken med en tom entry.
    const dup = edges.some((e) =>
      e.from === connect.from && e.to === targetId && (e.branch ?? null) === (connect.branch ?? null),
    );
    if (dup) {
      setConnect(null);
      return;
    }
    pushUndoSnapshot(nodes);
    const ne: CanvasEdge = connect.branch
      ? { from: connect.from, to: targetId, branch: connect.branch }
      : { from: connect.from, to: targetId };
    setEdges((prev) => [...prev, ne]);
    setConnect(null);
  }
  function removeEdge(idx: number) {
    // Task #683 — Snapshot pre-mutasjon slik at admin kan angre en
    // utilsiktet kant-sletting (f.eks. klikk på "x" på en linje).
    pushUndoSnapshot(nodes);
    setEdges((prev) => prev.filter((_, i) => i !== idx));
  }

  // Velg en run i logg-fanen. Speiler også besøkte noder i canvas så
  // bytt-til-canvas viser sporet for nettopp valgt run (ikke siste).
  function selectRun(r: AutomationRunRow) {
    setSelectedRunId(r.id);
    applyRunDetails(r);
  }

  // Hopp fra logg-rad til den faktiske noden i canvas-en. Setter
  // selected + et midlertidig flash-ring, og scroller canvas-en slik at
  // noden er synlig (best-effort — krever at canvas-grid er montert).
  function jumpToNode(nodeId: string) {
    const node = nodes.find((n) => n.id === nodeId);
    if (!node) return;
    setTab("canvas");
    selectSingleNode(nodeId);
    setFlashId(nodeId);
    window.setTimeout(() => {
      setFlashId((cur) => (cur === nodeId ? null : cur));
    }, 1800);
    // Vent et tick slik at canvas-en er rendret før vi panner. Etter
    // Task #671 har canvas overflow-hidden + transform, så vi kan ikke
    // bruke scrollTo lenger. I stedet sentrerer vi noden i viewporten
    // ved å regne ut nytt pan-offset basert på gjeldende zoom.
    window.setTimeout(() => {
      const el = canvasRef.current;
      if (!el) return;
      const cx = el.clientWidth / 2;
      const cy = el.clientHeight / 2;
      setPan({
        x: cx - (node.x + NODE_W / 2) * zoom,
        y: cy - (node.y + NODE_H / 2) * zoom,
      });
    }, 60);
  }

  function onPointerDownNode(e: React.PointerEvent, n: CanvasNode) {
    if ((e.target as HTMLElement).closest("[data-no-drag]")) return;
    // Når brukeren panner (mellomrom eller middle-mouse) skal node-drag
    // ikke starte — la canvas-handleren ta over via bobling.
    if (spaceDownRef.current || e.button === 1) return;
    // Task #696 — Shift/Cmd/Ctrl-klikk toggler noden i multi-select-
    // settet uten å starte drag. La pointer-capture være — admin
    // forventer ren markering (Figma/Miro-stil).
    if (e.shiftKey || e.metaKey || e.ctrlKey) {
      e.stopPropagation();
      toggleNodeSelection(n.id);
      return;
    }
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    // Task #671 — Konverter viewport-koordinater til world-koordinater
    // (kompenser for pan/zoom) slik at offset blir riktig uansett zoom-nivå.
    const worldX = (e.clientX - rect.left - pan.x) / zoom;
    const worldY = (e.clientY - rect.top - pan.y) / zoom;
    dragOffset.current = { dx: worldX - n.x, dy: worldY - n.y };
    // Task #669 — snapshot posisjonene FØR dragingen starter, slik at vi
    // pusher én undo-entry per slipp (ikke én per pointermove).
    dragStartNodesRef.current = snapshotNodes(nodes);
    // Task #685 — husk origo for dragget slik at et overlappende drop
    // kan rulles tilbake hit hvis vi ikke finner en ledig grid-celle.
    dragOriginRef.current = { id: n.id, x: n.x, y: n.y };
    setDragId(n.id);
    // Task #696 — Hvis noden allerede er en del av multi-select, behold
    // settet (men gjør den klikkede til primær for inspector). Hvis
    // ikke, kollaps til kun denne noden.
    if (selectedIds.has(n.id) && selectedIds.size > 1) {
      setSelectedId(n.id);
      setSelectedAreaId(null);
    } else {
      selectSingleNode(n.id);
    }
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  }
  function onPointerDownCanvas(e: React.PointerEvent) {
    // Pan-gest: middle-mouse, eller venstre museknapp + mellomromstast.
    const isPan = e.button === 1 || (e.button === 0 && spaceDownRef.current);
    if (!isPan) return;
    e.preventDefault();
    panStateRef.current = { startX: e.clientX, startY: e.clientY, panX: pan.x, panY: pan.y };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  }
  function onPointerMoveCanvas(e: React.PointerEvent) {
    if (panStateRef.current) {
      const ps = panStateRef.current;
      setPan({ x: ps.panX + (e.clientX - ps.startX), y: ps.panY + (e.clientY - ps.startY) });
      return;
    }
    // Task #694 — Område-resize. Symmetrisk med node-resize, men
    // snap-naboer er andre områder (ikke noder), og minW/minH er
    // MIN_AREA_W/MIN_AREA_H. Områder kan ligge oppå noder, så vi
    // tester ikke overlap mot dem.
    if (resizeAreaId) {
      const start = resizeAreaStartRef.current;
      const target = areas.find((a) => a.id === resizeAreaId);
      if (!start || !target) return;
      const rawW = start.w + (e.clientX - start.pointerX) / zoom;
      const rawH = start.h + (e.clientY - start.pointerY) / zoom;
      const others = areas.filter((a) => a.id !== resizeAreaId);
      // Områder bruker bare "se"-håndtak — venstre/topp-anker beveger
      // seg ikke, så vi forventer at returnerte x/y matcher target.x/y.
      const { w, h } = snapResizeSize(
        target.x, target.y, rawW, rawH, "se", target, others, MIN_AREA_W, MIN_AREA_H,
      );
      updateArea(resizeAreaId, { w, h });
      return;
    }
    // Task #694 — Område-drag. Beregn ny posisjon for området, så
    // applyer samme delta på alle medlemsnoder fra drag-start
    // snapshot. Snap kun mot andre områder (ikke noder); det gir den
    // mest forutsigbare oppførselen siden områder typisk skal
    // justeres mot hverandre, ikke mot enkeltnoder de inneholder.
    if (dragAreaId) {
      const startSnap = dragAreaStartRef.current;
      if (!startSnap || startSnap.areaId !== dragAreaId) return;
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect) return;
      const worldX = (e.clientX - rect.left - pan.x) / zoom;
      const worldY = (e.clientY - rect.top - pan.y) / zoom;
      const rawX = worldX - areaDragOffset.current.dx;
      const rawY = worldY - areaDragOffset.current.dy;
      const target = areas.find((a) => a.id === dragAreaId);
      if (!target) return;
      const otherAreas = areas.filter((a) => a.id !== dragAreaId);
      const { x, y } = snapDragPosition(rawX, rawY, dragAreaId, [target, ...otherAreas]);
      const dx = x - startSnap.areaX;
      const dy = y - startSnap.areaY;
      setAreas((prev) => prev.map((a) => (a.id === dragAreaId ? { ...a, x, y } : a)));
      // Drag medlemsnoder med samme delta. Bruker startposisjonen så
      // floating-point-drift ikke bygger seg opp under lange drag.
      setNodes((prev) => prev.map((n) => {
        const origin = startSnap.memberOriginById[n.id];
        if (!origin) return n;
        return { ...n, x: origin.x + dx, y: origin.y + dy };
      }));
      return;
    }
    // Task #689 — Resize har prioritet over drag (de er gjensidig
    // utelukkende: onPointerDownResize stopper bubbling så drag aldri
    // starter). Vi beregner ny w/h fra delta i pekerposisjon, dividert
    // på zoom (task #671) slik at resize-hastigheten matcher world-space
    // mens admin har zoomet inn/ut, og kjører snapResizeSize for å lime
    // høyre/bunn-kanten til naboers linjer.
    if (resizeId) {
      // Task #696 — Multi-resize. Vi skalerer hele gruppe-bbox-en
      // proporsjonalt rundt det fastlåste hjørnet (anchor) — samme
      // matematikk som snapResizeSize, men anvendt på en syntetisk
      // gruppe-rect. Snap mot ikke-valgte noder så hjelpelinjer og
      // limeoppførsel matcher enkelt-resize.
      const m = multiResizeStartRef.current;
      if (m) {
        const dx = (e.clientX - m.pointerX) / zoom;
        const dy = (e.clientY - m.pointerY) / zoom;
        const dir = m.dir;
        let rawGX = m.gx, rawGY = m.gy, rawGW = m.gw, rawGH = m.gh;
        if (dir.includes("e")) rawGW = m.gw + dx;
        if (dir.includes("w")) { rawGX = m.gx + dx; rawGW = m.gw - dx; }
        if (dir.includes("s")) rawGH = m.gh + dy;
        if (dir.includes("n")) { rawGY = m.gy + dy; rawGH = m.gh - dy; }
        // Per-node min-skala — gruppen kan ikke skaleres mindre enn at
        // den minste noden faller under MIN_NODE_W/MIN_NODE_H.
        let minScaleX = 0;
        let minScaleY = 0;
        for (const id of m.ids) {
          const o = m.perNode[id];
          if (!o) continue;
          if (o.w > 0) minScaleX = Math.max(minScaleX, MIN_NODE_W / o.w);
          if (o.h > 0) minScaleY = Math.max(minScaleY, MIN_NODE_H / o.h);
        }
        const groupMinW = Math.max(MIN_NODE_W, m.gw * minScaleX);
        const groupMinH = Math.max(MIN_NODE_H, m.gh * minScaleY);
        const synthetic: SnapRect = { id: "__multi_resize__", x: rawGX, y: rawGY, w: rawGW, h: rawGH };
        const others = nodes.filter((n) => !m.origIds.has(n.id));
        const { x: gxN, y: gyN, w: gwN, h: ghN } = snapResizeSize(
          rawGX, rawGY, rawGW, rawGH, dir, synthetic, others, groupMinW, groupMinH,
        );
        const sx = m.gw > 0 ? gwN / m.gw : 1;
        const sy = m.gh > 0 ? ghN / m.gh : 1;
        const hasE = dir.includes("e"), hasW = dir.includes("w");
        const hasN = dir.includes("n"), hasS = dir.includes("s");
        const horiz = hasE || hasW;
        const vert = hasN || hasS;
        const newAnchorX = hasW && !hasE ? gxN + gwN : gxN;
        const newAnchorY = hasN && !hasS ? gyN + ghN : gyN;
        setNodes((prev) => prev.map((nn) => {
          const orig = m.perNode[nn.id];
          if (!orig) return nn;
          const nx = horiz ? newAnchorX + (orig.x - m.anchorX) * sx : orig.x;
          const nw = horiz ? Math.max(MIN_NODE_W, orig.w * sx) : orig.w;
          const ny = vert ? newAnchorY + (orig.y - m.anchorY) * sy : orig.y;
          const nh = vert ? Math.max(MIN_NODE_H, orig.h * sy) : orig.h;
          return { ...nn, x: nx, y: ny, w: nw, h: nh };
        }));
        return;
      }
      const start = resizeStartRef.current;
      const target = nodes.find((n) => n.id === resizeId);
      if (!start || !target) return;
      // Task #693 — Beregn ny bbox fra start-tilstand basert på retning.
      // For W-/N-kanter flytter venstre/topp-anker SAMTIDIG som
      // bredde/høyde reduseres, slik at høyre/bunn-kanten holder seg
      // fast. dx/dy deles på zoom (task #671) så pekerhastigheten matcher
      // world-space.
      const dx = (e.clientX - start.pointerX) / zoom;
      const dy = (e.clientY - start.pointerY) / zoom;
      const dir = start.dir;
      let rawX = start.x;
      let rawY = start.y;
      let rawW = start.w;
      let rawH = start.h;
      if (dir.includes("e")) rawW = start.w + dx;
      if (dir.includes("w")) { rawX = start.x + dx; rawW = start.w - dx; }
      if (dir.includes("s")) rawH = start.h + dy;
      if (dir.includes("n")) { rawY = start.y + dy; rawH = start.h - dy; }
      const { x, y, w, h } = snapResizeSize(rawX, rawY, rawW, rawH, dir, target, nodes);
      updateNode(resizeId, { x, y, w, h });
      return;
    }
    if (!dragId) return;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    // Task #658 — snap til 24px-grid (samme som canvas-bakgrunnen) slik at
    // noder klikker visuelt på linjene og JSON-koordinatene er ryddige.
    // Task #671 — kompenser for pan/zoom før snap, ellers driver noder
    // vekk når admin har zoomet eller pannet canvas.
    // Task #684 — Hvis en hjelpelinje er aktiv (kant/midt mot annen node
    // innenfor GUIDE_TOLERANCE) overstyrer snapDragPosition grid-snap og
    // limer noden eksakt på linjen, slik at rader/kolonner blir
    // pikselperfekte. Vi konverterer viewport→world-koords FØRST slik at
    // hjelpelinje-snap virker også når canvas er zoomet/pannet.
    const worldX = (e.clientX - rect.left - pan.x) / zoom;
    const worldY = (e.clientY - rect.top - pan.y) / zoom;
    const rawX = worldX - dragOffset.current.dx;
    const rawY = worldY - dragOffset.current.dy;
    const { x, y } = snapDragPosition(rawX, rawY, dragId, nodes);
    updateNode(dragId, { x, y });
  }

  // Task #689 — Resize-handle starter en separat interaksjon. Vi stopper
  // event-propagering så onPointerDownNode ikke også starter en drag, og
  // tar pointer-capture på handle-elementet selv. dragStartNodesRef
  // gjenbrukes som undo-snapshot — én entry per resize-operasjon, slik
  // som drag — så Ctrl+Z ruller størrelsen tilbake.
  // Task #693 — `dir` velger hvilke kanter som er aktive. Lagrer også
  // start-x/y slik at venstre/topp-anker kan flyttes for W/N-retninger.
  function onPointerDownResize(e: React.PointerEvent, n: CanvasNode, dir: ResizeDir) {
    e.stopPropagation();
    e.preventDefault();
    setResizeId(n.id);
    // Task #696 — Hvis håndtaket starter på en node som er en del av
    // multi-select-settet (med >1 node), bygger vi multi-resize-state
    // slik at samme drag skalerer alle valgte noder rundt samme anker.
    // Hvis ikke, kollaps til ren enkelt-resize på denne noden.
    const isMulti = selectedIds.has(n.id) && selectedIds.size > 1;
    if (isMulti) {
      setSelectedId(n.id);
      setSelectedAreaId(null);
      const sel = nodes.filter((nn) => selectedIds.has(nn.id));
      const ids = sel.map((s) => s.id);
      const gx = Math.min(...sel.map((s) => s.x));
      const gy = Math.min(...sel.map((s) => s.y));
      const gxMax = Math.max(...sel.map((s) => s.x + nodeW(s)));
      const gyMax = Math.max(...sel.map((s) => s.y + nodeH(s)));
      const gw = gxMax - gx;
      const gh = gyMax - gy;
      const hasE = dir.includes("e"), hasW = dir.includes("w");
      const hasN = dir.includes("n"), hasS = dir.includes("s");
      const anchorX = hasW && !hasE ? gx + gw : gx;
      const anchorY = hasN && !hasS ? gy + gh : gy;
      const perNode: Record<string, { x: number; y: number; w: number; h: number }> = {};
      for (const s of sel) perNode[s.id] = { x: s.x, y: s.y, w: nodeW(s), h: nodeH(s) };
      multiResizeStartRef.current = {
        ids,
        origIds: new Set(ids),
        dir,
        pointerX: e.clientX,
        pointerY: e.clientY,
        gx, gy, gw, gh,
        anchorX, anchorY,
        perNode,
      };
    } else {
      multiResizeStartRef.current = null;
      selectSingleNode(n.id);
    }
    resizeStartRef.current = {
      id: n.id,
      x: n.x,
      y: n.y,
      w: nodeW(n),
      h: nodeH(n),
      pointerX: e.clientX,
      pointerY: e.clientY,
      dir,
    };
    dragStartNodesRef.current = snapshotNodes(nodes);
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  }
  function onPointerUpCanvas() {
    // Task #671 — Avslutt evt. pan-gest. panStateRef nulles uansett
    // (billig), og hvis admin ikke faktisk pannet er det en no-op.
    panStateRef.current = null;
    // Task #685 — Avvis drop som overlapper en annen node. Vi prøver
    // først å bumpe noden til nærmeste ledige grid-celle; hvis ingen
    // er innenfor søke-radiusen, ruller vi tilbake til posisjonen vi
    // husket i dragOriginRef. I begge tilfeller flasher vi en kort
    // forklarende badge i topplinjen slik at admin forstår at noden
    // hoppet av seg selv. Auto-layout-knappen er fortsatt tilgjengelig
    // for å rydde opp eldre lagrede grafer som allerede har overlapp.
    let resolvedNodes = nodes;
    if (dragId) {
      const dragged = nodes.find((n) => n.id === dragId);
      const overlaps = dragged
        ? nodes.some((other) => other.id !== dragId && nodesOverlap(dragged, other))
        : false;
      if (dragged && overlaps) {
        const free = findFreeGridCell(dragged, nodes);
        const origin = dragOriginRef.current;
        const fallback = origin && origin.id === dragId ? { x: origin.x, y: origin.y } : null;
        const target = free ?? fallback;
        if (target) {
          resolvedNodes = nodes.map((n) =>
            n.id === dragId ? { ...n, x: target.x, y: target.y } : n,
          );
          setNodes(resolvedNodes);
          // Task #691 — For "snapped" bærer vi pre-drag-posisjonen med
          // i badgen slik at admin kan rulle bumpen tilbake med ett klikk.
          // "rolledback" trenger ikke revert-data — noden er allerede der.
          // `undoLenAfter` = stack-lengden etter at denne dragens
          // pre-drag-snapshot blir pushet lenger ned i handleren
          // (`changed` blir true for snapped siden posisjonen endret seg
          // fra origin til ledig celle), slik at undoBump kan verifisere
          // at bump-entryen fortsatt er på toppen før den popper.
          flashBump(
            free ? "snapped" : "rolledback",
            free && origin && origin.id === dragId
              ? { nodeId: dragId, x: origin.x, y: origin.y, undoLenAfter: undoStack.length + 1 }
              : undefined,
          );
        }
      }
    }
    // Task #689 — Resize-slipp. Hvis snap-resultatet vokser noden inn i
    // en nabo, ruller vi størrelsen tilbake til start-w/h fra
    // resizeStartRef. Vi gjør IKKE auto-bump-til-ledig-celle her — for
    // resize gir det mening kun å beholde brukerens venstre/topp-anker.
    // Task #693 — Rollbacker også x/y siden W/N-retninger flytter
    // venstre/topp-anker; ellers ville et avvist resize-resultat etterlatt
    // noden flyttet uten å være endret i størrelse.
    if (resizeId) {
      // Task #696 — Multi-resize-overlap. Hvis noen av de skalerte
      // nodene har endt opp oppå en ikke-valgt nabo, ruller vi hele
      // operasjonen tilbake til pre-resize-størrelser/posisjoner — én
      // node krasjet ⇒ alle ruller tilbake (se Done-kriteriene).
      const m = multiResizeStartRef.current;
      if (m) {
        const sel = resolvedNodes.filter((n) => m.origIds.has(n.id));
        const others = resolvedNodes.filter((n) => !m.origIds.has(n.id));
        let overlaps = false;
        for (const s of sel) {
          for (const o of others) {
            if (nodesOverlap(s, o)) { overlaps = true; break; }
          }
          if (overlaps) break;
        }
        if (overlaps) {
          resolvedNodes = resolvedNodes.map((n) => {
            const o = m.perNode[n.id];
            return o ? { ...n, x: o.x, y: o.y, w: o.w, h: o.h } : n;
          });
          setNodes(resolvedNodes);
          flashBump("resize-rolledback");
        }
      } else {
        const start = resizeStartRef.current;
        const target = resolvedNodes.find((n) => n.id === resizeId);
        const overlaps = target
          ? resolvedNodes.some((other) => other.id !== resizeId && nodesOverlap(target, other))
          : false;
        if (target && overlaps && start && start.id === resizeId) {
          resolvedNodes = resolvedNodes.map((n) =>
            n.id === resizeId ? { ...n, x: start.x, y: start.y, w: start.w, h: start.h } : n,
          );
          setNodes(resolvedNodes);
          flashBump("resize-rolledback");
        }
      }
    }
    // Task #697 — Etter at posisjonen er ferdig stabilisert (anti-overlap
    // og resize-rollback har kjørt), oppdaterer vi `areaId` på den dratte
    // / resizede noden basert på FINAL bbox. Hvis den nå ligger fullt ut
    // inni et område får den eksplisitt medlemskap (markeres visuelt og
    // blir med ved senere område-drag); hvis ikke nulles eventuell
    // gammel `areaId` så grupperingen blir bevisst og synlig.
    const movedId = dragId ?? resizeId;
    if (movedId) {
      const moved = resolvedNodes.find((n) => n.id === movedId);
      if (moved) {
        const containing = areas.find((a) => nodeIsInsideArea(moved, a));
        const newAreaId = containing ? containing.id : undefined;
        if (newAreaId !== moved.areaId) {
          resolvedNodes = resolvedNodes.map((n) =>
            n.id === movedId ? { ...n, areaId: newAreaId } : n,
          );
          setNodes(resolvedNodes);
        }
      }
    }
    // Task #669 — Push pre-drag snapshot til undo-stacken kun hvis
    // brukeren faktisk flyttet noden (ellers blir et rent klikk en
    // "tom" undo-entry som er forvirrende). Sammenligner posisjoner
    // mot snapshotet vi tok i onPointerDownNode. Bruker resolvedNodes
    // (etter eventuell anti-overlap-justering) slik at en rollback til
    // origo ikke blir registrert som en flytting.
    // Task #689 — Sammenligner også w/h slik at en ren resize (uten å
    // flytte) også blir undo-bar.
    if ((dragId || resizeId) && dragStartNodesRef.current) {
      const before = dragStartNodesRef.current;
      const changed = resolvedNodes.some((n) => {
        const b = before.find((x) => x.id === n.id);
        return !b
          || b.x !== n.x || b.y !== n.y
          || (b.w ?? NODE_W) !== (n.w ?? NODE_W)
          || (b.h ?? NODE_H) !== (n.h ?? NODE_H)
          // Task #697 — Inkluder areaId så et drag som KUN endret
          // gruppe-medlemskap (uten å flytte noden i grid-celler) også
          // blir undo-bart.
          || b.areaId !== n.areaId;
      });
      if (changed) {
        // Task #694 — Områdene er ikke endret av en ren node-drag/-resize,
        // så vi snapshotter dagens areas sammen med pre-drag-nodene.
        // Task #683 — Kanter er heller ikke endret av drag/resize, men må
        // med i snapshotet for at undo-stacken skal være konsistent.
        const beforeAreas = areas.map((a) => ({ ...a }));
        const beforeEdges = snapshotEdges(edges);
        setUndoStack((s) => {
          const next = [...s, { nodes: before, areas: beforeAreas, edges: beforeEdges }];
          if (next.length > UNDO_LIMIT) next.splice(0, next.length - UNDO_LIMIT);
          return next;
        });
        setRedoStack([]);
      }
    }
    // Task #694 — Område-drag/-resize avsluttes. Push én undo-entry pr.
    // område-operasjon basert på pre-drag-snapshot vi tok ved drag-start.
    // Områdene tillater overlap (de er rene visuelle grupper), så vi
    // gjør ikke noen anti-overlap-rollback her.
    if (dragAreaId && dragAreaStartRef.current) {
      const snap = dragAreaStartRef.current;
      const cur = areas.find((a) => a.id === dragAreaId);
      const moved = cur ? (cur.x !== snap.areaX || cur.y !== snap.areaY) : false;
      if (moved) {
        // Bygg pre-drag-snapshot: området med start-pos + medlemsnoder
        // med start-pos. Andre noder/områder beholder dagens verdi.
        const beforeAreas = areas.map((a) =>
          a.id === dragAreaId ? { ...a, x: snap.areaX, y: snap.areaY } : { ...a },
        );
        const beforeNodes = nodes.map((n) => {
          const origin = snap.memberOriginById[n.id];
          return origin ? { ...n, x: origin.x, y: origin.y } : { ...n, config: { ...(n.config ?? {}) } };
        });
        const beforeEdges = snapshotEdges(edges);
        setUndoStack((s) => {
          const next = [...s, { nodes: beforeNodes, areas: beforeAreas, edges: beforeEdges }];
          if (next.length > UNDO_LIMIT) next.splice(0, next.length - UNDO_LIMIT);
          return next;
        });
        setRedoStack([]);
      }
    }
    if (resizeAreaId && resizeAreaStartRef.current) {
      const snap = resizeAreaStartRef.current;
      const cur = areas.find((a) => a.id === resizeAreaId);
      const changed = cur ? (cur.w !== snap.w || cur.h !== snap.h) : false;
      if (changed) {
        const beforeAreas = areas.map((a) =>
          a.id === resizeAreaId ? { ...a, w: snap.w, h: snap.h } : { ...a },
        );
        const beforeNodes = snapshotNodes(nodes);
        const beforeEdges = snapshotEdges(edges);
        setUndoStack((s) => {
          const next = [...s, { nodes: beforeNodes, areas: beforeAreas, edges: beforeEdges }];
          if (next.length > UNDO_LIMIT) next.splice(0, next.length - UNDO_LIMIT);
          return next;
        });
        setRedoStack([]);
      }
    }
    dragStartNodesRef.current = null;
    dragOriginRef.current = null;
    resizeStartRef.current = null;
    multiResizeStartRef.current = null;
    dragAreaStartRef.current = null;
    resizeAreaStartRef.current = null;
    setDragId(null);
    setResizeId(null);
    setDragAreaId(null);
    setResizeAreaId(null);
  }

  // Task #669 — Globale keyboard-snarveier. Ctrl/Cmd+Z = angre,
  // Ctrl/Cmd+Shift+Z eller Ctrl+Y = gjør om. Vi avstår når fokuset er
  // i et input/textarea/contentEditable-felt slik at brukeren kan
  // angre tekst-redigering der naturlig.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const key = e.key.toLowerCase();
      if (key === "z" && !e.shiftKey) {
        if (undoStack.length === 0) return;
        e.preventDefault();
        undo();
      } else if ((key === "z" && e.shiftKey) || key === "y") {
        if (redoStack.length === 0) return;
        e.preventDefault();
        redo();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [undoStack, redoStack, nodes, areas, edges]);

  // Task #671 — Mellomromstast aktiverer pan-modus. Vi ignorerer keypress
  // i input/textarea slik at admin kan skrive mellomrom i konfig-felt.
  useEffect(() => {
    const isFormField = (el: EventTarget | null): boolean => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Space" && !e.repeat && !isFormField(e.target)) {
        e.preventDefault();
        setSpaceDown(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") setSpaceDown(false);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, []);

  // Task #671 — Zoom-grenser: 25 % til 200 %. 25 % er nok til å se
  // virkelig store grafer, 200 % er nok til presis edge-klikking på
  // små skjermer.
  const ZOOM_MIN = 0.25;
  const ZOOM_MAX = 2;
  function clampZoom(z: number): number {
    return Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, z));
  }
  function zoomTo(next: number) {
    const clamped = clampZoom(next);
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect || clamped === zoom) { setZoom(clamped); return; }
    // Behold sentrum av viewporten visuelt fast under zoom.
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    setPan((p) => ({
      x: cx - ((cx - p.x) / zoom) * clamped,
      y: cy - ((cy - p.y) / zoom) * clamped,
    }));
    setZoom(clamped);
  }
  // Task #686 — Ctrl/⌘ + scrollehjul (og touchpad pinch, som nettlesere
  // sender som wheel + ctrlKey) zoomer rundt musepekeren. Vanlig
  // scrollehjul uten modifier brukes til pan i canvas. Vi må binde
  // listeneren manuelt med { passive: false } for å kunne kalle
  // preventDefault — Reacts onWheel er passive som standard.
  const zoomRef = useRef(zoom);
  useEffect(() => { zoomRef.current = zoom; }, [zoom]);
  // Canvas-noden er conditionally mounted (kun synlig i tab="canvas"),
  // så et useEffect med [] vil ikke binde nytt listenere når admin
  // bytter tab og tilbake. Vi sporer derfor selve DOM-elementet i state
  // og rebinder via useEffect når elementet endrer seg.
  const [canvasEl, setCanvasEl] = useState<HTMLDivElement | null>(null);
  const setCanvasRef = useCallback((node: HTMLDivElement | null) => {
    canvasRef.current = node;
    setCanvasEl(node);
  }, []);
  useEffect(() => {
    const el = canvasEl;
    if (!el) return;
    function onWheel(e: WheelEvent) {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const rect = el!.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        const cur = zoomRef.current;
        // Eksponentiell skalering gjør pinch-to-zoom jevnt og hindrer
        // hopp ved store deltaY-verdier fra musehjul.
        const factor = Math.exp(-e.deltaY * 0.0015);
        const next = clampZoom(cur * factor);
        if (next === cur) return;
        setPan((p) => ({
          x: mx - ((mx - p.x) / cur) * next,
          y: my - ((my - p.y) / cur) * next,
        }));
        setZoom(next);
        zoomRef.current = next;
      } else {
        // Pan med vanlig scrollehjul/touchpad. preventDefault hindrer at
        // siden bak canvas scroller samtidig.
        e.preventDefault();
        const dx = e.deltaX;
        const dy = e.deltaY;
        if (dx === 0 && dy === 0) return;
        setPan((p) => ({ x: p.x - dx, y: p.y - dy }));
      }
    }
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [canvasEl]);
  function onFitToScreen() {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    if (nodes.length === 0) { setZoom(1); setPan({ x: 0, y: 0 }); return; }
    const minX = Math.min(...nodes.map((n) => n.x));
    const minY = Math.min(...nodes.map((n) => n.y));
    const maxX = Math.max(...nodes.map((n) => n.x + NODE_W));
    const maxY = Math.max(...nodes.map((n) => n.y + NODE_H));
    const padding = 48;
    const contentW = (maxX - minX) + padding * 2;
    const contentH = (maxY - minY) + padding * 2;
    const scale = clampZoom(Math.min(rect.width / contentW, rect.height / contentH));
    const offsetX = (rect.width - (maxX - minX) * scale) / 2 - minX * scale;
    const offsetY = (rect.height - (maxY - minY) * scale) / 2 - minY * scale;
    setZoom(scale);
    setPan({ x: offsetX, y: offsetY });
  }

  // Task #694 — Bygger lagre-payloaden med både nodes/edges og områder
  // pakket inn i `settings.areas`. Vi merger inn evt. eksisterende
  // settings-felter slik at andre nøkler (lagt til av andre features)
  // ikke blir overskrevet av lagre-knappen i bygger-vinduet.
  function buildSavePayload() {
    const existingSettings = (flow.settings && typeof flow.settings === "object")
      ? (flow.settings as Record<string, unknown>)
      : {};
    return {
      nodes,
      edges,
      settings: { ...existingSettings, areas },
    };
  }

  async function onSave() {
    setSaving(true); setError(null);
    try {
      // Strip canvas-felt før lagring? Nei — runner ignorerer dem og vi
      // trenger dem ved neste åpning. Engine leser kun id/type/kind/config.
      await adminModulesApi.updateAutomationFlow(flow.id, buildSavePayload());
      // Oppdater baseline med samme snapshot vi nettopp sendte. Dette
      // tilbakestiller `dirty` slik at admin kan klikke "Kjør nå" rett
      // etter "Lagre" uten å lukke editoren.
      setBaseline(JSON.stringify({ nodes, edges, areas }));
      // Task #669 — Nullstill undo/redo-historikk etter vellykket lagring.
      // Den nye serverversjonen er nå "sannheten", så å angre tilbake til
      // en pre-save-tilstand ville vært misvisende.
      setUndoStack([]);
      setRedoStack([]);
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally { setSaving(false); }
  }

  async function onRun() {
    // Hvis det finnes ulagrede endringer: lagre først, så kjør. Dette
    // unngår «Save → Run» som to separate klikk og garanterer at den
    // som faktisk kjøres er det admin ser i canvas-en.
    setRunning(true); setError(null); setVisited(new Set());
    try {
      if (dirty) {
        await adminModulesApi.updateAutomationFlow(flow.id, buildSavePayload());
        setBaseline(JSON.stringify({ nodes, edges, areas }));
        // Task #669 — Som i onSave: serverversjonen er ny baseline,
        // så undo/redo-historikken er ikke lenger meningsfull.
        setUndoStack([]);
        setRedoStack([]);
      }
      await adminModulesApi.runAutomationFlow(flow.id);
      // Hent siste run-rad for executed-listen (run-now skriver
      // ferdig-statusen synkront).
      const res = await adminModulesApi.automationRuns({ kind: "automation_flow", referenceId: flow.id, limit: 1 });
      const r = res.rows[0];
      if (r) applyRunDetails(r);
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally { setRunning(false); }
  }

  const cfg = (selected?.config ?? {}) as Record<string, string | undefined>;

  return (
    <div className="fixed inset-0 z-50 bg-slate-100 flex flex-col" data-testid="overlay-flow-editor">
      <div className="bg-white border-b border-slate-200 px-5 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3 min-w-0">
          <button onClick={onClose} className="text-sm text-slate-600 hover:text-slate-900" data-testid="btn-close-flow-editor">{t("automatiseringsBygger:tilbake")}</button>
          <span className="text-sm font-semibold text-slate-900 truncate" data-testid="text-flow-editor-name">{flow.name}</span>
          <StatusPill tone={flow.isActive ? "ok" : "neutral"}>{flow.isActive ? "Aktiv" : "Pauset"}</StatusPill>
          <span className="text-[11px] text-slate-500">Trigger: {TRIGGER_LABELS[flow.trigger] ?? flow.trigger}</span>
          {dirty && <span className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5" data-testid="text-flow-dirty">Ulagrede endringer</span>}
          {/* Task #685 — Forklarer hvorfor en node hoppet etter et drop. */}
          {bumpInfo && (
            <span
              key={bumpInfo.ts}
              className="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded px-1.5 py-0.5 inline-flex items-center gap-1.5"
              data-testid="badge-flow-bump"
            >
              <span>
                {bumpInfo.kind === "snapped"
                  ? t("automatiseringsBygger:plassenVarOpptattFlyttetTil")
                  : bumpInfo.kind === "resize-rolledback"
                    ? t("automatiseringsBygger:nyStoerrelseOverlappetEnNabo")
                    : t("automatiseringsBygger:plassenVarOpptattRulletTilbake")}
              </span>
              {/* Task #691 — Sekundær handling: rull bumpen tilbake til
                  pre-drag-posisjonen uten at admin må huske Ctrl+Z. */}
              {bumpInfo.revert && (
                <button
                  type="button"
                  onClick={undoBump}
                  className="underline decoration-dotted text-rose-800 hover:text-rose-900"
                  data-testid="btn-flow-bump-undo"
                  title={t("automatiseringsBygger:flyttNodenTilbakeTilPosisjonen")}
                >
                  Angre flytting
                </button>
              )}
            </span>
          )}
          {/* Task #657 — fane-bryter mellom Canvas og Kjørings-logg. */}
          <div className="ml-2 flex items-stretch border border-slate-200 rounded-md overflow-hidden">
            <button
              onClick={() => setTab("canvas")}
              className={`text-[11px] px-2.5 py-1 ${tab === "canvas" ? "bg-cyan-50 text-cyan-700 font-medium" : "text-slate-600 hover:bg-slate-50"}`}
              data-testid="tab-flow-canvas"
            >Canvas</button>
            <button
              onClick={() => setTab("runs")}
              className={`text-[11px] px-2.5 py-1 border-l border-slate-200 ${tab === "runs" ? "bg-cyan-50 text-cyan-700 font-medium" : "text-slate-600 hover:bg-slate-50"}`}
              data-testid="tab-flow-runs"
            >{t("automatiseringsBygger:kjoeringsLogg")} ({flowRuns.length})</button>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {error && <span className="text-[12px] text-rose-600 mr-2" data-testid="text-flow-error">{error}</span>}
          {/* Task #669 — Dedikerte angre/gjør om-knapper. Ctrl+Z og
              Ctrl+Shift+Z fungerer også via global keydown-lytter. */}
          <button
            onClick={undo}
            disabled={undoStack.length === 0}
            className="text-sm border border-slate-200 text-slate-700 rounded-md px-2.5 py-1.5 hover:bg-slate-50 disabled:opacity-40"
            data-testid="btn-undo-flow"
            title="Angre siste node-flytting eller auto-layout (Ctrl+Z)"
          >↶ Angre</button>
          <button
            onClick={redo}
            disabled={redoStack.length === 0}
            className="text-sm border border-slate-200 text-slate-700 rounded-md px-2.5 py-1.5 hover:bg-slate-50 disabled:opacity-40"
            data-testid="btn-redo-flow"
            title={t("automatiseringsBygger:gjoerOmCtrlShiftZ")}
          >{t("automatiseringsBygger:gjoerOm")}</button>
          <button
            onClick={() => {
              // Task #669 — Snapshot FØR auto-layout flytter alle nodene,
              // slik at admin kan angre med Ctrl+Z eller knappen over.
              pushUndoSnapshot(nodes);
              setNodes(autoLayoutNodes(nodes, edges));
            }}
            disabled={nodes.length === 0}
            className="text-sm border border-slate-200 text-slate-700 rounded-md px-3 py-1.5 hover:bg-slate-50 disabled:opacity-50"
            data-testid="btn-auto-layout-flow"
            title="Plasser trigger til venstre og handlinger utover via BFS"
          >Auto-layout</button>
          {/* Task #671 — Zoom-kontroller. Tips om mellomromstast/middle-mouse i title. */}
          <div className="flex items-center border border-slate-200 rounded-md overflow-hidden" title={t("automatiseringsBygger:holdMellomromstastEllerBrukMidtre")}>
            <button
              onClick={() => zoomTo(zoom - 0.1)}
              disabled={zoom <= ZOOM_MIN + 0.001}
              className="text-sm text-slate-700 px-2 py-1.5 hover:bg-slate-50 disabled:opacity-40"
              data-testid="btn-flow-zoom-out"
              title="Zoom ut"
            >−</button>
            <button
              onClick={onFitToScreen}
              className="text-[11px] text-slate-700 px-2 py-1.5 hover:bg-slate-50 border-x border-slate-200 tabular-nums min-w-[52px]"
              data-testid="btn-flow-fit-to-screen"
              title="Tilpass til vindu"
            >{Math.round(zoom * 100)}%</button>
            <button
              onClick={() => zoomTo(zoom + 0.1)}
              disabled={zoom >= ZOOM_MAX - 0.001}
              className="text-sm text-slate-700 px-2 py-1.5 hover:bg-slate-50 disabled:opacity-40"
              data-testid="btn-flow-zoom-in"
              title="Zoom inn"
            >+</button>
          </div>
          <button onClick={onRun} disabled={running || nodes.length === 0} className="text-sm border border-cyan-200 text-cyan-700 rounded-md px-3 py-1.5 hover:bg-cyan-50 disabled:opacity-50" data-testid="btn-run-flow-now">{running ? t("automatiseringsBygger:kjoerer") : t("automatiseringsBygger:kjoerNaa")}</button>
          <button onClick={onSave} disabled={saving || !dirty} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5 disabled:opacity-50`} data-testid="btn-save-flow-graph">{saving ? "Lagrer…" : "Lagre"}</button>
        </div>
      </div>

      {tab === "canvas" && (
      <div className="flex-1 grid grid-cols-12 gap-0 min-h-0">
        {/* Palette */}
        <aside className="col-span-2 bg-white border-r border-slate-200 p-3 space-y-3 overflow-y-auto">
          <div className="text-[10px] tracking-wider uppercase text-slate-500">Triggere</div>
          <div className="space-y-1.5">
            {Object.entries(TRIGGER_LABELS).map(([k, label]) => (
              <button key={k} onClick={() => addNode("trigger", k)}
                className="w-full text-left text-[12px] border border-slate-200 rounded-md px-2.5 py-1.5 hover:bg-slate-50 flex items-center gap-2"
                data-testid={`btn-add-trigger-${k}`}>
                <span className="w-5 h-5 grid place-items-center rounded bg-cyan-50 text-cyan-700 text-[11px]">◉</span>
                <span className="truncate">{label}</span>
              </button>
            ))}
          </div>
          <div className="text-[10px] tracking-wider uppercase text-slate-500 pt-2">Handlinger</div>
          <div className="space-y-1.5">
            {ACTION_PALETTE.map((a) => (
              <button key={a.kind} onClick={() => addNode("action", a.kind)}
                className="w-full text-left text-[12px] border border-slate-200 rounded-md px-2.5 py-1.5 hover:bg-slate-50"
                data-testid={`btn-add-action-${a.kind}`}>
                <div className="flex items-center gap-2">
                  <span className="w-5 h-5 grid place-items-center rounded bg-emerald-50 text-emerald-700 text-[11px]">{a.icon}</span>
                  <span className="truncate">{a.label}</span>
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5 ml-7">{a.hint}</div>
              </button>
            ))}
          </div>
          <div className="text-[10px] tracking-wider uppercase text-slate-500 pt-2">Logikk</div>
          <div className="space-y-1.5">
            {BRANCH_PALETTE.map((b) => (
              <button key={b.kind} onClick={() => addNode("branch", b.kind)}
                className="w-full text-left text-[12px] border border-slate-200 rounded-md px-2.5 py-1.5 hover:bg-slate-50"
                data-testid={`btn-add-branch-${b.kind}`}>
                <div className="flex items-center gap-2">
                  <span className="w-5 h-5 grid place-items-center rounded bg-purple-50 text-purple-700 text-[11px]">{b.icon}</span>
                  <span className="truncate">{b.label}</span>
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5 ml-7">{b.hint}</div>
              </button>
            ))}
          </div>
          {/* Task #656 — Tidsforsinkelse. Engine pauser flow-en på en
              delay-node og scheduler-jobben (`processPendingAutomationStepsJob`)
              vekker den når `scheduledAt` har passert. */}
          <div className="text-[10px] tracking-wider uppercase text-slate-500 pt-2">Tidsforsinkelse</div>
          <div className="space-y-1.5">
            {DELAY_PALETTE.map((d) => (
              <button key={d.kind} onClick={() => addNode("delay", d.kind)}
                className="w-full text-left text-[12px] border border-slate-200 rounded-md px-2.5 py-1.5 hover:bg-slate-50"
                data-testid={`btn-add-delay-${d.kind}`}>
                <div className="flex items-center gap-2">
                  <span className="w-5 h-5 grid place-items-center rounded bg-amber-50 text-amber-700 text-[11px]">{d.icon}</span>
                  <span className="truncate">{d.label}</span>
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5 ml-7">{d.hint}</div>
              </button>
            ))}
          </div>
          {/* Task #694 — Område-palette. Ett "Nytt område" gir en
              lavterskel måte å gruppere noder visuelt. Aktive områder
              vises i listen under for rask navigasjon (klikk = velg). */}
          <div className="text-[10px] tracking-wider uppercase text-slate-500 pt-2">{t("automatiseringsBygger:omraader")}</div>
          <button
            onClick={addArea}
            className="w-full text-left text-[12px] border border-dashed border-slate-300 rounded-md px-2.5 py-1.5 hover:bg-slate-50 flex items-center gap-2 text-slate-700"
            data-testid="btn-add-area"
            title={t("automatiseringsBygger:leggTilEtNyttVisuelt")}
          >
            <span className="w-5 h-5 grid place-items-center rounded bg-amber-50 text-amber-700 text-[11px]">▭</span>
            <span className="truncate">{t("automatiseringsBygger:nyttOmraade")}</span>
          </button>
          {areas.length > 0 && (
            <ul className="space-y-1" data-testid="list-flow-areas">
              {areas.map((a) => {
                const meta = AREA_COLORS.find((c) => c.value === a.color) ?? AREA_COLORS[0];
                const active = selectedAreaId === a.id;
                return (
                  <li key={a.id}>
                    <button
                      onClick={() => { setSelectedAreaId(a.id); setSelectedId(null); setSelectedIds(new Set()); }}
                      className={`w-full text-left text-[11px] rounded-md px-2 py-1 flex items-center gap-2 ${active ? "bg-cyan-50 border border-cyan-200" : "border border-transparent hover:bg-slate-50"}`}
                      data-testid={`btn-flow-area-list-${a.id}`}
                    >
                      <span className="inline-block w-2.5 h-2.5 rounded-sm flex-shrink-0" style={{ backgroundColor: meta.value }} aria-hidden />
                      <span className="truncate flex-1 text-slate-700">{a.name}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="text-[10px] text-slate-400 pt-2 border-t border-slate-100">
            {t("automatiseringsBygger:tipsKlikkKoblePaaEn")}
          </div>
        </aside>

        {/* Canvas */}
        <div
          ref={setCanvasRef}
          onPointerDown={onPointerDownCanvas}
          onPointerMove={onPointerMoveCanvas}
          onPointerUp={onPointerUpCanvas}
          onPointerLeave={onPointerUpCanvas}
          onClick={(e) => { if (e.target === e.currentTarget) { clearSelection(); setSelectedAreaId(null); setConnect(null); } }}
          className="col-span-7 relative overflow-hidden bg-slate-50"
          style={{
            minHeight: 0,
            cursor: panStateRef.current ? "grabbing" : spaceDown ? "grab" : "default",
          }}
          data-testid="flow-canvas"
        >
          {/* Task #671 — World-laget transformeres med translate+scale.
              SVG-edges, noder og bakgrunnsruter ligger inni og følger pan/zoom. */}
          <div
            onClick={(e) => { if (e.target === e.currentTarget) { clearSelection(); setSelectedAreaId(null); setConnect(null); } }}
            className="absolute top-0 left-0 bg-[radial-gradient(circle,_#e2e8f0_1px,_transparent_1px)] [background-size:24px_24px]"
            style={{
              width: 10000,
              height: 10000,
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transformOrigin: "0 0",
            }}
            data-testid="flow-canvas-world"
          >
          {/* Edges */}
          <svg className="absolute inset-0 pointer-events-none" width="10000" height="10000">
            <defs>
              <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                <path d="M0,0 L10,5 L0,10 z" fill="#94a3b8" />
              </marker>
              <marker id="arrow-warn" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                <path d="M0,0 L10,5 L0,10 z" fill="#f59e0b" />
              </marker>
            </defs>
            {edges.map((e, i) => {
              const a = nodes.find((n) => n.id === e.from);
              const b = nodes.find((n) => n.id === e.to);
              if (!a || !b) return null;
              // Task #689 — Bruk per-node størrelse slik at edges treffer
              // høyre kant og vertikal midte korrekt også på resizede noder.
              const x1 = a.x + nodeW(a);          // høyre kant av kilde
              const y1 = a.y + nodeH(a) / 2;
              const x2 = b.x;                     // venstre kant av mål
              const y2 = b.y + nodeH(b) / 2;
              const c1x = x1 + Math.max(40, (x2 - x1) / 2);
              const c2x = x2 - Math.max(40, (x2 - x1) / 2);
              const path = `M ${x1} ${y1} C ${c1x} ${y1}, ${c2x} ${y2}, ${x2} ${y2}`;
              const isVisited = visited.has(e.to);
              // Branch-edges får distinkt farge (grønn=Ja/lilla=Nei) for
              // visuell lesbarhet selv før run-now har fargelagt besøkte.
              const isBranch = !!e.branch;
              const baseColor = isBranch
                ? (e.branch === "true" ? "#10b981" : "#a855f7")
                : "#94a3b8";
              const stroke = isVisited ? "#10b981" : baseColor;
              const labelX = (x1 + x2) / 2;
              const labelY = (y1 + y2) / 2 - 6;
              return (
                <g key={i} className="pointer-events-auto">
                  <path d={path} fill="none" stroke={stroke} strokeWidth={isVisited ? 2.5 : 1.5} markerEnd="url(#arrow)" />
                  {isBranch && (
                    <g>
                      <rect x={labelX - 14} y={labelY - 8} width={28} height={14} rx={3}
                        fill="white" stroke={baseColor} />
                      <text x={labelX} y={labelY + 2} textAnchor="middle" fontSize={9}
                        fill={baseColor} fontWeight={600}>
                        {e.branch === "true" ? "Ja" : "Nei"}
                      </text>
                    </g>
                  )}
                  {/* Klikk-overflate for sletting */}
                  <path d={path} fill="none" stroke="transparent" strokeWidth={14} style={{ cursor: "pointer" }}
                    onClick={(ev) => { ev.stopPropagation(); removeEdge(i); }}
                    data-testid={`edge-${e.from}-${e.to}${e.branch ? `-${e.branch}` : ""}`}>
                    <title>{t("automatiseringsBygger:klikkForAaSletteKanten")}</title>
                  </path>
                </g>
              );
            })}
            {/* Pågående koble-strek fra valgt kilde til musepekeren — */}
            {/* utelatt for enkelhet; visuell pille på kilde-noden gir tilstrekkelig hint. */}

            {/* Task #690 — Skygge over opptatte celler mens en node dras.
                Tegnes FØR hjelpelinjene slik at dashed guides legger seg
                oppå skyggene. Skyggene viser bbox-en til hver nabo-node
                (slate-tone for kun "opptatt", rose-tone for de som den
                dratte noden faktisk overlapper akkurat nå). Den dratte
                noden får en grønn eller rose ramme + et lite "OK"/
                "Blokkert"-badge over toppkanten, slik at admin ser før
                slipp om plassen vil utløse auto-bump (Task #685). */}
            {dragBlockOverlay && (
              <g data-testid="flow-drag-block-overlay" pointerEvents="none">
                {dragBlockOverlay.occupied.map((o) => (
                  <rect
                    key={`block-${o.id}`}
                    x={o.x}
                    y={o.y}
                    width={o.w}
                    height={o.h}
                    rx={6}
                    fill={o.blocking ? "#f43f5e" : "#94a3b8"}
                    fillOpacity={o.blocking ? 0.22 : 0.1}
                    stroke={o.blocking ? "#f43f5e" : "#94a3b8"}
                    strokeOpacity={o.blocking ? 0.7 : 0.35}
                    strokeWidth={o.blocking ? 1.5 : 1}
                    strokeDasharray={o.blocking ? undefined : "3 3"}
                    data-testid={`flow-drag-block-cell-${o.id}`}
                    data-blocking={o.blocking ? "true" : "false"}
                  />
                ))}
                {(() => {
                  const d = dragBlockOverlay.dragged;
                  const ok = dragBlockOverlay.ok;
                  const color = ok ? "#10b981" : "#f43f5e";
                  const label = ok
                    ? "OK"
                    : `Blokkert${dragBlockOverlay.blockerCount > 1 ? ` ×${dragBlockOverlay.blockerCount}` : ""}`;
                  const badgeW = 12 + label.length * 7;
                  const badgeX = d.x + d.w / 2 - badgeW / 2;
                  const badgeY = Math.max(0, d.y - 22);
                  return (
                    <g
                      data-testid="flow-drag-block-dragged"
                      data-drop-state={ok ? "ok" : "blocked"}
                    >
                      <rect
                        x={d.x}
                        y={d.y}
                        width={d.w}
                        height={d.h}
                        rx={8}
                        fill="none"
                        stroke={color}
                        strokeWidth={2}
                        strokeDasharray="6 4"
                        opacity={0.9}
                      />
                      <g>
                        <rect
                          x={badgeX}
                          y={badgeY}
                          width={badgeW}
                          height={18}
                          rx={4}
                          fill={color}
                          stroke="#0b1220"
                          strokeOpacity={0.15}
                        />
                        <text
                          x={d.x + d.w / 2}
                          y={badgeY + 13}
                          textAnchor="middle"
                          fontSize={11}
                          fontWeight={700}
                          fill="#ffffff"
                          data-testid="text-flow-drag-block-status"
                        >
                          {label}
                        </text>
                      </g>
                    </g>
                  );
                })()}
              </g>
            )}

            {/* Task #670 — Stiplede hjelpelinjer mens en node dras. */}
            {/* Task #688 — En liten badge på linjen viser hvilken kant av */}
            {/* den dratte noden som låste seg (V/M/H eller T/M/B). Når */}
            {/* flere kanter snapper samtidig blir linjen + badgen amber */}
            {/* (i stedet for cyan) så det er tydelig hvorfor noden står */}
            {/* fast. Badgen sitter på den dratte nodens senter på linjen, */}
            {/* slik at den følger noden mens den dras og forsvinner med */}
            {/* hjelpelinjen når brukeren slipper. */}
            {dragGuides && (
              <g data-testid="flow-drag-guides">
                {/* Task #698 — Sekundære hjelpelinjer for medlems-noder */}
                {/* under område-drag. Tegnet under primær-linjene slik */}
                {/* at badgene på område-grensen forblir lesbare. Bruker */}
                {/* tynnere stiplet (1 px, "2 4") og lavere opacity, og */}
                {/* en kjøligere lilla-tone for å tydelig skille fra de */}
                {/* primære cyan/amber område-linjene. */}
                {dragGuides.memberVertical?.map((x, i) => (
                  <line
                    key={`gmv-${i}-${x}`}
                    x1={x} y1={0} x2={x} y2="100%"
                    stroke="#a78bfa" strokeWidth={1}
                    strokeDasharray="2 4" opacity={0.55}
                    data-testid={`flow-guide-member-v-${x}`}
                  />
                ))}
                {dragGuides.memberHorizontal?.map((y, i) => (
                  <line
                    key={`gmh-${i}-${y}`}
                    x1={0} y1={y} x2="100%" y2={y}
                    stroke="#a78bfa" strokeWidth={1}
                    strokeDasharray="2 4" opacity={0.55}
                    data-testid={`flow-guide-member-h-${y}`}
                  />
                ))}
                {dragGuides.vertical.map((g, i) => {
                  const multi = g.edges.length > 1;
                  const color = multi ? "#f59e0b" : "#06b6d4";
                  const draggedLabel = g.edges.join("+");
                  // Task #701 — Inkluder også nabo-kanten(e) i badgen så
                  // admin ser hele match-paret ("H↔V") uten å sjekke
                  // nabo-noden. Når flere naboer/kanter matcher samme
                  // linje slås de sammen og sorteres etter V/M/H-rekken.
                  const neighborEdgeSet = new Set<VerticalGuideEdge>();
                  for (const n of g.neighbors) for (const e of n.edges) neighborEdgeSet.add(e);
                  const neighborEdges = VERTICAL_EDGE_ORDER.filter((e) => neighborEdgeSet.has(e));
                  const label = neighborEdges.length > 0
                    ? `${draggedLabel}↔${neighborEdges.join("/")}`
                    : draggedLabel;
                  const labelY = Math.max(12, dragGuides.draggedY + dragGuides.draggedH / 2);
                  const badgeW = 10 + label.length * 7;
                  return (
                    <g key={`gv-${i}-${g.x}`}>
                      <line
                        x1={g.x} y1={0} x2={g.x} y2="100%"
                        stroke={color} strokeWidth={multi ? 1.5 : 1}
                        strokeDasharray="4 4" opacity={multi ? 0.95 : 0.75}
                        data-testid={`flow-guide-v-${g.x}`}
                      />
                      <g data-testid={`flow-guide-v-${g.x}-badge`} pointerEvents="none">
                        <rect
                          x={g.x - badgeW / 2} y={labelY - 9}
                          width={badgeW} height={18} rx={4}
                          fill={color} stroke="#0b1220" strokeOpacity={0.15}
                        />
                        <text
                          x={g.x} y={labelY + 4} textAnchor="middle"
                          fontSize={11} fontWeight={700} fill="#0b1220"
                        >
                          {label}
                        </text>
                      </g>
                    </g>
                  );
                })}
                {dragGuides.horizontal.map((g, i) => {
                  const multi = g.edges.length > 1;
                  const color = multi ? "#f59e0b" : "#06b6d4";
                  const draggedLabel = g.edges.join("+");
                  // Task #701 — Samme syntaks som vertikal-badgen, men med
                  // T/M/B for nabo-kanten (f.eks. "T↔B" eller "M↔T/B").
                  const neighborEdgeSet = new Set<HorizontalGuideEdge>();
                  for (const n of g.neighbors) for (const e of n.edges) neighborEdgeSet.add(e);
                  const neighborEdges = HORIZONTAL_EDGE_ORDER.filter((e) => neighborEdgeSet.has(e));
                  const label = neighborEdges.length > 0
                    ? `${draggedLabel}↔${neighborEdges.join("/")}`
                    : draggedLabel;
                  const labelX = Math.max(20, dragGuides.draggedX + dragGuides.draggedW / 2);
                  const badgeW = 10 + label.length * 7;
                  return (
                    <g key={`gh-${i}-${g.y}`}>
                      <line
                        x1={0} y1={g.y} x2="100%" y2={g.y}
                        stroke={color} strokeWidth={multi ? 1.5 : 1}
                        strokeDasharray="4 4" opacity={multi ? 0.95 : 0.75}
                        data-testid={`flow-guide-h-${g.y}`}
                      />
                      <g data-testid={`flow-guide-h-${g.y}-badge`} pointerEvents="none">
                        <rect
                          x={labelX - badgeW / 2} y={g.y - 9}
                          width={badgeW} height={18} rx={4}
                          fill={color} stroke="#0b1220" strokeOpacity={0.15}
                        />
                        <text
                          x={labelX} y={g.y + 4} textAnchor="middle"
                          fontSize={11} fontWeight={700} fill="#0b1220"
                        >
                          {label}
                        </text>
                      </g>
                    </g>
                  );
                })}
              </g>
            )}
          </svg>

          {/* Task #694 — Områder (grupper). Renderes FØR noder slik at de
              ligger bak (lav z-index). Selve "kroppen" har pointer-events
              none så noder inni fortsatt mottar klikk; header- og resize-
              handle-elementene re-aktiverer pointer-events for å fange
              drag/resize/select. Area-overlap er tillatt: vi tester ikke
              mot andre områder, kun snap-naboer for hjelpelinjer. */}
          {areas.map((a) => {
            const isAreaSelected = a.id === selectedAreaId;
            const isAreaDragging = dragAreaId === a.id;
            const isAreaResizing = resizeAreaId === a.id;
            const colorMeta = AREA_COLORS.find((c) => c.value === a.color) ?? AREA_COLORS[0];
            // Task #700 — Områder skal få samme nabo-ring og kant-markører
            // som noder under drag/resize. matchedNeighbors er felles for
            // noder og områder (dragGuides bygges på samme SnapRect-logikk),
            // så vi slår opp på area-id og bruker identisk regel: selected-
            // ringen vinner over guide-ringen, og markørene følger samme
            // farge-tone (cyan = én kant snapper, amber = flere).
            const areaGuideMatch = matchedNeighbors.get(a.id);
            const areaGuideTone = areaGuideMatch?.tone;
            const areaRing = isAreaSelected
              ? "ring-2 ring-cyan-500"
              : areaGuideTone === "amber"
                ? "ring-2 ring-amber-300/70"
                : areaGuideTone === "cyan"
                  ? "ring-2 ring-cyan-300/70"
                  : "";
            return (
              <div
                key={a.id}
                className={`absolute rounded-lg border-2 ${areaRing}`}
                style={{
                  left: a.x,
                  top: a.y,
                  width: a.w,
                  height: a.h,
                  borderColor: colorMeta.value,
                  backgroundColor: areaBodyBg(colorMeta.value),
                  pointerEvents: "none",
                }}
                data-testid={`flow-area-${a.id}`}
                data-area-selected={isAreaSelected ? "true" : undefined}
                data-area-dragging={isAreaDragging ? "true" : undefined}
                data-guide-match={areaGuideTone ?? undefined}
              >
                {/* Header — drag-handle + navn. pointer-events:auto slik at
                    den er klikkbar selv om kroppen ignorerer mus. */}
                <div
                  onPointerDown={(e) => onPointerDownAreaHeader(e, a)}
                  onClick={(e) => { e.stopPropagation(); setSelectedAreaId(a.id); setSelectedId(null); setSelectedIds(new Set()); }}
                  className="flex items-center gap-2 px-2 text-[11px] font-semibold select-none"
                  style={{
                    height: AREA_HEADER_H,
                    color: colorMeta.value,
                    backgroundColor: "rgba(255,255,255,0.7)",
                    borderBottom: `1px solid ${colorMeta.value}`,
                    cursor: isAreaDragging ? "grabbing" : "grab",
                    pointerEvents: "auto",
                    borderTopLeftRadius: 6,
                    borderTopRightRadius: 6,
                  }}
                  data-testid={`flow-area-header-${a.id}`}
                  title={t("automatiseringsBygger:draForAaFlytteOmraadet")}
                >
                  <span
                    className="inline-block w-2.5 h-2.5 rounded-sm flex-shrink-0"
                    style={{ backgroundColor: colorMeta.value }}
                    aria-hidden
                  />
                  <span className="truncate flex-1" data-testid={`text-flow-area-name-${a.id}`}>{a.name}</span>
                </div>
                {/* Resize-handle — symmetrisk med node-resize-handle. */}
                <div
                  data-no-drag
                  onPointerDown={(e) => onPointerDownAreaResize(e, a)}
                  onClick={(e) => e.stopPropagation()}
                  className={`absolute bottom-0 right-0 w-3.5 h-3.5 ${isAreaResizing ? "bg-cyan-500" : "bg-slate-300 hover:bg-slate-500"}`}
                  style={{
                    cursor: "nwse-resize",
                    borderTopLeftRadius: 4,
                    borderBottomRightRadius: 6,
                    pointerEvents: "auto",
                  }}
                  title={t("automatiseringsBygger:draForAaEndreStoerrelse")}
                  data-testid={`flow-area-resize-handle-${a.id}`}
                />
                {/* Task #700 — Kant-markører for områder. Identisk regel
                    som for noder (#699): når dette området er en av
                    "naboene" som ringes inn, tegner vi en kort strek på
                    den/de kantene (V/M/H, T/M/B) som faktisk satt i
                    hjelpelinjen. Brukes både ved drag og resize av et
                    annet område. pointer-events:none så de ikke
                    konkurrerer med header/resize-handle, og overflow er
                    "visible" på area-div-en så streken får ligge i
                    kanten uten å klippes. */}
                {areaGuideMatch && (() => {
                  const markerBg = areaGuideMatch.tone === "amber" ? "bg-amber-400/85" : "bg-cyan-400/85";
                  const T = 3;
                  const longSide = (px: number) => Math.max(12, Math.round(px * 0.55));
                  const vLen = longSide(a.h);
                  const hLen = longSide(a.w);
                  const vTop = (a.h - vLen) / 2;
                  const hLeft = (a.w - hLen) / 2;
                  const markers: React.ReactNode[] = [];
                  if (areaGuideMatch.vert.has("V")) {
                    markers.push(<span key="v-V" data-testid={`flow-area-edge-match-${a.id}-V`}
                      className={`absolute pointer-events-none rounded-full ${markerBg}`}
                      style={{ left: -T / 2, top: vTop, width: T, height: vLen }} />);
                  }
                  if (areaGuideMatch.vert.has("M")) {
                    markers.push(<span key="v-M" data-testid={`flow-area-edge-match-${a.id}-MV`}
                      className={`absolute pointer-events-none rounded-full ${markerBg}`}
                      style={{ left: a.w / 2 - T / 2, top: vTop, width: T, height: vLen }} />);
                  }
                  if (areaGuideMatch.vert.has("H")) {
                    markers.push(<span key="v-H" data-testid={`flow-area-edge-match-${a.id}-H`}
                      className={`absolute pointer-events-none rounded-full ${markerBg}`}
                      style={{ left: a.w - T / 2, top: vTop, width: T, height: vLen }} />);
                  }
                  if (areaGuideMatch.horz.has("T")) {
                    markers.push(<span key="h-T" data-testid={`flow-area-edge-match-${a.id}-T`}
                      className={`absolute pointer-events-none rounded-full ${markerBg}`}
                      style={{ top: -T / 2, left: hLeft, height: T, width: hLen }} />);
                  }
                  if (areaGuideMatch.horz.has("M")) {
                    markers.push(<span key="h-M" data-testid={`flow-area-edge-match-${a.id}-MH`}
                      className={`absolute pointer-events-none rounded-full ${markerBg}`}
                      style={{ top: a.h / 2 - T / 2, left: hLeft, height: T, width: hLen }} />);
                  }
                  if (areaGuideMatch.horz.has("B")) {
                    markers.push(<span key="h-B" data-testid={`flow-area-edge-match-${a.id}-B`}
                      className={`absolute pointer-events-none rounded-full ${markerBg}`}
                      style={{ top: a.h - T / 2, left: hLeft, height: T, width: hLen }} />);
                  }
                  return markers;
                })()}
              </div>
            );
          })}

          {/* Nodes */}
          {nodes.map((n) => {
            // Task #696 — Multi-select: alle noder i selectedIds får
            // cyan ring, ikke bare den primære (selectedId).
            const isSelected = selectedIds.has(n.id) || n.id === selectedId;
            const isSource = connect?.from === n.id;
            const wasVisited = visited.has(n.id);
            const isFlash = flashId === n.id;
            // Task #670 — Rød ring (med ring-offset) når noden overlapper
            // en annen. Flash-ringen ("Hopp til node") vinner over alt slik
            // at den umiddelbare tilbakemeldingen er garantert synlig; så
            // kommer overlap-varselet (markert med rød ring som blir værende
            // til admin flytter eller kjører Auto-layout), deretter
            // standard select-/source-ringene.
            const isOverlapping = overlapIds.has(n.id);
            // Task #692 — Naboer som er på linje med den dratte noden får
            // en svak farget ring (cyan/amber) som matcher hjelpelinjens
            // farge, slik at admin ser hvilken konkret node de snapper
            // mot. Ringen vises kun når naboen ikke allerede har en
            // sterkere ring (selected/source/overlap/flash) — disse
            // statusene har høyere prioritet i den eksisterende kjeden.
            // Task #699 — `guideMatch` har i tillegg per-kant info så vi
            // kan tegne en kort strek på naboens matchende kant(er).
            const guideMatch = matchedNeighbors.get(n.id);
            const guideTone = guideMatch?.tone;
            const ring = isFlash
              ? "ring-4 ring-amber-400 animate-pulse"
              : isOverlapping
                ? "ring-2 ring-rose-500 ring-offset-1"
                : isSelected
                  ? "ring-2 ring-cyan-500"
                  : isSource
                    ? "ring-2 ring-amber-400"
                    : guideTone === "amber"
                      ? "ring-2 ring-amber-300/70"
                      : guideTone === "cyan"
                        ? "ring-2 ring-cyan-300/70"
                        : "";
            const accentBg = wasVisited
              ? "bg-emerald-50 border-emerald-300"
              : n.type === "trigger"
                ? "bg-cyan-50 border-cyan-200"
                : n.type === "branch"
                  ? "bg-purple-50 border-purple-200"
                  : n.type === "delay"
                    ? "bg-amber-50 border-amber-200"
                    : "bg-white border-slate-200";
            const isBranch = n.type === "branch";
            const nw = nodeW(n);
            const nh = nodeH(n);
            const isResizing = resizeId === n.id;
            // Task #697 — Visuell markør for områdemedlemskap. Vi tegner
            // en tynn boxShadow-inset i områdets farge — boxShadow tar
            // ikke plass i layout (slik border ville gjort) og lever
            // fredelig oppå Tailwind-ringene over (de er separate lag).
            // Vises også et lite fargekvadrat ved siden av node-ikonet
            // slik at koblingen er åpenbar selv når kortet er trukket
            // litt utenfor området (f.eks. mens admin er midt i et drag).
            // Bruker `resolveAreaForNode` slik at legacy/importerte noder
            // som geometrisk ligger inni et område (men ennå ikke har fått
            // satt `areaId`) også får synlig markør — symmetrisk med
            // `onPointerDownAreaHeader` som inkluderer dem i drag-snapshotet.
            const memberArea = resolveAreaForNode(n, areas);
            const memberAreaColor = memberArea
              ? (AREA_COLORS.find((c) => c.value === memberArea.color)?.value ?? memberArea.color)
              : null;
            const memberShadow = memberAreaColor ? `inset 0 0 0 1.5px ${memberAreaColor}` : undefined;
            return (
              <div
                key={n.id}
                onPointerDown={(e) => onPointerDownNode(e, n)}
                onClick={(e) => {
                  e.stopPropagation();
                  if (connect) { tryFinishConnect(n.id); return; }
                  // Task #696 — Shift/Cmd/Ctrl-klikk håndteres allerede i
                  // onPointerDownNode (toggler i selectedIds). For rene
                  // klikk kollapser vi til kun denne noden.
                  if (e.shiftKey || e.metaKey || e.ctrlKey) return;
                  selectSingleNode(n.id);
                }}
                className={`absolute select-none rounded-lg border shadow-sm ${accentBg} ${ring}`}
                // Task #689 — `width`/`height` (ikke minHeight) slik at
                // resize faktisk endrer kortets faktiske bbox; flex-content
                // inni krymper/vokser tilsvarende.
                style={{
                  left: n.x, top: n.y, width: nw, height: nh,
                  cursor: dragId === n.id ? "grabbing" : "grab",
                  ...(memberShadow ? { boxShadow: memberShadow } : {}),
                }}
                data-testid={`flow-node-${n.id}`}
                data-overlapping={isOverlapping ? "true" : undefined}
                data-resizing={isResizing ? "true" : undefined}
                data-guide-match={guideTone ?? undefined}
                data-area-member={memberArea ? memberArea.id : undefined}
                title={memberArea ? t("automatiseringsBygger:medlemAvOmraadeMemberareaname", { memberAreaname: memberArea.name }) : undefined}
              >
                <div className="px-3 py-2 flex items-center gap-2 border-b border-slate-100">
                  <span className="w-6 h-6 grid place-items-center rounded bg-white border border-slate-200 text-slate-700 text-[13px]">{nodeIcon(n)}</span>
                  {memberAreaColor && (
                    <span
                      className="inline-block w-2 h-2 rounded-sm flex-shrink-0"
                      style={{ backgroundColor: memberAreaColor }}
                      aria-label={memberArea ? `Medlem av ${memberArea.name}` : undefined}
                      data-testid={`flow-node-area-marker-${n.id}`}
                    />
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="text-[9px] tracking-wider uppercase text-slate-500">{nodeTypeLabel(n.type)}</div>
                    <div className="text-[12px] font-medium text-slate-800 truncate" data-testid={`text-flow-node-label-${n.id}`}>{nodeLabel(n)}</div>
                  </div>
                </div>
                <div className="px-3 py-1.5 flex items-center justify-between gap-2 text-[10px] text-slate-500" data-no-drag>
                  {isBranch ? (
                    // Branch-noder eksponerer to grener: «Ja» (true) og
                    // «Nei» (false). Hver knapp starter en separat connect-
                    // operasjon med den tilsvarende edge-merkingen.
                    <div className="flex items-center gap-1">
                      <button
                        onClick={(e) => { e.stopPropagation(); startConnect(n.id, "true"); }}
                        className={`px-1.5 py-0.5 rounded border ${isSource && connect?.branch === "true" ? "border-emerald-500 bg-emerald-50 text-emerald-700" : "border-emerald-200 text-emerald-700 hover:bg-emerald-50"}`}
                        data-testid={`btn-flow-connect-${n.id}-true`}
                      >{isSource && connect?.branch === "true" ? t("automatiseringsBygger:velgMaalJa") : "Ja →"}</button>
                      <button
                        onClick={(e) => { e.stopPropagation(); startConnect(n.id, "false"); }}
                        className={`px-1.5 py-0.5 rounded border ${isSource && connect?.branch === "false" ? "border-purple-500 bg-purple-50 text-purple-700" : "border-purple-200 text-purple-700 hover:bg-purple-50"}`}
                        data-testid={`btn-flow-connect-${n.id}-false`}
                      >{isSource && connect?.branch === "false" ? t("automatiseringsBygger:velgMaalNei") : "Nei →"}</button>
                    </div>
                  ) : (
                    <button
                      onClick={(e) => { e.stopPropagation(); startConnect(n.id); }}
                      className={`px-1.5 py-0.5 rounded border ${isSource ? "border-amber-400 bg-amber-50 text-amber-700" : "border-slate-200 hover:bg-slate-50"}`}
                      data-testid={`btn-flow-connect-${n.id}`}
                    >{isSource ? t("automatiseringsBygger:velgMaal") : "Koble →"}</button>
                  )}
                  <div className="flex items-center gap-1">
                    {wasVisited && <span className="text-emerald-600 font-medium" data-testid={`pill-flow-visited-${n.id}`}>{t("automatiseringsBygger:besoekt")}</span>}
                    <button onClick={(e) => { e.stopPropagation(); removeNode(n.id); }} className="text-rose-600 hover:underline" data-testid={`btn-flow-delete-node-${n.id}`}>{t("automatiseringsBygger:slett")}</button>
                  </div>
                </div>
                {/* Task #689 — Resize-handles for å justere bbox.
                    Task #693 — Utvidet fra ett hjørne (SE) til alle åtte
                    håndtak: 4 hjørner (NW/NE/SE/SW) og 4 kanter
                    (N/S/E/W). Kant-håndtakene er tynne strips langs
                    kanten (mellom hjørnene), hjørne-håndtakene er små
                    kvadrater i hjørnene. Begge har data-no-drag slik at
                    onPointerDownNode ikke starter en parallell drag, og
                    onPointerDownResize stopper propagation eksplisitt.
                    Cursor-en matcher Figma/Miro: ns/ew for kanter,
                    nwse/nesw for hjørner. */}
                {/* Task #699 — Kant-markører på matchende nabo. Når denne
                    noden er en av "naboene" som ringes inn, tegner vi en
                    kort strek på den/de kantene som faktisk satt i
                    hjelpelinjen. Slik ser admin presist hvilken kant av
                    naboen den dratte kanten snappet mot — viktig når
                    naboer har ulik bredde/høyde. Streken bruker samme
                    farge-regel som ringen (cyan ved én treff, amber ved
                    flere). pointer-events:none så de ikke blokkerer
                    klikk på node, og overflow:visible på node-div-en
                    sørger for at strekene utenfor kanten ikke klippes. */}
                {guideMatch && (() => {
                  const markerBg = guideMatch.tone === "amber" ? "bg-amber-400/85" : "bg-cyan-400/85";
                  const T = 3; // tykkelse på streken (px)
                  const longSide = (px: number) => Math.max(12, Math.round(px * 0.55));
                  const vLen = longSide(nh);
                  const hLen = longSide(nw);
                  const vTop = (nh - vLen) / 2;
                  const hLeft = (nw - hLen) / 2;
                  const markers: React.ReactNode[] = [];
                  if (guideMatch.vert.has("V")) {
                    markers.push(<span key="v-V" data-testid={`flow-node-edge-match-${n.id}-V`}
                      className={`absolute pointer-events-none rounded-full ${markerBg}`}
                      style={{ left: -T / 2, top: vTop, width: T, height: vLen }} />);
                  }
                  if (guideMatch.vert.has("M")) {
                    markers.push(<span key="v-M" data-testid={`flow-node-edge-match-${n.id}-MV`}
                      className={`absolute pointer-events-none rounded-full ${markerBg}`}
                      style={{ left: nw / 2 - T / 2, top: vTop, width: T, height: vLen }} />);
                  }
                  if (guideMatch.vert.has("H")) {
                    markers.push(<span key="v-H" data-testid={`flow-node-edge-match-${n.id}-H`}
                      className={`absolute pointer-events-none rounded-full ${markerBg}`}
                      style={{ left: nw - T / 2, top: vTop, width: T, height: vLen }} />);
                  }
                  if (guideMatch.horz.has("T")) {
                    markers.push(<span key="h-T" data-testid={`flow-node-edge-match-${n.id}-T`}
                      className={`absolute pointer-events-none rounded-full ${markerBg}`}
                      style={{ top: -T / 2, left: hLeft, height: T, width: hLen }} />);
                  }
                  if (guideMatch.horz.has("M")) {
                    markers.push(<span key="h-M" data-testid={`flow-node-edge-match-${n.id}-MH`}
                      className={`absolute pointer-events-none rounded-full ${markerBg}`}
                      style={{ top: nh / 2 - T / 2, left: hLeft, height: T, width: hLen }} />);
                  }
                  if (guideMatch.horz.has("B")) {
                    markers.push(<span key="h-B" data-testid={`flow-node-edge-match-${n.id}-B`}
                      className={`absolute pointer-events-none rounded-full ${markerBg}`}
                      style={{ top: nh - T / 2, left: hLeft, height: T, width: hLen }} />);
                  }
                  return markers;
                })()}
                {(["n", "s", "e", "w", "ne", "nw", "se", "sw"] as const).map((d) => {
                  const isCorner = d.length === 2;
                  const handleColor = isResizing
                    ? "bg-cyan-500"
                    : isCorner
                      ? "bg-slate-300 hover:bg-slate-500"
                      // Kant-håndtak er nesten usynlige inntil hover for å
                      // ikke konkurrere med node-rammen.
                      : "bg-transparent hover:bg-cyan-300/60";
                  const cursor =
                    d === "n" || d === "s" ? "ns-resize" :
                    d === "e" || d === "w" ? "ew-resize" :
                    d === "ne" || d === "sw" ? "nesw-resize" :
                    "nwse-resize";
                  // Posisjonering. Kant-håndtak går mellom hjørnene
                  // (insets på ~10px) slik at hjørne-håndtakene er klikk-
                  // bare uten å overlappe. Hjørne-håndtak er 12x12 i hver
                  // ende. Tall i px slik at de ikke skalerer med innhold.
                  const CORNER = 12;
                  const EDGE = 6;
                  const style: React.CSSProperties = { cursor };
                  if (d === "nw") { Object.assign(style, { top: 0, left: 0, width: CORNER, height: CORNER, borderTopLeftRadius: 6 }); }
                  else if (d === "ne") { Object.assign(style, { top: 0, right: 0, width: CORNER, height: CORNER, borderTopRightRadius: 6 }); }
                  else if (d === "sw") { Object.assign(style, { bottom: 0, left: 0, width: CORNER, height: CORNER, borderBottomLeftRadius: 6 }); }
                  else if (d === "se") { Object.assign(style, { bottom: 0, right: 0, width: CORNER, height: CORNER, borderBottomRightRadius: 6 }); }
                  else if (d === "n") { Object.assign(style, { top: -EDGE / 2, left: CORNER, right: CORNER, height: EDGE }); }
                  else if (d === "s") { Object.assign(style, { bottom: -EDGE / 2, left: CORNER, right: CORNER, height: EDGE }); }
                  else if (d === "w") { Object.assign(style, { left: -EDGE / 2, top: CORNER, bottom: CORNER, width: EDGE }); }
                  else if (d === "e") { Object.assign(style, { right: -EDGE / 2, top: CORNER, bottom: CORNER, width: EDGE }); }
                  return (
                    <div
                      key={d}
                      data-no-drag
                      onPointerDown={(e) => onPointerDownResize(e, n, d)}
                      onClick={(e) => e.stopPropagation()}
                      className={`absolute ${handleColor}`}
                      style={style}
                      title={t("automatiseringsBygger:draForAaEndreStoerrelse")}
                      data-testid={`flow-resize-handle-${n.id}-${d}`}
                    />
                  );
                })}
              </div>
            );
          })}

          </div>
          {nodes.length === 0 && (
            <div className="absolute inset-0 grid place-items-center pointer-events-none">
              <div className="text-center text-slate-500" data-testid="empty-flow-canvas">
                <div className="text-sm font-medium text-slate-700">Tom flow.</div>
                <div className="text-[12px] mt-1">{t("automatiseringsBygger:velgEnTriggerEllerHandling")}</div>
              </div>
            </div>
          )}
          {/* Pan-hint nede til venstre når mellomromstast holdes inne. */}
          {spaceDown && (
            <div className="absolute bottom-3 left-3 text-[11px] bg-slate-900/85 text-white px-2 py-1 rounded shadow pointer-events-none" data-testid="hint-flow-pan">
              {t("automatiseringsBygger:panModusDragForAa")}
            </div>
          )}
          {/* Task #687 — Mini-kart nede til høyre. Tegner alle noder
              skalert ned + en ramme rundt det synlige området. Klikk/
              drag i mini-kartet flytter pan-posisjonen i hovedcanvas.
              Verdens-bounds beregnes som union av nodene OG det
              synlige området, slik at viewport-rammen alltid får plass
              i mini-kartet uansett hvor langt admin har pannet. */}
          {minimapVisible ? (() => {
            const MINI_W = 208;
            const MINI_H = 144;
            const MINI_PAD = 10;
            const cw = canvasSize.w || 1;
            const ch = canvasSize.h || 1;
            // Verdens-bounds: union av noder og synlig viewport.
            let nMinX = 0, nMinY = 0, nMaxX = 200, nMaxY = 200;
            if (nodes.length > 0) {
              nMinX = Math.min(...nodes.map((n) => n.x));
              nMinY = Math.min(...nodes.map((n) => n.y));
              nMaxX = Math.max(...nodes.map((n) => n.x + nodeW(n)));
              nMaxY = Math.max(...nodes.map((n) => n.y + nodeH(n)));
            }
            const vMinX = -pan.x / zoom;
            const vMinY = -pan.y / zoom;
            const vMaxX = (cw - pan.x) / zoom;
            const vMaxY = (ch - pan.y) / zoom;
            const minX = Math.min(nMinX, vMinX);
            const minY = Math.min(nMinY, vMinY);
            const maxX = Math.max(nMaxX, vMaxX);
            const maxY = Math.max(nMaxY, vMaxY);
            const worldW = Math.max(1, maxX - minX);
            const worldH = Math.max(1, maxY - minY);
            const innerW = MINI_W - MINI_PAD * 2;
            const innerH = MINI_H - MINI_PAD * 2;
            const scale = Math.min(innerW / worldW, innerH / worldH);
            const offX = MINI_PAD + (innerW - worldW * scale) / 2 - minX * scale;
            const offY = MINI_PAD + (innerH - worldH * scale) / 2 - minY * scale;
            // Konverter klikk på mini-kartet → pan slik at det punktet
            // havner i sentrum av hovedcanvas-viewporten.
            const panToMinimapPoint = (mx: number, my: number) => {
              const worldX = (mx - offX) / scale;
              const worldY = (my - offY) / scale;
              setPan({ x: cw / 2 - worldX * zoom, y: ch / 2 - worldY * zoom });
            };
            const onMiniPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
              e.stopPropagation();
              const r = e.currentTarget.getBoundingClientRect();
              minimapDragRef.current = { active: true };
              (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
              panToMinimapPoint(e.clientX - r.left, e.clientY - r.top);
            };
            const onMiniPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
              if (!minimapDragRef.current?.active) return;
              const r = e.currentTarget.getBoundingClientRect();
              panToMinimapPoint(e.clientX - r.left, e.clientY - r.top);
            };
            const onMiniPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
              minimapDragRef.current = null;
              (e.currentTarget as Element).releasePointerCapture?.(e.pointerId);
            };
            const nodeFill = (n: CanvasNode) =>
              n.type === "trigger" ? "#67e8f9"
              : n.type === "branch" ? "#d8b4fe"
              : "#86efac";
            const vx = offX + vMinX * scale;
            const vy = offY + vMinY * scale;
            const vw = (vMaxX - vMinX) * scale;
            const vh = (vMaxY - vMinY) * scale;
            return (
              <div
                className="absolute bottom-3 right-3 bg-white/95 border border-slate-200 rounded-md shadow-md overflow-hidden"
                style={{ width: MINI_W }}
                data-testid="flow-minimap"
              >
                <div className="flex items-center justify-between px-2 py-1 border-b border-slate-200 bg-slate-50">
                  <span className="text-[10px] font-medium tracking-wider uppercase text-slate-500">Mini-kart</span>
                  <button
                    onClick={(e) => { e.stopPropagation(); setMinimapVisible(false); }}
                    className="text-[11px] text-slate-500 hover:text-slate-800 px-1 leading-none"
                    title="Skjul mini-kart"
                    data-testid="btn-flow-minimap-hide"
                  >×</button>
                </div>
                <svg
                  width={MINI_W}
                  height={MINI_H}
                  className="block bg-slate-50 cursor-crosshair touch-none select-none"
                  onPointerDown={onMiniPointerDown}
                  onPointerMove={onMiniPointerMove}
                  onPointerUp={onMiniPointerUp}
                  onPointerCancel={onMiniPointerUp}
                  data-testid="svg-flow-minimap"
                >
                  {nodes.map((n) => (
                    <rect
                      key={n.id}
                      x={offX + n.x * scale}
                      y={offY + n.y * scale}
                      width={Math.max(2, nodeW(n) * scale)}
                      height={Math.max(2, nodeH(n) * scale)}
                      rx={1.5}
                      fill={nodeFill(n)}
                      stroke={n.id === selectedId ? "#0891b2" : "#94a3b8"}
                      strokeWidth={n.id === selectedId ? 1.2 : 0.6}
                      data-testid={`flow-minimap-node-${n.id}`}
                    />
                  ))}
                  <rect
                    x={vx}
                    y={vy}
                    width={Math.max(4, vw)}
                    height={Math.max(4, vh)}
                    fill="rgba(8, 145, 178, 0.10)"
                    stroke="#0891b2"
                    strokeWidth={1.2}
                    pointerEvents="none"
                    data-testid="flow-minimap-viewport"
                  />
                </svg>
              </div>
            );
          })() : (
            <button
              onClick={(e) => { e.stopPropagation(); setMinimapVisible(true); }}
              className="absolute bottom-3 right-3 text-[11px] bg-white/95 border border-slate-200 rounded-md shadow-md px-2 py-1 text-slate-700 hover:bg-slate-50"
              title="Vis mini-kart"
              data-testid="btn-flow-minimap-show"
            >Vis mini-kart</button>
          )}
        </div>

        {/* Inspector */}
        <aside className="col-span-3 bg-white border-l border-slate-200 p-4 space-y-4 overflow-y-auto">
          {/* Task #694 — Område-inspector. Vises når et område er valgt
              (selectedAreaId != null). Områder og noder er gjensidig
              utelukkende i inspector-en for å unngå tvetydighet. */}
          {selectedAreaId && (() => {
            const a = areas.find((x) => x.id === selectedAreaId);
            if (!a) return null;
            return (
              <div className="space-y-3" data-testid={`inspector-area-${a.id}`}>
                <div className="text-[10px] tracking-wider uppercase text-slate-500">{t("automatiseringsBygger:valgtOmraade")}</div>
                <div>
                  <label className="text-[10px] tracking-wider uppercase text-slate-500">Navn</label>
                  <input
                    value={a.name}
                    onFocus={() => beginAreaNameEdit(a.id, a.name)}
                    onChange={(e) => updateArea(a.id, { name: e.target.value })}
                    onBlur={() => commitAreaNameEdit(a.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        (e.currentTarget as HTMLInputElement).blur();
                      }
                    }}
                    className="mt-1 w-full text-[12px] border border-slate-200 rounded-md px-2 py-1.5"
                    data-testid="input-area-name"
                  />
                </div>
                <div>
                  <label className="text-[10px] tracking-wider uppercase text-slate-500">Farge</label>
                  <div className="mt-1 flex flex-wrap gap-1.5" data-testid="picker-area-color">
                    {AREA_COLORS.map((c) => (
                      <button
                        key={c.value}
                        onClick={() => changeAreaColor(a.id, c.value)}
                        title={c.label}
                        aria-label={c.label}
                        className={`w-6 h-6 rounded-md border ${a.color === c.value ? "ring-2 ring-cyan-500 border-white" : "border-slate-200"}`}
                        style={{ backgroundColor: c.value }}
                        data-testid={`btn-area-color-${c.value.replace("#", "")}`}
                      />
                    ))}
                  </div>
                </div>
                <div className="text-[11px] text-slate-500">
                  Posisjon: <span className="font-mono">{a.x},{a.y}</span> {t("automatiseringsBygger:stoerrelse")} <span className="font-mono">{a.w}×{a.h}</span>
                </div>
                <div className="text-[11px] text-slate-500">
                  {t("automatiseringsBygger:omraaderErKunVisuelleGrupper")}
                </div>
                <div className="pt-3 border-t border-slate-100">
                  <button
                    onClick={() => removeArea(a.id)}
                    className="text-[12px] text-rose-600 hover:underline"
                    data-testid="btn-inspector-delete-area"
                  >{t("automatiseringsBygger:slettOmraade")}</button>
                </div>
              </div>
            );
          })()}
          {!selectedAreaId && (
            <div className="text-[10px] tracking-wider uppercase text-slate-500 flex items-center justify-between">
              <span>Valgt node</span>
              {selectedIds.size > 1 && (
                <span
                  className="text-[10px] font-semibold text-cyan-700 bg-cyan-50 border border-cyan-200 rounded px-1.5 py-0.5 normal-case tracking-normal"
                  data-testid="badge-multi-select-count"
                >
                  {selectedIds.size} valgt
                </span>
              )}
            </div>
          )}
          {!selectedAreaId && !selected && <div className="text-[12px] text-slate-500" data-testid="text-no-selection">Ingen node valgt — klikk en node i canvas-en.</div>}
          {!selectedAreaId && selected && (
            <div className="space-y-3" data-testid={`inspector-node-${selected.id}`}>
              <div>
                <label className="text-[10px] tracking-wider uppercase text-slate-500">Type</label>
                <div className="text-[12px] text-slate-700 mt-0.5">{nodeTypeLabel(selected.type)} · <span className="font-mono text-[11px]">{selected.kind}</span></div>
              </div>
              <div>
                <label className="text-[10px] tracking-wider uppercase text-slate-500">Etikett</label>
                <input value={selected.label ?? ""} onChange={(e) => updateNode(selected.id, { label: e.target.value })}
                  className="mt-1 w-full text-[12px] border border-slate-200 rounded-md px-2 py-1.5"
                  data-testid="input-node-label" />
              </div>

              {selected.type === "action" && selected.kind === "send_email" && (
                <>
                  <ConfigField label="Til (e-post)" value={cfg.to ?? ""} onChange={(v) => updateNodeConfig(selected.id, "to", v)} placeholder="{{email}}" testId="input-node-config-to" />
                  <ConfigField label="Emne" value={cfg.subject ?? ""} onChange={(v) => updateNodeConfig(selected.id, "subject", v)} placeholder="Ordrebekreftelse {{orderNumber}}" testId="input-node-config-subject" />
                  <ConfigField label="HTML-kropp" value={cfg.body ?? ""} onChange={(v) => updateNodeConfig(selected.id, "body", v)} placeholder="<p>Hei {{firstName}}…</p>" textarea testId="input-node-config-body" />
                </>
              )}
              {selected.type === "action" && selected.kind === "send_sms" && (
                <>
                  <ConfigField label="Til (telefon)" value={cfg.to ?? ""} onChange={(v) => updateNodeConfig(selected.id, "to", v)} placeholder="{{phone}}" testId="input-node-config-to" />
                  <ConfigField label="Melding" value={cfg.body ?? ""} onChange={(v) => updateNodeConfig(selected.id, "body", v)} placeholder="Hei {{firstName}}, takk for…" textarea testId="input-node-config-body" />
                </>
              )}
              {selected.type === "action" && selected.kind === "log" && (
                <ConfigField label="Notat (lagres i details)" value={cfg.note ?? ""} onChange={(v) => updateNodeConfig(selected.id, "note", v)} testId="input-node-config-note" />
              )}
              {selected.type === "branch" && (
                <>
                  <ConfigField
                    label="Felt i context"
                    value={cfg.field ?? ""}
                    onChange={(v) => updateNodeConfig(selected.id, "field", v)}
                    placeholder="firstName, email, totalAmount, …"
                    testId="input-node-config-field"
                  />
                  <ConfigField
                    label="Er lik (=)"
                    value={cfg.equals ?? ""}
                    onChange={(v) => updateNodeConfig(selected.id, "equals", v)}
                    placeholder="forventet verdi"
                    testId="input-node-config-equals"
                  />
                  <div className="text-[11px] text-slate-500">
                    {t("automatiseringsBygger:brukJaNeiFeltAltidJa")}
                  </div>
                </>
              )}
              {selected.type === "delay" && (
                <>
                  <ConfigField
                    label="Antall"
                    value={String(cfg.amount ?? "1")}
                    onChange={(v) => updateNodeConfig(selected.id, "amount", v)}
                    placeholder="1"
                    testId="input-node-config-delay-amount"
                  />
                  <div className="space-y-1">
                    <label className="text-[11px] text-slate-600">Enhet</label>
                    <select
                      className="w-full text-[12px] border border-slate-200 rounded px-2 py-1 bg-white"
                      value={String(cfg.unit ?? "hours")}
                      onChange={(e) => updateNodeConfig(selected.id, "unit", e.target.value)}
                      data-testid="select-node-config-delay-unit"
                    >
                      <option value="minutes">Minutter</option>
                      <option value="hours">Timer</option>
                      <option value="days">Dager</option>
                    </select>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {t("automatiseringsBygger:flowEnPauserHerOg")}
                  </div>
                </>
              )}
              {selected.type === "trigger" && (
                <div className="text-[11px] text-slate-500">
                  {t("automatiseringsBygger:triggertypenErFellesMedFlow")}
                </div>
              )}

              <div className="pt-3 border-t border-slate-100">
                <button onClick={() => removeNode(selected.id)} className="text-[12px] text-rose-600 hover:underline" data-testid="btn-inspector-delete-node">{t("automatiseringsBygger:slettNode")}</button>
              </div>
            </div>
          )}

          {runSummary && (
            <div className="pt-4 border-t border-slate-200" data-testid="panel-flow-run-summary">
              <div className="text-[10px] tracking-wider uppercase text-slate-500">{t("automatiseringsBygger:sisteKjoering")}</div>
              <ul className="text-[11px] text-slate-700 mt-2 space-y-1">
                <li className="flex justify-between"><span>Tid</span><span className="tabular-nums">{fmtDate(runSummary.ts)}</span></li>
                <li className="flex justify-between"><span>Treff</span><span className="tabular-nums" data-testid="text-flow-run-matched">{runSummary.matched}</span></li>
                <li className="flex justify-between"><span>{t("automatiseringsBygger:utfoerteHandlinger")}</span><span className="tabular-nums" data-testid="text-flow-run-executed">{runSummary.executed}</span></li>
                <li className="flex justify-between"><span>Feil</span><span className={`tabular-nums ${runSummary.failures > 0 ? "text-rose-600 font-semibold" : ""}`} data-testid="text-flow-run-failures">{runSummary.failures}</span></li>
              </ul>
              <div className="text-[10px] text-slate-500 mt-2">{t("automatiseringsBygger:besoekteNoderErMarkertMed")}</div>
            </div>
          )}

          <div className="pt-4 border-t border-slate-200 text-[11px] text-slate-500">
            <div className="font-semibold text-slate-700 mb-1">Stats</div>
            <div>{t("automatiseringsBygger:noder")} {nodes.length} · {t("automatiseringsBygger:kanter")} {edges.length} · {t("automatiseringsBygger:omraader")} {areas.length}</div>
          </div>
        </aside>
      </div>
      )}

      {tab === "runs" && (
        <FlowRunsPanel
          runs={flowRuns}
          total={flowRunsTotal}
          loading={runsQ.isLoading}
          fetching={runsQ.isFetching}
          isError={runsQ.isError}
          errorMessage={runsQ.error instanceof Error ? runsQ.error.message : null}
          selectedRun={selectedRun}
          selectedRunId={selectedRun?.id ?? null}
          onSelectRun={selectRun}
          nodes={nodes}
          onJumpToNode={jumpToNode}
          filter={runsFilter}
          onFilterChange={setRunsFilter}
          canLoadMore={canLoadMoreRuns}
          onLoadMore={onLoadMoreRuns}
        />
      )}
    </div>
  );
}

// Task #657 — Kjørings-logg-panel. Listen til venstre viser de siste
// 50 kjøringene for valgt flow; detalj-panelet til høyre viser per-
// node-resultat (ok/feil + reason) hentet rett fra
// `automationRuns.details.executed` som runner-en allerede skriver.
// "Hopp til node" sender admin tilbake til canvas + scroller + flasher
// noden — slik at debugging av en send_email-feil tar 2 klikk.
function FlowRunsPanel({
  runs, total, loading, fetching, isError, errorMessage, selectedRun, selectedRunId,
  onSelectRun, nodes, onJumpToNode, filter, onFilterChange, canLoadMore, onLoadMore,
}: {
  runs: AutomationRunRow[];
  total: number;
  loading: boolean;
  fetching: boolean;
  isError: boolean;
  errorMessage: string | null;
  selectedRun: AutomationRunRow | null;
  selectedRunId: string | null;
  onSelectRun: (r: AutomationRunRow) => void;
  nodes: CanvasNode[];
  onJumpToNode: (id: string) => void;
  filter: "all" | "failed" | "last24h" | "last7d";
  onFilterChange: (f: "all" | "failed" | "last24h" | "last7d") => void;
  canLoadMore: boolean;
  onLoadMore: () => void;
}) {
  // Task #678 — Filter-strip + "Last flere"-paginering. Filter-knappene
  // setter `status` / `since` på query-en og resetter siden til 1 i
  // parent. "Last flere" øker akkumulert limit med 50 inntil rows.length
  // når totalen som endepunktet rapporterer.
  const filterOptions: Array<{ key: typeof filter; label: string }> = [
    { key: "all", label: t("automatiseringsBygger:alle") },
    { key: "failed", label: "Bare feilede" },
    { key: "last24h", label: "Siste 24 t" },
    { key: "last7d", label: "Siste 7 dager" },
  ];
  return (
    <div className="flex-1 grid grid-cols-12 gap-0 min-h-0" data-testid="panel-flow-runs-tab">
      {/* Liste */}
      <aside className="col-span-4 bg-white border-r border-slate-200 overflow-y-auto" data-testid="panel-flow-runs-list">
        <div className="px-4 py-3 border-b border-slate-100">
          <div className="text-[10px] tracking-wider uppercase text-slate-500">{t("automatiseringsBygger:kjoeringsHistorikk")}</div>
          <div className="text-[12px] text-slate-700 mt-0.5" data-testid="text-flow-runs-summary">
            {t("automatiseringsBygger:viserRunsLengthAvTotal", { runsLength: runs.length, total })}
          </div>
          <div className="mt-2 flex flex-wrap gap-1" data-testid="strip-flow-runs-filter">
            {filterOptions.map((opt) => {
              const active = filter === opt.key;
              return (
                <button
                  key={opt.key}
                  onClick={() => onFilterChange(opt.key)}
                  className={`text-[11px] rounded-full px-2.5 py-1 border ${active
                    ? "bg-slate-900 text-white border-slate-900"
                    : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"}`}
                  data-testid={`btn-flow-runs-filter-${opt.key}`}
                  aria-pressed={active}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
        {loading && <div className="p-4 text-[12px] text-slate-500" data-testid="state-flow-runs-loading">{t("automatiseringsBygger:henterKjoeringsLogg")}</div>}
        {isError && <div className="p-4 text-[12px] text-rose-600" data-testid="state-flow-runs-error">{t("automatiseringsBygger:klarteIkkeHenteKjoerinsgLogg")}{errorMessage ? `: ${errorMessage}` : "."}</div>}
        {!loading && !isError && runs.length === 0 && (
          <div className="p-4 text-[12px] text-slate-500" data-testid="state-flow-runs-empty">
            {t("automatiseringsBygger:ingenKjoeringerRegistrertEnnaaKlikk")}
          </div>
        )}
        {runs.length > 0 && (() => {
          // Task #1504 — Marker den første failed-runen i den AKTIVE
          // streaken (den eldste påfølgende failure før neste
          // completed-run, jf. server-side `computeFailureStreak`).
          // Bare meningsfullt når vi viser den fulle, usorterte
          // historikken (filter="all"); under "Bare feilede" eller
          // tids-vinduer kan vi ikke skille streaken fra eldre feil
          // og hopper derfor over markeringen.
          let streakStartId: string | null = null;
          let activeStreakLength = 0;
          if (filter === "all") {
            const failedIds: string[] = [];
            for (const r of runs) {
              if (r.status === "failed") failedIds.push(r.id);
              else if (r.status === "completed") break;
              // skipped / running bryter ikke streaken
            }
            if (failedIds.length >= 2) {
              streakStartId = failedIds[failedIds.length - 1];
              activeStreakLength = failedIds.length;
            }
          }
          return (
          <ul className="divide-y divide-slate-100">
            {runs.map((r) => {
              const isActive = selectedRunId === r.id;
              const det = (r.details ?? {}) as {
                matched?: number; executedCount?: number; failures?: number; manual?: boolean;
                executed?: Array<{ ok?: boolean }>;
                streakAlertSent?: boolean; streakLength?: number; streakThreshold?: number;
              };
              const failures = det.failures ?? det.executed?.filter((x) => !x.ok).length ?? 0;
              const executedCount = det.executedCount ?? det.executed?.length ?? 0;
              const isStreakStart = streakStartId === r.id;
              const isStreakAlert = det.streakAlertSent === true;
              return (
                <li key={r.id}>
                  <button
                    onClick={() => onSelectRun(r)}
                    className={`w-full text-left px-4 py-2.5 ${isActive ? "bg-cyan-50" : "hover:bg-slate-50"} ${isStreakStart ? "border-l-2 border-rose-500" : ""}`}
                    data-testid={`row-flow-run-${r.id}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] font-medium text-slate-800 tabular-nums" data-testid={`text-flow-run-time-${r.id}`}>{fmtDate(r.startedAt)}</span>
                      <StatusPill tone={statusTone(r.status)}>{r.status}</StatusPill>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1">
                      Treff: <span className="tabular-nums">{det.matched ?? 0}</span>
                      {" · "}<span className="tabular-nums">{executedCount}</span>
                      {failures > 0 && <> {" · "}<span className="text-rose-600 font-semibold">Feil: {failures}</span></>}
                      {det.manual && <> {" · "}<span className="text-amber-700">Manuell</span></>}
                    </div>
                    {(isStreakStart || isStreakAlert) && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {isStreakStart && (
                          <span
                            className="inline-flex items-center gap-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200 px-1.5 py-0.5 text-[10px] font-medium"
                            title={t("automatiseringsBygger:streakenErActivestreaklengthPaafoelgendeFeil", { activeStreakLength: activeStreakLength })}
                            data-testid={`badge-flow-run-streak-start-${r.id}`}
                          >
                            ● Streak startet her · {activeStreakLength} feil totalt
                          </span>
                        )}
                        {isStreakAlert && (
                          <span
                            className="inline-flex items-center gap-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200 px-1.5 py-0.5 text-[10px] font-medium"
                            title={
                              det.streakLength != null && det.streakThreshold != null
                                ? t("automatiseringsBygger:varselSendtDetStreaklengthFeil", { detstreakThreshold: det.streakThreshold })
                                : "Streak-varsel sendt til admin"
                            }
                            data-testid={`badge-flow-run-streak-alert-${r.id}`}
                          >
                            ▲ Streak-varsel sendt
                            {det.streakLength != null ? ` · ${det.streakLength}` : ""}
                          </span>
                        )}
                      </div>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
          );
        })()}
        {!loading && !isError && (canLoadMore || fetching) && (
          <div className="p-3 border-t border-slate-100">
            <button
              onClick={onLoadMore}
              disabled={!canLoadMore || fetching}
              className="w-full text-[12px] rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed py-1.5"
              data-testid="btn-flow-runs-load-more"
            >
              {fetching ? "Henter…" : canLoadMore ? `Last flere (${total - runs.length} igjen)` : "Alle lastet"}
            </button>
          </div>
        )}
      </aside>

      {/* Detalj */}
      <section className="col-span-8 bg-slate-50 overflow-y-auto" data-testid="panel-flow-run-detail">
        {!selectedRun && !loading && (
          <div className="p-6 text-[12px] text-slate-500" data-testid="state-flow-run-detail-empty">
            {runs.length === 0
              ? t("automatiseringsBygger:ingenKjoeringerAaViseNaar")
              : t("automatiseringsBygger:velgEnKjoeringIListen")}
          </div>
        )}
        {selectedRun && (() => {
          const det = (selectedRun.details ?? {}) as {
            // Task #679 — executed-entries kan bære entityId/entityKind/
            // entityLabel slik at vi kan vise "Ordre RT-3284 · send_email
            // feilet" og deep-linke. Eldre runs mangler disse — UI faller
            // tilbake til flat visning uten entitets-overskrifter.
            executed?: Array<{
              actionId?: string; kind?: string; ok?: boolean; reason?: string;
              entityId?: string; entityKind?: "order" | "cart" | string; entityLabel?: string | null;
            }>;
            visited?: string[];
            matched?: number;
            executedCount?: number;
            failures?: number;
            trigger?: string;
            manual?: boolean;
            // Task #981 — entiteter som ble hoppet over av idempotens-
            // guarden (allerede prosessert i tidligere kjøring).
            skippedEntities?: Array<{
              entityId: string; entityKind?: "order" | "cart" | string; entityLabel?: string | null;
            }>;
            highSkippedAlertSent?: boolean;
            skippedThreshold?: number;
          };
          const executed = det.executed ?? [];
          const visited = Array.isArray(det.visited) ? det.visited : [];
          // Grupper executed-actions per entitet (ordre/cart). Actions
          // uten entityId havner i en samle-bøtte ("Uten entitet") slik
          // at gamle runs eller manuelle kjøringer fortsatt vises.
          type Exec = NonNullable<typeof det.executed>[number];
          const groups: Array<{ key: string; entityId?: string; entityKind?: string; entityLabel?: string | null; items: Array<{ ex: Exec; idx: number }> }> = [];
          const groupIndex = new Map<string, number>();
          executed.forEach((ex, i) => {
            const key = ex.entityId ?? "__none__";
            let gi = groupIndex.get(key);
            if (gi === undefined) {
              gi = groups.length;
              groupIndex.set(key, gi);
              groups.push({ key, entityId: ex.entityId, entityKind: ex.entityKind, entityLabel: ex.entityLabel, items: [] });
            }
            groups[gi].items.push({ ex, idx: i });
          });
          const hasAnyEntity = groups.some((g) => g.entityId);
          const totalDuration = selectedRun.finishedAt
            ? new Date(selectedRun.finishedAt).getTime() - new Date(selectedRun.startedAt).getTime()
            : null;
          return (
            <div className="p-5 space-y-4">
              <div className="bg-white border border-slate-200 rounded-lg p-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-[10px] tracking-wider uppercase text-slate-500">{t("automatiseringsBygger:kjoering")}</div>
                    <div className="text-[14px] font-semibold text-slate-800 tabular-nums" data-testid="text-flow-run-detail-time">{fmtDate(selectedRun.startedAt)}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    {det.manual && <span className="text-[10px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5">Manuell</span>}
                    <StatusPill tone={statusTone(selectedRun.status)}>{selectedRun.status}</StatusPill>
                  </div>
                </div>
                <div className="grid grid-cols-4 gap-3 mt-3 text-[12px]">
                  <div><div className="text-[10px] uppercase text-slate-500">Treff</div><div className="tabular-nums" data-testid="text-flow-run-detail-matched">{det.matched ?? 0}</div></div>
                  <div><div className="text-[10px] uppercase text-slate-500">{t("automatiseringsBygger:utfoert")}</div><div className="tabular-nums" data-testid="text-flow-run-detail-executed">{det.executedCount ?? executed.length}</div></div>
                  <div><div className="text-[10px] uppercase text-slate-500">Feil</div><div className={`tabular-nums ${(det.failures ?? 0) > 0 ? "text-rose-600 font-semibold" : ""}`} data-testid="text-flow-run-detail-failures">{det.failures ?? 0}</div></div>
                  <div><div className="text-[10px] uppercase text-slate-500">Varighet</div><div className="tabular-nums">{totalDuration != null && totalDuration >= 0 ? `${(totalDuration / 1000).toFixed(2)}s` : "—"}</div></div>
                </div>
                {selectedRun.errorMessage && (
                  <div className="mt-3 text-[12px] bg-rose-50 border border-rose-100 text-rose-700 rounded px-3 py-2" data-testid="text-flow-run-detail-error">
                    {selectedRun.errorMessage}
                  </div>
                )}
              </div>

              <div className="bg-white border border-slate-200 rounded-lg">
                <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between">
                  <div className="text-[12px] font-semibold text-slate-700">Per-node-resultat</div>
                  <div className="text-[11px] text-slate-500">
                    {t("automatiseringsBygger:executedLengthActionsUtfoert", { executedLength: executed.length, visitedLength: visited.length })}
                    {hasAnyEntity && <> · {groups.filter((g) => g.entityId).length} entitet(er)</>}
                  </div>
                </div>
                {executed.length === 0 && (
                  <div className="p-4 text-[12px] text-slate-500" data-testid="state-flow-run-actions-empty">
                    {t("automatiseringsBygger:ingenActionNoderBleUtfoert")}{(det.matched ?? 0) === 0 ? t("automatiseringsBygger:triggerHaddeIngenTreff") : "."}
                  </div>
                )}
                {executed.length > 0 && (
                  <div className="divide-y divide-slate-200">
                    {groups.map((g, gi) => {
                      const failedInGroup = g.items.filter(({ ex }) => !ex.ok).length;
                      // Task #679 — deep-link til ordre-dialog (åpner
                      // OrdreDetaljDrawer via ?ordre=<id>) eller Kunde-Hub
                      // (søk på e-post/telefon for cart-entiteter, siden
                      // abandoned_carts ikke har customerId).
                      const deepLink = g.entityId
                        ? g.entityKind === "order"
                          ? `/admin/salg/ordre?ordre=${encodeURIComponent(g.entityId)}`
                          : g.entityKind === "cart"
                            ? `/admin/salg/kunder${g.entityLabel ? `?search=${encodeURIComponent(g.entityLabel)}` : ""}`
                            : null
                        : null;
                      const entityKindLabel =
                        g.entityKind === "order" ? "Ordre" : g.entityKind === "cart" ? "Kurv" : "Entitet";
                      const entityDisplay = g.entityLabel || (g.entityId ? g.entityId.slice(0, 8) : "");
                      return (
                        <div key={g.key} data-testid={`group-flow-run-entity-${gi}`}>
                          {g.entityId && (
                            <div
                              className={`px-4 py-2 flex items-center gap-2 text-[11px] ${failedInGroup > 0 ? "bg-rose-50/40" : "bg-slate-50"}`}
                              data-testid={`header-flow-run-entity-${gi}`}
                            >
                              <span className="text-[10px] uppercase tracking-wider text-slate-500 w-12 shrink-0">{entityKindLabel}</span>
                              <span
                                className="font-mono text-slate-800 truncate flex-1"
                                title={g.entityId}
                                data-testid={`text-flow-run-entity-label-${gi}`}
                              >{entityDisplay}</span>
                              {failedInGroup > 0 && (
                                <span className="text-rose-600 font-semibold tabular-nums" data-testid={`text-flow-run-entity-failures-${gi}`}>
                                  {failedInGroup} feil
                                </span>
                              )}
                              {deepLink && (
                                <a
                                  href={deepLink}
                                  className="text-[11px] rounded px-2 py-0.5 border border-cyan-200 text-cyan-700 hover:bg-cyan-50"
                                  data-testid={`link-flow-run-entity-${gi}`}
                                >
                                  {g.entityKind === "order" ? t("automatiseringsBygger:aapneOrdre") : t("automatiseringsBygger:aapneIKundeHub")}
                                </a>
                              )}
                            </div>
                          )}
                          <ul className="divide-y divide-slate-100">
                            {g.items.map(({ ex, idx: i }) => {
                              const node = ex.actionId ? nodes.find((n) => n.id === ex.actionId) : undefined;
                              const label = node ? nodeLabel(node) : (ex.kind ?? "ukjent");
                              const ok = !!ex.ok;
                              return (
                                <li key={`${ex.actionId ?? "x"}-${i}`} className="px-4 py-2.5" data-testid={`row-flow-run-action-${i}`}>
                                  <div className="flex items-center gap-2">
                                    <span
                                      className={`w-5 h-5 grid place-items-center rounded text-[11px] ${ok ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}
                                      data-testid={`pill-flow-run-action-status-${i}`}
                                    >{ok ? "✓" : "✕"}</span>
                                    <div className="flex-1 min-w-0">
                                      <div className="text-[12px] font-medium text-slate-800 truncate" data-testid={`text-flow-run-action-label-${i}`}>{label}</div>
                                      <div className="text-[10px] text-slate-500 font-mono">
                                        {ex.kind ?? "ukjent"}{!node && ex.actionId ? " · node ikke lenger i flow" : ""}
                                      </div>
                                    </div>
                                    {node && (
                                      <button
                                        onClick={() => onJumpToNode(node.id)}
                                        className={`text-[11px] rounded px-2 py-0.5 border ${ok ? "border-slate-200 text-slate-600 hover:bg-slate-50" : "border-amber-300 text-amber-700 hover:bg-amber-50"}`}
                                        data-testid={`btn-flow-run-jump-${i}`}
                                      >{ok ? "Vis i canvas" : "Hopp til node"}</button>
                                    )}
                                  </div>
                                  {!ok && ex.reason && (
                                    <div
                                      className="mt-1.5 ml-7 text-[11px] text-rose-700 bg-rose-50 border border-rose-100 rounded px-2 py-1 font-mono break-all"
                                      data-testid={`text-flow-run-reason-${i}`}
                                    >{ex.reason}</div>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {(() => {
                // Task #981 — Skipped-panel: viser entiteter som idempotens-
                // guarden hoppet over (var i 60-min-vinduet, men allerede
                // prosessert i tidligere tick). Med deep-link til ordre-
                // dialog / Kunde-Hub, som matcher executed-gruppene.
                const skipped = Array.isArray(det.skippedEntities) ? det.skippedEntities : [];
                if (skipped.length === 0) return null;
                const alertSent = det.highSkippedAlertSent === true;
                const threshold = det.skippedThreshold;
                return (
                  <div
                    className={`bg-white border rounded-lg ${alertSent ? "border-amber-300" : "border-slate-200"}`}
                    data-testid="panel-flow-run-skipped"
                  >
                    <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between">
                      <div className="text-[12px] font-semibold text-slate-700">
                        Hoppet over (idempotens){" "}
                        <span className="text-slate-500 font-normal">— allerede prosessert</span>
                      </div>
                      <div className="text-[11px] text-slate-500 tabular-nums" data-testid="text-flow-run-skipped-count">
                        {skipped.length}
                      </div>
                    </div>
                    {alertSent && (
                      <div
                        className="px-4 py-2 text-[11px] bg-amber-50 border-b border-amber-200 text-amber-800"
                        data-testid="text-flow-run-skipped-alert"
                      >
                        {t("automatiseringsBygger:unormaltHoeytAntallHoppetOver")}{typeof threshold === "number" ? ` (terskel ${threshold})` : ""}. {t("automatiseringsBygger:varselSendtTilAdmin")}
                      </div>
                    )}
                    <ul className="divide-y divide-slate-100">
                      {skipped.map((sk, i) => {
                        const kindLabel =
                          sk.entityKind === "order" ? "Ordre" : sk.entityKind === "cart" ? "Kurv" : "Entitet";
                        const display = sk.entityLabel || sk.entityId.slice(0, 8);
                        const deepLink =
                          sk.entityKind === "order"
                            ? `/admin/salg/ordre?ordre=${encodeURIComponent(sk.entityId)}`
                            : sk.entityKind === "cart"
                              ? `/admin/salg/kunder${sk.entityLabel ? `?search=${encodeURIComponent(sk.entityLabel)}` : ""}`
                              : null;
                        return (
                          <li
                            key={`${sk.entityId}-${i}`}
                            className="px-4 py-2 flex items-center gap-2 text-[11px]"
                            data-testid={`row-flow-run-skipped-${i}`}
                          >
                            <span className="text-[10px] uppercase tracking-wider text-slate-500 w-12 shrink-0">{kindLabel}</span>
                            <span
                              className="font-mono text-slate-800 truncate flex-1"
                              title={sk.entityId}
                              data-testid={`text-flow-run-skipped-label-${i}`}
                            >{display}</span>
                            {deepLink && (
                              <a
                                href={deepLink}
                                className="text-[11px] rounded px-2 py-0.5 border border-slate-200 text-slate-600 hover:bg-slate-50"
                                data-testid={`link-flow-run-skipped-${i}`}
                              >
                                {sk.entityKind === "order" ? t("automatiseringsBygger:aapneOrdre") : t("automatiseringsBygger:aapneIKundeHub")}
                              </a>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })()}

              {visited.length > 0 && (
                <div className="bg-white border border-slate-200 rounded-lg">
                  <div className="px-4 py-2.5 border-b border-slate-100 text-[12px] font-semibold text-slate-700">{t("automatiseringsBygger:besoektRekkefoelge")}</div>
                  <ol className="px-4 py-2.5 text-[11px] text-slate-600 space-y-1 list-decimal list-inside">
                    {visited.map((id, i) => {
                      const node = nodes.find((n) => n.id === id);
                      const label = node ? nodeLabel(node) : id;
                      const typeLbl = node ? nodeTypeLabel(node.type) : "ukjent";
                      return (
                        <li key={`${id}-${i}`} className="flex items-center gap-2" data-testid={`row-flow-run-visited-${i}`}>
                          <span className="text-[10px] uppercase text-slate-500 w-16 shrink-0">{typeLbl}</span>
                          <span className="flex-1 truncate">{label}</span>
                          {node && (
                            <button
                              onClick={() => onJumpToNode(node.id)}
                              className="text-[10px] text-cyan-700 hover:underline"
                              data-testid={`btn-flow-run-visited-jump-${i}`}
                            >→ canvas</button>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                </div>
              )}
            </div>
          );
        })()}
      </section>
    </div>
  );
}

function ConfigField({ label, value, onChange, placeholder, textarea, testId }: {
  label: string; value: string; onChange: (v: string) => void; placeholder?: string; textarea?: boolean; testId: string;
}) {
  return (
    <div>
      <label className="text-[10px] tracking-wider uppercase text-slate-500">{label}</label>
      {textarea ? (
        <textarea value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder}
          className="mt-1 w-full text-[12px] border border-slate-200 rounded-md px-2 py-1.5 min-h-[80px] font-mono"
          data-testid={testId} />
      ) : (
        <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder}
          className="mt-1 w-full text-[12px] border border-slate-200 rounded-md px-2 py-1.5"
          data-testid={testId} />
      )}
    </div>
  );
}

export default function AutomatiseringsBygger() {
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const flowsQ = useAutomationFlows({ page, search });
  const runsQ = useAutomationRuns({ kind: "automation_flow", limit: 50 });
  const flows = flowsQ.data?.rows ?? [];
  const runs = runsQ.data?.rows ?? [];
  const total = flowsQ.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / 25));
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<AutomationFlowRow | null>(null);
  const [running, setRunning] = useState<string | null>(null);
  // Task #641 — Visuell flow-editor (full-skjerm overlay).
  const [editorFlow, setEditorFlow] = useState<AutomationFlowRow | null>(null);
  // Task #680 — Initial tab for editor (settes fra deep-link
  // `?flowId=…&tab=runs` som streak-varselet sender admin via).
  const [editorInitialTab, setEditorInitialTab] = useState<"canvas" | "runs">("canvas");

  // Task #680 — Deep-link-handler for streak-varsel-notifikasjoner.
  // URL-formatet er `/admin/matrixcore/auto?flowId=<uuid>&tab=runs`.
  // Når flow-listen er lastet finner vi raden, åpner FlowEditor på
  // Kjørings-logg-fanen, og rydder query-paramene fra URLen slik at
  // refresh ikke gjenåpner editoren ved et uhell.
  useEffect(() => {
    if (!flowsQ.isSuccess || flows.length === 0) return;
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const flowId = params.get("flowId");
    const tab = params.get("tab");
    if (!flowId) return;
    const target = flows.find((f) => f.id === flowId);
    if (!target) return;
    setEditorInitialTab(tab === "runs" ? "runs" : "canvas");
    setEditorFlow(target);
    params.delete("flowId");
    params.delete("tab");
    const qs = params.toString();
    const newUrl = window.location.pathname + (qs ? `?${qs}` : "") + window.location.hash;
    window.history.replaceState(null, "", newUrl);
  }, [flowsQ.isSuccess, flows]);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["/api/admin/automation/flows"] });
    qc.invalidateQueries({ queryKey: ["/api/admin/automation/runs"] });
  };

  const onDelete = async (f: AutomationFlowRow) => {
    if (!confirm(`Slette automatisering «${f.name}»?`)) return;
    await adminModulesApi.deleteAutomationFlow(f.id);
    refresh();
  };

  const onRunNow = async (f: AutomationFlowRow) => {
    setRunning(f.id);
    try {
      await adminModulesApi.runAutomationFlow(f.id);
    } catch (e) {
      alert( t("automatiseringsBygger:kunneIkkeKjoereEinstanceoferroremes", { einstanceofErroremes: e instanceof Error ? e.message : String(e) }));
    } finally {
      setRunning(null);
      refresh();
    }
  };

  // Slå sammen sist-kjøring per flow for status-pillen.
  const lastRunByFlow = new Map<string, AutomationRunRow>();
  for (const r of runs) {
    if (!r.referenceId) continue;
    if (!lastRunByFlow.has(r.referenceId)) lastRunByFlow.set(r.referenceId, r);
  }

  const activeCount = flows.filter((f) => f.isActive).length;
  const failedCount = runs.filter((r) => r.status === "failed").length;
  // Task #1505 — Hurtigfilter "Kun feil-streak". Bruker samme terskel
  // (>= 2) som badge-en og Orb-varselet, slik at admin enkelt kan
  // hoppe rett til de problematiske flowene uten å skrolle.
  // Task #1529 — Initial-tilstand leses fra `?streakOnly=1` slik at
  // admin kan bokmerke/dele lenken og beholde filtervalget. URL-en
  // synkroniseres begge veier i en useEffect lengre nede.
  const [streakOnly, setStreakOnly] = useState(() => {
    if (typeof window === "undefined") return false;
    return new URLSearchParams(window.location.search).get("streakOnly") === "1";
  });
  // Task #1529 — Skriver streakOnly tilbake til URL-en når den endres,
  // og rydder param-en når filteret slås av. replaceState beholder
  // refresh-/dele-vennligheten uten å fylle history-stacken.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const current = params.get("streakOnly");
    if (streakOnly) {
      if (current === "1") return;
      params.set("streakOnly", "1");
    } else {
      if (current === null) return;
      params.delete("streakOnly");
    }
    const qs = params.toString();
    const newUrl = window.location.pathname + (qs ? `?${qs}` : "") + window.location.hash;
    window.history.replaceState(null, "", newUrl);
  }, [streakOnly]);
  const streakFlowCount = flows.filter((f) => (f.currentFailureStreak ?? 0) >= 2).length;
  const visibleFlows = streakOnly
    ? flows.filter((f) => (f.currentFailureStreak ?? 0) >= 2)
    : flows;

  return (
    <NerveShell
      activeHub="matrixcore" brand="Royal Tan" productName="MATRIX"
      pageCrumbs={["MatrixCore", "Automatiserings-bygger"]}
      pageTitle="Automatiserings-bygger" pageSubtitle={t("automatiseringsBygger:byggFlowsSomFaktiskKjoeres")}
      nav={matrixcoreNav("auto")} accent={accent}
      headerActions={
        <button onClick={() => { setEditing(null); setDrawerOpen(true); }} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new-autoflow">+ Ny automatisering</button>
      }
    >
      <HubTabs activeId="autobygger" tabs={AUTOMATISERING_HUB_TABS} />
      <div>
        <div className="text-[22px] font-semibold text-slate-900">Automatiseringer</div>
        <div className="text-sm text-slate-500 mt-0.5">{total} {total === 1 ? "flow" : "flows"} totalt · {activeCount} aktive</div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="AKTIVE FLOWS"  value={flowsQ.isSuccess ? String(activeCount) : "—"} sub={`av ${total} totalt`} icon="↻" />
        <KpiCard accent={accent} label={t("automatiseringsBygger:kJoeRINGER50")}  value={String(runs.length)} sub="siste registrert" icon="≡" />
        <KpiCard
          accent={accent}
          label="FEILEDE"
          value={String(failedCount)}
          sub={streakFlowCount > 0 ? t("automatiseringsBygger:streakFlowCountFlowsMedAktivFeilStreak", { streakFlowCount }) : t("automatiseringsBygger:kreverUndersokelse")}
          icon="!"
          onClick={() => { setStreakOnly(true); setPage(1); }}
          testId="kpi-autoflow-failed"
        />
        <KpiCard accent={accent} label="SIDE"          value={`${page}/${totalPages}`} sub="paginering" icon="$" />
      </div>

      <AiInsightRow
        items={[
          { tone: failedCount > 0 ? "advarsel" : "mulighet", label: "RUNTIME",
            text: failedCount > 0 ? `${failedCount} kjøringer har feilet` : "Ingen feilede kjøringer registrert",
            sub: failedCount > 0 ? t("automatiseringsBygger:sjekkFeilmeldingIKjoeringsHistorikken") : t("automatiseringsBygger:engineKjoererRent") },
          { tone: "mulighet", label: "OPPSETT",
            text: total === 0 ? "Ingen automatiseringer ennå" : `${total} flows opprettet`,
            sub: total === 0 ? "Start enkelt: en order_created-flow er ofte mest verdifull." : t("automatiseringsBygger:aktivRDeMestVerdifulle") },
        ]}
      />

      <Card title="Flows" subtitle={`${total} ${total === 1 ? "flow" : "flows"}`}
        action={
          <div className="flex items-center gap-2">
            {/* Task #1505 — Hurtigfilter "Kun feil-streak". */}
            <button
              type="button"
              onClick={() => { setStreakOnly((v) => { if (!v) setPage(1); return !v; }); }}
              aria-pressed={streakOnly}
              className={`text-[11px] rounded-full px-2.5 py-1 border transition ${streakOnly
                ? "bg-amber-100 text-amber-800 border-amber-300"
                : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"}`}
              data-testid="chip-autoflow-streak-only"
              title={t("automatiseringsBygger:visKunFlowsMedTo")}
            >
              <span aria-hidden>⚠</span> Kun feil-streak{streakFlowCount > 0 ? ` (${streakFlowCount})` : ""}
            </button>
            <input type="text" placeholder={t("automatiseringsBygger:soekFlow")} value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              className="text-[12px] border border-slate-200 rounded-md px-3 py-1.5 w-44 focus:outline-none focus:ring-1 focus:ring-cyan-500" data-testid="input-search-autoflow" />
          </div>
        }
      >
        {flowsQ.isLoading && <StateNote testId="state-autoflows-loading">Henter automatiseringer…</StateNote>}
        {flowsQ.isError && <StateNote testId="state-autoflows-error" tone="warn">Feil: {(flowsQ.error as Error).message}</StateNote>}
        {flowsQ.isSuccess && flows.length === 0 && (
          <div className="py-10 text-center" data-testid="empty-autoflows">
            <div className="text-sm text-slate-700 font-medium">{t("automatiseringsBygger:ingenAutomatiseringerEnnaa")}</div>
            <div className="text-[12px] text-slate-500 mt-1 mb-3">{t("automatiseringsBygger:opprettDinFoersteFlowDen")}</div>
            <button onClick={() => { setEditing(null); setDrawerOpen(true); }} className={`text-sm ${accent.bg} text-white rounded-md px-4 py-2`} data-testid="btn-empty-create-autoflow">{t("automatiseringsBygger:opprettDinFoersteAutomatisering")}</button>
          </div>
        )}
        {flows.length > 0 && streakOnly && visibleFlows.length === 0 && (
          <div className="py-10 text-center" data-testid="empty-autoflows-streak">
            <div className="text-sm text-slate-700 font-medium">Ingen flows med aktiv feil-streak.</div>
            <div className="text-[12px] text-slate-500 mt-1 mb-3">{t("automatiseringsBygger:altSerRentUtAkkurat")}</div>
            <button onClick={() => setStreakOnly(false)} className="text-[12px] border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 text-slate-700" data-testid="btn-clear-streak-filter">Vis alle flows</button>
          </div>
        )}
        {visibleFlows.length > 0 && (
          <ul className="divide-y divide-slate-100">
            {visibleFlows.map((f, i) => {
              const last = lastRunByFlow.get(f.id);
              return (
                <li key={f.id} className="py-3.5 flex items-center gap-4 hover:bg-slate-50 -mx-3 px-3 rounded transition" data-testid={`row-autoflow-${i}`}>
                  <div className="w-9 h-9 rounded-md bg-cyan-50 text-cyan-600 grid place-items-center text-sm shrink-0">↻</div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-slate-800" data-testid={`text-autoflow-name-${i}`}>{f.name}</span>
                      <StatusPill tone={f.isActive ? "ok" : "neutral"}>{f.isActive ? "Aktiv" : "Pauset"}</StatusPill>
                      {(() => {
                        // Task #1313 — Synlig påminnelse om at admin har
                        // pauset streak-varsling for denne flowen, slik at
                        // ingen glemmer at varslene er av.
                        const s = f.settings as Record<string, unknown> | null | undefined;
                        if (s?.failureStreakAlertsPaused !== true) return null;
                        return (
                          <span data-testid={`pill-autoflow-alerts-paused-${i}`}>
                            <StatusPill tone="warn">Varsling pauset</StatusPill>
                          </span>
                        );
                      })()}
                      {(() => {
                        // Task #636 — Felles ærlig sannhetstabell. automation_flows
                        // er event-trigget (ingen schedule-kadens), så foreldet-
                        // sjekken slår ikke inn — kun ingen-runs-yet (gul "Aldri
                        // kjørt") + last-status-mapping.
                        const pill = runStatusPill({
                          isActive: f.isActive,
                          lastStatus: last?.status ?? null,
                          lastFinishedAt: last?.finishedAt ?? last?.startedAt ?? null,
                        });
                        if (!pill) return null;
                        return <span data-testid={`pill-autoflow-last-${i}`}><StatusPill tone={pill.tone}>{pill.label}</StatusPill></span>;
                      })()}
                      {/* Task #1314 — streak-badge. Tellingen kommer fra serveren
                          (samme `computeFailureStreak` som Orb-varselet bruker), så
                          UI og notifikasjon er alltid enige. Klikkbar — åpner flow-
                          editoren rett på t("automatiseringsBygger:kjoeringer")-fanen. */}
                      {f.currentFailureStreak >= 2 && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditorInitialTab("runs");
                            setEditorFlow(f);
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-medium rounded-full px-2 py-0.5 bg-amber-50 text-amber-700 border border-amber-200 hover:bg-amber-100 transition"
                          data-testid={`badge-autoflow-streak-${i}`}
                          title={t("automatiseringsBygger:aapneKjoeringsLoggenForAa")}
                        >
                          <span aria-hidden>⚠</span>
                          {f.currentFailureStreak} {t("automatiseringsBygger:feilPaaRad")}
                        </button>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1" data-testid={`text-autoflow-trigger-${i}`}>
                      Utløser: {f.trigger}{f.description ? ` · ${f.description}` : ""}
                      {f.lastRunAt && <> · {t("automatiseringsBygger:sistKjoert")} {fmtDate(f.lastRunAt)}</>}
                    </div>
                  </div>
                  <button
                    onClick={() => onRunNow(f)} disabled={running === f.id}
                    className="text-[11px] border border-cyan-200 text-cyan-700 rounded-md px-2.5 py-1 hover:bg-cyan-50 disabled:opacity-50 shrink-0"
                    data-testid={`btn-run-autoflow-${i}`}
                  >{running === f.id ? t("automatiseringsBygger:kjoerer") : t("automatiseringsBygger:kjoerNaa")}</button>
                  <button onClick={() => setEditorFlow(f)} className="text-[11px] border border-cyan-200 text-cyan-700 rounded-md px-2.5 py-1 hover:bg-cyan-50 shrink-0" data-testid={`btn-open-flow-editor-${i}`}>{t("automatiseringsBygger:aapneFlow")}</button>
                  <button onClick={() => { setEditing(f); setDrawerOpen(true); }} className="text-[11px] border border-slate-200 rounded-md px-2.5 py-1 hover:bg-slate-50 text-slate-700 shrink-0" data-testid={`btn-edit-autoflow-${i}`}>{t("automatiseringsBygger:innstillinger")}</button>
                  <button onClick={() => onDelete(f)} className="text-[11px] text-rose-600 hover:underline" data-testid={`btn-delete-autoflow-${i}`}>{t("automatiseringsBygger:slett")}</button>
                </li>
              );
            })}
          </ul>
        )}
        {flows.length > 0 && (
          <div className="flex items-center justify-between mt-4 pt-3 border-t border-slate-100">
            <div className="text-[11px] text-slate-500" data-testid="text-pagination">Side {page} av {totalPages} · {total} totalt</div>
            <div className="flex gap-2">
              <button disabled={page <= 1} onClick={() => setPage(page - 1)} className="text-[11px] border border-slate-200 rounded px-2 py-1 disabled:opacity-50" data-testid="btn-prev-page">← Forrige</button>
              <button disabled={page >= totalPages} onClick={() => setPage(page + 1)} className="text-[11px] border border-slate-200 rounded px-2 py-1 disabled:opacity-50" data-testid="btn-next-page">Neste →</button>
            </div>
          </div>
        )}
      </Card>

      <Card title={t("automatiseringsBygger:kjoeringerSiste50")} subtitle={t("automatiseringsBygger:alleAutomationRunsPaaTvers")}>
        {runsQ.isLoading && <StateNote testId="state-runs-loading">{t("automatiseringsBygger:henterKjoeringsHistorikk")}</StateNote>}
        {runsQ.isError && <StateNote testId="state-runs-error" tone="warn">{t("automatiseringsBygger:klarteIkkeHenteKjoeringsHistorikk")}</StateNote>}
        {runsQ.isSuccess && runs.length === 0 && (
          <StateNote testId="state-runs-empty">{t("automatiseringsBygger:ingenKjoeringerRegistrertEnnaaAktiver")}</StateNote>
        )}
        {runs.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-[11px] uppercase text-slate-500">
                <tr>
                  <th className="text-left py-1.5 pr-3">Tid</th>
                  <th className="text-left py-1.5 pr-3">Type</th>
                  <th className="text-left py-1.5 pr-3">Status</th>
                  <th className="text-right py-1.5 pr-3">Varighet</th>
                  <th className="text-left py-1.5">Detaljer / feil</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((r) => {
                  // Beregn varighet på klientsiden — ingen `duration_ms`-kolonne i schema.
                  const dur = r.finishedAt ? new Date(r.finishedAt).getTime() - new Date(r.startedAt).getTime() : null;
                  return (
                  <tr key={r.id} className="border-t border-slate-100" data-testid={`row-autorun-${r.id}`}>
                    <td className="py-1.5 pr-3 whitespace-nowrap text-[12px] text-slate-700">{fmtDate(r.startedAt)}</td>
                    <td className="py-1.5 pr-3 font-mono text-[11px] text-slate-600">{r.kind}</td>
                    <td className="py-1.5 pr-3"><StatusPill tone={statusTone(r.status)}>{r.status}</StatusPill></td>
                    <td className="py-1.5 pr-3 text-right text-[12px] tabular-nums text-slate-600">{dur != null && dur >= 0 ? `${(dur / 1000).toFixed(2)}s` : "—"}</td>
                    <td className="py-1.5 text-[12px] text-slate-600 max-w-[420px] truncate">{r.errorMessage ?? (r.details ? JSON.stringify(r.details) : "—")}</td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <FlowDrawer key={editing?.id ?? "new"} open={drawerOpen} onClose={() => setDrawerOpen(false)} onSaved={refresh} editing={editing} />
      {editorFlow && (
        <FlowEditor
          key={editorFlow.id}
          flow={flows.find((f) => f.id === editorFlow.id) ?? editorFlow}
          onClose={() => { setEditorFlow(null); setEditorInitialTab("canvas"); }}
          onSaved={refresh}
          initialTab={editorInitialTab}
        />
      )}
    </NerveShell>
  );
}
