// Task #609 — AI-stemme-flata under MatrixCore → MERKEVARE.
//
// Lar admin overstyre Kaptein-AI sin system-prompt. Viser den hardkodede
// base-prompten read-only (slik at admin ser hva som allerede ligger der),
// og tre redigerbare seksjoner (rolle-persona, merkevarestemme, ekstra
// retningslinjer) som persisteres via `/api/admin/kaptein/voice-config`.
//
// Selve sammensetningen skjer på server-siden i `buildSystemPrompt` —
// klienten viser bare en preview av "composedPrompt" som server returnerer
// så admin kan se nøyaktig hva som havner i OpenAI-kallet.
import { useEffect, useState } from "react";
import { HubTabs, AI_SENTER_HUB_TABS } from "../shared/HubTabs";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, Save, Mic, AlertCircle, RotateCcw, History, Undo2 } from "lucide-react";
import { apiRequest } from "@/lib/admin-utils";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { ACCENTS, NerveShell, matrixcoreNav } from "../shared/_shell";
import { MerkevareInfoBanner, MerkevareCrossLinks } from "../shared/_MerkevareKontekst";
import { KapteinSisteSvarPanel } from "../shared/_KapteinSiteSvarPanel";
import {
  EMPTY_KAPTEIN_VOICE_OVERRIDE,
  type KapteinVoiceOverride,
} from "@shared/schema/fronts";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.violet;

interface VoiceConfigResponse {
  override: KapteinVoiceOverride;
  meta: { updatedAt: string | null; updatedBy: string | number | null };
  basePrompt: string;
  composedPrompt: string;
}

function VoiceConfigEditor() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data, isLoading, error } = useQuery<VoiceConfigResponse>({
    queryKey: ["/api/admin/kaptein/voice-config"],
    queryFn: () => apiRequest<VoiceConfigResponse>("/api/admin/kaptein/voice-config"),
  });

  const [form, setForm] = useState<KapteinVoiceOverride>({ ...EMPTY_KAPTEIN_VOICE_OVERRIDE });
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (data?.override) {
      setForm({ ...EMPTY_KAPTEIN_VOICE_OVERRIDE, ...data.override });
      setDirty(false);
    }
  }, [data?.override]);

  const saveMutation = useMutation({
    mutationFn: (payload: KapteinVoiceOverride) =>
      apiRequest<{ override: KapteinVoiceOverride }>("/api/admin/kaptein/voice-config", {
        method: "PUT",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      toast({ title: "AI-stemme lagret", description: "Endringene gjelder umiddelbart for nye Kaptein-svar." });
      setDirty(false);
      queryClient.invalidateQueries({ queryKey: ["/api/admin/kaptein/voice-config"] });
    },
    onError: (err: unknown) => {
      toast({
        title: "Kunne ikke lagre",
        description: err instanceof Error ? err.message : "Ukjent feil",
        variant: "destructive",
      });
    },
  });

  const update = (key: keyof KapteinVoiceOverride, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setDirty(true);
  };

  const handleReset = () => {
    if (data?.override) {
      setForm({ ...EMPTY_KAPTEIN_VOICE_OVERRIDE, ...data.override });
      setDirty(false);
    } else {
      setForm({ ...EMPTY_KAPTEIN_VOICE_OVERRIDE });
      setDirty(false);
    }
  };

  const handleClearAll = () => {
    setForm({ ...EMPTY_KAPTEIN_VOICE_OVERRIDE });
    setDirty(true);
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-16" data-testid="loading-ai-stemme">
        <Loader2 size={20} className="animate-spin text-stone-400" />
      </div>
    );
  }

  if (error) {
    return (
      <div
        className="flex items-start gap-3 border border-red-200 bg-red-50 p-4"
        data-testid="error-ai-stemme"
      >
        <AlertCircle size={16} className="text-red-600 mt-0.5" />
        <div className="text-sm text-red-700">
          Kunne ikke laste AI-stemme-konfig: {(error as Error).message}
        </div>
      </div>
    );
  }

  const meta = data?.meta;
  return (
    <div className="space-y-6" data-testid="editor-ai-stemme">
      <div className="bg-white border border-stone-200 p-5">
        <div className="flex items-start justify-between mb-4">
          <div>
            <div className="flex items-center gap-2">
              <Mic size={16} className="text-[#D4AF37]" />
              <h2 className="text-sm font-semibold text-stone-800 uppercase tracking-wide">
                Overstyringer av Kaptein-stemme
              </h2>
            </div>
            <p className="text-xs text-stone-500 mt-1.5 max-w-2xl">
              {"Disse feltene legges til på toppen av den hardkodede system-prompten"}
              {"som sendes til OpenAI ved hver Kaptein-chat-melding. La feltene være"}
              {"tomme for å bruke standard-oppførselen. Endringer er aktive umiddelbart."}
            </p>
          </div>
          {meta?.updatedAt && (
            <div className="text-[10px] text-stone-400 text-right" data-testid="text-voice-meta">
              <div>Sist endret</div>
              <div className="font-mono">
                {new Date(meta.updatedAt).toLocaleString("nb-NO")}
              </div>
            </div>
          )}
        </div>

        <div className="space-y-5">
          <Field
            id="rolePersona"
            label="Rolle / persona"
            description="Overstyrer hvordan Kaptein presenterer seg selv. Eks: 'Du er Maja, en uformell kreativ direktør med 15 års erfaring fra mediebyrå.'"
            value={form.rolePersona ?? ""}
            onChange={(v) => update("rolePersona", v)}
            rows={4}
            testId="textarea-role-persona"
          />
          <Field
            id="brandVoice"
            label="Merkevarestemme"
            description="Tone, vokabular og stil som passer merkevaren. Eks: 'Bruk korte setninger, unngå korporativ jargong, bruk humor sparsommelig.'"
            value={form.brandVoice ?? ""}
            onChange={(v) => update("brandVoice", v)}
            rows={5}
            testId="textarea-brand-voice"
          />
          <Field
            id="additionalGuidelines"
            label="Ekstra retningslinjer"
            description="Spesifikke regler eller forbud. Eks: 'Aldri lov resultater. Nevn alltid at produktet ikke er en erstatning for solkrem.'"
            value={form.additionalGuidelines ?? ""}
            onChange={(v) => update("additionalGuidelines", v)}
            rows={5}
            testId="textarea-additional-guidelines"
          />
        </div>

        <div className="flex items-center gap-2 mt-6 pt-4 border-t border-stone-100">
          <Button
            onClick={() => saveMutation.mutate(form)}
            disabled={!dirty || saveMutation.isPending}
            className="bg-[#D4AF37] hover:bg-[#c19f2f] text-stone-900"
            data-testid="button-save-voice"
          >
            {saveMutation.isPending ? (
              <Loader2 size={14} className="animate-spin mr-2" />
            ) : (
              <Save size={14} className="mr-2" />
            )}
            {"Lagre AI-stemme"}
          </Button>
          <Button
            variant="outline"
            onClick={handleReset}
            disabled={!dirty || saveMutation.isPending}
            data-testid="button-reset-voice"
          >
            <RotateCcw size={14} className="mr-2" />
            Forkast endringer
          </Button>
          <Button
            variant="ghost"
            onClick={handleClearAll}
            disabled={saveMutation.isPending}
            className="text-stone-500 ml-auto"
            data-testid="button-clear-voice"
          >
            {"Tøm alle felter"}
          </Button>
        </div>
      </div>

      {data?.basePrompt && (
        <details className="bg-stone-100 border border-stone-200" data-testid="details-base-prompt">
          <summary className="px-4 py-3 cursor-pointer text-xs font-medium text-stone-700 uppercase tracking-wide select-none">
            Vis hardkodet base-prompt (read-only)
          </summary>
          <pre className="px-4 pb-4 text-[11px] text-stone-700 whitespace-pre-wrap font-mono leading-relaxed">
            {data.basePrompt}
          </pre>
        </details>
      )}

      {data?.composedPrompt && (
        <details className="bg-stone-50 border border-stone-200" open data-testid="details-composed-prompt">
          <summary className="px-4 py-3 cursor-pointer text-xs font-medium text-stone-700 uppercase tracking-wide select-none">
            {"Forhåndsvisning: Sammensatt prompt som sendes til OpenAI"}
          </summary>
          <pre className="px-4 pb-4 text-[11px] text-stone-700 whitespace-pre-wrap font-mono leading-relaxed">
            {data.composedPrompt}
          </pre>
        </details>
      )}
    </div>
  );
}

function Field({
  id,
  label,
  description,
  value,
  onChange,
  rows,
  testId,
}: {
  id: string;
  label: string;
  description: string;
  value: string;
  onChange: (v: string) => void;
  rows: number;
  testId: string;
}) {
  return (
    <div>
      <label htmlFor={id} className="block text-xs font-medium text-stone-700 mb-1">
        {label}
      </label>
      <p className="text-[11px] text-stone-500 mb-2 leading-relaxed">{description}</p>
      <Textarea
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={rows}
        maxLength={2000}
        className="font-mono text-xs"
        placeholder={"Tom (bruk standard-oppførsel)"}
        data-testid={testId}
      />
      <div className="text-[10px] text-stone-400 mt-1 text-right">
        {value.length} / 2000 tegn
      </div>
    </div>
  );
}

// Task #625 — Versjons-historikk for AI-stemme.
//
// Lar admin se siste 10 lagrede konfigurasjoner og rulle tilbake til en av
// dem hvis et eksperiment har forringet chat-kvaliteten. Hver historikk-rad
// viser hvem som lagret, når, og en kort preview av hver overstyringsfelt.
interface VoiceHistoryEntry {
  id: string;
  value: KapteinVoiceOverride;
  updatedAt: string;
  updatedBy: string | number | null;
  updatedByName: string | null;
}

function VoiceHistoryPanel() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data, isLoading, error } = useQuery<VoiceHistoryEntry[]>({
    queryKey: ["/api/admin/kaptein/voice-config/history"],
    queryFn: () =>
      apiRequest<VoiceHistoryEntry[]>("/api/admin/kaptein/voice-config/history"),
  });

  const rollbackMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest<{ override: KapteinVoiceOverride; rolledBackTo: string }>(
        `/api/admin/kaptein/voice-config/history/${encodeURIComponent(id)}/rollback`,
        { method: "POST" },
      ),
    onSuccess: () => {
      toast({
        title: "Versjon gjenopprettet",
        description: "AI-stemme-konfigen er rullet tilbake. Endringen gjelder umiddelbart.",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/kaptein/voice-config"] });
      queryClient.invalidateQueries({
        queryKey: ["/api/admin/kaptein/voice-config/history"],
      });
    },
    onError: (err: unknown) => {
      toast({
        title: "Kunne ikke rulle tilbake",
        description: err instanceof Error ? err.message : "Ukjent feil",
        variant: "destructive",
      });
    },
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12" data-testid="loading-voice-history">
        <Loader2 size={20} className="animate-spin text-stone-400" />
      </div>
    );
  }

  if (error) {
    return (
      <div
        className="flex items-start gap-3 border border-red-200 bg-red-50 p-4"
        data-testid="error-voice-history"
      >
        <AlertCircle size={16} className="text-red-600 mt-0.5" />
        <div className="text-sm text-red-700">
          Kunne ikke laste historikk: {(error as Error).message}
        </div>
      </div>
    );
  }

  const entries = data ?? [];

  return (
    <div className="bg-white border border-stone-200 p-5" data-testid="panel-voice-history">
      <div className="flex items-start gap-2 mb-4">
        <History size={16} className="text-[#D4AF37] mt-0.5" />
        <div>
          <h2 className="text-sm font-semibold text-stone-800 uppercase tracking-wide">
            Historikk over AI-stemme-endringer
          </h2>
          <p className="text-xs text-stone-500 mt-1.5 max-w-2xl">
            De siste {entries.length === 0 ? "10" : entries.length} lagrede versjonene av
            {"AI-stemme-konfigen. Klikk &laquo;Rull tilbake&raquo; for å gjenopprette en"}
            tidligere fungerende versjon — gjeldende verdi blir lagret som et nytt
            historikk-punkt slik at handlingen er reversibel.
          </p>
        </div>
      </div>

      {entries.length === 0 ? (
        <div
          className="text-xs text-stone-500 italic py-6 text-center border border-dashed border-stone-200"
          data-testid="empty-voice-history"
        >
          {"Ingen tidligere versjoner registrert ennå. Endre og lagre AI-stemmen for å"}
          bygge opp en historikk.
        </div>
      ) : (
        <ul className="space-y-3">
          {entries.map((entry) => (
            <HistoryRow
              key={entry.id}
              entry={entry}
              onRollback={() => rollbackMutation.mutate(entry.id)}
              isPending={rollbackMutation.isPending && rollbackMutation.variables === entry.id}
              disabled={rollbackMutation.isPending}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function HistoryRow({
  entry,
  onRollback,
  isPending,
  disabled,
}: {
  entry: VoiceHistoryEntry;
  onRollback: () => void;
  isPending: boolean;
  disabled: boolean;
}) {
  const who = entry.updatedByName || (entry.updatedBy ? `Bruker #${entry.updatedBy}` : "Ukjent");
  const when = new Date(entry.updatedAt).toLocaleString("nb-NO");
  return (
    <li
      className="border border-stone-200 bg-stone-50 p-4"
      data-testid={`row-voice-history-${entry.id}`}
    >
      <div className="flex items-start justify-between gap-4 mb-3">
        <div className="text-xs">
          <div className="text-stone-700 font-medium" data-testid={`text-history-author-${entry.id}`}>
            {who}
          </div>
          <div className="text-stone-500 font-mono text-[11px]" data-testid={`text-history-time-${entry.id}`}>
            {when}
          </div>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={onRollback}
          disabled={disabled}
          data-testid={`button-rollback-${entry.id}`}
        >
          {isPending ? (
            <Loader2 size={12} className="animate-spin mr-1.5" />
          ) : (
            <Undo2 size={12} className="mr-1.5" />
          )}
          {"Rull tilbake"}
        </Button>
      </div>
      <dl className="grid grid-cols-1 md:grid-cols-3 gap-3 text-[11px]">
        <HistoryFieldPreview label="Rolle / persona" value={entry.value.rolePersona} />
        <HistoryFieldPreview label="Merkevarestemme" value={entry.value.brandVoice} />
        <HistoryFieldPreview
          label="Ekstra retningslinjer"
          value={entry.value.additionalGuidelines}
        />
      </dl>
    </li>
  );
}

function HistoryFieldPreview({ label, value }: { label: string; value: string | undefined }) {
  const text = (value ?? "").trim();
  return (
    <div>
      <dt className="text-stone-500 uppercase tracking-wide mb-1">{label}</dt>
      <dd className="font-mono text-stone-700 whitespace-pre-wrap break-words leading-relaxed line-clamp-4">
        {text.length > 0 ? text : <span className="italic text-stone-400">(tom)</span>}
      </dd>
    </div>
  );
}

type AiStemmeTab = "editor" | "historikk";

export default function AiStemme() {
  const [tab, setTab] = useState<AiStemmeTab>("editor");
  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["MatrixCore", "Merkevare", "AI-stemme"]}
      pageTitle="AI-stemme"
      pageSubtitle="Overstyr Kaptein-AI sin rolle, merkevarestemme og retningslinjer"
      nav={matrixcoreNav("ai-stemme")}
      accent={accent}
    >
      <HubTabs activeId="ai-stemme" tabs={AI_SENTER_HUB_TABS} />
      <div className="bg-stone-50 -m-6 p-6 min-h-full" data-testid="container-ai-stemme">
        <MerkevareInfoBanner />
        <div
          className="flex items-center gap-1 border-b border-stone-200 mb-5"
          data-testid="tabs-ai-stemme"
        >
          <TabButton
            active={tab === "editor"}
            onClick={() => setTab("editor")}
            testId="tab-editor"
          >
            Editor
          </TabButton>
          <TabButton
            active={tab === "historikk"}
            onClick={() => setTab("historikk")}
            testId="tab-historikk"
          >
            <History size={12} className="mr-1.5" />
            Historikk
          </TabButton>
        </div>
        {tab === "editor" ? (
          <>
            <VoiceConfigEditor />
            <KapteinSisteSvarPanel />
          </>
        ) : (
          <VoiceHistoryPanel />
        )}
        <MerkevareCrossLinks currentSlug="ai-stemme" />
      </div>
    </NerveShell>
  );
}

function TabButton({
  active,
  onClick,
  testId,
  children,
}: {
  active: boolean;
  onClick: () => void;
  testId: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testId}
      className={
        "inline-flex items-center px-4 py-2 text-xs font-medium uppercase tracking-wide border-b-2 -mb-px transition-colors " +
        (active
          ? "border-[#D4AF37] text-stone-900"
          : "border-transparent text-stone-500 hover:text-stone-700")
      }
    >
      {children}
    </button>
  );
}
