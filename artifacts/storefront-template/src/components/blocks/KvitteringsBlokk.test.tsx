import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { KvitteringsBlokk } from "./KvitteringsBlokk";

describe("<KvitteringsBlokk placeholder />", () => {
  afterEach(() => cleanup());
  it("matcher snapshot for placeholder-variant", () => {
    const { container } = render(<KvitteringsBlokk variant="placeholder" />);
    expect(container.firstChild).toMatchSnapshot();
  });
});
