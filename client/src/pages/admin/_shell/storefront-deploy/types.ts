// Task #2266 — Felles typer for StorefrontDeploy-panelene.
import type {
  StorefrontDeployConfig,
  StorefrontHealthConfig,
  StorefrontEscalationContact,
} from "@shared/schema/fronts";

export type {
  StorefrontDeployConfig,
  StorefrontHealthConfig,
  StorefrontEscalationContact,
};

export interface FrontSummary {
  id: string;
  slug: string;
  name: string;
}

export interface SenderDomainsResponse {
  domains: string[];
}

export type TimelineFilter = "all" | "restart" | "config" | "test" | "health";

export interface AuditEvent {
  id: string;
  action: string;
  adminUser: string | number | null;
  details: Record<string, unknown> | null;
  createdAt: string;
}

export interface ProbeResult {
  ok: boolean;
  url: string;
  config: { baseUrl: string | null; frontSlug: string | null } | null;
  health: Record<string, unknown> | null;
  error: string | null;
}

export interface TestResult {
  ok: boolean;
  url: string;
  status: number | null;
  ms: number | null;
  body: unknown;
  error: string | null;
}

export interface HealthEffective {
  enabled: boolean;
  intervalMinutes: number;
  failureThreshold: number;
  envOverrides: {
    intervalMinutes: boolean;
    failureThreshold: boolean;
    enabled: boolean;
  };
}

export interface RestartResult {
  ok: boolean;
  phase: "verified" | "hook" | "poll";
  hook: { status: number | null; ms: number; error?: string | null; body?: unknown } | null;
  poll: {
    matched: boolean;
    attempts: number;
    totalMs: number;
    lastHealth: Record<string, unknown> | null;
    lastError: string | null;
  } | null;
  config: StorefrontDeployConfig;
}

export interface ProbeRow {
  id: string;
  probedAt: string;
  ok: boolean;
  status: number | null;
  error: string | null;
  durationMs: number | null;
  url: string | null;
}

export interface UptimeWindow {
  total: number;
  ok: number;
  uptime: number | null;
}

export interface DeployEnv {
  STOREFRONT_PUBLIC_URL: string | null;
  STOREFRONT_ADMIN_BASE_URL: string | null;
  STOREFRONT_FRONT_SLUG: string | null;
  STOREFRONT_BOOTSTRAP_ADMIN_URL: string | null;
  STOREFRONT_HEALTH_INTERVAL_MIN: string | null;
  STOREFRONT_HEALTH_FAILURE_THRESHOLD: string | null;
  STOREFRONT_HEALTH_ENABLED: string | null;
}

export interface RestartHookInfo {
  configured: boolean;
  method: string | null;
  hasToken: boolean;
}

export interface DeployConfigResponse {
  config: StorefrontDeployConfig;
  events: AuditEvent[];
  restartEvents: AuditEvent[];
  lastVerifiedRestartAt: string | null;
  live: ProbeResult | null;
  health: StorefrontHealthConfig;
  healthEffective: HealthEffective;
  probes: ProbeRow[];
  uptime: { last24h: UptimeWindow; last7d: UptimeWindow };
  env: DeployEnv;
  restartHook: RestartHookInfo;
}
