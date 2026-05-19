import type { ReactNode } from "react";
import type { useMutation, useQuery } from "@tanstack/react-query";
import { Card, StatusPill } from "./ui";
import { ErrorBanner, LoadingPanel } from "../../shared/_states";
import type {
  AvailableConnector,
  ConnectorHealthSummary,
  InstalledConnector,
} from "./types";
import { InstalledRow } from "./InstalledRow";
import { ConnectorDetail } from "./ConnectorDetail";

import { useTranslation } from "react-i18next";
export function TabButton({ active, onClick, testId, children }: {
  active: boolean; onClick: () => void; testId: string; children: ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      data-testid={testId}
      style={{
        padding: "8px 16px",
        background: "transparent",
        border: "none",
        borderBottom: active ? "2px solid #4aa3c7" : "2px solid transparent",
        color: active ? "#cde3ee" : "#8aa3b3",
        cursor: "pointer",
        fontWeight: active ? 600 : 400,
      }}
    >
      {children}
    </button>
  );
}

export type ConnectorsTabProps = {
  grouped: Array<[string, AvailableConnector[]]>;
  installedQ: ReturnType<typeof useQuery<{ installed: InstalledConnector[] }>>;
  availableQ: ReturnType<typeof useQuery<{ connectors: AvailableConnector[] }>>;
  selectedConnectorId: string | null;
  setSelectedConnectorId: (id: string | null) => void;
  installM: ReturnType<typeof useMutation<unknown, Error, { kind: string; provider: string; displayName: string }>>;
  selectedRow: InstalledConnector | null;
  selectedAvailable: AvailableConnector | null;
  healthByConnector: Map<string, ConnectorHealthSummary>;
  healthError: boolean;
};

export function ConnectorsTab({
  grouped, installedQ, availableQ, selectedConnectorId, setSelectedConnectorId,
  installM, selectedRow, selectedAvailable, healthByConnector, healthError,
}: ConnectorsTabProps) {
  const { t } = useTranslation();
  return (
    <>
      {availableQ.isError ? <ErrorBanner detail="Kunne ikke laste connector-katalog." /> : null}
      {availableQ.isLoading ? <LoadingPanel label={"Laster connectors…"} /> : null}

      {/* ---------- Installerte ---------- */}
      <Card title="Installerte">
        <div style={{ display: "grid", gap: 8 }}>
          {(installedQ.data?.installed ?? []).map((row) => (
            <InstalledRow
              key={row.id}
              row={row}
              isSelected={row.id === selectedConnectorId}
              onSelect={() => setSelectedConnectorId(row.id)}
              health={healthByConnector.get(row.id) ?? null}
              healthError={healthError}
            />
          ))}
          {(installedQ.data?.installed ?? []).length === 0 ? (
            <span style={{ opacity: 0.6 }}>{t("connectorsTab.noConnectorsYet")}</span>
          ) : null}
        </div>
      </Card>

      {/* ---------- Detalj-panel ---------- */}
      {selectedRow && selectedAvailable ? (
        <ConnectorDetail key={selectedRow.id} connector={selectedRow} schema={selectedAvailable} />
      ) : null}

      {/* ---------- Katalog ---------- */}
      {grouped.map(([category, items]) => (
        <Card key={category} title={category}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: 12 }}>
            {items.map((c) => (
              <div
                key={`${c.kind}:${c.provider}`}
                data-testid={`card-available-${c.kind}-${c.provider}`}
                style={{ padding: 12, background: "#0e1620", border: "1px solid #1f2d3d", borderRadius: 6 }}
              >
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <strong>{c.displayName}</strong>
                  {c.supportsWebhooks ? <StatusPill tone="ok">webhooks</StatusPill> : null}
                </div>
                <p style={{ margin: "8px 0 12px", opacity: 0.75, fontSize: 13 }}>{c.description}</p>
                <button
                  data-testid={`button-install-${c.kind}-${c.provider}`}
                  onClick={() => installM.mutate({ kind: c.kind, provider: c.provider, displayName: c.displayName })}
                  disabled={installM.isPending}
                  style={{ padding: "6px 12px", borderRadius: 4, border: "1px solid #2d4a5e", background: "#143047", color: "#cde3ee", cursor: "pointer" }}
                >Installer</button>
              </div>
            ))}
          </div>
        </Card>
      ))}
    </>
  );
}
