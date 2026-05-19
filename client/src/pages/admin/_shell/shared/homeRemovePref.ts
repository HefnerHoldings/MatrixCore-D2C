import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchJson } from "@/hooks/useAdminApi";

// Task #1648 — bryter for «bekreft før fjerning via søppelkasse-dra».
// Task #1653 — preferansen persisteres nå på admin-bruker via
// /api/admin/user-prefs (felt `homePrefs.confirmTrashRemoval`) slik at den
// følger brukeren på tvers av nettlesere/enheter. localStorage brukes
// fortsatt som rask synkron fallback (initial read før server-respons og
// ved offline) og som speil ved skriving for optimistisk UI.

export const HOME_CONFIRM_TRASH_REMOVAL_KEY =
  "royal-tan/admin-home-confirm-trash-removal";

const CHANGE_EVENT = "royal-tan/admin-home-confirm-trash-removal-change";

export function readHomeConfirmTrashRemoval(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const raw = window.localStorage.getItem(HOME_CONFIRM_TRASH_REMOVAL_KEY);
    if (raw === null) return true;
    return raw !== "false";
  } catch {
    return true;
  }
}

export function writeHomeConfirmTrashRemoval(value: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      HOME_CONFIRM_TRASH_REMOVAL_KEY,
      value ? "true" : "false",
    );
    window.dispatchEvent(
      new CustomEvent(CHANGE_EVENT, { detail: value }),
    );
  } catch {
  }
}

type UserPrefsResponse = {
  recentRoutes?: string[];
  favorites?: string[];
  nettbutikkLayout?: unknown;
  homePrefs?: { confirmTrashRemoval?: boolean } | null;
};

async function putHomePrefs(prefs: { confirmTrashRemoval: boolean }): Promise<void> {
  const res = await fetch("/api/admin/user-prefs/home-prefs", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prefs }),
  });
  if (!res.ok) throw new Error("Kunne ikke lagre preferanse");
}

export function useHomeConfirmTrashRemoval(): [boolean, (next: boolean) => void] {
  const qc = useQueryClient();
  // Lokal speilet verdi for synkron lesing (driver UI før serveren svarer
  // og på tvers av andre faner via storage-event).
  const [local, setLocal] = useState<boolean>(() => readHomeConfirmTrashRemoval());

  // Server-verdien er sannhetskilden når den finnes.
  const prefsQ = useQuery<UserPrefsResponse>({
    queryKey: ["/api/admin/user-prefs"],
    queryFn: () => fetchJson<UserPrefsResponse>("/api/admin/user-prefs"),
    staleTime: 30_000,
  });
  const serverValue = prefsQ.data?.homePrefs?.confirmTrashRemoval;

  // Når serveren svarer, oppdater localStorage-speilet (uten å lage en
  // unødvendig endrings-loop).
  useEffect(() => {
    if (typeof serverValue !== "boolean") return;
    if (serverValue !== readHomeConfirmTrashRemoval()) {
      writeHomeConfirmTrashRemoval(serverValue);
    }
    setLocal(serverValue);
  }, [serverValue]);

  // Lytt på endringer i andre faner / komponenter.
  useEffect(() => {
    const onCustom = (e: Event) => {
      const detail = (e as CustomEvent<boolean>).detail;
      if (typeof detail === "boolean") setLocal(detail);
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === HOME_CONFIRM_TRASH_REMOVAL_KEY) {
        setLocal(readHomeConfirmTrashRemoval());
      }
    };
    window.addEventListener(CHANGE_EVENT, onCustom as EventListener);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(CHANGE_EVENT, onCustom as EventListener);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const saveMut = useMutation({
    mutationFn: (next: boolean) => putHomePrefs({ confirmTrashRemoval: next }),
    onSuccess: (_data, next) => {
      // Patch cachen så useAdminUserPrefs-konsumenter ser den nye verdien.
      qc.setQueryData<UserPrefsResponse | undefined>(
        ["/api/admin/user-prefs"],
        (prev) => ({
          ...(prev ?? {}),
          homePrefs: { ...(prev?.homePrefs ?? {}), confirmTrashRemoval: next },
        }),
      );
    },
  });

  const set = (next: boolean) => {
    // Optimistisk: oppdater lokalt + localStorage-speil umiddelbart, og
    // skriv til server i bakgrunnen.
    writeHomeConfirmTrashRemoval(next);
    setLocal(next);
    saveMut.mutate(next);
  };

  // Foretrekk server-verdien når den er tilgjengelig; fall tilbake til
  // localStorage-speilet ellers.
  const value = typeof serverValue === "boolean" ? serverValue : local;
  return [value, set];
}
