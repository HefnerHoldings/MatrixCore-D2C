// Task #622 / #1051 — Felles stjerne-visning for produkter. Brukes både
// på produkt-detaljsiden og i kort-visningene på kategori- og hjem-
// sidene, slik at samme glyfer, ARIA-label og test-id (`stars-product`)
// gjelder over alt. Vi runder snittet til nærmeste halve stjerne
// (★ / ◐ / ☆) og lar den lesbare ARIA-label-en gi skjermlesere
// "4.3 av 5 stjerner basert på 12 anmeldelser" i stedet for fem like
// glyfer.
export function ProductStars({
  average,
  count,
  size = "md",
}: {
  average: number;
  count: number;
  size?: "sm" | "md";
}) {
  const rounded = Math.round(average * 2) / 2;
  const glyphs: string[] = [];
  for (let i = 1; i <= 5; i++) {
    if (rounded >= i) glyphs.push("★");
    else if (rounded >= i - 0.5) glyphs.push("◐");
    else glyphs.push("☆");
  }
  const fontSize = size === "sm" ? 12 : 14;
  return (
    <p
      data-testid="stars-product"
      aria-label={`${average.toFixed(1)} av 5 stjerner basert på ${count} anmeldelser`}
      style={{ margin: "4px 0", fontSize }}
    >
      <span aria-hidden="true" style={{ color: "#f59e0b", letterSpacing: 2 }}>{glyphs.join("")}</span>{" "}
      <span data-testid="text-product-rating">{average.toFixed(1)}</span>
      {" "}
      <span data-testid="text-product-rating-count" style={{ color: "#666" }}>({count})</span>
    </p>
  );
}
