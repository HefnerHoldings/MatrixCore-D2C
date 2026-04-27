import { Suspense, lazy, useMemo, type ComponentType } from "react";
import { useRoute, Link } from "wouter";
import {
  NerveHubSelectProvider,
  NerveNavSelectProvider,
  NervePaletteSelectProvider,
} from "@admin-nerve/_shell";
import { AdminAuthGate } from "./AdminAuthGate";
import AdminSegmentOverlayHost from "./AdminSegmentOverlayHost";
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

const FULLSCREEN_MOCKUPS_WITH_OWN_CLOSE = new Set(["KvitteringMal", "FakturaPdfMal"]);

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

  const hideBackFloater = FULLSCREEN_MOCKUPS_WITH_OWN_CLOSE.has(name);

  return (
    <div className="admin-nerve-scope relative h-screen w-screen overflow-y-auto bg-[#0B1220]" data-testid="admin-page-shell">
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
              <AdminSegmentOverlayHost />
            </NervePaletteSelectProvider>
          </NerveHubSelectProvider>
        </NerveNavSelectProvider>
      </Suspense>
      {!hideBackFloater && (
        <Link
          href="/admin"
          className="fixed bottom-4 right-4 z-[60] flex items-center gap-2 rounded border border-slate-600 bg-[#0E1626]/95 px-3 py-1.5 text-[11px] font-mono uppercase tracking-[0.16em] text-slate-200 shadow-lg backdrop-blur hover:bg-slate-800"
          data-testid="link-back-admin"
          title={`Tilbake til admin · ${name}`}
        >
          <span>↶</span>
          <span>tilbake</span>
        </Link>
      )}
    </div>
  );
}
