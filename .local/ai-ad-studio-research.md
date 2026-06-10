# AI Annonseproduksjon — Forskningsrapport og Forslag

**Dato:** 11. april 2026  
**Formål:** Analysere muligheter for et AI-drevet annonseverksted som lager bilder, video og tekst til alle plattformer.

---

## 1. NÅ-SITUASJON

### Hva finnes allerede i MatrixCORE

| Funksjon | Status | Begrensning |
|----------|--------|-------------|
| **4-stegs Annonsestudio** | ✅ Fungerer | Kun bilder, ikke video |
| **AI-tekst (Claude)** | ✅ 5 plattformer | VG, Facebook, Instagram, TikTok, Google |
| **AI-bilder (gpt-image-1)** | ✅ 3 formater | 1200×627, 1:1, 9:16 |
| **Vinklingsgenerator** | ✅ 7 strategiske vinkler | Fungerer bra |
| **Plattform-mockups** | ✅ CSS-baserte | VG, Facebook, Instagram Stories, TikTok |
| **AI-videogenerering** | ❌ Ikke integrert | Videoer i systemet er forhåndsproduserte |
| **Produktbilde-kontroll** | ⚠️ Delvis | Produktbilder injiseres i artikler, men AI-genererte annonsebilder har ikke konsistent produktgjengivelse |

### Hovedproblem: Produktet i AI-bilder
AI-bildegenerering (DALL-E/gpt-image-1) er **svak på spesifikke produkter**. Den kan ikke gjenskape Ditt Produkt-boksen nøyaktig. Resultatet blir generiske kosttilskuddsbokser som ikke matcher det ekte produktet.

---

## 2. TILGJENGELIGE AI-VERKTØY

### Bildegenerering

| Verktøy | Styrker | Svakheter | Pris |
|---------|---------|-----------|------|
| **gpt-image-1 (OpenAI)** | Allerede installert, god kvalitet, tekst i bilder | Kan ikke gjenskape spesifikke produkter nøyaktig | Per bilde |
| **Flux 1.1 Pro (via API)** | Svært realistisk, god på produkter med referansebilde | Krever ny integrasjon | Per bilde |
| **Ideogram 3.0** | Best på tekst i bilder, god på merkevare | Krever ny integrasjon | Per bilde |

### Videogenerering

| Verktøy | Styrker | Svakheter | Tilgjengelig |
|---------|---------|-----------|-------------|
| **Replit generateVideo** | Allerede tilgjengelig som skill, 4-8 sek, 720p/1080p, 16:9 og 9:16 | Kort varighet (maks 8 sek), begrenset produktkontroll | ✅ Ja |
| **Kling AI** | Svært realistisk bevegelse, god på produktvideoer | Ekstern API | Via API |
| **Runway Gen-3** | Profesjonell kvalitet, god kontroll | Ekstern API, dyrt | Via API |
| **Pika 2.0** | Rask, rimelig, god på korte loops | Lavere kvalitet enn Runway | Via API |

### Tekstgenerering

| Verktøy | Status | Kvalitet |
|---------|--------|---------|
| **Claude (Anthropic)** | ✅ Allerede integrert | Utmerket for norsk annonsetekst |
| **GPT-4o (OpenAI)** | ✅ Allerede integrert | Også god, brukes for verktøy |

---

## 3. LØSNING FOR PRODUKTBILDER

### Utfordring
AI kan ikke generere Ditt Produkt-boksen nøyaktig. Boksen har et spesifikt design med gulldetaljer, tekst, og form som AI-modeller ikke klarer å reprodusere konsistent.

### Anbefalt tilnærming: **Kompositt-metode**

```
Steg 1: AI genererer bakgrunn/scene (strand, studio, livsstil)
Steg 2: Ekte produktbilde (PNG med gjennomsiktig bakgrunn) legges over
Steg 3: AI eller CSS justerer skygge, refleksjon, og plassering
```

**Slik fungerer det:**

1. **Referansebilder** — Vi har allerede produktbilder i `attached_assets/`. Disse klippes ut med gjennomsiktig bakgrunn (PNG).

2. **Scene-generering** — AI genererer kun bakgrunnen/scenen:
   - "Luksus baderomsbenk med gylden soloppgang gjennom vinduet, myk belysning, marmorbakgrunn"
   - "Strand ved solnedgang, sand i forgrunnen, gylden lystoning"
   - "Minimalistisk hvit bakgrunn med gylden bokeh"

3. **Komposisjon** — Server-side sammensetning:
   - Bruk `sharp` (allerede i Node.js økosystemet) for å legge produktbildet over scenen
   - Juster størrelse, posisjon, og skygge programmatisk
   - Resultatet ser ekte ut fordi produktet ER ekte

4. **Alternativ for avanserte scener** — Bruk gpt-image-1 med "inpainting":
   - Last opp scene + maske der produktet skal plasseres
   - AI fyller inn naturlig kontekst rundt produktet

### Fordeler
- Produktet ser **alltid 100% korrekt ut** (det er et ekte foto)
- Bakgrunnene varierer og ser profesjonelle ut
- Rask generering (sekunder, ikke minutter)
- Ingen risiko for feil logo, tekst eller form på boksen

---

## 4. FORSLAG TIL SYSTEM: "Kreativt Verksted"

### Oversikt

Et 5-stegs workflow som dekker hele prosessen fra idé til ferdige annonser i alle formater:

```
┌─────────────────────────────────────────────────────┐
│                 KREATIVT VERKSTED                     │
│                                                       │
│  Steg 1: BRIEF          Kampanjemål + målgruppe       │
│     ↓                                                 │
│  Steg 2: VINKLING       AI genererer 3-7 vinkler      │
│     ↓                                                 │
│  Steg 3: INNHOLD        Tekst + bilde/video per       │
│                          plattform (1-4 varianter)     │
│     ↓                                                 │
│  Steg 4: PRODUKSJON     AI lager assets i alle         │
│                          formater                      │
│     ↓                                                 │
│  Steg 5: REVIEW         Forhåndsvisning, godkjenning   │
│                          og eksport                    │
└─────────────────────────────────────────────────────┘
```

---

### Steg 1: BRIEF (Kampanjebrief)

Brukeren fyller inn:
- **Kampanjenavn** — f.eks. "Ditt Produkt Sommer 2026"
- **Målgruppe** — f.eks. "Kvinner 25-45, opptatt av hud og skjønnhet"
- **Budskap** — f.eks. "Gylden glød innenfra med naturlige ingredienser"
- **Plattformer** — flervalg: Meta (Facebook/Instagram), VG Native, Google Display, Snapchat, TikTok
- **Medietyper** — flervalg: Statiske bilder, Video
- **Antall varianter** — 1, 2, 3, eller 4
- **Tone** — Luksus / Vitenskapelig / Personlig / Energisk

AI-en forhåndsfyller felter basert på eksisterende kampanjedata og markedskunnskap.

---

### Steg 2: VINKLING (AI Strategisk Analyse)

AI (Claude) analyserer briefen og genererer vinkler:

| # | Vinkling | Hook | Plattform-anbefaling |
|---|---------|------|---------------------|
| 1 | Vitenskapelig | "Betakaroten øker hudens naturlige UV-beskyttelse med 40%" | VG, Google |
| 2 | Sosial bevis | "Over 2000 kvinner har allerede fått sin naturlige glow" | Meta, Snapchat |
| 3 | Problem-løsning | "Sliter du med blek vinterhud? Ditt Produkt gir deg svaret." | Meta, TikTok |
| 4 | Luksus/livsstil | "Den hemmeligheten norske kvinner sverger til" | VG, Instagram |

Brukeren velger 1-4 vinkler (én per variant).

---

### Steg 3: INNHOLD (Tekst + Visuell Retning)

For hver valgt vinkling genererer AI:

**Tekst per plattform:**

| Plattform | Elementer | Tegngrenser |
|-----------|-----------|-------------|
| **Meta (FB/IG)** | Headline, Primary text, Description, CTA | 40 / 125 / 30 |
| **VG Native** | Headline, Brødtekst | 50 / 90 |
| **Google Display** | Headline 1, Headline 2, Description | 30 / 30 / 90 |
| **Snapchat** | Headline, Body, CTA | 34 / 45 / kort |
| **TikTok** | Hook (5s script), Overlay-tekst, CTA | 50 / 100 / kort |

**Visuell retning:**
- AI foreslår scene/bakgrunn: "Strand ved solnedgang", "Studio med myk belysning", "Nordisk natur"
- Brukeren velger eller skriver egen beskrivelse
- For video: AI foreslår storyboard (3-4 scener á 2 sek)

---

### Steg 4: PRODUKSJON (AI Genererer Assets)

**Bilder — Kompositt-metode:**

For hver variant genererer systemet:

| Plattform | Format | Størrelse | Metode |
|-----------|--------|-----------|--------|
| Meta Feed | 1:1 | 1080×1080 | AI-scene + produktbilde overlay |
| Meta Stories | 9:16 | 1080×1920 | AI-scene + produktbilde overlay |
| VG Native | 1200×627 | Horisontal | AI-scene + produktbilde overlay |
| Google Display | 1200×628 | Horisontal | AI-scene + produktbilde overlay |
| Snapchat | 9:16 | 1080×1920 | AI-scene + produktbilde overlay |
| TikTok | 9:16 | 1080×1920 | AI-scene + produktbilde overlay |

Prosess per bilde:
1. gpt-image-1 genererer bakgrunnsscene (uten produkt)
2. `sharp` legger Ditt Produkt-boksen over scenen (posisjon: nedre høyre, nedre senter, eller senter avhengig av komposisjon)
3. `sharp` legger til soft shadow under produktet
4. Ferdig bilde lagres i Object Storage

**Video — Generert:**

| Plattform | Format | Varighet | Metode |
|-----------|--------|----------|--------|
| Meta Reels | 9:16 | 6-8 sek | generateVideo (tilgjengelig) |
| TikTok | 9:16 | 6-8 sek | generateVideo |
| Stories | 9:16 | 4-6 sek | generateVideo |
| VG/Google | 16:9 | 6-8 sek | generateVideo |

Video-prosess:
1. AI genererer bakgrunnsvideo basert på visuell retning
2. Tekst-overlay legges til med CSS/Canvas (headline + CTA)
3. Produktbilde animeres inn (fade/slide)
4. Ferdig video lagres

**Viktig:** Videoene er korte (4-8 sek) "hero clips" — ikke fullverdige reklamefilmer. For lengre produksjoner anbefales ekstern produksjon.

---

### Steg 5: REVIEW & EKSPORT

**Forhåndsvisning:**
- Plattform-mockups for alle genererte assets (som eksisterende CSS-mockups)
- Side-ved-side sammenligning av varianter
- Mobil-preview for Stories/Reels/TikTok

**Godkjenning:**
- Hver variant kan godkjennes, avvises, eller regenereres
- Godkjente varianter lagres til kampanjen

**Eksport:**
- "Last ned alle" — ZIP med alle bilder/videoer organisert per plattform
- Direkte kobling til eksisterende kampanjesystem (UTM, tracking-URL, piksel)
- Kopierbar tekst per plattform med ett klikk

---

## 5. PLATTFORM-SPESIFIKASJONER

### Fullstendig formatoversikt

| Plattform | Bilde-formater | Video-formater | Tekst-elementer |
|-----------|---------------|----------------|-----------------|
| **Meta Feed** | 1080×1080 (1:1), 1200×628 (1.91:1) | 1080×1080 (1:1), 1080×1920 (9:16) | Headline (40), Primary (125), Description (30) |
| **Meta Stories** | 1080×1920 (9:16) | 1080×1920 (9:16), 15 sek maks | Headline overlay, CTA-knapp |
| **VG Native** | 1200×627 (1.91:1) | Ikke støttet | Headline (50), Brødtekst (90) |
| **Google Display** | 1200×628 (1.91:1), 300×250, 728×90 | — | Headline 1 (30), Headline 2 (30), Desc (90) |
| **Snapchat** | 1080×1920 (9:16) | 1080×1920 (9:16), 3-10 sek | Headline (34), Body (45) |
| **TikTok** | 1080×1920 (9:16) | 1080×1920 (9:16), 5-60 sek | Hook-tekst, Overlay, CTA |

---

## 6. TEKNISK IMPLEMENTERING

### Arkitektur

```
Frontend (React)                    Backend (Express)
┌──────────────────┐               ┌──────────────────────────┐
│ KreativtVerksted │               │ /api/admin/studio/       │
│                  │               │                          │
│ Steg 1: Brief    │──POST brief──▶│ brief → lagre            │
│ Steg 2: Vinkling │──POST──────▶ │ Claude → vinkler         │
│ Steg 3: Innhold  │──POST──────▶ │ Claude → tekst per plat. │
│ Steg 4: Produksj.│──POST──────▶ │ gpt-image-1 + sharp      │
│                  │               │ generateVideo             │
│ Steg 5: Review   │──GET assets──▶│ Object Storage           │
└──────────────────┘               └──────────────────────────┘
```

### Nødvendige pakker

| Pakke | Formål | Status |
|-------|--------|--------|
| `sharp` | Bildekomposisjon (overlay, resize, shadow) | Må installeres |
| `archiver` | ZIP-eksport av alle assets | Må installeres |
| `openai` | Bildegenerering (gpt-image-1) | ✅ Installert |
| `@anthropic-ai/sdk` | Tekst og vinkelgenerering | ✅ Installert |
| generateVideo (Replit) | Videogenerering | ✅ Tilgjengelig |
| Object Storage | Asset-lagring | ✅ Konfigurert |

### Estimert utviklingstid

| Komponent | Timer |
|-----------|-------|
| Brief + Vinkling UI | 3-4 |
| Innholdsgenerering (tekst per plattform) | 4-5 |
| Kompositt bildeproduksjon (scene + produkt overlay) | 6-8 |
| Videogenerering-integrasjon | 4-5 |
| Plattform-mockups og preview | 3-4 |
| Review, godkjenning og eksport (ZIP) | 3-4 |
| **Totalt** | **23-30 timer** |

---

## 7. ANBEFALING

### Fase 1 (MVP — Bilder + Tekst)
Bygg det 5-stegs workflowet med:
- Brief → Vinkler → Tekst → Bilder → Review
- Kun statiske bilder (kompositt-metode)
- 5 plattformer (Meta, VG, Google, Snapchat, TikTok)
- 1-4 varianter
- ZIP-eksport

### Fase 2 (Video)
Legg til videogenerering:
- Korte hero-clips (4-8 sek) via tilgjengelig generering
- Tekst-overlay og produktbilde-animasjon
- 9:16 og 16:9 formater

### Fase 3 (Avansert)
- A/B-testing-integrasjon (koble varianter direkte til kampanjer)
- Ytelsesbasert optimalisering (AI velger beste vinkling basert på historisk data)
- Bulk-produksjon (generér for hele måneden)

---

*Forskningsrapport generert april 2026*
