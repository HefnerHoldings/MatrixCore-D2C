export const adminTooltips: Record<string, Record<string, string>> = {
  dashboard: {
    kontrollsenter: "Oversikt over nøkkeltall for butikken din. Velg periode øverst for å filtrere data. Eksporter rapporter via knappen til høyre.",
    kpiOversikt: "De viktigste tallene for virksomheten din — sidevisninger, besøkende, konverteringer og omsetning for valgt periode.",
    trafikktrender: "Daglig utvikling i sidevisninger, sesjoner og konverteringer. Bruk dette til å identifisere mønstre og sesongeffekter.",
    kildeoversikt: "Hvilke trafikkilder (Google, sosiale medier, direkte) som driver mest besøk og konverteringer.",
    enhetsoversikt: "Fordeling av besøk mellom desktop, mobil og nettbrett. Bruk dette til å optimalisere brukeropplevelsen.",
    kundetrakt: "Visualisering av kundereisen fra landing til kjøp. Identifiser hvor besøkende faller av.",
    maalOgStrategi: "Sett opp forretnings-mål og la AI hjelpe deg med å lage en handlingsplan for å nå dem.",
    handlinger: "Saker som krever din oppmerksomhet — svindelsjekk, artikler til gjennomgang og innholdsplaner.",
  },
  salg: {
    oversikt: "Komplett salgsoversikt med KPIer, kanalytelse, kampanjeanalyse og brukermønstre for valgt periode.",
    ordreliste: "Søk, filtrer og se detaljer på alle ordrer. Klikk på en ordre for å se full kundereise.",
    kunder: "Oversikt over kundebasen din med segmentering — champions, lojale kunder, i faresonen osv.",
    utmAttribusjon: "Sporing av hvilke markedsføringskanaler og kampanjer som genererer ordrer og omsetning.",
    svindel: "Ordrer flagget av svindelsystemet. Gjennomgå og godkjenn eller avvis holdte ordrer.",
  },
  innhold: {
    bibliotek: "Alle artikler og sider i systemet. Opprett, rediger, publiser og administrer innhold herfra.",
    kalender: "Visuell kalendervisning av planlagt og publisert innhold. Dra og slipp for å endre datoer.",
    produksjon: "AI-drevet innholdsproduksjon. Generer artikler, optimaliser for SEO og publiser automatisk.",
    seo: "SEO-analyse og nøkkelordsposisjoner. Se hvilke søkeord du rangerer for og finn muligheter.",
    sider: "Administrer statiske sider som Om oss, FAQ, og andre landingssider.",
  },
  markedsforing: {
    oversikt: "Overordnet markedsføringsstatus med kampanjeytelse, budsjett og AI-anbefalinger.",
    kampanjer: "Opprett og administrer markedsføringskampanjer på tvers av kanaler.",
    annonsestudio: "Bygg Facebook- og Google-annonser med AI-generert tekst og bildeanbefalinger.",
    abTesting: "Kjør A/B-tester på landingssider, annonsetekst og andre elementer for å optimalisere konvertering.",
    maalgrupper: "Definer og administrer målgrupper for målrettet markedsføring og retargeting.",
    nyhetsbrev: "Send nyhetsbrev til abonnenter. Bruk maler, segmentering og automatiserte e-postserier.",
  },
  analyse: {
    trafikk: "Detaljert trafikkanalyse — sidevisninger, sesjoner, bounceRate, konverteringsrater per kilde og side.",
    innholdsytelse: "Se hvilke artikler og sider som presterer best — visninger, tid på side, konverteringer.",
    besokere: "Individuell besøksanalyse med kundereiser, enhetsdata og sesjonsdetaljer.",
    sporing: "Konfigurer og test sporingspixler, UTM-parametere og konverteringshendelser.",
    anmeldelser: "Oversikt over kundevurderinger og anmeldelser med sentimentanalyse.",
  },
  system: {
    drift: "Systemstatus, WooCommerce-synkronisering, e-posttjenester og teknisk helse.",
    innstillinger: "Generelle innstillinger for butikken — konverteringsoppsett, sporingsparametere og API-nøkler.",
    portal: "Administrer brukerroller og tilganger for admin-panelet.",
  },
};

export function getTooltip(section: string, key: string): string {
  return adminTooltips[section]?.[key] ?? "";
}
