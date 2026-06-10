import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useToast } from "@/hooks/use-toast";
import { NerveShell } from "../shared/_shell";

export default function HostingManager() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const hostingQ = useQuery<{ id: string; provider: string; instanceType: string; status: string; retailPriceMilli: number; meta?: { localUrl?: string } }[]>({
    queryKey: ["/api/admin/hosting"],
    refetchInterval: 1500, // Poll continually while simulating deployment
  });

  const [provider, setProvider] = useState("hetzner");
  const [instanceType, setInstanceType] = useState("cx11");
  const [region, setRegion] = useState("fsn1");

  const provisionM = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/admin/hosting/provision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider, instanceType, region }),
        credentials: "include",
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "Kunne ikke bestille server");
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Server bestilt", description: "Infrastruktur provisjoneres nå." });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/hosting"] });
    },
    onError: (err: Error) => {
      toast({ title: "Feil", description: err.message, variant: "destructive" });
    },
  });

  return (
    <NerveShell activeHub="matrixcore" pageTitle="WaaS Hosting Manager">
      <div className="max-w-4xl mx-auto space-y-8">
        <div>
          <h2 className="text-xl font-semibold mb-2">Dine servere</h2>
          <p className="text-slate-500 mb-6">Her kan du bestille nye instanser for WaaS-kunder og se marginer.</p>

          {hostingQ.isLoading ? (
            <div className="text-sm text-slate-500">Laster servere...</div>
          ) : hostingQ.data?.length === 0 ? (
            <div className="text-sm text-slate-500 border border-slate-200 rounded p-4 bg-slate-50">
              Du har ingen aktive servere enda.
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="px-4 py-2 font-medium">ID</th>
                    <th className="px-4 py-2 font-medium">Provider</th>
                    <th className="px-4 py-2 font-medium">Instans</th>
                    <th className="px-4 py-2 font-medium">Pris til kunde</th>
                    <th className="px-4 py-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {hostingQ.data?.map(s => (
                    <tr key={s.id}>
                      <td className="px-4 py-3 font-mono text-xs">{s.id}</td>
                      <td className="px-4 py-3 capitalize">{s.provider}</td>
                      <td className="px-4 py-3">{s.instanceType}</td>
                      <td className="px-4 py-3">{s.retailPriceMilli / 100} NOK / mnd</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold tracking-wide uppercase ${
                            s.status === 'active' ? 'bg-emerald-100 text-emerald-800' :
                            s.status === 'failed' ? 'bg-red-100 text-red-800' :
                            'bg-amber-100 text-amber-800 animate-pulse'
                          }`}>
                            {s.status.replace("_", " ")}
                          </span>
                          {s.status === 'active' && s.meta?.localUrl && (
                            <a href={s.meta.localUrl} target="_blank" rel="noreferrer" className="text-xs text-blue-600 hover:underline">
                              Åpne lokal site &rarr;
                            </a>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="bg-white p-6 border border-slate-200 rounded-md">
          <h3 className="text-lg font-semibold mb-4">Spin opp ny WaaS Server</h3>
          <div className="grid grid-cols-3 gap-4 mb-6">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Leverandør</label>
              <select value={provider} onChange={e => setProvider(e.target.value)} className="w-full border-slate-200 rounded text-sm p-2">
                <option value="hetzner">Hetzner (Tyskland)</option>
                <option value="digitalocean">DigitalOcean</option>
                <option value="wpcloud">WP Cloud</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Instans Type</label>
              <select value={instanceType} onChange={e => setInstanceType(e.target.value)} className="w-full border-slate-200 rounded text-sm p-2">
                <option value="cx11">CX11 (Basis) - Vår kost: 50 NOK</option>
                <option value="cpx11">CPX11 (Premium) - Vår kost: 90 NOK</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Region</label>
              <select value={region} onChange={e => setRegion(e.target.value)} className="w-full border-slate-200 rounded text-sm p-2">
                <option value="fsn1">Falkenstein (EU)</option>
                <option value="hel1">Helsinki (EU)</option>
              </select>
            </div>
          </div>
          <button
            onClick={() => provisionM.mutate()}
            disabled={provisionM.isPending}
            className="px-4 py-2 bg-slate-900 text-white rounded text-sm hover:bg-slate-800 disabled:opacity-50"
          >
            {provisionM.isPending ? "Bestiller..." : "Bestill WaaS-server til kunde (299 NOK/mnd)"}
          </button>
        </div>
      </div>
    </NerveShell>
  );
}
