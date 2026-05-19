// Task #1664 — Verifiser at Betalinger-wrapperens `tabFromPath` velger
// riktig fane også når URL-en har query-string eller hash. Code-review
// fanget en regresjon der `pathname.endsWith(...)` failet for f.eks.
// `/admin/koblinger/vipps?front=abc` (havnet på Stripe-fanen istedet).
import { describe, it, expect } from "vitest";
import { tabFromPath } from "../koblinger/Betalinger";

describe("Betalinger.tabFromPath", () => {
  it("velger Stripe-fanen for /admin/koblinger/betalinger og /stripe", () => {
    expect(tabFromPath("/admin/koblinger/betalinger")).toBe("stripe");
    expect(tabFromPath("/admin/koblinger/stripe")).toBe("stripe");
  });

  it("velger Vipps/Klarna/Replay-fanen fra deres respektive slug", () => {
    expect(tabFromPath("/admin/koblinger/vipps")).toBe("vipps");
    expect(tabFromPath("/admin/koblinger/klarna")).toBe("klarna");
    expect(tabFromPath("/admin/koblinger/betalinger/replay")).toBe("replay");
  });

  it("ignorerer query-string ved fane-valg (deep-links med ?front=…)", () => {
    expect(tabFromPath("/admin/koblinger/vipps?front=abc")).toBe("vipps");
    expect(tabFromPath("/admin/koblinger/klarna?source=alert&id=1")).toBe("klarna");
    expect(tabFromPath("/admin/koblinger/betalinger/replay?event=evt_123")).toBe("replay");
    expect(tabFromPath("/admin/koblinger/stripe?front=xyz")).toBe("stripe");
  });

  it("ignorerer hash-anchor ved fane-valg", () => {
    expect(tabFromPath("/admin/koblinger/vipps#section")).toBe("vipps");
    expect(tabFromPath("/admin/koblinger/klarna?front=a#row-1")).toBe("klarna");
  });
});
