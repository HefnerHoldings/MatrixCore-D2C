import i18n from "@/i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/admin-utils";
import { sanitizeHtml } from "@/lib/sanitize";
import { processWidgets } from "@/lib/article-widgets";
import { ARTICLE_PROSE_CLASSES } from "@/lib/article-styles";
import { SectionRewritePanel } from "@/components/admin/article-hub/HubExtras";
import {
  Image as ImageIcon,
  Search,
  Link2,
  ExternalLink,
  BarChart3,
  Bot,
  Layers,
  FileText,
  Wand2,
  Loader2,
  CheckCircle2,
  Eye,
  Gauge,
  X,
  Check,
  Undo2,
} from "lucide-react";

export type HubTab =
  | "innhold"
  | "bilder"
  | "seo"
  | "kilder"
  | "lenker"
  | "ytelse"
  | "kvalitet"
  | "ai-historie"
  | "varianter"
  | "review";

export const TAB_CONFIG: { key: HubTab; label: string; icon: typeof FileText }[] = [
  { key: "innhold", label: "Innhold", icon: FileText },
  { key: "bilder", label: "Bilder", icon: ImageIcon },
  { key: "seo", label: "SEO", icon: Search },
  { key: "kilder", label: "Kilder", icon: ExternalLink },
  { key: "lenker", label: "Lenker", icon: Link2 },
  { key: "ytelse", label: "Ytelse", icon: BarChart3 },
  // Task #661 — Aggregert novelty/widget-statistikk fra Task #639
  { key: "kvalitet", label: "Kvalitet", icon: Gauge },
  { key: "ai-historie", label: "AI-historie", icon: Bot },
  { key: "varianter", label: "Varianter", icon: Layers },
  { key: "review", label: "Review", icon: CheckCircle2 },
];

interface ArticleData {
  id: string;
  title: string;
  slug: string;
  content: string;
  excerpt: string | null;
  metaTitle: string | null;
  metaDescription: string | null;
  keywords: string | null;
  featuredImageUrl: string | null;
  featuredImageAlt: string | null;
  shortAnswer: string | null;
  citations: { title: string; url: string; publisher: string }[] | null;
  articleInternalLinks: { slug: string; title: string }[] | null;
  articleExternalLinks: { url: string; title: string }[] | null;
  views: number;
  seoScore: number | null;
  llmScore: number | null;
  readabilityScore: number | null;
  aiQualityScore: number | null;
  status: string;
  reviewStatus: string | null;
}

interface AuditLog {
  id: string;
  articleId?: string | null;
  action: string;
  userMessage: string | null;
  aiResponse: string | null;
  suggestionType: string | null;
  suggestionPreview: string | null;
  wasApplied: boolean;
  createdAt: string;
  metadata: string | null;
}

// Task #1849 — fix_outline / regenerate_article logger nå usage + durationMs
// + costNok inn i `aiAuditLogs.metadata` (JSON-string). Hjelperen pakker
// trygt ut feltene uten å kaste hvis raden er eldre eller har annet skjema.
interface AuditCostMeta {
  costNok: number | null;
  durationMs: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
}

function parseAuditCostMeta(metadata: string | null): AuditCostMeta {
  const empty: AuditCostMeta = { costNok: null, durationMs: null, inputTokens: null, outputTokens: null };
  if (!metadata) return empty;
  try {
    const parsed = JSON.parse(metadata) as {
      costNok?: unknown;
      durationMs?: unknown;
      usage?: { inputTokens?: unknown; outputTokens?: unknown };
    };
    const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
    return {
      costNok: num(parsed.costNok),
      durationMs: num(parsed.durationMs),
      inputTokens: num(parsed.usage?.inputTokens),
      outputTokens: num(parsed.usage?.outputTokens),
    };
  } catch {
    return empty;
  }
}

function formatDurationMs(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  const sec = ms / 1000;
  if (sec < 60) return `${sec.toFixed(sec < 10 ? 1 : 0)} s`;
  const min = Math.floor(sec / 60);
  const restSec = Math.round(sec - min * 60);
  return `${min}m ${restSec}s`;
}

// Task #2414 — Human-pass diff lagres i `aiAuditLogs.metadata` som JSON.
// `human_pass`-rader har originalHtml, polishedHtml og removedPhrases; for
// `section_rewrite` ligger samme info nestet under `humanPass`. Hjelperne
// pakker trygt ut feltene uten å kaste ved skjema-drift.
interface HumanPassRemovedPhrase {
  phrase: string;
  count: number;
  category: "filler" | "connector";
}

interface HumanPassDiffMeta {
  changed: boolean;
  removedPhrases: HumanPassRemovedPhrase[];
  originalHtml: string | null;
  polishedHtml: string | null;
  restoredPhrases: string[];
}

function parseHumanPassDiff(log: AuditLog): HumanPassDiffMeta | null {
  if (!log.metadata) return null;
  try {
    const parsed = JSON.parse(log.metadata) as Record<string, unknown>;
    const root = log.action === "human_pass" ? parsed : (parsed.humanPass as Record<string, unknown> | undefined);
    if (!root || typeof root !== "object") return null;

    const removedRaw = Array.isArray(root.removedPhrases) ? root.removedPhrases : [];
    const removedPhrases: HumanPassRemovedPhrase[] = removedRaw
      .filter((r): r is { phrase: string; count?: number; category?: string } =>
        typeof r === "object" && r !== null && typeof (r as { phrase?: unknown }).phrase === "string",
      )
      .map((r) => ({
        phrase: r.phrase,
        count: typeof r.count === "number" ? r.count : 1,
        category: r.category === "connector" ? "connector" : "filler",
      }));

    const originalKey = log.action === "human_pass" ? "originalHtml" : "originalAi";
    const polishedKey = log.action === "human_pass" ? "polishedHtml" : "polishedAi";
    const originalHtml = typeof root[originalKey] === "string" ? (root[originalKey] as string) : null;
    const polishedHtml = typeof root[polishedKey] === "string" ? (root[polishedKey] as string) : null;
    const changed = root.changed !== false && (removedPhrases.length > 0 || (originalHtml !== null && polishedHtml !== null && originalHtml !== polishedHtml));

    const restoredRaw = Array.isArray(root.restoredPhrases) ? root.restoredPhrases : [];
    const restoredPhrases: string[] = restoredRaw.filter((s): s is string => typeof s === "string");

    if (!changed && removedPhrases.length === 0) return null;
    return { changed, removedPhrases, originalHtml, polishedHtml, restoredPhrases };
  } catch {
    return null;
  }
}

// Task #2414 — Token-nivå diff (LCS) som markerer ord/fraser som er
// lagt til (grønn) eller fjernet (rød/strikethrough). Splitter på mellomrom
// og bevarer separatorene, og strippper grove HTML-tagger så diff-en
// holder seg på ord-nivå (vi viser tekst, ikke rendret HTML).
type DiffOp = { type: "equal" | "added" | "removed"; tokens: string[] };

function tokenizeForDiff(html: string): string[] {
  const text = html
    .replace(/<\/?(p|div|h[1-6]|li|ul|ol|br)[^>]*>/gi, " \n ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ");
  return text.split(/(\s+)/).filter((t) => t.length > 0);
}

function diffWords(a: string[], b: string[]): DiffOp[] {
  // Klassisk LCS via dp-tabell. Vi forventer korte tekster (artikkel-
  // avsnitt), så O(n*m) plass er greit. Ved svært lange tekster (> 4000
  // token) faller vi tilbake til en grov "alt fjernet, alt lagt til"
  // for å holde minnet i sjakk.
  const n = a.length, m = b.length;
  if (n * m > 4_000_000) {
    const ops: DiffOp[] = [];
    if (a.length) ops.push({ type: "removed", tokens: a });
    if (b.length) ops.push({ type: "added", tokens: b });
    return ops;
  }
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const ops: DiffOp[] = [];
  let i = 0, j = 0;
  const push = (type: DiffOp["type"], tok: string) => {
    const last = ops[ops.length - 1];
    if (last && last.type === type) last.tokens.push(tok);
    else ops.push({ type, tokens: [tok] });
  };
  while (i < n && j < m) {
    if (a[i] === b[j]) { push("equal", a[i]); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { push("removed", a[i]); i++; }
    else { push("added", b[j]); j++; }
  }
  while (i < n) { push("removed", a[i++]); }
  while (j < m) { push("added", b[j++]); }
  return ops;
}

function InlineWordDiff({ original, polished }: { original: string; polished: string }) {
  const ops = useMemo(() => diffWords(tokenizeForDiff(original), tokenizeForDiff(polished)), [original, polished]);
  // Skjul "equal"-segmenter som er lange uten omkringliggende endringer
  // for å holde diffen kompakt — vi viser maks ~6 tokens kontekst på hver
  // side av en endring.
  const compact: DiffOp[] = [];
  ops.forEach((op, idx) => {
    if (op.type !== "equal") { compact.push(op); return; }
    const prev = ops[idx - 1];
    const next = ops[idx + 1];
    const hasPrev = prev && prev.type !== "equal";
    const hasNext = next && next.type !== "equal";
    if (!hasPrev && !hasNext) {
      // Helt isolert equal — hopp over (vises som ellipsis hvis nødvendig).
      if (op.tokens.length > 0) compact.push({ type: "equal", tokens: ["…"] });
      return;
    }
    if (op.tokens.length <= 12) { compact.push(op); return; }
    const head = op.tokens.slice(0, hasPrev ? 6 : 0);
    const tail = op.tokens.slice(hasNext ? -6 : op.tokens.length);
    compact.push({ type: "equal", tokens: [...head, " … ", ...tail] });
  });
  return (
    <div className="font-sans text-[11px] leading-relaxed whitespace-pre-wrap break-words" data-testid="inline-word-diff">
      {compact.map((op, idx) => {
        const text = op.tokens.join("");
        if (op.type === "added") {
          return <span key={idx} className="bg-emerald-100 text-emerald-900 px-0.5" data-testid={`diff-added-${idx}`}>{text}</span>;
        }
        if (op.type === "removed") {
          return <span key={idx} className="bg-rose-100 text-rose-900 line-through decoration-rose-500 px-0.5" data-testid={`diff-removed-${idx}`}>{text}</span>;
        }
        return <span key={idx} className="text-stone-500">{text}</span>;
      })}
    </div>
  );
}

function formatCostNok(amountNok: number): string {
  // `estimateCostNok` returnerer hele NOK (Math.floor av USD×11). For små
  // beløp (< 10 kr) viser vi to desimaler så redaktørene ikke alltid ser
  // «0 kr» når en fix faktisk koster ~0,3 kr.
  if (amountNok >= 10) return `${Math.round(amountNok)} kr`;
  return `${amountNok.toFixed(2)} kr`;
}

interface Variant {
  index: number;
  title: string;
  content: string;
  excerpt: string;
  metaTitle: string;
  metaDescription: string;
  shortAnswer: string;
  angle: string;
}

export interface BlueprintOutlineSection {
  heading: string;
  level: "H2" | "H3";
}

function extractActualHeadings(html: string): BlueprintOutlineSection[] {
  if (!html) return [];
  const out: BlueprintOutlineSection[] = [];
  const re = /<(h2|h3)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const level = m[1].toUpperCase() as "H2" | "H3";
    const heading = m[2].replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
    if (heading) out.push({ heading, level });
  }
  return out;
}

function normalizeHeading(s: string): string {
  return s.toLowerCase().replace(/\s+/g, " ").trim();
}

type DiffStatus = "match" | "missing" | "added" | "reordered";

interface DiffRow {
  index: number;
  planned: BlueprintOutlineSection | null;
  actual: BlueprintOutlineSection | null;
  status: DiffStatus;
}

function buildOutlineDiff(
  planned: BlueprintOutlineSection[],
  actual: BlueprintOutlineSection[],
): DiffRow[] {
  const rows: DiffRow[] = [];
  const actualNorm = actual.map(a => normalizeHeading(a.heading));
  const usedActual = new Set<number>();

  planned.forEach((p, pIdx) => {
    const pNorm = normalizeHeading(p.heading);
    const matchIdx = actualNorm.findIndex((a, i) => !usedActual.has(i) && a === pNorm);
    if (matchIdx === -1) {
      rows.push({ index: pIdx, planned: p, actual: null, status: "missing" });
    } else {
      usedActual.add(matchIdx);
      const reordered = matchIdx !== pIdx || actual[matchIdx].level !== p.level;
      rows.push({
        index: pIdx,
        planned: p,
        actual: actual[matchIdx],
        status: reordered ? "reordered" : "match",
      });
    }
  });

  actual.forEach((a, aIdx) => {
    if (!usedActual.has(aIdx)) {
      rows.push({ index: planned.length + aIdx, planned: null, actual: a, status: "added" });
    }
  });

  return rows;
}

// Task #1848 — Forhåndsvisning av AI-foreslått disposisjons-fiks. Viser
// gjeldende vs foreslått tittel, ingress og innhold, med "Bruk endringen"
// og "Avvis"-knapper. Brukes av `OutlineDiffPanel`.
function OutlineFixPreviewDialog({
  preview,
  onApply,
  onDiscard,
  applying,
  discarding,
}: {
  preview: {
    fixed: { missing: number; added: number; reordered: number };
    current: { title: string; content: string; excerpt: string; metaTitle: string; metaDescription: string; shortAnswer: string };
    proposed: { title: string; content: string; excerpt: string; metaTitle: string; metaDescription: string; shortAnswer: string };
  };
  onApply: () => void;
  onDiscard: () => void;
  applying: boolean;
  discarding: boolean;
}) {
  const { t } = useTranslation();
  const busy = applying || discarding;
  const currentHtml = processWidgets(sanitizeHtml(preview.current.content || ""));
  const proposedHtml = processWidgets(sanitizeHtml(preview.proposed.content || ""));
  const titleChanged = preview.current.title !== preview.proposed.title;
  const excerptChanged = (preview.current.excerpt || "") !== (preview.proposed.excerpt || "");
  const metaTitleChanged = (preview.current.metaTitle || "") !== (preview.proposed.metaTitle || "");
  const metaDescChanged = (preview.current.metaDescription || "") !== (preview.proposed.metaDescription || "");

  return (
    <div
      className="fixed inset-0 z-50 bg-stone-900/60 flex items-center justify-center p-4"
      data-testid="dialog-outline-fix-preview"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white border border-stone-300 shadow-xl w-full max-w-6xl max-h-[90vh] flex flex-col">
        <div className="px-5 py-3 border-b border-stone-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Eye size={14} className="text-stone-700" />
            <span className="text-xs font-semibold uppercase tracking-wider text-stone-700">
              {t("articleHub.outlineDiff.previewHeading", "Forhåndsvis AI-fiks før den lagres")}
            </span>
            <span className="text-[10px] uppercase tracking-wider text-stone-500">
              {t("articleHub.outlineDiff.previewFixedSummary", "{{missing}} mangler · {{added}} uplanlagte · {{reordered}} rekkefølge", {
                missing: preview.fixed.missing,
                added: preview.fixed.added,
                reordered: preview.fixed.reordered,
              })}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onDiscard}
              disabled={busy}
              className="px-3 py-1.5 border border-stone-300 bg-white hover:bg-stone-50 disabled:opacity-50 inline-flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-stone-700"
              data-testid="button-discard-outline-fix"
            >
              {discarding ? <Loader2 size={12} className="animate-spin" /> : <X size={12} />}
              {t("articleHub.outlineDiff.discardButton", "Avvis")}
            </button>
            <button
              type="button"
              onClick={onApply}
              disabled={busy}
              className="px-3 py-1.5 bg-[#D4AF37] hover:bg-[#C4A030] disabled:opacity-50 inline-flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-stone-900"
              data-testid="button-apply-outline-fix"
            >
              {applying ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
              {t("articleHub.outlineDiff.applyButton", "Bruk endringen")}
            </button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-0 divide-x divide-stone-200">
            {[
              { side: "current" as const, label: t("articleHub.outlineDiff.previewCurrent", "Nåværende artikkel"), data: preview.current, html: currentHtml },
              { side: "proposed" as const, label: t("articleHub.outlineDiff.previewProposed", "AI-forslag"), data: preview.proposed, html: proposedHtml },
            ].map(col => (
              <div key={col.side} className="p-5 space-y-3" data-testid={`preview-side-${col.side}`}>
                <div className="text-[10px] uppercase tracking-wider text-stone-500">{col.label}</div>
                <div>
                  <div className={`text-xs uppercase tracking-wider mb-1 ${titleChanged ? "text-amber-700" : "text-stone-400"}`}>
                    {t("articleHub.outlineDiff.previewTitle", "Tittel")}
                  </div>
                  <h3 className="text-lg font-serif text-stone-900" data-testid={`preview-title-${col.side}`}>{col.data.title}</h3>
                </div>
                {col.data.excerpt && (
                  <div>
                    <div className={`text-xs uppercase tracking-wider mb-1 ${excerptChanged ? "text-amber-700" : "text-stone-400"}`}>
                      {t("articleHub.outlineDiff.previewExcerpt", "Ingress")}
                    </div>
                    <p className="text-sm text-stone-700 leading-relaxed" data-testid={`preview-excerpt-${col.side}`}>{col.data.excerpt}</p>
                  </div>
                )}
                {(col.data.metaTitle || col.data.metaDescription) && (
                  <div className="space-y-1">
                    {col.data.metaTitle && (
                      <div>
                        <div className={`text-[10px] uppercase tracking-wider ${metaTitleChanged ? "text-amber-700" : "text-stone-400"}`}>
                          {t("articleHub.outlineDiff.previewMetaTitle", "Meta-tittel")}
                        </div>
                        <div className="text-xs text-stone-600" data-testid={`preview-meta-title-${col.side}`}>{col.data.metaTitle}</div>
                      </div>
                    )}
                    {col.data.metaDescription && (
                      <div>
                        <div className={`text-[10px] uppercase tracking-wider ${metaDescChanged ? "text-amber-700" : "text-stone-400"}`}>
                          {t("articleHub.outlineDiff.previewMetaDescription", "Meta-beskrivelse")}
                        </div>
                        <div className="text-xs text-stone-600" data-testid={`preview-meta-desc-${col.side}`}>{col.data.metaDescription}</div>
                      </div>
                    )}
                  </div>
                )}
                <div>
                  <div className="text-xs uppercase tracking-wider text-stone-400 mb-1">
                    {t("articleHub.outlineDiff.previewBody", "Innhold")}
                  </div>
                  <article
                    className={`${ARTICLE_PROSE_CLASSES} max-h-[55vh] overflow-y-auto border border-stone-200 p-4 bg-stone-50/30`}
                    dangerouslySetInnerHTML={{ __html: col.html }}
                    data-testid={`preview-body-${col.side}`}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function OutlineDiffPanel({
  planned,
  actual,
  articleId,
}: {
  planned: BlueprintOutlineSection[];
  actual: BlueprintOutlineSection[];
  articleId: string;
}) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const diff = buildOutlineDiff(planned, actual);
  const missingCount = diff.filter(r => r.status === "missing").length;
  const addedCount = diff.filter(r => r.status === "added").length;
  const reorderedCount = diff.filter(r => r.status === "reordered").length;
  const matchCount = diff.filter(r => r.status === "match").length;
  const totalDeviations = missingCount + addedCount + reorderedCount;

  // Task #1848 — forhåndsvisnings-state. Etter `fixOutlineMutation` har
  // returnert et preview-resultat, lagrer vi forslaget her og viser en
  // dialog med "Bruk endringen" og "Avvis"-knapper. Først ved godkjenning
  // skrives det til DB-en.
  type OutlineProposal = {
    title: string;
    content: string;
    excerpt: string;
    metaTitle: string;
    metaDescription: string;
    shortAnswer: string;
  };
  type OutlinePreviewResult = {
    success: boolean;
    preview: true;
    fixed: { missing: number; added: number; reordered: number };
    current: OutlineProposal;
    proposed: OutlineProposal;
  };
  const [preview, setPreview] = useState<OutlinePreviewResult | null>(null);

  // Task #1783 / #1848 — bygg request-payload med kun avvikende rader, og
  // ber alltid om preview først slik at redaktøren kan godkjenne/avvise.
  const fixOutlineMutation = useMutation({
    mutationFn: async () => {
      const missing = diff.filter(r => r.status === "missing" && r.planned).map(r => r.planned!);
      const added = diff.filter(r => r.status === "added" && r.actual).map(r => r.actual!);
      const reordered = diff.filter(r => r.status === "reordered" && r.planned).map(r => r.planned!);
      return apiRequest<OutlinePreviewResult>(
        `/api/admin/article-hub/${articleId}/fix-outline`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ plannedOutline: planned, missing, added, reordered, preview: true }),
        },
      );
    },
    onSuccess: (result) => {
      setPreview(result);
    },
    onError: (err) =>
      toast({
        title: t("articleHub.outlineDiff.fixFailedTitle", "Kunne ikke fikse disposisjonen"),
        description: String(err),
        variant: "destructive",
      }),
  });

  const applyMutation = useMutation({
    mutationFn: async () => {
      if (!preview) throw new Error(i18n.t("adminI18n.hubTabs.ingenForhaandsvisning", "Ingen forhåndsvisning"));
      return apiRequest<{ success: boolean; title: string }>(
        `/api/admin/article-hub/${articleId}/fix-outline/apply`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ proposed: preview.proposed, fixed: preview.fixed }),
        },
      );
    },
    onSuccess: () => {
      const f = preview?.fixed ?? { missing: 0, added: 0, reordered: 0 };
      toast({
        title: t("articleHub.outlineDiff.fixSuccessTitle", "Disposisjon fikset"),
        description: t(
          "articleHub.outlineDiff.fixSuccessDesc",
          "AI rettet {{missing}} manglende, {{added}} uplanlagte og {{reordered}} feilplasserte seksjoner.",
          { missing: f.missing, added: f.added, reordered: f.reordered },
        ),
      });
      setPreview(null);
      queryClient.invalidateQueries({ queryKey: ["article-hub", articleId] });
      queryClient.invalidateQueries({ queryKey: ["article-hub-quality-stats"] });
    },
    onError: (err) =>
      toast({
        title: t("articleHub.outlineDiff.applyFailedTitle", "Kunne ikke anvende forslaget"),
        description: String(err),
        variant: "destructive",
      }),
  });

  const discardMutation = useMutation({
    mutationFn: async () => {
      if (!preview) return { success: true };
      return apiRequest<{ success: boolean }>(
        `/api/admin/article-hub/${articleId}/fix-outline/discard`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            proposedTitle: preview.proposed.title,
            proposedExcerpt: preview.proposed.excerpt,
            fixed: preview.fixed,
          }),
        },
      );
    },
    onSuccess: () => {
      toast({
        title: t("articleHub.outlineDiff.discardedTitle", "Forslag forkastet"),
        description: t(
          "articleHub.outlineDiff.discardedDesc",
          "AI-forslaget ble ikke skrevet til artikkelen. Avvisningen er logget.",
        ),
      });
      setPreview(null);
      queryClient.invalidateQueries({ queryKey: ["article-hub", articleId] });
    },
    onError: (err) => {
      toast({
        title: t("articleHub.outlineDiff.discardFailedTitle", "Kunne ikke logge avvisning"),
        description: String(err),
        variant: "destructive",
      });
      setPreview(null);
    },
  });

  const statusStyles: Record<DiffStatus, { row: string; badge: string; label: string }> = {
    match: {
      row: "bg-emerald-50/40",
      badge: "bg-emerald-50 text-emerald-700 border-emerald-200",
      label: t("articleHub.outlineDiff.statusMatch", "Lik"),
    },
    missing: {
      row: "bg-red-50/40",
      badge: "bg-red-50 text-red-700 border-red-200",
      label: t("articleHub.outlineDiff.statusMissing", "Mangler"),
    },
    added: {
      row: "bg-amber-50/40",
      badge: "bg-amber-50 text-amber-700 border-amber-200",
      label: t("articleHub.outlineDiff.statusAdded", "Lagt til"),
    },
    reordered: {
      row: "bg-blue-50/40",
      badge: "bg-blue-50 text-blue-700 border-blue-200",
      label: t("articleHub.outlineDiff.statusReordered", "Endret rekkefølge"),
    },
  };

  return (
    <div className="bg-white border border-stone-200" data-testid="panel-outline-diff">
      <div className="px-4 py-3 border-b border-stone-200 flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2">
          <FileText size={14} className="text-stone-700" />
          <span className="text-xs font-semibold uppercase tracking-wider text-stone-700">
            {t("articleHub.outlineDiff.heading", "Disposisjon vs. faktisk struktur")}
          </span>
        </div>
        <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider">
          <span className="px-1.5 py-0.5 border border-emerald-200 bg-emerald-50 text-emerald-700" data-testid="badge-outline-match-count">
            {t("articleHub.outlineDiff.summaryMatch", "Lik: {{count}}", { count: matchCount })}
          </span>
          <span className="px-1.5 py-0.5 border border-red-200 bg-red-50 text-red-700" data-testid="badge-outline-missing-count">
            {t("articleHub.outlineDiff.summaryMissing", "Mangler: {{count}}", { count: missingCount })}
          </span>
          <span className="px-1.5 py-0.5 border border-amber-200 bg-amber-50 text-amber-700" data-testid="badge-outline-added-count">
            {t("articleHub.outlineDiff.summaryAdded", "Lagt til: {{count}}", { count: addedCount })}
          </span>
          <span className="px-1.5 py-0.5 border border-blue-200 bg-blue-50 text-blue-700" data-testid="badge-outline-reordered-count">
            {t("articleHub.outlineDiff.summaryReordered", "Rekkefølge: {{count}}", { count: reorderedCount })}
          </span>
          {totalDeviations > 0 && (
            <button
              type="button"
              onClick={() => fixOutlineMutation.mutate()}
              disabled={fixOutlineMutation.isPending || !!preview}
              className="ml-2 px-2 py-1 bg-[#D4AF37] text-stone-900 hover:bg-[#C4A030] disabled:opacity-50 inline-flex items-center gap-1 text-[10px] uppercase tracking-wider"
              data-testid="button-fix-outline"
              title={t("articleHub.outlineDiff.fixTooltip", "Be AI foreslå en disposisjon-fiks. Du får forhåndsvise før det skrives til artikkelen.")}
            >
              {fixOutlineMutation.isPending ? <Loader2 size={10} className="animate-spin" /> : <Wand2 size={10} />}
              {t("articleHub.outlineDiff.fixButton", "Fiks avvik ({{count}})", { count: totalDeviations })}
            </button>
          )}
        </div>
      </div>
      {preview && (
        <OutlineFixPreviewDialog
          preview={preview}
          onApply={() => applyMutation.mutate()}
          onDiscard={() => discardMutation.mutate()}
          applying={applyMutation.isPending}
          discarding={discardMutation.isPending}
        />
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left text-[10px] uppercase tracking-wider text-stone-500 border-b border-stone-200">
              <th className="px-4 py-2 w-10">#</th>
              <th className="px-4 py-2">{t("articleHub.outlineDiff.colPlanned", "Planlagt (blueprint)")}</th>
              <th className="px-4 py-2">{t("articleHub.outlineDiff.colActual", "Faktisk (artikkel)")}</th>
              <th className="px-4 py-2 w-32">{t("articleHub.outlineDiff.colStatus", "Status")}</th>
            </tr>
          </thead>
          <tbody>
            {diff.map((row, i) => {
              const s = statusStyles[row.status];
              return (
                <tr
                  key={i}
                  className={`border-b border-stone-100 last:border-b-0 ${s.row}`}
                  data-testid={`row-outline-diff-${i}`}
                >
                  <td className="px-4 py-2 text-stone-400 align-top">{i + 1}</td>
                  <td className="px-4 py-2 align-top">
                    {row.planned ? (
                      <div>
                        <span className="text-[10px] uppercase tracking-wider text-stone-400 mr-2">{row.planned.level}</span>
                        <span className="text-stone-800">{row.planned.heading}</span>
                      </div>
                    ) : (
                      <span className="text-stone-300 italic">{t("articleHub.outlineDiff.emptyPlanned", "— ikke planlagt —")}</span>
                    )}
                  </td>
                  <td className="px-4 py-2 align-top">
                    {row.actual ? (
                      <div>
                        <span className="text-[10px] uppercase tracking-wider text-stone-400 mr-2">{row.actual.level}</span>
                        <span className="text-stone-800">{row.actual.heading}</span>
                      </div>
                    ) : (
                      <span className="text-stone-300 italic">{t("articleHub.outlineDiff.emptyActual", "— ikke skrevet —")}</span>
                    )}
                  </td>
                  <td className="px-4 py-2 align-top">
                    <span className={`inline-block px-1.5 py-0.5 border text-[10px] uppercase tracking-wider ${s.badge}`} data-testid={`badge-outline-status-${i}`}>
                      {s.label}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function ContentTab({
  article,
  blueprintOutline,
  onSectionRewritten,
  auditLogs,
  onJumpToHistory,
}: {
  article: ArticleData;
  blueprintOutline?: BlueprintOutlineSection[] | null;
  onSectionRewritten?: (newHtml: string) => void;
  auditLogs?: AuditLog[];
  onJumpToHistory?: (logId: string) => void;
}) {
  const html = processWidgets(sanitizeHtml(article.content));
  const actualHeadings = blueprintOutline && blueprintOutline.length > 0
    ? extractActualHeadings(article.content || "")
    : [];
  const showOutlineDiff = !!blueprintOutline && blueprintOutline.length > 0;
  return (
    <div className="space-y-4" data-testid="tab-innhold">
      <HumanPassInlineBanner
        articleId={article.id}
        auditLogs={auditLogs ?? []}
        onJumpToHistory={onJumpToHistory}
      />
      <div className="bg-white border border-stone-200">
        <div className="px-6 py-4 border-b border-stone-200 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-2xl font-serif text-stone-900">{article.title}</h2>
            {article.excerpt && (
              <p className="text-sm text-stone-600 mt-2 leading-relaxed">{article.excerpt}</p>
            )}
          </div>
          <div className="shrink-0">
            <SectionRewritePanel
              articleId={article.id}
              fullContent={article.content}
              onContentReplaced={(newFull) => onSectionRewritten?.(newFull)}
            />
          </div>
        </div>
        <div className="px-6 py-6 max-h-[calc(100vh-220px)] overflow-y-auto">
          <article className={ARTICLE_PROSE_CLASSES} dangerouslySetInnerHTML={{ __html: html }} />
        </div>
      </div>
      {showOutlineDiff && (
        <OutlineDiffPanel planned={blueprintOutline!} actual={actualHeadings} articleId={article.id} />
      )}
    </div>
  );
}

// Task #2431 — Inline-banner i Innholds-fanen som viser hvor mange fyllord
// human-pass fjernet sist, lar redaktøren hoppe direkte til diffen i
// AI-historie-fanen, og tilbyr Tilbakestill rett fra editor-konteksten.
// Henter siste `human_pass`-rad med fjernede fraser fra `auditLogs`.
function HumanPassInlineBanner({
  articleId,
  auditLogs,
  onJumpToHistory,
}: {
  articleId: string;
  auditLogs: AuditLog[];
  onJumpToHistory?: (logId: string) => void;
}) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const latest = useMemo(() => {
    const candidates = auditLogs
      .filter((l) => l.action === "human_pass")
      .map((l) => ({ log: l, diff: parseHumanPassDiff(l) }))
      .filter((x): x is { log: AuditLog; diff: HumanPassDiffMeta } =>
        x.diff !== null && x.diff.removedPhrases.length > 0,
      );
    if (candidates.length === 0) return null;
    candidates.sort((a, b) => new Date(b.log.createdAt).getTime() - new Date(a.log.createdAt).getTime());
    return candidates[0];
  }, [auditLogs]);

  const rollback = useMutation({
    mutationFn: async (auditId: string) =>
      apiRequest(`/api/admin/article-hub/${articleId}/human-pass/${auditId}/rollback`, {
        method: "POST",
      }),
    onSuccess: () => {
      toast({
        title: t("articleHub.aiHistoryTab.rollbackOk", "Tilbakestilt"),
        description: t("articleHub.aiHistoryTab.rollbackOkDesc", "AI-originalen er gjenopprettet"),
      });
      queryClient.invalidateQueries({ queryKey: ["article-hub", articleId] });
    },
    onError: (err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      toast({
        title: t("articleHub.aiHistoryTab.rollbackFailed", "Kunne ikke tilbakestille"),
        description: msg,
        variant: "destructive",
      });
    },
  });

  // Task #2434 — Tilbakestill kun ÉN fjernet frase fra dette human-passet.
  // Frasen kan klikkes direkte på chip-en så redaktøren slipper å rulle hele
  // passet tilbake bare for å beholde ett enkelt fyllord.
  const rollbackPhrase = useMutation({
    mutationFn: async (vars: { auditId: string; phrase: string }) =>
      apiRequest(`/api/admin/article-hub/${articleId}/human-pass/${vars.auditId}/rollback-phrase`, {
        method: "POST",
        body: JSON.stringify({ phrase: vars.phrase }),
      }),
    onSuccess: (_data, vars) => {
      toast({
        title: t("articleHub.aiHistoryTab.phraseRollbackOk", "Frase tilbakestilt"),
        description: t("articleHub.aiHistoryTab.phraseRollbackOkDesc", "«{{phrase}}» er satt tilbake i artikkelen", { phrase: vars.phrase }),
      });
      queryClient.invalidateQueries({ queryKey: ["article-hub", articleId] });
    },
    onError: (err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      toast({
        title: t("articleHub.aiHistoryTab.phraseRollbackFailed", "Kunne ikke tilbakestille frasen"),
        description: msg,
        variant: "destructive",
      });
    },
  });

  if (!latest) return null;

  const { log, diff } = latest;
  const totalRemoved = diff.removedPhrases.reduce((sum, r) => sum + r.count, 0);
  const canRollback = diff.originalHtml !== null && diff.polishedHtml !== null;
  const restoredSet = new Set(diff.restoredPhrases);
  const isPhraseBusy = (phrase: string) =>
    rollbackPhrase.isPending
    && rollbackPhrase.variables?.auditId === log.id
    && rollbackPhrase.variables?.phrase === phrase;

  return (
    <div
      className="border border-amber-200 bg-amber-50 px-4 py-3"
      data-testid="banner-human-pass-removed"
    >
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="flex items-start gap-2 min-w-0">
          <Wand2 size={14} className="text-amber-700 mt-0.5 shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-semibold text-amber-900">
              {t("articleHub.contentTab.humanPassBannerTitle", "Human-pass fjernet {{count}} fyllord", { count: totalRemoved })}
            </div>
            <div
              className="mt-1 flex flex-wrap gap-1"
              data-testid="banner-human-pass-phrases"
            >
              {diff.removedPhrases.slice(0, 8).map((r, idx) => {
                const isRestored = restoredSet.has(r.phrase);
                const busy = isPhraseBusy(r.phrase);
                return (
                  <span
                    key={`bnr-${log.id}-${idx}`}
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] border ${
                      isRestored
                        ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                        : r.category === "connector"
                          ? "border-amber-300 bg-white text-amber-800"
                          : "border-rose-200 bg-white text-rose-800"
                    }`}
                    data-testid={`banner-human-pass-phrase-${idx}`}
                  >
                    <X size={9} />
                    <span className={isRestored ? "" : "line-through decoration-stone-500"}>«{r.phrase}»</span>
                    {r.count > 1 && <span className="opacity-70">×{r.count}</span>}
                    {canRollback && !isRestored && (
                      <button
                        type="button"
                        onClick={() => rollbackPhrase.mutate({ auditId: log.id, phrase: r.phrase })}
                        disabled={busy || rollback.isPending}
                        className="ml-0.5 inline-flex items-center justify-center rounded-sm hover:bg-amber-200/70 disabled:opacity-50 p-0.5"
                        title={t("articleHub.aiHistoryTab.restorePhraseTitle", "Sett tilbake denne frasen")}
                        aria-label={t("articleHub.aiHistoryTab.restorePhraseAria", "Sett tilbake «{{phrase}}»", { phrase: r.phrase })}
                        data-testid={`button-banner-restore-phrase-${idx}`}
                      >
                        {busy
                          ? <Loader2 size={9} className="animate-spin" />
                          : <Undo2 size={9} />}
                      </button>
                    )}
                    {isRestored && (
                      <span
                        className="text-[9px] uppercase tracking-wider text-emerald-700"
                        data-testid={`banner-human-pass-phrase-restored-${idx}`}
                      >
                        {t("articleHub.aiHistoryTab.phraseRestoredBadge", "tilbake")}
                      </span>
                    )}
                  </span>
                );
              })}
              {diff.removedPhrases.length > 8 && (
                <span className="text-[10px] text-amber-800 px-1 py-0.5">
                  +{diff.removedPhrases.length - 8}
                </span>
              )}
            </div>
            <div className="text-[10px] text-amber-800/80 mt-1">
              {new Date(log.createdAt).toLocaleString("nb-NO")}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {onJumpToHistory && (
            <button
              type="button"
              onClick={() => onJumpToHistory(log.id)}
              className="text-[11px] px-2 py-1 border border-amber-300 bg-white hover:bg-amber-100 inline-flex items-center gap-1"
              data-testid="button-banner-jump-to-diff"
            >
              <Eye size={11} />
              {t("articleHub.contentTab.humanPassBannerShowDiff", "Vis diff i historikk")}
            </button>
          )}
          {canRollback && (
            <button
              type="button"
              onClick={() => rollback.mutate(log.id)}
              disabled={rollback.isPending}
              className="text-[11px] px-2 py-1 border border-amber-400 bg-amber-100 hover:bg-amber-200 disabled:opacity-50 inline-flex items-center gap-1"
              data-testid="button-banner-rollback"
            >
              {rollback.isPending
                ? <Loader2 size={11} className="animate-spin" />
                : <Undo2 size={11} />}
              {t("articleHub.aiHistoryTab.rollback", "Tilbakestill")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

interface VariantsResponse {
  sections: Array<{
    sectionIndex: number;
    sectionHeading: string | null;
    variants: Array<{
      id: string;
      imageType: string | null;
      imageUrl: string;
      altText: string | null;
      qualityScore: number | null;
      costNok: number | null;
      isSelected: boolean;
      similarityWarning: number | null;
    }>;
  }>;
}

export function ImagesTab({ article }: { article: ArticleData }) {
  const { t } = useTranslation();
  const contextualMatches = (article.content.match(/<img[^>]+src="([^"]+)"[^>]*>/gi) || []).map(m => {
    const src = m.match(/src="([^"]+)"/)?.[1] || "";
    const alt = m.match(/alt="([^"]*)"/)?.[1] || "";
    return { src, alt };
  });

  const { data: variantsData } = useQuery<VariantsResponse>({
    queryKey: ["image-variants", article.id],
    queryFn: () => apiRequest<VariantsResponse>(`/api/articles/${article.id}/image-variants`),
  });

  const heroVariants = (variantsData?.sections || [])
    .filter(s => s.sectionIndex === -1 || s.variants.some(v => v.imageType === "featured"))
    .flatMap(s => s.variants);
  const sectionVariants = (variantsData?.sections || [])
    .filter(s => s.sectionIndex !== -1 && !s.variants.some(v => v.imageType === "featured"))
    .flatMap(s => s.variants);

  const heroCost = heroVariants.reduce((sum, v) => sum + (v.costNok || 0), 0);
  const sectionCost = sectionVariants.reduce((sum, v) => sum + (v.costNok || 0), 0);

  return (
    <div className="space-y-4" data-testid="tab-bilder">
      {variantsData && (heroVariants.length > 0 || sectionVariants.length > 0) && (
        <div className="bg-white border border-stone-200" data-testid="panel-image-cost-summary">
          <div className="px-4 py-3 border-b border-stone-200 flex items-center gap-2">
            <ImageIcon size={14} className="text-[#D4AF37]" />
            <span className="text-xs font-semibold uppercase tracking-wider text-stone-700">Bilde-AI 2.0 — kost denne artikkelen</span>
          </div>
          <div className="grid grid-cols-2 gap-px bg-stone-100">
            <div className="bg-white p-4" data-testid="cost-hero">
              <div className="text-[10px] uppercase tracking-wider text-stone-500">Hovedbilde-varianter</div>
              <div className="text-lg font-semibold text-stone-900 mt-1">{heroCost.toLocaleString("nb-NO")} kr</div>
              <div className="text-[10px] text-stone-400 mt-0.5">{heroVariants.length} variant(er)</div>
            </div>
            <div className="bg-white p-4" data-testid="cost-sections">
              <div className="text-[10px] uppercase tracking-wider text-stone-500">Seksjon-varianter</div>
              <div className="text-lg font-semibold text-stone-900 mt-1">{sectionCost.toLocaleString("nb-NO")} kr</div>
              <div className="text-[10px] text-stone-400 mt-0.5">{sectionVariants.length} variant(er)</div>
            </div>
          </div>
        </div>
      )}

      <div className="bg-white border border-stone-200">
        <div className="px-4 py-3 border-b border-stone-200 flex items-center gap-2">
          <ImageIcon size={14} className="text-stone-700" />
          <span className="text-xs font-semibold uppercase tracking-wider text-stone-700">{t("articleHub.imagesTab.featured", "Forsidebilde")}</span>
        </div>
        <div className="p-4">
          {article.featuredImageUrl ? (
            <div className="space-y-2">
              <img src={article.featuredImageUrl} alt={article.featuredImageAlt || ""} className="w-full max-w-md border border-stone-200" data-testid="img-featured" />
              <p className="text-xs text-stone-500">{article.featuredImageAlt || t("articleHub.imagesTab.missingAlt", "Mangler alt-tekst")}</p>
            </div>
          ) : (
            <p className="text-sm text-stone-400">{t("articleHub.imagesTab.noFeatured", "Ingen forsidebilde")}</p>
          )}
        </div>
      </div>

      {heroVariants.length > 0 && (
        <div className="bg-white border border-stone-200" data-testid="panel-hero-variants">
          <div className="px-4 py-3 border-b border-stone-200 flex items-center gap-2">
            <ImageIcon size={14} className="text-[#D4AF37]" />
            <span className="text-xs font-semibold uppercase tracking-wider text-stone-700">Hovedbilde-varianter ({heroVariants.length})</span>
          </div>
          <div className="p-4 grid grid-cols-2 md:grid-cols-3 gap-3">
            {heroVariants.map(v => (
              <div key={v.id} className={`border-2 ${v.isSelected ? "border-[#D4AF37]" : "border-stone-200"} relative`} data-testid={`hero-variant-${v.id}`}>
                <img src={v.imageUrl} alt={v.altText || ""} className="w-full aspect-square object-cover" loading="lazy" />
                {v.isSelected && (
                  <div className="absolute top-1 left-1 bg-[#D4AF37] text-[#1C1C1C] px-1.5 py-0.5 text-[9px] font-bold">VALGT</div>
                )}
                {v.qualityScore !== null && (
                  <div className="absolute bottom-1 right-1 bg-black/70 text-white px-1.5 py-0.5 text-[9px]">{v.qualityScore}</div>
                )}
                {v.costNok !== null && (
                  <div className="absolute bottom-1 left-1 bg-black/70 text-white px-1.5 py-0.5 text-[9px]">{v.costNok} kr</div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="bg-white border border-stone-200">
        <div className="px-4 py-3 border-b border-stone-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ImageIcon size={14} className="text-stone-700" />
            <span className="text-xs font-semibold uppercase tracking-wider text-stone-700">{t("articleHub.imagesTab.contentImages", "Innholdsbilder ({{count}})", { count: contextualMatches.length })}</span>
          </div>
        </div>
        <div className="p-4">
          {contextualMatches.length === 0 ? (
            <p className="text-sm text-stone-400">{t("articleHub.imagesTab.noContentImages", "Ingen innholdsbilder")}</p>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
              {contextualMatches.map((img, idx) => (
                <div key={idx} className="space-y-1" data-testid={`img-contextual-${idx}`}>
                  <img src={img.src} alt={img.alt} className="w-full border border-stone-200" />
                  <p className="text-[10px] text-stone-500 truncate" title={img.alt}>{img.alt || t("articleHub.imagesTab.missingAltShort", "Mangler alt")}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function SeoTab({ article }: { article: ArticleData }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-4" data-testid="tab-seo">
      <div className="bg-white border border-stone-200">
        <div className="px-4 py-3 border-b border-stone-200 flex items-center gap-2">
          <Search size={14} className="text-stone-700" />
          <span className="text-xs font-semibold uppercase tracking-wider text-stone-700">{t("articleHub.seoTab.metaHeading", "SEO Meta")}</span>
        </div>
        <dl className="p-4 space-y-3">
          <div>
            <dt className="text-[10px] uppercase tracking-wider text-stone-500 mb-1">{t("articleHub.seoTab.metaTitle", "Meta-tittel")}</dt>
            <dd className="text-sm text-stone-800" data-testid="text-meta-title">{article.metaTitle || "—"}</dd>
            <p className="text-[10px] text-stone-400 mt-0.5">{t("articleHub.seoTab.chars", "{{count}} tegn", { count: article.metaTitle?.length || 0 })}</p>
          </div>
          <div>
            <dt className="text-[10px] uppercase tracking-wider text-stone-500 mb-1">{t("articleHub.seoTab.metaDescription", "Meta-beskrivelse")}</dt>
            <dd className="text-sm text-stone-800" data-testid="text-meta-description">{article.metaDescription || "—"}</dd>
            <p className="text-[10px] text-stone-400 mt-0.5">{t("articleHub.seoTab.chars", "{{count}} tegn", { count: article.metaDescription?.length || 0 })}</p>
          </div>
          <div>
            <dt className="text-[10px] uppercase tracking-wider text-stone-500 mb-1">{t("articleHub.seoTab.keywords", "Nøkkelord")}</dt>
            <dd className="text-sm text-stone-800" data-testid="text-keywords">{article.keywords || "—"}</dd>
          </div>
          <div>
            <dt className="text-[10px] uppercase tracking-wider text-stone-500 mb-1">{t("articleHub.seoTab.shortAnswer", "Kort svar (LLM)")}</dt>
            <dd className="text-sm text-stone-800 leading-relaxed" data-testid="text-short-answer">{article.shortAnswer || "—"}</dd>
          </div>
        </dl>
      </div>

      <div className="bg-white border border-stone-200">
        <div className="px-4 py-3 border-b border-stone-200">
          <span className="text-xs font-semibold uppercase tracking-wider text-stone-700">{t("articleHub.seoTab.scoresHeading", "Score-oversikt")}</span>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-px bg-stone-100">
          {[
            { label: t("articleHub.seoTab.scoreSeo", "SEO"), value: article.seoScore },
            { label: t("articleHub.seoTab.scoreReadability", "Lesbarhet"), value: article.readabilityScore },
            { label: t("articleHub.seoTab.scoreLlm", "LLM"), value: article.llmScore },
            { label: t("articleHub.seoTab.scoreAiQuality", "AI-kvalitet"), value: article.aiQualityScore },
          ].map(s => (
            <div key={s.label} className="bg-white p-4 text-center" data-testid={`score-${s.label}`}>
              <div className="text-2xl font-bold text-stone-900">{s.value ?? "—"}</div>
              <div className="text-[10px] uppercase tracking-wider text-stone-500 mt-1">{s.label}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function SourcesTab({ article }: { article: ArticleData }) {
  const { t } = useTranslation();
  const citations = article.citations || [];
  return (
    <div className="bg-white border border-stone-200" data-testid="tab-kilder">
      <div className="px-4 py-3 border-b border-stone-200 flex items-center gap-2">
        <ExternalLink size={14} className="text-stone-700" />
        <span className="text-xs font-semibold uppercase tracking-wider text-stone-700">{t("articleHub.sourcesTab.heading", "Kilder ({{count}})", { count: citations.length })}</span>
      </div>
      <div className="p-4">
        {citations.length === 0 ? (
          <p className="text-sm text-stone-400">{t("articleHub.sourcesTab.empty", "Ingen kilder oppgitt")}</p>
        ) : (
          <ul className="space-y-2">
            {citations.map((c, idx) => (
              <li key={idx} className="border border-stone-200 px-3 py-2" data-testid={`citation-${idx}`}>
                <a href={c.url} target="_blank" rel="noopener noreferrer" className="text-sm text-stone-900 hover:underline block">
                  {c.title}
                </a>
                <p className="text-[11px] text-stone-500 mt-0.5">{c.publisher}</p>
                <p className="text-[10px] text-stone-400 truncate mt-0.5">{c.url}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export function LinksTab({ article }: { article: ArticleData }) {
  const { t } = useTranslation();
  const internal = article.articleInternalLinks || [];
  const external = article.articleExternalLinks || [];

  return (
    <div className="space-y-4" data-testid="tab-lenker">
      <div className="bg-white border border-stone-200">
        <div className="px-4 py-3 border-b border-stone-200 flex items-center gap-2">
          <Link2 size={14} className="text-stone-700" />
          <span className="text-xs font-semibold uppercase tracking-wider text-stone-700">{t("articleHub.linksTab.internalHeading", "Interne lenker ({{count}})", { count: internal.length })}</span>
        </div>
        <div className="p-4">
          {internal.length === 0 ? (
            <p className="text-sm text-stone-400">{t("articleHub.linksTab.internalEmpty", "Ingen interne lenker")}</p>
          ) : (
            <ul className="space-y-1">
              {internal.map((l, idx) => (
                <li key={idx} className="text-sm flex items-center justify-between border-b border-stone-100 py-1.5" data-testid={`link-internal-${idx}`}>
                  <span className="text-stone-800">{l.title}</span>
                  <code className="text-[10px] text-stone-400">/{l.slug}</code>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="bg-white border border-stone-200">
        <div className="px-4 py-3 border-b border-stone-200 flex items-center gap-2">
          <ExternalLink size={14} className="text-stone-700" />
          <span className="text-xs font-semibold uppercase tracking-wider text-stone-700">{t("articleHub.linksTab.externalHeading", "Eksterne lenker ({{count}})", { count: external.length })}</span>
        </div>
        <div className="p-4">
          {external.length === 0 ? (
            <p className="text-sm text-stone-400">{t("articleHub.linksTab.externalEmpty", "Ingen eksterne lenker")}</p>
          ) : (
            <ul className="space-y-1">
              {external.map((l, idx) => (
                <li key={idx} className="text-sm flex items-center justify-between border-b border-stone-100 py-1.5" data-testid={`link-external-${idx}`}>
                  <span className="text-stone-800">{l.title}</span>
                  <a href={l.url} target="_blank" rel="noopener noreferrer" className="text-[10px] text-stone-400 hover:text-stone-700 truncate max-w-[260px]">{l.url}</a>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

export function PerformanceTab({ article, viewCount }: { article: ArticleData; viewCount: number }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-4" data-testid="tab-ytelse">
      <div className="bg-white border border-stone-200">
        <div className="px-4 py-3 border-b border-stone-200 flex items-center gap-2">
          <BarChart3 size={14} className="text-stone-700" />
          <span className="text-xs font-semibold uppercase tracking-wider text-stone-700">{t("articleHub.perfTab.trafficHeading", "Trafikk")}</span>
        </div>
        <div className="grid grid-cols-3 gap-px bg-stone-100">
          <div className="bg-white p-4 text-center" data-testid="metric-views">
            <div className="text-2xl font-bold text-stone-900">{viewCount}</div>
            <div className="text-[10px] uppercase tracking-wider text-stone-500 mt-1">{t("articleHub.perfTab.views", "Visninger")}</div>
          </div>
          <div className="bg-white p-4 text-center" data-testid="metric-status">
            <div className="text-sm font-semibold text-stone-900">{article.status}</div>
            <div className="text-[10px] uppercase tracking-wider text-stone-500 mt-1">{t("articleHub.perfTab.status", "Status")}</div>
          </div>
          <div className="bg-white p-4 text-center" data-testid="metric-review">
            <div className="text-sm font-semibold text-stone-900">{article.reviewStatus || "—"}</div>
            <div className="text-[10px] uppercase tracking-wider text-stone-500 mt-1">{t("articleHub.perfTab.reviewStatus", "Review-status")}</div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function AiHistoryTab({
  logs,
  articleId,
  initialExpandedLogId,
  onInitialExpandConsumed,
}: {
  logs: AuditLog[];
  articleId?: string;
  initialExpandedLogId?: string | null;
  onInitialExpandConsumed?: () => void;
}) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [expandedDiff, setExpandedDiff] = useState<string | null>(initialExpandedLogId ?? null);
  const logRefs = useRef<Map<string, HTMLLIElement>>(new Map());

  // Task #2431 — Når Innholds-fanens human-pass-banner sender brukeren hit,
  // utvider vi den valgte loggen og scroller den inn i view. Kaller deretter
  // `onInitialExpandConsumed` så foreldre-state nullstilles og senere
  // manuelle besøk i AI-historie-fanen ikke auto-utvider samme logg igjen.
  useEffect(() => {
    if (!initialExpandedLogId) return;
    setExpandedDiff(initialExpandedLogId);
    const el = logRefs.current.get(initialExpandedLogId);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    onInitialExpandConsumed?.();
  }, [initialExpandedLogId, onInitialExpandConsumed]);

  const rollbackHumanPass = useMutation({
    mutationFn: async (auditId: string) => {
      if (!articleId) throw new Error("articleId mangler");
      return apiRequest(`/api/admin/article-hub/${articleId}/human-pass/${auditId}/rollback`, {
        method: "POST",
      });
    },
    onSuccess: () => {
      toast({
        title: t("articleHub.aiHistoryTab.rollbackOk", "Tilbakestilt"),
        description: t("articleHub.aiHistoryTab.rollbackOkDesc", "AI-originalen er gjenopprettet"),
      });
      if (articleId) queryClient.invalidateQueries({ queryKey: ["article-hub", articleId] });
    },
    onError: (err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      toast({
        title: t("articleHub.aiHistoryTab.rollbackFailed", "Kunne ikke tilbakestille"),
        description: msg,
        variant: "destructive",
      });
    },
  });

  // Task #2434 — per-frase rollback fra historie-chips. Samme endepunkt som
  // banner-chip-knappen i Innholds-fanen.
  const rollbackHumanPassPhrase = useMutation({
    mutationFn: async (vars: { auditId: string; phrase: string }) => {
      if (!articleId) throw new Error("articleId mangler");
      return apiRequest(`/api/admin/article-hub/${articleId}/human-pass/${vars.auditId}/rollback-phrase`, {
        method: "POST",
        body: JSON.stringify({ phrase: vars.phrase }),
      });
    },
    onSuccess: (_data, vars) => {
      toast({
        title: t("articleHub.aiHistoryTab.phraseRollbackOk", "Frase tilbakestilt"),
        description: t("articleHub.aiHistoryTab.phraseRollbackOkDesc", "«{{phrase}}» er satt tilbake i artikkelen", { phrase: vars.phrase }),
      });
      if (articleId) queryClient.invalidateQueries({ queryKey: ["article-hub", articleId] });
    },
    onError: (err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      toast({
        title: t("articleHub.aiHistoryTab.phraseRollbackFailed", "Kunne ikke tilbakestille frasen"),
        description: msg,
        variant: "destructive",
      });
    },
  });

  // Task #1849 — aggregert «spart vs full-regen»-indikator. Vi sammenligner
  // sum av fix_outline-kostnad/varighet med snittet av regenerate_article-
  // kjøringer på samme artikkel. Hvis det finnes færre enn én regen-kjøring
  // med usage-data, bruker vi en konservativ baseline (2× snittet av
  // fix_outline) for å unngå å vise «spart 0 kr» selv før første full regen.
  const fixMetas = logs
    .filter(l => l.action === "fix_outline")
    .map(l => parseAuditCostMeta(l.metadata));
  const regenMetas = logs
    .filter(l => l.action === "regenerate_article")
    .map(l => parseAuditCostMeta(l.metadata));

  const fixCount = fixMetas.length;
  const fixCostSum = fixMetas.reduce((sum, m) => sum + (m.costNok ?? 0), 0);
  const fixDurationSum = fixMetas.reduce((sum, m) => sum + (m.durationMs ?? 0), 0);

  const regenCostSamples = regenMetas.map(m => m.costNok).filter((v): v is number => v !== null);
  const regenDurationSamples = regenMetas.map(m => m.durationMs).filter((v): v is number => v !== null);
  const fixCostSamples = fixMetas.map(m => m.costNok).filter((v): v is number => v !== null);
  const fixDurationSamples = fixMetas.map(m => m.durationMs).filter((v): v is number => v !== null);

  const avg = (xs: number[]) => (xs.length === 0 ? 0 : xs.reduce((s, n) => s + n, 0) / xs.length);
  const avgRegenCost = regenCostSamples.length > 0 ? avg(regenCostSamples) : avg(fixCostSamples) * 2;
  const avgRegenDuration = regenDurationSamples.length > 0 ? avg(regenDurationSamples) : avg(fixDurationSamples) * 2;

  const baselineCost = avgRegenCost * fixCount;
  const baselineDuration = avgRegenDuration * fixCount;
  const savedCost = Math.max(0, baselineCost - fixCostSum);
  const savedDuration = Math.max(0, baselineDuration - fixDurationSum);
  const baselineSource = regenCostSamples.length > 0
    ? t("articleHub.aiHistoryTab.baselineMeasured", "Basert på snittet av {{count}} full regen", { count: regenCostSamples.length })
    : t("articleHub.aiHistoryTab.baselineEstimated", "Estimert baseline (2× snittfix) — ingen full regen logget enda");

  const showSavingsCard = fixCount > 0;

  return (
    <div className="bg-white border border-stone-200" data-testid="tab-ai-historie">
      <div className="px-4 py-3 border-b border-stone-200 flex items-center gap-2">
        <Bot size={14} className="text-stone-700" />
        <span className="text-xs font-semibold uppercase tracking-wider text-stone-700">{t("articleHub.aiHistoryTab.heading", "AI-historikk ({{count}})", { count: logs.length })}</span>
      </div>
      {showSavingsCard && (
        <div
          className="px-4 py-3 border-b border-stone-200 bg-stone-50 grid grid-cols-3 gap-3"
          data-testid="ai-history-savings-card"
        >
          <div>
            <div className="text-[10px] uppercase tracking-wider text-stone-500">
              {t("articleHub.aiHistoryTab.fixCount", "Fix-kjøringer")}
            </div>
            <div className="text-sm font-semibold text-stone-900 mt-0.5" data-testid="text-fix-count">
              {fixCount}
            </div>
            <div className="text-[11px] text-stone-600 mt-0.5">
              {formatCostNok(fixCostSum)} · {formatDurationMs(fixDurationSum)}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-stone-500">
              {t("articleHub.aiHistoryTab.fullRegenBaseline", "Full regen ({{count}}×)", { count: fixCount })}
            </div>
            <div className="text-sm font-semibold text-stone-900 mt-0.5" data-testid="text-baseline-cost">
              {formatCostNok(baselineCost)}
            </div>
            <div className="text-[11px] text-stone-600 mt-0.5">{formatDurationMs(baselineDuration)}</div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-stone-500">
              {t("articleHub.aiHistoryTab.saved", "Spart")}
            </div>
            <div className="text-sm font-semibold text-emerald-700 mt-0.5" data-testid="text-saved-cost">
              {formatCostNok(savedCost)}
            </div>
            <div className="text-[11px] text-emerald-700 mt-0.5" data-testid="text-saved-duration">
              {formatDurationMs(savedDuration)}
            </div>
          </div>
          <div className="col-span-3 text-[10px] text-stone-400">{baselineSource}</div>
        </div>
      )}
      <div className="p-4 max-h-[calc(100vh-220px)] overflow-y-auto">
        {logs.length === 0 ? (
          <p className="text-sm text-stone-400">{t("articleHub.aiHistoryTab.empty", "Ingen AI-historikk")}</p>
        ) : (
          <ul className="space-y-2">
            {logs.map(l => {
              const meta = parseAuditCostMeta(l.metadata);
              const showCost = meta.costNok !== null || meta.durationMs !== null;
              const humanDiff = parseHumanPassDiff(l);
              const isHumanPass = l.action === "human_pass";
              const canRollback = isHumanPass
                && humanDiff !== null
                && humanDiff.originalHtml !== null
                && humanDiff.polishedHtml !== null
                && Boolean(articleId);
              const isExpanded = expandedDiff === l.id;
              return (
                <li
                  key={l.id}
                  ref={(el) => {
                    if (el) logRefs.current.set(l.id, el);
                    else logRefs.current.delete(l.id);
                  }}
                  className="border border-stone-200 px-3 py-2"
                  data-testid={`log-${l.id}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-stone-800">{l.action}</span>
                    <div className="flex items-center gap-2">
                      {l.wasApplied && <CheckCircle2 size={11} className="text-emerald-600" />}
                      <span className="text-[10px] text-stone-400">{new Date(l.createdAt).toLocaleString("nb-NO")}</span>
                    </div>
                  </div>
                  {humanDiff && humanDiff.removedPhrases.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1" data-testid={`log-human-pass-removed-${l.id}`}>
                      {humanDiff.removedPhrases.map((r, idx) => {
                        const restoredHere = humanDiff.restoredPhrases.includes(r.phrase);
                        const phraseBusy = rollbackHumanPassPhrase.isPending
                          && rollbackHumanPassPhrase.variables?.auditId === l.id
                          && rollbackHumanPassPhrase.variables?.phrase === r.phrase;
                        const phraseCanRollback = canRollback && !restoredHere;
                        return (
                          <span
                            key={`${l.id}-rp-${idx}`}
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] border ${
                              restoredHere
                                ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                                : r.category === "connector"
                                  ? "border-amber-200 bg-amber-50 text-amber-800"
                                  : "border-rose-200 bg-rose-50 text-rose-800"
                            }`}
                            title={restoredHere
                              ? t("articleHub.aiHistoryTab.phraseRestoredTitle", "Frase tilbakestilt")
                              : r.category === "connector"
                                ? t("articleHub.aiHistoryTab.connectorRemoved", "Konnektor fjernet")
                                : t("articleHub.aiHistoryTab.fillerRemoved", "Fyllord fjernet")}
                            data-testid={`log-human-pass-phrase-${l.id}-${idx}`}
                          >
                            <X size={9} />
                            <span className={restoredHere ? "" : "line-through decoration-stone-500"}>«{r.phrase}»</span>
                            {r.count > 1 && <span className="opacity-70">×{r.count}</span>}
                            {phraseCanRollback && (
                              <button
                                type="button"
                                onClick={() => rollbackHumanPassPhrase.mutate({ auditId: l.id, phrase: r.phrase })}
                                disabled={phraseBusy || (rollbackHumanPass.isPending && rollbackHumanPass.variables === l.id)}
                                className="ml-0.5 inline-flex items-center justify-center rounded-sm hover:bg-stone-200/70 disabled:opacity-50 p-0.5"
                                title={t("articleHub.aiHistoryTab.restorePhraseTitle", "Sett tilbake denne frasen")}
                                aria-label={t("articleHub.aiHistoryTab.restorePhraseAria", "Sett tilbake «{{phrase}}»", { phrase: r.phrase })}
                                data-testid={`button-log-restore-phrase-${l.id}-${idx}`}
                              >
                                {phraseBusy
                                  ? <Loader2 size={9} className="animate-spin" />
                                  : <Undo2 size={9} />}
                              </button>
                            )}
                            {restoredHere && (
                              <span
                                className="text-[9px] uppercase tracking-wider text-emerald-700"
                                data-testid={`log-human-pass-phrase-restored-${l.id}-${idx}`}
                              >
                                {t("articleHub.aiHistoryTab.phraseRestoredBadge", "tilbake")}
                              </span>
                            )}
                          </span>
                        );
                      })}
                    </div>
                  )}
                  {humanDiff && (humanDiff.originalHtml || humanDiff.polishedHtml) && (
                    <div className="mt-1.5 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setExpandedDiff(isExpanded ? null : l.id)}
                        className="text-[10px] px-2 py-0.5 border border-stone-200 hover:border-stone-400 inline-flex items-center gap-1"
                        data-testid={`button-toggle-diff-${l.id}`}
                      >
                        <Eye size={10} />
                        {isExpanded
                          ? t("articleHub.aiHistoryTab.hideDiff", "Skjul diff")
                          : t("articleHub.aiHistoryTab.showDiff", "Vis diff")}
                      </button>
                      {canRollback && (
                        <button
                          type="button"
                          onClick={() => rollbackHumanPass.mutate(l.id)}
                          disabled={rollbackHumanPass.isPending && rollbackHumanPass.variables === l.id}
                          className="text-[10px] px-2 py-0.5 border border-stone-300 bg-white hover:bg-stone-50 disabled:opacity-50 inline-flex items-center gap-1"
                          data-testid={`button-human-pass-rollback-${l.id}`}
                        >
                          {rollbackHumanPass.isPending && rollbackHumanPass.variables === l.id
                            ? <Loader2 size={10} className="animate-spin" />
                            : <Undo2 size={10} />}
                          {t("articleHub.aiHistoryTab.rollback", "Tilbakestill")}
                        </button>
                      )}
                    </div>
                  )}
                  {humanDiff && isExpanded && humanDiff.originalHtml !== null && humanDiff.polishedHtml !== null && (
                    <div
                      className="mt-2 border border-stone-200 bg-stone-50 p-2 max-h-56 overflow-y-auto"
                      data-testid={`log-human-pass-diff-${l.id}`}
                    >
                      <div className="text-[9px] uppercase tracking-wider text-stone-500 mb-1 flex items-center gap-2">
                        <span>{t("articleHub.aiHistoryTab.wordDiffLabel", "Ord-diff")}</span>
                        <span className="inline-flex items-center gap-1 text-rose-700">
                          <span className="inline-block w-2 h-2 bg-rose-200" />
                          {t("articleHub.aiHistoryTab.removed", "fjernet")}
                        </span>
                        <span className="inline-flex items-center gap-1 text-emerald-700">
                          <span className="inline-block w-2 h-2 bg-emerald-200" />
                          {t("articleHub.aiHistoryTab.added", "lagt til")}
                        </span>
                      </div>
                      <InlineWordDiff
                        original={humanDiff.originalHtml}
                        polished={humanDiff.polishedHtml}
                      />
                    </div>
                  )}
                  {showCost && (
                    <div
                      className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1 text-[10px] text-stone-500"
                      data-testid={`log-cost-${l.id}`}
                    >
                      {meta.costNok !== null && (
                        <span data-testid={`log-cost-nok-${l.id}`}>
                          {t("articleHub.aiHistoryTab.cost", "Kostnad")}: <span className="font-medium text-stone-700">{formatCostNok(meta.costNok)}</span>
                        </span>
                      )}
                      {meta.durationMs !== null && (
                        <span data-testid={`log-duration-${l.id}`}>
                          {t("articleHub.aiHistoryTab.duration", "Varighet")}: <span className="font-medium text-stone-700">{formatDurationMs(meta.durationMs)}</span>
                        </span>
                      )}
                      {(meta.inputTokens !== null || meta.outputTokens !== null) && (
                        <span>
                          {meta.inputTokens ?? 0} in / {meta.outputTokens ?? 0} ut tokens
                        </span>
                      )}
                    </div>
                  )}
                  {l.userMessage && <p className="text-[11px] text-stone-600 mt-1 italic">«{l.userMessage}»</p>}
                  {l.suggestionPreview && <p className="text-[11px] text-stone-700 mt-1 leading-snug">{l.suggestionPreview}</p>}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

export function VariantsTab({
  variants,
  isGenerating,
  onGenerate,
  onApply,
  applyingIndex,
}: {
  variants: Variant[];
  isGenerating: boolean;
  onGenerate: () => void;
  onApply: (variant: Variant) => void;
  applyingIndex: number | null;
}) {
  const { t } = useTranslation();
  const [previewIdx, setPreviewIdx] = useState<number | null>(null);
  const previewVariant = previewIdx !== null ? variants[previewIdx] : null;

  return (
    <div className="space-y-4" data-testid="tab-varianter">
      <div className="bg-white border border-stone-200">
        <div className="px-4 py-3 border-b border-stone-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Layers size={14} className="text-stone-700" />
            <span className="text-xs font-semibold uppercase tracking-wider text-stone-700">{t("articleHub.variantsTab.heading", "Varianter ({{count}})", { count: variants.length })}</span>
          </div>
          <button
            onClick={onGenerate}
            disabled={isGenerating}
            className="text-[11px] px-2.5 py-1 bg-stone-900 text-white hover:bg-stone-700 disabled:opacity-50 transition-colors inline-flex items-center gap-1.5"
            data-testid="button-generate-variants-tab"
          >
            {isGenerating ? <Loader2 size={11} className="animate-spin" /> : <Wand2 size={11} />}
            {isGenerating ? t("articleHub.variantsTab.generating", "Genererer...") : t("articleHub.variantsTab.generate", "Generer varianter")}
          </button>
        </div>
        <div className="p-4 space-y-3">
          {variants.length === 0 && !isGenerating && (
            <p className="text-sm text-stone-400">{t("articleHub.variantsTab.empty", "Ingen varianter generert ennå. Klikk «Generer varianter» for å lage 2-3 versjoner.")}</p>
          )}
          {variants.map((v, idx) => (
            <div key={idx} className="border border-stone-200" data-testid={`variant-${idx}`}>
              <div className="px-3 py-2 border-b border-stone-100 bg-stone-50">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] uppercase tracking-wider text-stone-500">{t("articleHub.variantsTab.variantNumber", "Variant {{number}}", { number: idx + 1 })}</span>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setPreviewIdx(previewIdx === idx ? null : idx)}
                      className="text-[10px] px-2 py-0.5 border border-stone-200 hover:border-stone-400 inline-flex items-center gap-1"
                      data-testid={`button-preview-variant-${idx}`}
                    >
                      <Eye size={10} /> {previewIdx === idx ? t("articleHub.variantsTab.hide", "Skjul") : t("articleHub.variantsTab.show", "Vis")}
                    </button>
                    <button
                      onClick={() => onApply(v)}
                      disabled={applyingIndex === idx}
                      className="text-[10px] px-2 py-0.5 bg-[#D4AF37] text-stone-900 hover:bg-[#C4A030] disabled:opacity-50 inline-flex items-center gap-1"
                      data-testid={`button-apply-variant-${idx}`}
                    >
                      {applyingIndex === idx ? <Loader2 size={10} className="animate-spin" /> : null}
                      {t("articleHub.variantsTab.useThis", "Bruk denne")}
                    </button>
                  </div>
                </div>
              </div>
              <div className="p-3 space-y-1.5">
                <h3 className="text-sm font-semibold text-stone-900">{v.title}</h3>
                <p className="text-[11px] text-stone-500 italic">{v.angle}</p>
                <p className="text-xs text-stone-700 leading-snug">{v.excerpt}</p>
                {previewIdx === idx && (
                  <article
                    className={`${ARTICLE_PROSE_CLASSES} mt-3 max-h-96 overflow-y-auto border-t border-stone-100 pt-3`}
                    dangerouslySetInnerHTML={{ __html: processWidgets(sanitizeHtml(v.content)) }}
                    data-testid={`variant-preview-${idx}`}
                  />
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function useApplyVariant(articleId: string, onDone: () => void) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (variant: Variant) => {
      return apiRequest(`/api/articles/${articleId}`, {
        method: "PUT",
        body: JSON.stringify({
          title: variant.title,
          content: variant.content,
          excerpt: variant.excerpt,
          metaTitle: variant.metaTitle,
          metaDescription: variant.metaDescription,
          shortAnswer: variant.shortAnswer,
        }),
        headers: { "Content-Type": "application/json" },
      });
    },
    onSuccess: () => {
      toast({ title: t("articleHub.toasts.variantApplied", "Variant brukt"), description: t("articleHub.toasts.articleUpdated", "Artikkelen er oppdatert") });
      queryClient.invalidateQueries({ queryKey: ["article-hub", articleId] });
      // Task #661 — variant-bytte kan endre novelty/widget-status.
      queryClient.invalidateQueries({ queryKey: ["article-hub-quality-stats"] });
      onDone();
    },
    onError: err => toast({ title: t("articleHub.toasts.variantApplyFailed", "Kunne ikke bruke variant"), description: String(err), variant: "destructive" }),
  });
}
