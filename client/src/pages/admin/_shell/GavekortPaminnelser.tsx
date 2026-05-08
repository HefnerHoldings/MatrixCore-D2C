// Task #946 — Eier-styrt påminnelses-tekst og terskler for utløpende
// gavekort. Lar admin redigere emnefelt + brødtekst (med variabler) og
// styre hvilke terskler (i dager) som trigger påminnelse, per front.
// Hvis ingen rad finnes for fronten, brukes globale defaults (30/7).

import { useEffect, useMemo, useState } from "react";
import { NerveShell, nettbutikkNav, Card, ACCENTS } from "./_shell";
import { HubTabs, RABATT_HUB_TABS } from "./HubTabs";
import {
  useGiftCardReminderSettings,
  useSaveGiftCardReminderSettings,
  useResetGiftCardReminderSettings,
} from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.blue;
const nav = nettbutikkNav("rabatt");

// Eksempel-data brukt for live-forhåndsvisning av template-rendering.
const PREVIEW_VARS: Record<string, string> = {
  kortKode: "GC-XXXX-1234",
  saldo: "250,00",
  utløpsdato: "1. juli 2026",
  utlopsdato: "1. juli 2026",
  dagerIgjen: "7",
  mottakerNavn: "Kari Nordmann",
};

function renderPreview(template: string, vars: Record<string, string>): string {
  return template.replace(/\{([\p{L}\p{N}_]+)\}/gu, (_m, k) => (k in vars ? vars[k] : `{${k}}`));
}

// HTML-escape brukt når plassholder-verdier substitueres inn i HTML-malen
// for forhåndsvisning, slik at variabel-verdier ikke kan smugle inn markup.
const HTML_ESCAPE: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => HTML_ESCAPE[ch] ?? ch);
}
function renderPreviewHtml(template: string, vars: Record<string, string>): string {
  const escaped: Record<string, string> = {};
  for (const [k, v] of Object.entries(vars)) escaped[k] = escapeHtml(v);
  return renderPreview(template, escaped);
}

function parseThresholds(input: string): number[] {
  return input
    .split(",")
    .map((s) => parseInt(s.trim(), 10))
    .filter((n) => Number.isInteger(n) && n > 0 && n <= 3650);
}

export default function GavekortPaminnelser() {
  const { t } = useTranslation();
  const settingsQ = useGiftCardReminderSettings();
  const saveMut = useSaveGiftCardReminderSettings();
  const resetMut = useResetGiftCardReminderSettings();

  const [thresholdsInput, setThresholdsInput] = useState<string>("");
  const [subject, setSubject] = useState<string>("");
  const [bodyHtml, setBodyHtml] = useState<string>("");
  const [bodyText, setBodyText] = useState<string>("");
  const [previewDays, setPreviewDays] = useState<string>("7");
  const [error, setError] = useState<string | null>(null);

  // Sync skjemaet med data ved første lasting / refetch.
  useEffect(() => {
    const eff = settingsQ.data?.effective;
    if (!eff) return;
    setThresholdsInput(eff.thresholdsDays.join(", "));
    setSubject(eff.subjectTemplate);
    setBodyHtml(eff.bodyHtmlTemplate);
    setBodyText(eff.bodyTextTemplate);
  }, [settingsQ.data?.effective?.frontId, settingsQ.dataUpdatedAt]);

  const thresholds = useMemo(() => parseThresholds(thresholdsInput), [thresholdsInput]);
  const isOverridden = !!settingsQ.data?.row;
  const variables = settingsQ.data?.variables ?? [
    "kortKode", "saldo", "utløpsdato", "dagerIgjen", "mottakerNavn",
  ];

  const previewVars: Record<string, string> = {
    ...PREVIEW_VARS,
    dagerIgjen: previewDays || "7",
  };

  const onSave = () => {
    setError(null);
    if (thresholds.length === 0) {
      setError("Du må angi minst én terskel (positive heltall, kommaseparert).");
      return;
    }
    if (!subject.trim()) {
      setError("Emnefelt kan ikke være tomt.");
      return;
    }
    if (!bodyHtml.trim() || !bodyText.trim()) {
      setError("Både HTML-versjon og tekst-versjon må være utfylt.");
      return;
    }
    saveMut.mutate({
      thresholdsDays: thresholds,
      subjectTemplate: subject,
      bodyHtmlTemplate: bodyHtml,
      bodyTextTemplate: bodyText,
    });
  };

  const onReset = () => {
    if (!confirm("Tilbakestille til standard-konfigurasjon? Front-overstyringen blir slettet.")) return;
    resetMut.mutate();
  };

  return (
    <NerveShell
      brand="Nettbutikk"
      productName="Nettbutikk"
      pageCrumbs={["Nettbutikk", "Rabatter & gavekort", "Påminnelser"]}
      pageTitle={"Gavekort-påminnelser"}
      pageSubtitle={"Eier-styrt tekst og terskler for utløps-varsler per front"}
      nav={nav}
      accent={accent}
      activeHub="nettbutikk"
    >
      <HubTabs activeId="gavekort-paminnelser" tabs={RABATT_HUB_TABS} />

      <div className="px-6 py-6 space-y-6" data-testid="page-gavekort-paminnelser">
        <Card
          title="Status"
          subtitle={isOverridden
            ? "Denne fronten har en egen overstyring — endringer her er kun for denne fronten."
            : "Bruker standard-konfigurasjon (30 og 7 dager). Lagre for å aktivere overstyring."}
        >
          <div className="flex items-center gap-3 text-[12px]">
            <span
              className={`px-2 py-0.5 rounded ${isOverridden ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-700"}`}
              data-testid="status-override"
            >
              {isOverridden ? "Front-overstyring aktiv" : "Standard"}
            </span>
            {isOverridden && (
              <button
                onClick={onReset}
                disabled={resetMut.isPending}
                className="text-rose-700 hover:underline disabled:opacity-50"
                data-testid="button-reset-settings"
              >
                {resetMut.isPending ? "Tilbakestiller…" : "Tilbakestill til standard"}
              </button>
            )}
          </div>
        </Card>

        <Card
          title="Terskler"
          subtitle={"Antall dager før utløp som skal trigge en påminnelse. Skriv som kommaseparert liste, f.eks. «30, 7, 1»."}
        >
          <input
            type="text"
            value={thresholdsInput}
            onChange={(e) => setThresholdsInput(e.target.value)}
            className="w-full text-sm border border-slate-300 rounded px-3 py-2"
            placeholder="30, 7"
            data-testid="input-thresholds"
          />
          <div className="mt-2 text-[11px] text-slate-500" data-testid="text-thresholds-parsed">
            {thresholds.length === 0
              ? "Ingen gyldige terskler — påminnelser vil ikke sendes for denne fronten."
              : t("gavekortPaminnelser.aktiveThresholdssortabbajoDagerFoerUtloep", { thresholdssortabbajo: thresholds.sort((a, b) => b - a).join(", ") })}
          </div>
        </Card>

        <Card
          title="Variabler du kan bruke"
          subtitle={"Plassholdere i emnefelt og brødtekst byttes ut ved utsending."}
        >
          <div className="flex flex-wrap gap-2 text-[11px]">
            {variables.map((v) => (
              <code
                key={v}
                className="px-2 py-1 bg-slate-100 border border-slate-200 rounded font-mono"
                data-testid={`chip-variable-${v}`}
              >
                {`{${v}}`}
              </code>
            ))}
          </div>
        </Card>

        <Card title="Emne">
          <input
            type="text"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            className="w-full text-sm border border-slate-300 rounded px-3 py-2"
            data-testid="input-subject"
          />
          <div className="mt-2 text-[11px] text-slate-500">
            Forhåndsvisning: <span className="text-slate-800" data-testid="text-subject-preview">{renderPreview(subject, previewVars)}</span>
          </div>
        </Card>

        <Card
          title={"Brødtekst — HTML"}
          subtitle={"Vises i e-poster med HTML-støtte. Bruk variabler i klammeparenteser."}
        >
          <textarea
            value={bodyHtml}
            onChange={(e) => setBodyHtml(e.target.value)}
            rows={12}
            className="w-full text-[12px] font-mono border border-slate-300 rounded px-3 py-2"
            data-testid="textarea-body-html"
          />
        </Card>

        <Card
          title={"Brødtekst — ren tekst"}
          subtitle={"Brukes som fallback i klienter uten HTML-støtte."}
        >
          <textarea
            value={bodyText}
            onChange={(e) => setBodyText(e.target.value)}
            rows={6}
            className="w-full text-[12px] font-mono border border-slate-300 rounded px-3 py-2"
            data-testid="textarea-body-text"
          />
        </Card>

        <Card
          title={"Forhåndsvisning"}
          subtitle={"Live-rendering av template med eksempel-data. Endre dagerIgjen for å se ulike scenarier."}
        >
          <label className="text-[11px] text-slate-600 flex items-center gap-2 mb-3">
            dagerIgjen:
            <input
              type="number"
              min={1}
              value={previewDays}
              onChange={(e) => setPreviewDays(e.target.value)}
              className="w-20 text-[12px] border border-slate-300 rounded px-2 py-1"
              data-testid="input-preview-days"
            />
          </label>
          <div className="border border-slate-200 rounded overflow-hidden">
            <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 text-[11px] text-slate-500">
              Emne: <span className="text-slate-800 font-medium" data-testid="text-preview-subject">{renderPreview(subject, previewVars)}</span>
            </div>
            {/* Sandboxet iframe — admin-mal kan inneholde fri HTML, men
                sandbox="" (ingen tillatelser) hindrer at <script> eller
                event-handlere kjører i admin-konteksten. Variabel-verdier
                escapes via renderPreviewHtml før de settes inn. */}
            <iframe
              title={"forhåndsvisning av e-post"}
              sandbox=""
              srcDoc={`<!doctype html><meta charset="utf-8"><base target="_blank"><body style="margin:0;padding:12px;font:13px system-ui,sans-serif;background:#fff;color:#0f172a">${renderPreviewHtml(bodyHtml, previewVars)}</body>`}
              className="w-full h-72 bg-white"
              data-testid="preview-html"
            />
          </div>
          <details className="mt-3">
            <summary className="text-[11px] text-slate-500 cursor-pointer">Vis tekst-versjon</summary>
            <pre className="mt-2 p-3 bg-slate-50 border border-slate-200 rounded text-[11px] whitespace-pre-wrap" data-testid="preview-text">
              {renderPreview(bodyText, previewVars)}
            </pre>
          </details>
        </Card>

        {error && (
          <div className="text-[12px] text-rose-700 bg-rose-50 border border-rose-200 rounded px-3 py-2" data-testid="text-error">
            {error}
          </div>
        )}
        {saveMut.isError && (
          <div className="text-[12px] text-rose-700 bg-rose-50 border border-rose-200 rounded px-3 py-2" data-testid="text-save-error">
            Lagring feilet: {saveMut.error.message}
          </div>
        )}
        {saveMut.isSuccess && (
          <div className="text-[12px] text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-3 py-2" data-testid="text-save-success">
            Lagret. Endringene tar effekt ved neste utsendings-pass.
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button
            onClick={onSave}
            disabled={saveMut.isPending || settingsQ.isLoading}
            className={`text-sm ${accent.bg} text-white rounded-md px-4 py-2 disabled:opacity-50`}
            data-testid="button-save-settings"
          >
            {saveMut.isPending ? "Lagrer…" : isOverridden ? "Lagre endringer" : "Aktiver overstyring"}
          </button>
        </div>
      </div>
    </NerveShell>
  );
}
