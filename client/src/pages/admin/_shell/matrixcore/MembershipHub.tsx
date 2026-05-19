// Task #2299 — Membership + paid community admin-flate.
// Tier-konfigurator, aktive medlemmer, gated content, donor-modul.
// Lever under matrixCORE-huben med slug `medlemskap`.

import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, NerveShell, Card, matrixcoreNav } from "../shared/_shell";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";

const accent = ACCENTS.violet;

type Tier = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  priceOre: number;
  currency: string;
  billingInterval: string;
  trialDays: number;
  status: string;
  sortOrder: number;
  features: Array<{ featureKey: string; value: string }>;
};

type Membership = {
  id: string;
  customerId: string;
  tierId: string;
  status: string;
  startedAt: string;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
};

type ContentItemRow = {
  id: string;
  slug: string;
  title: string;
  type: string;
  status: string;
  smoothPaywallPct: number;
  minTierId: string | null;
};

type LifecycleEvent = {
  id: string;
  membershipId: string;
  customerId: string;
  eventType: string;
  fromTierId: string | null;
  toTierId: string | null;
  payload: Record<string, unknown> | null;
  createdAt: string;
};

type Campaign = {
  id: string;
  name: string;
  slug: string;
  goalOre: number | null;
  raisedOre: number;
  status: string;
};

function kr(ore: number, currency = "NOK"): string {
  const v = (ore / 100).toFixed(2).replace(".", ",");
  return `${v} ${currency}`;
}

async function getJson<T>(url: string): Promise<T> {
  const res = await apiRequest("GET", url);
  return res.json();
}

function TierEditor({ onSaved }: { onSaved: () => void }) {
  const { toast } = useToast();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [priceKr, setPriceKr] = useState("");
  const [interval, setIntervalSel] = useState("month");
  const [trial, setTrial] = useState("0");

  const create = useMutation({
    mutationFn: async () => {
      const body = {
        name,
        slug: slug || name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
        priceOre: Math.max(0, Math.round(Number(priceKr || 0) * 100)),
        billingInterval: interval,
        trialDays: Math.max(0, parseInt(trial || "0", 10) || 0),
      };
      const res = await apiRequest("POST", "/api/admin/membership/tiers", body);
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Tier opprettet" });
      setName(""); setSlug(""); setPriceKr(""); setTrial("0");
      onSaved();
    },
    onError: (e: unknown) => toast({
      title: "Kunne ikke opprette",
      description: e instanceof Error ? e.message : String(e),
      variant: "destructive",
    }),
  });

  return (
    <Card title="Nytt tier">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3" data-testid="card-new-tier">
        <div>
          <Label>Navn</Label>
          <Input data-testid="input-tier-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Premium" />
        </div>
        <div>
          <Label>Slug</Label>
          <Input data-testid="input-tier-slug" value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="premium" />
        </div>
        <div>
          <Label>Pris (kr/perioden)</Label>
          <Input data-testid="input-tier-price" type="number" min="0" step="0.01" value={priceKr} onChange={(e) => setPriceKr(e.target.value)} placeholder="99" />
        </div>
        <div>
          <Label>Faktureringsintervall</Label>
          <select
            data-testid="select-tier-interval"
            className="w-full h-9 rounded border px-2 text-sm"
            value={interval}
            onChange={(e) => setIntervalSel(e.target.value)}
          >
            <option value="month">Måned</option>
            <option value="year">År</option>
            <option value="lifetime">Livstid</option>
          </select>
        </div>
        <div>
          <Label>Prøveperiode (dager)</Label>
          <Input data-testid="input-tier-trial" type="number" min="0" value={trial} onChange={(e) => setTrial(e.target.value)} />
        </div>
      </div>
      <div className="mt-4 flex justify-end">
        <Button data-testid="button-create-tier" disabled={!name || create.isPending} onClick={() => create.mutate()}>
          {create.isPending ? "Lagrer …" : "Opprett tier"}
        </Button>
      </div>
    </Card>
  );
}

function TiersTab() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ["/api/admin/membership/tiers"],
    queryFn: () => getJson<{ tiers: Tier[] }>("/api/admin/membership/tiers"),
  });
  const tiers = data?.tiers ?? [];

  return (
    <div className="space-y-4">
      <TierEditor onSaved={() => qc.invalidateQueries({ queryKey: ["/api/admin/membership/tiers"] })} />
      <Card title="Eksisterende tiers">
        {isLoading ? (
          <div className="text-sm text-slate-500" data-testid="text-tiers-loading">Laster …</div>
        ) : tiers.length === 0 ? (
          <div className="text-sm text-slate-500" data-testid="text-tiers-empty">Ingen tiers ennå. Opprett ditt første tier over.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="table-tiers">
              <thead className="text-left text-slate-500 border-b">
                <tr>
                  <th className="py-2 pr-3">Navn</th>
                  <th className="py-2 pr-3">Slug</th>
                  <th className="py-2 pr-3">Pris</th>
                  <th className="py-2 pr-3">Intervall</th>
                  <th className="py-2 pr-3">Trial</th>
                  <th className="py-2 pr-3">Status</th>
                </tr>
              </thead>
              <tbody>
                {tiers.map((t) => (
                  <tr key={t.id} className="border-b last:border-b-0" data-testid={`row-tier-${t.slug}`}>
                    <td className="py-2 pr-3">{t.name}</td>
                    <td className="py-2 pr-3 font-mono text-xs">{t.slug}</td>
                    <td className="py-2 pr-3" data-testid={`text-tier-price-${t.slug}`}>{kr(t.priceOre, t.currency)}</td>
                    <td className="py-2 pr-3">{t.billingInterval}</td>
                    <td className="py-2 pr-3">{t.trialDays}d</td>
                    <td className="py-2 pr-3">{t.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

function MembersTab() {
  const { data, isLoading } = useQuery({
    queryKey: ["/api/admin/membership/memberships"],
    queryFn: () => getJson<{ memberships: Membership[] }>("/api/admin/membership/memberships"),
  });
  const list = data?.memberships ?? [];
  return (
    <Card title="Aktive medlemmer">
      {isLoading ? (
        <div className="text-sm text-slate-500" data-testid="text-members-loading">Laster …</div>
      ) : list.length === 0 ? (
        <div className="text-sm text-slate-500" data-testid="text-members-empty">Ingen medlemmer ennå.</div>
      ) : (
        <table className="w-full text-sm" data-testid="table-members">
          <thead className="text-left text-slate-500 border-b">
            <tr>
              <th className="py-2 pr-3">Kunde</th>
              <th className="py-2 pr-3">Tier</th>
              <th className="py-2 pr-3">Status</th>
              <th className="py-2 pr-3">Periode slutt</th>
              <th className="py-2 pr-3">Kanselleres</th>
            </tr>
          </thead>
          <tbody>
            {list.map((m) => (
              <tr key={m.id} className="border-b last:border-b-0" data-testid={`row-member-${m.id}`}>
                <td className="py-2 pr-3 font-mono text-xs">{m.customerId}</td>
                <td className="py-2 pr-3 font-mono text-xs">{m.tierId}</td>
                <td className="py-2 pr-3">{m.status}</td>
                <td className="py-2 pr-3">{m.currentPeriodEnd ? new Date(m.currentPeriodEnd).toLocaleDateString("nb-NO") : "—"}</td>
                <td className="py-2 pr-3">{m.cancelAtPeriodEnd ? "Ja" : "Nei"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

function ContentTab() {
  const { data, isLoading } = useQuery({
    queryKey: ["/api/admin/membership/content"],
    queryFn: () => getJson<{ items: ContentItemRow[] }>("/api/admin/membership/content"),
  });
  const items = data?.items ?? [];
  return (
    <Card title="Gated innhold">
      <div className="text-sm text-slate-500 mb-3">
        Koble innhold til min-tier for paywall. Smooth-paywall lar leseren se en del før blokkering. Geo-fence styres pr land (ISO-2).
      </div>
      {isLoading ? (
        <div className="text-sm text-slate-500" data-testid="text-content-loading">Laster …</div>
      ) : items.length === 0 ? (
        <div className="text-sm text-slate-500" data-testid="text-content-empty">Ingen gated innhold ennå.</div>
      ) : (
        <table className="w-full text-sm" data-testid="table-content">
          <thead className="text-left text-slate-500 border-b">
            <tr>
              <th className="py-2 pr-3">Tittel</th>
              <th className="py-2 pr-3">Type</th>
              <th className="py-2 pr-3">Min tier</th>
              <th className="py-2 pr-3">Smooth %</th>
              <th className="py-2 pr-3">Status</th>
            </tr>
          </thead>
          <tbody>
            {items.map((it) => (
              <tr key={it.id} className="border-b last:border-b-0" data-testid={`row-content-${it.slug}`}>
                <td className="py-2 pr-3">{it.title}</td>
                <td className="py-2 pr-3">{it.type}</td>
                <td className="py-2 pr-3 font-mono text-xs">{it.minTierId ?? "—"}</td>
                <td className="py-2 pr-3">{it.smoothPaywallPct}%</td>
                <td className="py-2 pr-3">{it.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

function LifecycleTab() {
  const { data, isLoading } = useQuery({
    queryKey: ["/api/admin/membership/lifecycle-events"],
    queryFn: () => getJson<{ events: LifecycleEvent[] }>("/api/admin/membership/lifecycle-events?limit=200"),
  });
  const list = data?.events ?? [];
  return (
    <Card title="Hendelseslogg (lifecycle)">
      <div className="text-sm text-slate-500 mb-3">
        Append-only logg over alt som har skjedd med medlemskap: oppretting, tier-bytte, pause, kansellering, fornyelse, grace-downgrade. Driver scheduler, audit og community-bridge.
      </div>
      {isLoading ? (
        <div className="text-sm text-slate-500" data-testid="text-lifecycle-loading">Laster …</div>
      ) : list.length === 0 ? (
        <div className="text-sm text-slate-500" data-testid="text-lifecycle-empty">Ingen hendelser ennå.</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm" data-testid="table-lifecycle">
            <thead className="text-left text-slate-500 border-b">
              <tr>
                <th className="py-2 pr-3">Tidspunkt</th>
                <th className="py-2 pr-3">Type</th>
                <th className="py-2 pr-3">Medlem</th>
                <th className="py-2 pr-3">Kunde</th>
                <th className="py-2 pr-3">Fra → til</th>
                <th className="py-2 pr-3">Detaljer</th>
              </tr>
            </thead>
            <tbody>
              {list.map((e) => (
                <tr key={e.id} className="border-b last:border-b-0" data-testid={`row-lifecycle-${e.id}`}>
                  <td className="py-2 pr-3 whitespace-nowrap">{new Date(e.createdAt).toLocaleString("nb-NO")}</td>
                  <td className="py-2 pr-3">
                    <span className="font-mono text-xs px-2 py-0.5 rounded bg-slate-100" data-testid={`text-event-type-${e.id}`}>{e.eventType}</span>
                  </td>
                  <td className="py-2 pr-3 font-mono text-xs">{e.membershipId.slice(0, 8)}</td>
                  <td className="py-2 pr-3 font-mono text-xs">{e.customerId.slice(0, 8)}</td>
                  <td className="py-2 pr-3 font-mono text-xs">{(e.fromTierId ?? "—").slice(0, 8)} → {(e.toTierId ?? "—").slice(0, 8)}</td>
                  <td className="py-2 pr-3 text-xs text-slate-600 max-w-md truncate">{e.payload ? JSON.stringify(e.payload) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function DonorTab() {
  const { data, isLoading } = useQuery({
    queryKey: ["/api/admin/membership/donor/campaigns"],
    queryFn: () => getJson<{ campaigns: Campaign[] }>("/api/admin/membership/donor/campaigns"),
  });
  const list = data?.campaigns ?? [];
  const totalRaised = useMemo(() => list.reduce((s, c) => s + (c.raisedOre || 0), 0), [list]);

  return (
    <div className="space-y-4">
      <Card title="Innsamlet totalt">
        <div className="text-2xl font-semibold" data-testid="text-donor-total">{kr(totalRaised)}</div>
        <div className="text-xs text-slate-500 mt-1">
          Skattefradrag etter §6-50 utstedes årlig pr donor med ≥ 500 kr i confirmed donasjoner.
        </div>
      </Card>
      <Card title="Kampanjer">
        {isLoading ? (
          <div className="text-sm text-slate-500" data-testid="text-campaigns-loading">Laster …</div>
        ) : list.length === 0 ? (
          <div className="text-sm text-slate-500" data-testid="text-campaigns-empty">Ingen kampanjer ennå.</div>
        ) : (
          <table className="w-full text-sm" data-testid="table-campaigns">
            <thead className="text-left text-slate-500 border-b">
              <tr>
                <th className="py-2 pr-3">Kampanje</th>
                <th className="py-2 pr-3">Mål</th>
                <th className="py-2 pr-3">Innsamlet</th>
                <th className="py-2 pr-3">Status</th>
              </tr>
            </thead>
            <tbody>
              {list.map((c) => {
                const pct = c.goalOre ? Math.min(100, Math.round((c.raisedOre / c.goalOre) * 100)) : null;
                return (
                  <tr key={c.id} className="border-b last:border-b-0" data-testid={`row-campaign-${c.slug}`}>
                    <td className="py-2 pr-3">{c.name}</td>
                    <td className="py-2 pr-3">{c.goalOre ? kr(c.goalOre) : "—"}</td>
                    <td className="py-2 pr-3" data-testid={`text-campaign-raised-${c.slug}`}>
                      {kr(c.raisedOre)} {pct !== null ? `(${pct}%)` : ""}
                    </td>
                    <td className="py-2 pr-3">{c.status}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

// =====================================================================
// Task #2498 — Community-bridges (Discourse / Discord / Slack)
// =====================================================================

type CommunityBridge = {
  id: string;
  provider: string;
  label: string | null;
  baseUrl: string | null;
  config: Record<string, unknown>;
  status: string;
};

function CommunityBridgesTab() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data, isLoading } = useQuery<{ bridges: CommunityBridge[] }>({
    queryKey: ["/api/admin/membership/community/bridges"],
  });

  const upsert = useMutation({
    mutationFn: async (body: Partial<CommunityBridge>) => {
      const res = await apiRequest("POST", "/api/admin/membership/community/bridges", body);
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/membership/community/bridges"] });
      toast({ title: "Lagret", description: "Community-bro oppdatert." });
    },
    onError: (err) => toast({ title: "Kunne ikke lagre", description: String(err), variant: "destructive" }),
  });

  const remove = useMutation({
    mutationFn: async (provider: string) => {
      const res = await apiRequest("DELETE", `/api/admin/membership/community/bridges/${provider}`);
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/membership/community/bridges"] });
      toast({ title: "Slettet", description: "Bro fjernet." });
    },
  });

  type BridgeField = { name: string; label: string; placeholder?: string; json?: boolean; helper?: string };
  const providers: Array<{ key: string; title: string; helper: string; fields: BridgeField[] }> = [
    {
      key: "discourse",
      title: "Discourse SSO",
      helper: "MatrixCORE blir SSO-provider for forumet. Kopier secret fra Discourse-admin → Login → enable_sso.",
      fields: [
        { name: "ssoSecret", label: "SSO-secret", placeholder: "min. 10 tegn" },
      ],
    },
    {
      key: "discord",
      title: "Discord",
      helper: "Bot-token + guild-id. roleMap mapper logiske tier-roller til Discord role-id-er; hvis tom prøver vi navn-matching mot guild-rollene.",
      fields: [
        { name: "botToken", label: "Bot-token" },
        { name: "guildId",  label: "Guild-id" },
        { name: "roleMap",  label: "roleMap (JSON)", json: true,
          placeholder: '{"member":"123","tier:gold":"456"}',
          helper: "JSON-objekt fra logisk rolle → Discord role-id." },
      ],
    },
    {
      key: "slack",
      title: "Slack",
      helper: "Bot-token + groupMap. groupMap mapper logiske roller til Slack usergroup-id-er; uten kart prøver vi handle/navn-match.",
      fields: [
        { name: "botToken",   label: "Bot-token" },
        { name: "workspaceId", label: "Workspace-id" },
        { name: "groupMap",   label: "groupMap (JSON)", json: true,
          placeholder: '{"member":"S0123","tier:gold":"S0456"}',
          helper: "JSON-objekt fra logisk rolle → Slack usergroup-id." },
      ],
    },
  ];

  const findBridge = (key: string) => data?.bridges.find((b) => b.provider === key);

  return (
    <div className="space-y-4">
      {isLoading && <Card>Laster …</Card>}
      {providers.map((p) => {
        const existing = findBridge(p.key);
        return (
          <Card key={p.key} title={p.title} subtitle={p.helper}>
            <form
              className="grid gap-3 sm:grid-cols-2"
              onSubmit={(e) => {
                e.preventDefault();
                const fd = new FormData(e.currentTarget);
                const config: Record<string, unknown> = {};
                for (const f of p.fields) {
                  const v = String(fd.get(f.name) ?? "").trim();
                  if (!v) continue;
                  if (f.json) {
                    try {
                      config[f.name] = JSON.parse(v);
                    } catch {
                      toast({ title: "Ugyldig JSON", description: `${f.label} må være gyldig JSON.`, variant: "destructive" });
                      return;
                    }
                  } else {
                    config[f.name] = v;
                  }
                }
                upsert.mutate({
                  provider: p.key,
                  label: String(fd.get("label") ?? "") || null,
                  baseUrl: String(fd.get("baseUrl") ?? "") || null,
                  config,
                  status: String(fd.get("status") ?? "active"),
                });
              }}
            >
              <div>
                <Label>Visningsnavn</Label>
                <Input name="label" defaultValue={existing?.label ?? ""} data-testid={`input-bridge-label-${p.key}`} />
              </div>
              {p.key === "discourse" && (
                <div>
                  <Label>Forum-URL</Label>
                  <Input name="baseUrl" defaultValue={existing?.baseUrl ?? ""}
                    placeholder="https://forum.example.com"
                    data-testid={`input-bridge-baseurl-${p.key}`} />
                </div>
              )}
              {p.fields.map((f) => {
                const raw = existing?.config?.[f.name];
                const defaultVal = f.json && raw && typeof raw === "object"
                  ? JSON.stringify(raw, null, 2)
                  : (typeof raw === "string" ? raw : "");
                return (
                  <div key={f.name} className={f.json ? "sm:col-span-2" : undefined}>
                    <Label>{f.label}</Label>
                    {f.json ? (
                      <textarea
                        name={f.name}
                        defaultValue={defaultVal}
                        placeholder={f.placeholder}
                        rows={4}
                        className="w-full rounded border bg-background px-2 py-1 text-xs font-mono"
                        data-testid={`textarea-bridge-${p.key}-${f.name}`}
                      />
                    ) : (
                      <Input
                        name={f.name}
                        defaultValue={defaultVal}
                        placeholder={f.placeholder}
                        data-testid={`input-bridge-${p.key}-${f.name}`}
                      />
                    )}
                    {f.helper && <p className="mt-1 text-xs text-muted-foreground">{f.helper}</p>}
                  </div>
                );
              })}
              <div>
                <Label>Status</Label>
                <select name="status" defaultValue={existing?.status ?? "active"}
                  className="h-9 w-full rounded border bg-background px-2 text-sm"
                  data-testid={`select-bridge-status-${p.key}`}>
                  <option value="active">Aktiv</option>
                  <option value="disabled">Pause</option>
                </select>
              </div>
              <div className="flex items-end gap-2 sm:col-span-2">
                <Button type="submit" disabled={upsert.isPending} data-testid={`button-bridge-save-${p.key}`}>
                  Lagre
                </Button>
                {existing && (
                  <Button
                    type="button"
                    variant="destructive"
                    disabled={remove.isPending}
                    onClick={() => remove.mutate(p.key)}
                    data-testid={`button-bridge-delete-${p.key}`}
                  >
                    Fjern
                  </Button>
                )}
                {existing && (
                  <span className="text-xs text-muted-foreground">
                    Konfigurert. Secret-felt vises som ••• — la stå tomt for å beholde.
                  </span>
                )}
              </div>
            </form>
          </Card>
        );
      })}
    </div>
  );
}

export default function MembershipHub() {
  return (
    <NerveShell
      brand="matrixCORE"
      productName="Medlemskap"
      pageCrumbs={["matrixCORE", "Medlemskap"]}
      pageTitle="Medlemskap & paid community"
      pageSubtitle="Tier-konfigurator, gated innhold, sertifikater, community-bro og donor-modul med norsk skattefradrag-kvittering."
      nav={matrixcoreNav("medlemskap")}
      accent={accent}
      activeHub="matrixcore"
    >
      <div className="space-y-4" data-testid="page-membership-hub">
        <Tabs defaultValue="tiers" data-testid="tabs-membership">
          <TabsList>
            <TabsTrigger value="tiers" data-testid="tab-tiers">Tiers</TabsTrigger>
            <TabsTrigger value="members" data-testid="tab-members">Medlemmer</TabsTrigger>
            <TabsTrigger value="content" data-testid="tab-content">Innhold</TabsTrigger>
            <TabsTrigger value="lifecycle" data-testid="tab-lifecycle">Hendelser</TabsTrigger>
            <TabsTrigger value="donor" data-testid="tab-donor">Donor</TabsTrigger>
            <TabsTrigger value="community" data-testid="tab-community">Community</TabsTrigger>
          </TabsList>
          <TabsContent value="tiers"><TiersTab /></TabsContent>
          <TabsContent value="members"><MembersTab /></TabsContent>
          <TabsContent value="content"><ContentTab /></TabsContent>
          <TabsContent value="lifecycle"><LifecycleTab /></TabsContent>
          <TabsContent value="donor"><DonorTab /></TabsContent>
          <TabsContent value="community"><CommunityBridgesTab /></TabsContent>
        </Tabs>
      </div>
    </NerveShell>
  );
}
