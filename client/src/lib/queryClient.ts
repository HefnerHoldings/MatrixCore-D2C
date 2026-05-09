import { QueryClient, QueryFunction } from "@tanstack/react-query";

// Task #1861 — utvidet feil-type. Backend returnerer nå `{ error_code, message? }`
// for kontrakts-feil (f.eks. fra `server/routes/orders.ts`). Vi parser
// JSON-body og henger error_code/details på Error-objektet slik at i18n
// kan slå opp `errors.<error_code>` direkte i UI-laget.
export class ApiError extends Error {
  readonly status: number;
  readonly errorCode: string | null;
  readonly details: Record<string, unknown> | null;
  readonly rawBody: string;

  constructor(status: number, message: string, errorCode: string | null, details: Record<string, unknown> | null, rawBody: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.errorCode = errorCode;
    this.details = details;
    this.rawBody = rawBody;
  }
}

async function throwIfResNotOk(res: Response) {
  if (!res.ok) {
    const rawBody = (await res.text()) || res.statusText;
    let errorCode: string | null = null;
    let details: Record<string, unknown> | null = null;
    let message = rawBody;
    try {
      const parsed = JSON.parse(rawBody) as Record<string, unknown> | null;
      if (parsed && typeof parsed === "object") {
        if (typeof parsed.error_code === "string") errorCode = parsed.error_code;
        if (typeof parsed.message === "string") message = parsed.message;
        else if (typeof parsed.error === "string") message = parsed.error;
        if (parsed.details && typeof parsed.details === "object") {
          details = parsed.details as Record<string, unknown>;
        }
      }
    } catch {
      // Ikke JSON — behold rå tekst som message.
    }
    throw new ApiError(res.status, `${res.status}: ${message}`, errorCode, details, rawBody);
  }
}

export async function apiRequest(
  method: string,
  url: string,
  data?: unknown | undefined,
): Promise<Response> {
  const res = await fetch(url, {
    method,
    headers: data ? { "Content-Type": "application/json" } : {},
    body: data ? JSON.stringify(data) : undefined,
    credentials: "include",
  });

  await throwIfResNotOk(res);
  return res;
}

type UnauthorizedBehavior = "returnNull" | "throw";
export const getQueryFn: <T>(options: {
  on401: UnauthorizedBehavior;
}) => QueryFunction<T> =
  ({ on401: unauthorizedBehavior }) =>
  async ({ queryKey }) => {
    const res = await fetch(queryKey.join("/") as string, {
      credentials: "include",
    });

    if (unauthorizedBehavior === "returnNull" && res.status === 401) {
      return null;
    }

    await throwIfResNotOk(res);
    return await res.json();
  };

export const DASHBOARD_STALE_TIME = 5 * 60 * 1000;

export const dashboardQueryOptions = {
  staleTime: DASHBOARD_STALE_TIME,
  retry: 3,
  retryDelay: (attemptIndex: number) => Math.min(1000 * 2 ** attemptIndex, 8000),
};

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      queryFn: getQueryFn({ on401: "throw" }),
      refetchInterval: false,
      refetchOnWindowFocus: false,
      staleTime: Infinity,
      retry: false,
    },
    mutations: {
      retry: false,
    },
  },
});
