// Task #624 — "Hvor brukes merkevare-stemmen"-panel for Brandbook-flata.
//
// Henter en kuratert liste av admin-flater og AI-pipeline-steg som leser
// brandbook-data fra `/api/brandbook/usage-surfaces`. Hver rad er klikkbar
// og hopper direkte til den relevante flaten med live tellinger fra
// databasen (e-post-maler, produkter, ad-varianter osv.).
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Loader2, Layers, ArrowRight } from "lucide-react";
import { apiRequest } from "@/lib/admin-utils";

import { useTranslation } from "react-i18next";
interface Surface {
  slug: string;
  label: string;
  description: string;
  href: string;
  field: string;
  count: number;
  countLabel: string;
}

interface SurfacesResponse {
  surfaces: Surface[];
}

export function BrandbookBruksPanel() {
  const { data, isLoading, error } = useQuery<SurfacesResponse>({
    queryKey: ["/api/brandbook/usage-surfaces"],
    queryFn: () => apiRequest<SurfacesResponse>("/api/brandbook/usage-surfaces"),
  });

  return (
    <div
      className="bg-white border border-stone-200 p-5 mt-6"
      data-testid="panel-brandbook-bruk"
    >
      <div className="flex items-center gap-2 mb-1">
        <Layers size={16} className="text-[#D4AF37]" />
        <h2 className="text-sm font-semibold text-stone-800 uppercase tracking-wide">
          Hvor merkevare-stemmen brukes
        </h2>
      </div>
      <p className="text-xs text-stone-500 mb-4 max-w-2xl">
        Disse flatene leser tone, brand-rules og merkevarestemme fra
        {"brandbook-en. Tellingene er live fra databasen — endringer her får"}
        {"umiddelbart effekt på alle aktive flater."}
      </p>

      {isLoading ? (
        <div className="flex items-center justify-center py-10" data-testid="loading-brandbook-bruk">
          <Loader2 size={18} className="animate-spin text-stone-400" />
        </div>
      ) : error ? (
        <div className="text-xs text-red-600" data-testid="error-brandbook-bruk">
          Kunne ikke hente bruks-oversikt: {(error as Error).message}
        </div>
      ) : !data?.surfaces?.length ? (
        <div className="text-xs text-stone-500 py-8 text-center border border-dashed border-stone-200">
          Ingen flater funnet.
        </div>
      ) : (
        <ul className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {data.surfaces.map((s) => (
            <li key={s.slug} data-testid={`surface-${s.slug}`}>
              <Link
                href={s.href}
                className="block border border-stone-200 hover:border-[#D4AF37] hover:bg-stone-50 p-3 transition-colors"
                data-testid={`link-surface-${s.slug}`}
              >
                <div className="flex items-start justify-between gap-2 mb-1">
                  <span className="text-xs font-semibold text-stone-800">
                    {s.label}
                  </span>
                  <ArrowRight size={12} className="text-stone-400 flex-shrink-0 mt-0.5" />
                </div>
                <p className="text-[11px] text-stone-600 leading-relaxed mb-2">
                  {s.description}
                </p>
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-stone-500">{s.field}</span>
                  <span
                    className="font-mono text-stone-700 bg-stone-100 px-1.5 py-0.5"
                    data-testid={`count-surface-${s.slug}`}
                  >
                    {s.count.toLocaleString("nb-NO")} {s.countLabel}
                  </span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
