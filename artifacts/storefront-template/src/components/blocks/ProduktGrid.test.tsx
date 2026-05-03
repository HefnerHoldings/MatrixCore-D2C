import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { ProduktGrid } from "./ProduktGrid";

describe("<ProduktGrid placeholder />", () => {
  afterEach(() => cleanup());
  it("matcher snapshot for placeholder-variant", () => {
    const { container } = render(<ProduktGrid variant="placeholder" />);
    expect(container.firstChild).toMatchSnapshot();
  });
});
