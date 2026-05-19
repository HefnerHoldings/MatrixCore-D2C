// Task #2764 — Modul N: App marketplace + extensions (admin-flate).
// Viser katalog over godkjente apper, tenantens installasjoner,
// scope-grants, theme-marketplace og payouts. "Installer"-knappen er
// disabled inntil `APP_MARKETPLACE_ENABLED=true` — policy-banner
// peker på docs/architecture/22-app-marketplace-policy.md.

import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, NerveShell, matrixcoreNav } from "../shared/_shell";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";

const accent = ACCENTS.violet;

type PolicyState = { enabled: boolean; flag: string; policyDoc: string; reason: string };

type AppRow = {
  id: string;
  slug: string;
  name: string;
  developerName: string;
  tagline: string | null;
  description: string | null;
  category: string;
  pricingType: string;
  monthlyPriceOre: number;
  revenueShareBps: number;
};

type AppVersion = {
  id: string;
  appId: string;
  version: string;
  requestedScopes: string[];
  isCurrent: boolean;
  publishedAt: string | null;
};

type Installation = {
  id: string;
  appId: string;
  versionId: string;
  status: string;
  suspendedReason: string | null;
  installedAt: string;
};

type ScopeGrant = {
  id: string;
  scope: string;
  grantedAt: string;
  revokedAt: string | null;
};

type ThemeRow = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  previewUrl: string | null;
  version: string;
  priceOre: number;
};

type PayoutRow = {
  id: string;
  appId: string;
  periodStart: string;
  periodEnd: string;
  grossOre: number;
  platformFeeOre: number;
  vendorPayoutOre: number;
  currency: string;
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

export default function AppMarketplace() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [tab, setTab] = useState<string>("katalog");
  const [selectedAppId, setSelectedAppId] = useState<string | null>(null);

  const policy = useQuery<PolicyState>({
    queryKey: ["/api/admin/app-marketplace/policy"],
    queryFn: () => getJson<PolicyState>("/api/admin/app-marketplace/policy"),
  });

  const apps = useQuery<{ items: AppRow[] }>({
    queryKey: ["/api/admin/app-marketplace/apps"],
    queryFn: () => getJson<{ items: AppRow[] }>("/api/admin/app-marketplace/apps"),
  });

  const appDetail = useQuery<{ app: AppRow; versions: AppVersion[] }>({
    queryKey: ["/api/admin/app-marketplace/apps", selectedAppId],
    queryFn: () => getJson<{ app: AppRow; versions: AppVersion[] }>(`/api/admin/app-marketplace/apps/${selectedAppId}`),
    enabled: Boolean(selectedAppId),
  });

  const installations = useQuery<{ items: Installation[] }>({
    queryKey: ["/api/admin/app-marketplace/installations"],
    queryFn: () => getJson<{ items: Installation[] }>("/api/admin/app-marketplace/installations"),
  });

  const themes = useQuery<{ items: ThemeRow[] }>({
    queryKey: ["/api/admin/app-marketplace/themes"],
    queryFn: () => getJson<{ items: ThemeRow[] }>("/api/admin/app-marketplace/themes"),
  });

  const payouts = useQuery<{ items: PayoutRow[] }>({
    queryKey: ["/api/admin/app-marketplace/payouts"],
    queryFn: () => getJson<{ items: PayoutRow[] }>("/api/admin/app-marketplace/payouts"),
  });

  const installMutation = useMutation({
    mutationFn: async (input: { appId: string; versionId: string; scopes: string[] }) => {
      const res = await apiRequest("POST", "/api/admin/app-marketplace/installations", input);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? "install_failed");
      }
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "App installert" });
      qc.invalidateQueries({ queryKey: ["/api/admin/app-marketplace/installations"] });
    },
    onError: (err: Error) => {
      toast({ title: "Kunne ikke installere", description: err.message, variant: "destructive" });
    },
  });

  const uninstallMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("POST", `/api/admin/app-marketplace/installations/${id}/uninstall`);
      if (!res.ok) throw new Error("uninstall_failed");
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "App avinstallert" });
      qc.invalidateQueries({ queryKey: ["/api/admin/app-marketplace/installations"] });
    },
  });

  const installedAppIds = useMemo(
    () => new Set((installations.data?.items ?? []).filter((i) => i.status !== "uninstalled").map((i) => i.appId)),
    [installations.data],
  );

  const gateEnabled = policy.data?.enabled ?? false;

  return (
    <NerveShell hub="matrixcore" active="app-marketplace" nav={matrixcoreNav({ id: "app-marketplace" })} accent={accent}>
      <div className="space-y-6">
        <header className="space-y-2">
          <h1 className="text-2xl font-semibold" data-testid="text-page-title">App marketplace</h1>
          <p className="text-sm text-zinc-400 max-w-3xl">
            Katalog over tredjeparts-apper og storefront-temaer som utvider MatrixCORE. Tenanten installerer apper,
            gir dem spesifikke scopes mot egne data, og betaler app-utviklere via revenue-share.
          </p>
        </header>

        {!gateEnabled && (
          <Card
            data-testid="card-policy-gate"
            className="border-amber-500/40 bg-amber-500/5"
          >
            <div className="p-4 space-y-2">
              <div className="flex items-center gap-2">
                <Badge variant="outline" className="border-amber-500/60 text-amber-300">Parkert</Badge>
                <span className="text-sm font-medium text-amber-200">Sandbox-runtime venter på policy-sign-off</span>
              </div>
              <p className="text-sm text-amber-100/80">
                {policy.data?.reason ??
                  "Sikkerhets-policyen må signeres ut før sandbox-runtime, Stripe Connect-payouts og iframe-extension-points kan aktiveres."}
              </p>
              <p className="text-xs text-amber-200/70">
                Policy-dokument: <code className="text-amber-100">{policy.data?.policyDoc}</code> · Aktiver med
                <code className="ml-1 text-amber-100">{policy.data?.flag}=true</code>.
              </p>
            </div>
          </Card>
        )}

        <Tabs value={tab} onValueChange={setTab}>
          <TabsList>
            <TabsTrigger value="katalog" data-testid="tab-katalog">Katalog</TabsTrigger>
            <TabsTrigger value="installasjoner" data-testid="tab-installasjoner">Installasjoner</TabsTrigger>
            <TabsTrigger value="temaer" data-testid="tab-temaer">Tema-marketplace</TabsTrigger>
            <TabsTrigger value="payouts" data-testid="tab-payouts">Payouts</TabsTrigger>
          </TabsList>

          <TabsContent value="katalog" className="space-y-4">
            {apps.isLoading && <p className="text-sm text-zinc-400">Laster katalog…</p>}
            {!apps.isLoading && (apps.data?.items ?? []).length === 0 && (
              <Card>
                <div className="p-4 text-sm text-zinc-400">
                  Ingen godkjente apper i katalogen ennå. Når app-utviklere publiserer apper og de godkjennes etter policy-sign-off, vises de her.
                </div>
              </Card>
            )}
            <div className="grid gap-3 md:grid-cols-2">
              {(apps.data?.items ?? []).map((app) => {
                const installed = installedAppIds.has(app.id);
                return (
                  <Card key={app.id} data-testid={`card-app-${app.slug}`}>
                    <div className="p-4 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2">
                            <h3 className="text-base font-medium" data-testid={`text-app-name-${app.slug}`}>{app.name}</h3>
                            <Badge variant="outline">{app.category}</Badge>
                          </div>
                          <p className="text-xs text-zinc-500">av {app.developerName}</p>
                        </div>
                        <div className="text-right text-xs text-zinc-400">
                          {app.pricingType === "free"
                            ? "Gratis"
                            : `${kr(app.monthlyPriceOre)} / mnd`}
                          <div className="text-zinc-500">RS {(app.revenueShareBps / 100).toFixed(0)} %</div>
                        </div>
                      </div>
                      {app.tagline && <p className="text-sm text-zinc-300">{app.tagline}</p>}
                      {app.description && <p className="text-xs text-zinc-400">{app.description}</p>}
                      <div className="flex items-center gap-2 pt-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setSelectedAppId(app.id)}
                          data-testid={`button-detalj-${app.slug}`}
                        >
                          Vis detaljer
                        </Button>
                        <Button
                          size="sm"
                          disabled={!gateEnabled || installed || installMutation.isPending}
                          data-testid={`button-installer-${app.slug}`}
                          onClick={() => {
                            const version = appDetail.data?.versions.find((v) => v.isCurrent) ?? appDetail.data?.versions[0];
                            if (!version || appDetail.data?.app.id !== app.id) {
                              setSelectedAppId(app.id);
                              toast({ title: "Velg detaljer først for å se scopes" });
                              return;
                            }
                            installMutation.mutate({
                              appId: app.id,
                              versionId: version.id,
                              scopes: version.requestedScopes,
                            });
                          }}
                        >
                          {installed ? "Installert" : "Installer"}
                        </Button>
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>

            {selectedAppId && appDetail.data && (
              <Card data-testid="card-app-detail">
                <div className="p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-medium">Versjoner — {appDetail.data.app.name}</h3>
                    <Button size="sm" variant="ghost" onClick={() => setSelectedAppId(null)}>Lukk</Button>
                  </div>
                  <table className="w-full text-sm">
                    <thead className="text-zinc-500">
                      <tr><th className="text-left py-1">Versjon</th><th className="text-left">Scopes</th><th className="text-left">Status</th></tr>
                    </thead>
                    <tbody>
                      {appDetail.data.versions.map((v) => (
                        <tr key={v.id} className="border-t border-zinc-800">
                          <td className="py-2">{v.version} {v.isCurrent && <Badge className="ml-1">aktuell</Badge>}</td>
                          <td className="text-xs text-zinc-400">{v.requestedScopes.join(", ") || "—"}</td>
                          <td className="text-xs">{v.publishedAt ? "publisert" : "kladd"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            )}
          </TabsContent>

          <TabsContent value="installasjoner" className="space-y-3">
            {(installations.data?.items ?? []).length === 0 && (
              <Card><div className="p-4 text-sm text-zinc-400">Ingen apper installert ennå.</div></Card>
            )}
            {(installations.data?.items ?? []).map((inst) => (
              <InstallationCard
                key={inst.id}
                installation={inst}
                appName={apps.data?.items.find((a) => a.id === inst.appId)?.name ?? inst.appId}
                onUninstall={() => uninstallMutation.mutate(inst.id)}
              />
            ))}
          </TabsContent>

          <TabsContent value="temaer" className="space-y-3">
            {(themes.data?.items ?? []).length === 0 && (
              <Card><div className="p-4 text-sm text-zinc-400">Ingen storefront-temaer i marketplace ennå.</div></Card>
            )}
            <div className="grid gap-3 md:grid-cols-2">
              {(themes.data?.items ?? []).map((theme) => (
                <Card key={theme.id} data-testid={`card-theme-${theme.slug}`}>
                  <div className="p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <h3 className="text-base font-medium">{theme.name}</h3>
                      <Badge variant="outline">v{theme.version}</Badge>
                    </div>
                    {theme.description && <p className="text-sm text-zinc-300">{theme.description}</p>}
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-sm text-zinc-400">{theme.priceOre === 0 ? "Gratis" : kr(theme.priceOre)}</span>
                      <Button size="sm" disabled={!gateEnabled} data-testid={`button-kjop-tema-${theme.slug}`}>
                        Kjøp tema
                      </Button>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          </TabsContent>

          <TabsContent value="payouts" className="space-y-3">
            {(payouts.data?.items ?? []).length === 0 && (
              <Card><div className="p-4 text-sm text-zinc-400">Ingen payouts ennå — kommer når Stripe Connect-utbetaling er aktivert etter sign-off.</div></Card>
            )}
            {(payouts.data?.items ?? []).map((p) => (
              <Card key={p.id} data-testid={`card-payout-${p.id}`}>
                <div className="p-4 grid grid-cols-2 md:grid-cols-5 gap-3 text-sm">
                  <div>
                    <div className="text-zinc-500 text-xs">Periode</div>
                    <div>{new Date(p.periodStart).toLocaleDateString("no-NO")} – {new Date(p.periodEnd).toLocaleDateString("no-NO")}</div>
                  </div>
                  <div><div className="text-zinc-500 text-xs">Brutto</div><div>{kr(p.grossOre, p.currency)}</div></div>
                  <div><div className="text-zinc-500 text-xs">Plattform-andel</div><div>{kr(p.platformFeeOre, p.currency)}</div></div>
                  <div><div className="text-zinc-500 text-xs">Til utvikler</div><div>{kr(p.vendorPayoutOre, p.currency)}</div></div>
                  <div><div className="text-zinc-500 text-xs">Status</div><div><Badge>{p.status}</Badge></div></div>
                </div>
              </Card>
            ))}
          </TabsContent>
        </Tabs>
      </div>
    </NerveShell>
  );
}

function InstallationCard({
  installation,
  appName,
  onUninstall,
}: {
  installation: Installation;
  appName: string;
  onUninstall: () => void;
}) {
  const scopes = useQuery<{ items: ScopeGrant[] }>({
    queryKey: ["/api/admin/app-marketplace/installations", installation.id, "scopes"],
    queryFn: () => getJson<{ items: ScopeGrant[] }>(`/api/admin/app-marketplace/installations/${installation.id}/scopes`),
  });
  return (
    <Card data-testid={`card-installation-${installation.id}`}>
      <div className="p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-medium" data-testid={`text-installation-app-${installation.id}`}>{appName}</h3>
            <p className="text-xs text-zinc-500">Installert {new Date(installation.installedAt).toLocaleString("no-NO")}</p>
          </div>
          <div className="flex items-center gap-2">
            <Badge>{installation.status}</Badge>
            {installation.status !== "uninstalled" && (
              <Button size="sm" variant="outline" onClick={onUninstall} data-testid={`button-uninstall-${installation.id}`}>
                Avinstaller
              </Button>
            )}
          </div>
        </div>
        <div className="space-y-1">
          <div className="text-xs text-zinc-500">Scopes</div>
          <div className="flex flex-wrap gap-1">
            {(scopes.data?.items ?? []).length === 0 && <span className="text-xs text-zinc-500">Ingen scopes gitt</span>}
            {(scopes.data?.items ?? []).map((s) => (
              <Badge
                key={s.id}
                variant={s.revokedAt ? "outline" : "default"}
                data-testid={`badge-scope-${installation.id}-${s.scope}`}
              >
                {s.scope}{s.revokedAt ? " (revokert)" : ""}
              </Badge>
            ))}
          </div>
        </div>
      </div>
    </Card>
  );
}
