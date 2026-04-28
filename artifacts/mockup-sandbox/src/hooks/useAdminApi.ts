import { useQuery } from "@tanstack/react-query";

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { credentials: "include" });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`${res.status} ${res.statusText}${text ? ` — ${text}` : ""}`);
  }
  return res.json() as Promise<T>;
}

export interface CustomerStats {
  total: number;
  champions: number;
  loyal: number;
  atRisk: number;
  blocked: number;
}

export interface CustomerRow {
  id: string;
  phone: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  totalOrders: number;
  totalRevenue: number;
  cancelledOrders: number;
  rfmSegment: string | null;
  rfmRecency: number | null;
  rfmFrequency: number | null;
  rfmMonetary: number | null;
  fraudScore: number;
  isBlocked: boolean;
  lastOrderAt: string | null;
  createdAt: string;
}

export interface OrderStats {
  totalOrders: number;
  completedOrders: number;
  pendingOrders: number;
  cancelledOrders: number;
  failedOrders: number;
  totalRevenue: number;
  pendingRevenue: number;
  averageOrderValue: number;
  ordersBySource: { source: string; count: number; revenue: number }[];
  ordersByStatus: { status: string; count: number }[];
}

export interface OrderRow {
  id: string;
  orderNumber: string | null;
  phone: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  orderValue: number;
  status: string;
  source: string | null;
  utmSource: string | null;
  itemCount: number | null;
  createdAt: string;
}

export interface ProductRow {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProductStats {
  total: number;
  active: number;
  draft: number;
  archived: number;
}

export function useCustomerStats() {
  return useQuery<CustomerStats>({
    queryKey: ["/api/admin/customers/stats"],
    queryFn: () => fetchJson<CustomerStats>("/api/admin/customers/stats"),
  });
}

export function useCustomers(opts?: { limit?: number; rfmSegment?: string; search?: string }) {
  const params = new URLSearchParams();
  if (opts?.limit) params.set("limit", String(opts.limit));
  if (opts?.rfmSegment) params.set("rfmSegment", opts.rfmSegment);
  if (opts?.search) params.set("search", opts.search);
  const qs = params.toString();
  const url = `/api/admin/customers${qs ? `?${qs}` : ""}`;
  return useQuery<CustomerRow[]>({
    queryKey: [url],
    queryFn: () => fetchJson<CustomerRow[]>(url),
  });
}

export function useOrderStats(days = 30) {
  return useQuery<OrderStats>({
    queryKey: [`/api/orders/stats?days=${days}`],
    queryFn: () => fetchJson<OrderStats>(`/api/orders/stats?days=${days}`),
  });
}

export function useOrders(opts?: { limit?: number }) {
  const params = new URLSearchParams();
  if (opts?.limit) params.set("limit", String(opts.limit));
  const qs = params.toString();
  const url = `/api/orders${qs ? `?${qs}` : ""}`;
  return useQuery<OrderRow[]>({
    queryKey: [url],
    queryFn: () => fetchJson<OrderRow[]>(url),
  });
}

export function useProducts(opts?: { limit?: number }) {
  const params = new URLSearchParams();
  if (opts?.limit) params.set("limit", String(opts.limit));
  const qs = params.toString();
  const url = `/api/admin/products${qs ? `?${qs}` : ""}`;
  return useQuery<ProductRow[]>({
    queryKey: [url],
    queryFn: () => fetchJson<ProductRow[]>(url),
  });
}

export function useProductStats() {
  return useQuery<ProductStats>({
    queryKey: ["/api/admin/products/stats"],
    queryFn: () => fetchJson<ProductStats>("/api/admin/products/stats"),
  });
}

export function formatNok(value: number): string {
  return new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 0 }).format(Math.round(value));
}

export function formatRelative(iso: string | null | undefined): string {
  if (!iso) return "—";
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "—";
  const diff = Date.now() - then;
  const m = Math.floor(diff / 60000);
  if (m < 1) return "akkurat nå";
  if (m < 60) return `for ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `for ${h} t`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d} d`;
  const mo = Math.floor(d / 30);
  return `${mo} mnd`;
}

export function customerName(c: { firstName: string | null; lastName: string | null; phone: string }): string {
  const fn = (c.firstName || "").trim();
  const ln = (c.lastName || "").trim();
  const full = `${fn} ${ln}`.trim();
  return full || c.phone;
}

export function customerInitials(c: { firstName: string | null; lastName: string | null; phone: string }): string {
  const fn = (c.firstName || "").trim();
  const ln = (c.lastName || "").trim();
  if (fn || ln) {
    return `${fn[0] || ""}${ln[0] || ""}`.toUpperCase() || c.phone.slice(-2);
  }
  return c.phone.slice(-2);
}

import type { KeyboardEvent } from "react";

export function rowKeyboardProps(onActivate: () => void) {
  return {
    role: "button" as const,
    tabIndex: 0,
    onKeyDown: (e: KeyboardEvent<HTMLTableRowElement>) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onActivate();
      }
    },
  };
}
