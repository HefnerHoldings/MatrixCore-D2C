// Task #812 — Vitest setup for klient-suiten. Plugger inn jest-dom-matchere
// (toBeInTheDocument, toHaveTextContent, …) på Vitest sitt expect.
import "@testing-library/jest-dom/vitest";

// Task #1072 — jsdom-polyfill for `Element.scrollIntoView`. jsdom
// implementerer ikke metoden, og admin-sider som `Integrasjoner.tsx`
// (deep-link til alarm-rad) kaller den fra en setTimeout etter render.
// Uten polyfill bobler det opp som en uhåndtert exception som feiler
// hele test-runen — selv om selve test-asserts allerede har passert.
// No-op er trygt: ingen av admin-testene asserter på scroll-effekten.
if (typeof Element !== "undefined" && !Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = function scrollIntoViewNoop() {
    /* jsdom-polyfill */
  };
}
