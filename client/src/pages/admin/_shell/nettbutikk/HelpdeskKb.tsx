// Task #2466 / #3023 — Helpdesk knowledge-base. Admin-CRUD for interne
// artikler med rik markdown-editor (Skriv/Forhåndsvis), front-/språk-scope,
// versjons-historikk og KB-gap-panel ved siden av artikkel-listen.
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, NerveShell, Card, nettbutikkNav } from "../shared/_shell";
import { fetchJson } from "@/hooks/useAdminApi";
import { useFronts } from "@/hooks/useAdminApi";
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
  frontId: string | null;
  language: string | null;
  brandId: string | null;
  published: boolean;
  usageCount: number;
  updatedAt: string;
  embeddingComputedAt: string | null;
}

interface KbVersion {
  id: string;
  versionNumber: number;
  title: string;
  summary: string | null;
  bodyMd: string;
  tags: string[] | null;
  changedBy: string | null;
  changedByName: string | null;
  changeNote: string | null;
  createdAt: string;
}

interface KbGap {
  id: string;
  query: string;
  intent: string | null;
  occurrences: number;
  lastSeenAt: string;
}

interface Draft {
  id?: string;
  title: string;
  slug: string;
  bodyMd: string;
  summary: string;
  tagsCsv: string;
  frontId: string;
  language: string;
  published: boolean;
  changeNote: string;
  fromGapId?: string;
}

const EMPTY: Draft = {
  title: "", slug: "", bodyMd: "", summary: "", tagsCsv: "",
  frontId: "", language: "", published: false, changeNote: "",
};

const LANGUAGES = [
  { code: "", label: "Alle språk (global)" },
  { code: "no", label: "Norsk" },
  { code: "en", label: "Engelsk" },
  { code: "sv", label: "Svensk" },
  { code: "da", label: "Dansk" },
  { code: "de", label: "Tysk" },
];

// Lett markdown→HTML for forhåndsvisning. Holder seg til
// overskrifter/lister/fet/kursiv/lenker — nok til en KB-artikkel.
function renderMarkdown(md: string): string {
  const escape = (s: string) => s
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const lines = md.split(/\r?\n/);
  const out: string[] = [];
  let inUl = false;
  let inOl = false;
  const flushLists = () => {
    if (inUl) { out.push("</ul>"); inUl = false; }
    if (inOl) { out.push("</ol>"); inOl = false; }
  };
  const inline = (s: string) => escape(s)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g, "<em>$1</em>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer noopener" class="underline text-amber-200">$1</a>');
  for (const raw of lines) {
    const line = raw.trimEnd();
    if (!line.trim()) { flushLists(); out.push(""); continue; }
    const h = line.match(/^(#{1,6})\s+(.+)$/);
    if (h) {
      flushLists();
      const n = h[1].length;
      out.push(`<h${n} class="font-semibold text-amber-100 mt-3">${inline(h[2])}</h${n}>`);
      continue;
    }
    const ul = line.match(/^[-*]\s+(.+)$/);
    if (ul) {
      if (!inUl) { flushLists(); out.push('<ul class="list-disc ml-5">'); inUl = true; }
      out.push(`<li>${inline(ul[1])}</li>`);
      continue;
    }
    const ol = line.match(/^\d+\.\s+(.+)$/);
    if (ol) {
      if (!inOl) { flushLists(); out.push('<ol class="list-decimal ml-5">'); inOl = true; }
      out.push(`<li>${inline(ol[1])}</li>`);
      continue;
    }
    flushLists();
    out.push(`<p>${inline(line)}</p>`);
  }
  flushLists();
  return out.join("\n");
}

// Enkel LCS-basert linje-diff. Returnerer en liste med operasjoner som
// kan rendres som side-om-side rader: equal | del (kun gammel) | add
// (kun ny) | change (begge sider med endring).
type DiffOp =
  | { kind: "equal"; left: string; right: string }
  | { kind: "del"; left: string }
  | { kind: "add"; right: string }
  | { kind: "change"; left: string; right: string };

function lineDiff(aText: string, bText: string): DiffOp[] {
  const a = aText.split(/\r?\n/);
  const b = bText.split(/\r?\n/);
  const n = a.length;
  const m = b.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const ops: DiffOp[] = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      ops.push({ kind: "equal", left: a[i], right: b[j] });
      i++; j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      ops.push({ kind: "del", left: a[i] });
      i++;
    } else {
      ops.push({ kind: "add", right: b[j] });
      j++;
    }
  }
  while (i < n) { ops.push({ kind: "del", left: a[i++] }); }
  while (j < m) { ops.push({ kind: "add", right: b[j++] }); }
  // Slå sammen tilstøtende del+add til "change" for pen side-om-side-rendering.
  const merged: DiffOp[] = [];
  for (const op of ops) {
    const last = merged[merged.length - 1];
    if (op.kind === "add" && last && last.kind === "del") {
      merged[merged.length - 1] = { kind: "change", left: last.left, right: op.right };
    } else {
      merged.push(op);
    }
  }
  return merged;
}

function DiffSection({ label, left, right, testId, leftLabel = "Eldre", rightLabel = "Nyere" }: {
  label: string;
  left: string;
  right: string;
  testId: string;
  leftLabel?: string;
  rightLabel?: string;
}) {
  const ops = useMemo(() => lineDiff(left, right), [left, right]);
  const changes = ops.filter((o) => o.kind !== "equal").length;
  return (
    <div className="mb-4" data-testid={testId}>
      <div className="text-xs font-medium text-amber-200/80 mb-1">
        {label} {changes === 0 ? <span className="text-amber-200/40">(uendret)</span> : <span className="text-amber-200/60">({changes} endring(er))</span>}
      </div>
      <div className="border border-amber-700/20 rounded overflow-hidden text-xs font-mono">
        <div className="grid grid-cols-2 bg-amber-500/5 text-amber-200/60 px-2 py-1">
          <div>{leftLabel}</div>
          <div>{rightLabel}</div>
        </div>
        <div className="divide-y divide-amber-700/10">
          {ops.length === 0 && (
            <div className="grid grid-cols-2 px-2 py-1 text-amber-200/40">
              <div>(tom)</div><div>(tom)</div>
            </div>
          )}
          {ops.map((op, i) => {
            const leftBg = op.kind === "del" || op.kind === "change" ? "bg-rose-500/15 text-rose-100" : "";
            const rightBg = op.kind === "add" || op.kind === "change" ? "bg-emerald-500/15 text-emerald-100" : "";
            const leftText = op.kind === "add" ? "" : (op as { left: string }).left;
            const rightText = op.kind === "del" ? "" : (op as { right: string }).right;
            const leftMarker = op.kind === "del" || op.kind === "change" ? "−" : op.kind === "add" ? " " : " ";
            const rightMarker = op.kind === "add" || op.kind === "change" ? "+" : op.kind === "del" ? " " : " ";
            return (
              <div key={i} className="grid grid-cols-2">
                <div className={`px-2 py-0.5 whitespace-pre-wrap break-words ${leftBg}`}>
                  <span className="text-amber-200/40 mr-1 select-none">{leftMarker}</span>{leftText || "\u00A0"}
                </div>
                <div className={`px-2 py-0.5 whitespace-pre-wrap break-words ${rightBg}`}>
                  <span className="text-amber-200/40 mr-1 select-none">{rightMarker}</span>{rightText || "\u00A0"}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export default function HelpdeskKb() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [search, setSearch] = useState("");
  const [editorMode, setEditorMode] = useState<"write" | "preview">("write");
  const [showVersions, setShowVersions] = useState(false);
  const [compareSel, setCompareSel] = useState<string[]>([]);
  const [showCompare, setShowCompare] = useState(false);
  const [compareToDraftVersion, setCompareToDraftVersion] = useState<KbVersion | null>(null);

  const frontsQ = useFronts();
  const fronts = frontsQ.data ?? [];

  const listQ = useQuery({
    queryKey: ["/api/admin/helpdesk/kb", search],
    queryFn: () => fetchJson<{ articles: KbArticle[] }>(
      `/api/admin/helpdesk/kb${search ? `?search=${encodeURIComponent(search)}` : ""}`,
    ),
  });

  const gapsQ = useQuery({
    queryKey: ["/api/admin/helpdesk/kb-gaps"],
    queryFn: () => fetchJson<{ gaps: KbGap[] }>("/api/admin/helpdesk/kb-gaps"),
  });

  const versionsQ = useQuery({
    queryKey: ["/api/admin/helpdesk/kb", draft?.id, "versions"],
    queryFn: () => fetchJson<{ versions: KbVersion[] }>(`/api/admin/helpdesk/kb/${draft!.id}/versions`),
    enabled: Boolean(draft?.id && showVersions),
  });

  const saveM = useMutation({
    mutationFn: async (d: Draft) => {
      const payload = {
        title: d.title,
        slug: d.slug || undefined,
        bodyMd: d.bodyMd,
        summary: d.summary || null,
        tags: d.tagsCsv.split(",").map((t) => t.trim()).filter(Boolean),
        frontId: d.frontId || null,
        language: d.language || null,
        published: d.published,
        changeNote: d.changeNote || null,
        fromGapId: d.fromGapId ?? null,
      };
      if (d.id) return apiRequest("PATCH", `/api/admin/helpdesk/kb/${d.id}`, payload);
      return apiRequest("POST", "/api/admin/helpdesk/kb", payload);
    },
    onSuccess: (_data, d) => {
      setDraft(null);
      resetVersionUi();
      qc.invalidateQueries({ queryKey: ["/api/admin/helpdesk/kb"] });
      if (d.fromGapId) qc.invalidateQueries({ queryKey: ["/api/admin/helpdesk/kb-gaps"] });
      toast({ title: "Lagret" });
    },
    onError: (e) => toast({
      title: "Feil",
      description: String(e instanceof Error ? e.message : e),
      variant: "destructive",
    }),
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

  const reembedM = useMutation({
    mutationFn: async (id: string) => apiRequest("POST", `/api/admin/helpdesk/kb/${id}/reembed`, {}),
    onSuccess: (data: unknown) => {
      const result = (data as { result?: { status?: string; reason?: string } } | undefined)?.result;
      toast({
        title: "Embedding",
        description: result?.status === "ok"
          ? "Regenerert"
          : `${result?.status ?? "ukjent"}${result?.reason ? `: ${result.reason}` : ""}`,
      });
      qc.invalidateQueries({ queryKey: ["/api/admin/helpdesk/kb"] });
    },
  });

  const dismissGapM = useMutation({
    mutationFn: async (id: string) => apiRequest("DELETE", `/api/admin/helpdesk/kb-gaps/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/helpdesk/kb-gaps"] }),
  });

  const articles = listQ.data?.articles ?? [];
  const gaps = gapsQ.data?.gaps ?? [];
  const versions = versionsQ.data?.versions ?? [];

  // Task #3082 — Støtt ?article=<id> fra KB-kilde-lenker i Orb-svar.
  // Kjøres én gang etter at artikkellisten er lastet.
  const deepLinkHandled = useRef(false);
  useEffect(() => {
    if (deepLinkHandled.current || articles.length === 0) return;
    const params = new URLSearchParams(window.location.search);
    const articleId = params.get("article");
    if (!articleId) return;
    const found = articles.find((a) => a.id === articleId);
    if (found) {
      deepLinkHandled.current = true;
      editArticle(found);
    }
  }, [articles]);

  const frontName = useMemo(() => {
    const map = new Map(fronts.map((f) => [f.id, f.name] as const));
    return (id: string | null) => (id ? map.get(id) ?? id : null);
  }, [fronts]);

  function resetVersionUi() {
    setShowVersions(false);
    setCompareSel([]);
    setShowCompare(false);
    setCompareToDraftVersion(null);
  }

  function toggleCompare(id: string) {
    setCompareSel((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 2) return [prev[1], id];
      return [...prev, id];
    });
  }

  function startFromGap(g: KbGap) {
    const intentTag = g.intent ? g.intent.toLowerCase().replace(/\s+/g, "-").slice(0, 60) : "";
    setDraft({
      ...EMPTY,
      title: g.query.slice(0, 200),
      tagsCsv: intentTag,
      changeNote: `Opprettet fra KB-gap (${g.occurrences} forekomster)`,
      fromGapId: g.id,
    });
    setEditorMode("write");
    resetVersionUi();
  }

  function editArticle(a: KbArticle) {
    setDraft({
      id: a.id,
      title: a.title,
      slug: a.slug,
      bodyMd: a.bodyMd,
      summary: a.summary ?? "",
      tagsCsv: (a.tags ?? []).join(", "),
      frontId: a.frontId ?? "",
      language: a.language ?? "",
      published: a.published,
      changeNote: "",
    });
    setEditorMode("write");
    resetVersionUi();
  }

  function restoreVersion(v: KbVersion) {
    if (!draft) return;
    if (!confirm(`Hent inn versjon ${v.versionNumber} i editoren? Du må lagre for å rulle tilbake.`)) return;
    setDraft({
      ...draft,
      title: v.title,
      bodyMd: v.bodyMd,
      summary: v.summary ?? "",
      tagsCsv: (v.tags ?? []).join(", "),
      changeNote: `Rullet tilbake til v${v.versionNumber}`,
    });
    setEditorMode("write");
    resetVersionUi();
  }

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
        <div className="col-span-12 lg:col-span-5">
          <Card
            title="Artikler"
            subtitle={`${articles.length} artikkel(er)`}
            action={
              <button
                data-testid="button-new-article"
                className="text-xs rounded bg-amber-500/80 text-black px-2 py-1"
                onClick={() => { setDraft({ ...EMPTY }); setEditorMode("write"); setShowVersions(false); }}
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
                <tr>
                  <th className="py-1">Tittel</th>
                  <th>Scope</th>
                  <th>Bruk</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {articles.map((a) => (
                  <tr key={a.id} data-testid={`kb-row-${a.id}`} className="border-t border-amber-700/10 align-top">
                    <td className="py-1.5">
                      <div className="font-medium">{a.title}</div>
                      <div className="text-xs text-amber-200/50">/{a.slug}</div>
                    </td>
                    <td className="text-xs text-amber-200/70">
                      <div data-testid={`text-front-${a.id}`}>{frontName(a.frontId) ?? "Alle fronter"}</div>
                      <div data-testid={`text-language-${a.id}`}>{a.language || "Alle språk"}</div>
                    </td>
                    <td>{a.usageCount}</td>
                    <td>
                      <button
                        data-testid={`button-toggle-publish-${a.id}`}
                        className={`text-xs px-1.5 py-0.5 rounded ${a.published ? "bg-emerald-500/20 text-emerald-200" : "bg-amber-500/10 text-amber-200/60"}`}
                        onClick={() => togglePublishM.mutate(a)}
                      >{a.published ? "Publisert" : "Utkast"}</button>
                      {a.published && (
                        <div data-testid={`text-embedding-${a.id}`} className="text-[10px] text-amber-200/40 mt-0.5">
                          {a.embeddingComputedAt
                            ? `emb: ${new Date(a.embeddingComputedAt).toLocaleDateString("no")}`
                            : "emb: venter"}
                        </div>
                      )}
                    </td>
                    <td className="text-right whitespace-nowrap">
                      <button
                        data-testid={`button-edit-${a.id}`}
                        className="text-xs underline mr-2"
                        onClick={() => editArticle(a)}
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

          <div className="mt-3">
            <Card
              title="KB-gaps"
              subtitle={`${gaps.length} hull oppdaget siste 60 dager`}
            >
              {gaps.length === 0 ? (
                <div className="text-sm text-amber-200/50 py-2">Ingen kjente hull — Orb finner svar i nåværende artikler.</div>
              ) : (
                <ul className="space-y-1.5">
                  {gaps.map((g) => (
                    <li
                      key={g.id}
                      data-testid={`gap-row-${g.id}`}
                      className="flex items-start justify-between gap-2 text-sm border-t border-amber-700/10 pt-1.5 first:border-t-0 first:pt-0"
                    >
                      <div className="flex-1 min-w-0">
                        <div className="font-medium truncate" title={g.query}>{g.query}</div>
                        <div className="text-xs text-amber-200/50">
                          {g.occurrences} forekomster · sist {new Date(g.lastSeenAt).toLocaleDateString("no")}
                          {g.intent ? ` · ${g.intent}` : ""}
                        </div>
                      </div>
                      <div className="flex flex-col gap-1">
                        <button
                          data-testid={`button-gap-create-${g.id}`}
                          className="text-xs rounded bg-amber-500/80 text-black px-2 py-0.5"
                          onClick={() => startFromGap(g)}
                        >Lag artikkel</button>
                        <button
                          data-testid={`button-gap-dismiss-${g.id}`}
                          className="text-xs underline text-amber-200/60"
                          onClick={() => dismissGapM.mutate(g.id)}
                        >Skjul</button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </div>

        <div className="col-span-12 lg:col-span-7">
          {draft ? (
            <Card
              title={draft.id ? "Rediger artikkel" : "Ny artikkel"}
              action={
                draft.id ? (
                  <div className="flex gap-2">
                    <button
                      data-testid="button-show-versions"
                      className="text-xs underline text-amber-200/80"
                      onClick={() => setShowVersions((v) => !v)}
                    >{showVersions ? "Skjul historikk" : "Versjons-historikk"}</button>
                    <button
                      data-testid="button-reembed"
                      className="text-xs underline text-amber-200/80"
                      onClick={() => reembedM.mutate(draft.id!)}
                      disabled={reembedM.isPending}
                    >Re-generer embedding</button>
                  </div>
                ) : null
              }
            >
              <div className="space-y-2 text-sm">
                {draft.fromGapId && (
                  <div
                    data-testid="banner-from-gap"
                    className="rounded bg-amber-500/10 border border-amber-500/30 px-3 py-2 text-xs text-amber-200/80"
                  >
                    Fyller gap — artikkelen kobles automatisk til gap-raden og fjernes fra listen når du lagrer.
                  </div>
                )}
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
                <div className="grid grid-cols-2 gap-2">
                  <select
                    data-testid="select-front"
                    value={draft.frontId}
                    onChange={(e) => setDraft({ ...draft, frontId: e.target.value })}
                    className="rounded border border-amber-700/30 bg-black/20 px-2 py-1"
                  >
                    <option value="">Alle fronter (global)</option>
                    {fronts.map((f) => (
                      <option key={f.id} value={f.id}>{f.name}</option>
                    ))}
                  </select>
                  <select
                    data-testid="select-language"
                    value={draft.language}
                    onChange={(e) => setDraft({ ...draft, language: e.target.value })}
                    className="rounded border border-amber-700/30 bg-black/20 px-2 py-1"
                  >
                    {LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>{l.label}</option>
                    ))}
                  </select>
                </div>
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

                <div className="border border-amber-700/30 rounded">
                  <div className="flex items-center justify-between border-b border-amber-700/30 px-2 py-1 text-xs">
                    <div className="flex gap-1">
                      <button
                        data-testid="tab-write"
                        className={`px-2 py-0.5 rounded ${editorMode === "write" ? "bg-amber-500/30 text-amber-100" : "text-amber-200/60"}`}
                        onClick={() => setEditorMode("write")}
                      >Skriv</button>
                      <button
                        data-testid="tab-preview"
                        className={`px-2 py-0.5 rounded ${editorMode === "preview" ? "bg-amber-500/30 text-amber-100" : "text-amber-200/60"}`}
                        onClick={() => setEditorMode("preview")}
                      >Forhåndsvis</button>
                    </div>
                    <span className="text-amber-200/40">Markdown — **fet**, *kursiv*, # overskrift, - liste</span>
                  </div>
                  {editorMode === "write" ? (
                    <textarea
                      data-testid="input-body"
                      placeholder="Innhold (markdown)"
                      value={draft.bodyMd}
                      onChange={(e) => setDraft({ ...draft, bodyMd: e.target.value })}
                      rows={14}
                      className="w-full bg-black/20 px-2 py-2 font-mono text-xs rounded-b"
                    />
                  ) : (
                    <div
                      data-testid="markdown-preview"
                      className="px-3 py-2 text-sm prose prose-invert max-w-none min-h-[14rem] space-y-1"
                      dangerouslySetInnerHTML={{ __html: renderMarkdown(draft.bodyMd || "_(tomt)_") }}
                    />
                  )}
                </div>

                <input
                  data-testid="input-change-note"
                  placeholder="Endrings-notat (valgfritt — synes i versjons-historikken)"
                  value={draft.changeNote}
                  onChange={(e) => setDraft({ ...draft, changeNote: e.target.value })}
                  className="w-full rounded border border-amber-700/30 bg-black/20 px-2 py-1"
                />

                <label className="flex items-center gap-2 text-xs">
                  <input
                    data-testid="checkbox-published"
                    type="checkbox"
                    checked={draft.published}
                    onChange={(e) => setDraft({ ...draft, published: e.target.checked })}
                  />
                  Publisert (synlig for Orb og agenter — embeddings regenereres)
                </label>
                <div className="flex gap-2">
                  <button
                    data-testid="button-save-article"
                    disabled={!draft.title || !draft.bodyMd || saveM.isPending}
                    onClick={() => saveM.mutate(draft)}
                    className="rounded bg-amber-500/80 text-black px-3 py-1 text-sm disabled:opacity-40"
                  >{saveM.isPending ? "Lagrer…" : "Lagre"}</button>
                  <button
                    onClick={() => { setDraft(null); setShowVersions(false); }}
                    className="rounded border border-amber-700/30 px-3 py-1 text-sm"
                  >Avbryt</button>
                </div>

                {showVersions && draft.id && (
                  <div className="mt-2 border-t border-amber-700/20 pt-2" data-testid="version-history">
                    <div className="flex items-center justify-between mb-1">
                      <div className="text-xs text-amber-200/60">
                        Versjons-historikk ({versions.length})
                        {compareSel.length > 0 && (
                          <span className="ml-2 text-amber-200/80">
                            · {compareSel.length}/2 valgt
                          </span>
                        )}
                      </div>
                      <div className="flex gap-2">
                        {compareSel.length > 0 && (
                          <button
                            data-testid="button-clear-compare"
                            className="text-xs underline text-amber-200/60"
                            onClick={() => setCompareSel([])}
                          >Nullstill</button>
                        )}
                        <button
                          data-testid="button-open-compare"
                          disabled={compareSel.length !== 2}
                          className="text-xs rounded bg-amber-500/80 text-black px-2 py-0.5 disabled:opacity-40"
                          onClick={() => setShowCompare(true)}
                        >Sammenlign valgte</button>
                      </div>
                    </div>
                    {versionsQ.isLoading && <div className="text-xs text-amber-200/50">Laster…</div>}
                    <ul className="space-y-1 max-h-64 overflow-auto">
                      {versions.map((v) => {
                        const checked = compareSel.includes(v.id);
                        return (
                        <li
                          key={v.id}
                          data-testid={`version-row-${v.versionNumber}`}
                          className={`text-xs border rounded p-2 flex justify-between gap-2 ${checked ? "border-amber-400/60 bg-amber-500/5" : "border-amber-700/20"}`}
                        >
                          <label className="flex items-start gap-2 min-w-0 cursor-pointer">
                            <input
                              type="checkbox"
                              data-testid={`checkbox-compare-${v.versionNumber}`}
                              className="mt-0.5"
                              checked={checked}
                              onChange={() => toggleCompare(v.id)}
                            />
                            <span className="min-w-0">
                              <span className="font-medium text-amber-100 block">v{v.versionNumber} — {v.title}</span>
                              <span className="text-amber-200/50 block">
                                {new Date(v.createdAt).toLocaleString("no")}
                                {" · "}{v.changedByName ?? "Ukjent"}
                                {v.changeNote ? ` · ${v.changeNote}` : ""}
                              </span>
                            </span>
                          </label>
                          <div className="flex flex-col gap-1 items-end">
                            <button
                              data-testid={`button-compare-draft-${v.versionNumber}`}
                              className="text-xs rounded bg-amber-500/20 text-amber-200 px-2 py-0.5 whitespace-nowrap"
                              onClick={() => setCompareToDraftVersion(v)}
                            >Sammenlign mot utkast</button>
                            <button
                              data-testid={`button-restore-${v.versionNumber}`}
                              className="text-xs underline text-amber-200/80 whitespace-nowrap"
                              onClick={() => restoreVersion(v)}
                            >Hent inn</button>
                          </div>
                        </li>
                        );
                      })}
                      {!versionsQ.isLoading && versions.length === 0 && (
                        <li className="text-xs text-amber-200/50">Ingen tidligere versjoner.</li>
                      )}
                    </ul>
                  </div>
                )}
                {compareToDraftVersion && draft && (() => {
                  const v = compareToDraftVersion;
                  return (
                    <div
                      data-testid="compare-draft-overlay"
                      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
                      onClick={() => setCompareToDraftVersion(null)}
                    >
                      <div
                        className="bg-zinc-950 border border-amber-700/30 rounded-lg max-w-6xl w-full max-h-[90vh] overflow-auto p-4"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center justify-between mb-3">
                          <div>
                            <div className="text-sm font-medium text-amber-100">
                              Sammenligning: v{v.versionNumber} → Nåværende utkast
                            </div>
                            <div className="text-xs text-amber-200/50">
                              Lagret versjon til venstre, nåværende utkast til høyre. Grønt = lagt til, rødt = fjernet.
                            </div>
                          </div>
                          <button
                            data-testid="button-close-compare-draft"
                            className="text-sm underline text-amber-200/70"
                            onClick={() => setCompareToDraftVersion(null)}
                          >Lukk</button>
                        </div>
                        <DiffSection
                          label="Tittel"
                          left={v.title}
                          right={draft.title}
                          testId="diff-draft-title"
                          leftLabel={`v${v.versionNumber}`}
                          rightLabel="Nåværende utkast"
                        />
                        <DiffSection
                          label="Sammendrag"
                          left={v.summary ?? ""}
                          right={draft.summary}
                          testId="diff-draft-summary"
                          leftLabel={`v${v.versionNumber}`}
                          rightLabel="Nåværende utkast"
                        />
                        <DiffSection
                          label="Innhold"
                          left={v.bodyMd}
                          right={draft.bodyMd}
                          testId="diff-draft-body"
                          leftLabel={`v${v.versionNumber}`}
                          rightLabel="Nåværende utkast"
                        />
                      </div>
                    </div>
                  );
                })()}
                {showCompare && draft.id && compareSel.length === 2 && (() => {
                  const picks = compareSel
                    .map((id) => versions.find((v) => v.id === id))
                    .filter((v): v is KbVersion => Boolean(v));
                  if (picks.length !== 2) return null;
                  const [left, right] = picks[0].versionNumber <= picks[1].versionNumber
                    ? [picks[0], picks[1]]
                    : [picks[1], picks[0]];
                  return (
                    <div
                      data-testid="compare-overlay"
                      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
                      onClick={() => setShowCompare(false)}
                    >
                      <div
                        className="bg-zinc-950 border border-amber-700/30 rounded-lg max-w-6xl w-full max-h-[90vh] overflow-auto p-4"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center justify-between mb-3">
                          <div>
                            <div className="text-sm font-medium text-amber-100">
                              Sammenligning: v{left.versionNumber} av {left.changedByName ?? "Ukjent"} → v{right.versionNumber} av {right.changedByName ?? "Ukjent"}
                            </div>
                            <div className="text-xs text-amber-200/50">
                              Eldre versjon til venstre, nyere til høyre. Grønt = lagt til, rødt = fjernet.
                            </div>
                          </div>
                          <button
                            data-testid="button-close-compare"
                            className="text-sm underline text-amber-200/70"
                            onClick={() => setShowCompare(false)}
                          >Lukk</button>
                        </div>
                        <DiffSection label="Tittel" left={left.title} right={right.title} testId="diff-title" />
                        <DiffSection label="Sammendrag" left={left.summary ?? ""} right={right.summary ?? ""} testId="diff-summary" />
                        <DiffSection label="Innhold" left={left.bodyMd} right={right.bodyMd} testId="diff-body" />
                      </div>
                    </div>
                  );
                })()}
              </div>
            </Card>
          ) : (
            <Card title="Tips">
              <div className="text-sm text-amber-200/60 space-y-2">
                <p>Skriv korte, faktabaserte artikler. Orb bruker dem som kilde i førstelinje-svar.</p>
                <p>Sett front- og språk-scope hvis artikkelen kun gjelder én butikk eller ett språk — la stå på &quot;Alle&quot; for fellesinnhold.</p>
                <p>Når du publiserer en artikkel regenereres embeddings automatisk slik at semantisk søk holder seg oppdatert.</p>
                <p>KB-gaps under viser hva Orb har søkt etter uten å finne svar — klikk &quot;Lag artikkel&quot; for å fylle hullet.</p>
              </div>
            </Card>
          )}
        </div>
      </div>
    </NerveShell>
  );
}
