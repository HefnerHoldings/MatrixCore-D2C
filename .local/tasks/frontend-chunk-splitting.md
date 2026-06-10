# Frontend — chunk-splitting og bundle-optimalisering

## What & Why
Hovedbundelen er ~3.7 MB. Admin-dashboardet bruker eager import (nødvendig pga. Vite 7-bug), men tunge biblioteker som Recharts (~500 KB), Tiptap (~300 KB), og Framer Motion (~150 KB) havner i felles-chunks som lastes av alle brukere. Kunder som besøker landingssiden trenger ikke admin-bibliotekene.

## Done looks like
- Landingssiden og bestillingsflyten laster under 500 KB JavaScript (gzipped)
- Tunge admin-biblioteker (Recharts, Tiptap, DnD-kit) er isolert i egne chunks som kun lastes for admin-brukere
- TensorFlow.js er bekreftet kun server-side og lekker ikke til klient-bundelen
- Vite build-output viser tydelig separasjon mellom public og admin chunks

## Out of scope
- Bytte av biblioteker (beholder Recharts, Tiptap osv.)
- Endre admin fra eager til lazy import (Vite 7-begrensning)
- SSR eller ISR

## Tasks
1. **Vite manual chunks** — Konfigurer `build.rollupOptions.output.manualChunks` for å isolere admin-tunge biblioteker (Recharts, Tiptap, DnD-kit, Remotion-viewer) i separate chunks.
2. **Verifiser TensorFlow** — Sjekk at `@tensorflow/tfjs` ikke importeres i noen klient-fil og kun brukes server-side.
3. **Måle forbedring** — Kjør `vite build` og sammenlign chunk-størrelser før og etter.

## Relevant files
- `vite.config.ts`
- `client/src/App.tsx`
- `client/src/pages/admin/index.tsx`
- `package.json`
