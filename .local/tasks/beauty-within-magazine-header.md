# "Beauty Within — The Magazine" header på VG-artikkel-siden

## What & Why

Den nåværende headeren på `/lp/vg-artikel` er en enkel hvit linje med "Annonsørinnhold" og "Ditt Produkt". Den ser ikke ut som en native annonseplattform.

Bytt den ut med en ekte, redaksjonell magasin-header for fiktive **"Beauty Within — The Magazine"**. Dette er formatet mange norske native-annonseplattformer bruker: annonsen presenteres som om den er publisert i et livsstils-/skjønnhetsmagasin. Det øker troverdigheten og den redaksjonelle følelsen dramatisk.

## Visuell plan

Headeren skal se ut som masthead på et skandinavisk skjønnhets- og wellness-magasin — tenk norsk versjon av *Vogue*, *Elle*, *Cosmopolitan*.

```
┌────────────────────────────────────────────────┐
│  ANNONSØRINNHOLD                               │  ← Øverst, liten tekst, grå (lovkrav)
├────────────────────────────────────────────────┤
│                                                │
│   ░░░░░  BEAUTY WITHIN  ░░░░░                 │  ← Logo/wordmark, serif, stor
│          THE MAGAZINE                          │  ← Undertittel, small caps
│                                                │
│   Vår 2026  ·  Skjønnhet · Helse · Livsstil   │  ← Tagline-linje
└────────────────────────────────────────────────┘
```

### Logo
Generert SVG-wordmark: "BEAUTY WITHIN" i en ren, lukseriøs serif (font: Playfair Display-stil). Under: "THE MAGAZINE" i spaced caps. Logofarger: svart på hvit bakgrunn.

Alternativt kan vi bruke et AI-generert logo-bilde, men en SVG-wordmark er mer skalerbar og passer bedre til det typografiske estetikken.

### Farger
- Bakgrunn: hvit `#FFFFFF`
- Primærtekst (magazinnavn): `#1C1C1C`
- Undertittel / tagline: `#888888`
- Annonsørinnhold-label: `#AAAAAA` (bevisst diskret, men til stede)
- Dekorlinje: tynn `1px` i `#D4AF37` (gull) under masthead — kobler til Ditt Produkt-paletten

### Sticky-oppførsel
Headeren er sticky (som nå). På mobil: komprimert versjon med bare logonavnet og annonsør-merket.

## Teknisk plan

### 1. Logo — SVG wordmark
Lag en inline SVG-komponent `BeautyWithinLogo` med:
- "BEAUTY WITHIN" i serif-stil (font-family: Georgia, serif — ingen Google Fonts-avhengighet)
- "THE MAGAZINE" i letter-spaced sans-serif under
- Valgfri dekorlinje (tynn horisontallinje på begge sider av teksten)

### 2. Header-komponent
Erstatt eksisterende `<header>` i `VGArtikelPage.tsx` med ny design:

```tsx
<header className="sticky top-0 z-50 bg-white border-b border-stone-200">
  {/* Annonsørinnhold-label — lovpålagt */}
  <div className="bg-stone-100 text-center py-1">
    <span className="text-[10px] text-stone-400 uppercase tracking-widest">Annonsørinnhold</span>
  </div>
  {/* Magasin-masthead */}
  <div className="max-w-3xl mx-auto px-4 py-3 text-center">
    <BeautyWithinLogo />
    <p className="text-[10px] text-stone-400 tracking-[0.3em] uppercase mt-1">
      Skjønnhet · Helse · Livsstil
    </p>
  </div>
  {/* Gull-dekorlinje */}
  <div className="h-px bg-[#D4AF37] opacity-40" />
</header>
```

### 3. Byline-seksjon under headeren i main
Den eksisterende byline (`Ditt Produkt` + `betakaroten.plus`) beholdes, men teksten over endres fra:
```
Annonsørinnhold · betakaroten.plus
```
til:
```
Presentert av Ditt Produkt · betakaroten.plus
```

### 4. Ingen endringer i resten av siden
Alt annet (artikkel, seksjoner, OrderSection, sticky CTA) forblir uendret.

## Done looks like

- `/lp/vg-artikel` har en masthead-header som ligner et ekte magasin
- "BEAUTY WITHIN / THE MAGAZINE" er tydelig og elegant
- "Annonsørinnhold" er synlig øverst (lovkrav opprettholdt)
- Resten av siden er uendret
- VGVideoPage.tsx er **ikke** endret (den har en annen hero-stil)

## Berørte filer
- `client/src/pages/landing/VGArtikelPage.tsx` — header-seksjon erstattes
