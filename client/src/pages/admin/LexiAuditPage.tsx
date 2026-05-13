import { useEffect, useState } from "react";

interface AuditRow {
  id: string;
  skillId: string;
  status: string;
  createdAt: string;
  errorMessage?: string | null;
  userId: string;
  beforeState?: any;
  afterState?: any;
}

export default function LexiAuditPage() {
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [costs, setCosts] = useState<any[]>([]);
  const [killSwitch, setKillSwitch] = useState<any>({ globalEnabled: true, perSkill: {} });
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    const [a, c, k] = await Promise.all([
      fetch("/api/admin/lexi/audit?limit=50", { credentials: "include" }).then((r) => r.json()).catch(() => ({ rows: [] })),
      fetch("/api/admin/lexi/costs?days=7", { credentials: "include" }).then((r) => r.json()).catch(() => ({ rows: [] })),
      fetch("/api/admin/lexi/kill-switch", { credentials: "include" }).then((r) => r.json()).catch(() => ({})),
    ]);
    setRows(a.rows ?? []);
    setCosts(c.rows ?? []);
    setKillSwitch(k ?? { globalEnabled: true, perSkill: {} });
    setLoading(false);
  }
  useEffect(() => { void load(); }, []);

  async function toggleGlobal() {
    await fetch("/api/admin/lexi/kill-switch", {
      method: "PATCH", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ globalEnabled: !killSwitch.globalEnabled }),
    });
    void load();
  }
  async function toggleSkill(id: string) {
    const cur = killSwitch.perSkill?.[id] !== false;
    await fetch("/api/admin/lexi/kill-switch", {
      method: "PATCH", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ skillId: id, enabled: !cur }),
    });
    void load();
  }

  return (
    <div className="admin-nerve-scope p-6 space-y-6" data-testid="page-lexi-audit">
      <h1 className="text-2xl font-semibold">Lexi audit & kontroll</h1>

      <section className="rounded-lg border p-4">
        <h2 className="text-lg font-medium mb-2">Kill-switch</h2>
        <button
          data-testid="button-kill-switch-global"
          onClick={toggleGlobal}
          className="px-3 py-1 rounded border"
        >
          Globalt: {killSwitch.globalEnabled ? "PÅ" : "AV"} (klikk for å bytte)
        </button>
        <p className="text-sm mt-2 text-muted-foreground">Per-skill (klikk for å bytte):</p>
        <div className="flex flex-wrap gap-2 mt-2">
          {["refund_order","pause_subscription","resume_subscription","resend_tracking_sms","mark_customer_vip","pause_ad_creative","resume_ad_creative","approve_review","reject_review","create_purchase_order"].map((id) => {
            const enabled = killSwitch.perSkill?.[id] !== false;
            return (
              <button
                key={id}
                data-testid={`button-skill-toggle-${id}`}
                onClick={() => toggleSkill(id)}
                className={`px-2 py-1 text-xs rounded border ${enabled ? "" : "opacity-50"}`}
              >
                {id}: {enabled ? "PÅ" : "AV"}
              </button>
            );
          })}
        </div>
      </section>

      <section className="rounded-lg border p-4">
        <h2 className="text-lg font-medium mb-2">AI-kost siste 7 dager (øre)</h2>
        <table className="w-full text-sm">
          <thead><tr className="text-left"><th>Dato</th><th>Bruker</th><th>Modell</th><th>Tokens</th><th>Kost (øre)</th></tr></thead>
          <tbody>
            {costs.map((r: any) => (
              <tr key={`${r.userId}-${r.day}-${r.model}`} data-testid={`row-cost-${r.userId}-${r.day}`}>
                <td>{r.day}</td><td>{r.userId}</td><td>{r.model}</td>
                <td>{(r.inputTokens ?? 0) + (r.outputTokens ?? 0)}</td>
                <td>{r.totalCostOre ?? 0}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="rounded-lg border p-4">
        <h2 className="text-lg font-medium mb-2">Siste 50 skill-utføringer</h2>
        {loading ? <p>Laster…</p> : (
          <table className="w-full text-sm">
            <thead><tr className="text-left"><th>Tid</th><th>Skill</th><th>Status</th><th>Bruker</th><th>Feil</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} data-testid={`row-audit-${r.id}`}>
                  <td>{new Date(r.createdAt).toLocaleString("no-NO")}</td>
                  <td>{r.skillId}</td>
                  <td>{r.status}</td>
                  <td>{r.userId}</td>
                  <td>{r.errorMessage ?? "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
