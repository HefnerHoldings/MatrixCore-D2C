# Avansert Galleri v2 — Dyp kategorisering og AI-analyse

## What & Why
Oppgrader Brand Gallery fra enkel asset-lagring til et intelligent mediebibliotek med dyp hierarkisk kategorisering, video-støtte, AI auto-analyse av alle opplastninger, og integrasjon med Produktreferansesystemet. Galleriet er grunnmuren for alle visuelle operasjoner i systemet.

## Done looks like
- To-nivå kategoristruktur: Produkt (flaske-front, lokk, tablett, etikett, innpakning), Studio (pack-shot, flatlay, beauty), Lifestyle (in-use, morgen, sol, strand, trening), Rendered (AI-generert, mockup), Logo (primær, sekundær, ikon), Grafikk (social, banner, print), Video (produkt, testimonial, how-to, stories)
- AI auto-analyse ved opplastning: bildeklassifisering, fargepalett-ekstraksjon, objekt-deteksjon, kvalitetsscore, og automatisk kategori- og tag-forslag
- Video-støtte: thumbnail-generering, varighet, format-metadata
- "Kanonisk referanse"-merking: marker produktbilder som kanoniske referanser per vinkel (brukes av Produktreferansesystem og Quality Gate)
- Avansert søk og filtrering: kategori, tags, farge, dimensjoner, dato, kvalitetsscore
- Bulk-opplastning med automatisk prosessering
- Tilgjengelig i både Admin og Partner Portal (partnere ser assets relevant for sine kampanjer)

## Out of scope
- Video-redigering i nettleser (håndteres av Kreativt Verksted)
- CDN-konfigurasjon (bruker eksisterende object storage)

## Tasks

1. **Kategoristruktur og migrering** — Utvid `brand_gallery_assets` med hierarkisk kategori (top-level + sub-category) og canonical_reference-flagg. Migrer eksisterende assets til ny struktur. Legg til video-spesifikke felt (duration, thumbnail_url, format).

2. **AI auto-analyse engine** — Ny modul som ved opplastning kjører Vision-modell for: (a) automatisk kategorisering, (b) objekt-deteksjon (produktidentifisering), (c) fargepalett-ekstraksjon (dominante farger), (d) kvalitetsscore (oppløsning, skarphet, komposisjon), (e) tag-forslag. Lagrer resultater i asset-metadata.

3. **Kanonisk referanse-system** — UI for å merke produktbilder som kanoniske per vinkel (front, side, 45°, detalj, tablett). Kun ett kanonisk bilde per produkt per vinkel. Brukes av Quality Gate og Generation Router.

4. **Avansert galleri-UI** — Omskriv galleri-fanen med: kategori-tre-navigering, grid/liste-visning, avansert filter (kategori, tags, farge-range, dimensjoner, dato, score), bulk-velg og bulk-operasjoner, og forhåndsvisningspanel med full metadata.

5. **Partner Portal — Asset-tilgang** — Partnere ser godkjente assets relevant for sine kampanjer. Nedlastning i ulike formater/størrelser. Kan ikke laste opp eller redigere.

## Relevant files
- `shared/schema/intelligence.ts`
- `server/engines/brand-research-engine.ts`
- `server/routes/creative-intelligence.ts`
- `client/src/components/admin/KreativIntelligensTab.tsx`
- `client/src/pages/partner/PartnerPortal.tsx`
