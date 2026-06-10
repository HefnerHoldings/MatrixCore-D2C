# Kreativt Verksted — Grunnmur og Bildekomposisjon

## What & Why
Bygge grunnlaget for det nye Kreativt Verksted-systemet: database-skjema for prosjekter/assets, produktbilde-bibliotek med bakgrunnsfjerning, AI-sceneproduksjon med gpt-image-1 (OpenAI API direkte), og bildekomposisjon med harmonisering. Dette erstatter det eksisterende Annonsestudio og gir et mye kraftigere fundament for annonseproduksjon.

Kjerneprinsipp for bilder: AI lager aldri selve produktet. Ekte produktbilder (PNG med gjennomsiktig bakgrunn) legges over AI-genererte scener, deretter harmoniseres farge, belysning og skygge via gpt-image-1 edit-modus — slik at resultatet ser ut som et ekte studiefoto.

Alle AI-kall går direkte mot OpenAI og Anthropic sine API-er via nøkler i miljøvariabler — ingen Replit AI-tjenester.

## Done looks like
- Ny `creative_projects` og `creative_assets` tabell i databasen for å lagre hele produksjonsløpet (brief, vinkler, tekst, bilder, video) uavhengig av om det kobles til en kampanje
- Produktbilde-bibliotek i admin der man laster opp referansebilder av Ditt Produkt-boksen fra forskjellige vinkler, som automatisk fjernes bakgrunnen på (via OpenAI eller sharp)
- API-endepunkt for AI-sceneproduksjon: mottar scene-beskrivelse + format → gpt-image-1 genererer bakgrunn → sharp legger produktbilde over → gpt-image-1 edit harmoniserer belysning/farge/skygge → ferdig bilde lagres i Object Storage
- Komposisjonspipeline med 3 lag: (1) AI-scene, (2) produkt-overlay med realistisk skygge, (3) AI-harmonisering som justerer fargetemperatur, belysning og refleksjoner
- Alle bilder genereres i riktig format per plattform: 1080×1080 (Meta feed), 1080×1920 (Stories/TikTok/Snapchat), 1200×627 (VG Native/Google Display)

## Out of scope
- Frontend-UI for Kreativt Verksted (egen oppgave)
- Videogenerering og -redigering (egen oppgave)
- Bilderedigering i nettleser (egen oppgave)
- Tekst/vinkel-generering (egen oppgave)
- Kobling til kampanjer og partnere (egen oppgave)

## Tasks
1. **Database-skjema** — Opprett `creative_projects` (id, name, brief jsonb med målgruppe/budskap/plattformer/tone, status, createdAt) og `creative_assets` (id, projectId, type enum bilde/video, platform, format, dimensions, fileUrl, filePath, metadata jsonb, createdAt). Insert-skjemaer og typer.

2. **Produktbilde-bibliotek** — Opprett `product_reference_images` tabell (id, name, angle text, originalUrl, transparentUrl, width, height, createdAt). API-ruter: POST opplasting med automatisk bakgrunnsfjerning via sharp (fjern hvit/nøytral bakgrunn programmatisk) eller OpenAI-kall, GET liste, DELETE. Lagring i Object Storage.

3. **AI-sceneproduksjon** — POST `/api/admin/studio/generate-scene` som tar scene-beskrivelse, format (plattform), og negativPrompt. Kaller OpenAI `images.generate` med gpt-image-1 direkte, returnerer scene uten produkt. Formater mappes til riktige pikseldimensjoner per plattform.

4. **Bildekomposisjon med sharp** — Installer `sharp`. Funksjon `compositeProductImage(sceneBuffer, productImageUrl, position, scale)` som: (a) laster produktbilde, (b) skalerer til riktig størrelse, (c) genererer gaussisk-uskarphet skygge under produktet, (d) legger produkt over scene med blend-mode og alpha, (e) returnerer ferdig buffer.

5. **AI-harmonisering** — Funksjon `harmonizeComposite(compositeBuffer, prompt)` som bruker OpenAI images.edit endepunktet: laster opp komposittbildet, ber om harmonisering av belysning, farge og skygger. Bruker `input_fidelity: high` for å bevare produktets nøyaktige utseende mens omgivelsene justeres.

6. **Komplett pipeline-endepunkt** — POST `/api/admin/studio/produce-image` som orkestrerer hele flyten: (1) generer scene, (2) velg produktbilde basert på komposisjonstype, (3) kompositer med sharp, (4) harmoniser med AI, (5) lagre i Object Storage, (6) opprett creative_asset-rad. Returnerer ferdig bilde-URL.

## Relevant files
- `server/routes/ads.ts`
- `server/image-pipeline.ts`
- `server/anthropic.ts`
- `server/replit_integrations/object_storage/objectStorage.ts`
- `shared/schema.ts:1784-1890`
- `client/src/components/admin/AdCreativeStudioTab.tsx`
