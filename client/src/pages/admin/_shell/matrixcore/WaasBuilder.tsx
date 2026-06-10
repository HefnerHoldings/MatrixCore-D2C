import React, { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { NerveShell } from "../shared/_shell";
import { Globe, Wand2, Loader2, Server, Check } from "lucide-react";

const HUBS = [
  { id: "logistics", name: "Logistics Hub", price: 89 },
  { id: "finance", name: "Finance Hub", price: 59 },
  { id: "b2b", name: "B2B Hub", price: 149 },
  { id: "marketing", name: "Marketing Hub", price: 49 },
];

export default function WaasBuilder() {
  const { toast } = useToast();
  const [domain, setDomain] = useState("");
  const [prompt, setPrompt] = useState("");
  const [selectedHubs, setSelectedHubs] = useState<string[]>([]);
  const [tier, setTier] = useState<"starter" | "pro" | "enterprise">("starter");

  const buildM = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/admin/waas/build", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ domain, prompt, hubs: selectedHubs, tier }),
      });
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || "Kunne ikke bygge WaaS");
      }
      return res.json();
    },
    onSuccess: (data) => {
      toast({ title: "WaaS byggeprosess startet!", description: data.message });
      setDomain("");
      setPrompt("");
    },
    onError: (err: Error) => {
      toast({ title: "Feil", description: err.message, variant: "destructive" });
    }
  });

  return (
    <NerveShell activeHub="matrixcore" pageTitle="AI WaaS Builder">
      <div className="max-w-5xl mx-auto py-8">
        <h2 className="text-3xl font-bold mb-8">Generer ny kunde-front (WaaS)</h2>
        
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="lg:col-span-2 space-y-6">
            <div className="bg-white border border-slate-200 p-6 rounded-md">
              <label className="block text-sm font-medium mb-2 flex items-center gap-2">
                <Globe className="w-4 h-4" /> Domene / Prosjektnavn
              </label>
              <input
                type="text"
                placeholder="f.eks. minbutikk.no"
                value={domain}
                onChange={e => setDomain(e.target.value)}
                className="w-full border-slate-300 rounded-md p-3"
              />
            </div>

            <div className="bg-white border border-slate-200 p-6 rounded-md">
              <label className="block text-sm font-medium mb-2 flex items-center gap-2">
                <Wand2 className="w-4 h-4" /> AI Prompt (Beskriv nettbutikken)
              </label>
              <textarea
                rows={5}
                placeholder="Beskriv brand, farger, produkter og hvilken opplevelse du vil gi kunden..."
                value={prompt}
                onChange={e => setPrompt(e.target.value)}
                className="w-full border-slate-300 rounded-md p-3"
              />
              <p className="text-xs text-slate-500 mt-2">
                Vår AI vil automatisk generere fargepaletter, struktur og første utkast av innhold.
              </p>
            </div>

            <div className="bg-white border border-slate-200 p-6 rounded-md">
              <label className="block text-sm font-medium mb-4">Abonnementsnivå (Hosting)</label>
              <div className="grid grid-cols-3 gap-4">
                <button
                  onClick={() => setTier("starter")}
                  className={`border p-4 rounded text-left ${tier === "starter" ? "border-slate-900 ring-1 ring-slate-900 bg-slate-50" : "border-slate-200"}`}
                >
                  <div className="font-bold">Starter</div>
                  <div className="text-sm text-slate-500">49 NOK/mnd</div>
                </button>
                <button
                  onClick={() => setTier("pro")}
                  className={`border p-4 rounded text-left ${tier === "pro" ? "border-slate-900 ring-1 ring-slate-900 bg-slate-50" : "border-slate-200"}`}
                >
                  <div className="font-bold">Professional</div>
                  <div className="text-sm text-slate-500">149 NOK/mnd</div>
                </button>
                <button
                  onClick={() => setTier("enterprise")}
                  className={`border p-4 rounded text-left ${tier === "enterprise" ? "border-slate-900 ring-1 ring-slate-900 bg-slate-50" : "border-slate-200"}`}
                >
                  <div className="font-bold">Enterprise</div>
                  <div className="text-sm text-slate-500">499 NOK/mnd</div>
                </button>
              </div>
            </div>

            <div className="bg-white border border-slate-200 p-6 rounded-md">
              <label className="block text-sm font-medium mb-4">Inkluderte Hubs (Tillegg)</label>
              <div className="grid grid-cols-2 gap-4">
                {HUBS.map(hub => (
                  <label key={hub.id} className="flex items-center gap-3 p-3 border border-slate-200 rounded cursor-pointer hover:bg-slate-50">
                    <input
                      type="checkbox"
                      checked={selectedHubs.includes(hub.id)}
                      onChange={(e) => {
                        if (e.target.checked) setSelectedHubs([...selectedHubs, hub.id]);
                        else setSelectedHubs(selectedHubs.filter(h => h !== hub.id));
                      }}
                      className="w-4 h-4"
                    />
                    <div>
                      <div className="font-medium text-sm">{hub.name}</div>
                      <div className="text-xs text-slate-500">+{hub.price} NOK/mnd</div>
                    </div>
                  </label>
                ))}
              </div>
            </div>
          </div>

          <div>
            <div className="bg-slate-900 text-white rounded-md p-6 sticky top-8">
              <h3 className="font-bold text-lg mb-4 flex items-center gap-2"><Server className="w-5 h-5" /> Oppsummering</h3>
              <ul className="space-y-3 mb-6 text-sm text-slate-300">
                <li className="flex justify-between"><span>Tier ({tier})</span> <span>Inkludert</span></li>
                <li className="flex justify-between"><span>AI Generering</span> <span>Automatisk</span></li>
                <li className="flex justify-between"><span>Hosting & DB</span> <span>Provisjoneres</span></li>
                {selectedHubs.map(h => (
                  <li key={h} className="flex justify-between text-emerald-400">
                    <span>{HUBS.find(x => x.id === h)?.name}</span>
                    <span>Valgt</span>
                  </li>
                ))}
              </ul>
              
              <button
                disabled={!domain || !prompt || buildM.isPending}
                onClick={() => buildM.mutate()}
                className="w-full bg-white text-slate-900 font-bold py-3 rounded hover:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed flex justify-center items-center gap-2"
              >
                {buildM.isPending ? <><Loader2 className="w-4 h-4 animate-spin" /> Bygger...</> : <><Wand2 className="w-4 h-4" /> Generer WaaS-front</>}
              </button>
            </div>
          </div>
        </div>
      </div>
    </NerveShell>
  );
}
