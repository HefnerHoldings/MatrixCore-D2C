import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { BundleBlock, type BundleViewModel } from "./BundleBlock";

const sampleBundle: BundleViewModel = {
  id: "b1",
  bundleSku: "DUO",
  name: "Bronze Glow Duo",
  description: "Mousse + drops",
  bundlePriceMinor: 49900,
  components: [
    { componentSku: "STM", quantity: 1, name: "Mousse", unitPriceMinor: 29900 },
    { componentSku: "BGD", quantity: 1, name: "Drops",  unitPriceMinor: 24900 },
  ],
};

describe("<BundleBlock />", () => {
  afterEach(() => cleanup());

  it("rendrer ingenting når listen er tom og hideWhenEmpty=true (default)", () => {
    const { container } = render(<BundleBlock bundles={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("viser tom-melding når hideWhenEmpty=false", () => {
    render(<BundleBlock bundles={[]} hideWhenEmpty={false} />);
    expect(screen.getByTestId("block-bundles-empty")).toBeInTheDocument();
  });

  it("viser bundle-kort med pris, komponenter og rabatt-prosent", () => {
    render(<BundleBlock bundles={[sampleBundle]} />);
    expect(screen.getByTestId("bundle-card-DUO")).toBeInTheDocument();
    expect(screen.getByTestId("text-bundle-name-DUO")).toHaveTextContent("Bronze Glow Duo");
    expect(screen.getByTestId("text-bundle-price-DUO")).toHaveTextContent("499.00 NOK");
    // 54.800 → 49.900 ≈ 9% rabatt
    expect(screen.getByTestId("text-bundle-discount-DUO")).toHaveTextContent("Spar 9%");
    expect(screen.getByTestId("text-bundle-component-DUO-0")).toHaveTextContent("Mousse × 1");
  });

  it("trigger onAddBundle ved klikk", () => {
    const onAdd = vi.fn();
    render(<BundleBlock bundles={[sampleBundle]} onAddBundle={onAdd} />);
    fireEvent.click(screen.getByTestId("button-add-bundle-DUO"));
    expect(onAdd).toHaveBeenCalledWith(sampleBundle);
  });

  it("skjuler rabatt-rad når bundlePriceMinor ≥ sum av komponenter", () => {
    render(<BundleBlock bundles={[{ ...sampleBundle, bundlePriceMinor: 60000 }]} />);
    expect(screen.queryByTestId("text-bundle-discount-DUO")).not.toBeInTheDocument();
  });
});
