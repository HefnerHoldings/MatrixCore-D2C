import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { Footer } from "./Footer";

describe("<Footer placeholder />", () => {
  afterEach(() => cleanup());
  it("matcher snapshot for placeholder-variant", () => {
    const { container } = render(<Footer variant="placeholder" />);
    expect(container.firstChild).toMatchSnapshot();
  });
});
