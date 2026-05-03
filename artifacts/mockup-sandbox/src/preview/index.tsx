import { useDemoFlag, buildDemoToggleHref } from "@/hooks/useDemoFlag";

const PREVIEW_MODULES = import.meta.glob("./**/*.tsx", { eager: false });

interface PreviewEntry {
  block: string;
  variant: string;
  path: string; // f.eks. "hero/video"
}

function discoverEntries(): PreviewEntry[] {
  const entries: PreviewEntry[] = [];
  for (const key of Object.keys(PREVIEW_MODULES)) {
    if (key === "./index.tsx") continue;
    const rel = key.replace(/^\.\//, "").replace(/\.tsx$/, "");
    const parts = rel.split("/");
    // Hopp over hjelpefiler (filer/mapper som starter med "_").
    if (parts.some((p) => p.startsWith("_"))) continue;
    const block = parts.length > 1 ? parts[0] : parts[0];
    const variant = parts.length > 1 ? parts.slice(1).join("/") : "placeholder";
    entries.push({ block, variant, path: rel });
  }
  entries.sort(
    (a, b) =>
      a.block.localeCompare(b.block, "nb") ||
      a.variant.localeCompare(b.variant, "nb"),
  );
  return entries;
}

function groupBy(entries: PreviewEntry[]): Record<string, PreviewEntry[]> {
  const out: Record<string, PreviewEntry[]> = {};
  for (const e of entries) {
    (out[e.block] ??= []).push(e);
  }
  return out;
}

function basePath(): string {
  return import.meta.env.BASE_URL.replace(/\/$/, "");
}

interface TopSection {
  id: string;
  tittel: string;
  beskrivelse: string;
  entries: PreviewEntry[];
}

const SIDE_BLOCK = "sider";

function renderEntryCard(
  entry: PreviewEntry,
  iframeHeight: number,
  demoSuffix: string,
) {
  const url = `${basePath()}/preview/${entry.path}${demoSuffix}`;
  return (
    <a
      key={entry.path}
      href={url}
      data-testid={`preview-link-${entry.block}-${entry.variant}`}
      style={{
        display: "block",
        background: "#fff",
        border: "1px solid #e2e8f0",
        borderRadius: 8,
        overflow: "hidden",
        textDecoration: "none",
        color: "inherit",
        boxShadow: "0 1px 2px rgba(15,23,42,0.05)",
      }}
    >
      <iframe
        src={url}
        title={`${entry.block} / ${entry.variant}`}
        style={{
          display: "block",
          width: "100%",
          height: iframeHeight,
          border: 0,
          background: "#f8fafc",
        }}
      />
      <div style={{ padding: "8px 12px", fontSize: 13 }}>
        <strong>{entry.variant}</strong>
        <div style={{ color: "#64748b", fontSize: 11 }}>
          /preview/{entry.path}
        </div>
      </div>
    </a>
  );
}

export default function PreviewIndex() {
  const entries = discoverEntries();
  const demo = useDemoFlag();
  const demoSuffix = demo ? "?demo=1" : "";
  const sideEntries = entries.filter((e) => e.block === SIDE_BLOCK);
  const blokkEntries = entries.filter((e) => e.block !== SIDE_BLOCK);
  const blokkGroups = groupBy(blokkEntries);
  const blokkNames = Object.keys(blokkGroups);

  const topSections: TopSection[] = [];
  if (sideEntries.length > 0) {
    topSections.push({
      id: "sider",
      tittel: "Sider",
      beskrivelse: `${sideEntries.length} sammensatte side-skall som setter blokkene sammen til hele forhåndsvisninger.`,
      entries: sideEntries,
    });
  }
  topSections.push({
    id: "blokker",
    tittel: "Blokker",
    beskrivelse: `${blokkEntries.length} preview-ruter fordelt på ${blokkNames.length} blokker.`,
    entries: blokkEntries,
  });

  return (
    <main
      data-testid="preview-index"
      style={{
        fontFamily: "system-ui, sans-serif",
        padding: "2rem",
        background: "#f1f5f9",
        minHeight: "100vh",
        color: "#0f172a",
      }}
    >
      <header
        style={{
          marginBottom: 24,
          display: "flex",
          alignItems: "flex-start",
          justifyContent: "space-between",
          gap: 16,
        }}
      >
        <div>
          <h1 style={{ margin: 0 }}>Forhåndsvisninger</h1>
          <p style={{ color: "#475569", marginTop: 4 }}>
            Sider setter blokkene sammen til hele forhåndsvisninger. Blokker viser
            hver enkelt blokk i isolasjon. Klikk en variant for å åpne den i full
            størrelse.
          </p>
        </div>
        <a
          data-testid="toggle-demo"
          href={buildDemoToggleHref(!demo)}
          style={{
            display: "inline-block",
            padding: "8px 14px",
            borderRadius: 999,
            background: demo ? "#16a34a" : "#0f172a",
            color: "#f8fafc",
            textDecoration: "none",
            fontSize: 13,
            fontWeight: 500,
            whiteSpace: "nowrap",
          }}
        >
          {demo ? "Demo-data: PÅ — slå av" : "Demo-data: AV — slå på"}
        </a>
      </header>
      <div style={{ display: "grid", gap: 40 }}>
        {topSections.map((section) => (
          <section
            key={section.id}
            data-testid={`preview-section-${section.id}`}
          >
            <h2 style={{ margin: 0, fontSize: 22 }}>{section.tittel}</h2>
            <p style={{ color: "#475569", marginTop: 4, marginBottom: 16 }}>
              {section.beskrivelse}
            </p>
            {section.id === "sider" ? (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns:
                    "repeat(auto-fill, minmax(320px, 1fr))",
                  gap: 16,
                }}
              >
                {section.entries.map((entry) =>
                  renderEntryCard(entry, 320, demoSuffix),
                )}
              </div>
            ) : (
              <div style={{ display: "grid", gap: 32 }}>
                {blokkNames.map((block) => (
                  <div key={block} data-testid={`preview-group-${block}`}>
                    <h3 style={{ marginBottom: 12, fontSize: 16 }}>{block}</h3>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns:
                          "repeat(auto-fill, minmax(260px, 1fr))",
                        gap: 16,
                      }}
                    >
                      {blokkGroups[block].map((entry) =>
                        renderEntryCard(entry, 220, demoSuffix),
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        ))}
      </div>
    </main>
  );
}
