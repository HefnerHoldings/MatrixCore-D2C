import { useEffect, useState, type ComponentType } from "react";

import { modules as discoveredModules } from "./.generated/mockup-components";
import PreviewIndex from "./preview/index";

type ModuleMap = Record<string, () => Promise<Record<string, unknown>>>;

const PREVIEW_ROUTE_MODULES = import.meta.glob("./preview/**/*.tsx");

function _resolveComponent(
  mod: Record<string, unknown>,
  name: string,
): ComponentType | undefined {
  const fns = Object.values(mod).filter(
    (v) => typeof v === "function",
  ) as ComponentType[];
  return (
    (mod.default as ComponentType) ||
    (mod.Preview as ComponentType) ||
    (mod[name] as ComponentType) ||
    fns[fns.length - 1]
  );
}

function PreviewRenderer({
  componentPath,
  modules,
  modulePrefix,
  modulePathBuilder,
}: {
  componentPath: string;
  modules: ModuleMap;
  modulePrefix?: string;
  modulePathBuilder?: (path: string) => string;
}) {
  const [Component, setComponent] = useState<ComponentType | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    setComponent(null);
    setError(null);

    async function loadComponent(): Promise<void> {
      const key = modulePathBuilder
        ? modulePathBuilder(componentPath)
        : `${modulePrefix ?? "./components/mockups/"}${componentPath}.tsx`;
      const loader = modules[key];
      if (!loader) {
        setError(`No component found at ${componentPath}.tsx`);
        return;
      }

      try {
        const mod = await loader();
        if (cancelled) {
          return;
        }
        const name = componentPath.split("/").pop()!;
        const comp = _resolveComponent(mod, name);
        if (!comp) {
          setError(
            `No exported React component found in ${componentPath}.tsx\n\nMake sure the file has at least one exported function component.`,
          );
          return;
        }
        setComponent(() => comp);
      } catch (e) {
        if (cancelled) {
          return;
        }

        const message = e instanceof Error ? e.message : String(e);
        setError(`Failed to load preview.\n${message}`);
      }
    }

    void loadComponent();

    return () => {
      cancelled = true;
    };
  }, [componentPath, modules, modulePrefix, modulePathBuilder]);

  if (error) {
    return (
      <pre style={{ color: "red", padding: "2rem", fontFamily: "system-ui" }}>
        {error}
      </pre>
    );
  }

  if (!Component) return null;

  return <Component />;
}

function getBasePath(): string {
  return import.meta.env.BASE_URL.replace(/\/$/, "");
}

function getPreviewExamplePath(): string {
  const basePath = getBasePath();
  return `${basePath}/preview/ComponentName`;
}

function Gallery() {
  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center p-8">
      <div className="text-center max-w-md">
        <h1 className="text-2xl font-semibold text-gray-900 mb-3">
          Component Preview Server
        </h1>
        <p className="text-gray-500 mb-4">
          This server renders individual components for the workspace canvas.
        </p>
        <p className="text-sm text-gray-400">
          Access component previews at{" "}
          <code className="bg-gray-100 px-1.5 py-0.5 rounded text-gray-600">
            {getPreviewExamplePath()}
          </code>
        </p>
      </div>
    </div>
  );
}

function getLocalPath(): string {
  const basePath = getBasePath();
  const { pathname } = window.location;
  return basePath && pathname.startsWith(basePath)
    ? pathname.slice(basePath.length) || "/"
    : pathname;
}

function getPreviewPath(): string | null {
  const local = getLocalPath();
  const match = local.match(/^\/preview\/(.+)$/);
  if (!match) return null;
  // Strip eventual trailing slash; index-ruten håndteres separat.
  return match[1].replace(/\/$/, "");
}

function isPreviewIndex(): boolean {
  const local = getLocalPath();
  return local === "/preview" || local === "/preview/";
}

function previewFileExists(path: string): boolean {
  return (
    `./preview/${path}.tsx` in PREVIEW_ROUTE_MODULES ||
    `./preview/${path}/index.tsx` in PREVIEW_ROUTE_MODULES
  );
}

function App() {
  if (isPreviewIndex()) {
    return <PreviewIndex />;
  }

  const previewPath = getPreviewPath();
  if (previewPath) {
    if (previewFileExists(previewPath)) {
      return (
        <PreviewRenderer
          componentPath={previewPath}
          modules={PREVIEW_ROUTE_MODULES}
          modulePathBuilder={(p) => {
            const direct = `./preview/${p}.tsx`;
            return direct in PREVIEW_ROUTE_MODULES ? direct : `./preview/${p}/index.tsx`;
          }}
        />
      );
    }
    return (
      <PreviewRenderer
        componentPath={previewPath}
        modules={discoveredModules}
      />
    );
  }

  return <Gallery />;
}

export default App;
