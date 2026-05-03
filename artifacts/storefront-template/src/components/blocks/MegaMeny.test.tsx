import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { MegaMeny } from "./MegaMeny";

describe("<MegaMeny placeholder />", () => {
  afterEach(() => cleanup());
  it("matcher snapshot for placeholder-variant (desktop + mobil)", () => {
    const { container } = render(<MegaMeny variant="placeholder" />);
    expect(container.firstChild).toMatchSnapshot();
  });
});
