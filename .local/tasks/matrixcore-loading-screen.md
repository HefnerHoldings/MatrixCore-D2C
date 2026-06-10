# MatrixCORE Loading Animation

## What & Why
Replace the plain grey spinner loading screen with a cinematic MatrixCORE-branded boot animation, so the admin feels premium from the first frame.

## Done looks like
- The `AdminLoader` component in `client/src/App.tsx` is replaced with a full-screen dark (near-black) loading screen
- The screen centres the existing `WordmarkRule` component (MATRIX CORE wordmark + animated teal rule)
- A second layer of visual drama is added — e.g. a subtle cascading grid of faint teal characters or scanlines in the background, or a pulsing teal glow behind the wordmark — consistent with the MatrixCORE aesthetic
- The overall feel is: dark, precise, slightly cinematic — not garish
- The loading text ("LOADING MATRIXCORE" or similar) appears below the wordmark in a small teal-tinted monospace font, with a blinking cursor or a dot-dot-dot pulse
- Animation is smooth, non-looping on the progress rule (matches existing `WordmarkRule` behaviour), and does not cause layout shift

## Out of scope
- Changing the error fallback screen
- Changing the storefront or any non-admin loading states
- Adding audio or video

## Steps
1. **Create `MatrixCoreLoader` component** — In `client/src/App.tsx` (or extract to a sibling file `client/src/pages/admin/MatrixCoreLoader.tsx`), build a new full-screen dark loading component. Use the existing `WordmarkRule` component as the centrepiece. Add supporting visual decoration (background scanlines, a faint grid, or a cascading character rain effect using CSS/SVG/canvas) that fits the teal-on-black MatrixCORE visual language.

2. **Wire up the new component** — Replace the current `AdminLoader` function in `client/src/App.tsx` with `MatrixCoreLoader`. Ensure it is used in the `<Suspense fallback={...}>` wrapping the lazy-loaded admin routes.

3. **Polish transitions** — Add a brief fade-out when the admin shell finishes loading, so the swap from loader to UI is not jarring. Keep animation performant (prefer CSS transforms/opacity over layout-affecting properties).

## Relevant files
- `client/src/App.tsx:55-68`
- `client/src/pages/admin/matrixcore-logos/WordmarkRule.tsx`
