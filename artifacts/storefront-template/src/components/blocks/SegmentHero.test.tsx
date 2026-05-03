import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { SegmentHero } from "./SegmentHero";

describe("<SegmentHero placeholder />", () => {
  afterEach(() => cleanup());
  it("matcher snapshot for placeholder-variant", () => {
    const { container } = render(<SegmentHero variant="placeholder" />);
    expect(container.firstChild).toMatchSnapshot();
  });
});
