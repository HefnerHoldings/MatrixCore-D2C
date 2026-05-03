import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { CookieBanner } from "./CookieBanner";

describe("<CookieBanner placeholder />", () => {
  afterEach(() => cleanup());
  it("matcher snapshot for placeholder-variant", () => {
    const { container } = render(<CookieBanner variant="placeholder" />);
    expect(container.firstChild).toMatchSnapshot();
  });
});
