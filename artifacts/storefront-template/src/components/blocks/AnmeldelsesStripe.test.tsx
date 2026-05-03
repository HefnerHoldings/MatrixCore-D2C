import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { AnmeldelsesStripe } from "./AnmeldelsesStripe";

describe("<AnmeldelsesStripe placeholder />", () => {
  afterEach(() => cleanup());
  it("matcher snapshot for placeholder-variant", () => {
    const { container } = render(<AnmeldelsesStripe variant="placeholder" />);
    expect(container.firstChild).toMatchSnapshot();
  });
});
