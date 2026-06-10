import { useQuery } from "@tanstack/react-query";

export interface AdminMe {
  id: string;
  name: string;
  email: string;
  initials: string;
  role: string;
  roleLabel: string;
  frontId: string | null;
  unlockedHubs?: string[];
  // Task #1668 — Brukerens foretrukne admin-UI-språk ("nb" | "en").
  // null/undefined = ikke satt; klienten faller tilbake til localStorage
  // og deretter til default ("nb").
  preferredLocale?: string | null;
  // Task #1672 — Brukerens foretrukne tidssone (IANA-navn) og datoformat.
  // null/undefined = ikke satt; admin-formatters bruker default
  // (Europe/Oslo, dd.MM.yyyy).
  preferredTimezone?: string | null;
  preferredDateFormat?: string | null;
  // Task #2389 — Sist valgte tidsrom for lønnsomhets-rapport / dashboard
  // (i dager). null/undefined = ikke satt; UI faller tilbake til 30 dager.
  dashboardPeriodDays?: number | null;
  // Task #2929 — Profilbilde for admin. Vises i admin-headeren og i den
  // kunde-vendte chat-widgeten når agenten har overtatt samtalen. null =
  // ikke satt; UI faller tilbake til initialer.
  avatarUrl?: string | null;
  // Task #2935 — Stilling/tittel og team/avdeling. Vises i chat-popoveren
  // hos kunden under agentens navn. Begge er valgfrie; null = ikke satt.
  title?: string | null;
  team?: string | null;
  // Task #2182 — ISO-tidsstempel for siste innlogging; brukes av
  // useOrbPersona som første-besøk-anker for inaktivitets-deteksjon.
  lastActiveAt?: string | null;
}

const STALE_MS = 30 * 1000;

async function fetchAdminMe(): Promise<AdminMe | null> {
  const res = await fetch("/api/admin/me", { credentials: "include" });
  if (res.status === 401) return null;
  if (!res.ok) {
    const text = (await res.text()) || res.statusText;
    throw new Error(`${res.status}: ${text}`);
  }
  return (await res.json()) as AdminMe;
}

export function useAdminMe() {
  const query = useQuery<AdminMe | null>({
    queryKey: ["/api/admin/me"],
    queryFn: fetchAdminMe,
    staleTime: STALE_MS,
    gcTime: STALE_MS,
    retry: false,
    refetchOnWindowFocus: true,
  });

  return {
    user: query.data ?? null,
    isLoading: query.isLoading,
    isError: query.isError,
    isUnauthorized: query.data === null && !query.isLoading && !query.isError,
    refetch: query.refetch,
  };
}
