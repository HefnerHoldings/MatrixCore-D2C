// Task #607 — Brandbook-wrapper for admin-shellen.
// Task #609 — Flyttet til ny "MERKEVARE"-seksjon (var ORG) og pakket inn med
// felles forklaringsbanner + krysslenker til AI-stemme og Annonse-DNA.
//
// Brand-velger: Lar bruker velge hvilken brandbook (per merkevare) som vises.
// Default: brandbook som matcher aktivt brand i sesjon (`session.activeBrandId`
// via /api/admin/me/tenant-context), ellers første i listen.
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import BrandbookPageComponent from "@/components/admin/BrandbookPage";
import { ACCENTS, NerveShell, matrixcoreNav } from "../shared/_shell";
import { MerkevareInfoBanner, MerkevareCrossLinks } from "../shared/_MerkevareKontekst";
import { BrandbookBruksPanel } from "../shared/_BrandbookBruksPanel";

const accent = ACCENTS.violet;

interface BrandbookListItem {
  id: string;
  name: string;
  version: number;
  productId: string | null;
}

interface TenantCtxResponse {
  tenantContext: {
    brand: { id: string; name: string; slug: string } | null;
  } | null;
}

export default function Brandbook() {
  const brandbooksQ = useQuery<BrandbookListItem[]>({
    queryKey: ["/api/creative-intelligence/brandbooks"],
  });
  const ctxQ = useQuery<TenantCtxResponse>({
    queryKey: ["admin", "tenant-context"],
    queryFn: async () => {
      const res = await fetch("/api/admin/me/tenant-context", { credentials: "include" });
      if (!res.ok) throw new Error(`tenant-context → ${res.status}`);
      return res.json();
    },
    staleTime: 30_000,
  });

  const brandbooks = brandbooksQ.data ?? [];
  const activeBrandName = ctxQ.data?.tenantContext?.brand?.name ?? null;

  const defaultBrandbookId = useMemo(() => {
    if (brandbooks.length === 0) return null;
    if (activeBrandName) {
      const match = brandbooks.find(
        (b) => b.name.toLowerCase() === activeBrandName.toLowerCase(),
      );
      if (match) return match.id;
    }
    return brandbooks[0].id;
  }, [brandbooks, activeBrandName]);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const effectiveId = selectedId ?? defaultBrandbookId;
  const selected = brandbooks.find((b) => b.id === effectiveId) ?? null;
  const brandLabel = selected?.name ?? activeBrandName ?? "Velg brand";

  return (
    <NerveShell
      activeHub="matrixcore"
      brand={brandLabel}
      productName="MATRIX"
      pageCrumbs={["MatrixCore", "Merkevare", "Brandbook"]}
      pageTitle="Brandbook"
      pageSubtitle="Merkevare-DNA, fargesystem, typografi, stemme og kreativ-matrise"
      nav={matrixcoreNav("brandbook")}
      accent={accent}
    >
      <div className="bg-stone-50 -m-6 p-6 min-h-full" data-testid="container-brandbook">
        <MerkevareInfoBanner />

        <div
          className="mb-4 rounded-md border border-stone-200 bg-white px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4"
          data-testid="brand-velger"
        >
          <div className="flex-1 min-w-0">
            <div className="text-[10px] font-mono uppercase tracking-[0.18em] text-stone-500">
              Brand
            </div>
            <div className="text-sm font-semibold text-stone-900 truncate">
              {selected ? `${selected.name} · v${selected.version}` : "Ingen brandbook valgt"}
            </div>
            {activeBrandName && selected && selected.name.toLowerCase() !== activeBrandName.toLowerCase() && (
              <div className="text-[11px] text-amber-700 mt-0.5" data-testid="text-brand-mismatch">
                Du redigerer brandbook for {selected.name}, men aktivt brand i toppen er {activeBrandName}.
              </div>
            )}
          </div>
          <div className="flex items-center gap-2">
            <label
              htmlFor="brand-velger-select"
              className="text-[11px] text-stone-600 hidden sm:inline"
            >
              Velg brand
            </label>
            <select
              id="brand-velger-select"
              data-testid="select-brand"
              className="h-8 px-2 text-[12px] rounded border border-stone-300 bg-white text-stone-900 disabled:opacity-50"
              value={effectiveId ?? ""}
              disabled={brandbooks.length === 0}
              onChange={(e) => setSelectedId(e.target.value || null)}
            >
              {brandbooks.length === 0 ? (
                <option value="">Ingen brands tilgjengelig</option>
              ) : (
                brandbooks.map((b) => (
                  <option key={b.id} value={b.id} data-testid={`option-brand-${b.id}`}>
                    {b.name} (v{b.version})
                  </option>
                ))
              )}
            </select>
          </div>
        </div>

        <BrandbookPageComponent brandbookId={effectiveId} />
        <BrandbookBruksPanel />
        <MerkevareCrossLinks currentSlug="brandbook" />
      </div>
    </NerveShell>
  );
}
