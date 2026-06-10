// Task #2296 — DAM library: opplasting, søk/filter, AI-tagging,
// alt-tekst, fokuspunkt (smart-crop), godkjenning og soft-delete.
// Produkt-kobling skjer fra produktets editor; her ser vi hvilke
// produkter et asset er brukt på.
import { useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { NerveShell, ACCENTS, nettbutikkNav, Card, StatusPill } from "../shared/_shell";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";

const accent = ACCENTS.amber;
const nav = nettbutikkNav("produkt-bibliotek");

interface AssetVariant { id: string; label: string; url: string; width: number | null; height: number | null; }
interface Asset {
  id: string;
  filename: string;
  mimeType: string;
  originalUrl: string;
  width: number | null;
  height: number | null;
  approvalStatus: string;
  aiTags: string[] | null;
  altTextTranslations: Record<string, string> | null;
  focalX: number | null;
  focalY: number | null;
  variants?: AssetVariant[];
}

function statusTone(s: string): "ok" | "warn" | "crit" | "neutral" {
  if (s === "approved") return "ok";
  if (s === "review" || s === "draft") return "warn";
  if (s === "rejected") return "crit";
  return "neutral";
}

export default function ProduktBibliotek() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [tagFilter, setTagFilter] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const listKey = `/api/admin/dam/assets?q=${encodeURIComponent(search)}&tags=${encodeURIComponent(tagFilter)}`;
  const listQ = useQuery<{ assets: Asset[]; total: number }>({ queryKey: [listKey] });

  const uploadM = useMutation({
    mutationFn: async (file: File) => {
      const fd = new FormData();
      fd.append("file", file);
      const r = await fetch("/api/admin/dam/assets/upload", { method: "POST", body: fd, credentials: "include" });
      if (!r.ok) throw new Error(await r.text());
      return r.json();
    },
    onSuccess: () => { toast({ title: "Lastet opp" }); qc.invalidateQueries({ queryKey: [listKey] }); if (fileRef.current) fileRef.current.value = ""; },
    onError: (e: Error) => toast({ title: "Opplasting feilet", description: e.message, variant: "destructive" }),
  });

  const tagM = useMutation({
    mutationFn: async (assetId: string) => (await apiRequest("POST", `/api/admin/dam/assets/${assetId}/tag`, { locale: "nb" })).json(),
    onSuccess: () => { toast({ title: "AI-tagging fullført" }); qc.invalidateQueries({ queryKey: [listKey] }); },
    onError: (e: Error) => toast({ title: "Feil", description: e.message, variant: "destructive" }),
  });

  const bgRemoveM = useMutation({
    mutationFn: async (assetId: string) => {
      const r = await fetch(`/api/admin/dam/assets/${assetId}/remove-background`, { method: "POST", credentials: "include" });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(body?.error ?? "Feilet");
      return body;
    },
    onSuccess: () => { toast({ title: "Bakgrunn fjernet" }); qc.invalidateQueries({ queryKey: [listKey] }); },
    onError: (e: Error) => toast({ title: "Bakgrunns-fjerning feilet", description: e.message, variant: "destructive" }),
  });

  const approveM = useMutation({
    mutationFn: async (vars: { id: string; status: string }) => (await apiRequest("POST", `/api/admin/dam/assets/${vars.id}/approve`, { status: vars.status })).json(),
    onSuccess: () => { toast({ title: "Status oppdatert" }); qc.invalidateQueries({ queryKey: [listKey] }); },
    onError: (e: Error) => toast({ title: "Feil", description: e.message, variant: "destructive" }),
  });

  const deleteM = useMutation({
    mutationFn: async (id: string) => (await apiRequest("DELETE", `/api/admin/dam/assets/${id}`)).json(),
    onSuccess: () => { toast({ title: "Slettet" }); setSelectedId(null); qc.invalidateQueries({ queryKey: [listKey] }); },
    onError: (e: Error) => toast({ title: "Feil", description: e.message, variant: "destructive" }),
  });

  const focalM = useMutation({
    mutationFn: async (vars: { id: string; focalX: number; focalY: number }) =>
      (await apiRequest("PUT", `/api/admin/dam/assets/${vars.id}/focal`, { focalX: vars.focalX, focalY: vars.focalY })).json(),
    onSuccess: () => { toast({ title: "Fokuspunkt lagret" }); qc.invalidateQueries({ queryKey: [listKey] }); },
    onError: (e: Error) => toast({ title: "Feil", description: e.message, variant: "destructive" }),
  });

  const altM = useMutation({
    mutationFn: async (vars: { id: string; locale: string; value: string }) =>
      (await apiRequest("PUT", `/api/admin/dam/assets/${vars.id}/alt-text`, { locale: vars.locale, value: vars.value })).json(),
    onSuccess: () => { toast({ title: "Alt-tekst lagret" }); qc.invalidateQueries({ queryKey: [listKey] }); },
    onError: (e: Error) => toast({ title: "Feil", description: e.message, variant: "destructive" }),
  });

  const assets = listQ.data?.assets ?? [];
  const selected = assets.find((a) => a.id === selectedId) ?? null;

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Ditt Produkt"
      productName="MATRIXCORE"
      pageCrumbs={["Nettbutikk", "Bilde-bibliotek (DAM)"]}
      pageTitle="Bilde-bibliotek"
      pageSubtitle="Last opp, tag, godkjenn og smart-cropp produktbilder"
      nav={nav}
      accent={accent}
    >
      <div className="col-span-12 grid grid-cols-12 gap-4" data-testid="container-dam">
        <Card className="col-span-7">
          <div className="flex gap-2 mb-3">
            <input className="border border-stone-300 rounded px-2 py-1 text-sm flex-1" placeholder="Søk filnavn / tags…" value={search} onChange={(e) => setSearch(e.target.value)} data-testid="input-dam-search" />
            <input className="border border-stone-300 rounded px-2 py-1 text-sm w-48" placeholder="Tag-filter (komma)" value={tagFilter} onChange={(e) => setTagFilter(e.target.value)} data-testid="input-dam-tags" />
            <input ref={fileRef} type="file" accept="image/*,video/*" onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadM.mutate(f); }} className="text-xs" data-testid="input-dam-upload" />
          </div>
          {listQ.isLoading && <div className="text-sm text-stone-500">Laster…</div>}
          {!listQ.isLoading && assets.length === 0 && <div className="text-sm text-stone-500">Ingen assets.</div>}
          <div className="grid grid-cols-3 gap-2 max-h-[70vh] overflow-y-auto">
            {assets.map((a) => {
              const thumb = a.variants?.find((v) => v.label === "thumb")?.url ?? a.originalUrl;
              return (
                <button key={a.id} onClick={() => setSelectedId(a.id)} className={`border rounded overflow-hidden hover:shadow ${selectedId === a.id ? "ring-2 ring-amber-500" : "border-stone-200"}`} data-testid={`button-asset-${a.id}`}>
                  <div className="aspect-square bg-stone-100 overflow-hidden">
                    <img src={thumb} alt={a.filename} className="w-full h-full object-cover" />
                  </div>
                  <div className="p-1 text-left">
                    <div className="text-xs truncate" title={a.filename}>{a.filename}</div>
                    <div className="flex justify-between items-center gap-1 mt-0.5">
                      <StatusPill tone={statusTone(a.approvalStatus)}>{a.approvalStatus}</StatusPill>
                      <span className="text-xs text-stone-500">{a.aiTags?.length ?? 0} tags</span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </Card>

        <Card className="col-span-5">
          {!selected && <div className="text-sm text-stone-500">Velg et asset.</div>}
          {selected && (
            <div className="space-y-3">
              <div className="text-xs uppercase tracking-wider text-stone-500">{selected.filename}</div>
              <div className="relative bg-stone-100 rounded overflow-hidden" style={{ aspectRatio: "1/1" }}>
                <img src={selected.originalUrl} alt={selected.filename} className="w-full h-full object-contain"
                  onClick={(e) => {
                    const r = (e.target as HTMLImageElement).getBoundingClientRect();
                    const x = Math.round(((e.clientX - r.left) / r.width) * 100);
                    const y = Math.round(((e.clientY - r.top) / r.height) * 100);
                    focalM.mutate({ id: selected.id, focalX: x, focalY: y });
                  }}
                  data-testid="img-asset-detail"
                />
                {selected.focalX != null && selected.focalY != null && (
                  <div className="absolute w-3 h-3 -ml-1.5 -mt-1.5 border-2 border-amber-500 rounded-full pointer-events-none" style={{ left: `${selected.focalX}%`, top: `${selected.focalY}%` }} />
                )}
              </div>
              <div className="text-xs text-stone-500">Klikk på bildet for å sette fokuspunkt for smart-crop.</div>

              <div>
                <div className="text-xs uppercase text-stone-500 mb-1">AI-tags</div>
                <div className="flex flex-wrap gap-1 mb-2 min-h-[24px]">
                  {(selected.aiTags ?? []).map((t) => (
                    <span key={t} className="px-2 py-0.5 text-xs rounded bg-stone-200" data-testid={`tag-${t}`}>{t}</span>
                  ))}
                </div>
                <button className="px-2 py-1 text-xs rounded bg-amber-100 hover:bg-amber-200" onClick={() => tagM.mutate(selected.id)} disabled={tagM.isPending} data-testid="button-ai-tag">Kjør AI-tagging</button>
                <button className="ml-2 px-2 py-1 text-xs rounded bg-stone-100 hover:bg-stone-200" onClick={() => bgRemoveM.mutate(selected.id)} disabled={bgRemoveM.isPending} data-testid="button-remove-bg">Fjern bakgrunn</button>
              </div>

              <div>
                <div className="text-xs uppercase text-stone-500 mb-1">Alt-tekst (nb)</div>
                <AltTextEditor asset={selected} onSave={(value) => altM.mutate({ id: selected.id, locale: "nb", value })} pending={altM.isPending} />
              </div>

              <div className="flex gap-1 pt-2 border-t border-stone-200">
                {selected.approvalStatus !== "approved" && (
                  <button className="px-2 py-1 text-xs rounded bg-emerald-600 text-white hover:bg-emerald-700" onClick={() => approveM.mutate({ id: selected.id, status: "approved" })} data-testid="button-approve-asset">Godkjenn</button>
                )}
                {selected.approvalStatus !== "rejected" && (
                  <button className="px-2 py-1 text-xs rounded bg-rose-100 hover:bg-rose-200" onClick={() => approveM.mutate({ id: selected.id, status: "rejected" })} data-testid="button-reject-asset">Avvis</button>
                )}
                <button className="ml-auto px-2 py-1 text-xs rounded bg-stone-100 hover:bg-stone-200 text-rose-700" onClick={() => deleteM.mutate(selected.id)} data-testid="button-delete-asset">Slett</button>
              </div>
            </div>
          )}
        </Card>
      </div>
    </NerveShell>
  );
}

function AltTextEditor({ asset, onSave, pending }: { asset: Asset; onSave: (v: string) => void; pending: boolean }) {
  const initial = asset.altTextTranslations?.nb ?? "";
  const [value, setValue] = useState(initial);
  return (
    <div className="flex gap-2">
      <input className="border border-stone-300 rounded px-2 py-1 text-sm flex-1" value={value} onChange={(e) => setValue(e.target.value)} placeholder="Beskrivelse for skjermlesere" data-testid="input-alt-text" />
      <button className="px-2 py-1 text-xs rounded bg-stone-200 hover:bg-stone-300" onClick={() => onSave(value)} disabled={pending} data-testid="button-save-alt">Lagre</button>
    </div>
  );
}
