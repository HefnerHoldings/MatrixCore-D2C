// Task #454 — Offentlig CSAT-side. Når kundeservice trykker "Marker som
// løst" får agenten en URL /csat/<token> som sendes til kunden. Token-en
// er HMAC-signert med SESSION_SECRET, binder ticketRef og er gyldig i 14
// dager. Backend (`POST /api/csat/submit`) verifiserer signaturen og
// hindrer dobbelt-svar per sak.

import { useEffect, useState } from "react";
import { useRoute } from "wouter";

interface VerifyResponse {
  ok: boolean;
  ticketRef?: string;
  alreadyAnswered?: boolean;
}

export default function CsatSubmitPage() {
  const [, params] = useRoute<{ token: string }>("/csat/:token");
  const token = params?.token ?? "";

  const [verify, setVerify] = useState<{ status: "loading" | "ok" | "expired" | "answered" | "error"; ticketRef?: string }>({ status: "loading" });
  const [score, setScore] = useState<number | null>(null);
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitResult, setSubmitResult] = useState<{ kind: "ok" | "err"; msg: string } | null>(null);

  useEffect(() => {
    if (!token) {
      setVerify({ status: "error" });
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const resp = await fetch(`/api/csat/verify?token=${encodeURIComponent(token)}`);
        if (!resp.ok) {
          if (!cancelled) setVerify({ status: "expired" });
          return;
        }
        const data: VerifyResponse = await resp.json();
        if (cancelled) return;
        if (!data.ok) setVerify({ status: "expired" });
        else if (data.alreadyAnswered) setVerify({ status: "answered", ticketRef: data.ticketRef });
        else setVerify({ status: "ok", ticketRef: data.ticketRef });
      } catch {
        if (!cancelled) setVerify({ status: "error" });
      }
    })();
    return () => { cancelled = true; };
  }, [token]);

  async function submit() {
    if (score === null || !verify.ticketRef) return;
    setSubmitting(true);
    setSubmitResult(null);
    try {
      const resp = await fetch("/api/csat/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token,
          ticketRef: verify.ticketRef,
          score,
          feedback: comment.trim() || undefined,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setSubmitResult({ kind: "err", msg: data.error || `Feil (${resp.status})` });
      } else {
        setSubmitResult({ kind: "ok", msg: "Takk! Tilbakemeldingen din er registrert." });
      }
    } catch (err) {
      setSubmitResult({ kind: "err", msg: (err as Error).message });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-100 flex items-center justify-center p-6" style={{ fontFamily: "Inter, system-ui, sans-serif" }} data-testid="page-csat-submit">
      <div className="w-full max-w-md bg-white rounded-lg shadow-sm border border-slate-200 p-6 space-y-4">
        <div>
          <div className="text-[10px] tracking-[0.2em] text-slate-500 uppercase">Tilbakemelding</div>
          <h1 className="text-xl font-semibold text-slate-900 mt-1" data-testid="text-csat-title">Hvordan opplevde du saken vår?</h1>
        </div>

        {verify.status === "loading" && (
          <div className="text-sm text-slate-500" data-testid="state-csat-loading">Sjekker linken…</div>
        )}
        {verify.status === "expired" && (
          <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" data-testid="state-csat-expired">
            Linken er ugyldig eller utløpt. Ta kontakt med kundeservice hvis du fortsatt ønsker å gi tilbakemelding.
          </div>
        )}
        {verify.status === "error" && (
          <div className="rounded-md border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900" data-testid="state-csat-error">
            Kunne ikke laste skjemaet. Vennligst prøv å laste siden på nytt.
          </div>
        )}
        {verify.status === "answered" && (
          <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900" data-testid="state-csat-answered">
            Vi har allerede mottatt tilbakemeldingen din for denne saken. Tusen takk!
          </div>
        )}
        {verify.status === "ok" && (
          <>
            <div>
              <div className="text-[11px] text-slate-500 mb-2">Velg et antall stjerner fra 1 (svært dårlig) til 5 (utmerket).</div>
              <div className="flex items-center justify-between gap-1.5">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setScore(n)}
                    className={`flex-1 h-12 rounded-md border text-lg font-semibold transition ${score === n ? "border-amber-400 bg-amber-50 text-amber-700" : "border-slate-200 text-slate-400 hover:border-slate-300"}`}
                    data-testid={`btn-score-${n}`}
                    aria-pressed={score === n}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="text-[11px] text-slate-500 mb-1 block" htmlFor="csat-comment">Kommentar (valgfri)</label>
              <textarea
                id="csat-comment"
                rows={3}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Hva fungerte bra eller mindre bra?"
                className="w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400 resize-none"
                data-testid="textarea-csat-comment"
              />
            </div>
            <button
              type="button"
              onClick={submit}
              disabled={score === null || submitting || submitResult?.kind === "ok"}
              className="w-full text-sm bg-slate-900 text-white rounded-md py-2.5 hover:bg-slate-800 disabled:opacity-50"
              data-testid="btn-csat-submit"
            >
              {submitting ? "Sender…" : submitResult?.kind === "ok" ? "Sendt" : "Send tilbakemelding"}
            </button>
            {submitResult && (
              <div
                className={`text-sm rounded-md p-2.5 border ${submitResult.kind === "ok" ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-rose-200 bg-rose-50 text-rose-900"}`}
                data-testid={`state-csat-${submitResult.kind}`}
              >
                {submitResult.msg}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
