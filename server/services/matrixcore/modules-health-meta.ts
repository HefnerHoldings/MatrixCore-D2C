// Task #2937 — Server-side modul-helse-mapping. SSoT ligger i
// `shared/matrixcore/modules-runtime-meta.ts` slik at admin-UI-katalogen og
// runtime-helse-endepunktet ikke kan driftes ut av synk. Vi re-eksporterer
// her med de gamle felt-navnene (`envVars`/`MODULE_HEALTH_META`) for å
// minimere endring i resten av server-koden.

import {
  MODULE_RUNTIME_META,
  getModuleRuntimeIds,
  type ModuleRuntimeMeta,
} from "@shared/matrixcore/modules-runtime-meta";

export interface ModuleHealthMeta {
  envVars: string[];
  automationKinds: string[];
  connectorKind?: string;
  integrationIds?: string[];
}

function toHealthMeta(m: ModuleRuntimeMeta): ModuleHealthMeta {
  return {
    envVars: m.runtimeEnvVars,
    automationKinds: m.automationKinds,
    connectorKind: m.connectorKind,
    integrationIds: m.integrationIds,
  };
}

export const MODULE_HEALTH_META: Record<string, ModuleHealthMeta> =
  Object.fromEntries(
    Object.entries(MODULE_RUNTIME_META).map(([id, m]) => [id, toHealthMeta(m)]),
  );

export function getModuleIds(): string[] {
  return getModuleRuntimeIds();
}
