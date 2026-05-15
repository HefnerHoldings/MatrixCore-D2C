export function formatDateShort(date: string | null): string {
  if (!date) return "-";
  return new Date(date).toLocaleDateString("nb-NO", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function formatDateTime(date: string | null): string {
  if (!date) return "-";
  return new Date(date).toLocaleDateString("nb-NO", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatKr(value: number | undefined | null): string {
  if (value == null || isNaN(value)) return "0 kr";
  return value.toLocaleString("nb-NO", { minimumFractionDigits: 0, maximumFractionDigits: 0 }) + " kr";
}

export function formatKrCompact(value: number | undefined | null): string {
  if (value == null || isNaN(value)) return "0 kr";
  if (value >= 1000000) return `${(value / 1000000).toFixed(1)}M kr`;
  if (value >= 10000) return `${(value / 1000).toFixed(0)}k kr`;
  if (value >= 1000) return `${(value / 1000).toFixed(1)}k kr`;
  return value.toLocaleString("nb-NO") + " kr";
}

export function getStatusBadgeClass(status: string): string {
  switch (status) {
    case "completed":
      return "bg-green-100 text-green-700";
    case "published":
      return "bg-green-100 text-green-700";
    case "failed":
    case "cancelled":
      return "bg-red-100 text-red-700";
    case "pending":
      return "bg-yellow-100 text-yellow-700";
    case "processing":
      return "bg-blue-100 text-blue-700";
    case "shipped":
      return "bg-purple-100 text-purple-700";
    case "scheduled":
      return "bg-blue-100 text-blue-700";
    case "draft":
      return "bg-stone-100 text-stone-700";
    default:
      return "bg-stone-100 text-stone-600";
  }
}

export function getStatusLabel(status: string): string {
  const labels: Record<string, string> = {
    completed: "Fullført",
    published: "Publisert",
    failed: "Feilet",
    cancelled: "Kansellert",
    pending: "Venter",
    processing: "Behandles",
    shipped: "Sendt",
    scheduled: "Planlagt",
    draft: "Utkast",
    running: "Kjører",
  };
  return labels[status] || status;
}

export async function apiRequest<T = unknown>(
  url: string,
  options?: RequestInit
): Promise<T> {
  const res = await fetch(url, {
    credentials: "include",
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options?.headers,
    },
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({} as Record<string, unknown>));
    const ed = errorData as { error?: string; message?: string; code?: string };
    const err = new Error(ed.error || ed.message || `Feil (${res.status})`) as Error & {
      status?: number;
      code?: string;
      details?: Record<string, unknown>;
    };
    err.status = res.status;
    if (typeof ed.code === "string") err.code = ed.code;
    err.details = errorData as Record<string, unknown>;
    throw err;
  }
  return res.json();
}
