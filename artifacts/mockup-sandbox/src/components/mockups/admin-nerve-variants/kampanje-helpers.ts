import type { AdCampaign } from "../../../hooks/useAdminApi";
import type { KampanjeRecord } from "./KampanjeDetaljDrawer";

export function recordFromCampaign(c: AdCampaign): KampanjeRecord {
  return { kode: c.id, navn: c.name, kanal: c.platform };
}

export function findCampaign(
  all: AdCampaign[] | undefined,
  id: string | null,
): AdCampaign | undefined {
  if (!all || all.length === 0) return undefined;
  if (!id) return [...all].sort((a, b) => (b.spent ?? 0) - (a.spent ?? 0))[0];
  const norm = id.toLowerCase();
  return all.find(
    (c) => c.id === id || (c.id ?? "").toLowerCase() === norm,
  );
}

export function statusFor(c: AdCampaign | undefined): {
  tone: "ok" | "warn" | "crit";
  label: string;
} {
  if (!c) return { tone: "warn", label: "Ukjent" };
  if (c.status === "active") return { tone: "ok", label: "Aktiv" };
  if (c.status === "paused") return { tone: "crit", label: "Pauset" };
  if (c.status === "stopped") return { tone: "crit", label: "Stoppet" };
  if (c.status === "archived") return { tone: "crit", label: "Arkivert" };
  return { tone: "warn", label: c.status };
}

export function formatDato(s: string | null | undefined): string {
  if (!s) return "—";
  return new Date(s).toLocaleDateString("nb-NO", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}
