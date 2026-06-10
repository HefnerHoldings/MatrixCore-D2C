import { useMemo, useState } from "react";
import { NerveShell, AiInsightRow, Card, ACCENTS, innholdNav, useNerveNavSelect } from "../shared/_shell";
import { BulkOpplasterModalOverlay } from "../shared/_BulkOpplasterOverlay";
import { useMedia, formatRelative, type MediaAsset } from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.violet;

function StateNote({ children, testId }: { children: React.ReactNode; testId: string }) {
  return (
    <div className="text-[12px] text-slate-500 px-3 py-2 bg-slate-50 border border-slate-100 rounded" data-testid={testId}>{children}</div>
  );
}

const TYPE_BADGE_BG: Record<string, string> = {
  image: "bg-amber-500/90",
  video: "bg-cyan-500/90",
  vector: "bg-violet-500/90",
  ai: "bg-pink-500/90",
};

function typeLabel(asset: MediaAsset): string {
  const mime = asset.mimeType || "";
  if (mime.startsWith("image/")) {
    const ext = mime.split("/")[1] || asset.type;
    return ext.toUpperCase().slice(0, 4);
  }
  if (mime.startsWith("video/")) return "MP4";
  if (asset.filename) {
    const dot = asset.filename.lastIndexOf(".");
    if (dot > -1) return asset.filename.slice(dot + 1).toUpperCase().slice(0, 4);
  }
  return (asset.type || "FIL").toUpperCase().slice(0, 4);
}

function typeBg(asset: MediaAsset): string {
  if (asset.aiGenerated) return TYPE_BADGE_BG.ai;
  if ((asset.mimeType || "").startsWith("video/") || asset.type === "video") return TYPE_BADGE_BG.video;
  if ((asset.mimeType || "").includes("svg") || asset.type === "vector") return TYPE_BADGE_BG.vector;
  return TYPE_BADGE_BG.image;
}

function isVideo(asset: MediaAsset): boolean {
  return (asset.mimeType || "").startsWith("video/") || asset.type === "video";
}

function tileGradient(asset: MediaAsset): string {
  // Stable pseudo-random gradient when no real image URL is available.
  let h = 0;
  const seed = asset.id || asset.filename;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  const hue = h % 360;
  const hue2 = (hue + 60) % 360;
  return `linear-gradient(135deg, hsl(${hue}, 70%, 55%) 0%, hsl(${hue2}, 60%, 25%) 100%)`;
}

function formatBytes(n: number | null | undefined): string {
  if (!n) return "—";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export default function Mediebibliotek() {
  const { t } = useTranslation();
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "innhold");
  const [showOpplaster, setShowOpplaster] = useState(false);
  const [typeFilter, setTypeFilter] = useState<string>("alle");

  const mediaQ = useMedia({ limit: 200 });
  const all = useMemo(() => mediaQ.data ?? [], [mediaQ.data]);

  const stats = useMemo(() => {
    let bilder = 0, videoer = 0, vektor = 0, ai = 0, totalSize = 0;
    for (const m of all) {
      const mime = m.mimeType || "";
      if (mime.startsWith("video/") || m.type === "video") videoer += 1;
      else if (mime.includes("svg") || m.type === "vector") vektor += 1;
      else bilder += 1;
      if (m.aiGenerated) ai += 1;
      totalSize += m.size ?? 0;
    }
    return { total: all.length, bilder, videoer, vektor, ai, totalSize };
  }, [all]);

  const visible = useMemo(() => {
    if (typeFilter === "alle") return all;
    if (typeFilter === "bilder") return all.filter((m) => !isVideo(m) && !((m.mimeType || "").includes("svg") || m.type === "vector"));
    if (typeFilter === "videoer") return all.filter(isVideo);
    if (typeFilter === "vektor") return all.filter((m) => (m.mimeType || "").includes("svg") || m.type === "vector");
    if (typeFilter === "ai") return all.filter((m) => m.aiGenerated);
    return all;
  }, [all, typeFilter]);

  const typeChips = [
    { label: t("mediebibliotek.alle", { statstotal: stats.total }), slug: "alle" },
    { label: `Bilder ${stats.bilder}`, slug: "bilder" },
    { label: `Videoer ${stats.videoer}`, slug: "videoer" },
    { label: `Vektor ${stats.vektor}`, slug: "vektor" },
    { label: `AI-generert ${stats.ai}`, slug: "ai" },
  ];

  const aiInsights = mediaQ.isSuccess ? [
    {
      tone: "advarsel" as const,
      label: "BIBLIOTEK",
      text: `${stats.total} ressurser totalt — ${formatBytes(stats.totalSize)} brukt`,
      sub: stats.ai > 0 ? `${stats.ai} AI-genererte filer i biblioteket.` : "Ingen AI-genererte ressurser registrert.",
      onClick: goto("rapport"),
      testId: "ai-media-0",
    },
  ] : [];

  return (
    <>
    <NerveShell
      activeHub="innhold"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Innhold & SEO", "Mediebibliotek"]}
      pageTitle="Mediebibliotek"
      pageSubtitle="Bilder, videoer og AI-generert grafikk — én kilde for alt visuelt innhold."
      nav={innholdNav("media")}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-new-folder">+ Ny mappe</button>
          <button onClick={() => setShowOpplaster(true)} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-upload-media">⊕ Last opp</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-media-heading">Mediebibliotek</div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-media-sub">
          {mediaQ.isSuccess
            ? `${stats.bilder} bilder, ${stats.videoer} videoer, ${formatBytes(stats.totalSize)} total lagring${stats.ai ? ` · ${stats.ai} AI-genererte` : ""}.`
            : "Henter ressurser fra biblioteket…"}
        </div>
      </div>

      <Card title="">
        <div className="grid grid-cols-12 gap-5">
          <div className="col-span-7">
            <div
              onClick={() => setShowOpplaster(true)}
              className="border-2 border-dashed border-slate-300 rounded-lg p-8 text-center cursor-pointer hover:border-violet-400 transition"
              data-testid="dropzone-upload"
            >
              <div className="text-sm font-medium text-slate-700">{"⊕ Slipp filer her — eller klikk for å bla"}</div>
              <div className="text-[11px] text-slate-500 mt-2">{"Støtter PNG, JPG, MP4, SVG, AI-generert (PSD ved import). Maks 100 MB per fil."}</div>
            </div>
          </div>

          <div className="col-span-5 flex flex-col gap-4">
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Type</div>
              <div className="flex flex-wrap gap-1.5">
                {typeChips.map((c) => (
                  <button
                    key={c.slug}
                    onClick={() => setTypeFilter(c.slug)}
                    className={`text-[11px] px-2.5 py-1 rounded-full border transition ${typeFilter === c.slug ? "bg-violet-500 text-white border-violet-500 font-semibold" : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}
                    data-testid={`chip-type-${c.slug}`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </Card>

      {aiInsights.length > 0 && <AiInsightRow items={aiInsights} />}

      <div className="grid grid-cols-12 gap-4">
      <Card
        title="Mediebibliotek"
        subtitle={mediaQ.isSuccess ? `${visible.length} ressurser vist — sortert etter sist lastet opp` : "Henter biblioteket…"}
        className="col-span-12"
        action={
          <div className="flex items-center gap-2">
            <div className="relative">
              <input
                type="text"
                placeholder={"Søk i filnavn, alt-tekst…"}
                className="text-[12px] border border-slate-200 rounded-md pl-7 pr-3 py-1.5 w-56 focus:outline-none focus:ring-1 focus:ring-violet-500"
                data-testid="input-search-media"
              />
              <span className="absolute left-2 top-1.5 text-slate-400 text-[11px]">⌕</span>
            </div>
            <div className="flex border border-slate-200 rounded-md overflow-hidden">
              <button className={`text-[11px] px-2.5 py-1.5 ${accent.soft} ${accent.text} font-semibold`} data-testid="btn-view-grid">▦ Grid</button>
              <button className="text-[11px] px-2.5 py-1.5 text-slate-500 hover:bg-slate-50" data-testid="btn-view-list">≡ Liste</button>
            </div>
          </div>
        }
      >
        {mediaQ.isLoading && <StateNote testId="state-media-loading">Henter mediebibliotek…</StateNote>}
        {mediaQ.isError && <StateNote testId="state-media-error">Kunne ikke hente mediebibliotek: {String((mediaQ.error as Error).message)}</StateNote>}
        {mediaQ.isSuccess && visible.length === 0 && (
          <StateNote testId="state-media-empty">Ingen ressurser matcher dette filteret.</StateNote>
        )}
        {mediaQ.isSuccess && visible.length > 0 && (
          <div className="grid grid-cols-6 gap-3">
            {visible.map((m) => {
              const label = typeLabel(m);
              const video = isVideo(m);
              const bg = m.url ? `url(${m.url}) center/cover no-repeat` : tileGradient(m);
              return (
                <div key={m.id} className="group" data-testid={`tile-media-${m.id}`}>
                  <div
                    className="relative w-full rounded-md overflow-hidden border border-slate-200"
                    style={{ aspectRatio: "16 / 9", background: bg }}
                  >
                    <span className={`absolute top-1.5 left-1.5 text-[9px] font-mono font-semibold text-white px-1.5 py-0.5 rounded ${typeBg(m)}`}>
                      {label}
                    </span>
                    {m.aiGenerated && (
                      <span className="absolute top-1.5 right-1.5 text-[9px] font-mono font-semibold text-white px-1.5 py-0.5 rounded bg-black/60">
                        AI
                      </span>
                    )}
                    {video && (
                      <span className="absolute inset-0 grid place-items-center text-white/90 text-2xl">●</span>
                    )}
                    <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition" />
                  </div>
                  <div className="mt-1.5">
                    <div className="text-[11px] text-slate-700 truncate font-medium" title={m.filename}>{m.filename}</div>
                    <div className="text-[10px] text-slate-400 mt-0.5">
                      {m.altText ? <span title={m.altText}>{m.altText}</span> : <span>Lastet opp {formatRelative(m.createdAt)}</span>}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="flex items-center justify-between mt-5 pt-4 border-t border-slate-100 text-[11px] text-slate-500">
          <span>Viser {visible.length} av {stats.total} ressurser</span>
        </div>
      </Card>
      </div>
    </NerveShell>
    {showOpplaster && <BulkOpplasterModalOverlay onClose={() => setShowOpplaster(false)} />}
    </>
  );
}
