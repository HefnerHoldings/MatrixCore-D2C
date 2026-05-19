// Task #2268 — Felles fixtures for StorefrontDeploy-panel-tester.
import {
  EMPTY_STOREFRONT_DEPLOY_CONFIG,
  EMPTY_STOREFRONT_HEALTH_CONFIG,
} from "@shared/schema/fronts";
import type { DeployConfigResponse } from "../types";

export function makeDeployData(
  overrides: Partial<DeployConfigResponse> = {},
): DeployConfigResponse {
  return {
    config: { ...EMPTY_STOREFRONT_DEPLOY_CONFIG, ...overrides.config },
    events: overrides.events ?? [],
    restartEvents: overrides.restartEvents ?? [],
    lastVerifiedRestartAt: overrides.lastVerifiedRestartAt ?? null,
    live: overrides.live ?? null,
    health: overrides.health ?? { ...EMPTY_STOREFRONT_HEALTH_CONFIG },
    healthEffective: overrides.healthEffective ?? {
      enabled: true,
      intervalMinutes: 5,
      failureThreshold: 3,
      envOverrides: { intervalMinutes: false, failureThreshold: false, enabled: false },
    },
    probes: overrides.probes ?? [],
    uptime: overrides.uptime ?? {
      last24h: { total: 0, ok: 0, uptime: null },
      last7d: { total: 0, ok: 0, uptime: null },
    },
    env: overrides.env ?? {
      STOREFRONT_PUBLIC_URL: "https://royal-tan.no",
      STOREFRONT_ADMIN_BASE_URL: null,
      STOREFRONT_FRONT_SLUG: null,
      STOREFRONT_BOOTSTRAP_ADMIN_URL: null,
      STOREFRONT_HEALTH_INTERVAL_MIN: null,
      STOREFRONT_HEALTH_FAILURE_THRESHOLD: null,
      STOREFRONT_HEALTH_ENABLED: null,
    },
    restartHook: overrides.restartHook ?? {
      configured: true,
      method: "POST",
      hasToken: true,
    },
  };
}
