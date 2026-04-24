# Attribusjon

Dette dokumentet beskriver hvilke attribusjonsmodeller som brukes hvor og hvorfor.

---

## 1. Modellene som finnes i systemet

Systemet bruker en **hybrid first-touch / last-touch**-modell. Forskjellige felter representerer forskjellige modeller:

| Hvor lagres det | Modell | Når oppdateres |
|---|---|---|
| `sessions.utm*` | Last-touch ved sesjonsstart | Aldri etter opprettelse |
| `orders.utm*` | Last-touch innen sesjon (= ved bestilling) | Aldri etter opprettelse |
| `customers.firstUtm*` | First-touch (livstid) | Aldri etter første ordre |
| `customers.lastUtm*` | Last-touch (livstid) | Ved hver ordre |
| `conversions.utm*` | Last-touch i sesjon (kopieres fra session ved firing) | Aldri |

---

## 2. UI-labels per modell

| Hvor i admin vises det | Hvilken modell | Label som bør brukes |
|---|---|---|
| Salg → Bestillinger (kolonne "kilde") | Bestillingskilde (last-touch i sesjon) | "Bestillingskilde" |
| Salg → Kanalkvalitet | Bestillingskilde aggregert | "Kanal (basert på bestillingskilde)" |
| Kunde-detalj | Begge | "Første kontakt" + "Siste kontakt" |
| Markedsføring → Kampanjer | Bestillingskilde | "Bestillingskilde (last-touch i sesjon)" |
| Analyse → Sporet konvertering | Sesjon ved firing | "Konvertering tilskrevet (last-touch)" |
| Partner-portal | Bestillingskilde matchet mot partner UTMs | "Tilskrivning til partner" |

Alle disse skal ha en liten "i"-tooltip som forklarer hvilken modell som brukes.

---

## 3. Auto-tagging-regler

Hvis utm_source mangler men klikk-ID finnes, settes utm_source automatisk:

| Klikk-ID | Settes til |
|---|---|
| `fbclid` | `utmSource = 'facebook'`, `utmMedium = 'cpc'` |
| `gclid` | `utmSource = 'google'`, `utmMedium = 'cpc'` |
| `ttclid` | `utmSource = 'tiktok'`, `utmMedium = 'cpc'` (forberedt, ikke aktiv) |

Denne logikken kjøres både klient-side (i `useUtmCapture.ts`) og server-side (i `server/routes/orders.ts`) for redundans.

---

## 4. Trafikk-klassifisering vs. attribusjon

Ikke forveksl:

- **Trafikk-klassifisering** (i `traffic-classifier.ts`): "Hvilken type trafikk er dette?" — brukes til oversikt
- **Attribusjon**: "Hvem skal få æren for denne ordren?" — brukes til ROI

Trafikk-klassifisering er bredere. F.eks. kan en ordre være attribuert til UTM-source `nyhetsbrev_april` mens trafikkategorien er `direct` (ingen referrer, men UTM finnes fordi bruker klikket fra e-post).

---

## 5. Kjente svakheter

### 5.1 Cross-device er ikke håndtert
Bruker klikker på mobil, men kjøper på PC → blir to forskjellige `visitorId`-er. Først ved oppgitt telefon kan vi knytte dem sammen — på kunde-nivå, ikke på sesjons-nivå.

**Konsekvens:** First-touch på kundenivå er korrekt; first-touch på ordrenivå er ikke nødvendigvis ekte first-touch.

### 5.2 Sesjon-vinduet er kort
Sesjon defineres som inntil 30 minutters inaktivitet. En bruker som ser annonse i dag og kjøper i morgen får ny sesjon → last-touch på den ordren blir `direct` (eller hva enn de googlet seg inn på).

**Konsekvens:** Last-touch-attribusjon undervurderer betalt trafikk når kjøpsreisen strekker seg over flere dager.

### 5.3 Browser-fingerprint er ikke 100% pålitelig
`visitorId` baseres på sessionStorage. Tøm browser → ny visitor.

### 5.4 Refusjoner trekkes ikke fra
Hvis en ordre refunderes etter at konvertering er firet, sendes det ikke en refusjons-event til Meta/Google. **Dette er en kjent forbedring** (se [08-forbedringsplan.md](./08-forbedringsplan.md)).

---

## 6. Anbefalt rapporteringspraksis

For konsistente beslutninger, bruk:

| Spørsmål | Bruk |
|---|---|
| "Hvor mye solgte vi via Facebook denne uken?" | Bestillingskilde, filtrert på `utmSource = 'facebook'` |
| "Hvor mange kunder har vi vunnet via Facebook totalt?" | First-touch (`customers.firstUtmSource`) |
| "Hva er ROAS for denne kampanjen?" | Bestillingskilde + `ad_spend` for samme `utm_campaign` |
| "Hva får denne partneren betalt?" | Bestillingskilde matchet mot partner.utmSources |

**Ikke** bland modellene. F.eks. ikke regn ROAS basert på first-touch — det vil overrapportere kanaler som vinner kunder ofte men sjelden får siste touch.

---

## 7. Glossar — vanlige feilkilder i tolkning

| Feil | Hvorfor det er feil |
|---|---|
| "Vi har 100 sporete konverteringer men 120 salg — feil et sted" | Differansen er trolig `direct` ordre uten gclid/fbclid → ingen ad-firing er korrekt |
| "Facebook-attribusjonen i Meta-dashboardet er høyere enn vår" | Meta inkluderer view-through; vi sporer bare click-through |
| "Direct-trafikken vår er kjempehøy" | Trolig dark social (apper/messenger) eller sesjons-timeout fra paid touch |
