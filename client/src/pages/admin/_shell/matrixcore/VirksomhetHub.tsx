import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { NerveShell, Card, StatusPill, ACCENTS, matrixcoreNav } from "../shared/_shell";
import { LoadingPanel, ErrorBanner, describeError } from "../shared/_states";
import { fetchJson } from "@/hooks/useAdminApi";
import { motion, AnimatePresence } from "framer-motion";

// --- Types ---
interface OrgRow {
  id: string;
  slug: string;
  name: string;
  isActive: boolean;
}

interface FrontRow {
  id: string;
  slug: string;
  name: string;
  domain: string | null;
  primaryColor: string | null;
  organizationId?: string | null;
  primaryBrandId?: string | null;
  isActive: boolean;
  defaultCheckoutType: string | null;
}

export default function VirksomhetHub() {
  const accent = ACCENTS.cyan;
  const [expandedOrgs, setExpandedOrgs] = useState<Record<string, boolean>>({});

  // 1. Fetch data
  const orgsQuery = useQuery<{ orgs: OrgRow[] }>({
    queryKey: ["/api/admin/me/orgs"],
    queryFn: () => fetchJson<{ orgs: OrgRow[] }>("/api/admin/me/orgs"),
  });

  const frontsQuery = useQuery<FrontRow[]>({
    queryKey: ["/api/admin/fronts"],
    queryFn: () => fetchJson<FrontRow[]>("/api/admin/fronts"),
  });

  const toggleOrg = (orgId: string) => {
    setExpandedOrgs(prev => ({ ...prev, [orgId]: !prev[orgId] }));
  };

  const isLoading = orgsQuery.isLoading || frontsQuery.isLoading;
  const error = orgsQuery.error || frontsQuery.error;

  return (
    <NerveShell
      activeHub="matrixcore"
      brand="MatrixCore"
      productName="MATRIXCORE"
      pageCrumbs={["MatrixCore", "Virksomhet"]}
      pageTitle="Virksomhet & Kanaler"
      pageSubtitle="Ditt digitale økosystem: Selskaper, merkevarer og integrasjoner."
      nav={matrixcoreNav("virksomhet")}
      accent={accent}
      headerActions={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (typeof window !== "undefined") {
                window.dispatchEvent(new CustomEvent("matrixcore:open-front-wizard", { detail: { frontId: null } }));
              }
            }}
            className={`text-sm ${accent.bg} text-white rounded-md px-4 py-2 font-medium shadow-sm hover:opacity-90 transition-opacity flex items-center gap-2`}
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" /></svg>
            Ny Flate / Butikk
          </button>
        </div>
      }
    >
      {isLoading && <LoadingPanel label="Laster virksomhetsstruktur..." />}
      {error && <ErrorBanner title="Kunne ikke hente struktur" detail={describeError(error as Error)} onRetry={() => orgsQuery.refetch()} />}

      {orgsQuery.data && frontsQuery.data && (
        <div className="space-y-6 max-w-5xl">
          
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8">
             <ActionCard 
                title="Bygg Native MatrixCore" 
                desc="Bruk AI eller maler for å bygge en lynrask butikk eller landingsside direkte i plattformen."
                icon="🚀"
                onClick={() => window.dispatchEvent(new CustomEvent("matrixcore:open-front-wizard", { detail: { frontId: null } }))}
             />
             <ActionCard 
                title="Koble til Headless" 
                desc="Koble til din eksisterende Shopify eller WooCommerce via våre Universal Connectors."
                icon="🔗"
                onClick={() => window.location.href = "/admin/koblinger/integrasjoner"} 
             />
             <ActionCard 
                title="Nytt Selskap" 
                desc="Opprett et nytt datterselskap i holding-strukturen."
                icon="🏢"
                onClick={() => alert("Opprett selskap wizard (kommer snart)")}
             />
             <ActionCard 
                title="Pixels & CAPI" 
                desc="Konfigurer universell sporing (Meta, Google, Snap) for alle dine flater."
                icon="🎯"
                onClick={() => window.location.href = "/admin/marked/tracking-konsoll"}
             />
          </div>

          <Card title="Ditt Økosystem" subtitle="Hierarkisk oversikt over dine selskaper og flater">
            <div className="p-2">
              {orgsQuery.data.orgs.map(org => {
                const orgFronts = frontsQuery.data.filter(f => f.organizationId === org.id || (!f.organizationId));
                const isExpanded = expandedOrgs[org.id] !== false;

                return (
                  <div key={org.id} className="mb-4 border border-slate-200 rounded-lg overflow-hidden bg-white shadow-sm">
                    <div 
                      className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between cursor-pointer hover:bg-slate-100 transition-colors"
                      onClick={() => toggleOrg(org.id)}
                    >
                      <div className="flex items-center gap-3">
                        <span className="text-2xl">🏢</span>
                        <div>
                          <h3 className="font-semibold text-slate-800 text-sm">{org.name}</h3>
                          <p className="text-xs text-slate-500 font-mono">Selskap / Org</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        {org.isActive ? <StatusPill tone="ok">Aktiv</StatusPill> : <StatusPill tone="neutral">Inaktiv</StatusPill>}
                        <svg className={`w-4 h-4 text-slate-400 transition-transform ${isExpanded ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
                      </div>
                    </div>

                    <AnimatePresence>
                      {isExpanded && (
                        <motion.div 
                          initial={{ height: 0 }}
                          animate={{ height: "auto" }}
                          exit={{ height: 0 }}
                          className="overflow-hidden"
                        >
                          <div className="p-5 pl-12 bg-white">
                            {orgFronts.length === 0 ? (
                              <p className="text-sm text-slate-500 italic">Ingen digitale flater koblet til dette selskapet enda.</p>
                            ) : (
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                {orgFronts.map(front => (
                                  <div key={front.id} className="border border-slate-200 rounded-lg p-4 hover:border-cyan-300 hover:shadow-md transition-all group cursor-pointer" onClick={() => window.dispatchEvent(new CustomEvent("matrixcore:open-front-wizard", { detail: { frontId: front.id } }))}>
                                    <div className="flex items-center justify-between mb-3">
                                      <div className="flex items-center gap-2">
                                        <span className="w-3 h-3 rounded-full shadow-inner" style={{ backgroundColor: front.primaryColor || '#94a3b8' }}></span>
                                        <span className="font-semibold text-sm text-slate-800 group-hover:text-cyan-700 transition-colors">{front.name}</span>
                                      </div>
                                      {front.isActive ? <StatusPill tone="ok">Live</StatusPill> : <StatusPill tone="neutral">Kladd</StatusPill>}
                                    </div>
                                    <div className="flex justify-between items-end mt-2">
                                      <div className="text-[11px] text-slate-500 font-mono bg-slate-50 px-2 py-1 rounded border border-slate-100">{front.domain || front.slug + '.matrixcore.app'}</div>
                                      <div className="text-[10px] uppercase tracking-wider text-cyan-700 font-bold bg-cyan-50 px-2 py-1 rounded">{front.defaultCheckoutType === 'standard' ? 'Native' : 'Headless'}</div>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>
          </Card>
        </div>
      )}
    </NerveShell>
  );
}

function ActionCard({ title, desc, icon, onClick }: { title: string; desc: string; icon: string; onClick: () => void }) {
  return (
    <div 
      onClick={onClick}
      className="bg-white border border-slate-200 rounded-xl p-5 cursor-pointer hover:border-cyan-300 hover:shadow-md transition-all group relative overflow-hidden"
    >
      <div className="absolute top-0 right-0 w-16 h-16 bg-gradient-to-br from-cyan-50 to-white rounded-bl-full opacity-50 group-hover:opacity-100 transition-opacity"></div>
      <div className="text-3xl mb-3 group-hover:scale-110 transition-transform origin-left relative z-10">{icon}</div>
      <h3 className="font-semibold text-slate-800 text-sm mb-2 relative z-10">{title}</h3>
      <p className="text-xs text-slate-500 leading-relaxed relative z-10">{desc}</p>
    </div>
  );
}
