// Vitest-setup for client-side React-tester. Aktiverer
// `@testing-library/jest-dom`-matchers (`toBeInTheDocument` osv.) på
// vitest sin `expect`. Lastes via `setupFiles` i `vitest.config.ts`.
import "@testing-library/jest-dom/vitest";
