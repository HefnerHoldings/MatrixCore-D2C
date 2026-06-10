// Task #452 — Cross-channel-utsendelser, oversikt + launcher.
import { useState } from "react";
import { NerveShell, KpiCard, Card, StatusPill, ACCENTS, markedNav } from "../shared/_shell";
import { useCrossChannelSends } from "@/hooks/useAdminApi";
import { CrossChannelWizard } from "./CrossChannelWizard";
import { AdminEmptyState } from "../shared/_states";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.pink;

export default function CrossChannel() {
  const sendsQ = useCrossChannelSends();
  const [showWizard, setShowWizard] = useState(false);
  const rows = sendsQ.data?.rows ?? [];
  const totalReached = rows.reduce((sum, r) => sum + (r.totalReached ?? 0), 0);

  return (
    <NerveShell
      activeHub="marked"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Marked", "Kryss-kanal"]}
      pageTitle="Kryss-kanal-utsendelser"
      pageSubtitle={"Send én melding på tvers av push, e-post og SMS"}
      nav={markedNav("kryss")}
      accent={accent}
    >
      <div className="space-y-6 py-6 px-6">
        <div className="flex items-center justify-between">
          <div className="grid grid-cols-3 gap-3 flex-1 mr-4">
            <KpiCard label="Utsendelser" value={String(rows.length)} hint="Totalt logget" />
            <KpiCard label="Mottakere" value={totalReached.toLocaleString("nb-NO")} hint="Sum sendt" tone="positive" />
            <KpiCard label={"Aktive"} value={String(rows.filter((r) => r.status === "sending").length)} hint={"Pågår nå"} />
          </div>
          <button
            onClick={() => setShowWizard(true)}
            className="text-[12px] bg-pink-600 text-white rounded-md px-4 py-2"
            data-testid="btn-ny-kryss-send"
          >
            + Ny kryss-kanal-send
          </button>
        </div>

        <Card title="Tidligere utsendelser">
          {sendsQ.isLoading && <div className="text-[12px] text-slate-500" data-testid="text-sends-loading">Henter …</div>}
          {sendsQ.isError && (
            <div className="text-[12px] text-rose-600" data-testid="text-sends-error">Kunne ikke hente utsendelser.</div>
          )}
          {sendsQ.isSuccess && rows.length === 0 && (
            <AdminEmptyState />
          )}
          {sendsQ.isSuccess && rows.length > 0 && (
            <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md">
              {rows.map((r) => (
                <li key={r.id} className="flex items-center justify-between px-3 py-2.5" data-testid={`row-cross-send-${r.id}`}>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-slate-800 truncate">{r.name}</div>
                    <div className="text-[11px] text-slate-500">
                      Prioritet: {r.priority.join(" → ")} · {r.totalReached ?? 0} mottakere
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <StatusPill tone={r.status === "sent" ? "ok" : r.status === "failed" ? "crit" : "warn"}>
                      {r.status}
                    </StatusPill>
                    <span className="text-[11px] text-slate-400 tabular-nums">
                      {new Date(r.createdAt).toLocaleString("nb-NO", { dateStyle: "short", timeStyle: "short" })}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {showWizard && (
        <CrossChannelWizard
          onClose={() => setShowWizard(false)}
          onSent={() => {
            setShowWizard(false);
            sendsQ.refetch();
          }}
        />
      )}
    </NerveShell>
  );
}
