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

export default function PreviewIndex() {
  const entries = discoverEntries();
  const groups = groupBy(entries);
  const blockNames = Object.keys(groups);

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
      <header style={{ marginBottom: 24 }}>
        <h1 style={{ margin: 0 }}>Blokk-skall</h1>
        <p style={{ color: "#475569", marginTop: 4 }}>
          {entries.length} preview-ruter fordelt på {blockNames.length} blokker.
          Klikk en variant for å åpne den i full størrelse.
        </p>
      </header>
      <div style={{ display: "grid", gap: 32 }}>
        {blockNames.map((block) => (
          <section key={block} data-testid={`preview-group-${block}`}>
            <h2 style={{ marginBottom: 12, fontSize: 18 }}>{block}</h2>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))",
                gap: 16,
              }}
            >
              {groups[block].map((entry) => {
                const url = `${basePath()}/preview/${entry.path}`;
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
                        height: 220,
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
              })}
            </div>
          </section>
        ))}
      </div>
    </main>
  );
}
