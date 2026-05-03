import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { LojalitetsWidget } from "./LojalitetsWidget";

describe("<LojalitetsWidget placeholder />", () => {
  afterEach(() => cleanup());
  it("matcher snapshot for placeholder-variant", () => {
    const { container } = render(<LojalitetsWidget variant="placeholder" />);
    expect(container.firstChild).toMatchSnapshot();
  });
});
