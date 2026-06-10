# Ditt Produkt Native Ads — Bilder og opplasting

## What & Why
Ditt Produkt-kampanjen for april 2026 har 8 native ad-varianter som trenger riktige bilder koblet til riktige tekster. Bildene finnes som vedlegg i prosjektet, men må kobles opp som ad creatives/variants i systemet. I tillegg trengs en bildeopplastingsfunksjon som validerer Schibsteds krav for native ads.

## Done looks like
- Alle 8 annonsebilder er lastet opp til Object Storage og koblet til riktige ad creatives/variants med riktig tekst og UTM-parametere
- Kampanjen "Ditt Produkt Native Ads april 2026" vises korrekt i Annonsestudio med riktige bilder
- En bildeopplastingsfunksjon i Annonsestudio lar brukeren laste opp egne native ad-bilder
- Opplasteren validerer og viser Schibsteds bildekrav: hovedbilde 1200×627 maks 100kb, logo 150×150 1:1-ratio maks 50kb
- Bilder som ikke oppfyller kravene får tydelig feilmelding med hva som må endres

## Out of scope
- Automatisk bildeskalering/komprimering (brukeren må selv tilpasse bilder)
- Integrasjon med Schibsteds API for direkte publisering
- Endring av URL-er/tracking-lenker (disse ignoreres fra Word-dokumentet)

## Tasks
1. Last opp de 8 kampanjebildene fra attached_assets til Object Storage og opprett kampanjen "Ditt Produkt Native Ads april 2026" med 8 ad creative variants, hver med riktig bilde, tekst, og UTM-parametere:
   - utm_id=split → split-bildet, tekst "Start nå: Rask sommerfarge, sterkere hår og negler"
   - utm_id=paske → påskesol3-bildet, tekst "Start nå: Få raskt en dyp og varig farge i sommer"
   - utm_id=kysten → r2-kristiansand-bildet, tekst "Dette avgjør hvor rask og dyp sommerfarge du får"
   - utm_id=split2 → split2-bildet, tekst "Forbered huden: få rask, dyp sommerfarge. Nå -40%"
   - utm_id=yacth → yacth-bildet, tekst "Best utgangspunkt for rask og dyp farge. Nå -40%"
   - utm_id=lab → lab-bildet, tekst "Raskt dyp farge med 20mg betakaroten + vitaminer"
   - utm_id=solnedgang → solnedgang-bildet, tekst "Raskt dyp farge med 20mg betakaroten + vitaminer"
   - utm_id=hender → hender-bildet, tekst "Start nå: Rask sommerfarge, sterkere hår og negler"
2. Utvid den eksisterende ImageUploader-komponenten i AdCreativeStudioTab med Schibsted native ad-validering: sjekk dimensjoner (1200×627), filstørrelse (maks 100kb), og vis tydelige kravbeskrivelser. Legg til en egen logo-opplaster med krav 150×150, 1:1-ratio, maks 50kb.
3. Vis valideringsstatus visuelt i opplastingskomponenten — grønt for godkjent, rødt med spesifikk feilmelding for bilder som ikke oppfyller kravene.

## Relevant files
- `client/src/components/admin/AdCreativeStudioTab.tsx:1044-1100`
- `server/routes/ads.ts:448-458`
- `shared/schema.ts:1817-1889`
- `server/replit_integrations/object_storage/objectStorage.ts`
- `client/src/components/ObjectUploader.tsx`
- `attached_assets/r2-kristiansand_1775923122279.jpg`
- `attached_assets/solnedgang_1775923122281.jpg`
- `attached_assets/split_1775923122282.jpg`
- `attached_assets/split2_1775923122284.jpg`
- `attached_assets/split3_1775923122285.jpg`
- `attached_assets/yacth_1775923122285.jpg`
- `attached_assets/hender_1775923122286.jpg`
- `attached_assets/lab_1775923122287.jpg`
- `attached_assets/påskesol3_1775923122289.jpg`
