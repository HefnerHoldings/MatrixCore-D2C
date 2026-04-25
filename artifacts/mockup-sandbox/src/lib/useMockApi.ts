import { useEffect, useState } from "react";

export type ApiState<T> =
  | { status: "loading" }
  | { status: "empty" }
  | { status: "error"; message: string }
  | { status: "ready"; data: T };

function joinBase(path: string): string {
  if (typeof window === "undefined") return path;
  const base = (import.meta.env.BASE_URL ?? "/").replace(/\/$/, "");
  return `${base}${path}`;
}

export function useMockApiResource<T>(
  entity: string,
  id: string | null | undefined,
): ApiState<T> {
  const [state, setState] = useState<ApiState<T>>({ status: "loading" });

  useEffect(() => {
    if (!id) {
      setState({ status: "empty" });
      return;
    }

    let cancelled = false;
    setState({ status: "loading" });

    const url = joinBase(`/__mock-api/${entity}/${encodeURIComponent(id)}`);

    fetch(url, { headers: { Accept: "application/json" } })
      .then(async (res) => {
        if (cancelled) return;
        if (res.status === 404) {
          setState({ status: "empty" });
          return;
        }
        if (!res.ok) {
          const text = await res.text().catch(() => "");
          setState({
            status: "error",
            message: `${res.status} ${res.statusText}${text ? ` — ${text.slice(0, 120)}` : ""}`,
          });
          return;
        }
        const data = (await res.json()) as T;
        setState({ status: "ready", data });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setState({
          status: "error",
          message: err instanceof Error ? err.message : "Ukjent feil",
        });
      });

    return () => {
      cancelled = true;
    };
  }, [entity, id]);

  return state;
}
