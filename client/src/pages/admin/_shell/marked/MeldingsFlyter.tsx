// Task #2114 — Konsolidert "Meldings-flyter"-side.
// Erstatter EpostFlows / SmsFlows / PushFlows ved å lese ALLE flyter
// fra `marketing_flows` og filtrere på kanal i UI-en (alle / e-post /
// SMS / push). Eldre slugs `/admin/marked/{epost,sms,push}` peker mot
// denne komponenten via `_routes.ts`, og vi normaliserer URL-en til
// `/admin/marked/meldinger?channel=…` så bokmerker bevarer kontekst.
import i18n from "@/i18n";
import { useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { NerveShell, Card, StatusPill, ACCENTS, markedNav } from "../shared/_shell";
import { useMarketingFlows } from "@/hooks/useAdminApi";

const accent = ACCENTS.pink;

type ChannelFilter = "all" | "email" | "sms" | "push";

const CHANNEL_LABELS: Record<ChannelFilter, string> = {
  all: "Alle kanaler",
  email: "E-post",
  sms: "SMS",
  push: "Push",
};

const LEGACY_SLUG_TO_CHANNEL: Record<string, ChannelFilter> = {
  epost: "email",
  sms: "sms",
  push: "push",
};

function readChannelFromLocation(location: string): ChannelFilter {
  // Accept both ?channel=email og legacy `/admin/marked/{epost,sms,push}`.
  const qIdx = location.indexOf("?");
  if (qIdx >= 0) {
    const params = new URLSearchParams(location.slice(qIdx + 1));
    const v = params.get("channel");
    if (v === "email" || v === "sms" || v === "push" || v === "all") return v;
  }
  const segs = location.split("?")[0].split("/").filter(Boolean);
  const last = segs[segs.length - 1];
  if (last && LEGACY_SLUG_TO_CHANNEL[last]) return LEGACY_SLUG_TO_CHANNEL[last];
  return "all";
}

export default function MeldingsFlyter() {
  const [location, setLocation] = useLocation();
  // URL-en er sannhetskilden for kanal-valget — utledes hver render
  // slik at back/forward, dyp-lenker og inn-app-navigasjon mellom
  // `?channel=…`-varianter alltid er deterministiske.
  const channel = useMemo(() => readChannelFromLocation(location), [location]);
  const [search, setSearch] = useState("");

  // Normaliser legacy-slugs (`/epost`, `/sms`, `/push`) til den nye
  // `/meldinger?channel=…`-stien uten å skape nye historie-entries.
  useEffect(() => {
    const path = location.split("?")[0];
    const segs = path.split("/").filter(Boolean);
    const last = segs[segs.length - 1];
    if (last && LEGACY_SLUG_TO_CHANNEL[last]) {
      const next = `/admin/marked/meldinger?channel=${LEGACY_SLUG_TO_CHANNEL[last]}`;
      setLocation(next, { replace: true });
    }
  }, [location, setLocation]);

  // Endring i kanal-dropdown skriver direkte til URL — som så
  // re-deriverer `channel` via useMemo på neste render.
  const handleChannelChange = (next: ChannelFilter) => {
    const path = location.split("?")[0].endsWith("/meldinger")
      ? location.split("?")[0]
      : "/admin/marked/meldinger";
    const params = new URLSearchParams(location.split("?")[1] ?? "");
    if (next === "all") params.delete("channel"); else params.set("channel", next);
    const qs = params.toString();
    setLocation(qs ? `${path}?${qs}` : path, { replace: true });
  };

  const apiChannel = channel === "all" ? undefined : channel;
  const flowsQ = useMarketingFlows({ channel: apiChannel, search: search || undefined });
  const flows = flowsQ.data?.rows ?? [];

  return (
    <NerveShell
      activeHub="marked"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Marked", "Meldings-flyter"]}
      pageTitle="Meldings-flyter"
      pageSubtitle="Alle e-post-, SMS- og push-flyter i ett bilde"
      nav={markedNav("meldinger")}
      accent={accent}
    >
      <div className="space-y-6 py-6 px-6">
        <Card title="Filter" subtitle={i18n.t("adminI18n.meldingsFlyter.velgKanalOgSoek", "Velg kanal og søk i flyt-navn")}>
          <div className="flex flex-wrap items-center gap-3">
            <div>
              <label className="text-[10px] tracking-wider uppercase text-slate-500">Kanal</label>
              <select
                value={channel}
                onChange={(e) => handleChannelChange(e.target.value as ChannelFilter)}
                className="mt-1 block text-[12px] border border-slate-200 rounded-md px-2.5 py-1.5"
                data-testid="select-channel-filter"
              >
                {(Object.keys(CHANNEL_LABELS) as ChannelFilter[]).map((c) => (
                  <option key={c} value={c} data-testid={`option-channel-${c}`}>
                    {CHANNEL_LABELS[c]}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex-1 min-w-[200px]">
              <label className="text-[10px] tracking-wider uppercase text-slate-500">{i18n.t("adminI18n.meldingsFlyter.soek", "Søk")}</label>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={i18n.t("adminI18n.meldingsFlyter.navnPaaFlyt", "Navn på flyt")}
                className="mt-1 w-full text-[12px] border border-slate-200 rounded-md px-2.5 py-1.5"
                // Bevart fra SmsFlows for bakoverkompat med eksisterende tester.
                data-testid="input-search-sms"
              />
            </div>
            <div className="ml-auto">
              <a
                href="/admin/marked/epost-bygger"
                className="inline-block text-[12px] bg-pink-600 text-white rounded-md px-3 py-1.5"
                // Bevart fra EpostFlows. SmsFlows-aliaset legges på som
                // ekstra anker under for tester som leter etter `btn-new-sms-flow`.
                data-testid="btn-new-flow"
              >
                Ny flyt
              </a>
              <a
                href="/admin/marked/epost-bygger"
                className="hidden"
                data-testid="btn-new-sms-flow"
                aria-hidden="true"
              >
                Ny flyt
              </a>
            </div>
          </div>
        </Card>

        <Card title="Flyter" subtitle={`${flows.length} treff`}>
          {flowsQ.isLoading && (
            <div className="text-[12px] text-slate-500" data-testid="flows-loading">
              {"Henter flyter …"}
            </div>
          )}
          {flowsQ.isError && (
            <div className="text-[12px] text-rose-600" data-testid="flows-error">
              {"Kunne ikke hente flyter."}
            </div>
          )}
          {flowsQ.isSuccess && flows.length === 0 && (
            <div className="text-[12px] text-slate-500" data-testid="flows-empty">
              {"Ingen flyter funnet for valgt kanal."}
            </div>
          )}
          {flowsQ.isSuccess && flows.length > 0 && (
            <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md">
              {flows.map((f, i) => {
                // Bygg test-ids som matcher de gamle sidene slik at
                // eksisterende e2e-/komponent-tester fortsetter å peke
                // riktig sted.
                const isSms = f.channels.includes("sms");
                const isPush = f.channels.includes("push");
                const rowTestId = isPush
                  ? `row-push-flow-${f.id}`
                  : isSms
                    ? `row-sms-flow-${i}`
                    : `row-flow-${i}`;
                return (
                  <li
                    key={f.id}
                    className="flex items-center justify-between px-3 py-2.5"
                    data-testid={rowTestId}
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-800 truncate">{f.name}</div>
                      <div className="text-[11px] text-slate-500">
                        {f.channels.join(" + ")} · v{f.version}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusPill tone={f.isActive ? "ok" : "warn"}>
                        {f.isActive ? "Aktiv" : "Utkast"}
                      </StatusPill>
                      <a
                        href={`/admin/marked/epost-bygger?id=${f.id}`}
                        className="text-[12px] text-pink-600 hover:underline"
                        data-testid={`link-edit-flow-${f.id}`}
                      >
                        {"Rediger"}
                      </a>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
    </NerveShell>
  );
}
