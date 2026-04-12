export interface HighRiskOrder {
  id: string;
  wooOrderId: string | null;
  firstName: string;
  lastName: string;
  phone: string;
  email: string | null;
  address: string | null;
  city: string | null;
  zipCode: string | null;
  fraudScore: number;
  fraudFlags: string | null;
  fraudReviewed: boolean;
  status: string | null;
  orderValue: number | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
}

export interface FraudProfile {
  id: string;
  phone: string | null;
  email: string | null;
  ipAddress: string | null;
  addressHash: string | null;
  source: string | null;
  wooOrderId: string | null;
  riskType: string | null;
  severity: string | null;
  details: string | null;
  isActive: boolean;
  createdAt: string;
  expiresAt: string | null;
}

export interface FraudAssessment {
  riskLevel: string;
  summary: string;
  concerns: string[];
  recommendation: string;
  reasoning: string;
}

export interface CustomerHistoryData {
  phone: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  totalWooOrders: number;
  completedOrders: number;
  cancelledOrders: number;
  refundedOrders: number;
  failedOrders: number;
  totalSpent: number;
  cancellationRate: number;
  firstOrderDate: string | null;
  lastOrderDate: string | null;
  subscriptionStatus: string | null;
  subscriptionCancelCount: number;
  subscriptionRestartCount: number;
  shortestSubscriptionDays: number | null;
  riskLevel: string;
  riskScore: number;
  riskFlags: string[];
  lastSyncedAt: string | null;
}

export interface CIStats {
  totalCustomers: number;
  lowRisk: number;
  mediumRisk: number;
  highRisk: number;
  criticalRisk: number;
  avgCancellationRate: number;
  lastSyncedAt: string | null;
}

export interface FraudTabProps {
  onNavigate?: (tab: string, filter?: { search: string }) => void;
  onBack?: () => void;
  initialExpandOrder?: string | null;
}

export const severityConfig: Record<string, { label: string; color: string; bg: string }> = {
  low: { label: "Lav", color: "text-green-700", bg: "bg-green-50" },
  medium: { label: "Medium", color: "text-amber-700", bg: "bg-amber-50" },
  high: { label: "Høy", color: "text-orange-700", bg: "bg-orange-50" },
  critical: { label: "Kritisk", color: "text-red-700", bg: "bg-red-50" },
};

const _rlLow = { label: "Lav risiko", color: "text-green-700", bg: "bg-green-50", border: "border-green-200" };
const _rlMed = { label: "Medium risiko", color: "text-amber-700", bg: "bg-amber-50", border: "border-amber-200" };
const _rlHigh = { label: "Høy risiko", color: "text-orange-700", bg: "bg-orange-50", border: "border-orange-200" };
const _rlCrit = { label: "Kritisk risiko", color: "text-red-700", bg: "bg-red-50", border: "border-red-200" };
export const riskLevelConfig: Record<string, { label: string; color: string; bg: string; border: string }> = {
  lav: _rlLow, low: _rlLow,
  medium: _rlMed,
  "høy": _rlHigh, high: _rlHigh,
  kritisk: _rlCrit, critical: _rlCrit,
};

const _rcApprove = { label: "Anbefaler: Godkjenn", color: "text-green-700", bg: "bg-green-50" };
const _rcReject = { label: "Anbefaler: Avvis", color: "text-red-700", bg: "bg-red-50" };
const _rcReview = { label: "Anbefaler: Undersøk nærmere", color: "text-amber-700", bg: "bg-amber-50" };
export const recConfig: Record<string, { label: string; color: string; bg: string }> = {
  godkjenn: _rcApprove, approve: _rcApprove,
  avvis: _rcReject, reject: _rcReject,
  "undersøk nærmere": _rcReview, review: _rcReview,
};

export const statusFlow = [
  { key: "fraud_held", label: "Holdt", color: "bg-red-500" },
  { key: "approved", label: "Godkjent", color: "bg-green-500" },
  { key: "woo_created", label: "WooCommerce", color: "bg-blue-500" },
  { key: "fb_purchase", label: "FB Purchase", color: "bg-purple-500" },
];
