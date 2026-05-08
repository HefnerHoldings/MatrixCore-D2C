import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import { NerveShell, KpiCard, AiInsightRow, Card, StatusPill, ACCENTS, markedNav } from "./_shell";
import { useEmailTemplates, type EmailTemplateRow } from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.pink;

type Status = "publisert" | "utkast" | "arkivert";

const STATUS_TONE: Record<Status, "ok" | "warn" | "neutral"> = {
  publisert: "ok",
  utkast: "warn",
  arkivert: "neutral",
};

const STATUS_LABEL: Record<Status, string> = {
  publisert: "Publisert",
  utkast: "Utkast",
  arkivert: "Arkivert",
};

const TYPE_KATEGORI: Record<string, string> = {
  welcome: "Velkomst",
  abandoned_cart: "Forlatt vogn",
  password_reset: "Konto",
  order_confirmation: "Transaksjon",
  shipping_notification: "Transaksjon",
  delivery_confirmation: "Transaksjon",
  review_request: "Mersalg",
  birthday: "Lojalitet",
  winback: "Vinn-tilbake",
  vip: "Lojalitet",
  newsletter: "Kampanje",
  marketing: "Kampanje",
};

function statusFor(t: EmailTemplateRow): Status {
  if (!t.isActive) return "arkivert";
  if (!t.isCustomized) return "utkast";
  return "publisert";
}

function previewFra(t: EmailTemplateRow): string {
  if (!t.htmlContent) return t.subject || t.name;
  const text = t.htmlContent.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  if (!text) return t.subject || t.name;
  return text.length > 180 ? text.slice(0, 177) + "…" : text;
}

export default function MalBibliotek() {
  const { t } = useTranslation();
  const [, setLocation] = useLocation();
  const templates = useEmailTemplates();
  const [kategori, setKategori] = useState<string>("Alle");
  const [statusFilter, setStatusFilter] = useState<Status | "alle">("alle");
  const [valgt, setValgt] = useState<string | null>(null);

  const maler = templates.data ?? [];

  const kategorier = useMemo(() => {
    const set = new Set<string>(["Alle"]);
    maler.forEach((m) => set.add(TYPE_KATEGORI[m.type] ?? "Annet"));
    return Array.from(set);
  }, [maler]);

  const filtrert = useMemo(() => {
    return maler.filter((m) => {
      if (kategori !== "Alle" && (TYPE_KATEGORI[m.type] ?? "Annet") !== kategori) return false;
      if (statusFilter !== "alle" && statusFor(m) !== statusFilter) return false;
      return true;
    });
  }, [maler, kategori, statusFilter]);

  const aktive = maler.filter((m) => m.isActive).length;
  const tilpassede = maler.filter((m) => m.isCustomized).length;
  const utkast = maler.filter((m) => statusFor(m) === "utkast").length;

  const totalVariabler = maler.reduce((s, m) => s + (m.variables ?? []).length, 0);

  const isLoading = templates.isLoading;
  const isError = templates.isError;
  const isReady = templates.isSuccess;

  return (
    <NerveShell
      activeHub="marked"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Markedsføring", "Mal-bibliotek"]}
      pageTitle="Mal-bibliotek"
      pageSubtitle={isReady ? `${maler.length} maler · ${aktive} aktive · ${tilpassede} tilpasset` : "Mal-katalog for e-post"}
      nav={markedNav("mal")}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-import-mal">↶ Importer</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new-mal">+ Ny mal</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">Bibliotek for e-post-maler</div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-mal-summary">
          {isLoading && "Laster mal-bibliotek …"}
          {isError && "Kunne ikke hente mal-bibliotek."}
          {isReady && (
            <>
              {maler.length} maler totalt — {aktive} aktive, {tilpassede} tilpasset, {utkast} utkast.
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="TOTALT MALER"
          value={isReady ? String(maler.length) : isError ? "—" : "…"}
          sub={isReady ? `${utkast} utkast` : "henter …"}
          delta={isError ? "feil" : "live"} deltaTone={isError ? "down" : "up"} icon="▤" />
        <KpiCard accent={accent} label={"AKTIVE MALER"}
          value={isReady ? String(aktive) : isError ? "—" : "…"}
          sub="publisert"
          delta={isError ? "feil" : "live"} deltaTone="up" icon="✉" />
        <KpiCard accent={accent} label="TILPASSEDE"
          value={isReady ? String(tilpassede) : isError ? "—" : "…"}
          sub={isReady ? `${maler.length - tilpassede} bruker standard` : "henter …"}
          delta={isError ? "feil" : "live"} deltaTone="neutral" icon="✎" />
        <KpiCard accent={accent} label="VARIABLER TOTALT"
          value={isReady ? String(totalVariabler) : isError ? "—" : "…"}
          sub={"på tvers av maler"}
          delta={isError ? "feil" : "live"} deltaTone="neutral" icon="◇" />
      </div>

      {isReady ? (
        <AiInsightRow
          items={[
            { tone: tilpassede > 0 ? "mulighet" : "advarsel", label: "TILPASNING", text: tilpassede > 0 ? t("malBibliotek.tilpassedeMalerTilpasset", { count: tilpassede }) : "Ingen maler tilpasset — bruk gjerne standard-bibliotek som start", sub: "Tilpassede maler følger merkets retningslinjer for tone og terminologi." },
            { tone: utkast > 0 ? "advarsel" : "mulighet", label: "STANDARD-MALER", text: utkast > 0 ? t("malBibliotek.utkastMalerBrukerStandard", { count: utkast }) : "Alle maler er enten tilpasset eller pauset", sub: utkast > 0 ? "Vurder å skrive om de mest brukte for å reflektere brand-stemme." : "Bra dekning — fortsett å oppdatere når kampanjer endres." },
          ]}
        />
      ) : (
        <div className="text-[12px] text-slate-500" data-testid="text-mal-insights-pending">
          {isError ? "Insights ikke tilgjengelig — mal-data feilet." : "Insights venter på data …"}
        </div>
      )}

      <Card title="Filter" subtitle={"Smal ned bibliotek på kategori eller status"}>
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <span className="text-[10px] tracking-wider text-slate-500 uppercase w-16">Status</span>
            <div className="flex gap-2">
              {(["alle", "publisert", "utkast", "arkivert"] as const).map((s) => (
                <button
                  key={s}
                  onClick={() => setStatusFilter(s)}
                  className={`text-[11px] px-2.5 py-1 rounded-md border ${statusFilter === s ? `${accent.bg} text-white border-transparent` : "border-slate-200 text-slate-700 hover:bg-slate-50"}`}
                  data-testid={`filter-status-${s}`}
                >
                  {s === "alle" ? "Alle" : STATUS_LABEL[s]}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-[10px] tracking-wider text-slate-500 uppercase w-16">Kategori</span>
            <div className="flex gap-2 flex-wrap">
              {kategorier.map((k) => (
                <button
                  key={k}
                  onClick={() => setKategori(k)}
                  className={`text-[11px] px-2.5 py-1 rounded-md border ${kategori === k ? `${accent.bg} text-white border-transparent` : "border-slate-200 text-slate-700 hover:bg-slate-50"}`}
                  data-testid={`filter-kategori-${k.toLowerCase().replace(/\s+/g, "-")}`}
                >
                  {k}
                </button>
              ))}
            </div>
          </div>
        </div>
      </Card>

      <Card title={t("malBibliotek.malerCount", { count: filtrert.length })} subtitle={"Klikk en mal for forhåndsvisning"}>
        {isLoading && <div className="text-[12px] text-slate-500 py-12 text-center" data-testid="text-mal-loading">Henter mal-bibliotek …</div>}
        {isError && <div className="text-[12px] text-rose-600 py-12 text-center" data-testid="text-mal-error">Kunne ikke hente maler.</div>}
        {isReady && (
          filtrert.length === 0 ? (
            <div className="text-center py-12 text-sm text-slate-500" data-testid="text-empty-maler">
              {"Ingen maler matcher filtrene. Prøv å justere kategori eller status."}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              {filtrert.map((m, i) => {
                const erValgt = valgt === `${m.type}-${i}`;
                const status = statusFor(m);
                const kat = TYPE_KATEGORI[m.type] ?? "Annet";
                return (
                  <div
                    key={`${m.type}-${i}`}
                    onClick={() => setValgt(erValgt ? null : `${m.type}-${i}`)}
                    className={`border rounded-md p-3 cursor-pointer transition ${erValgt ? "border-pink-400 bg-pink-50/30" : "border-slate-200 hover:border-slate-300 hover:bg-slate-50"}`}
                    data-testid={`card-mal-${m.type}-${i}`}
                  >
                    <div className="flex items-start gap-3">
                      <div className="w-9 h-9 rounded-md grid place-items-center text-sm shrink-0 bg-pink-50 text-pink-600">✉</div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-medium text-slate-800" data-testid={`text-mal-navn-${i}`}>{m.name}</span>
                          <StatusPill tone={STATUS_TONE[status]}>{STATUS_LABEL[status]}</StatusPill>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-2 flex-wrap">
                          <span data-testid={`text-mal-kategori-${i}`}>{kat}</span>
                          <span className="text-slate-300">·</span>
                          <span data-testid={`text-mal-emne-${i}`}>{m.subject || "Uten emne"}</span>
                          {m.updatedAt && (
                            <>
                              <span className="text-slate-300">·</span>
                              <span data-testid={`text-mal-redigert-${i}`}>Sist {new Date(m.updatedAt).toLocaleDateString("nb-NO")}</span>
                            </>
                          )}
                        </div>
                        {erValgt && (
                          <div className="mt-3 pt-3 border-t border-slate-100 space-y-2" data-testid={`detalj-mal-${i}`}>
                            <div className="text-[10px] tracking-wider text-slate-500 uppercase">{"Forhåndsvisning"}</div>
                            <div className="text-[12px] text-slate-700 italic bg-slate-50 rounded p-2 border border-slate-100">
                              "{previewFra(m)}"
                            </div>
                            <div className="grid grid-cols-3 gap-2 pt-1">
                              <div>
                                <div className="text-[10px] text-slate-500">Variabler</div>
                                <div className="text-[12px] font-semibold text-slate-800 tabular-nums">{(m.variables ?? []).length}</div>
                              </div>
                              <div>
                                <div className="text-[10px] text-slate-500">Tilpasset</div>
                                <div className="text-[12px] font-semibold text-slate-800">{m.isCustomized ? "Ja" : "Nei"}</div>
                              </div>
                              <div>
                                <div className="text-[10px] text-slate-500">Aktiv</div>
                                <div className={`text-[12px] font-semibold tabular-nums ${m.isActive ? accent.text : "text-slate-500"}`}>{m.isActive ? "Ja" : "Nei"}</div>
                              </div>
                            </div>
                            {(m.variables ?? []).length > 0 && (
                              <div className="flex flex-wrap gap-1 pt-1">
                                {(m.variables ?? []).slice(0, 12).map((v, vi) => (
                                  <span key={vi} className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">{v}</span>
                                ))}
                              </div>
                            )}
                            <div className="flex gap-2 pt-1">
                              <button onClick={(e) => { e.stopPropagation(); setLocation(`/admin/matrixcore/epostmaler?type=${encodeURIComponent(m.type)}`); }} className="text-[11px] border border-slate-200 rounded-md px-2.5 py-1 hover:bg-slate-50 text-slate-700" data-testid={`btn-mal-rediger-${i}`}>{"Rediger →"}</button>
                              <button onClick={(e) => { e.stopPropagation(); }} className="text-[11px] border border-slate-200 rounded-md px-2.5 py-1 hover:bg-slate-50 text-slate-700" data-testid={`btn-mal-dupliser-${i}`}>Dupliser</button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )
        )}
      </Card>
    </NerveShell>
  );
}
