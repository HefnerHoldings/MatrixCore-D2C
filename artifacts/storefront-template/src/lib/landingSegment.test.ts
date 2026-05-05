// Task #765 — Tester for selectBlockProps / resolveBlocksForSegment.
// Verifiserer at riktig variant velges per segment og at fallback til
// Standard (anonymous) skjer når segmentet ikke er konfigurert.

import { describe, it, expect } from "vitest";
import {
  selectBlockProps,
  resolveBlocksForSegment,
  type LandingPageBlock,
} from "./landingSegment";

const heroBlock: LandingPageBlock = {
  kind: "hero",
  props: { title: "Standard", cta: "Kjøp nå" },
  propsBySegment: {
    returning: { title: "Velkommen tilbake", cta: "Se nyheter" },
    subscriber: { title: "Abonnent-tilbud", cta: "Bytt opp" },
  },
};

describe("selectBlockProps", () => {
  it("returnerer Standard-props for anonymous-segment", () => {
    expect(selectBlockProps(heroBlock, "anonymous")).toEqual(heroBlock.props);
  });

  it("velger returning-variant når segmentet er returning", () => {
    expect(selectBlockProps(heroBlock, "returning")).toEqual({
      title: "Velkommen tilbake",
      cta: "Se nyheter",
    });
  });

  it("velger subscriber-variant når segmentet er subscriber", () => {
    expect(selectBlockProps(heroBlock, "subscriber")).toEqual({
      title: "Abonnent-tilbud",
      cta: "Bytt opp",
    });
  });

  it("faller tilbake til Standard når valgt segment ikke er konfigurert", () => {
    const onlyAnon: LandingPageBlock = { kind: "hero", props: { title: "X" } };
    expect(selectBlockProps(onlyAnon, "subscriber")).toEqual({ title: "X" });
    expect(selectBlockProps(onlyAnon, "returning")).toEqual({ title: "X" });
  });

  it("faller tilbake til Standard når propsBySegment har null-verdi", () => {
    const partial: LandingPageBlock = {
      kind: "hero",
      props: { title: "Standard" },
      propsBySegment: { returning: null, subscriber: undefined },
    };
    expect(selectBlockProps(partial, "returning")).toEqual({ title: "Standard" });
    expect(selectBlockProps(partial, "subscriber")).toEqual({ title: "Standard" });
  });
});

describe("resolveBlocksForSegment", () => {
  it("merker resolvedSegment som 'anonymous' ved fallback", () => {
    const onlyAnon: LandingPageBlock = { kind: "hero", props: { t: 1 } };
    const out = resolveBlocksForSegment([onlyAnon, heroBlock], "subscriber");
    expect(out[0].resolvedSegment).toBe("anonymous");
    expect(out[0].resolvedProps).toEqual({ t: 1 });
    expect(out[1].resolvedSegment).toBe("subscriber");
    expect(out[1].resolvedProps).toEqual({ title: "Abonnent-tilbud", cta: "Bytt opp" });
  });

  it("returnerer Standard for alle blokker når segment=anonymous", () => {
    const out = resolveBlocksForSegment([heroBlock], "anonymous");
    expect(out[0].resolvedSegment).toBe("anonymous");
    expect(out[0].resolvedProps).toEqual(heroBlock.props);
  });
});
