// Task #481 — Integrasjoner. Universell admin-flate for connector-fundamentet.
// Lister alle registrerte connectors fra base-registry-en, viser installerte
// instanser, lar admin lagre konfig + secrets (kryptert via SecretStore),
// kjøre "Test tilkobling" og redigere webhook-mappinger (JSONPath → intern
// event-type/feltsti).
//
// Task #1019 — Filen er splittet opp i `./integrasjoner/` (én fil pr.
// hovedseksjon). Denne filen er nå en tynn shell som monterer side-
// skallet, holder side-state og dirigerer mellom de tre fanene
// (Connectors / Webhook-innboks / Mapping-helse). Test-importer fra
// `./Integrasjoner` re-eksporteres nedenfor.

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, NerveShell } from "../shared/_shell";
import { useKoblingerNav } from "./useKoblingerNav";
import {
  api,
  KIND_LABEL,
  type AvailableConnector,
  type ConnectorHealthSummary,
  type InstalledConnector,
  type IntegrasjonerTab,
} from "./integrasjoner/types";
import { useTranslation } from "react-i18next";
import { ConnectorsTab, TabButton } from "./integrasjoner/ConnectorsTab";
import { WebhookInboxPanel } from "./integrasjoner/WebhookInboxPanel";
import { MappingHealthAlertsPanel } from "./integrasjoner/MappingHealthAlertsPanel";

// Task #1019 — bakoverkompatible re-eksporter for tester og andre
// importører som fortsatt henter symbolene direkte fra `./Integrasjoner`.
export { RecurringAlertsSection, buildRecurringCsv } from "./integrasjoner/RecurringAlertsSection";
export type { InstalledConnector, RecurringAlertItem } from "./integrasjoner/types";

const accent = ACCENTS.cyan;

export function Integrasjoner() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [selectedConnectorId, setSelectedConnectorId] = useState<string | null>(null);
  const [tab, setTab] = useState<IntegrasjonerTab>("connectors");

  const availableQ = useQuery<{ connectors: AvailableConnector[] }>({
    queryKey: ["/api/admin/connectors/available"],
    queryFn: () => api("/api/admin/connectors/available"),
  });
  const installedQ = useQuery<{ installed: InstalledConnector[] }>({
    queryKey: ["/api/admin/connectors/installed"],
    queryFn: () => api("/api/admin/connectors/installed"),
  });

  // Task #532 — helse-oppsummering pr. connector. Ikonet ved hver rad
  // baserer seg på antall aktive alarmer her. Refresh hvert 30s slik at
  // ikonet automatisk slår om til grønt når alarmer ryddes uten at admin
  // må laste siden på nytt.
  const healthSummaryQ = useQuery<{ summaries: ConnectorHealthSummary[] }>({
    queryKey: ["/api/admin/connectors/mappings/health-summary"],
    queryFn: () => api("/api/admin/connectors/mappings/health-summary"),
    refetchInterval: 30_000,
  });
  const healthByConnector = useMemo(() => {
    const m = new Map<string, ConnectorHealthSummary>();
    for (const s of healthSummaryQ.data?.summaries ?? []) m.set(s.connectorId, s);
    return m;
  }, [healthSummaryQ.data]);

  const installM = useMutation({
    mutationFn: (body: { kind: string; provider: string; displayName: string }) =>
      api("/api/admin/connectors/install", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/connectors/installed"] }),
  });

  // Task #531 — Naviger fra alarm-listen til den aktuelle webhook-mappingen.
  // Vi setter den aktive connectoren, bytter til "Connectors"-fanen og
  // scroller til mapping-raden i editoren etter at React har malt detalj-
  // panelet. ConnectorDetail rendrer `row-mapping-{id}` som vi puller mot.
  function openMappingForEdit(connectorId: string, mappingId: string) {
    setSelectedConnectorId(connectorId);
    setTab("connectors");
    // Vent til ConnectorDetail er montert. Vi prøver flere ganger fordi
    // mappings-Q kan ha en kort fetch før raden eksisterer i DOM.
    let attempts = 0;
    const tryScroll = () => {
      attempts++;
      const el = document.querySelector(`[data-testid="row-mapping-${mappingId}"]`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        (el as HTMLElement).style.transition = "background 1.5s";
        const original = (el as HTMLElement).style.background;
        (el as HTMLElement).style.background = "#3a2e14";
        window.setTimeout(() => { (el as HTMLElement).style.background = original; }, 1500);
        return;
      }
      if (attempts < 20) window.setTimeout(tryScroll, 150);
    };
    window.setTimeout(tryScroll, 100);
  }

  const grouped = useMemo(() => {
    const out = new Map<string, AvailableConnector[]>();
    for (const c of availableQ.data?.connectors ?? []) {
      const key = c.category ?? KIND_LABEL[c.kind];
      const arr = out.get(key) ?? [];
      arr.push(c);
      out.set(key, arr);
    }
    return Array.from(out.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [availableQ.data]);

  const selectedRow = installedQ.data?.installed.find((i) => i.id === selectedConnectorId) ?? null;
  const selectedAvailable = selectedRow
    ? availableQ.data?.connectors.find((c) => c.kind === selectedRow.kind && c.provider === selectedRow.provider) ?? null
    : null;

  const installedById = useMemo(() => {
    const m = new Map<string, InstalledConnector>();
    for (const r of installedQ.data?.installed ?? []) m.set(r.id, r);
    return m;
  }, [installedQ.data]);

  return (
    <NerveShell
      activeHub="koblinger"
      brand="MatrixCore"
      productName="MATRIXCORE"
      pageCrumbs={["Koblinger", "Integrasjoner"]}
      pageTitle={t("integrations.page.title")}
      pageSubtitle={t("integrations.page.subtitle")}
      nav={useKoblingerNav("integrasjoner")}
      accent={accent}
    >
      <div style={{ display: "grid", gap: 16 }} data-testid="page-integrasjoner">
        {/* ---------- Tab-meny ---------- */}
        <div style={{ display: "flex", gap: 0, borderBottom: "1px solid #1f2d3d" }}>
          <TabButton active={tab === "connectors"} onClick={() => setTab("connectors")} testId="tab-connectors">
            Connectors
          </TabButton>
          <TabButton active={tab === "inbox"} onClick={() => setTab("inbox")} testId="tab-webhook-inbox">
            Webhook-innboks
          </TabButton>
          <TabButton active={tab === "alerts"} onClick={() => setTab("alerts")} testId="tab-mapping-helse">
            Mapping-helse
            {(() => {
              const total = (healthSummaryQ.data?.summaries ?? []).reduce((s, x) => s + x.alertCount, 0);
              if (total <= 0) return null;
              return (
                <span
                  data-testid="badge-mapping-helse-count"
                  style={{
                    marginLeft: 6, fontSize: 10, padding: "1px 6px", borderRadius: 10,
                    background: "#5e2d2d", color: "#eecdcd",
                  }}
                >{total}</span>
              );
            })()}
          </TabButton>
        </div>

        {tab === "inbox" ? (
          <WebhookInboxPanel installed={installedQ.data?.installed ?? []} installedById={installedById} />
        ) : tab === "alerts" ? (
          <MappingHealthAlertsPanel
            installedById={installedById}
            healthSummaryQ={healthSummaryQ}
            onOpenMapping={openMappingForEdit}
          />
        ) : (
          <ConnectorsTab
            grouped={grouped}
            installedQ={installedQ}
            availableQ={availableQ}
            selectedConnectorId={selectedConnectorId}
            setSelectedConnectorId={setSelectedConnectorId}
            installM={installM}
            selectedRow={selectedRow}
            selectedAvailable={selectedAvailable}
            healthByConnector={healthByConnector}
            healthError={healthSummaryQ.isError}
          />
        )}
      </div>
    </NerveShell>
  );
}

export default Integrasjoner;
