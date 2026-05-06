// Task #1511 — Verifiser at applySegmentToPage plukker riktig variant
// per kunde-segment og faller tilbake til base-`content` når variant
// mangler eller er tom. Helperen er pur (ingen DB), så vi kan teste den
// uten oppsett.
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import type { CampaignPageSection } from "@shared/schema";
import { applySegmentToPage } from "./campaign-pages";

interface PageFixture {
  id: string;
  slug: string;
  sections: CampaignPageSection[];
}

const basePage: PageFixture = {
  id: "p1",
  slug: "vinter",
  sections: [
    {
      id: "block-hero",
      type: "hero",
      order: 0,
      content: { title: "Standard tittel", subtitle: "Standard sub", cta: "Kjøp" },
      contentBySegment: {
        returning: { title: "Velkommen tilbake" },
        subscriber: { title: "Takk for at du abonnerer", cta: "Administrer" },
      },
    },
    {
      id: "block-usp",
      type: "usp",
      order: 1,
      content: { headline: "Hvorfor oss" },
    },
  ],
};

describe("applySegmentToPage", () => {
  it("returnerer base-content for anonymous", () => {
    const out = applySegmentToPage(basePage, "anonymous");
    assert.equal(out._resolvedSegment, "anonymous");
    assert.deepEqual(out.sections[0].content, { title: "Standard tittel", subtitle: "Standard sub", cta: "Kjøp" });
    assert.equal(out.sections[0].contentBySegment, undefined);
  });

  it("merger returning-variant over base og beholder uoppgitte felter", () => {
    const out = applySegmentToPage(basePage, "returning");
    assert.equal(out._resolvedSegment, "returning");
    assert.deepEqual(out.sections[0].content, {
      title: "Velkommen tilbake",
      subtitle: "Standard sub",
      cta: "Kjøp",
    });
  });

  it("bruker subscriber-variant der den finnes", () => {
    const out = applySegmentToPage(basePage, "subscriber");
    assert.deepEqual(out.sections[0].content, {
      title: "Takk for at du abonnerer",
      subtitle: "Standard sub",
      cta: "Administrer",
    });
  });

  it("faller tilbake til base når seksjonen ikke har contentBySegment", () => {
    const out = applySegmentToPage(basePage, "subscriber");
    assert.deepEqual(out.sections[1].content, { headline: "Hvorfor oss" });
  });

  it("strippes contentBySegment fra responsen", () => {
    const out = applySegmentToPage(basePage, "returning");
    for (const s of out.sections) {
      assert.equal(s.contentBySegment, undefined);
    }
  });
});
