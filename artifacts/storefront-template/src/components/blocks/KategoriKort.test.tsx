import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { KategoriKort } from "./KategoriKort";

describe("<KategoriKort placeholder />", () => {
  afterEach(() => cleanup());
  it("matcher snapshot for placeholder-variant", () => {
    const { container } = render(<KategoriKort variant="placeholder" />);
    expect(container.firstChild).toMatchSnapshot();
  });
});
