import { PlaceholderShell, PlaceholderField, PlaceholderGrid } from "./_placeholder";

export interface KategoriKortProps {
  variant?: "placeholder" | "data";
  demoData?: boolean;
}

export function KategoriKort({ variant = "placeholder", demoData = false }: KategoriKortProps = {}) {
  const demo = demoData || variant === "data";
  return (
    <PlaceholderShell blockName="KategoriKort" minHeight={200} demo={demo}>
      <PlaceholderGrid columns={3}>
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} style={{ display: "grid", gap: 6 }}>
            <PlaceholderField
              label={`kategori.${i + 1}.image`}
              kind="image"
              minHeight={100}
              demo={demo}
            />
            <PlaceholderField label={`kategori.${i + 1}.navn`} kind="text" demo={demo} />
          </div>
        ))}
      </PlaceholderGrid>
    </PlaceholderShell>
  );
}
