// Vitest-setup for client-side React-tester. Aktiverer
// `@testing-library/jest-dom`-matchers (`toBeInTheDocument` osv.) på
// vitest sin `expect`. Lastes via `setupFiles` i `vitest.config.ts`.
//
// Vi stubber også Element.prototype.scrollIntoView fordi jsdom ikke
// implementerer den, og openMappingForEdit i Integrasjoner.tsx kaller
// den når en alarm åpnes.
import "@testing-library/jest-dom/vitest";

if (typeof Element !== "undefined" && !Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = function scrollIntoViewStub() {};
}
