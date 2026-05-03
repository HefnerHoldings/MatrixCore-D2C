import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { BundleBlokk } from "./BundleBlokk";

describe("<BundleBlokk placeholder />", () => {
  afterEach(() => cleanup());
  it("matcher snapshot for placeholder-variant", () => {
    const { container } = render(<BundleBlokk variant="placeholder" />);
    expect(container.firstChild).toMatchSnapshot();
  });
});
