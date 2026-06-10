// Task #2558 — Admin-side for å koble til DNS/registrar-providere.
// Task #2581 — Per-record DNS-CRUD + audit-log direkte i admin-UI.
//
// Hver tenant kan legge til flere koblinger (Domeneshop, Cloudflare, GoDaddy
// foreløpig). Koblingene brukes av FrontProvisioningWizard for å sette
// DNS-records direkte fra MatrixCORE — og denne siden lar admin også
// håndtere records manuelt (legg til/rediger/slett) per domene.

import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { NerveShell, ACCENTS, matrixcoreNav } from "../shared/_shell";
import { HubTabs, ORG_HUB_TABS } from "../shared/HubTabs";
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

interface DomainSummary {
  name: string;
  zoneRef: string;
  expiresAt?: string | null;
}

interface DnsRecord {
  id: string;
  host: string;
  type: string;
  data: string;
  ttl: number;
  priority?: number;
}

interface AuditEntry {
  id: string;
  connectionId: string;
  provider: string;
  zone: string;
  host: string;
  recordType: string;
  action: string;
  dataBefore: unknown;
  dataAfter: unknown;
  actorUserId: string | null;
  providerResponseSummary: string | null;
  createdAt: string;
}

const RECORD_TYPES = ["A", "AAAA", "CNAME", "MX", "TXT", "SRV", "NS", "CAA"] as const;

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { credentials: "include" });
  if (!res.ok) throw new Error(`${res.status}`);
  return res.json() as Promise<T>;
}

export default function Domeneleverandorer() {
  const qc = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);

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
      brand="Ditt Produkt"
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
                  className="border border-slate-200 rounded"
                  data-testid={`row-connection-${c.id}`}
                >
                  <div className="flex items-center justify-between p-3">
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
                        onClick={() => setExpanded(expanded === c.id ? null : c.id)}
                        data-testid={`btn-expand-${c.id}`}
                      >
                        {expanded === c.id ? "Skjul DNS" : "Administrer DNS"}
                      </Button>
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
                  {expanded === c.id && (
                    <div className="border-t border-slate-200 p-3 bg-slate-50">
                      <ConnectionDnsPanel connectionId={c.id} />
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>Endrings-logg (siste 100)</CardTitle>
        </CardHeader>
        <CardContent>
          <AuditLogList />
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

// ---------------------------------------------------------------------------
// ConnectionDnsPanel — viser domener fra leverandøren og records per domene.
// ---------------------------------------------------------------------------
function ConnectionDnsPanel({ connectionId }: { connectionId: string }) {
  const [selectedDomain, setSelectedDomain] = useState<string | null>(null);

  const domainsQ = useQuery<{ ok: true; domains: DomainSummary[] }>({
    queryKey: [`/api/admin/domain-providers/connections/${connectionId}/domains`],
    queryFn: () => fetchJson(`/api/admin/domain-providers/connections/${connectionId}/domains`),
  });

  const domains = domainsQ.data?.domains ?? [];
  useEffect(() => {
    if (!selectedDomain && domains.length > 0) setSelectedDomain(domains[0].zoneRef);
  }, [domains, selectedDomain]);

  if (domainsQ.isLoading) return <div className="text-[12px] text-slate-500">Laster domener …</div>;
  if (domainsQ.isError) return <div className="text-[12px] text-rose-700">Klarte ikke å hente domener.</div>;
  if (domains.length === 0) return <div className="text-[12px] text-slate-500">Ingen domener funnet på denne kontoen.</div>;

  const selected = domains.find((d) => d.zoneRef === selectedDomain) ?? domains[0];

  return (
    <div className="space-y-3">
      <div>
        <label className="text-[12px] font-medium text-slate-700 mr-2">Domene</label>
        <select
          value={selected.zoneRef}
          onChange={(e) => setSelectedDomain(e.target.value)}
          className="rounded border border-slate-300 px-2 py-1 text-[12px] bg-white"
          data-testid={`select-domain-${connectionId}`}
        >
          {domains.map((d) => (
            <option key={d.zoneRef} value={d.zoneRef}>{d.name}</option>
          ))}
        </select>
      </div>
      <DnsRecordsTable connectionId={connectionId} zoneRef={selected.zoneRef} zoneName={selected.name} />
    </div>
  );
}

function DnsRecordsTable({
  connectionId,
  zoneRef,
  zoneName,
}: {
  connectionId: string;
  zoneRef: string;
  zoneName: string;
}) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<DnsRecord | "new" | null>(null);

  const recordsQ = useQuery<{ ok: true; records: DnsRecord[] }>({
    queryKey: [`/api/admin/domain-providers/connections/${connectionId}/domains/${zoneRef}/records`],
    queryFn: () => fetchJson(`/api/admin/domain-providers/connections/${connectionId}/domains/${encodeURIComponent(zoneRef)}/records`),
  });

  const deleteMutation = useMutation({
    mutationFn: async (recordId: string) => {
      await apiRequest("DELETE", `/api/admin/domain-providers/connections/${connectionId}/domains/${encodeURIComponent(zoneRef)}/records/${encodeURIComponent(recordId)}`);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [`/api/admin/domain-providers/connections/${connectionId}/domains/${zoneRef}/records`] });
      qc.invalidateQueries({ queryKey: ["/api/admin/domain-providers/audit"] });
    },
  });

  const records = recordsQ.data?.records ?? [];

  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <div className="text-[12px] text-slate-700">
          {records.length} record(s) i sonen <span className="font-mono">{zoneName}</span>
        </div>
        <Button size="sm" onClick={() => setEditing("new")} data-testid="btn-new-record">+ Ny record</Button>
      </div>
      {recordsQ.isLoading && <div className="text-[12px] text-slate-500">Laster records …</div>}
      {recordsQ.isError && <div className="text-[12px] text-rose-700">Klarte ikke å hente records.</div>}
      {!recordsQ.isLoading && records.length === 0 && (
        <div className="text-[12px] text-slate-500">Ingen records.</div>
      )}
      {records.length > 0 && (
        <table className="w-full text-[12px] font-mono" data-testid="table-dns-records">
          <thead className="text-slate-500 text-left">
            <tr>
              <th className="py-1">Type</th>
              <th className="py-1">Host</th>
              <th className="py-1">Data</th>
              <th className="py-1">TTL</th>
              <th className="py-1 text-right">Handling</th>
            </tr>
          </thead>
          <tbody>
            {records.map((r) => (
              <tr key={r.id} className="border-t border-slate-200 align-top" data-testid={`row-record-${r.id}`}>
                <td className="py-1">{r.type}</td>
                <td className="py-1">{r.host}</td>
                <td className="py-1 break-all">{r.data}</td>
                <td className="py-1">{r.ttl}</td>
                <td className="py-1 text-right">
                  <button
                    type="button"
                    className="text-[11px] text-slate-700 hover:underline mr-2"
                    onClick={() => setEditing(r)}
                    data-testid={`btn-edit-${r.id}`}
                  >
                    Rediger
                  </button>
                  <button
                    type="button"
                    className="text-[11px] text-rose-700 hover:underline"
                    onClick={() => {
                      if (confirm(`Slette ${r.type} ${r.host} → ${r.data}?`)) {
                        deleteMutation.mutate(r.id);
                      }
                    }}
                    data-testid={`btn-delete-${r.id}`}
                  >
                    Slett
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {editing && (
        <RecordEditorModal
          mode={editing === "new" ? "new" : "edit"}
          initial={editing === "new" ? undefined : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            qc.invalidateQueries({ queryKey: [`/api/admin/domain-providers/connections/${connectionId}/domains/${zoneRef}/records`] });
            qc.invalidateQueries({ queryKey: ["/api/admin/domain-providers/audit"] });
          }}
          connectionId={connectionId}
          zoneRef={zoneRef}
        />
      )}
    </div>
  );
}

function RecordEditorModal({
  mode,
  initial,
  connectionId,
  zoneRef,
  onClose,
  onSaved,
}: {
  mode: "new" | "edit";
  initial?: DnsRecord;
  connectionId: string;
  zoneRef: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [type, setType] = useState<string>(initial?.type ?? "A");
  const [host, setHost] = useState(initial?.host ?? "@");
  const [data, setData] = useState(initial?.data ?? "");
  const [ttl, setTtl] = useState<number>(initial?.ttl ?? 3600);
  const [priority, setPriority] = useState<string>(initial?.priority?.toString() ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true); setError(null);
    try {
      const body: Record<string, unknown> = { type, host: host.trim() || "@", data: data.trim(), ttl };
      if (priority.trim()) body.priority = Number(priority);
      const url = mode === "new"
        ? `/api/admin/domain-providers/connections/${connectionId}/domains/${encodeURIComponent(zoneRef)}/records`
        : `/api/admin/domain-providers/connections/${connectionId}/domains/${encodeURIComponent(zoneRef)}/records/${encodeURIComponent(initial!.id)}`;
      const method = mode === "new" ? "POST" : "PUT";
      const res = await apiRequest(method, url, body);
      const json = await res.json();
      if (!json.ok) throw new Error(json.error ?? "Ukjent feil");
      onSaved();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4" onClick={onClose} data-testid="modal-record-editor">
      <div className="bg-white rounded-lg max-w-md w-full p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="text-lg font-semibold text-slate-900 mb-3">
          {mode === "new" ? "Ny DNS-record" : "Rediger DNS-record"}
        </div>
        <label className="block text-[12px] font-medium text-slate-700">Type</label>
        <select
          value={type}
          onChange={(e) => setType(e.target.value)}
          className="mt-1 w-full rounded border border-slate-200 px-3 py-2 text-sm"
          data-testid="select-record-type"
        >
          {RECORD_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>

        <label className="block text-[12px] font-medium text-slate-700 mt-3">Host (suffiks, «@» for sone-rot)</label>
        <Input value={host} onChange={(e) => setHost(e.target.value)} data-testid="input-record-host" />

        <label className="block text-[12px] font-medium text-slate-700 mt-3">Data</label>
        <Input value={data} onChange={(e) => setData(e.target.value)} data-testid="input-record-data" />

        <div className="flex gap-2 mt-3">
          <div className="flex-1">
            <label className="block text-[12px] font-medium text-slate-700">TTL (sek)</label>
            <Input type="number" value={ttl} onChange={(e) => setTtl(Number(e.target.value) || 3600)} data-testid="input-record-ttl" />
          </div>
          {(type === "MX" || type === "SRV") && (
            <div className="flex-1">
              <label className="block text-[12px] font-medium text-slate-700">Prioritet</label>
              <Input value={priority} onChange={(e) => setPriority(e.target.value)} data-testid="input-record-priority" />
            </div>
          )}
        </div>

        {error && <div className="mt-3 text-[12px] text-rose-700" data-testid="text-record-error">{error}</div>}

        <div className="mt-5 flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy} data-testid="btn-cancel-record">Avbryt</Button>
          <Button onClick={submit} disabled={busy || !data.trim()} data-testid="btn-save-record">
            {busy ? "Lagrer …" : "Lagre"}
          </Button>
        </div>
      </div>
    </div>
  );
}

function AuditLogList() {
  const auditQ = useQuery<{ ok: true; entries: AuditEntry[] }>({
    queryKey: ["/api/admin/domain-providers/audit"],
    queryFn: () => fetchJson("/api/admin/domain-providers/audit?limit=100"),
    staleTime: 30_000,
  });

  if (auditQ.isLoading) return <div className="text-[12px] text-slate-500">Laster …</div>;
  const entries = auditQ.data?.entries ?? [];
  if (entries.length === 0) return <div className="text-[12px] text-slate-500" data-testid="text-no-audit">Ingen endringer logget ennå.</div>;

  return (
    <table className="w-full text-[12px]" data-testid="table-audit-log">
      <thead className="text-slate-500 text-left">
        <tr>
          <th className="py-1">Tidspunkt</th>
          <th className="py-1">Provider</th>
          <th className="py-1">Sone</th>
          <th className="py-1">Record</th>
          <th className="py-1">Handling</th>
          <th className="py-1">Bruker</th>
        </tr>
      </thead>
      <tbody>
        {entries.map((e) => (
          <tr key={e.id} className="border-t border-slate-200 align-top" data-testid={`row-audit-${e.id}`}>
            <td className="py-1 whitespace-nowrap">{new Date(e.createdAt).toLocaleString("nb-NO")}</td>
            <td className="py-1">{e.provider}</td>
            <td className="py-1 font-mono">{e.zone}</td>
            <td className="py-1 font-mono">{e.recordType} {e.host}</td>
            <td className="py-1">
              {e.action}
              {e.providerResponseSummary && <span className="text-slate-500"> ({e.providerResponseSummary})</span>}
            </td>
            <td className="py-1 text-slate-500">{e.actorUserId ?? "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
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
