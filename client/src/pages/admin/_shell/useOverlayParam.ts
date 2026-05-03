import { useCallback, useEffect, useRef, useState } from "react";

const OVERLAY_STATE_KEY = "__overlayOwned";
const OVERLAY_SYNC_EVENT = "overlay-param:sync";

// Drawer-parametre styrt av useOverlayParam. Brukes til å rydde stale
// søsken-parametre fra URL-en når en ny drawer åpnes.
const KNOWN_OVERLAY_PARAMS = [
  "abo",
  "anmeldelse",
  "artikkel",
  "churn",
  "faktura",
  "flow",
  "kampanje",
  "kunde",
  "lager",
  "medlem",
  "nokkel",
  "ordre",
  "policy",
  "produkt",
  "refusjon",
  "regel",
  "sak",
  "segment",
  "variant",
  "webhook",
] as const;

function readParam(param: string): string | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get(param);
}

function hasAnyKnownOverlay(): boolean {
  if (typeof window === "undefined") return false;
  const sp = new URLSearchParams(window.location.search);
  return KNOWN_OVERLAY_PARAMS.some((p) => sp.has(p));
}

function buildUrl(
  param: string,
  value: string | null,
  scrubOthers: boolean,
): string {
  const url = new URL(window.location.href);
  if (value === null || value === undefined || value === "") {
    url.searchParams.delete(param);
  } else {
    url.searchParams.set(param, value);
    if (scrubOthers) {
      for (const other of KNOWN_OVERLAY_PARAMS) {
        if (other !== param) url.searchParams.delete(other);
      }
    }
  }
  return url.toString();
}

function isOwnedState(state: unknown, param: string): boolean {
  if (!state || typeof state !== "object") return false;
  const marker = (state as Record<string, unknown>)[OVERLAY_STATE_KEY];
  return marker === param;
}

function notifySync() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(OVERLAY_SYNC_EVENT));
}

type OverlaySetter<T> = {
  (record: null): void;
  (record: T, id: string): void;
};

export function useOverlayParam<T>(
  param: string,
  resolve: (id: string) => T | null,
): [T | null, OverlaySetter<T>] {
  const [record, setRecord] = useState<T | null>(() => {
    const id = readParam(param);
    return id ? resolve(id) : null;
  });

  const ownsHistoryRef = useRef(false);

  useEffect(() => {
    const sync = () => {
      const id = readParam(param);
      setRecord(id ? resolve(id) : null);
      ownsHistoryRef.current = isOwnedState(window.history.state, param);
    };
    window.addEventListener("popstate", sync);
    window.addEventListener(OVERLAY_SYNC_EVENT, sync);
    return () => {
      window.removeEventListener("popstate", sync);
      window.removeEventListener(OVERLAY_SYNC_EVENT, sync);
    };
  }, [param, resolve]);

  const setOverlay = useCallback(
    ((rec: T | null, id?: string) => {
      if (typeof window === "undefined") {
        setRecord(rec);
        return;
      }

      const currentId = readParam(param);
      const newId = rec === null ? null : id ?? null;

      if (currentId === newId) {
        setRecord(rec);
        return;
      }

      if (newId !== null && currentId === null) {
        const otherOpen = hasAnyKnownOverlay();
        if (otherOpen) {
          window.history.replaceState(
            { [OVERLAY_STATE_KEY]: param },
            "",
            buildUrl(param, newId, true),
          );
          ownsHistoryRef.current = false;
        } else {
          window.history.pushState(
            { [OVERLAY_STATE_KEY]: param },
            "",
            buildUrl(param, newId, true),
          );
          ownsHistoryRef.current = true;
        }
        setRecord(rec);
        notifySync();
      } else if (newId === null && currentId !== null) {
        if (ownsHistoryRef.current) {
          ownsHistoryRef.current = false;
          window.history.back();
        } else {
          window.history.replaceState(
            window.history.state,
            "",
            buildUrl(param, null, false),
          );
          setRecord(null);
          notifySync();
        }
      } else {
        window.history.replaceState(
          window.history.state,
          "",
          buildUrl(param, newId, true),
        );
        setRecord(rec);
        notifySync();
      }
    }) as OverlaySetter<T>,
    [param],
  );

  return [record, setOverlay];
}
