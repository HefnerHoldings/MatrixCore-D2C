import { useCallback, useEffect, useRef, useState } from "react";

export type ApiState<T> =
  | { status: "loading" }
  | { status: "empty" }
  | { status: "error"; message: string }
  | { status: "ready"; data: T };

export type UseMockApiOptions = {
  refetchIntervalMs?: number;
  revalidateOnFocus?: boolean;
};

export type FieldErrors = Record<string, string>;

export type MutationState<T> =
  | { status: "idle" }
  | { status: "saving" }
  | { status: "success"; data: T; savedAt: number }
  | { status: "error"; message: string; fieldErrors: FieldErrors };

export type MutationMethod = "POST" | "PUT" | "DELETE";

export type MutationResult<T> =
  | { ok: true; data: T }
  | { ok: false; message: string; fieldErrors: FieldErrors };

function joinBase(path: string): string {
  if (typeof window === "undefined") return path;
  const base = (import.meta.env.BASE_URL ?? "/").replace(/\/$/, "");
  return `${base}${path}`;
}

function buildUrl(entity: string, id: string): string {
  return joinBase(`/__mock-api/${entity}/${encodeURIComponent(id)}`);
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

    const doFetch = async (silent: boolean) => {
      try {
        const res = await fetch(buildUrl(entity, id), { headers: { Accept: "application/json" } });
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

export async function mockApiSend<T>(
  entity: string,
  id: string,
  method: MutationMethod,
  body?: unknown,
): Promise<MutationResult<T>> {
  let res: Response;
  try {
    res = await fetch(buildUrl(entity, id), {
      method,
      headers: {
        Accept: "application/json",
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : "Nettverksfeil",
      fieldErrors: {},
    };
  }

  let payload: unknown = null;
  const text = await res.text().catch(() => "");
  if (text.length > 0) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }

  if (!res.ok) {
    const errPayload =
      payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
    const message =
      typeof errPayload.error === "string"
        ? (errPayload.error as string)
        : `${res.status} ${res.statusText}`;
    const fieldErrors =
      errPayload.fieldErrors && typeof errPayload.fieldErrors === "object"
        ? (errPayload.fieldErrors as FieldErrors)
        : {};
    return { ok: false, message, fieldErrors };
  }

  return { ok: true, data: payload as T };
}

export function useMockApiMutation<T>(entity: string, id: string | null | undefined) {
  const [state, setState] = useState<MutationState<T>>({ status: "idle" });
  const reqIdRef = useRef(0);

  const mutate = useCallback(
    async (method: MutationMethod, body?: unknown): Promise<MutationResult<T>> => {
      if (!id) {
        const message = "Mangler id — kan ikke lagre.";
        setState({ status: "error", message, fieldErrors: {} });
        return { ok: false, message, fieldErrors: {} };
      }
      const reqId = ++reqIdRef.current;
      setState({ status: "saving" });
      const result = await mockApiSend<T>(entity, id, method, body);
      if (reqId !== reqIdRef.current) return result;
      if (result.ok) {
        setState({ status: "success", data: result.data, savedAt: Date.now() });
      } else {
        setState({
          status: "error",
          message: result.message,
          fieldErrors: result.fieldErrors,
        });
      }
      return result;
    },
    [entity, id],
  );

  const reset = useCallback(() => {
    reqIdRef.current++;
    setState({ status: "idle" });
  }, []);

  return { state, mutate, reset };
}
