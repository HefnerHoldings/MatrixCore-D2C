# MatrixCore: Sentral Indeks & Utviklingsregler

Dette er den sentrale indeksen for prosjektet. Utviklingen av dette systemet styres strengt av prinsippet: **Desentralisert og Kontinuerlig Dokumentasjon ("Index-and-Fetch")**.

## The Loop: Den Ufravikelige Arbeidsflyten
Når man (inkludert AI-assistenter) får en oppgave, skal denne faste rutinen **ALLTID** følges:

1. **Orientering:** Gå alltid først til denne sentrale indeksen (`INDEX.md`). Skann gjennom kartet for å identifisere nøyaktig hvilken del av systemet oppgaven berører.
2. **Målrettet innhenting:** Åpne KUN den eller de få dokumentene indeksen peker til. Resten av systemet ignoreres fullstendig. Dette sikrer at man jobber med 100% relevant kontekst, uten "støy" fra andre systemer.
3. **Utførelse:** Planlegg og skriv koden basert på de gjeldende reglene og strukturene beskrevet i det spesifikke dokumentet.
4. **Obligatorisk Verifisering og Testing:** Koden er ikke ferdig bare fordi den er skrevet. Før arbeidet kan gå videre, skal funksjonaliteten testes. Kjør kompilatorer (typecheck), sjekk syntax, kjør eksisterende tester, og verifiser logikken. Oppstår det bugs, går man tilbake til Steg 3. **Lever aldri fra deg noe som ikke er bevist funksjonelt.**
5. **Obligatorisk Oppdatering (Kritisk!):** Når koden er bevist feilfri og funksjonell, MÅ dokumentasjonen oppdateres umiddelbart. Hvis du la til en ny fil, endret dataflyt, eller bygget ny funksjonalitet, oppdaterer du det spesifikke dokumentet du leste i Steg 2.
6. **Nytt domene?** Hvis oppgaven bestod i å lage noe helt nytt fra bunnen av, opprett et nytt, isolert dokument for denne modulen, og legg til en ny peker under "Det Sentrale Kartet" i denne filen.

---

## Det Sentrale Kartet (Domener & Moduler)

- **[Systemarkitektur & Kjernestruktur](file:///C:/Dev/Template%20preview/MatrixCore-D2C/SYSTEM_ARCHITECTURE.md)**
  Beskriver overordnet databasestruktur, tech-stack (Express, React, Drizzle), multitenancy (WaaS), og hvordan plattformen er bygget opp på tvers.

- **[E-commerce Spesifikasjon](file:///C:/Dev/Template%20preview/MatrixCore-D2C/ECOMMERCE_SPEC.md)**
  Inneholder regler og domenekunnskap for alt relatert til nettbutikk: produkter, ordrer, fraud-håndtering, abonnementslogikk og WooCommerce-kompatibilitet.

- **[Innholdssystem (Content & Articles)](file:///C:/Dev/Template%20preview/MatrixCore-D2C/CONTENT_SYSTEM.md)**
  Beskriver systemet for CMS-funksjonalitet: artikler, medieentiteter, redaktør-verktøy, og ruting av innhold via AI.

- **[Temaer & Design System](file:///C:/Dev/Template%20preview/MatrixCore-D2C/THEMES.md)**
  Dokumenterer frontend-styling, temabyggeren, Tailwind-konfigurasjon og NerveShell-komponentstrukturen.

- **[Eksterne Markedsplasser (Amazon & eBay)](file:///C:/Dev/Template%20preview/MatrixCore-D2C/EXTERNAL_MARKETPLACES.md)**
  Dokumenterer synkroniseringsmotoren som kobler matrix-core tenanter med Amazon SP-API og eBay for automatisert ordre og produkt sync.

- **[WaaS Server Hosting (Hetzner, DO)](file:///C:/Dev/Template%20preview/MatrixCore-D2C/WAAS_HOSTING.md)**
  Dokumenterer server-provisioning og videresalgs-motoren som lar oss spinne opp VPS-er på vegne av leietakere og ta margin.

- **[AI Website Builder](file:///C:/Dev/Template%20preview/MatrixCore-D2C/AI_BUILDER.md)**
  Generativ modell-integrasjon som bygger ferdige butikker fra tekst-prompts.

- **[Agentic Commerce (MCP)](file:///C:/Dev/Template%20preview/MatrixCore-D2C/AGENTIC_COMMERCE.md)**
  Model Context Protocol-server som gjør nettbutikkene tilgjengelig for eksterne AI-agenter.
