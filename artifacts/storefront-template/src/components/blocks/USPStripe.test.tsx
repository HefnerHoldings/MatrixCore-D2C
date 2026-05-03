import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { USPStripe } from "./USPStripe";

describe("<USPStripe placeholder />", () => {
  afterEach(() => cleanup());
  it("matcher snapshot for placeholder-variant", () => {
    const { container } = render(<USPStripe variant="placeholder" />);
    expect(container.firstChild).toMatchSnapshot();
  });
});
