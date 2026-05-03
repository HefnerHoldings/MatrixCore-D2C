import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { ExitIntentOverlay } from "./ExitIntentOverlay";

describe("<ExitIntentOverlay placeholder />", () => {
  afterEach(() => cleanup());
  it("matcher snapshot for placeholder-variant", () => {
    const { container } = render(<ExitIntentOverlay variant="placeholder" />);
    expect(container.firstChild).toMatchSnapshot();
  });
});
