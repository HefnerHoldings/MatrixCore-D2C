import { useMemo, useState } from "react";
import { NerveShell, AiInsightRow, Card, StatusPill, ACCENTS, matrixcoreNav } from "./_shell";
import { ErrorBanner, LoadingPanel, describeError } from "./_states";
import { useSiteSettings } from "../../../hooks/useAdminApi";

const accent = ACCENTS.cyan;

const tabs = ["Oversikt", "Org-profil", "Faktura & abo", "Domener & lokaler", "Audit-logg", "AI-policies", "Team & roller"];
const activeTab = "Org-profil";

const palett = ["#0E0E13", "#D4AF37", "#F8F4EB", "#7C3AED", "#0891B2"];

type SocialChannel = { kanal: string; key: keyof PickSocial; placeholder: string };

type PickSocial = {
  socialFacebook: string | null;
  socialInstagram: string | null;
  socialTiktok: string | null;
  socialYoutube: string | null;
};

const SOCIALS: SocialChannel[] = [
  { kanal: "Instagram", key: "socialInstagram", placeholder: "@brand" },
  { kanal: "Facebook", key: "socialFacebook", placeholder: "/brand" },
  { kanal: "TikTok", key: "socialTiktok", placeholder: "@brand" },
  { kanal: "YouTube", key: "socialYoutube", placeholder: "@brand" },
];

export default function OrgProfil() {
  const settings = useSiteSettings();
  const data = settings.data;

  const [showAi, setShowAi] = useState(true);

  const selskapsFelt = useMemo(() => data ? [
    { label: "Org-navn", value: data.companyName ?? "" },
    { label: "Kontakt-e-post", value: data.contactEmail ?? "" },
    { label: "Telefon", value: data.contactPhone ?? "" },
    { label: "Adresse", value: data.contactAddress ?? "" },
    { label: "Postnr / by", value: [data.contactZipCode, data.contactCity].filter(Boolean).join(" ") || "" },
  ] : [], [data]);

  const merkevareFelt = useMemo(() => data ? [
    { label: "Merkevare-navn", value: data.siteName ?? "" },
    { label: "Slogan / tagline", value: data.tagline ?? "" },
    { label: "SEO-tittel (standard)", value: data.seoDefaultTitle ?? "" },
    { label: "SEO-beskrivelse", value: data.seoDefaultDescription ?? "" },
  ] : [], [data]);

  const aiInsights: { tone: "kritisk" | "advarsel" | "mulighet"; label: string; text: string; sub: string }[] = [];
  if (data) {
    if (!data.logoUrl) {
      aiInsights.push({ tone: "advarsel", label: "MANGLER LOGO", text: "Org-logo er ikke satt", sub: "Last opp 512×512 PNG/SVG for korrekt visning i fakturaer og kvitteringer." });
    }
    const missingSocials = SOCIALS.filter((s) => !data[s.key]);
    if (missingSocials.length > 0) {
      aiInsights.push({
        tone: "mulighet",
        label: "SOSIALE KANALER",
        text: `${missingSocials.length} kanaler mangler handle`,
        sub: (missingSocials ?? []).map((s) => s.kanal).join(", "),
      });
    }
    if (!data.seoDefaultDescription) {
      aiInsights.push({ tone: "advarsel", label: "SEO", text: "Mangler standard SEO-beskrivelse", sub: "Brukes som fallback for sider uten egen meta-beskrivelse." });
    }
  }

  const initials = (data?.companyName ?? data?.siteName ?? "?").split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();

  return (
    <NerveShell
      activeHub="matrixcore"
      brand={data?.siteName ?? "Ditt Produkt"}
      productName="MATRIXCORE"
      pageCrumbs={["MatrixCore", "Innstillinger", "Org-profil"]}
      pageTitle="Org-profil"
      pageSubtitle="Selskap, merkevare og sosiale kanaler — sentrale identitets-data"
      nav={matrixcoreNav("org-profil")}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-cancel">Avbryt</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-save-org">Lagre endringer</button>
        </>
      }
    >
      {settings.error && (
        <ErrorBanner title="Kunne ikke hente org-profil" detail={describeError(settings.error)} onRetry={() => settings.refetch()} />
      )}

      <div>
        <div className="text-[22px] font-semibold text-slate-900">Org-profil</div>
        <div className="text-sm text-slate-500 mt-0.5">
          {settings.isLoading ? "Laster …" : `${data?.companyName ?? data?.siteName ?? "—"} · sentrale identitets-data`}
        </div>
      </div>

      <div className="border-b border-slate-200">
        <div className="flex gap-6 -mb-px">
          {(tabs ?? []).map((t) => {
            const active = t === activeTab;
            return (
              <button
                key={t}
                className={`text-[13px] py-3 border-b-2 transition ${active ? `${accent.text} border-cyan-500 font-semibold` : "text-slate-500 border-transparent hover:text-slate-700"}`}
                data-testid={`tab-${(t ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
              >
                {t}
              </button>
            );
          })}
        </div>
      </div>

      {settings.isLoading && <LoadingPanel label="Laster org-profil …" />}

      {data && (
        <>
          <Card title={`${data.siteName ?? "Merkevare"} — Visuell identitet`}>
            <div className="flex items-center gap-8 flex-wrap">
              <div className="flex flex-col items-start gap-2">
                {data.logoUrl ? (
                  <img
                    src={data.logoUrl}
                    alt={`Logo for ${data.siteName ?? data.companyName ?? ""}`}
                    className="w-24 h-24 rounded-xl object-contain bg-white border border-slate-200"
                    data-testid="brand-logo-mark"
                  />
                ) : (
                  <div
                    className="w-24 h-24 rounded-xl grid place-items-center text-white text-2xl font-semibold tracking-wider"
                    style={{ background: "linear-gradient(135deg, #0891B2 0%, #059669 100%)" }}
                    data-testid="brand-logo-mark"
                  >
                    {initials}
                  </div>
                )}
                <div className="text-[10px] tracking-wider text-slate-500 uppercase">Logo</div>
              </div>

              <div className="flex flex-col gap-1 ml-auto">
                <div className="text-[28px] font-bold text-slate-900 leading-tight">{data.siteName ?? "—"}</div>
                <div className="text-[14px] italic text-slate-500">{data.tagline ?? "—"}</div>
                <div className="text-[11px] tracking-wider uppercase text-slate-500 mt-1">{data.companyName ?? "—"}</div>
              </div>
            </div>
          </Card>

          {showAi && aiInsights.length > 0 && <AiInsightRow items={aiInsights} />}
          {showAi === false && null}

          <div className="grid grid-cols-12 gap-4">
            <Card title="Selskap & merkevare" subtitle="Grunnleggende identitet og visuell profil" className="col-span-7">
              <div className="space-y-1">
                {(selskapsFelt ?? []).map((f, i) => (
                  <div key={i} className="grid grid-cols-12 gap-3 items-center py-2.5" data-testid={`field-selskap-${i}`}>
                    <label className="col-span-4 text-[11px] tracking-wider text-slate-500 uppercase">{f.label}</label>
                    <input
                      type="text"
                      defaultValue={f.value}
                      className="col-span-8 text-sm text-slate-800 border border-slate-200 rounded-md px-3 py-1.5 focus:outline-none focus:ring-1 focus:ring-cyan-500"
                      data-testid={`input-selskap-${i}`}
                    />
                  </div>
                ))}
              </div>

              <div className="border-t border-slate-100 my-4 pt-4">
                <div className="text-[10px] tracking-[0.15em] text-slate-500 uppercase mb-3">Merkevare</div>
                <div className="space-y-1">
                  {(merkevareFelt ?? []).map((f, i) => (
                    <div key={i} className="grid grid-cols-12 gap-3 items-center py-2.5" data-testid={`field-merkevare-${i}`}>
                      <label className="col-span-4 text-[11px] tracking-wider text-slate-500 uppercase">{f.label}</label>
                      <input
                        type="text"
                        defaultValue={f.value}
                        className="col-span-8 text-sm text-slate-800 border border-slate-200 rounded-md px-3 py-1.5 focus:outline-none focus:ring-1 focus:ring-cyan-500"
                        data-testid={`input-merkevare-${i}`}
                      />
                    </div>
                  ))}
                </div>
              </div>
            </Card>

            <Card title="Brand-kit" subtitle="Forhåndsvisning av merkevaren" className="col-span-5">
              <div className="space-y-5">
                <div className="bg-slate-50 rounded-md p-5 grid place-items-center">
                  {data.logoUrl ? (
                    <img src={data.logoUrl} alt="" className="w-24 h-24 object-contain" />
                  ) : (
                    <div className="w-24 h-24 rounded-md grid place-items-center bg-slate-900 text-white text-lg font-semibold tracking-wider">{initials}</div>
                  )}
                </div>

                <div>
                  <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-2">Fargepalett (standard)</div>
                  <div className="flex gap-2">
                    {(palett ?? []).map((c, i) => (
                      <div key={i} className="flex-1" data-testid={`color-swatch-${i}`}>
                        <div className="aspect-square rounded-md border border-slate-200" style={{ background: c }} />
                        <div className="text-[9px] text-slate-500 mt-1 text-center font-mono">{c}</div>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-2">Skrifttype-eksempel</div>
                  <div className="border border-slate-200 rounded-md p-4">
                    <div className="text-2xl font-semibold text-slate-900">{data.siteName ?? "—"}</div>
                    <div className="text-sm text-slate-600 mt-1">{data.tagline ?? "—"}</div>
                  </div>
                </div>
              </div>
            </Card>

            <Card title="Sosiale kanaler" subtitle={`${SOCIALS.length} kanaler`} className="col-span-12">
              <ul className="divide-y divide-slate-100">
                {(SOCIALS ?? []).map((s, i) => {
                  const handle = data[s.key];
                  const koblet = !!handle;
                  return (
                    <li key={s.key} className="py-3 grid grid-cols-12 gap-3 items-center" data-testid={`social-row-${s.key}`}>
                      <div className="col-span-3 flex items-center gap-2">
                        <div className="w-7 h-7 rounded-md bg-slate-100 grid place-items-center text-[11px] font-semibold text-slate-600">{s.kanal[0]}</div>
                        <span className="text-sm font-medium text-slate-800">{s.kanal}</span>
                      </div>
                      <input
                        type="text"
                        defaultValue={handle ?? ""}
                        placeholder={s.placeholder}
                        className="col-span-6 text-sm text-slate-700 border border-slate-200 rounded-md px-3 py-1.5 focus:outline-none focus:ring-1 focus:ring-cyan-500"
                        data-testid={`input-social-handle-${s.key}`}
                      />
                      <div className="col-span-2">
                        {koblet
                          ? <StatusPill tone="ok">✓ Koblet</StatusPill>
                          : <StatusPill tone="neutral">Ikke satt</StatusPill>}
                      </div>
                      <div className="col-span-1 text-right">
                        <button className={`text-[11px] ${accent.text} hover:underline`} data-testid={`btn-edit-social-${s.key}`}>Rediger →</button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </Card>
          </div>
        </>
      )}
    </NerveShell>
  );
}
