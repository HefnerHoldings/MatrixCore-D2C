import { Suspense, lazy, useMemo, type ComponentType } from "react";
import { useRoute, Link } from "wouter";
import {
  NerveHubSelectProvider,
  NerveNavSelectProvider,
  NervePaletteSelectProvider,
} from "@admin-nerve/_shell";
import { AdminAuthGate } from "./AdminAuthGate";
import {
  useAdminHubStripSelect,
  useAdminNavSelect,
  useAdminPaletteSelect,
} from "./navBridge";

type ModuleLoader = () => Promise<{ default: ComponentType<unknown> }>;

const modules = import.meta.glob<{ default: ComponentType<unknown> }>(
  "../../../../artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/*.tsx",
);

function pathFor(name: string): string {
  return `../../../../artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/${name}.tsx`;
}

function isLoader(value: unknown): value is ModuleLoader {
  return typeof value === "function";
}

function isAllowedComponentName(name: string): boolean {
  return /^[A-Za-z][A-Za-z0-9]*$/.test(name) && !name.startsWith("_");
}

export default function AdminPage() {
  return (
    <AdminAuthGate>
      <AdminPageBody />
    </AdminAuthGate>
  );
}

function AdminPageBody() {
  const [, params] = useRoute<{ component: string }>("/admin/p/:component");
  const name = params?.component ?? "";
  const handleNavSelect = useAdminNavSelect();
  const handleHubSelect = useAdminHubStripSelect();
  const handlePaletteSelect = useAdminPaletteSelect();

  const Component = useMemo(() => {
    if (!name || !isAllowedComponentName(name)) return null;
    const loader = modules[pathFor(name)];
    if (!isLoader(loader)) return null;
    return lazy(async () => {
      const mod = await loader();
      if (typeof mod.default !== "function") {
        throw new Error(`«${name}» har ingen default-eksport.`);
      }
      return mod;
    });
  }, [name]);

  if (!Component) {
    return (
      <div
        className="flex h-screen w-screen items-center justify-center bg-[#0B1220] text-slate-300"
        data-testid="admin-page-not-found"
      >
        <div className="max-w-md rounded border border-slate-800 bg-[#0E1626] p-6 text-center">
          <p className="text-[11px] uppercase tracking-[0.18em] text-slate-500">
            ! ikke funnet
          </p>
          <p className="mt-3 text-sm">Fant ikke komponenten «{name}».</p>
          <Link
            href="/admin"
            className="mt-4 inline-block rounded border border-slate-700 px-3 py-1.5 text-[12px] text-slate-200 hover:bg-slate-800"
            data-testid="link-back-admin"
          >
            ↶ tilbake til admin
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen w-screen flex-col bg-[#0B1220]" data-testid="admin-page-shell">
      <div className="sticky top-0 z-50 flex shrink-0 items-center gap-3 border-b border-slate-800 bg-[#0E1626] px-4 py-2 text-[12px] text-slate-300">
        <Link
          href="/admin"
          className="rounded border border-slate-700 px-2 py-1 hover:bg-slate-800"
          data-testid="link-back-admin"
        >
          ↶ tilbake
        </Link>
        <span className="text-slate-600">/</span>
        <span className="text-slate-500 uppercase tracking-[0.14em] text-[10px]">admin</span>
        <span className="text-slate-600">/</span>
        <span data-testid={`text-component-name`}>{name}</span>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <Suspense
          fallback={
            <div
              className="flex h-full items-center justify-center text-sm text-slate-400"
              data-testid="admin-page-loading"
            >
              <span className="animate-pulse">◐ laster …</span>
            </div>
          }
        >
          <NerveNavSelectProvider value={handleNavSelect}>
            <NerveHubSelectProvider value={handleHubSelect}>
              <NervePaletteSelectProvider value={handlePaletteSelect}>
                <Component />
              </NervePaletteSelectProvider>
            </NerveHubSelectProvider>
          </NerveNavSelectProvider>
        </Suspense>
      </div>
    </div>
  );
}
