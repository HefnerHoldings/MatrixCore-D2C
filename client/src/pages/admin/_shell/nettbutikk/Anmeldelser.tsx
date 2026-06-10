import { useCallback, useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, Bars, StatusPill, ACCENTS, useNerveNavSelect } from "../shared/_shell";
import { AnmeldelseDetaljDrawerOverlay, AnmeldelseRecord } from "./AnmeldelseDetaljDrawer";
import { useOverlayParam } from "../shared/useOverlayParam";
import { useAdminReviews, useAdminReviewStats, formatRelative, type ReviewRow } from "@/hooks/useAdminApi";
import { AdminEmptyState } from "../shared/_states";
import { useTranslation } from "react-i18next";

// Task #2191 — video-anmeldelser. Vi gjenbruker `/api/admin/video-reviews`
// og rendrer dem som en egen seksjon med thumbnail-grid. Klikk på en
// thumbnail åpner samme drawer som tekst-anmeldelser, men med video-felt.
type VideoReviewRow = {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  videoUrl: string;
  thumbnailUrl?: string | null;
  duration?: number | null;
  status: "pending" | "approved" | "rejected";
  createdAt: string;
  // Task #2224 — admin-styrt storefront-visning.
  featured?: boolean;
  sortOrder?: number;
  hiddenFromStorefront?: boolean;
};

const accent = ACCENTS.blue;

const nav = nettbutikkNav("anm");

type AiCheck = "Ren" | "Sjekk" | "Banneord";
const aiCheckTone: Record<AiCheck, { bg: string; fg: string }> = {
  "Ren":      { bg: "bg-emerald-50", fg: "text-emerald-700" },
  "Sjekk":    { bg: "bg-amber-50",   fg: "text-amber-700"   },
  "Banneord": { bg: "bg-rose-50",    fg: "text-rose-700"    },
};

const RUDE_WORDS = ["dritt", "faen", "helvete", "jævl", "fitte", "shit", "fuck"];

function aiCheckFromText(text: string | null, rating: number): AiCheck {
  const t = (text || "").toLowerCase();
  if (RUDE_WORDS.some((w) => t.includes(w))) return "Banneord";
  if (rating <= 2) return "Sjekk";
  return "Ren";
}

function StateNote({ children, testId }: { children: React.ReactNode; testId: string }) {
  return (
    <div className="text-[12px] text-slate-500 px-3 py-2 bg-slate-50 border border-slate-100 rounded" data-testid={testId}>{children}</div>
  );
}

function reviewToRecord(r: ReviewRow): AnmeldelseRecord {
  return {
    id: r.id,
    rating: r.rating,
    navn: r.customerName || "Anonym",
    verifisert: !!r.customerEmail,
    produkt: r.productId ?? "—",
    dato: formatRelative(r.createdAt),
    tekst: r.reviewText || r.title || "",
    ai: aiCheckFromText(r.reviewText, r.rating),
  };
}

export default function Anmeldelser() {
  const { t } = useTranslation();
  const reviewsQ = useAdminReviews({ limit: 50 });
  const statsQ = useAdminReviewStats();

  const all = reviewsQ.data || [];
  const stats = statsQ.data;

  const pending = useMemo(() => all.filter((r) => r.status === "pending"), [all]);
  const flagged = useMemo(() => all.filter((r) => aiCheckFromText(r.reviewText, r.rating) !== "Ren"), [all]);

  // Toggle mellom alle og kun flaggede anmeldelser.
  const [filter, setFilter] = useState<"alle" | "flagged">("alle");
  const visibleReviews = filter === "flagged" ? flagged : all;
  const toggleFlaggedFilter = () => setFilter((f) => (f === "flagged" ? "alle" : "flagged"));

  const perProdukt = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of all) {
      const k = r.productId || "—";
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10);
  }, [all]);

  // Video-anmeldelser via admin-API. Henter pending som default; admin
  // kan velge å se godkjente/avviste via en filter-knapp i Card-headeren.
  const queryClient = useQueryClient();
  const [videoFilter, setVideoFilter] = useState<"pending" | "approved" | "rejected">("pending");
  const videoQ = useQuery<VideoReviewRow[]>({
    queryKey: ["admin", "video-reviews", videoFilter],
    queryFn: async () => {
      const r = await fetch(`/api/admin/video-reviews?status=${videoFilter}`, { credentials: "include" });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const data = await r.json();
      return Array.isArray(data) ? data : (data?.reviews ?? []);
    },
  });
  const videoReviews = videoQ.data ?? [];

  const moderateVideo = useMutation({
    mutationFn: async ({ id, action }: { id: string; action: "approve" | "reject" }) => {
      const r = await fetch(`/api/admin/video-reviews/${id}/${action}`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin", "video-reviews"] });
    },
  });

  // Task #2224 — Sett fremhevet-status, sort-rekkefølge eller skjul-flagg
  // for en godkjent video uten å avvise/slette den.
  const updateDisplay = useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: { featured?: boolean; sortOrder?: number; hiddenFromStorefront?: boolean } }) => {
      const r = await fetch(`/api/admin/video-reviews/${id}/display`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin", "video-reviews"] });
    },
  });

  function videoToRecord(v: VideoReviewRow): AnmeldelseRecord {
    return {
      id: `video:${v.id}`,
      rating: 5,
      navn: `${v.firstName} ${v.lastName}`.trim() || "Anonym",
      verifisert: !!v.email,
      produkt: "Video-anmeldelse",
      dato: formatRelative(v.createdAt),
      tekst: "",
      ai: "Ren",
      videoUrl: v.videoUrl,
      thumbnailUrl: v.thumbnailUrl ?? undefined,
      videoKind: "video",
    };
  }

  const resolveAnmeldelse = useCallback((id: string): AnmeldelseRecord | null => {
    if (id.startsWith("video:")) {
      const v = videoReviews.find((x) => `video:${x.id}` === id);
      return v ? videoToRecord(v) : null;
    }
    const r = all.find((x) => x.id === id);
    if (!r) return null;
    return reviewToRecord(r);
  }, [all, videoReviews]);
  const [valgtAnmeldelse, setValgtAnmeldelse] = useOverlayParam<AnmeldelseRecord>("anmeldelse", resolveAnmeldelse);
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");

  return (
    <>
    <NerveShell
      activeHub="nettbutikk"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Anmeldelser"]}
      pageTitle={t("reviews.page.title")}
      pageSubtitle={t("reviews.page.subtitle")}
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button
            type="button"
            onClick={toggleFlaggedFilter}
            aria-pressed={filter === "flagged"}
            className={`text-sm border rounded-md px-3 py-1.5 transition ${
              filter === "flagged"
                ? `${accent.bg} text-white border-transparent`
                : "border-slate-200 hover:bg-slate-50"
            }`}
            data-testid="btn-filter-flagged"
          >
            ◐ {filter === "flagged" ? t("anmeldelser.viserFlaggede", { count: flagged.length }) : "Filter på flagg"}
          </button>
          <button
            type="button"
            disabled
            title={"E-post-forespørsel er ikke koblet opp i denne admin-versjonen"}
            className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5 opacity-60 cursor-not-allowed`}
            data-testid="btn-send-email-request"
          >
            {"✉ Send e-post-forespørsel"}
          </button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">{"Modereringskø"}</div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-summary">
          {stats ? `${stats.pendingReviews} venter behandling · gjennomsnittlig rating ${stats.averageRating} av 5.` : "Henter anmeldelser…"}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="VENTER MODERERING" value={stats ? String(stats.pendingReviews) : "—"} sub="status: pending" delta={stats ? `${stats.totalReviews} totalt` : "henter…"} deltaTone="neutral" icon="!" />
        <KpiCard accent={accent} label="GJ.SNITT-RATING" value={stats ? String(stats.averageRating).replace(".", ",") : "—"} sub="av 5 stjerner" delta={stats ? `${stats.approvedReviews} godkjent` : "henter…"} deltaTone="up" icon="★" />
        <KpiCard accent={accent} label="GODKJENT" value={stats ? String(stats.approvedReviews) : "—"} sub="publisert i butikk" delta={stats && stats.totalReviews > 0 ? `${Math.round((stats.approvedReviews / stats.totalReviews) * 100)}%` : "—"} deltaTone="up" icon="✓" />
        <KpiCard accent={accent} label="FLAGGEDE" value={String(flagged.length)} sub="for innholds-sjekk" delta={flagged.length > 0 ? "krever oppfølging" : "ingen"} deltaTone={flagged.length > 0 ? "down" : "neutral"} icon="◐" />
      </div>

      <AiInsightRow
        items={[
          {
            tone: stats && stats.averageRating >= 4 ? "mulighet" : "advarsel", label: "RATING",
            text: stats ? t("anmeldelser.snittRatingGodkjenteAnmeldelser", { statsaverageRating: stats.averageRating, statsapprovedReviews: stats.approvedReviews }) : "Henter rating…",
            sub: statsQ.isError ? `Feil: ${(statsQ.error as Error).message}` : "Vurder å løfte topp-anmeldelser til produktsidene.",
            onClick: goto("prod"), testId: "ai-anm-0",
          },
          {
            tone: flagged.length > 0 ? "advarsel" : "advarsel", label: "AI-MODERERING",
            text: flagged.length > 0 ? `${flagged.length} anmeldelser flagget av AI-filter` : "Ingen flaggede anmeldelser",
            sub: "Banneord-filter og lav-rating-flagg kjøres lokalt på hver anmeldelse.",
            onClick: goto("rapport"), testId: "ai-anm-1",
          },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card
          title={filter === "flagged" ? "Flaggede anmeldelser" : "Modereringskø"}
          subtitle={
            filter === "flagged"
              ? `${flagged.length} flaggede anmeldelser`
              : pending.length > 0
                ? t("anmeldelser.venterAvgjoerelse", { pendinglength: pending.length })
                : "Alle behandlet"
          }
          className="col-span-8"
        >
          {reviewsQ.isLoading && <StateNote testId="state-anm-loading">Henter anmeldelser…</StateNote>}
          {reviewsQ.isError && <StateNote testId="state-anm-error">Kunne ikke hente anmeldelser: {(reviewsQ.error as Error).message}</StateNote>}
          {reviewsQ.isSuccess && visibleReviews.length === 0 && (
            <AdminEmptyState />
          )}
          {visibleReviews.length > 0 && (
            <ul className="space-y-3" data-testid={`list-anmeldelser-${filter}`}>
              {visibleReviews.slice(0, 12).map((r) => {
                const ai = aiCheckFromText(r.reviewText, r.rating);
                const navn = r.customerName || "Anonym";
                const verifisert = !!r.customerEmail;
                const activate = () => setValgtAnmeldelse(reviewToRecord(r), r.id);
                return (
                  <li
                    key={r.id}
                    className="border border-slate-100 rounded-lg p-3.5 bg-white cursor-pointer hover:border-slate-200 focus:outline-none focus:border-slate-300 transition"
                    onClick={activate}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); activate(); } }}
                    aria-label={t("anmeldelser.aapneAnmeldelseFra", { navn: navn })}
                    data-testid={`review-card-${r.id}`}
                  >
                    <div className="flex items-start justify-between gap-3 mb-2">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-amber-500 tracking-tight" aria-label={`${r.rating} av 5 stjerner`}>
                            {"★".repeat(r.rating)}<span className="text-slate-200">{"★".repeat(5 - r.rating)}</span>
                          </span>
                          <span className="text-sm font-semibold text-slate-800">{navn}</span>
                          {verifisert && (
                            <span className="text-[10px] font-semibold tracking-wider px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700">✓ VERIFISERT</span>
                          )}
                          <span className="text-[10px] font-semibold tracking-wider px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 uppercase">{r.status}</span>
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {r.productId || "—"} · <span className="font-mono">{formatRelative(r.createdAt)}</span>
                        </div>
                      </div>
                      <span className={`text-[10px] font-semibold tracking-wider px-2 py-0.5 rounded ${aiCheckTone[ai].bg} ${aiCheckTone[ai].fg} shrink-0`}>
                        AI: {ai}
                      </span>
                    </div>
                    {r.title && <div className="text-[13px] font-semibold text-slate-800 mb-1">{r.title}</div>}
                    <p className="text-[13px] text-slate-700 leading-relaxed mb-3">{r.reviewText || "—"}</p>
                    <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                      <button onClick={(e) => e.stopPropagation()} className="text-[11px] bg-emerald-600 text-white rounded-md px-3 py-1.5 hover:bg-emerald-700" data-testid={`btn-godkjenn-${r.id}`}>✓ Godkjenn</button>
                      <button onClick={(e) => e.stopPropagation()} className="text-[11px] border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 text-slate-700" data-testid={`btn-avvis-${r.id}`}>! Avvis</button>
                      <button
                        onClick={(e) => { e.stopPropagation(); activate(); }}
                        className={`text-[11px] ${accent.text} ml-auto hover:underline`}
                        data-testid={`btn-svar-${r.id}`}
                      >
                        Svar kunden →
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card
          title="Video-anmeldelser"
          subtitle={videoReviews.length > 0 ? `${videoReviews.length} ${videoFilter === "pending" ? "venter" : videoFilter === "approved" ? "godkjent" : "avvist"}` : "Ingen videoer"}
          className="col-span-4"
        >
          <div className="flex gap-1 mb-3" data-testid="group-video-filter">
            {(["pending", "approved", "rejected"] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setVideoFilter(s)}
                className={`text-[11px] px-2 py-1 rounded ${videoFilter === s ? `${accent.bg} text-white` : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
                data-testid={`btn-video-filter-${s}`}
              >
                {s === "pending" ? "Venter" : s === "approved" ? "Godkjent" : "Avvist"}
              </button>
            ))}
          </div>
          {videoQ.isLoading && <StateNote testId="state-video-loading">Henter videoer…</StateNote>}
          {videoQ.isError && <StateNote testId="state-video-error">Kunne ikke hente videoer: {(videoQ.error as Error).message}</StateNote>}
          {videoQ.isSuccess && videoReviews.length === 0 && <StateNote testId="state-video-empty">Ingen video-anmeldelser her.</StateNote>}
          {videoReviews.length > 0 && (
            <ul className="grid grid-cols-2 gap-2" data-testid="grid-video-reviews">
              {videoReviews.slice(0, 12).map((v) => {
                const navn = `${v.firstName} ${v.lastName}`.trim() || "Anonym";
                const open = () => setValgtAnmeldelse(videoToRecord(v), `video:${v.id}`);
                return (
                  <li key={v.id} className="border border-slate-100 rounded-md overflow-hidden bg-white" data-testid={`video-card-${v.id}`}>
                    <button
                      type="button"
                      onClick={open}
                      className="block w-full aspect-video bg-slate-900 relative group"
                      aria-label={`Åpne video fra ${navn}`}
                      data-testid={`btn-open-video-${v.id}`}
                    >
                      {v.thumbnailUrl ? (
                        <img src={v.thumbnailUrl} alt="" className="w-full h-full object-cover opacity-90 group-hover:opacity-100 transition" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-white/60 text-xs">Ingen forhåndsvisning</div>
                      )}
                      <span className="absolute inset-0 flex items-center justify-center text-white text-xl pointer-events-none">▶</span>
                    </button>
                    <div className="p-2">
                      <div className="text-[12px] font-semibold text-slate-800 truncate" data-testid={`text-video-navn-${v.id}`}>{navn}</div>
                      <div className="text-[10px] text-slate-500 mb-2">{formatRelative(v.createdAt)}</div>
                      {videoFilter === "pending" && (
                        <div className="flex gap-1">
                          <button
                            type="button"
                            disabled={moderateVideo.isPending}
                            onClick={() => moderateVideo.mutate({ id: v.id, action: "approve" })}
                            className="text-[10px] flex-1 bg-emerald-600 text-white rounded px-2 py-1 hover:bg-emerald-700 disabled:opacity-60"
                            data-testid={`btn-godkjenn-video-${v.id}`}
                          >
                            ✓ Godkjenn
                          </button>
                          <button
                            type="button"
                            disabled={moderateVideo.isPending}
                            onClick={() => moderateVideo.mutate({ id: v.id, action: "reject" })}
                            className="text-[10px] flex-1 border border-slate-200 text-slate-700 rounded px-2 py-1 hover:bg-slate-50 disabled:opacity-60"
                            data-testid={`btn-avvis-video-${v.id}`}
                          >
                            ! Avvis
                          </button>
                        </div>
                      )}
                      {videoFilter === "approved" && (
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={updateDisplay.isPending}
                              onClick={() => updateDisplay.mutate({ id: v.id, patch: { featured: !(v.featured ?? false) } })}
                              aria-pressed={!!v.featured}
                              className={`text-[10px] flex-1 rounded px-2 py-1 border transition disabled:opacity-60 ${
                                v.featured
                                  ? "bg-amber-500 text-white border-transparent hover:bg-amber-600"
                                  : "border-slate-200 text-slate-700 hover:bg-slate-50"
                              }`}
                              data-testid={`btn-fremhev-video-${v.id}`}
                              title={v.featured ? "Fjern fremheving" : "Fremhev på storefront"}
                            >
                              {v.featured ? "★ Fremhevet" : "☆ Fremhev"}
                            </button>
                            <button
                              type="button"
                              disabled={updateDisplay.isPending}
                              onClick={() => updateDisplay.mutate({ id: v.id, patch: { hiddenFromStorefront: !(v.hiddenFromStorefront ?? false) } })}
                              aria-pressed={!!v.hiddenFromStorefront}
                              className={`text-[10px] flex-1 rounded px-2 py-1 border transition disabled:opacity-60 ${
                                v.hiddenFromStorefront
                                  ? "bg-slate-700 text-white border-transparent hover:bg-slate-800"
                                  : "border-slate-200 text-slate-700 hover:bg-slate-50"
                              }`}
                              data-testid={`btn-skjul-video-${v.id}`}
                              title={v.hiddenFromStorefront ? "Vis på storefront igjen" : "Skjul fra storefront uten å avvise"}
                            >
                              {v.hiddenFromStorefront ? "◎ Skjult" : "◉ Skjul"}
                            </button>
                          </div>
                          <label className="flex items-center gap-1.5 text-[10px] text-slate-500">
                            <span className="shrink-0">Rekkefølge</span>
                            <input
                              type="number"
                              inputMode="numeric"
                              defaultValue={v.sortOrder ?? 0}
                              disabled={updateDisplay.isPending}
                              onBlur={(e) => {
                                const next = Number(e.currentTarget.value);
                                if (!Number.isFinite(next) || Math.trunc(next) === (v.sortOrder ?? 0)) return;
                                updateDisplay.mutate({ id: v.id, patch: { sortOrder: Math.trunc(next) } });
                              }}
                              className="w-full text-[11px] border border-slate-200 rounded px-1.5 py-0.5 tabular-nums focus:outline-none focus:border-slate-400"
                              data-testid={`input-sortorder-video-${v.id}`}
                              aria-label="Sorteringsrekkefølge — lavere tall vises først"
                            />
                          </label>
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card title="Attributt-snitt" subtitle="Gjennomsnitt for godkjente anmeldelser" className="col-span-4">
          {statsQ.isLoading && <StateNote testId="state-attr-loading">Henter…</StateNote>}
          {statsQ.isError && <StateNote testId="state-attr-error">Feil: {(statsQ.error as Error).message}</StateNote>}
          {stats && stats.approvedReviews === 0 && (
            <StateNote testId="state-attr-empty">{"Ingen godkjente anmeldelser ennå."}</StateNote>
          )}
          {stats && stats.approvedReviews > 0 && (
            <ul className="space-y-3 text-sm">
              {[
                ["Gyllen glød", stats.attributeAverages.gyllenGlod],
                ["Hudkvalitet", stats.attributeAverages.hudkvalitet],
                ["Opplevd verdi", stats.attributeAverages.opplevdVerdi],
                ["Brukervennlighet", stats.attributeAverages.brukervennlighet],
                ["Ville anbefalt", stats.attributeAverages.villeAnbefalt],
              ].map(([label, val]) => (
                <li key={String(label)} className="flex items-center justify-between border-b border-slate-50 pb-2 last:border-0">
                  <span className="text-slate-700">{label}</span>
                  <span className="font-semibold text-slate-800 tabular-nums">{Number(val).toFixed(1)} / 5</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Anmeldelser per produkt" subtitle={perProdukt.length > 0 ? `Topp ${perProdukt.length} produkter (lokal data)` : "—"} className="col-span-12">
          {reviewsQ.isLoading && <StateNote testId="state-prod-loading">Henter…</StateNote>}
          {reviewsQ.isError && <StateNote testId="state-prod-error">Feil: {(reviewsQ.error as Error).message}</StateNote>}
          {reviewsQ.isSuccess && perProdukt.length === 0 && (
            <StateNote testId="state-prod-empty">{"Ingen anmeldelser å fordele."}</StateNote>
          )}
          {perProdukt.length > 0 && (
            <>
              <Bars data={perProdukt.map(([, n]) => n)} color={accent.hex} labels={perProdukt.map(([k]) => k.slice(0, 12))} height={160} highlight={0} />
              <div className="flex justify-between text-[11px] text-slate-500 mt-3 pt-3 border-t border-slate-100">
                <div>Totalt: <span className="font-semibold text-slate-800">{all.length} anmeldelser</span></div>
                <div>Topp produkt-ID: <span className="font-mono text-slate-700">{perProdukt[0][0]}</span> ({perProdukt[0][1]})</div>
              </div>
            </>
          )}
        </Card>
      </div>
    </NerveShell>
    {valgtAnmeldelse && <AnmeldelseDetaljDrawerOverlay record={valgtAnmeldelse} onClose={() => setValgtAnmeldelse(null)} />}
    </>
  );
}
