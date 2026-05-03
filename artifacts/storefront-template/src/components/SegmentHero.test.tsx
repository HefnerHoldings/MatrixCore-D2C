import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { SegmentHero, DEFAULT_HERO_VARIANTS } from "./SegmentHero";

describe("<SegmentHero />", () => {
  afterEach(() => {
    cleanup();
    document.cookie = "mc_segment=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/";
  });

  it("default = anonymous-variant når ingen cookie/query er satt", () => {
    render(<SegmentHero variants={DEFAULT_HERO_VARIANTS} />);
    expect(screen.getByTestId("hero-segment").getAttribute("data-segment")).toBe("anonymous");
    expect(screen.getByTestId("text-hero-title")).toHaveTextContent(DEFAULT_HERO_VARIANTS.anonymous.title);
  });

  it("velger returning-variant når forceSegment=returning", () => {
    render(<SegmentHero variants={DEFAULT_HERO_VARIANTS} forceSegment="returning" />);
    expect(screen.getByTestId("hero-segment").getAttribute("data-segment")).toBe("returning");
    expect(screen.getByTestId("text-hero-title")).toHaveTextContent(DEFAULT_HERO_VARIANTS.returning!.title);
  });

  it("velger subscriber-variant når forceSegment=subscriber", () => {
    render(<SegmentHero variants={DEFAULT_HERO_VARIANTS} forceSegment="subscriber" />);
    expect(screen.getByTestId("text-hero-title")).toHaveTextContent(DEFAULT_HERO_VARIANTS.subscriber!.title);
  });

  it("faller tilbake til anonymous-variant når valgt segment ikke er konfigurert", () => {
    render(
      <SegmentHero
        variants={{ anonymous: DEFAULT_HERO_VARIANTS.anonymous }}
        forceSegment="subscriber"
      />,
    );
    expect(screen.getByTestId("text-hero-title")).toHaveTextContent(DEFAULT_HERO_VARIANTS.anonymous.title);
  });
});
