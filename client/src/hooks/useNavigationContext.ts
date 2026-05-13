import { useLocation } from "wouter";
import { useMemo } from "react";

const HUB_LABELS: Record<string, string> = {
  matrixcore: "MatrixCore",
  nettbutikk: "Butikk",
  marked: "Markedsføring",
  innhold: "Innhold",
  okonomi: "Økonomi",
  lager: "Lager",
  kunder: "Kunder",
  ordre: "Ordre",
  fraud: "Adferdsmotor",
  drift: "Drift",
};

function titleize(slug: string): string {
  return slug
    .split("-")
    .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
    .join(" ");
}

export interface NavigationContext {
  hubSlug: string | null;
  programSlug: string | null;
  programLabel: string | null;
  menuItemLabel: string | null;
  currentPath: string;
}

export function useNavigationContext(): NavigationContext {
  const [location] = useLocation();
  return useMemo(() => {
    const parts = location.replace(/^\/+/, "").split("/").filter(Boolean);
    const isAdmin = parts[0] === "admin";
    const hubSlug = isAdmin ? parts[1] ?? null : null;
    const programSlug = isAdmin ? parts[2] ?? null : null;
    const stepSlug = isAdmin ? parts[3] ?? null : null;
    const programLabel = programSlug ? titleize(programSlug) : (hubSlug ? HUB_LABELS[hubSlug] ?? titleize(hubSlug) : null);
    const menuItemLabel = stepSlug ? titleize(stepSlug) : programLabel;
    return {
      hubSlug,
      programSlug,
      programLabel,
      menuItemLabel,
      currentPath: location,
    };
  }, [location]);
}
