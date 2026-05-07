import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Star, MessageSquare, Sparkles, User } from "lucide-react";
import { apiRequest } from "@/lib/admin-utils";
import { useToast } from "@/hooks/use-toast";

interface CreativeFeedbackEntry {
  id: string;
  creativeId: string;
  variantId?: string | null;
  raterId?: string | null;
  raterName?: string | null;
  rating: number;
  notes?: string | null;
  judgeScore?: number | null;
  judgeNotes?: string | null;
  judgeModel?: string | null;
  createdAt: string;
}

interface CreativeFeedbackResponse {
  feedback: CreativeFeedbackEntry[];
  summary: {
    count: number;
    averageRating: number;
    averageJudgeScore: number | null;
    ratingHistogram: Record<string, number>;
  };
}

interface Props {
  creativeId: string;
  variantId?: string;
  compact?: boolean;
}

function StarRow({
  value,
  onChange,
  testIdPrefix,
}: {
  value: number;
  onChange?: (v: number) => void;
  testIdPrefix: string;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-1">
      {[1, 2, 3, 4, 5].map((n) => {
        const filled = n <= value;
        const Component = onChange ? "button" : "span";
        return (
          <Component
            key={n}
            type={onChange ? "button" : undefined}
            onClick={onChange ? () => onChange(n) : undefined}
            className={onChange ? "p-0.5" : "p-0.5 cursor-default"}
            data-testid={`${testIdPrefix}-${n}`}
            aria-label={onChange ? t("content.feedback.aria.setRating", "Sett rating til {{n}}", { n }) : t("content.feedback.aria.rating", "Rating {{n}}", { n })}
          >
            <Star
              size={onChange ? 18 : 14}
              className={
                filled ? "fill-[#D4AF37] text-[#D4AF37]" : "text-stone-300"
              }
            />
          </Component>
        );
      })}
    </div>
  );
}

export function CreativeFeedbackPanel({ creativeId, variantId, compact = false }: Props) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [rating, setRating] = useState(0);
  const [notes, setNotes] = useState("");
  const [runJudge, setRunJudge] = useState(true);

  const { data, isLoading } = useQuery<CreativeFeedbackResponse>({
    queryKey: ["/api/ai/creative/feedback", { creativeId }],
    queryFn: () =>
      apiRequest(`/api/ai/creative/feedback?creativeId=${encodeURIComponent(creativeId)}`),
    enabled: Boolean(creativeId),
  });

  const submit = useMutation({
    mutationFn: () =>
      apiRequest("/api/ai/creative/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          creativeId,
          variantId: variantId ?? null,
          rating,
          notes: notes.trim() || null,
          runJudge,
        }),
      }),
    onSuccess: () => {
      toast({
        title: t("content.feedback.toasts.savedTitle", "Feedback lagret"),
        description: t("content.feedback.toasts.savedDesc", "Vurderingen er registrert."),
      });
      setRating(0);
      setNotes("");
      queryClient.invalidateQueries({
        queryKey: ["/api/ai/creative/feedback", { creativeId }],
      });
    },
    onError: (error: any) => {
      toast({
        title: t("content.feedback.toasts.errorTitle", "Kunne ikke lagre"),
        description: error?.message || t("content.feedback.toasts.unknownError", "Ukjent feil"),
        variant: "destructive",
      });
    },
  });

  const summary = data?.summary;
  const feedback = data?.feedback ?? [];

  return (
    <div
      className="bg-white border border-stone-200 p-5"
      data-testid={`creative-feedback-${creativeId}`}
    >
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <MessageSquare size={14} className="text-[#D4AF37]" />
          <h3 className="text-sm font-semibold text-[#1C1C1C]">{t("content.feedback.heading", "Reviewer-feedback")}</h3>
        </div>
        {summary && summary.count > 0 && (
          <div className="flex items-center gap-3 text-xs text-stone-600" data-testid={`feedback-summary-${creativeId}`}>
            <div className="flex items-center gap-1">
              <Star size={12} className="fill-[#D4AF37] text-[#D4AF37]" />
              <span className="font-medium text-[#1C1C1C]" data-testid={`text-feedback-avg-${creativeId}`}>
                {summary.averageRating.toFixed(1)}
              </span>
              <span className="text-stone-400">/ 5</span>
            </div>
            <span className="text-stone-300">·</span>
            <span data-testid={`text-feedback-count-${creativeId}`}>
              {summary.count} {summary.count === 1 ? t("content.feedback.rating", "vurdering") : t("content.feedback.ratings", "vurderinger")}
            </span>
            {summary.averageJudgeScore !== null && (
              <>
                <span className="text-stone-300">·</span>
                <span className="flex items-center gap-1">
                  <Sparkles size={11} className="text-stone-500" />
                  {t("content.feedback.aiAvg", "AI-snitt")} {summary.averageJudgeScore.toFixed(1)}/10
                </span>
              </>
            )}
          </div>
        )}
      </div>

      <div className="border border-stone-200 p-4 mb-4 bg-stone-50/50">
        <div className="flex items-center justify-between mb-3">
          <span className="text-xs font-medium text-stone-600 uppercase tracking-wider">
            {t("content.feedback.yourRating", "Din vurdering")}
          </span>
          <StarRow
            value={rating}
            onChange={setRating}
            testIdPrefix={`button-rate-${creativeId}`}
          />
        </div>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder={t("content.feedback.placeholder", "Hva fungerer? Hva mangler? (valgfritt)")}
          rows={compact ? 2 : 3}
          maxLength={2000}
          className="w-full text-sm border border-stone-200 p-2 bg-white focus:outline-none focus:border-[#D4AF37] resize-none"
          data-testid={`textarea-feedback-notes-${creativeId}`}
        />
        <div className="flex items-center justify-between mt-3">
          <label className="flex items-center gap-2 text-xs text-stone-600 cursor-pointer">
            <input
              type="checkbox"
              checked={runJudge}
              onChange={(e) => setRunJudge(e.target.checked)}
              className="accent-[#D4AF37]"
              data-testid={`checkbox-run-judge-${creativeId}`}
            />
            {t("content.feedback.askJudge", t("creativeFeedbackPanel:beAiDirektoerOmKontroll"))}
          </label>
          <button
            type="button"
            onClick={() => submit.mutate()}
            disabled={rating === 0 || submit.isPending}
            className="px-4 py-1.5 text-xs font-medium bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#C4A030] disabled:opacity-50 disabled:cursor-not-allowed"
            data-testid={`button-submit-feedback-${creativeId}`}
          >
            {submit.isPending ? t("content.feedback.saving", "Lagrer...") : t("content.feedback.submit", "Lagre vurdering")}
          </button>
        </div>
      </div>

      {isLoading ? (
        <p className="text-xs text-stone-500">{t("content.feedback.loading", "Henter feedback...")}</p>
      ) : feedback.length === 0 ? (
        <p className="text-xs text-stone-500" data-testid={`text-feedback-empty-${creativeId}`}>
          {t("content.feedback.empty", t("creativeFeedbackPanel:ingenVurderingerEnnaaVaerDen"))}
        </p>
      ) : (
        <ul className="divide-y divide-stone-100">
          {feedback.map((entry) => (
            <li
              key={entry.id}
              className="py-3 first:pt-0 last:pb-0"
              data-testid={`feedback-entry-${entry.id}`}
            >
              <div className="flex items-center justify-between mb-1">
                <div className="flex items-center gap-2">
                  <User size={12} className="text-stone-400" />
                  <span className="text-xs text-stone-600">
                    {entry.raterName || entry.raterId?.slice(0, 8) || t("content.feedback.anonymous", "Anonym")}
                  </span>
                  <span className="text-stone-300 text-xs">·</span>
                  <span className="text-xs text-stone-400">
                    {new Date(entry.createdAt).toLocaleString("nb-NO", {
                      day: "2-digit",
                      month: "short",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                </div>
                <StarRow
                  value={entry.rating}
                  testIdPrefix={`feedback-rating-${entry.id}`}
                />
              </div>
              {entry.notes && (
                <p className="text-sm text-[#1C1C1C] leading-relaxed" data-testid={`text-feedback-notes-${entry.id}`}>
                  {entry.notes}
                </p>
              )}
              {entry.judgeScore !== null && entry.judgeScore !== undefined && (
                <div className="mt-2 border-l-2 border-[#D4AF37]/40 pl-3">
                  <div className="flex items-center gap-2 text-xs text-stone-500 mb-0.5">
                    <Sparkles size={11} />
                    <span>
                      {t("content.feedback.aiDirector", t("creativeFeedbackPanel:aIDirektoer"))}{" "}
                      {entry.judgeModel ? `(${entry.judgeModel})` : ""}: {" "}
                      <span className="font-medium text-[#1C1C1C]">
                        {Number(entry.judgeScore).toFixed(1)}/10
                      </span>
                    </span>
                  </div>
                  {entry.judgeNotes && (
                    <p className="text-xs text-stone-600 leading-relaxed" data-testid={`text-judge-notes-${entry.id}`}>
                      {entry.judgeNotes}
                    </p>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
