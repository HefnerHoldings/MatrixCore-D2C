import { useCallback, useEffect, useState } from "react";

function readParam(param: string): string | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get(param);
}

function writeParam(param: string, value: string | null) {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  if (value === null) {
    url.searchParams.delete(param);
  } else {
    url.searchParams.set(param, value);
  }
  window.history.replaceState({}, "", url.toString());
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

  useEffect(() => {
    const onPop = () => {
      const id = readParam(param);
      setRecord(id ? resolve(id) : null);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [param, resolve]);

  const setOverlay = useCallback(
    ((rec: T | null, id?: string) => {
      setRecord(rec);
      writeParam(param, rec === null ? null : id ?? null);
    }) as OverlaySetter<T>,
    [param],
  );

  return [record, setOverlay];
}
