import { useCallback, useMemo } from "react";
import { Redirect } from "wouter";
import { ACCENTS, AiInsightRow, Card, KpiCard, StatusPill } from "./_shell";
import { ApiNokkelDetaljDrawerOverlay, ApiNokkelRecord } from "./ApiNokkelDetaljDrawer";
import { useOverlayParam } from "./useOverlayParam";
import {
  AdminApiKeyRow,
  formatRelative,
  useAdminApiKeys,
} from "@/hooks/useAdminApi";

const accent = ACCENTS.emerald;

type KeyTone = "ok" | "warn" | "crit";

function ageDays(iso: string): number {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return 0;
  return Math.max(0, Math.floor((Date.now() - t) / (24 * 3600 * 1000)));
}

function ageLabel(days: number): string {
  if (days < 1) return "i dag";
  if (days === 1) return "1 dg";
  if (days < 30) return `${days} dg`;
  const m = Math.floor(days / 30);
  return `${m} mnd`;
}

function bucketTone(k: AdminApiKeyRow): KeyTone {
  if (!k.isActive) return "crit";
  if (k.expiresAt) {
    const daysLeft = (new Date(k.expiresAt).getTime() - Date.now()) / 86400000;
    if (daysLeft < 7) return "crit";
    if (daysLeft < 30) return "warn";
  }
  if (ageDays(k.createdAt) > 90) return "warn";
  return "ok";
}

function statusLabel(tone: KeyTone, isActive: boolean): string {
  if (!isActive) return "! deaktivert";
  if (tone === "ok") return "● aktiv";
  if (tone === "warn") return "▲ rotér snart";
  return "! utløper";
}

function formatDateNoNo(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("nb-NO", { day: "2-digit", month: "short", year: "numeric" }).format(d);
}

function ownerInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase() || "??";
}

function nameColor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  const palette = ["#0891B2", "#7C3AED", "#059669", "#F59E0B", "#DB2777", "#0EA5E9", "#9333EA"];
  return palette[h % palette.length];
}

export function ApiNoklerPanel({ embedded = false }: { embedded?: boolean } = {}) {
  const keysQ = useAdminApiKeys();
  const rows: AdminApiKeyRow[] = keysQ.data ?? [];
  const isLoading = keysQ.isLoading;
  const error = keysQ.error;

  const totals = useMemo(() => {
    const aktive = rows.filter((r) => r.isActive).length;
    const overAlder = rows.filter((r) => ageDays(r.createdAt) > 90).length;
    const utlopende = rows.filter(
      (r) => r.expiresAt && new Date(r.expiresAt).getTime() - Date.now() < 30 * 86400000,
    ).length;
    return { aktive, overAlder, utlopende, total: rows.length };
  }, [rows]);

  const buildNokkel = (idx: number): ApiNokkelRecord | null => {
    const k = rows[idx];
    if (!k) return null;
    const tone = bucketTone(k);
    const color = nameColor(k.name);
    return {
      id: k.id,
      navn: k.name,
      masked: k.keyPrefix,
      scopes: k.permissions ?? [],
      sist: formatRelative(k.lastUsedAt),
      kall7: "—",
      ownerName: "Systemkonto",
      ownerInitials: ownerInitials(k.name),
      ownerColor: color,
      opprettet: formatDateNoNo(k.createdAt),
      alder: ageLabel(ageDays(k.createdAt)),
      status: tone,
    };
  };

  const resolveNokkel = useCallback(
    (id: string): ApiNokkelRecord | null => {
      const idx = rows.findIndex((r) => r.id === id);
      if (idx < 0) return null;
      return buildNokkel(idx);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows],
  );
  const [valgtNokkel, setValgtNokkel] = useOverlayParam<ApiNokkelRecord>("nokkel", resolveNokkel);

  const subtitle = isLoading
    ? "Laster API-nøkler …"
    : error
      ? "Klarte ikke hente API-nøkler fra serveren."
      : rows.length === 0
        ? "Ingen API-nøkler registrert i systemet."
        : `${totals.aktive} aktive nøkler · ${totals.overAlder} over 90 dager gamle · ${totals.utlopende} utløper innen 30 dager.`;

  const aiItems: Parameters<typeof AiInsightRow>[0]["items"] = [];
  if (error) {
    aiItems.push({
      tone: "kritisk",
      label: "DATAFEIL",
      text: "Klarte ikke å hente API-nøklene fra serveren.",
      sub: String((error as Error).message ?? error),
    });
  } else if (!isLoading && rows.length === 0) {
    aiItems.push({
      tone: "advarsel",
      label: "INGEN NØKLER",
      text: "Ingen API-nøkler er konfigurert ennå.",
      sub: "Generer en ny nøkkel for å gi eksterne tjenester tilgang til API-et.",
    });
  } else {
    if (totals.utlopende > 0) {
      aiItems.push({
        tone: "kritisk",
        label: "UTLØPER SNART",
        text: `${totals.utlopende} nøkkel${totals.utlopende === 1 ? "" : "ler"} utløper innen 30 dager.`,
        sub: "Roter eller forny nøklene før utløpsdato for å unngå avbrudd.",
      });
    }
    if (totals.overAlder > 0) {
      aiItems.push({
        tone: "advarsel",
        label: "ROTASJON",
        text: `${totals.overAlder} nøkkel${totals.overAlder === 1 ? "" : "ler"} er over 90 dager gamle.`,
        sub: "Anbefalt rotasjon hver 90. dag. Rotér sekvensielt for å unngå nedetid.",
      });
    }
    if (aiItems.length === 0 && !isLoading) {
      aiItems.push({
        tone: "mulighet",
        label: "ALT GRØNT",
        text: "Alle nøkler er aktive og innenfor anbefalt levetid.",
        sub: "Ingen rotasjons- eller utløps-handlinger kreves akkurat nå.",
      });
    }
  }

  return (
    <>
      {embedded ? (
        <div className="flex items-center justify-between">
          <div>
            <div className="text-[22px] font-semibold text-slate-900">API-nøkler</div>
            <div className="text-sm text-slate-500 mt-0.5" data-testid="text-apikeys-subtitle">{subtitle}</div>
          </div>
          <div className="flex items-center gap-2">
            <button className="text-sm border border-slate-300 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-rotate-all">↻ Roter alle</button>
            <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new-key">+ Generer ny nøkkel</button>
          </div>
        </div>
      ) : (
        <div>
          <div className="text-[22px] font-semibold text-slate-900">API-nøkler</div>
          <div className="text-sm text-slate-500 mt-0.5" data-testid="text-apikeys-subtitle">{subtitle}</div>
        </div>
      )}

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="AKTIVE NØKLER"     value={isLoading ? "…" : String(totals.aktive)} sub={`av ${totals.total} totalt`} icon="◈" />
        <KpiCard accent={accent} label="OVER 90 DG"         value={isLoading ? "…" : String(totals.overAlder)} sub="bør roteres" deltaTone={totals.overAlder > 0 ? "down" : "up"} icon="↻" />
        <KpiCard accent={accent} label="UTLØPER <30 DG"     value={isLoading ? "…" : String(totals.utlopende)} sub="krever oppmerksomhet" deltaTone={totals.utlopende > 0 ? "down" : "up"} icon="!" />
        <KpiCard accent={accent} label="DEAKTIVERTE"        value={isLoading ? "…" : String(totals.total - totals.aktive)} sub="ikke i bruk" icon="◌" />
      </div>

      {aiItems.length > 0 && <AiInsightRow items={aiItems} />}

      <div className="grid grid-cols-12 gap-4">
        <Card
          title="Nøkler"
          subtitle={
            isLoading
              ? "Henter nøkkel-liste …"
              : error
                ? "Kunne ikke laste data."
                : rows.length === 0
                  ? "Ingen nøkler registrert."
                  : `${rows.length} nøkler — sortert som mottatt`
          }
          className="col-span-12"
          action={
            <button
              className={`text-[11px] ${accent.text} font-mono tracking-wider`}
              data-testid="btn-show-all-keys"
              disabled={rows.length === 0}
            >
              EKSPORTER →
            </button>
          }
        >
          {isLoading && (
            <div className="py-8 text-center text-[12px] text-slate-500" data-testid="text-loading-apikeys">
              Laster API-nøkler …
            </div>
          )}
          {!isLoading && error && (
            <div className="py-6 text-[12px] text-rose-700 bg-rose-50 border border-rose-200 rounded-md p-3" data-testid="text-error-apikeys">
              <div className="font-semibold">Klarte ikke hente API-nøkler</div>
              <div className="font-mono text-[11px] mt-1">{String((error as Error).message ?? error)}</div>
            </div>
          )}
          {!isLoading && !error && rows.length === 0 && (
            <div className="py-8 px-4 border border-dashed border-slate-300 rounded-md bg-slate-50 text-center" data-testid="empty-apikeys">
              <div className="text-[13px] font-semibold text-slate-700">Ingen API-nøkler konfigurert</div>
              <div className="text-[12px] text-slate-500 mt-1">Generer en ny nøkkel for å gi eksterne tjenester tilgang.</div>
              <div className="text-[10px] font-mono tracking-wider text-slate-400 mt-2">IKKE AKTIVERT</div>
            </div>
          )}
          {!isLoading && !error && rows.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-[10px] text-slate-400 uppercase tracking-wider font-mono border-b border-slate-100">
                  <tr>
                    <th className="text-left py-2 font-medium">Navn</th>
                    <th className="text-left py-2 font-medium">Maskert prefiks</th>
                    <th className="text-left py-2 font-medium">Tillatelser</th>
                    <th className="text-left py-2 font-medium">Sist brukt</th>
                    <th className="text-right py-2 font-medium">Rate-limit</th>
                    <th className="text-left py-2 font-medium">Opprettet</th>
                    <th className="text-left py-2 font-medium">Utløper</th>
                    <th className="text-left py-2 font-medium">Status</th>
                    <th className="text-right py-2 font-medium">Handling</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((k, i) => {
                    const tone = bucketTone(k);
                    const color = nameColor(k.name);
                    return (
                      <tr
                        key={k.id}
                        className="cursor-pointer hover:bg-slate-50 transition"
                        onClick={() => {
                          const rec = buildNokkel(i);
                          if (rec) setValgtNokkel(rec, k.id);
                        }}
                        data-testid={`row-key-${k.id}`}
                      >
                        <td className="py-2.5">
                          <div className="flex items-center gap-2">
                            <div className="w-6 h-6 rounded-full text-[10px] grid place-items-center font-semibold text-white" style={{ background: color }}>
                              {ownerInitials(k.name)}
                            </div>
                            <span className="font-medium text-slate-800" data-testid={`text-key-name-${k.id}`}>{k.name}</span>
                          </div>
                        </td>
                        <td className="py-2.5 font-mono text-[11px] text-slate-500" data-testid={`text-key-prefix-${k.id}`}>{k.keyPrefix}</td>
                        <td className="py-2.5">
                          <div className="flex flex-wrap gap-1">
                            {(k.permissions ?? []).length === 0 && (
                              <span className="text-[11px] text-slate-400 italic">ingen</span>
                            )}
                            {(k.permissions ?? []).map((p) => (
                              <span key={p} className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${accent.soft} ${accent.text}`} data-testid={`chip-perm-${k.id}-${p}`}>{p}</span>
                            ))}
                          </div>
                        </td>
                        <td className="py-2.5 text-[11px] text-slate-500 font-mono whitespace-nowrap" data-testid={`text-key-sist-${k.id}`}>{formatRelative(k.lastUsedAt)}</td>
                        <td className="py-2.5 text-right tabular-nums text-[12px] text-slate-600">{k.rateLimit ?? "—"}</td>
                        <td className="py-2.5 text-[11px] text-slate-500 whitespace-nowrap">
                          {formatDateNoNo(k.createdAt)}
                          <div className="text-[10px] font-mono text-slate-400">{ageLabel(ageDays(k.createdAt))}</div>
                        </td>
                        <td className="py-2.5 text-[11px] text-slate-500 whitespace-nowrap" data-testid={`text-key-expires-${k.id}`}>
                          {k.expiresAt ? formatDateNoNo(k.expiresAt) : <span className="italic text-slate-400">aldri</span>}
                        </td>
                        <td className="py-2.5">
                          <StatusPill tone={tone}>{statusLabel(tone, k.isActive)}</StatusPill>
                        </td>
                        <td className="py-2.5 text-right">
                          <button className={`text-[11px] ${accent.text} font-medium hover:underline`} data-testid={`btn-rotate-key-${k.id}`}>Roter →</button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      {valgtNokkel && <ApiNokkelDetaljDrawerOverlay record={valgtNokkel} onClose={() => setValgtNokkel(null)} />}
    </>
  );
}

// Task #731: Standalone-wrapperen er fjernet for å unngå duplisering med
// hub-fanen i KoblingerHub. Selve siden rendres kun som embedded fane via
// /admin/koblinger/apinokler. Default-eksporten under er kun en redirect
// som lar legacy /admin/p/ApiNokler-URL-er fortsatt lande riktig.
// Query-string blir med slik at f.eks. ?nokkel=… åpner samme detalj-drawer.
export default function ApiNokler() {
  const search = typeof window !== "undefined" ? window.location.search : "";
  return <Redirect to={`/admin/koblinger/apinokler${search}`} />;
}
