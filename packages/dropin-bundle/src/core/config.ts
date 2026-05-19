// Leser konfig fra <script>-taggen (data-attributter) eller fra
// `window.MatrixCOREConfig` for testbarhet/programmatic boot.
// Holder ingen state — bare en pure leser kalt en gang fra bootstrap.

export interface MatrixCoreConfig {
  tenantId: string;
  frontId: string;
  apiBase: string;
  /** Komma-separert liste av moduler å eager-laste ved boot. Default: tom (alt er on-demand). */
  preload: string[];
  /** Slå av auto-DOM-scanning hvis kunden vil drive alt programmatisk. */
  autoInject: boolean;
  /** Slå av default boot (når host-app vil kalle MatrixCORE.boot() selv). */
  autoBoot: boolean;
  /** Versjonen som ble lastet — settes av build via __MC_VERSION__. */
  version: string;
}

declare const __MC_VERSION__: string;

function findScriptTag(): HTMLScriptElement | null {
  if (typeof document === "undefined") return null;
  const current = (document as Document & { currentScript?: HTMLScriptElement | null }).currentScript;
  if (current && current.tagName === "SCRIPT") return current;
  const scripts = document.getElementsByTagName("script");
  for (let i = scripts.length - 1; i >= 0; i--) {
    const s = scripts[i];
    if (!s.src) continue;
    if (/matrixcore(\.[a-z0-9]+)?\.js(\?.*)?$/i.test(s.src)) return s;
  }
  return null;
}

function deriveApiBase(script: HTMLScriptElement | null, explicit: string | null): string {
  if (explicit && explicit.length > 0) return explicit.replace(/\/$/, "");
  if (script && script.src) {
    try {
      const u = new URL(script.src);
      return `${u.protocol}//${u.host}`;
    } catch {
      /* noop */
    }
  }
  if (typeof location !== "undefined") return `${location.protocol}//${location.host}`;
  return "";
}

export function readConfig(): MatrixCoreConfig {
  const script = findScriptTag();
  const ds = script?.dataset ?? ({} as DOMStringMap);
  const programmatic = (typeof window !== "undefined"
    ? (window as unknown as { MatrixCOREConfig?: Partial<MatrixCoreConfig> }).MatrixCOREConfig
    : undefined) ?? {};

  const preloadRaw = (programmatic.preload as unknown as string | string[] | undefined) ?? ds.matrixcorePreload ?? "";
  const preload = Array.isArray(preloadRaw)
    ? preloadRaw
    : String(preloadRaw).split(",").map((s) => s.trim()).filter(Boolean);

  const autoInject = programmatic.autoInject !== undefined
    ? Boolean(programmatic.autoInject)
    : ds.matrixcoreAutoInject !== "false";

  const autoBoot = programmatic.autoBoot !== undefined
    ? Boolean(programmatic.autoBoot)
    : ds.matrixcoreAutoBoot !== "false";

  return {
    tenantId: String(programmatic.tenantId ?? ds.tenant ?? ds.tenantId ?? "").trim(),
    frontId: String(programmatic.frontId ?? ds.front ?? ds.frontId ?? "").trim(),
    apiBase: deriveApiBase(script, String(programmatic.apiBase ?? ds.api ?? ds.apiBase ?? "")),
    preload,
    autoInject,
    autoBoot,
    version: typeof __MC_VERSION__ !== "undefined" ? __MC_VERSION__ : "dev",
  };
}
