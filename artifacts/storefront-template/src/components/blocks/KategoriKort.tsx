import { PlaceholderShell, PlaceholderField, PlaceholderGrid } from "./_placeholder";

export interface KategoriKortProps {
  variant?: "placeholder";
}

export function KategoriKort(_props: KategoriKortProps = {}) {
  return (
    <PlaceholderShell blockName="KategoriKort" minHeight={200}>
      <PlaceholderGrid columns={3}>
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} style={{ display: "grid", gap: 6 }}>
            <PlaceholderField label={`kategori.${i + 1}.image`} kind="image" minHeight={100} />
            <PlaceholderField label={`kategori.${i + 1}.navn`} kind="text" />
          </div>
        ))}
      </PlaceholderGrid>
    </PlaceholderShell>
  );
}
