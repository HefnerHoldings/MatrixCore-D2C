// Task #2466 — Helpdesk knowledge-base. Admin-CRUD for interne artikler
// (FAQ, retur, frakt) som mater Orb-førstelinjen og kan settes inn av
// agenter i ticket-replies.
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, NerveShell, Card, nettbutikkNav } from "../shared/_shell";
import { fetchJson } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

const accent = ACCENTS.amber;

interface KbArticle {
  id: string;
  title: string;
  slug: string;
  bodyMd: string;
  summary: string | null;
  tags: string[] | null;
  published: boolean;
  usageCount: number;
  updatedAt: string;
}

interface Draft {
  id?: string;
  title: string;
  slug: string;
  bodyMd: string;
  summary: string;
  tagsCsv: string;
  published: boolean;
}

const EMPTY: Draft = { title: "", slug: "", bodyMd: "", summary: "", tagsCsv: "", published: false };

export default function HelpdeskKb() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [search, setSearch] = useState("");

  const listQ = useQuery({
    queryKey: ["/api/admin/helpdesk/kb", search],
    queryFn: () => fetchJson<{ articles: KbArticle[] }>(
      `/api/admin/helpdesk/kb${search ? `?search=${encodeURIComponent(search)}` : ""}`,
    ),
  });

  const saveM = useMutation({
    mutationFn: async (d: Draft) => {
      const payload = {
        title: d.title,
        slug: d.slug || undefined,
        bodyMd: d.bodyMd,
        summary: d.summary || null,
        tags: d.tagsCsv.split(",").map((t) => t.trim()).filter(Boolean),
        published: d.published,
      };
      if (d.id) return apiRequest("PATCH", `/api/admin/helpdesk/kb/${d.id}`, payload);
      return apiRequest("POST", "/api/admin/helpdesk/kb", payload);
    },
    onSuccess: () => {
      setDraft(null);
      qc.invalidateQueries({ queryKey: ["/api/admin/helpdesk/kb"] });
      toast({ title: "Lagret" });
    },
    onError: (e) => toast({ title: "Feil", description: String(e instanceof Error ? e.message : e), variant: "destructive" }),
  });

  const delM = useMutation({
    mutationFn: async (id: string) => apiRequest("DELETE", `/api/admin/helpdesk/kb/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/helpdesk/kb"] }),
  });

  const togglePublishM = useMutation({
    mutationFn: async (a: KbArticle) =>
      apiRequest("PATCH", `/api/admin/helpdesk/kb/${a.id}`, { published: !a.published }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/helpdesk/kb"] }),
  });

  const articles = listQ.data?.articles ?? [];

  return (
    <NerveShell
      brand="matrixCORE"
      productName="Kundeservice"
      pageCrumbs={["Nettbutikk", "Kundeservice", "Knowledge-base"]}
      pageTitle="Helpdesk knowledge-base"
      pageSubtitle="Interne artikler som mater Orb-førstelinje og kan settes inn av agenter i svar. Kun publiserte artikler brukes av Orb."
      nav={nettbutikkNav("helpdesk-kb")}
      accent={accent}
      activeHub="nettbutikk"
    >
      <div className="grid grid-cols-12 gap-4">
        <div className="col-span-12 lg:col-span-7">
          <Card
            title="Artikler"
            subtitle={`${articles.length} artikkel(er)`}
            action={
              <button
                data-testid="button-new-article"
                className="text-xs rounded bg-amber-500/80 text-black px-2 py-1"
                onClick={() => setDraft({ ...EMPTY })}
              >Ny artikkel</button>
            }
          >
            <input
              data-testid="input-search"
              placeholder="Søk i tittel/innhold"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full text-sm rounded border border-amber-700/30 bg-black/20 px-2 py-1 mb-2"
            />
            <table className="w-full text-sm">
              <thead className="text-xs text-amber-200/60 text-left">
                <tr><th className="py-1">Tittel</th><th>Tags</th><th>Bruk</th><th>Status</th><th></th></tr>
              </thead>
              <tbody>
                {articles.map((a) => (
                  <tr key={a.id} data-testid={`kb-row-${a.id}`} className="border-t border-amber-700/10">
                    <td className="py-1.5">
                      <div className="font-medium">{a.title}</div>
                      <div className="text-xs text-amber-200/50">/{a.slug}</div>
                    </td>
                    <td className="text-xs text-amber-200/70">{(a.tags ?? []).join(", ") || "—"}</td>
                    <td>{a.usageCount}</td>
                    <td>
                      <button
                        data-testid={`button-toggle-publish-${a.id}`}
                        className={`text-xs px-1.5 py-0.5 rounded ${a.published ? "bg-emerald-500/20 text-emerald-200" : "bg-amber-500/10 text-amber-200/60"}`}
                        onClick={() => togglePublishM.mutate(a)}
                      >{a.published ? "Publisert" : "Utkast"}</button>
                    </td>
                    <td className="text-right">
                      <button
                        data-testid={`button-edit-${a.id}`}
                        className="text-xs underline mr-2"
                        onClick={() => setDraft({
                          id: a.id, title: a.title, slug: a.slug, bodyMd: a.bodyMd,
                          summary: a.summary ?? "", tagsCsv: (a.tags ?? []).join(", "), published: a.published,
                        })}
                      >Rediger</button>
                      <button
                        data-testid={`button-delete-${a.id}`}
                        className="text-xs text-rose-300 underline"
                        onClick={() => { if (confirm(`Slett "${a.title}"?`)) delM.mutate(a.id); }}
                      >Slett</button>
                    </td>
                  </tr>
                ))}
                {articles.length === 0 && (
                  <tr><td colSpan={5} className="py-4 text-amber-200/50">Ingen artikler ennå.</td></tr>
                )}
              </tbody>
            </table>
          </Card>
        </div>
        <div className="col-span-12 lg:col-span-5">
          {draft ? (
            <Card title={draft.id ? "Rediger artikkel" : "Ny artikkel"}>
              <div className="space-y-2 text-sm">
                <input
                  data-testid="input-title"
                  placeholder="Tittel"
                  value={draft.title}
                  onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                  className="w-full rounded border border-amber-700/30 bg-black/20 px-2 py-1"
                />
                <input
                  data-testid="input-slug"
                  placeholder="slug (auto hvis tom)"
                  value={draft.slug}
                  onChange={(e) => setDraft({ ...draft, slug: e.target.value })}
                  className="w-full rounded border border-amber-700/30 bg-black/20 px-2 py-1"
                />
                <input
                  data-testid="input-tags"
                  placeholder="Tags (komma-separert): retur, frakt"
                  value={draft.tagsCsv}
                  onChange={(e) => setDraft({ ...draft, tagsCsv: e.target.value })}
                  className="w-full rounded border border-amber-700/30 bg-black/20 px-2 py-1"
                />
                <textarea
                  data-testid="input-summary"
                  placeholder="Sammendrag (valgfritt — brukes av Orb hvis satt)"
                  value={draft.summary}
                  onChange={(e) => setDraft({ ...draft, summary: e.target.value })}
                  rows={2}
                  className="w-full rounded border border-amber-700/30 bg-black/20 px-2 py-1"
                />
                <textarea
                  data-testid="input-body"
                  placeholder="Innhold (markdown)"
                  value={draft.bodyMd}
                  onChange={(e) => setDraft({ ...draft, bodyMd: e.target.value })}
                  rows={12}
                  className="w-full rounded border border-amber-700/30 bg-black/20 px-2 py-2 font-mono text-xs"
                />
                <label className="flex items-center gap-2 text-xs">
                  <input
                    data-testid="checkbox-published"
                    type="checkbox"
                    checked={draft.published}
                    onChange={(e) => setDraft({ ...draft, published: e.target.checked })}
                  />
                  Publisert (synlig for Orb og agenter)
                </label>
                <div className="flex gap-2">
                  <button
                    data-testid="button-save-article"
                    disabled={!draft.title || !draft.bodyMd || saveM.isPending}
                    onClick={() => saveM.mutate(draft)}
                    className="rounded bg-amber-500/80 text-black px-3 py-1 text-sm disabled:opacity-40"
                  >{saveM.isPending ? "Lagrer…" : "Lagre"}</button>
                  <button
                    onClick={() => setDraft(null)}
                    className="rounded border border-amber-700/30 px-3 py-1 text-sm"
                  >Avbryt</button>
                </div>
              </div>
            </Card>
          ) : (
            <Card title="Tips">
              <div className="text-sm text-amber-200/60 space-y-2">
                <p>Skriv korte, faktabaserte artikler. Orb bruker dem som kilde i førstelinje-svar.</p>
                <p>Tags hjelper både keyword-oppslag og agent-søk i ticket-editor.</p>
                <p>Sammendrag (hvis satt) brukes av Orb i stedet for hele body — gir bedre svar når artikkelen er lang.</p>
              </div>
            </Card>
          )}
        </div>
      </div>
    </NerveShell>
  );
}
