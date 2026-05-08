import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Sparkles, ChevronDown, ChevronUp, Undo2, Loader2, AlertTriangle } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/admin-utils";

// Task #1291 — Banner som vises i Article Hub når novelty-motoren har
// auto-omskrevet intro/konklusjon. Lar redaktøren se score før/etter, en
// før/etter-diff av tekstene og rulle tilbake til originalen med ett klikk.

interface AuditLog {
  id: string;
  action: string;
  aiResponse: string | null;
  suggestionPreview: string | null;
  createdAt: string;
  // metadata kan ikke serialiseres som objekt fra Drizzle (text-kolonne),
  // så vi parser selv. Tar imot både string og object for fleksibilitet.
  metadata?: string | Record<string, unknown> | null;
}

interface ParsedMeta {
  before?: { score?: number; status?: string };
  after?: { score?: number; status?: string };
  originalIntro?: string;
  newIntro?: string;
  originalConclusion?: string;
  newConclusion?: string;
}

function stripHtml(html: string): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parseMeta(raw: AuditLog["metadata"]): ParsedMeta {
  if (!raw) return {};
  if (typeof raw === "object") return raw as ParsedMeta;
  try {
    return JSON.parse(raw) as ParsedMeta;
  } catch {
    return {};
  }
}

interface Props {
  articleId: string;
  auditLogs: AuditLog[];
}

export function NoveltyAutoRegenBanner({ articleId, auditLogs }: Props) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [expanded, setExpanded] = useState(false);

  // Finn nyeste novelty_auto_regen-rad og sjekk om det finnes en nyere
  // rollback-rad. Audit-logsene er allerede sortert desc(createdAt) av
  // GET /api/admin/article-hub/:articleId.
  const latestRegen = useMemo(() => {
    return auditLogs.find(l => l.action === "novelty_auto_regen") || null;
  }, [auditLogs]);

  const isRolledBack = useMemo(() => {
    if (!latestRegen) return false;
    return auditLogs.some(l => {
      if (l.action !== "novelty_auto_regen_rollback") return false;
      const ts = new Date(l.createdAt).getTime();
      const regenTs = new Date(latestRegen.createdAt).getTime();
      if (ts <= regenTs) return false;
      const meta = parseMeta(l.metadata);
      const linkedId = (meta as { rolledBackAuditId?: string }).rolledBackAuditId;
      return !linkedId || linkedId === latestRegen.id;
    });
  }, [auditLogs, latestRegen]);

  const rollbackMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ success: boolean; restored?: { intro: boolean; conclusion: boolean }; conflicts?: string[] }>(
        `/api/admin/article-hub/${articleId}/novelty-auto-regen/${latestRegen!.id}/rollback`,
        { method: "POST" },
      ),
    onSuccess: data => {
      // Task #1291 — viser hvilke segmenter som faktisk ble gjenopprettet,
      // og hvis noen ikke kunne rulles tilbake (AI-versjonen er endret av
      // redaktør etterpå), surfaces vi det som en del-suksess-toast.
      const restoredParts: string[] = [];
      if (data?.restored?.intro) restoredParts.push(t("articleHub.autoRegenBanner.intro", "Intro"));
      if (data?.restored?.conclusion) restoredParts.push(t("articleHub.autoRegenBanner.conclusion", "Konklusjon"));
      const conflicts = data?.conflicts ?? [];
      const conflictNames = conflicts.map(c =>
        c === "intro"
          ? t("articleHub.autoRegenBanner.intro", "Intro")
          : t("articleHub.autoRegenBanner.conclusion", "Konklusjon"),
      );
      toast({
        title: t("articleHub.autoRegenBanner.rolledBackTitle", "Rullet tilbake"),
        description: conflicts.length > 0
          ? t(
              "articleHub.autoRegenBanner.rolledBackPartial",
              "Gjenopprettet: {{restored}}. Hoppet over (AI-versjon er endret): {{conflicts}}.",
              { restored: restoredParts.join(", ") || "—", conflicts: conflictNames.join(", ") },
            )
          : t(
              "articleHub.autoRegenBanner.rolledBackDesc",
              "Original intro/konklusjon er gjenopprettet.",
            ),
        variant: conflicts.length > 0 ? "default" : "default",
      });
      queryClient.invalidateQueries({ queryKey: ["article-hub", articleId] });
      queryClient.invalidateQueries({ queryKey: ["article-novelty", articleId] });
    },
    onError: (err: unknown) => {
      // apiRequest kaster med backend-meldingen som .message; vis den
      // direkte slik at redaktør ser konflikt-årsaken (f.eks. "AI-versjonen
      // finnes ikke lenger i artikkelen — kan ikke rulles tilbake automatisk").
      const message = err instanceof Error ? err.message : String(err);
      toast({
        title: t("articleHub.autoRegenBanner.rollbackFailed", "Kunne ikke rulle tilbake"),
        description: message,
        variant: "destructive",
      });
    },
  });

  if (!latestRegen) return null;

  const meta = parseMeta(latestRegen.metadata);
  const beforeScore = meta.before?.score;
  const afterScore = meta.after?.score;
  const beforeStatus = meta.before?.status;
  const afterStatus = meta.after?.status;
  const hasIntro = !!(meta.originalIntro && meta.newIntro);
  const hasConclusion = !!(meta.originalConclusion && meta.newConclusion);
  const canRollback = (hasIntro || hasConclusion) && !isRolledBack;

  const fmtPct = (s?: number) => (typeof s === "number" ? `${(s * 100).toFixed(0)}%` : "?");

  return (
    <div
      className={`mx-6 mt-4 border ${
        isRolledBack ? "border-stone-200 bg-stone-50" : "border-amber-200 bg-amber-50"
      }`}
      data-testid="novelty-auto-regen-banner"
    >
      <div className="px-4 py-3 flex items-start gap-3">
        <Sparkles
          size={16}
          className={isRolledBack ? "text-stone-500 mt-0.5 shrink-0" : "text-amber-700 mt-0.5 shrink-0"}
        />
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="text-xs font-semibold text-stone-900">
              {isRolledBack
                ? t(
                    "articleHub.autoRegenBanner.rolledBackHeading",
                    "AI auto-omskrev intro/konklusjon — rullet tilbake",
                  )
                : t(
                    "articleHub.autoRegenBanner.heading",
                    "AI auto-omskrev intro/konklusjon",
                  )}
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setExpanded(v => !v)}
                className="text-[11px] inline-flex items-center gap-1 text-stone-700 hover:text-stone-900"
                data-testid="button-toggle-auto-regen-diff"
              >
                {expanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                {expanded
                  ? t("articleHub.autoRegenBanner.hideDiff", "Skjul diff")
                  : t("articleHub.autoRegenBanner.showDiff", "Vis før/etter")}
              </button>
              {canRollback && (
                <button
                  onClick={() => rollbackMutation.mutate()}
                  disabled={rollbackMutation.isPending}
                  className="text-[11px] inline-flex items-center gap-1 px-2 py-1 border border-amber-300 bg-white text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                  data-testid="button-rollback-auto-regen"
                >
                  {rollbackMutation.isPending ? (
                    <Loader2 size={11} className="animate-spin" />
                  ) : (
                    <Undo2 size={11} />
                  )}
                  {t("articleHub.autoRegenBanner.rollback", "Rull tilbake")}
                </button>
              )}
            </div>
          </div>
          <div className="text-[11px] text-stone-700 mt-1 flex items-center gap-3 flex-wrap">
            <span data-testid="text-auto-regen-score">
              {t("articleHub.autoRegenBanner.score", "Likhet: {{before}} → {{after}}", {
                before: fmtPct(beforeScore),
                after: fmtPct(afterScore),
              })}
            </span>
            {beforeStatus && afterStatus && (
              <span className="text-stone-500" data-testid="text-auto-regen-status">
                {t("articleHub.autoRegenBanner.status", "Status: {{before}} → {{after}}", {
                  before: beforeStatus,
                  after: afterStatus,
                })}
              </span>
            )}
            <span className="text-stone-500">
              {new Date(latestRegen.createdAt).toLocaleString("nb-NO")}
            </span>
          </div>
          {!hasIntro && !hasConclusion && !isRolledBack && (
            <div className="mt-2 inline-flex items-center gap-1 text-[11px] text-amber-800">
              <AlertTriangle size={11} />
              {t(
                "articleHub.autoRegenBanner.noSnapshot",
                "Originalversjon ikke lagret for denne hendelsen — rollback ikke mulig.",
              )}
            </div>
          )}

          {expanded && (hasIntro || hasConclusion) && (
            <div className="mt-3 space-y-3" data-testid="auto-regen-diff">
              {hasIntro && (
                <DiffBlock
                  label={t("articleHub.autoRegenBanner.intro", "Intro")}
                  before={stripHtml(meta.originalIntro!)}
                  after={stripHtml(meta.newIntro!)}
                  testId="diff-intro"
                />
              )}
              {hasConclusion && (
                <DiffBlock
                  label={t("articleHub.autoRegenBanner.conclusion", "Konklusjon")}
                  before={stripHtml(meta.originalConclusion!)}
                  after={stripHtml(meta.newConclusion!)}
                  testId="diff-conclusion"
                />
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function DiffBlock({
  label,
  before,
  after,
  testId,
}: {
  label: string;
  before: string;
  after: string;
  testId: string;
}) {
  const { t } = useTranslation();
  return (
    <div className="border border-stone-200 bg-white" data-testid={testId}>
      <div className="px-2 py-1 border-b border-stone-100 text-[10px] uppercase tracking-wider text-stone-500">
        {label}
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-px bg-stone-100">
        <div className="bg-white p-2">
          <div className="text-[10px] uppercase tracking-wider text-stone-400 mb-1">
            {t("articleHub.autoRegenBanner.original", "Original")}
          </div>
          <p className="text-[11px] text-stone-700 leading-snug whitespace-pre-wrap" data-testid={`${testId}-before`}>
            {before}
          </p>
        </div>
        <div className="bg-white p-2">
          <div className="text-[10px] uppercase tracking-wider text-stone-400 mb-1">
            {t("articleHub.autoRegenBanner.aiVersion", "AI-versjon")}
          </div>
          <p className="text-[11px] text-stone-900 leading-snug whitespace-pre-wrap" data-testid={`${testId}-after`}>
            {after}
          </p>
        </div>
      </div>
    </div>
  );
}
