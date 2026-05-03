import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { FAQTrekkspill } from "./FAQTrekkspill";

describe("<FAQTrekkspill placeholder />", () => {
  afterEach(() => cleanup());
  it("matcher snapshot for placeholder-variant", () => {
    const { container } = render(<FAQTrekkspill variant="placeholder" />);
    expect(container.firstChild).toMatchSnapshot();
  });
});
