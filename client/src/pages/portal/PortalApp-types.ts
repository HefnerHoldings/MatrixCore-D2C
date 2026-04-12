export type PortalModule = "kampanjer" | "artikler" | "salg" | "svindel" | "varsler";

export interface PortalSession {
  authenticated: boolean;
  userId?: string;
  modules?: PortalModule[];
}

export interface Campaign {
  id: string;
  name: string;
  status: string;
  platform: string;
  objective: string;
  totalImpressions: number;
  totalClicks: number;
  totalSpend: number;
  totalConversions: number;
  totalRevenue: number;
  ctr: string;
  roas: string;
  variantCount: number;
  createdAt: string;
}

export interface Article {
  id: string;
  title: string;
  slug: string;
  status: string;
  publishedAt: string | null;
  scheduledAt: string | null;
  views: number;
  reviewStatus: string | null;
  createdAt: string;
}

export interface SalesData {
  totalOrders: number;
  totalRevenue: number;
  completedCount: number;
  conversionRate: string;
  orders: Array<{
    id: string;
    firstName: string;
    lastName: string;
    orderValue: number;
    status: string;
    createdAt: string;
  }>;
}

export interface FraudOrder {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  orderValue: number;
  fraudScore: number;
  fraudFlags: string | null;
  fraudReviewed: boolean;
  status: string;
  createdAt: string;
}

export interface AlertConfig {
  id: string;
  campaignId: string;
  kpiType: string;
  operator: string;
  threshold: number;
  alertLevel: string;
  active: boolean;
  createdAt: string;
}

export interface AlertEvent {
  id: string;
  campaignId: string;
  kpiType: string;
  actualValue: number;
  threshold: number;
  operator: string;
  alertLevel: string;
  read: boolean;
  createdAt: string;
}

export const MODULE_LABELS: Record<PortalModule, string> = {
  kampanjer: "Kampanjer",
  artikler: "Artikler",
  salg: "Salg",
  svindel: "Svindel",
  varsler: "Varsler",
};

export const MODULE_ICONS: Record<PortalModule, string> = {
  kampanjer: "M11 3.055A9.001 9.001 0 1 0 20.945 13H11V3.055Z M20.488 11H13V3.512A9.025 9.025 0 0 1 20.488 11Z",
  artikler: "M19 5h-14a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2Zm-14 2h14v3H5V7Zm0 10v-5h14v5H5Z",
  salg: "M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm-8 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z",
  svindel: "M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z",
  varsler: "M14.857 17.082a23.848 23.848 0 0 0 5.454-1.31A8.967 8.967 0 0 1 18 9.75V9A6 6 0 0 0 6 9v.75a8.967 8.967 0 0 1-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 0 1-5.714 0m5.714 0a3 3 0 1 1-5.714 0",
};

export function fmtCurrency(val: number) {
  return val >= 1000 ? `${(val / 1000).toFixed(1)}k kr` : `${val} kr`;
}

export function fmtDate(dateStr: string) {
  return new Date(dateStr).toLocaleDateString("nb-NO", { day: "numeric", month: "short" });
}
