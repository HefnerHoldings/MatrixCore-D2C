// Task #2294 — Selskap/Brand-pickere i NerveShell-headeren.
//
// Bevisst minimal komponent: én knapp pr. picker, dropdown med liste, POST
// til /api/admin/me/active-{org,brand} ved valg, query-invalidering så
// resten av admin-UI re-fetcher med nytt scope.
//
// Plasseres til høyre for workspace-switcher (front-velgeren). Når en
// bruker har bare én org og ett brand vises pickerne som static badges
// i stedet for dropdowns.
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

interface Org { id: string; slug: string; name: string; isActive: boolean }
interface Brand { id: string; slug: string; name: string; organizationId: string; isActive: boolean }
interface TenantContext {
  tenant: { id: string; name: string; slug: string } | null;
  organization: { id: string; name: string; slug: string } | null;
  brand: { id: string; name: string; slug: string } | null;
  roles: string[];
  hasImplicitCrossOrg: boolean;
  crossOrgPermissions: string[];
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { credentials: "include" });
  if (!res.ok) throw new Error(`${url} → ${res.status}`);
  return res.json();
}

export function OrgBrandPicker() {
  const queryClient = useQueryClient();
  const ctxQuery = useQuery({
    queryKey: ["admin", "tenant-context"],
    queryFn: () => fetchJson<{ tenantContext: TenantContext | null }>("/api/admin/me/tenant-context"),
    staleTime: 30_000,
  });
  const orgsQuery = useQuery({
    queryKey: ["admin", "me", "orgs"],
    queryFn: () => fetchJson<{ orgs: Org[]; activeOrgId: string | null }>("/api/admin/me/orgs"),
    staleTime: 60_000,
  });
  const brandsQuery = useQuery({
    queryKey: ["admin", "me", "brands", ctxQuery.data?.tenantContext?.organization?.id ?? null],
    queryFn: () => fetchJson<{ brands: Brand[]; activeBrandId: string | null }>("/api/admin/me/brands"),
    staleTime: 60_000,
    enabled: !!ctxQuery.data?.tenantContext?.organization?.id,
  });

  const [openOrg, setOpenOrg] = useState(false);
  const [openBrand, setOpenBrand] = useState(false);
  const orgRef = useRef<HTMLDivElement>(null);
  const brandRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (orgRef.current && !orgRef.current.contains(e.target as Node)) setOpenOrg(false);
      if (brandRef.current && !brandRef.current.contains(e.target as Node)) setOpenBrand(false);
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  const ctx = ctxQuery.data?.tenantContext ?? null;
  if (!ctx) return null;

  async function setActiveOrg(organizationId: string) {
    setOpenOrg(false);
    const res = await fetch("/api/admin/me/active-org", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ organizationId }),
    });
    if (res.ok) queryClient.invalidateQueries();
  }

  async function setActiveBrand(brandId: string | null) {
    setOpenBrand(false);
    const res = await fetch("/api/admin/me/active-brand", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ brandId }),
    });
    if (res.ok) queryClient.invalidateQueries();
  }

  const orgs = orgsQuery.data?.orgs ?? [];
  const brandsList = brandsQuery.data?.brands ?? [];

  return (
    <div className="flex items-center gap-2" data-testid="org-brand-picker">
      {/* Selskap */}
      <div className="relative" ref={orgRef}>
        <button
          type="button"
          onClick={() => orgs.length > 1 && setOpenOrg((v) => !v)}
          disabled={orgs.length <= 1}
          className="flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] text-zinc-300 hover:text-white hover:bg-white/[0.05] disabled:cursor-default disabled:hover:bg-transparent"
          style={{ boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.06)" }}
          data-testid="button-active-org"
          aria-haspopup={orgs.length > 1 ? "menu" : undefined}
        >
          <span className="text-[9px] font-mono tracking-[0.18em] text-zinc-500 uppercase">Selskap</span>
          <span className="text-zinc-100">{ctx.organization?.name ?? "—"}</span>
          {orgs.length > 1 && <span className="text-zinc-500 text-[9px]">▾</span>}
        </button>
        {openOrg && (
          <div className="absolute right-0 top-[calc(100%+4px)] min-w-[200px] rounded-md z-50 py-1"
            style={{ background: "#0e0e13", boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.08), 0 12px 30px -8px rgba(0,0,0,0.7)" }}
            role="menu"
            data-testid="menu-active-org">
            {orgs.map((o) => {
              const active = o.id === ctx.organization?.id;
              return (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => setActiveOrg(o.id)}
                  className={`block w-full text-left px-3 py-1.5 text-[11px] hover:bg-white/[0.06] ${active ? "text-white" : "text-zinc-300"}`}
                  data-testid={`option-org-${o.slug}`}
                >
                  {o.name}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Brand */}
      <div className="relative" ref={brandRef}>
        <button
          type="button"
          onClick={() => brandsList.length > 0 && setOpenBrand((v) => !v)}
          disabled={brandsList.length === 0}
          className="flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] text-zinc-300 hover:text-white hover:bg-white/[0.05] disabled:cursor-default disabled:hover:bg-transparent"
          style={{ boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.06)" }}
          data-testid="button-active-brand"
          aria-haspopup="menu"
        >
          <span className="text-[9px] font-mono tracking-[0.18em] text-zinc-500 uppercase">Brand</span>
          <span className="text-zinc-100">{ctx.brand?.name ?? "Alle"}</span>
          {brandsList.length > 0 && <span className="text-zinc-500 text-[9px]">▾</span>}
        </button>
        {openBrand && brandsList.length > 0 && (
          <div className="absolute right-0 top-[calc(100%+4px)] min-w-[200px] rounded-md z-50 py-1"
            style={{ background: "#0e0e13", boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.08), 0 12px 30px -8px rgba(0,0,0,0.7)" }}
            role="menu"
            data-testid="menu-active-brand">
            <button
              type="button"
              onClick={() => setActiveBrand(null)}
              className={`block w-full text-left px-3 py-1.5 text-[11px] hover:bg-white/[0.06] ${!ctx.brand ? "text-white" : "text-zinc-300"}`}
              data-testid="option-brand-all"
            >
              Alle brands
            </button>
            <div className="border-t border-white/5 my-1" />
            {brandsList.map((b) => {
              const active = b.id === ctx.brand?.id;
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setActiveBrand(b.id)}
                  className={`block w-full text-left px-3 py-1.5 text-[11px] hover:bg-white/[0.06] ${active ? "text-white" : "text-zinc-300"}`}
                  data-testid={`option-brand-${b.slug}`}
                >
                  {b.name}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
