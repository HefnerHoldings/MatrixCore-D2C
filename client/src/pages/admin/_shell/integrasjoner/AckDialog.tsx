// Task #988 — Liten modal-dialog for å kvittere ut en mapping-alarm.
// Standard-snooze-valg er 4t, 24t, 7d eller "ingen tidsfrist" (alarmen
// blir liggende i kvittert-listen til en operatør fjerner kvitteringen
// eller monitor-tjenesten friskmelder den).
import { useState } from "react";

import { useTranslation } from "react-i18next";
const SNOOZE_PRESETS: Array<{ label: string; hours: number | null }> = [
  { label: "4 timer", hours: 4 },
  { label: "24 timer", hours: 24 },
  { label: "7 dager", hours: 24 * 7 },
  { label: t("ackDialog:ingenTidsfrist"), hours: null },
];

export function AckDialog({
  dialog,
  onClose,
  onSubmit,
  isPending,
  error,
}: {
  dialog: { alertId: string; connectorLabel: string; sourcePath: string; targetEvent: string };
  onClose: () => void;
  onSubmit: (comment: string, snoozeHours: number | null) => void;
  isPending: boolean;
  error: string | null;
}) {
  const [comment, setComment] = useState("");
  const [snoozeHours, setSnoozeHours] = useState<number | null>(24);
  return (
    <div
      data-testid="dialog-ack-alert"
      style={{
        position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)",
        display: "flex", alignItems: "center", justifyContent: "center",
        zIndex: 1000, padding: 16,
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "#0e1620", border: "1px solid #2d4a5e", borderRadius: 6,
          padding: 18, maxWidth: 440, width: "100%", color: "#cde3ee",
          display: "grid", gap: 12,
        }}
      >
        <div style={{ fontSize: 14, fontWeight: 600 }}>Kvitter ut alarm</div>
        <div style={{ fontSize: 12, opacity: 0.85 }}>
          <div><strong>{dialog.connectorLabel}</strong></div>
          <div style={{ fontFamily: "monospace", marginTop: 2, fontSize: 11 }}>
            <code>{dialog.sourcePath}</code> → <code>{dialog.targetEvent}</code>
          </div>
        </div>
        <label style={{ display: "grid", gap: 4, fontSize: 12 }}>
          Kommentar (valgfri)
          <textarea
            data-testid="input-ack-comment"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            rows={3}
            placeholder={t("ackDialog:fEksVarsletLeverandoerVenter")}
            style={{
              padding: 8, borderRadius: 3, background: "#0a1218",
              color: "#cde3ee", border: "1px solid #1f2d3d", fontSize: 12,
              fontFamily: "inherit", resize: "vertical",
            }}
          />
        </label>
        <div style={{ display: "grid", gap: 4, fontSize: 12 }}>
          <span>Skjul fra default-listen i</span>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {SNOOZE_PRESETS.map((p) => {
              const active = snoozeHours === p.hours;
              return (
                <button
                  key={String(p.hours)}
                  type="button"
                  data-testid={`button-snooze-${p.hours ?? "none"}`}
                  onClick={() => setSnoozeHours(p.hours)}
                  style={{
                    padding: "4px 10px", fontSize: 11, borderRadius: 3, cursor: "pointer",
                    border: active ? "1px solid #4aa3c7" : "1px solid #2d4a5e",
                    background: active ? "#143047" : "#0a1218",
                    color: active ? "#cde3ee" : "#8aa3b3",
                  }}
                >{p.label}</button>
              );
            })}
          </div>
        </div>
        {error ? (
          <div data-testid="text-ack-error" style={{ fontSize: 11, color: "#e0a3a3" }}>
            {t("ackDialog:klarteIkkeAaLagre")}: {error}
          </div>
        ) : null}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button
            type="button"
            data-testid="button-ack-cancel"
            onClick={onClose}
            disabled={isPending}
            style={{
              padding: "6px 12px", fontSize: 12, borderRadius: 3,
              border: "1px solid #2d4a5e", background: "transparent", color: "#cde3ee",
              cursor: isPending ? "wait" : "pointer",
            }}
          >{t("ackDialog:avbryt")}<//button>
          <button
            type="button"
            data-testid="button-ack-submit"
            onClick={() => onSubmit(comment.trim(), snoozeHours)}
            disabled={isPending}
            style={{
              padding: "6px 12px", fontSize: 12, borderRadius: 3,
              border: "1px solid #2d5e4a", background: "#143a2e", color: "#a3e0c7",
              cursor: isPending ? "wait" : "pointer",
            }}
          >{isPending ? "Lagrer…" : "Kvitter ut"}</button>
        </div>
      </div>
    </div>
  );
}
