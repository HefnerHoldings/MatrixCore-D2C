// Task #2558 — Admin-side for å koble til DNS/registrar-providere.
// Hver tenant kan legge til flere koblinger (Domeneshop, Cloudflare, GoDaddy
// foreløpig). Koblingene brukes av FrontProvisioningWizard for å sette
// DNS-records direkte fra MatrixCORE.

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { NerveShell, ACCENTS, matrixcoreNav } from "./_shell";
import { HubTabs, ORG_HUB_TABS } from "./HubTabs";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { apiRequest } from "@/lib/queryClient";

const accent = ACCENTS.cyan;

interface ProviderMeta {
  id: string;
  label: string;
  description: string;
  fields: Array<{ key: string; label: string; type: "text" | "password"; placeholder?: string; help?: string }>;
}

interface ConnectionRow {
  id: string;
  provider: string;
  label: string;
  lastTestedAt: string | null;
  lastTestStatus: "ok" | "failed" | null;
  lastTestError: string | null;
  createdAt: string;
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { credentials: "include" });
  if (!res.ok) throw new Error(`${res.status}`);
  return res.json() as Promise<T>;
}

export default function Domeneleverandorer() {
  const qc = useQueryClient();
  const [adding, setAdding] = useState(false);

  const providersQ = useQuery<{ ok: true; providers: ProviderMeta[] }>({
    queryKey: ["/api/admin/domain-providers/providers"],
    queryFn: () => fetchJson("/api/admin/domain-providers/providers"),
    staleTime: 5 * 60_000,
  });

  const connectionsQ = useQuery<{ ok: true; connections: ConnectionRow[] }>({
    queryKey: ["/api/admin/domain-providers/connections"],
    queryFn: () => fetchJson("/api/admin/domain-providers/connections"),
  });

  const providers = providersQ.data?.providers ?? [];
  const connections = connectionsQ.data?.connections ?? [];

  const testMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("POST", `/api/admin/domain-providers/connections/${id}/test`, {});
      return (await res.json()) as { ok: boolean; message: string };
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ["/api/admin/domain-providers/connections"] }),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/admin/domain-providers/connections/${id}`);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ["/api/admin/domain-providers/connections"] }),
  });

  const labelOf = (p: string) => providers.find((x) => x.id === p)?.label ?? p;

  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Royal Tan"
      productName="MATRIXCORE"
      pageCrumbs={["MatrixCore", "Innstillinger", "Domeneleverandører"]}
      pageTitle="Domeneleverandører"
      pageSubtitle="Koble til Domeneshop, Cloudflare eller GoDaddy for å styre DNS direkte fra MatrixCORE."
      nav={matrixcoreNav("domene-providere")}
      accent={accent}
      headerActions={
        <Button
          onClick={() => setAdding(true)}
          className={`${accent.bg} text-white`}
          data-testid="btn-add-domain-provider"
        >
          + Legg til leverandør
        </Button>
      }
    >
      <HubTabs activeId="domene-providere" tabs={ORG_HUB_TABS} />

      <Card>
        <CardHeader>
          <CardTitle>Aktive koblinger</CardTitle>
        </CardHeader>
        <CardContent>
          {connectionsQ.isLoading && <div className="text-sm text-slate-500">Laster …</div>}
          {!connectionsQ.isLoading && connections.length === 0 && (
            <div className="text-sm text-slate-500" data-testid="text-no-connections">
              Ingen koblinger enda. Klikk «Legg til leverandør» for å komme i gang.
            </div>
          )}
          {connections.length > 0 && (
            <div className="space-y-2">
              {connections.map((c) => (
                <div
                  key={c.id}
                  className="flex items-center justify-between border border-slate-200 rounded p-3"
                  data-testid={`row-connection-${c.id}`}
                >
                  <div className="flex-1 min-w-0">
                    <div className="font-medium text-slate-900" data-testid={`text-label-${c.id}`}>
                      {c.label}
                    </div>
                    <div className="text-[12px] text-slate-500">
                      {labelOf(c.provider)} ·{" "}
                      {c.lastTestStatus === "ok" && (
                        <Badge variant="outline" className="text-emerald-700 border-emerald-300">Tilkoblet</Badge>
                      )}
                      {c.lastTestStatus === "failed" && (
                        <Badge variant="outline" className="text-rose-700 border-rose-300" title={c.lastTestError ?? ""}>Feil</Badge>
                      )}
                      {c.lastTestStatus === null && (
                        <Badge variant="outline" className="text-slate-500">Ikke testet</Badge>
                      )}
                      {c.lastTestError && (
                        <span className="ml-2 text-rose-700">{c.lastTestError}</span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => testMutation.mutate(c.id)}
                      disabled={testMutation.isPending}
                      data-testid={`btn-test-${c.id}`}
                    >
                      Test
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        if (confirm(`Slette koblingen «${c.label}»?`)) deleteMutation.mutate(c.id);
                      }}
                      data-testid={`btn-delete-${c.id}`}
                    >
                      Slett
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {adding && (
        <AddConnectionModal
          providers={providers}
          onClose={() => setAdding(false)}
          onCreated={() => {
            setAdding(false);
            qc.invalidateQueries({ queryKey: ["/api/admin/domain-providers/connections"] });
          }}
        />
      )}
    </NerveShell>
  );
}

function AddConnectionModal({
  providers,
  onClose,
  onCreated,
}: {
  providers: ProviderMeta[];
  onClose: () => void;
  onCreated: () => void;
}) {
  const [providerId, setProviderId] = useState<string>(providers[0]?.id ?? "");
  const [label, setLabel] = useState("");
  const [creds, setCreds] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const provider = providers.find((p) => p.id === providerId);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await apiRequest("POST", "/api/admin/domain-providers/connections", {
        provider: providerId,
        label: label.trim(),
        credentials: creds,
      });
      const json = await res.json();
      if (!json.ok) throw new Error(json.error ?? "Ukjent feil");
      onCreated();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4"
      onClick={onClose}
      data-testid="modal-add-provider"
    >
      <div
        className="bg-white rounded-lg max-w-lg w-full p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="text-lg font-semibold text-slate-900 mb-2">Legg til domeneleverandør</div>

        <label className="block text-[12px] font-medium text-slate-700 mt-3">Leverandør</label>
        <select
          value={providerId}
          onChange={(e) => { setProviderId(e.target.value); setCreds({}); }}
          className="mt-1 w-full rounded border border-slate-200 px-3 py-2 text-sm"
          data-testid="select-provider"
        >
          {providers.map((p) => (
            <option key={p.id} value={p.id}>{p.label}</option>
          ))}
        </select>
        {provider?.description && (
          <div className="text-[12px] text-slate-500 mt-1">{provider.description}</div>
        )}

        <label className="block text-[12px] font-medium text-slate-700 mt-3">Navn (bare for deg)</label>
        <Input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder={`F.eks. ${provider?.label ?? "leverandør"} prod`}
          data-testid="input-label"
        />

        {provider?.fields.map((f) => (
          <div key={f.key} className="mt-3">
            <label className="block text-[12px] font-medium text-slate-700">{f.label}</label>
            <Input
              type={f.type === "password" ? "password" : "text"}
              value={creds[f.key] ?? ""}
              onChange={(e) => setCreds((prev) => ({ ...prev, [f.key]: e.target.value }))}
              placeholder={f.placeholder}
              data-testid={`input-cred-${f.key}`}
            />
            {f.help && <div className="text-[11px] text-slate-500 mt-0.5">{f.help}</div>}
          </div>
        ))}

        {error && (
          <div className="mt-3 text-[12px] text-rose-700" data-testid="text-add-error">{error}</div>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy} data-testid="btn-cancel">Avbryt</Button>
          <Button
            onClick={submit}
            disabled={busy || !label.trim() || !provider || provider.fields.some((f) => !creds[f.key])}
            data-testid="btn-save-connection"
          >
            {busy ? "Tester og lagrer …" : "Test og lagre"}
          </Button>
        </div>
      </div>
    </div>
  );
}
