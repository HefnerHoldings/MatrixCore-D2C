// Task #2013 (SS-3) — Admin-fane for søke-synonymer + redirects.
// Mountes som egen tab i `Sokeanalyse.tsx`. Henter eksisterende rader,
// CRUD via `/api/admin/search/synonyms` og `/api/admin/search/redirects`,
// og en AI-knapp som foreslår nye grupper fra no-results-clustre.
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, ACCENTS } from "../shared/_shell";
import { fetchJson } from "@/hooks/useAdminApi";
import i18n from "@/i18n";

const accent = ACCENTS.blue;

interface MeFrontsResponse {
  activeFrontId: string | null;
  fronts: Array<{ id: string; slug: string; name: string }>;
}

interface SynonymRow {
  id: string;
  frontId: string | null;
  terms: string[];
  note: string | null;
  updatedAt: string;
}
interface RedirectRow {
  id: string;
  frontId: string | null;
  queryNorm: string;
  targetUrl: string;
  matchMode: "exact" | "prefix";
  note: string | null;
  updatedAt: string;
}
interface SuggestGroup { terms: string[]; reason: string }
interface SuggestResponse {
  groups: SuggestGroup[];
  noResultsCount: number;
  days: number;
}
interface SynonymPack {
  key: string;
  label: string;
  description: string;
  groupCount: number;
}
interface InstalledPack {
  packKey: string;
  locale: string;
  installedRules: number;
  installedAt: string;
}
interface InstallPackResult {
  installed: number;
  skipped: number;
  packKey: string;
}

const PACK_LOCALES: Array<{ value: string; label: string }> = [
  { value: "nb", label: "Norsk bokmål" },
  { value: "nn", label: "Norsk nynorsk" },
  { value: "en", label: "Engelsk" },
  { value: "sv", label: "Svensk" },
  { value: "da", label: "Dansk" },
];

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: "ukjent" }));
    throw new Error(err.error || `HTTP ${res.status}`);
  }
  return res.json();
}
async function deleteJson(url: string): Promise<void> {
  const res = await fetch(url, { method: "DELETE", credentials: "include" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}
async function patchJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "PATCH",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: "ukjent" }));
    throw new Error(err.error || `HTTP ${res.status}`);
  }
  return res.json();
}

const PAGE_SIZE = 20;

export default function SynonymsRedirectsTab() {
  const qc = useQueryClient();
  // Hent aktiv front fra session — front-scopet admin MÅ sende
  // frontId i GET, og alle write går mot egen front. Superadmin har
  // typisk ingen aktiv front-lås (activeFrontId === null) og kan velge
  // mellom egen-front og global via toggelen under.
  const meQ = useQuery<MeFrontsResponse>({
    queryKey: ["/api/admin/me/fronts"],
    queryFn: () => fetchJson<MeFrontsResponse>("/api/admin/me/fronts"),
    staleTime: 60_000,
  });
  // `activeFrontId` settes av site-switcher (POST /api/admin/me/active-
  // front). Front-låst admin har alltid sin egen frontId her; superadmin
  // har null hvis "global" er valgt, eller en frontId hvis de har byttet
  // til en spesifikk front i shell-en. Vi bruker den samme verdien både
  // for list og write — server-side guard sikrer at front-låst admin
  // uansett ikke kan skrive globalt.
  const activeFrontId = meQ.data?.activeFrontId ?? null;
  const effectiveFrontId: string | null = activeFrontId;
  const queryFrontId: string | null = activeFrontId;

  const synKey = ["/api/admin/search/synonyms", queryFrontId ?? "_global"];
  const redKey = ["/api/admin/search/redirects", queryFrontId ?? "_global"];
  const synUrl = `/api/admin/search/synonyms${queryFrontId ? `?frontId=${encodeURIComponent(queryFrontId)}` : ""}`;
  const redUrl = `/api/admin/search/redirects${queryFrontId ? `?frontId=${encodeURIComponent(queryFrontId)}` : ""}`;

  const synQ = useQuery<SynonymRow[]>({ queryKey: synKey, queryFn: () => fetchJson<SynonymRow[]>(synUrl) });
  const redQ = useQuery<RedirectRow[]>({ queryKey: redKey, queryFn: () => fetchJson<RedirectRow[]>(redUrl) });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: synKey });
    qc.invalidateQueries({ queryKey: redKey });
  };

  // --- Synonym-form ---
  const [synTermsRaw, setSynTermsRaw] = useState("");
  const [synNote, setSynNote] = useState("");
  const createSyn = useMutation({
    mutationFn: (input: { terms: string[]; note: string | null }) =>
      postJson<SynonymRow>("/api/admin/search/synonyms", { ...input, frontId: effectiveFrontId }),
    onSuccess: () => { setSynTermsRaw(""); setSynNote(""); invalidate(); },
  });
  const deleteSyn = useMutation({
    mutationFn: (id: string) => deleteJson(`/api/admin/search/synonyms/${encodeURIComponent(id)}`),
    onSuccess: invalidate,
  });
  const updateSyn = useMutation({
    mutationFn: (input: { id: string; terms?: string[]; note?: string | null }) =>
      patchJson<SynonymRow>(`/api/admin/search/synonyms/${encodeURIComponent(input.id)}`, {
        terms: input.terms,
        note: input.note,
      }),
    onSuccess: () => { setEditSynId(null); invalidate(); },
  });
  const [editSynId, setEditSynId] = useState<string | null>(null);
  const [editSynTerms, setEditSynTerms] = useState("");
  const [editSynNote, setEditSynNote] = useState("");
  const [synFilter, setSynFilter] = useState("");
  const [synPage, setSynPage] = useState(0);

  // --- Redirect-form ---
  const [redQuery, setRedQuery] = useState("");
  const [redUrlInput, setRedUrlInput] = useState("");
  const [redMode, setRedMode] = useState<"exact" | "prefix">("exact");
  const [redNote, setRedNote] = useState("");
  const createRed = useMutation({
    mutationFn: (input: { queryNorm: string; targetUrl: string; matchMode: "exact" | "prefix"; note: string | null }) =>
      postJson<RedirectRow>("/api/admin/search/redirects", { ...input, frontId: effectiveFrontId }),
    onSuccess: () => { setRedQuery(""); setRedUrlInput(""); setRedMode("exact"); setRedNote(""); invalidate(); },
  });
  const deleteRed = useMutation({
    mutationFn: (id: string) => deleteJson(`/api/admin/search/redirects/${encodeURIComponent(id)}`),
    onSuccess: invalidate,
  });
  const updateRed = useMutation({
    mutationFn: (input: { id: string; targetUrl?: string; matchMode?: "exact" | "prefix"; note?: string | null }) =>
      patchJson<RedirectRow>(`/api/admin/search/redirects/${encodeURIComponent(input.id)}`, {
        targetUrl: input.targetUrl,
        matchMode: input.matchMode,
        note: input.note,
      }),
    onSuccess: () => { setEditRedId(null); invalidate(); },
  });
  const [editRedId, setEditRedId] = useState<string | null>(null);
  const [editRedUrl, setEditRedUrl] = useState("");
  const [editRedMode, setEditRedMode] = useState<"exact" | "prefix">("exact");
  const [editRedNote, setEditRedNote] = useState("");
  const [redFilter, setRedFilter] = useState("");
  const [redPage, setRedPage] = useState(0);

  // --- AI-forslag ---
  const [suggestions, setSuggestions] = useState<SuggestResponse | null>(null);
  const suggestM = useMutation({
    mutationFn: () => postJson<SuggestResponse>("/api/admin/search/synonyms/suggest", { frontId: effectiveFrontId, days: 7 }),
    onSuccess: (data) => setSuggestions(data),
  });
  const acceptSuggestion = useMutation({
    mutationFn: (terms: string[]) =>
      postJson<SynonymRow>("/api/admin/search/synonyms", { terms, note: "AI-forslag (akseptert)", frontId: effectiveFrontId }),
    onSuccess: invalidate,
  });

  // --- Bransje-startpakker (industri + språk) ---
  const packsQ = useQuery<{ packs: SynonymPack[] }>({
    queryKey: ["/api/admin/search/synonym-packs"],
    queryFn: () => fetchJson<{ packs: SynonymPack[] }>("/api/admin/search/synonym-packs"),
    staleTime: 5 * 60_000,
  });
  const installedQ = useQuery<{ installed: InstalledPack[] }>({
    queryKey: ["/api/admin/search/synonym-packs/installed"],
    queryFn: () => fetchJson<{ installed: InstalledPack[] }>("/api/admin/search/synonym-packs/installed"),
  });
  const [packKey, setPackKey] = useState("");
  const [packLocale, setPackLocale] = useState("nb");
  const [packMessage, setPackMessage] = useState<string | null>(null);
  const installPack = useMutation({
    mutationFn: (input: { packKey: string; locale: string }) =>
      postJson<InstallPackResult>("/api/admin/search/synonym-packs/install", {
        packKey: input.packKey,
        locale: input.locale,
        frontId: effectiveFrontId,
      }),
    onSuccess: (result) => {
      setPackMessage(`Installerte ${result.installed} grupper (hoppet over ${result.skipped} duplikater).`);
      qc.invalidateQueries({ queryKey: ["/api/admin/search/synonym-packs/installed"] });
      invalidate();
    },
    onError: (err: unknown) => {
      setPackMessage(`Feilet: ${(err as Error).message}`);
    },
  });

  const allSynonymRows = synQ.data ?? [];
  const allRedirectRows = redQ.data ?? [];
  const filteredSyn = synFilter.trim()
    ? allSynonymRows.filter((r) => {
        const q = synFilter.trim().toLowerCase();
        return r.terms.some((t) => t.toLowerCase().includes(q)) || (r.note ?? "").toLowerCase().includes(q);
      })
    : allSynonymRows;
  const filteredRed = redFilter.trim()
    ? allRedirectRows.filter((r) => {
        const q = redFilter.trim().toLowerCase();
        return r.queryNorm.includes(q) || r.targetUrl.toLowerCase().includes(q) || (r.note ?? "").toLowerCase().includes(q);
      })
    : allRedirectRows;
  const synPageCount = Math.max(1, Math.ceil(filteredSyn.length / PAGE_SIZE));
  const redPageCount = Math.max(1, Math.ceil(filteredRed.length / PAGE_SIZE));
  const synPageSafe = Math.min(synPage, synPageCount - 1);
  const redPageSafe = Math.min(redPage, redPageCount - 1);
  const synonymRows = filteredSyn.slice(synPageSafe * PAGE_SIZE, (synPageSafe + 1) * PAGE_SIZE);
  const redirectRows = filteredRed.slice(redPageSafe * PAGE_SIZE, (redPageSafe + 1) * PAGE_SIZE);

  const packs = packsQ.data?.packs ?? [];
  const installedPacks = installedQ.data?.installed ?? [];

  return (
    <div className="space-y-4" data-testid="tab-search-content">
      <Card
        title="Bransje-startpakker"
        subtitle="Installer ferdige synonym-sett pr. bransje og språk. Idempotent — duplikater hoppes over."
      >
        <form
          className="flex flex-wrap items-end gap-2 mb-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!packKey) return;
            setPackMessage(null);
            installPack.mutate({ packKey, locale: packLocale });
          }}
        >
          <div className="min-w-[220px]">
            <label className="block text-[11px] text-slate-500 mb-1">Bransje</label>
            <select
              className="w-full border border-slate-200 rounded px-2 py-1 text-[13px]"
              value={packKey}
              onChange={(e) => setPackKey(e.target.value)}
              data-testid="select-pack-key"
            >
              <option value="">— velg bransje —</option>
              {packs.map((p) => (
                <option key={p.key} value={p.key}>{p.label} ({p.groupCount} grupper)</option>
              ))}
            </select>
          </div>
          <div className="min-w-[160px]">
            <label className="block text-[11px] text-slate-500 mb-1">Språk</label>
            <select
              className="w-full border border-slate-200 rounded px-2 py-1 text-[13px]"
              value={packLocale}
              onChange={(e) => setPackLocale(e.target.value)}
              data-testid="select-pack-locale"
            >
              {PACK_LOCALES.map((l) => (
                <option key={l.value} value={l.value}>{l.label}</option>
              ))}
            </select>
          </div>
          <button
            type="submit"
            disabled={!packKey || installPack.isPending}
            className="px-3 py-1.5 text-[13px] font-medium rounded bg-slate-800 text-white disabled:opacity-50"
            data-testid="button-install-pack"
          >
            {installPack.isPending ? "Installerer…" : "Installer pakke"}
          </button>
        </form>
        {packKey && (() => {
          const selected = packs.find((p) => p.key === packKey);
          return selected ? (
            <div className="text-[12px] text-slate-500 mb-2" data-testid="text-pack-description">
              {selected.description}
            </div>
          ) : null;
        })()}
        {packMessage && (
          <div className="text-[12px] text-slate-700 mb-2" data-testid="text-pack-message">
            {packMessage}
          </div>
        )}
        {installedPacks.length > 0 && (
          <div className="mt-2">
            <div className="text-[11px] text-slate-500 mb-1">Installerte pakker</div>
            <ul className="space-y-1" data-testid="list-installed-packs">
              {installedPacks.map((p) => (
                <li
                  key={`${p.packKey}:${p.locale}`}
                  className="text-[12px] text-slate-700 flex items-center justify-between border border-slate-100 rounded px-2 py-1 bg-white"
                  data-testid={`row-installed-pack-${p.packKey}-${p.locale}`}
                >
                  <span>
                    <span className="font-medium">{packs.find((x) => x.key === p.packKey)?.label ?? p.packKey}</span>
                    <span className="text-slate-400"> · {p.locale} · {p.installedRules} grupper</span>
                  </span>
                  <span className="text-[11px] text-slate-400">{new Date(p.installedAt).toLocaleDateString("nb-NO")}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>

      <Card
        title="Synonymer"
        subtitle={i18n.t("adminI18n.sokeanalyseSynonymsRedirects.synonymerSubtitle", "Grupper som ekspanderes inn i søke-spørringen. F.eks. «brun», «bronze», «tan» → ett treff.")}
      >
        <form
          className="flex flex-wrap items-end gap-2 mb-3"
          onSubmit={(e) => {
            e.preventDefault();
            const terms = synTermsRaw.split(",").map((s) => s.trim()).filter(Boolean);
            if (terms.length < 2) return;
            createSyn.mutate({ terms, note: synNote.trim() || null });
          }}
        >
          <div className="flex-1 min-w-[260px]">
            <label className="block text-[11px] text-slate-500 mb-1">Termer (kommaseparert, min 2)</label>
            <input
              type="text"
              className="w-full border border-slate-200 rounded px-2 py-1 text-[13px]"
              placeholder="brun, bronze, tan"
              value={synTermsRaw}
              onChange={(e) => setSynTermsRaw(e.target.value)}
              data-testid="input-synonym-terms"
            />
          </div>
          <div className="flex-1 min-w-[200px]">
            <label className="block text-[11px] text-slate-500 mb-1">Notat (valgfri)</label>
            <input
              type="text"
              className="w-full border border-slate-200 rounded px-2 py-1 text-[13px]"
              value={synNote}
              onChange={(e) => setSynNote(e.target.value)}
              data-testid="input-synonym-note"
            />
          </div>
          <button
            type="submit"
            disabled={createSyn.isPending}
            className="px-3 py-1.5 text-[13px] font-medium rounded bg-slate-800 text-white disabled:opacity-50"
            data-testid="button-create-synonym"
          >
            {createSyn.isPending ? "Lagrer…" : "Legg til"}
          </button>
        </form>
        {createSyn.isError && (
          <div className="text-[12px] text-rose-600 mb-2" data-testid="text-synonym-error">
            {(createSyn.error as Error).message}
          </div>
        )}

        <div className="flex items-center gap-2 mb-2">
          <input
            type="search"
            placeholder={i18n.t("adminI18n.sokeanalyseSynonymsRedirects.phFiltrerTerm", "Filtrer på term eller notat…")}
            value={synFilter}
            onChange={(e) => { setSynFilter(e.target.value); setSynPage(0); }}
            className="flex-1 border border-slate-200 rounded px-2 py-1 text-[12px]"
            data-testid="input-synonym-filter"
          />
          <span className="text-[11px] text-slate-400" data-testid="text-synonym-count">
            {filteredSyn.length} av {allSynonymRows.length}
          </span>
        </div>

        {synQ.isLoading && <div className="text-[12px] text-slate-500">Henter…</div>}
        {synonymRows.length === 0 && !synQ.isLoading && (
          <div className="text-[12px] text-slate-500" data-testid="state-synonyms-empty">
            {allSynonymRows.length === 0 ? i18n.t("adminI18n.sokeanalyseSynonymsRedirects.ingenSynonymGrupper", "Ingen synonym-grupper ennå.") : i18n.t("adminI18n.sokeanalyseSynonymsRedirects.ingenTreff", "Ingen treff for filteret.")}
          </div>
        )}
        {synonymRows.length > 0 && (
          <ul className="space-y-2" data-testid="list-synonyms">
            {synonymRows.map((row) => (
              <li
                key={row.id}
                className="border border-slate-100 rounded px-3 py-2 bg-white"
                data-testid={`row-synonym-${row.id}`}
              >
                {editSynId === row.id ? (
                  <div className="space-y-2">
                    <input
                      type="text"
                      value={editSynTerms}
                      onChange={(e) => setEditSynTerms(e.target.value)}
                      className="w-full border border-slate-200 rounded px-2 py-1 text-[13px] font-mono"
                      data-testid={`input-edit-synonym-terms-${row.id}`}
                    />
                    <input
                      type="text"
                      value={editSynNote}
                      onChange={(e) => setEditSynNote(e.target.value)}
                      placeholder="Notat (valgfri)"
                      className="w-full border border-slate-200 rounded px-2 py-1 text-[12px]"
                      data-testid={`input-edit-synonym-note-${row.id}`}
                    />
                    <div className="flex gap-2 justify-end">
                      <button
                        type="button"
                        onClick={() => setEditSynId(null)}
                        className="text-[12px] text-slate-500 hover:underline"
                        data-testid={`button-cancel-edit-synonym-${row.id}`}
                      >
                        Avbryt
                      </button>
                      <button
                        type="button"
                        disabled={updateSyn.isPending}
                        onClick={() => {
                          const terms = editSynTerms.split(",").map((s) => s.trim()).filter(Boolean);
                          if (terms.length < 2) return;
                          updateSyn.mutate({ id: row.id, terms, note: editSynNote.trim() || null });
                        }}
                        className="text-[12px] font-medium text-emerald-700 hover:underline disabled:opacity-50"
                        data-testid={`button-save-synonym-${row.id}`}
                      >
                        {updateSyn.isPending ? "Lagrer…" : "Lagre"}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[13px] font-mono text-slate-800 truncate" data-testid={`text-synonym-terms-${row.id}`}>
                        {row.terms.join(" · ")}
                      </div>
                      {row.note && <div className="text-[11px] text-slate-500 mt-0.5">{row.note}</div>}
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        {row.frontId ? `front: ${row.frontId}` : "global"}
                      </div>
                    </div>
                    <div className="flex gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditSynId(row.id);
                          setEditSynTerms(row.terms.join(", "));
                          setEditSynNote(row.note ?? "");
                        }}
                        className="text-[12px] text-slate-600 hover:underline"
                        data-testid={`button-edit-synonym-${row.id}`}
                      >
                        Rediger
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteSyn.mutate(row.id)}
                        className="text-[12px] text-rose-600 hover:underline"
                        data-testid={`button-delete-synonym-${row.id}`}
                      >
                        Slett
                      </button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {synPageCount > 1 && (
          <div className="flex items-center justify-end gap-2 mt-2 text-[12px]">
            <button
              type="button"
              disabled={synPageSafe === 0}
              onClick={() => setSynPage((p) => Math.max(0, p - 1))}
              className="px-2 py-1 border border-slate-200 rounded disabled:opacity-50"
              data-testid="button-synonym-prev"
            >
              ←
            </button>
            <span data-testid="text-synonym-page">{synPageSafe + 1} / {synPageCount}</span>
            <button
              type="button"
              disabled={synPageSafe >= synPageCount - 1}
              onClick={() => setSynPage((p) => p + 1)}
              className="px-2 py-1 border border-slate-200 rounded disabled:opacity-50"
              data-testid="button-synonym-next"
            >
              →
            </button>
          </div>
        )}
      </Card>

      <Card
        title="Redirects"
        subtitle={i18n.t("adminI18n.sokeanalyseSynonymsRedirects.redirectsSubtitle", "Send kunden direkte til en URL når søket matcher. Front-spesifikk vinner over global; exact vinner over prefix.")}
      >
        <form
          className="flex flex-wrap items-end gap-2 mb-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!redQuery.trim() || !redUrlInput.trim()) return;
            createRed.mutate({
              queryNorm: redQuery.trim().toLowerCase(),
              targetUrl: redUrlInput.trim(),
              matchMode: redMode,
              note: redNote.trim() || null,
            });
          }}
        >
          <div className="flex-1 min-w-[160px]">
            <label className="block text-[11px] text-slate-500 mb-1">{i18n.t("adminI18n.sokeanalyseSynonymsRedirects.labelSok", "Søk (lowercased)")}</label>
            <input
              type="text"
              className="w-full border border-slate-200 rounded px-2 py-1 text-[13px]"
              placeholder="rabattkode"
              value={redQuery}
              onChange={(e) => setRedQuery(e.target.value)}
              data-testid="input-redirect-query"
            />
          </div>
          <div className="flex-1 min-w-[200px]">
            <label className="block text-[11px] text-slate-500 mb-1">{i18n.t("adminI18n.sokeanalyseSynonymsRedirects.labelMaalUrl", "Mål-URL")}</label>
            <input
              type="text"
              className="w-full border border-slate-200 rounded px-2 py-1 text-[13px]"
              placeholder="/kampanje/sommer"
              value={redUrlInput}
              onChange={(e) => setRedUrlInput(e.target.value)}
              data-testid="input-redirect-url"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">Modus</label>
            <select
              value={redMode}
              onChange={(e) => setRedMode(e.target.value as "exact" | "prefix")}
              className="border border-slate-200 rounded px-2 py-1 text-[13px]"
              data-testid="select-redirect-mode"
            >
              <option value="exact">eksakt</option>
              <option value="prefix">prefix</option>
            </select>
          </div>
          <div className="flex-1 min-w-[160px]">
            <label className="block text-[11px] text-slate-500 mb-1">Notat (valgfri)</label>
            <input
              type="text"
              className="w-full border border-slate-200 rounded px-2 py-1 text-[13px]"
              value={redNote}
              onChange={(e) => setRedNote(e.target.value)}
              data-testid="input-redirect-note"
            />
          </div>
          <button
            type="submit"
            disabled={createRed.isPending}
            className="px-3 py-1.5 text-[13px] font-medium rounded bg-slate-800 text-white disabled:opacity-50"
            data-testid="button-create-redirect"
          >
            {createRed.isPending ? "Lagrer…" : "Legg til"}
          </button>
        </form>
        {createRed.isError && (
          <div className="text-[12px] text-rose-600 mb-2" data-testid="text-redirect-error">
            {(createRed.error as Error).message}
          </div>
        )}

        <div className="flex items-center gap-2 mb-2">
          <input
            type="search"
            placeholder={i18n.t("adminI18n.sokeanalyseSynonymsRedirects.phFiltrerSok", "Filtrer på søk, URL eller notat…")}
            value={redFilter}
            onChange={(e) => { setRedFilter(e.target.value); setRedPage(0); }}
            className="flex-1 border border-slate-200 rounded px-2 py-1 text-[12px]"
            data-testid="input-redirect-filter"
          />
          <span className="text-[11px] text-slate-400" data-testid="text-redirect-count">
            {filteredRed.length} av {allRedirectRows.length}
          </span>
        </div>

        {redQ.isLoading && <div className="text-[12px] text-slate-500">Henter…</div>}
        {redirectRows.length === 0 && !redQ.isLoading && (
          <div className="text-[12px] text-slate-500" data-testid="state-redirects-empty">
            {allRedirectRows.length === 0 ? i18n.t("adminI18n.sokeanalyseSynonymsRedirects.ingenRedirects", "Ingen redirects ennå.") : i18n.t("adminI18n.sokeanalyseSynonymsRedirects.ingenTreff2", "Ingen treff for filteret.")}
          </div>
        )}
        {redirectRows.length > 0 && (
          <ul className="space-y-2" data-testid="list-redirects">
            {redirectRows.map((row) => (
              <li
                key={row.id}
                className="border border-slate-100 rounded px-3 py-2 bg-white"
                data-testid={`row-redirect-${row.id}`}
              >
                {editRedId === row.id ? (
                  <div className="space-y-2">
                    <div className="text-[11px] text-slate-500 font-mono">«{row.queryNorm}» (queryNorm kan ikke endres — slett og opprett ny)</div>
                    <input
                      type="text"
                      value={editRedUrl}
                      onChange={(e) => setEditRedUrl(e.target.value)}
                      className="w-full border border-slate-200 rounded px-2 py-1 text-[13px] font-mono"
                      data-testid={`input-edit-redirect-url-${row.id}`}
                    />
                    <div className="flex gap-2 items-center">
                      <select
                        value={editRedMode}
                        onChange={(e) => setEditRedMode(e.target.value as "exact" | "prefix")}
                        className="border border-slate-200 rounded px-2 py-1 text-[12px]"
                        data-testid={`select-edit-redirect-mode-${row.id}`}
                      >
                        <option value="exact">eksakt</option>
                        <option value="prefix">prefix</option>
                      </select>
                      <input
                        type="text"
                        value={editRedNote}
                        onChange={(e) => setEditRedNote(e.target.value)}
                        placeholder="Notat (valgfri)"
                        className="flex-1 border border-slate-200 rounded px-2 py-1 text-[12px]"
                        data-testid={`input-edit-redirect-note-${row.id}`}
                      />
                    </div>
                    <div className="flex gap-2 justify-end">
                      <button
                        type="button"
                        onClick={() => setEditRedId(null)}
                        className="text-[12px] text-slate-500 hover:underline"
                        data-testid={`button-cancel-edit-redirect-${row.id}`}
                      >
                        Avbryt
                      </button>
                      <button
                        type="button"
                        disabled={updateRed.isPending}
                        onClick={() => {
                          if (!editRedUrl.trim()) return;
                          updateRed.mutate({
                            id: row.id,
                            targetUrl: editRedUrl.trim(),
                            matchMode: editRedMode,
                            note: editRedNote.trim() || null,
                          });
                        }}
                        className="text-[12px] font-medium text-emerald-700 hover:underline disabled:opacity-50"
                        data-testid={`button-save-redirect-${row.id}`}
                      >
                        {updateRed.isPending ? "Lagrer…" : "Lagre"}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] text-slate-800 truncate">
                        <span className="font-mono font-semibold" data-testid={`text-redirect-query-${row.id}`}>
                          «{row.queryNorm}»
                        </span>
                        <span className="text-slate-400 mx-2">→</span>
                        <span className="font-mono" data-testid={`text-redirect-url-${row.id}`}>{row.targetUrl}</span>
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        {row.matchMode} · {row.frontId ? `front: ${row.frontId}` : "global"}
                        {row.note ? ` · ${row.note}` : ""}
                      </div>
                    </div>
                    <div className="flex gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditRedId(row.id);
                          setEditRedUrl(row.targetUrl);
                          setEditRedMode(row.matchMode);
                          setEditRedNote(row.note ?? "");
                        }}
                        className="text-[12px] text-slate-600 hover:underline"
                        data-testid={`button-edit-redirect-${row.id}`}
                      >
                        Rediger
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteRed.mutate(row.id)}
                        className="text-[12px] text-rose-600 hover:underline"
                        data-testid={`button-delete-redirect-${row.id}`}
                      >
                        Slett
                      </button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {redPageCount > 1 && (
          <div className="flex items-center justify-end gap-2 mt-2 text-[12px]">
            <button
              type="button"
              disabled={redPageSafe === 0}
              onClick={() => setRedPage((p) => Math.max(0, p - 1))}
              className="px-2 py-1 border border-slate-200 rounded disabled:opacity-50"
              data-testid="button-redirect-prev"
            >
              ←
            </button>
            <span data-testid="text-redirect-page">{redPageSafe + 1} / {redPageCount}</span>
            <button
              type="button"
              disabled={redPageSafe >= redPageCount - 1}
              onClick={() => setRedPage((p) => p + 1)}
              className="px-2 py-1 border border-slate-200 rounded disabled:opacity-50"
              data-testid="button-redirect-next"
            >
              →
            </button>
          </div>
        )}
      </Card>

      <Card
        title="AI-forslag"
        subtitle={i18n.t("adminI18n.sokeanalyseSynonymsRedirects.aiForslagSubtitle", "Spør GPT-4o-mini om å gruppere søk uten klikk siste 7 dager til synonym-kandidater.")}
      >
        <button
          type="button"
          onClick={() => suggestM.mutate()}
          disabled={suggestM.isPending}
          className="px-3 py-1.5 text-[13px] font-medium rounded bg-indigo-600 text-white disabled:opacity-50"
          data-testid="button-suggest-synonyms"
        >
          {suggestM.isPending ? i18n.t("adminI18n.sokeanalyseSynonymsRedirects.analyserer", "Analyserer…") : i18n.t("adminI18n.sokeanalyseSynonymsRedirects.foreslaSynonymer", "Foreslå synonymer")}
        </button>
        {suggestM.isError && (
          <div className="text-[12px] text-rose-600 mt-2" data-testid="text-suggest-error">
            {(suggestM.error as Error).message}
          </div>
        )}
        {suggestions && (
          <div className="mt-3" data-testid="suggest-results">
            <div className="text-[12px] text-slate-500 mb-2">
              {i18n.t("adminI18n.sokeanalyseSynonymsRedirects.basertPa", "Basert på")} {suggestions.noResultsCount} {i18n.t("adminI18n.sokeanalyseSynonymsRedirects.noResultsSokSiste", "no-results-søk siste")} {suggestions.days} {i18n.t("adminI18n.sokeanalyseSynonymsRedirects.dager", "dager.")}
            </div>
            {suggestions.groups.length === 0 ? (
              <div className="text-[12px] text-slate-500" data-testid="state-suggest-empty">
                Ingen gode kandidater funnet.
              </div>
            ) : (
              <ul className="space-y-2">
                {suggestions.groups.map((g, i) => (
                  <li
                    key={i}
                    className="flex items-center justify-between gap-3 border border-indigo-100 rounded px-3 py-2 bg-indigo-50/40"
                    data-testid={`row-suggest-${i}`}
                  >
                    <div className="min-w-0">
                      <div className="text-[13px] font-mono text-slate-800 truncate">{g.terms.join(" · ")}</div>
                      {g.reason && <div className="text-[11px] text-slate-500 mt-0.5">{g.reason}</div>}
                    </div>
                    <button
                      type="button"
                      onClick={() => acceptSuggestion.mutate(g.terms)}
                      disabled={acceptSuggestion.isPending}
                      className="text-[12px] font-medium text-indigo-700 hover:underline disabled:opacity-50"
                      data-testid={`button-accept-suggest-${i}`}
                    >
                      Aksepter
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Card>
      <div className="text-[10px] text-slate-400 text-right">accent: {accent.bar}</div>
    </div>
  );
}
