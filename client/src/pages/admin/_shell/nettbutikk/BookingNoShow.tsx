// Task #2298 — No-show-policy + auto-debet-konfigurasjon.
// Felter speiler shared/schema/booking.ts → bookingNoShowPolicy:
//   noShowFeePct, autoChargeOnNoShow, requireDepositAfterNoShows,
//   autoBlacklistAfterNoShows.

import { useEffect, useState } from "react";
import { NerveShell, nettbutikkNav, Card, ACCENTS } from "../shared/_shell";
import { useToast } from "@/hooks/use-toast";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("booking-no-show");

interface Policy {
  id?: string;
  noShowFeePct: number;
  autoChargeOnNoShow: boolean;
  requireDepositAfterNoShows: number;
  autoBlacklistAfterNoShows: number;
  remindersEmailEnabled: boolean;
  remindersSmsEnabled: boolean;
}

const DEFAULTS: Policy = {
  noShowFeePct: 100,
  autoChargeOnNoShow: false,
  requireDepositAfterNoShows: 1,
  autoBlacklistAfterNoShows: 3,
  remindersEmailEnabled: true,
  remindersSmsEnabled: true,
};

export default function BookingNoShow() {
  const { toast } = useToast();
  const [policy, setPolicy] = useState<Policy>(DEFAULTS);
  const [loading, setLoading] = useState(false);

  async function load() {
    const r = await fetch("/api/admin/booking/no-show/policy", { credentials: "include" });
    if (r.ok) {
      const j = await r.json();
      if (j.policy) setPolicy({ ...DEFAULTS, ...j.policy });
    }
  }
  useEffect(() => { void load(); }, []);

  async function save() {
    setLoading(true);
    try {
      const r = await fetch("/api/admin/booking/no-show/policy", {
        method: "PUT", credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          noShowFeePct: policy.noShowFeePct,
          autoChargeOnNoShow: policy.autoChargeOnNoShow,
          requireDepositAfterNoShows: policy.requireDepositAfterNoShows,
          autoBlacklistAfterNoShows: policy.autoBlacklistAfterNoShows,
          remindersEmailEnabled: policy.remindersEmailEnabled,
          remindersSmsEnabled: policy.remindersSmsEnabled,
        }),
      });
      if (!r.ok) throw new Error(await r.text());
      toast({ title: "Lagret" });
    } catch (err) {
      toast({ title: "Feil", description: String(err), variant: "destructive" });
    } finally { setLoading(false); }
  }

  return (
    <NerveShell activeHub="nettbutikk" activeNavId="booking-no-show" pageTitle="No-show-policy" nav={nav} accent={accent}>
      <Card className="p-4 max-w-2xl">
        <h2 className="text-lg mb-3">No-show-policy</h2>
        <p className="text-sm opacity-70 mb-4">
          Når kunden ikke møter opp markeres bookingen som no-show. Hvis auto-debet er på, forsøkes Stripe off-session belastning av lagret kort med no-show-gebyret. Etter X no-show-er kreves depositum framover; etter Y no-show-er svartelistes kunden.
        </p>

        <div className="space-y-3">
          <label className="block">
            <span className="text-sm">No-show-gebyr (% av tjenestepris)</span>
            <input type="number" min={0} max={100} value={policy.noShowFeePct} onChange={(e) => setPolicy({ ...policy, noShowFeePct: Number(e.target.value) })} className="bg-transparent border rounded px-2 py-1 w-full" data-testid="input-fee-pct" />
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={policy.autoChargeOnNoShow} onChange={(e) => setPolicy({ ...policy, autoChargeOnNoShow: e.target.checked })} data-testid="input-autocharge" />
            <span className="text-sm">Aktiver auto-debet av no-show-gebyr (Stripe off-session)</span>
          </label>
          <label className="block">
            <span className="text-sm">Krev depositum etter X no-show-er</span>
            <input type="number" min={0} max={20} value={policy.requireDepositAfterNoShows} onChange={(e) => setPolicy({ ...policy, requireDepositAfterNoShows: Number(e.target.value) })} className="bg-transparent border rounded px-2 py-1 w-full" data-testid="input-require-deposit" />
          </label>
          <label className="block">
            <span className="text-sm">Svartelist kunden etter X no-show-er</span>
            <input type="number" min={1} max={50} value={policy.autoBlacklistAfterNoShows} onChange={(e) => setPolicy({ ...policy, autoBlacklistAfterNoShows: Number(e.target.value) })} className="bg-transparent border rounded px-2 py-1 w-full" data-testid="input-autoblacklist" />
          </label>
          <div className="pt-3 border-t">
            <h3 className="text-sm font-medium mb-2">Påminnelser</h3>
            <p className="text-xs opacity-70 mb-2">
              Skru av e-post hvis du har egen kommunikasjons-stack, eller SMS for å unngå kostnad.
            </p>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={policy.remindersEmailEnabled} onChange={(e) => setPolicy({ ...policy, remindersEmailEnabled: e.target.checked })} data-testid="input-reminders-email" />
              <span className="text-sm">Send e-post 24t før</span>
            </label>
            <label className="flex items-center gap-2 mt-2">
              <input type="checkbox" checked={policy.remindersSmsEnabled} onChange={(e) => setPolicy({ ...policy, remindersSmsEnabled: e.target.checked })} data-testid="input-reminders-sms" />
              <span className="text-sm">Send SMS 1t før</span>
            </label>
          </div>
        </div>

        <button onClick={save} disabled={loading} className="mt-4 px-4 py-2 border rounded" data-testid="button-save-policy">
          {loading ? "Lagrer…" : "Lagre policy"}
        </button>
      </Card>
    </NerveShell>
  );
}
