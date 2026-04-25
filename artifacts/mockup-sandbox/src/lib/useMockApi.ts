import { useEffect, useRef, useState } from "react";

export type ApiState<T> =
  | { status: "loading" }
  | { status: "empty" }
  | { status: "error"; message: string }
  | { status: "ready"; data: T };

export type UseMockApiOptions = {
  refetchIntervalMs?: number;
  revalidateOnFocus?: boolean;
};

function joinBase(path: string): string {
  if (typeof window === "undefined") return path;
  const base = (import.meta.env.BASE_URL ?? "/").replace(/\/$/, "");
  return `${base}${path}`;
}

export function useMockApiResource<T>(
  entity: string,
  id: string | null | undefined,
  options?: UseMockApiOptions,
): ApiState<T> {
  const refetchIntervalMs = options?.refetchIntervalMs;
  const revalidateOnFocus = options?.revalidateOnFocus ?? true;

  const [state, setState] = useState<ApiState<T>>({ status: "loading" });

  const stateRef = useRef(state);
  stateRef.current = state;

  const cancelledRef = useRef(false);
  const lastSerializedRef = useRef<string | null>(null);
  const fetcherRef = useRef<((silent: boolean) => Promise<void>) | null>(null);

  useEffect(() => {
    cancelledRef.current = false;

    if (!id) {
      setState({ status: "empty" });
      lastSerializedRef.current = null;
      fetcherRef.current = null;
      return () => {
        cancelledRef.current = true;
      };
    }

    setState({ status: "loading" });
    lastSerializedRef.current = null;

    const url = joinBase(`/__mock-api/${entity}/${encodeURIComponent(id)}`);

    const doFetch = async (silent: boolean) => {
      try {
        const res = await fetch(url, { headers: { Accept: "application/json" } });
        if (cancelledRef.current) return;

        if (res.status === 404) {
          if (!silent || stateRef.current.status !== "ready") {
            lastSerializedRef.current = null;
            setState({ status: "empty" });
          }
          return;
        }

        if (!res.ok) {
          const text = await res.text().catch(() => "");
          if (cancelledRef.current) return;
          if (!silent || stateRef.current.status !== "ready") {
            setState({
              status: "error",
              message: `${res.status} ${res.statusText}${text ? ` — ${text.slice(0, 120)}` : ""}`,
            });
          }
          return;
        }

        const raw = await res.text();
        if (cancelledRef.current) return;

        if (silent && raw === lastSerializedRef.current) return;
        lastSerializedRef.current = raw;

        const data = JSON.parse(raw) as T;
        setState({ status: "ready", data });
      } catch (err) {
        if (cancelledRef.current) return;
        if (!silent || stateRef.current.status !== "ready") {
          setState({
            status: "error",
            message: err instanceof Error ? err.message : "Ukjent feil",
          });
        }
      }
    };

    fetcherRef.current = doFetch;
    doFetch(false);

    return () => {
      cancelledRef.current = true;
      fetcherRef.current = null;
    };
  }, [entity, id]);

  useEffect(() => {
    if (!id) return;
    if (!refetchIntervalMs || refetchIntervalMs <= 0) return;

    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      fetcherRef.current?.(true);
    }, refetchIntervalMs);

    return () => clearInterval(timer);
  }, [entity, id, refetchIntervalMs]);

  useEffect(() => {
    if (!id) return;
    if (!revalidateOnFocus) return;
    if (typeof window === "undefined") return;

    const onFocus = () => fetcherRef.current?.(true);
    const onVisibility = () => {
      if (!document.hidden) fetcherRef.current?.(true);
    };

    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [entity, id, revalidateOnFocus]);

  return state;
}
