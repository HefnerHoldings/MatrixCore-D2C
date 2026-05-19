// Task #882 — "Språk-tekster" under Innhold-huben.
//
// Lar admin redigere alle storefront-strenger per (front, locale, key)
// uten å gå via koden. Viser hele DEFAULT_I18N_STRINGS-katalogen som
// rader; tomme felt arves fra default-katalogen (samme oppførsel som i
// dag — DEFAULT brukes som fallback i /api/storefront/v1/i18n).
//
// Backend-endepunkter brukes uendret (alle finnes fra Task #821):
//   GET    /api/admin/i18n/fronts/:frontId/strings?locale=...
//   PUT    /api/admin/i18n/fronts/:frontId/strings   (upsert én rad)
//   DELETE /api/admin/i18n/strings/:id
//   GET    /api/admin/fronts                          (front-listen)
//
// Scope-velger:
//   * "Kun denne fronten" — overstyrer for valgt front. Storefronten
//     leser front-rad først, deretter global, deretter DEFAULT.
//   * "Global fallback" — krever superadmin uten egen frontId. Brukes
//     når en endring skal gjelde alle fronter.
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, NerveShell, Card, innholdNav } from "../shared/_shell";
import { LoadingPanel, ErrorBanner, describeError } from "../shared/_states";
import { fetchJson } from "@/hooks/useAdminApi";
import { useAdminMe } from "@/hooks/useAdminMe";
import { apiRequest } from "@/lib/queryClient";
import { DEFAULT_I18N_STRINGS, SUPPORTED_LOCALES, type SupportedLocale } from "@shared/schema";

import { useTranslation } from "react-i18next";
// ---- CSV-hjelpere (Task #927) ------------------------------------------
// Minimal RFC 4180-encoder/parser. Vi bruker ikke et bibliotek for å
// holde bundlestørrelsen nede — formatet er kjent og smalt (4 kolonner).
function csvEscape(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return '"' + value.replace(/"/g, '""') + '"';
  }
  return value;
}

function buildCsv(rows: string[][]): string {
  return rows.map((r) => r.map(csvEscape).join(",")).join("\r\n");
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let cur: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') inQuotes = true;
      else if (ch === ",") { cur.push(field); field = ""; }
      else if (ch === "\r") { /* skip, handled by \n */ }
      else if (ch === "\n") { cur.push(field); rows.push(cur); cur = []; field = ""; }
      else field += ch;
    }
  }
  if (field !== "" || cur.length > 0) {
    cur.push(field);
    rows.push(cur);
  }
  return rows;
}

const accent = ACCENTS.violet;

interface FrontLite { id: string; slug: string; name: string; isDefault: boolean }
interface I18nRow {
  id: string;
  frontId: string | null;
  locale: string;
  key: string;
  value: string;
  updatedAt: string;
}
interface FrontLocaleConfigLite {
  defaultLocale?: SupportedLocale;
  supportedLocales?: SupportedLocale[];
}

export default function Sprak() {
  const [selectedFrontId, setSelectedFrontId] = useState<string>("");
  const [scope, setScope] = useState<"front" | "global">("front");
  const [locale, setLocale] = useState<SupportedLocale>("nb-NO");

  const { user } = useAdminMe();
  // Global fallback krever superadmin uten egen frontId (samme regel som
  // server-siden i registerI18nRoutes). Skjul UI-knappen ellers — backend
  // håndhever fortsatt 403 hvis noen prøver å gjette URL-en.
  const canEditGlobal = user?.role === "superadmin" && !user?.frontId;

  const frontsQuery = useQuery({
    queryKey: ["/api/admin/fronts"],
    queryFn: () => fetchJson<FrontLite[]>("/api/admin/fronts"),
  });
  const fronts = frontsQuery.data ?? [];
  const activeFrontId =
    selectedFrontId || fronts.find((f) => f.isDefault)?.id || fronts[0]?.id || "";
  const targetId = scope === "global" ? "global" : activeFrontId;

  // Kilde-locale for AI-oversettelse leses fra fronten sin
  // locale-config (defaultLocale). Hvis valgt locale ER default,
  // faller vi tilbake til en-GB → en-GB byttes ikke (begge vil ikke
  // matche, så AI-en får alltid en annen kilde enn målet). Bruker
  // hardkodet nb-NO for global-scope siden det ikke finnes egen
  // config-rad der.
  const localeConfigQuery = useQuery({
    queryKey: ["/api/admin/i18n/fronts", targetId, "config"],
    queryFn: () =>
      fetchJson<FrontLocaleConfigLite>(
        `/api/admin/i18n/fronts/${targetId}/config`,
      ),
    enabled: !!targetId && scope === "front",
  });
  const defaultLocale: SupportedLocale =
    localeConfigQuery.data?.defaultLocale ?? "nb-NO";
  const sourceLocale: SupportedLocale =
    locale === defaultLocale
      ? (defaultLocale === "en-GB" ? "nb-NO" : "en-GB")
      : defaultLocale;

  return (
    <NerveShell
      brand="MatrixCORE"
      productName="Innhold"
      pageCrumbs={["Innhold", "Språk-tekster"]}
      pageTitle={"Språk-tekster"}
      pageSubtitle={"Rediger alle storefront-strenger per språk. Tomme felt arves fra default-katalogen."}
      nav={innholdNav("sprak")}
      accent={accent}
      activeHub="innhold"
    >
      <div className="grid grid-cols-12 gap-4">
        <Card title={"Velg front"} className="col-span-3">
          {frontsQuery.isLoading ? (
            <LoadingPanel />
          ) : frontsQuery.error ? (
            <ErrorBanner detail={describeError(frontsQuery.error)} />
          ) : (
            <ul className="space-y-1" data-testid="list-fronts">
              {fronts.map((f) => (
                <li key={f.id}>
                  <button
                    type="button"
                    data-testid={`button-select-front-${f.id}`}
                    onClick={() => {
                      setSelectedFrontId(f.id);
                      setScope("front");
                    }}
                    className={`w-full text-left px-3 py-2 rounded ${
                      activeFrontId === f.id && scope === "front"
                        ? "bg-violet-900/40 text-violet-100"
                        : "hover:bg-zinc-800/40 text-zinc-300"
                    }`}
                  >
                    <div className="text-sm font-medium">{f.name}</div>
                    <div className="text-xs opacity-60">
                      {f.slug}
                      {f.isDefault ? " · default" : ""}
                    </div>
                  </button>
                </li>
              ))}
              {canEditGlobal && (
                <li>
                  <button
                    type="button"
                    data-testid="button-select-global"
                    onClick={() => setScope("global")}
                    className={`w-full text-left px-3 py-2 rounded mt-2 border-t border-zinc-800 pt-3 ${
                      scope === "global"
                        ? "bg-violet-900/40 text-violet-100"
                        : "hover:bg-zinc-800/40 text-zinc-300"
                    }`}
                  >
                    <div className="text-sm font-medium">Global fallback</div>
                    <div className="text-xs opacity-60">Gjelder alle fronter (kun super-admin)</div>
                  </button>
                </li>
              )}
            </ul>
          )}
        </Card>

        <div className="col-span-9 space-y-4">
          <Card title={"Språk"}>
            <div className="flex items-center gap-3 text-sm">
              <label className="text-xs text-zinc-400">Locale</label>
              <select
                data-testid="select-locale"
                value={locale}
                onChange={(e) => setLocale(e.target.value as SupportedLocale)}
                className="bg-zinc-900 border border-zinc-700 rounded px-2 py-1"
              >
                {SUPPORTED_LOCALES.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
              <span className="text-xs text-zinc-500">
                {scope === "global"
                  ? "Endringer her gjelder alle fronter."
                  : "Endringer her gjelder kun valgt front."}
              </span>
            </div>
          </Card>

          {targetId && (
            <StringsEditor
              targetId={targetId}
              locale={locale}
              sourceLocale={sourceLocale}
              scope={scope}
            />
          )}
        </div>
      </div>
    </NerveShell>
  );
}

// Task #927 — Diff-preview før import. Viser hva som blir lagt til,
// endret eller slettet, og gir bruker mulighet til å avbryte før vi
// faktisk skriver til serveren.
function ImportDiffPreview({
  diff,
  isPending,
  error,
  onCancel,
  onConfirm,
}: {
  diff: {
    added: Array<{ locale: string; key: string; value: string }>;
    changed: Array<{ locale: string; key: string; from: string; to: string }>;
    deleted: Array<{ locale: string; key: string; from: string }>;
    unchanged: number;
    invalid: Array<{ row: number; reason: string }>;
  };
  isPending: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { t } = useTranslation();
  const totalChanges = diff.added.length + diff.changed.length + diff.deleted.length;
  return (
    <div
      className="mb-3 border border-violet-700/50 rounded bg-zinc-900/60 p-3"
      data-testid="panel-import-preview"
    >
      <div className="flex items-center justify-between mb-2">
        <div className="text-sm font-medium text-violet-200">{"CSV-importforhåndsvisning"}</div>
        <div className="text-xs text-zinc-400">
          <span data-testid="text-diff-added">+{diff.added.length} ny</span>
          <span className="mx-2">·</span>
          <span data-testid="text-diff-changed">~{diff.changed.length} endret</span>
          <span className="mx-2">·</span>
          <span data-testid="text-diff-deleted">−{diff.deleted.length} fjernet</span>
          <span className="mx-2">·</span>
          <span data-testid="text-diff-unchanged">{diff.unchanged} uendret</span>
          {diff.invalid.length > 0 && (
            <>
              <span className="mx-2">·</span>
              <span className="text-red-300" data-testid="text-diff-invalid">
                {diff.invalid.length} ugyldig
              </span>
            </>
          )}
        </div>
      </div>

      {diff.invalid.length > 0 && (
        <div className="text-xs text-red-300 mb-2 max-h-24 overflow-y-auto">
          {diff.invalid.slice(0, 20).map((iv, i) => (
            <div key={i}>Rad {iv.row}: {iv.reason}</div>
          ))}
          {diff.invalid.length > 20 && <div>… og {diff.invalid.length - 20} flere</div>}
        </div>
      )}

      <div className="grid grid-cols-3 gap-2 text-xs max-h-64 overflow-y-auto">
        <DiffColumn title="Nye overstyringer" tone="text-emerald-300" rows={diff.added.map((r) => ({
          head: `${r.locale} · ${r.key}`, body: r.value,
        }))} testId="list-diff-added" />
        <DiffColumn title="Endrede" tone="text-amber-300" rows={diff.changed.map((r) => ({
          head: `${r.locale} · ${r.key}`, body: `${r.from}\n→ ${r.to}`,
        }))} testId="list-diff-changed" />
        <DiffColumn title={"Slettet (faller tilbake til default)"} tone="text-red-300" rows={diff.deleted.map((r) => ({
          head: `${r.locale} · ${r.key}`, body: r.from,
        }))} testId="list-diff-deleted" />
      </div>

      {error && (
        <div className="mt-2"><ErrorBanner detail={error} /></div>
      )}

      <div className="flex justify-end gap-2 mt-3">
        <button
          type="button"
          data-testid="button-import-cancel"
          onClick={onCancel}
          disabled={isPending}
          className="px-3 py-1 text-xs text-zinc-300 hover:text-white"
        >
          {"Avbryt"}
        </button>
        <button
          type="button"
          data-testid="button-import-confirm"
          onClick={onConfirm}
          disabled={isPending || totalChanges === 0}
          className="px-3 py-1 bg-violet-700 hover:bg-violet-600 rounded text-xs disabled:opacity-40"
        >
          {isPending ? "Importerer …" : totalChanges === 0 ? "Ingen endringer" : t("sprak.bekreftEndringer", { totalChanges: totalChanges })}
        </button>
      </div>
    </div>
  );
}

function DiffColumn({
  title, tone, rows, testId,
}: {
  title: string; tone: string; rows: Array<{ head: string; body: string }>; testId: string;
}) {
  return (
    <div data-testid={testId}>
      <div className={`font-medium mb-1 ${tone}`}>{title} ({rows.length})</div>
      <div className="space-y-1">
        {rows.slice(0, 50).map((r, i) => (
          <div key={i} className="border border-zinc-800 rounded p-1">
            <div className="font-mono text-[10px] text-zinc-400">{r.head}</div>
            <div className="whitespace-pre-wrap text-zinc-200 break-words">{r.body}</div>
          </div>
        ))}
        {rows.length > 50 && (
          <div className="text-zinc-500">… og {rows.length - 50} flere</div>
        )}
        {rows.length === 0 && <div className="text-zinc-600 italic">Ingen</div>}
      </div>
    </div>
  );
}

function StringsEditor({
  targetId,
  locale,
  sourceLocale,
  scope,
}: {
  targetId: string;
  locale: SupportedLocale;
  sourceLocale: SupportedLocale;
  scope: "front" | "global";
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();

  const stringsQuery = useQuery({
    queryKey: ["/api/admin/i18n/fronts", targetId, "strings", locale],
    queryFn: () =>
      fetchJson<I18nRow[]>(
        `/api/admin/i18n/fronts/${targetId}/strings?locale=${locale}`,
      ),
  });

  // key -> existing override row (if any)
  const overrides = useMemo(() => {
    const map = new Map<string, I18nRow>();
    for (const r of stringsQuery.data ?? []) map.set(r.key, r);
    return map;
  }, [stringsQuery.data]);

  // Default-katalog for valgt locale (alle nøkler skal vises som rader).
  const defaults = DEFAULT_I18N_STRINGS[locale] ?? DEFAULT_I18N_STRINGS["nb-NO"];
  const allKeys = useMemo(() => {
    // Inkluder også custom keys som finnes som overrides men ikke i defaults
    // (kan ha blitt lagt inn fra et annet sted), så de er synlige/redigerbare.
    const set = new Set<string>(Object.keys(defaults));
    for (const r of stringsQuery.data ?? []) set.add(r.key);
    return Array.from(set).sort();
  }, [defaults, stringsQuery.data]);

  // Lokal draft per key (ulagrede endringer).
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [suggestingKey, setSuggestingKey] = useState<string | null>(null);
  const [bulkSuggesting, setBulkSuggesting] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");

  // Task #1440 — siste AI-kall (kvittering) + månedstotal fra audit-logg.
  const [lastCall, setLastCall] = useState<null | {
    inputTokens: number;
    outputTokens: number;
    provider?: string;
    items: number;
  }>(null);
  const usageQuery = useQuery({
    queryKey: ["/api/admin/i18n/translate-usage", targetId],
    queryFn: () =>
      fetchJson<{
        period: string;
        callCount: number;
        rowCount: number;
        inputTokens: number;
        outputTokens: number;
        totalTokens: number;
        unitOrePer1000Tokens: number;
        estimatedCostNok: number;
      }>(`/api/admin/i18n/translate-usage/${targetId}`),
    enabled: !!targetId,
  });

  // Task #927 — CSV import/export state.
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importPreview, setImportPreview] = useState<null | {
    rows: Array<{ locale: string; key: string; value: string }>;
    diff: {
      added: Array<{ locale: string; key: string; value: string }>;
      changed: Array<{ locale: string; key: string; from: string; to: string }>;
      deleted: Array<{ locale: string; key: string; from: string }>;
      unchanged: number;
      invalid: Array<{ row: number; reason: string }>;
    };
  }>(null);
  const [importError, setImportError] = useState<string | null>(null);

  // Kilde-katalog for AI-oversettelse — brukes som kontekst når admin
  // ber om "Foreslå". Vi sender alltid kilde-tekst (ikke bare nøkkel)
  // slik at AI-en har noe konkret å oversette fra.
  const sourceDefaults = DEFAULT_I18N_STRINGS[sourceLocale] ?? DEFAULT_I18N_STRINGS["nb-NO"];

  // Nullstill ulagrede endringer når brukeren bytter locale eller front —
  // ellers kunne en draft skrevet inn for nb-NO bli lagret mot sv-SE eller
  // mot en annen front. Code review (Task #882) flagget dette som UX-/data-
  // integritetsrisiko.
  useEffect(() => {
    setDrafts({});
    setSavingKey(null);
    setSuggestingKey(null);
    setBulkSuggesting(false);
    setAiError(null);
    setLastCall(null);
  }, [locale, targetId]);

  async function callTranslate(items: Array<{ key: string; sourceText: string }>) {
    const res = await apiRequest("POST", "/api/admin/i18n/translate", {
      frontId: targetId,
      sourceLocale,
      targetLocale: locale,
      items,
    });
    const data = (await res.json()) as {
      translations: Array<{ key: string; value: string }>;
      provider?: string;
      inputTokens?: number;
      outputTokens?: number;
    };
    // Task #1440 — fang opp tokens + provider for kvitteringen, og
    // refresh månedstotalen så admin ser bruken umiddelbart.
    setLastCall({
      inputTokens: data.inputTokens ?? 0,
      outputTokens: data.outputTokens ?? 0,
      provider: data.provider,
      items: items.length,
    });
    qc.invalidateQueries({ queryKey: ["/api/admin/i18n/translate-usage", targetId] });
    return data;
  }

  async function suggestOne(key: string) {
    setAiError(null);
    const sourceText = sourceDefaults[key] ?? defaults[key] ?? "";
    if (!sourceText) {
      setAiError( t("sprak.ingenKildeTekstForKey", { key: key, sourceLocale: sourceLocale }));
      return;
    }
    setSuggestingKey(key);
    try {
      const data = await callTranslate([{ key, sourceText }]);
      const value = data.translations[0]?.value ?? "";
      if (value) setDrafts((d) => ({ ...d, [key]: value }));
      else setAiError("AI returnerte tomt forslag.");
    } catch (err) {
      setAiError(describeError(err));
    } finally {
      setSuggestingKey(null);
    }
  }

  async function suggestAllEmpty(keysOnScreen: string[]) {
    setAiError(null);
    const empties: Array<{ key: string; sourceText: string }> = [];
    for (const key of keysOnScreen) {
      const existing = overrides.get(key);
      const draft = drafts[key];
      const current = draft !== undefined ? draft : existing?.value ?? "";
      if (!current.trim()) {
        const src = sourceDefaults[key] ?? defaults[key] ?? "";
        if (src) empties.push({ key, sourceText: src });
      }
    }
    if (empties.length === 0) {
      setAiError("Ingen tomme felt å foreslå for.");
      return;
    }
    setBulkSuggesting(true);
    // Del opp i chunks så vi ikke sprenger maxTokens på AI-kallet.
    const CHUNK = 20;
    try {
      for (let i = 0; i < empties.length; i += CHUNK) {
        const chunk = empties.slice(i, i + CHUNK);
        const data = await callTranslate(chunk);
        const map = new Map(data.translations.map((t) => [t.key, t.value]));
        setDrafts((d) => {
          const next = { ...d };
          for (const it of chunk) {
            const v = map.get(it.key);
            if (v) next[it.key] = v;
          }
          return next;
        });
      }
    } catch (err) {
      setAiError(describeError(err));
    } finally {
      setBulkSuggesting(false);
    }
  }

  const upsert = useMutation({
    mutationFn: async ({ key, value }: { key: string; value: string }) => {
      const res = await apiRequest(
        "PUT",
        `/api/admin/i18n/fronts/${targetId}/strings`,
        { key, value, locale },
      );
      return res.json();
    },
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({
        queryKey: ["/api/admin/i18n/fronts", targetId, "strings", locale],
      });
      setDrafts((d) => {
        const { [vars.key]: _, ...rest } = d;
        return rest;
      });
      setSavingKey(null);
    },
    onError: () => setSavingKey(null),
  });

  // Task #927 — last alle (locale, key) for valgt scope (på tvers av
  // locales) for CSV-eksport og import-baseline. Bruker eget endepunkt
  // for å unngå 5x runder mot per-locale-listen.
  const allStringsQuery = useQuery({
    queryKey: ["/api/admin/i18n/fronts", targetId, "strings", "all"],
    queryFn: () =>
      fetchJson<I18nRow[]>(`/api/admin/i18n/fronts/${targetId}/strings/all`),
  });

  const bulkImport = useMutation({
    mutationFn: async (rows: Array<{ locale: string; key: string; value: string }>) => {
      const res = await apiRequest(
        "POST",
        `/api/admin/i18n/fronts/${targetId}/strings/bulk`,
        { rows },
      );
      return res.json() as Promise<{ upserted: number; deleted: number; skipped: number }>;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/i18n/fronts", targetId] });
      setImportPreview(null);
      setImportError(null);
    },
  });

  function handleExportCsv() {
    const rows = allStringsQuery.data ?? [];
    // Bygg map (locale|key) -> override.
    const overrideMap = new Map<string, string>();
    for (const r of rows) overrideMap.set(`${r.locale}|${r.key}`, r.value);
    // Samlede nøkler = union av DEFAULT-katalogen og eksisterende
    // overrides (custom keys skal være med).
    const keySet = new Set<string>();
    for (const loc of SUPPORTED_LOCALES) {
      for (const k of Object.keys(DEFAULT_I18N_STRINGS[loc] ?? {})) keySet.add(k);
    }
    for (const r of rows) keySet.add(r.key);
    const keys = Array.from(keySet).sort();
    const header = ["key", "locale", "default", "override"];
    const out: string[][] = [header];
    for (const k of keys) {
      for (const loc of SUPPORTED_LOCALES) {
        const def = (DEFAULT_I18N_STRINGS[loc] ?? {})[k] ?? "";
        const override = overrideMap.get(`${loc}|${k}`) ?? "";
        out.push([k, loc, def, override]);
      }
    }
    const csv = "\uFEFF" + buildCsv(out); // BOM for Excel-kompatibilitet
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `i18n-${scope === "global" ? "global" : targetId}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function handleFilePicked(file: File) {
    setImportError(null);
    const reader = new FileReader();
    reader.onload = () => {
      try {
        let text = String(reader.result ?? "");
        if (text.charCodeAt(0) === 0xfeff) text = text.slice(1); // strip BOM
        const parsed = parseCsv(text).filter((r) => r.length > 0 && !(r.length === 1 && r[0] === ""));
        if (parsed.length === 0) {
          setImportError("CSV-en er tom.");
          return;
        }
        const header = parsed[0].map((h) => h.trim().toLowerCase());
        const idxKey = header.indexOf("key");
        const idxLocale = header.indexOf("locale");
        const idxOverride = header.indexOf("override");
        if (idxKey < 0 || idxLocale < 0 || idxOverride < 0) {
          setImportError("Mangler påkrevde kolonner: key, locale, override.");
          return;
        }
        const supported = new Set<string>(SUPPORTED_LOCALES);
        const overrideRows = (allStringsQuery.data ?? []);
        const overrideMap = new Map<string, string>();
        for (const r of overrideRows) overrideMap.set(`${r.locale}|${r.key}`, r.value);

        const validRows: Array<{ locale: string; key: string; value: string }> = [];
        const invalid: Array<{ row: number; reason: string }> = [];
        for (let i = 1; i < parsed.length; i++) {
          const cells = parsed[i];
          const key = (cells[idxKey] ?? "").trim();
          const locale = (cells[idxLocale] ?? "").trim();
          const value = cells[idxOverride] ?? "";
          if (!key) { invalid.push({ row: i + 1, reason: "Tom 'key'" }); continue; }
          if (!supported.has(locale)) { invalid.push({ row: i + 1, reason: `Ukjent locale '${locale}'` }); continue; }
          if (value.length > 2000) { invalid.push({ row: i + 1, reason: "Verdi > 2000 tegn" }); continue; }
          validRows.push({ key, locale, value });
        }

        const added: Array<{ locale: string; key: string; value: string }> = [];
        const changed: Array<{ locale: string; key: string; from: string; to: string }> = [];
        const deleted: Array<{ locale: string; key: string; from: string }> = [];
        let unchanged = 0;
        for (const r of validRows) {
          const existing = overrideMap.get(`${r.locale}|${r.key}`);
          const trimmed = r.value.trim();
          if (trimmed === "") {
            if (existing != null) deleted.push({ locale: r.locale, key: r.key, from: existing });
            else unchanged += 1;
          } else if (existing == null) {
            added.push({ locale: r.locale, key: r.key, value: trimmed });
          } else if (existing !== trimmed) {
            changed.push({ locale: r.locale, key: r.key, from: existing, to: trimmed });
          } else {
            unchanged += 1;
          }
        }
        setImportPreview({
          rows: validRows,
          diff: { added, changed, deleted, unchanged, invalid },
        });
      } catch (err) {
        setImportError(err instanceof Error ? err.message : String(err));
      }
    };
    reader.onerror = () => setImportError("Klarte ikke å lese filen.");
    reader.readAsText(file, "utf-8");
  }

  const remove = useMutation({
    mutationFn: async (id: string) =>
      apiRequest("DELETE", `/api/admin/i18n/strings/${id}`, {}),
    onSuccess: () => {
      qc.invalidateQueries({
        queryKey: ["/api/admin/i18n/fronts", targetId, "strings", locale],
      });
      setSavingKey(null);
    },
    onError: () => setSavingKey(null),
  });

  if (stringsQuery.isLoading) return <LoadingPanel />;
  if (stringsQuery.error)
    return <ErrorBanner detail={describeError(stringsQuery.error)} />;

  const filtered = filter
    ? allKeys.filter(
        (k) =>
          k.toLowerCase().includes(filter.toLowerCase()) ||
          (defaults[k] ?? "").toLowerCase().includes(filter.toLowerCase()),
      )
    : allKeys;

  function handleSave(key: string) {
    const draft = drafts[key];
    const existing = overrides.get(key);
    const trimmed = (draft ?? "").trim();
    setSavingKey(key);
    if (trimmed === "") {
      // Tom verdi → slett override-raden (faller tilbake til default).
      if (existing) {
        remove.mutate(existing.id);
      } else {
        // Ingen rad å slette — bare nullstill draft.
        setDrafts((d) => {
          const { [key]: _, ...rest } = d;
          return rest;
        });
        setSavingKey(null);
      }
      return;
    }
    upsert.mutate({ key, value: draft });
  }

  const usage = usageQuery.data;
  // Bruk UTC-formatter slik at perioden "2026-05" alltid vises som "mai 2026"
  // også i negative tidssoner (ellers ville new Date("YYYY-MM-01Z") ha gått
  // én måned tilbake lokalt).
  const monthLabel = usage?.period
    ? new Date(`${usage.period}-01T00:00:00Z`).toLocaleDateString("nb-NO", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      })
    : "denne måneden";

  return (
    <Card
      title={`Tekster (${scope === "global" ? "Global fallback" : "Front"} · ${locale})`}
    >
      {/* Task #1440 — månedstotal for AI-oversettelser, hentet fra audit-loggen. */}
      <div
        className="mb-3 flex items-center justify-between gap-3 flex-wrap rounded border border-zinc-800 bg-zinc-900/50 px-3 py-2 text-xs"
        data-testid="panel-ai-usage"
      >
        <div className="text-zinc-400">
          AI-oversettelser i {monthLabel}:{" "}
          {usageQuery.isLoading ? (
            <span className="text-zinc-500">laster …</span>
          ) : usage ? (
            <>
              <span className="text-zinc-100 font-medium" data-testid="text-usage-tokens">
                {usage.totalTokens.toLocaleString("nb-NO")} tokens
              </span>{" "}
              <span className="text-zinc-500">
                ({usage.inputTokens.toLocaleString("nb-NO")} inn /{" "}
                {usage.outputTokens.toLocaleString("nb-NO")} ut)
              </span>{" "}
              ·{" "}
              <span data-testid="text-usage-calls">
                {usage.callCount.toLocaleString("nb-NO")} kall
              </span>
              {usage.unitOrePer1000Tokens > 0 && (
                <>
                  {" "}
                  ·{" "}
                  <span className="text-zinc-100" data-testid="text-usage-cost">
                    ~{usage.estimatedCostNok.toLocaleString("nb-NO", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}{" "}
                    kr
                  </span>{" "}
                  <span className="text-zinc-500">
                    ({(usage.unitOrePer1000Tokens / 100).toLocaleString("nb-NO", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })} kr per 1 000 tokens)
                  </span>
                </>
              )}
            </>
          ) : (
            <span className="text-zinc-500">ingen data</span>
          )}
        </div>
        {lastCall && (
          <div className="text-zinc-300" data-testid="text-last-ai-call">
            Sist forslag:{" "}
            <span className="text-zinc-100 font-medium">
              {(lastCall.inputTokens + lastCall.outputTokens).toLocaleString("nb-NO")} tokens
            </span>
            {lastCall.provider && <> · {lastCall.provider}</>}
            {lastCall.items > 1 && <> · {lastCall.items} {t("sprak.noekler")}</>}
          </div>
        )}
      </div>

      <div className="flex items-center gap-2 mb-3 flex-wrap">
        <input
          data-testid="input-filter"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder={"Filtrer på nøkkel eller default-tekst …"}
          className="flex-1 min-w-[200px] bg-zinc-900 border border-zinc-700 rounded px-2 py-1 text-sm"
        />
        <span className="text-xs text-zinc-500" data-testid="text-count">
          {filtered.length} / {allKeys.length} {t("sprak.noekler")}
        </span>
        <button
          type="button"
          data-testid="button-export-csv"
          onClick={handleExportCsv}
          disabled={allStringsQuery.isLoading}
          className="px-3 py-1 bg-zinc-800 hover:bg-zinc-700 rounded text-xs disabled:opacity-40"
          title={"Last ned alle nøkler × locales som CSV"}
        >
          Eksporter CSV
        </button>
        <button
          type="button"
          data-testid="button-import-csv"
          onClick={() => fileInputRef.current?.click()}
          className="px-3 py-1 bg-zinc-800 hover:bg-zinc-700 rounded text-xs"
          title="Last opp CSV (samme format som eksport)"
        >
          Importer CSV
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".csv,text/csv"
          data-testid="input-file-csv"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) handleFilePicked(file);
            // tillat re-valg av samme fil
            e.target.value = "";
          }}
        />
        <button
          type="button"
          data-testid="button-suggest-all-empty"
          disabled={bulkSuggesting || suggestingKey !== null}
          onClick={() => suggestAllEmpty(allKeys)}
          title={t("sprak.brukerAiOversetteAlle", { sourceLocale: sourceLocale, locale: locale })}
          className="px-3 py-1 bg-violet-800/60 hover:bg-violet-700 rounded text-xs disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {bulkSuggesting ? "Foreslår …" : t("sprak.foreslaaAlleTomme", { sourceLocale: sourceLocale, locale: locale })}
        </button>
      </div>
      {aiError && (
        <div className="mb-3" data-testid="text-ai-error">
          <ErrorBanner detail={aiError} />
        </div>
      )}

      {importError && (
        <div className="mb-3" data-testid="banner-import-error">
          <ErrorBanner detail={importError} />
        </div>
      )}

      {importPreview && (
        <ImportDiffPreview
          diff={importPreview.diff}
          isPending={bulkImport.isPending}
          error={bulkImport.error ? describeError(bulkImport.error) : null}
          onCancel={() => { setImportPreview(null); setImportError(null); }}
          onConfirm={() => bulkImport.mutate(importPreview.rows)}
        />
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-sm" data-testid="table-strings">
          <thead className="text-xs text-zinc-400">
            <tr>
              <th className="text-left p-2 w-1/3">{"Nøkkel"}</th>
              <th className="text-left p-2 w-1/3">Default</th>
              <th className="text-left p-2 w-1/3">Verdi (overstyring)</th>
              <th className="p-2"></th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((key) => {
              const existing = overrides.get(key);
              const defaultValue = defaults[key] ?? "";
              const draftValue = drafts[key];
              const currentValue =
                draftValue !== undefined ? draftValue : existing?.value ?? "";
              const dirty = draftValue !== undefined && draftValue !== (existing?.value ?? "");
              const isSaving =
                savingKey === key && (upsert.isPending || remove.isPending);
              return (
                <tr
                  key={key}
                  className="border-t border-zinc-800 align-top"
                  data-testid={`row-string-${key}`}
                >
                  <td className="p-2 font-mono text-xs text-zinc-300">{key}</td>
                  <td className="p-2 text-xs text-zinc-500 whitespace-pre-wrap">
                    {defaultValue || <span className="italic">(ingen default)</span>}
                  </td>
                  <td className="p-2">
                    <textarea
                      data-testid={`input-value-${key}`}
                      value={currentValue}
                      onChange={(e) =>
                        setDrafts((d) => ({ ...d, [key]: e.target.value }))
                      }
                      placeholder={defaultValue || "(arver fra default når tom)"}
                      rows={1}
                      className={`w-full bg-zinc-900 border rounded px-2 py-1 text-sm font-mono resize-y ${
                        dirty ? "border-violet-500" : "border-zinc-700"
                      }`}
                    />
                    {existing ? (
                      <div className="text-[10px] text-zinc-500 mt-1">
                        Sist endret: {new Date(existing.updatedAt).toLocaleString("nb-NO")}
                      </div>
                    ) : null}
                  </td>
                  <td className="p-2 text-right whitespace-nowrap">
                    <button
                      type="button"
                      data-testid={`button-suggest-${key}`}
                      disabled={
                        bulkSuggesting ||
                        suggestingKey !== null ||
                        isSaving ||
                        !(sourceDefaults[key] ?? defaults[key])
                      }
                      onClick={() => suggestOne(key)}
                      title={t("sprak.foreslaaAi", { sourceLocale: sourceLocale })}
                      className="mr-2 px-2 py-1 text-xs text-violet-300 hover:text-violet-100 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      {suggestingKey === key ? "Foreslår …" : "Foreslå"}
                    </button>
                    <button
                      type="button"
                      data-testid={`button-save-${key}`}
                      disabled={!dirty || isSaving}
                      onClick={() => handleSave(key)}
                      className="px-3 py-1 bg-violet-700 hover:bg-violet-600 rounded text-xs disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      {isSaving ? "Lagrer …" : "Lagre"}
                    </button>
                    {existing && (
                      <button
                        type="button"
                        data-testid={`button-reset-${key}`}
                        disabled={isSaving}
                        onClick={() => {
                          setSavingKey(key);
                          remove.mutate(existing.id);
                          setDrafts((d) => {
                            const { [key]: _, ...rest } = d;
                            return rest;
                          });
                        }}
                        className="ml-2 px-2 py-1 text-xs text-zinc-400 hover:text-red-300"
                        title={"Slett overstyring og fall tilbake til default"}
                      >
                        Tilbakestill
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={4} className="p-4 text-center text-zinc-500">
                  {"Ingen nøkler matcher filteret."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {(upsert.error || remove.error) && (
        <div className="mt-3">
          <ErrorBanner detail={describeError(upsert.error || remove.error)} />
        </div>
      )}

      <p className="text-[11px] text-zinc-500 mt-3">
        Tomt felt = arver fra default-katalogen. Storefronten plukker opp endringer ved neste
        sidelaste.
      </p>
    </Card>
  );
}
