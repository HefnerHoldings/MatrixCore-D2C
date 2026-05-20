// Task #2966 — Felles forward-pass critical-path-beregning, delt mellom
// project detail GET og collab timeline-endepunkt.
export type CriticalPathOut = {
  earliestStart: Record<string, number>;
  totalLengthMinutes: number;
  criticalTaskIds: string[];
};

export function computeCriticalPathLocal(
  tasksRows: { id: string; estimatedMinutes: number | null; isMilestone: boolean }[],
  deps: { fromTaskId: string; toTaskId: string }[],
): CriticalPathOut {
  const dur = new Map<string, number>();
  for (const t of tasksRows) {
    dur.set(t.id, t.isMilestone ? 0 : Math.max(0, t.estimatedMinutes ?? 0));
  }
  const incoming = new Map<string, string[]>();
  for (const t of tasksRows) incoming.set(t.id, []);
  for (const d of deps) {
    if (!incoming.has(d.toTaskId)) incoming.set(d.toTaskId, []);
    incoming.get(d.toTaskId)!.push(d.fromTaskId);
  }
  const earliest: Record<string, number> = {};
  const visiting = new Set<string>();
  function visit(id: string): number {
    if (id in earliest) return earliest[id];
    if (visiting.has(id)) return 0;
    visiting.add(id);
    const preds = incoming.get(id) ?? [];
    let best = 0;
    for (const p of preds) {
      const v = visit(p) + (dur.get(p) ?? 0);
      if (v > best) best = v;
    }
    visiting.delete(id);
    earliest[id] = best;
    return best;
  }
  for (const t of tasksRows) visit(t.id);
  let total = 0;
  for (const t of tasksRows) {
    const end = (earliest[t.id] ?? 0) + (dur.get(t.id) ?? 0);
    if (end > total) total = end;
  }
  const critical: string[] = [];
  for (const t of tasksRows) {
    const end = (earliest[t.id] ?? 0) + (dur.get(t.id) ?? 0);
    if (end === total && total > 0) critical.push(t.id);
  }
  return { earliestStart: earliest, totalLengthMinutes: total, criticalTaskIds: critical };
}
