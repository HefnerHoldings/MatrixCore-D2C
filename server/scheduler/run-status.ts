interface RunInfo {
  lastRunAt: number;
  lastSuccessAt: number | null;
  lastResult: string | null;
  lastError: string | null;
}

const RUNS = new Map<string, RunInfo>();

export function recordRunSuccess(name: string, result: string): void {
  const now = Date.now();
  RUNS.set(name, {
    lastRunAt: now,
    lastSuccessAt: now,
    lastResult: result,
    lastError: null,
  });
}

export function recordRunError(name: string, error: string): void {
  const prev = RUNS.get(name);
  RUNS.set(name, {
    lastRunAt: Date.now(),
    lastSuccessAt: prev?.lastSuccessAt ?? null,
    lastResult: prev?.lastResult ?? null,
    lastError: error,
  });
}

export interface RunStatus {
  name: string;
  lastRunAt: string | null;
  lastSuccessAt: string | null;
  lastResult: string | null;
  lastError: string | null;
  ageMinutes: number | null;
}

export function getRunStatuses(names: string[]): RunStatus[] {
  const now = Date.now();
  return names.map((name) => {
    const r = RUNS.get(name);
    if (!r) {
      return {
        name,
        lastRunAt: null,
        lastSuccessAt: null,
        lastResult: null,
        lastError: null,
        ageMinutes: null,
      };
    }
    return {
      name,
      lastRunAt: new Date(r.lastRunAt).toISOString(),
      lastSuccessAt: r.lastSuccessAt ? new Date(r.lastSuccessAt).toISOString() : null,
      lastResult: r.lastResult,
      lastError: r.lastError,
      ageMinutes: Math.floor((now - r.lastRunAt) / 60_000),
    };
  });
}
