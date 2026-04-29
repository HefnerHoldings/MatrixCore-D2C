import { useCallback, useEffect, useRef, useState } from "react";

const OVERLAY_STATE_KEY = "__overlayOwned";

function readParam(param: string): string | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get(param);
}

function buildUrl(param: string, value: string | null): string {
  const url = new URL(window.location.href);
  if (value === null) {
    url.searchParams.delete(param);
  } else {
    url.searchParams.set(param, value);
  }
  return url.toString();
}

function isOwnedState(state: unknown, param: string): boolean {
  if (!state || typeof state !== "object") return false;
  const marker = (state as Record<string, unknown>)[OVERLAY_STATE_KEY];
  return marker === param;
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
    const onPop = () => {
      // Sync rene state-overganger fra URL — vi rydder *ikke* orphan-parametere
      // her fordi datasettet kan være under første lasting (deep-link / bookmark).
      // Eksplisitt close og drawer-bytte håndteres i `setOverlay` under.
      const id = readParam(param);
      setRecord(id ? resolve(id) : null);
      ownsHistoryRef.current = isOwnedState(window.history.state, param);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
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
        window.history.pushState(
          { [OVERLAY_STATE_KEY]: param },
          "",
          buildUrl(param, newId),
        );
        ownsHistoryRef.current = true;
        setRecord(rec);
      } else if (newId === null && currentId !== null) {
        if (ownsHistoryRef.current) {
          ownsHistoryRef.current = false;
          window.history.back();
        } else {
          window.history.replaceState(
            window.history.state,
            "",
            buildUrl(param, null),
          );
          setRecord(null);
        }
      } else {
        window.history.replaceState(
          window.history.state,
          "",
          buildUrl(param, newId),
        );
        setRecord(rec);
      }
    }) as OverlaySetter<T>,
    [param],
  );

  return [record, setOverlay];
}
