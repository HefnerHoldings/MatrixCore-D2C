// Drift-konsoll → Kunnskapsbase. Markdown-artikler agent og AI-assistent
// slår opp i. Søk + redigering. Bruk-teller indikerer hvilke artikler
// som faktisk hjelper.
import { useMemo, useState } from "react";
import { ACCENTS, NerveShell, Card, matrixcoreNav, StatusPill } from "./_shell";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { fetchJson } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.amber;

interface KbRow {
  id: string;
  frontId: string | null;
  slug: string;
  title: string;
  body: string;
  tags: string[] | null;
  isActive: boolean;
  usageCount: number;
  updatedAt: string;
}

interface KbDraft {
  id?: string;
  slug: string;
  title: string;
  body: string;
  tags: string;
  isActive: boolean;
}

const EMPTY: KbDraft = { slug: "", title: "", body: "", tags: "", isActive: true };

function slugify(s: string): string {
  return s.toLowerCase()
    {t("kunnskapsbase:replaceAeaaGAtKunnskapsbase")}
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export default function Kunnskapsbase() {
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState<KbDraft | null>(null);

  const articlesQ = useQuery({
    queryKey: [`/api/admin/kb`, search],
    queryFn: () => fetchJson<{ rows: KbRow[] }>(`/api/admin/kb${search.trim() ? `?search=${encodeURIComponent(search.trim())}` : ""}`),
  });

  const articles = articlesQ.data?.rows ?? [];

  const allTags = useMemo(() => {
    const s = new Set<string>();
    for (const a of articles) for (const t of a.tags ?? []) s.add(t);
    return Array.from(s).sort();
  }, [articles]);

  const saveMutation = useMutation({
    mutationFn: async (d: KbDraft) => {
      const body = {
        slug: d.slug || slugify(d.title),
        title: d.title,
        body: d.body,
        tags: d.tags.split(",").map((t) => t.trim()).filter(Boolean),
        isActive: d.isActive,
      };
      if (d.id) {
        const res = await apiRequest("PATCH", `/api/admin/kb/${d.id}`, body);
        return res.json();
      }
      const res = await apiRequest("POST", "/api/admin/kb", body);
      return res.json();
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["/api/admin/kb"] }); setDraft(null); },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("DELETE", `/api/admin/kb/${id}`);
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/kb"] }),
  });

  return (
    <NerveShell
      brand="matrixCORE"
      productName="Drift-konsoll"
      pageCrumbs={["matrixCORE", "Drift-konsoll", "Kunnskapsbase"]}
      pageTitle="Kunnskapsbase"
      pageSubtitle={t("kunnskapsbase:artiklerAgenteneOgAiAssistenten")}
      nav={matrixcoreNav("kunnskapsbase")}
      accent={accent}
      activeHub="matrixcore"
      headerActions={
        <div className="flex items-center gap-2">
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("kunnskapsbase:soekITittelOgInnhold")} className="text-sm border border-slate-200 rounded-md px-3 py-1.5 w-72" data-testid="input-search" />
          <button onClick={() => setDraft(EMPTY)} className="text-sm bg-slate-900 text-white px-3 py-1.5 rounded-md hover:bg-slate-700" data-testid="btn-ny-artikkel">+ Ny artikkel</button>
        </div>
      }
    >
      <div className="grid grid-cols-12 gap-4">
        <Card title="Artikler" className="col-span-8" subtitle={`${articles.length} treff${search.trim() ? ` for "${search}"` : ""}`}>
          {articlesQ.isLoading && <div className="text-sm text-slate-500">Laster …</div>}
          {!articlesQ.isLoading && articles.length === 0 && <div className="text-sm text-slate-500" data-testid="text-empty">Ingen artikler.</div>}
          <div className="space-y-2">
            {articles.map((a) => (
              <div key={a.id} className="border border-slate-200 rounded-md px-3 py-2" data-testid={`row-article-${a.id}`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                      {a.title}
                      {!a.isActive && <StatusPill tone="neutral">Inaktiv</StatusPill>}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono">/{a.slug} · brukt {a.usageCount} ganger · oppdatert {new Date(a.updatedAt).toLocaleDateString("nb-NO")}</div>
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => setDraft({ id: a.id, slug: a.slug, title: a.title, body: a.body, tags: (a.tags ?? []).join(", "), isActive: a.isActive })} className="text-[12px] text-blue-600 hover:underline" data-testid={`btn-edit-${a.id}`}>Endre</button>
                    <button onClick={() => { if (confirm(`Slette "${a.title}"?`)) deleteMutation.mutate(a.id); }} className="text-[12px] text-rose-600 hover:underline" data-testid={`btn-delete-${a.id}`}>{t("kunnskapsbase:slett")}</button>
                  </div>
                </div>
                {(a.tags?.length ?? 0) > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {a.tags!.map((t) => (
                      <span key={t} className="text-[10px] bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded" data-testid={`tag-${a.id}-${t}`}>{t}</span>
                    ))}
                  </div>
                )}
                <div className="mt-2 text-[12px] text-slate-700 line-clamp-2 whitespace-pre-wrap">{a.body}</div>
              </div>
            ))}
          </div>
        </Card>

        <div className="col-span-4 space-y-4">
          <Card title="Mest brukt" subtitle="Topp 5 etter oppslag i AI-assistenten.">
            <div className="space-y-1.5">
              {[...articles].sort((a, b) => b.usageCount - a.usageCount).slice(0, 5).map((a) => (
                <div key={a.id} className="flex items-center justify-between text-[12px]" data-testid={`top-${a.id}`}>
                  <div className="truncate flex-1 mr-2">{a.title}</div>
                  <div className="tabular-nums text-slate-500">{a.usageCount}</div>
                </div>
              ))}
              {articles.length === 0 && <div className="text-[12px] text-slate-500">—</div>}
            </div>
          </Card>
          <Card title="Tags i bruk" subtitle={t("kunnskapsbase:klikkForAaFiltrereArtikler")}>
            <div className="flex flex-wrap gap-1.5">
              {allTags.length === 0 && <div className="text-[12px] text-slate-500">Ingen tags.</div>}
              {allTags.map((t) => (
                <button
                  key={t}
                  onClick={() => setSearch(t)}
                  className="text-[11px] bg-slate-100 text-slate-700 px-2 py-1 rounded hover:bg-amber-100 hover:text-amber-800"
                  data-testid={`tag-filter-${t}`}
                >{t}</button>
              ))}
            </div>
          </Card>
        </div>
      </div>

      {draft && <ArticleModal draft={draft} onChange={setDraft} onClose={() => setDraft(null)} onSave={() => saveMutation.mutate(draft)} isSaving={saveMutation.isPending} error={saveMutation.error instanceof Error ? saveMutation.error.message : null} />}
    </NerveShell>
  );
}

function ArticleModal({ draft, onChange, onClose, onSave, isSaving, error }: { draft: KbDraft; onChange: (d: KbDraft) => void; onClose: () => void; onSave: () => void; isSaving: boolean; error: string | null }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/40 grid place-items-center p-6" data-testid="modal-article">
      <div className="bg-white rounded-lg shadow-2xl w-full max-w-3xl border border-slate-200">
        <div className="flex items-center justify-between px-5 py-3 border-b border-slate-200">
          <div className="text-base font-semibold text-slate-900">{draft.id ? "Endre artikkel" : "Ny artikkel"}</div>
          <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800" data-testid="btn-lukk-modal">Lukk</button>
        </div>
        <div className="p-5 space-y-3 max-h-[70vh] overflow-auto">
          <Field label="Tittel"><input value={draft.title} onChange={(e) => onChange({ ...draft, title: e.target.value, slug: draft.slug || slugify(e.target.value) })} className="w-full text-sm border border-slate-200 rounded px-3 py-2" data-testid="input-title" /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Slug"><input value={draft.slug} onChange={(e) => onChange({ ...draft, slug: e.target.value })} className="w-full text-sm border border-slate-200 rounded px-3 py-2 font-mono" data-testid="input-slug" /></Field>
            <Field label="Tags (komma-separert)"><input value={draft.tags} onChange={(e) => onChange({ ...draft, tags: e.target.value })} placeholder="frakt, retur" className="w-full text-sm border border-slate-200 rounded px-3 py-2" data-testid="input-tags" /></Field>
          </div>
          <Field label="Innhold (markdown)"><textarea rows={14} value={draft.body} onChange={(e) => onChange({ ...draft, body: e.target.value })} className="w-full text-sm border border-slate-200 rounded px-3 py-2 font-mono" data-testid="input-body" /></Field>
          <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={draft.isActive} onChange={(e) => onChange({ ...draft, isActive: e.target.checked })} data-testid="check-active" /> Artikkelen er aktiv</label>
          {error && <div className="text-[12px] text-rose-700 bg-rose-50 border border-rose-100 rounded px-3 py-2" data-testid="text-error">{error}</div>}
        </div>
        <div className="flex justify-end gap-2 px-5 py-3 border-t border-slate-200">
          <button onClick={onClose} className="text-sm text-slate-600 px-3 py-1.5 rounded hover:bg-slate-100" data-testid="btn-cancel">{t("kunnskapsbase:avbryt")}<//button>
          <button onClick={onSave} disabled={!draft.title || !draft.body || isSaving} className="text-sm bg-amber-600 text-white px-3 py-1.5 rounded hover:bg-amber-700 disabled:opacity-50" data-testid="btn-save">{isSaving ? t("kunnskapsbase:lagrer") : t("kunnskapsbase:lagre")}</button>
        </div>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (<div><label className="text-[11px] tracking-wider text-slate-500 uppercase">{label}</label><div className="mt-1">{children}</div></div>);
}
