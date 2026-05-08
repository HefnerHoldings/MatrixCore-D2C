// Task #506 — InstalledRow: én rad i listen over installerte connectors.
// Viser status-pill, "Hvelv"-merke når alle påkrevde hemmeligheter ligger
// i `connector_secrets`, eller "Migrer nå"-knapp som trigger
// `migrateExistingSecrets` for radens id. Audit-loggen på serveren
// registrerer hvem som klikket knappen.

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { StatusPill } from "./ui";
import {
  api,
  KIND_LABEL,
  type ConnectorHealthSummary,
  type InstalledConnector,
  type MigrationReport,
} from "./types";
import { ConnectorHealthIcon, ConnectorHealthDetails } from "./ConnectorHealthIcon";
import { AuditLogDrawer } from "./AuditLogDrawer";

import { useTranslation } from "react-i18next";
export function InstalledRow({ row, isSelected, onSelect, health, healthError }: {
  row: InstalledConnector;
  isSelected: boolean;
  onSelect: () => void;
  health: ConnectorHealthSummary | null;
  healthError: boolean;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [healthOpen, setHealthOpen] = useState(false);
  const [auditOpen, setAuditOpen] = useState(false);

  const migrateM = useMutation({
    mutationFn: () => api<{ ok: boolean; report?: MigrationReport; error?: string }>(
      `/api/admin/connectors/${row.id}/migrate-secrets`,
      { method: "POST" },
    ),
    onSuccess: (r) => {
      if (r.ok && r.report) {
        const m = r.report.migratedFields;
        const a = r.report.alreadyMigratedFields;
        const f = r.report.failedFields;
        const scanned = r.report.scannedRows;
        if (scanned === 0) {
          setFeedback({ ok: true, text: "Ingen legacy-rader funnet for denne integrasjonen — den er allerede ren." });
        } else if (f > 0) {
          setFeedback({ ok: false, text: t("installedRow.mMigrertAAlleredeI", { m: m, a: a, f: f })});
        } else {
          setFeedback({ ok: true, text: `${m} migrert, ${a} allerede i hvelv.` });
        }
      } else {
        setFeedback({ ok: false, text: r.error ?? "Ukjent feil" });
      }
      qc.invalidateQueries({ queryKey: ["/api/admin/connectors/installed"] });
      qc.invalidateQueries({ queryKey: [`/api/admin/connectors/${row.id}/secrets`] });
      qc.invalidateQueries({ queryKey: [`/api/admin/connectors/${row.id}/audit`] });
    },
    onError: (err) => setFeedback({ ok: false, text: String((err as Error)?.message ?? err) }),
  });

  const vault = row.vault;
  const showVaultBadge = vault?.allInVault === true && (vault?.requiredKeys.length ?? 0) > 0;
  const showVaultEmpty = vault?.allInVault === true && (vault?.requiredKeys.length ?? 0) === 0;
  const showMigrateButton = vault && !vault.allInVault;
  const missingSummary = vault && vault.missingKeys.length > 0
    ? `Mangler i hvelv: ${vault.missingKeys.join(", ")}`
    : undefined;

  return (
    <div
      data-testid={`row-installed-${row.id}`}
      style={{
        display: "grid", gap: 4,
        background: isSelected ? "#1a2a35" : "#0e1620",
        border: "1px solid #1f2d3d", borderRadius: 6,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 12px" }}>
        <button
          onClick={onSelect}
          data-testid={`button-select-installed-${row.id}`}
          style={{
            flex: 1, textAlign: "left", background: "transparent",
            border: "none", color: "#cde3ee", cursor: "pointer", padding: 0, font: "inherit",
          }}
        >
          <strong>{row.displayName ?? row.provider}</strong>
          <span style={{ marginLeft: 8, opacity: 0.7 }}>{KIND_LABEL[row.kind]} · {row.provider}</span>
        </button>

        {showVaultBadge ? (
          <span
            data-testid={`badge-vault-${row.id}`}
            title={t("installedRow.allePaakrevdeHemmeligheter", { vaultvaultedKey: vault!.vaultedKeys.join(", ") })}
            style={{
              fontSize: 11, padding: "2px 8px", borderRadius: 10,
              border: "1px solid #2d5e4a", background: "#143a2e", color: "#a3e0c7",
              display: "inline-flex", alignItems: "center", gap: 4,
            }}
          >🔒 Hvelv</span>
        ) : null}

        {showVaultEmpty ? (
          <span
            data-testid={`badge-vault-empty-${row.id}`}
            title={"Ingen påkrevde hemmeligheter for denne connectoren."}
            style={{
              fontSize: 11, padding: "2px 8px", borderRadius: 10,
              border: "1px solid #2d4a5e", background: "#0a1218", color: "#8aa3b3",
            }}
          >Ingen secrets</span>
        ) : null}

        {showMigrateButton ? (
          <>
            <span
              data-testid={`badge-vault-missing-${row.id}`}
              title={missingSummary}
              style={{
                fontSize: 11, padding: "2px 8px", borderRadius: 10,
                border: "1px solid #5e4a2d", background: "#3a2e14", color: "#e0c7a3",
              }}
            >Legacy</span>
            <button
              data-testid={`button-migrate-secrets-${row.id}`}
              onClick={(e) => { e.stopPropagation(); migrateM.mutate(); }}
              disabled={migrateM.isPending}
              title="Flytt legacy-hemmeligheter inn i den krypterte hvelven"
              style={{
                padding: "4px 10px", borderRadius: 4, fontSize: 12,
                border: "1px solid #2d4a5e", background: "#143047", color: "#cde3ee",
                cursor: migrateM.isPending ? "wait" : "pointer",
              }}
            >{migrateM.isPending ? "Migrerer…" : "Migrer nå"}</button>
          </>
        ) : null}

        <ConnectorHealthIcon
          connectorId={row.id}
          health={health}
          open={healthOpen}
          onToggle={() => setHealthOpen((v) => !v)}
          error={healthError}
        />

        {/* Task #521 — åpner historikk-drawer som viser alle audit-rader
            (installert/oppdatert/secrets_migrated/…) for denne connectoren. */}
        <button
          type="button"
          data-testid={`button-audit-log-${row.id}`}
          onClick={(e) => { e.stopPropagation(); setAuditOpen(true); }}
          title={"Vis audit-tidslinje (hvem gjorde hva og når)"}
          style={{
            padding: "4px 10px", borderRadius: 4, fontSize: 12,
            border: "1px solid #2d4a5e", background: "#0a1218", color: "#cde3ee",
            cursor: "pointer",
          }}
        >Historikk</button>

        <StatusPill tone={row.status === "active" ? "ok" : row.status === "error" ? "crit" : "warn"}>
          {row.status}
        </StatusPill>
      </div>

      {healthOpen && health && health.alertCount > 0 ? (
        <ConnectorHealthDetails connectorId={row.id} health={health} />
      ) : null}

      {feedback ? (
        <div
          data-testid={`text-migrate-result-${row.id}`}
          style={{
            padding: "0 12px 8px", fontSize: 11,
            color: feedback.ok ? "#7be07b" : "#ef9c9c",
          }}
        >{feedback.ok ? "✓" : "✗"} {feedback.text}</div>
      ) : null}

      {auditOpen ? (
        <AuditLogDrawer
          connectorId={row.id}
          connectorLabel={row.displayName ?? row.provider}
          onClose={() => setAuditOpen(false)}
        />
      ) : null}
    </div>
  );
}
