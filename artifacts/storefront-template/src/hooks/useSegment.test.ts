import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { detectSegment } from "./useSegment";

const ORIGINAL_HREF = window.location.href;

function setQuery(qs: string): void {
  window.history.replaceState(null, "", qs ? `/?${qs}` : "/");
}

describe("detectSegment", () => {
  beforeEach(() => {
    document.cookie = "mc_segment=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/";
    setQuery("");
  });
  afterEach(() => {
    document.cookie = "mc_segment=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/";
    window.history.replaceState(null, "", ORIGINAL_HREF);
  });

  it("returnerer anonymous som default", () => {
    expect(detectSegment()).toBe("anonymous");
  });

  it("leser cookien mc_segment=returning", () => {
    document.cookie = "mc_segment=returning; path=/";
    expect(detectSegment()).toBe("returning");
  });

  it("query-param overstyrer cookien", () => {
    document.cookie = "mc_segment=returning; path=/";
    setQuery("segment=subscriber");
    expect(detectSegment()).toBe("subscriber");
  });

  it("ignorerer ugyldige verdier", () => {
    setQuery("segment=tullball");
    expect(detectSegment()).toBe("anonymous");
  });
});
