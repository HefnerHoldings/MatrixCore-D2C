# Admin-arkitektur 2.0 — Workdesk-konseptet

**Dato:** 24. april 2026
**Status:** Strategi — designvarianter på lerret

---

## 1. Premiss

Admin-en er ikke ett verktøy — den er **seks separate arbeidsområder** som alle bruker
samme datakilder, men med fundamentalt forskjellige arbeidsprosesser, beslutningstider
og brukertyper.

I dag er admin-en organisert som flate fane-strukturer (`Tab`-komponenter listet etter
hverandre i en venstremeny). Dette gjør at:

- **Verktøy ligger spredd** — å lage en kampanje krever å hoppe mellom 4–5 faner
- **Visuell støy** — alle skjermer ser like ut uavhengig av oppgave
- **Prioritering forsvinner** — alt har samme vekt, ingenting er "dagens fokus"
- **Læringskurve** — nye brukere ser 30+ tabs uten kontekst om hvilken som matter når
- **Pakke-utfordring** — admin skal kunne brukes på flere landingssider, men
  dagens struktur er bygget rundt ett spesifikt produkt

**Workdesk-konseptet** flytter oss fra _faner_ til _arbeidsbenker_:
hver workdesk er optimalisert for én tydelig arbeidsprosess, med egne verktøy,
egen layout og egen rytme.

---

## 2. De seks workdesks

| # | Navn               | Brukertype          | Rytme        | Hovedoppgave                                  |
|---|--------------------|---------------------|--------------|-----------------------------------------------|
| 1 | **Kommandobro**    | Eier / leder        | Daglig       | Forstå tilstand, beslutte fokus               |
| 2 | **Salg & Kunder**  | Salgsansvarlig      | Time/dag     | Behandle ordre, forstå kunder, hindre svindel |
| 3 | **Innhold & SEO**  | Innholdsansvarlig   | Uke/månedlig | Produsere, kuratere, optimalisere innhold     |
| 4 | **Markedsføring**  | Markedsfører        | Time/dag     | Lansere, justere, måle kampanjer              |
| 5 | **Innsikt**        | Analytiker          | Ad hoc       | Dypdykk, rapporter, spørsmål-drevet           |
| 6 | **Drift**          | Driftsansvarlig     | Sanntid      | Overvåke synk, varsler, integrasjoner         |

Disse seks er fasthet på øverste nivå — alt under er verktøy/seksjoner som
kan flyttes/legges til avhengig av landingssiden.

---

## 3. Workdesk-prinsippene

Hver workdesk skal følge fem prinsipper:

### 3.1 Én tydelig hovedhandling
Hver workdesk har én "primær handling" som CTA i headeren — den hyppigste
oppgaven brukeren kommer for å gjøre. Eksempler:

- **Kommandobro:** "Se dagens fokus"
- **Markedsføring:** "Lag ny kampanje"
- **Innhold:** "Lag ny artikkel"
- **Salg:** "Behandle nye ordre"

### 3.2 Kontekstuelle verktøy, ikke tabs
Alle verktøy en workdesk trenger ligger _inne_ i den, ikke som separate tabs.
Markedsføring trenger budsjett-justering, A/B-testing, kreativ-generator —
disse er verktøy _inne_ i kampanjekortet, ikke separate sider.

### 3.3 Tre lag (samme som dashbordet)
- **Lag 1 — Pulse:** hva skjer akkurat nå (alltid synlig topp)
- **Lag 2 — Innsikt:** hvorfor (drill-down-paneler)
- **Lag 3 — Tiltak:** hva nå (AI-forslag + handlingsknapper)

### 3.4 AI som aktiv samarbeidspartner
Hver workdesk har sin egen AI-assistent med domene-spesifikk kontekst:

- **AI-Strateg** (Markedsføring) — kjenner alle kampanjer, foreslår justeringer
- **AI-Redaktør** (Innhold) — kjenner content-clusters, foreslår oppdateringer
- **AI-Analytiker** (Innsikt) — svarer på naturlige spørsmål mot data
- **AI-Driftsleder** (Drift) — varsler proaktivt om risiko

### 3.5 Pakke-vennlig
Alle workdesks er bygget av gjenbrukbare blokker:
`<WorkdeskShell>`, `<KPIStripe>`, `<ActionQueue>`, `<AIAssistantPanel>`,
`<DataTable>`, `<DetailDrawer>`. En ny landingsside får hele admin-pakken
ved å sette opp datakildene; layouten er allerede bygget.

---

## 4. Markedsføring-workdesk — tre layout-varianter

For å vise hva workdesk-konseptet kan være i praksis, har jeg bygget
**tre konkurrerende oppsett** av Markedsføring-workdesken på lerretet.
Alle tre dekker samme oppgave (se og styre kampanjer) men med fundamentalt
forskjellig arbeidsfilosofi:

### Variant A — Mission Control (sanntids-fokus)
Operasjonssenter-stilen. Stor performance-graf i sentrum, AI-Strateg alltid
synlig til høyre, dagens agenda til venstre. **For:** den som styrer aktive
kampanjer hver dag og må reagere raskt.

### Variant B — Kanban Pipeline (flyt-fokus)
Kampanjer som kort som beveger seg gjennom 5 faser: _Idé → I produksjon →
Live → Optimaliseres → Avsluttes_. **For:** team som planlegger fremover,
som vil se hele porteføljen og hva som ligger i pipeline.

### Variant C — Data Cockpit (analyse-fokus)
Tett sorter-/filtrer-tabell over alle kampanjer med detaljpanel til høyre.
**For:** analytikeren som vil se 50 kampanjer samtidig, sammenligne tall,
filtrere på kanal/budsjett/ROAS.

Disse er ikke ekskluderende — den endelige løsningen kan være **én primærvariant
med toggle til de andre** (samme data, ulik visning). Men variantene tvinger oss
til å bestemme hva som er hovedmodusen for arbeidet.

---

## 5. Veien videre

1. Velg primærvariant for Markedsføring (A, B eller C)
2. Bygg de gjenbrukbare blokkene (`WorkdeskShell`, `KPIStripe`, `ActionQueue` osv.)
3. Migrer Markedsføring-workdesken til ny struktur
4. Gjenta for de fem andre workdesks (Innhold er nest mest verdt — har mange tabs nå)
5. Kommandobro (dashbord-redesignet) er allerede på vei i `09-dashboard-strategi.md`
