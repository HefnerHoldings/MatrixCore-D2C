export interface BlockPattern {
  id: string;
  label: string;
  description: string;
  category: "layout" | "content" | "marketing";
  content: any;
}

export const blockPatterns: BlockPattern[] = [
  {
    id: "hero",
    label: "Hero-seksjon",
    description: "Stor overskrift med undertekst og CTA",
    category: "marketing",
    content: [
      { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Din overskrift her" }] },
      { type: "paragraph", content: [{ type: "text", text: "Beskriv produktet eller tjenesten din med en kort, engasjerende tekst som fanger leserens oppmerksomhet." }] },
      {
        type: "ctaWidget",
        attrs: {
          title: "Klar til å starte?",
          description: "Bestill Ditt Produkt med 40% velkomstrabatt.",
          buttonText: "Kom i gang",
          buttonUrl: "/bestill",
          style: "primary",
        },
      },
    ],
  },
  {
    id: "benefits-3col",
    label: "Fordeler (3 kolonner)",
    description: "Tre kolonner med fordeler/funksjoner",
    category: "layout",
    content: {
      type: "columnLayout",
      attrs: { columns: 3 },
      content: [
        {
          type: "columnItem",
          content: [
            { type: "heading", attrs: { level: 3 }, content: [{ type: "text", text: "Fordel 1" }] },
            { type: "paragraph", content: [{ type: "text", text: "Beskriv den første fordelen eller funksjonen her. Vær konkret og fokuser på verdien for leseren." }] },
          ],
        },
        {
          type: "columnItem",
          content: [
            { type: "heading", attrs: { level: 3 }, content: [{ type: "text", text: "Fordel 2" }] },
            { type: "paragraph", content: [{ type: "text", text: "Beskriv den andre fordelen eller funksjonen her. Bruk tall og fakta der det er mulig." }] },
          ],
        },
        {
          type: "columnItem",
          content: [
            { type: "heading", attrs: { level: 3 }, content: [{ type: "text", text: "Fordel 3" }] },
            { type: "paragraph", content: [{ type: "text", text: "Beskriv den tredje fordelen eller funksjonen her. Avslutt med en sterk påstand." }] },
          ],
        },
      ],
    },
  },
  {
    id: "comparison-table",
    label: "Sammenligningstabell",
    description: "Tabell for produkt- eller funksjonssammenligning",
    category: "content",
    content: {
      type: "table",
      content: [
        {
          type: "tableRow",
          content: [
            { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "Funksjon" }] }] },
            { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "Ditt Produkt" }] }] },
            { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "Konkurrent" }] }] },
          ],
        },
        {
          type: "tableRow",
          content: [
            { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Naturlige ingredienser" }] }] },
            { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", marks: [{ type: "bold" }], text: "21 virkestoffer" }] }] },
            { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "3-5 stoffer" }] }] },
          ],
        },
        {
          type: "tableRow",
          content: [
            { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Resultat synlig" }] }] },
            { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", marks: [{ type: "bold" }], text: "2-3 uker" }] }] },
            { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "4-8 uker" }] }] },
          ],
        },
        {
          type: "tableRow",
          content: [
            { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "GMP-sertifisert" }] }] },
            { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", marks: [{ type: "bold" }], text: "Ja" }] }] },
            { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Varierer" }] }] },
          ],
        },
      ],
    },
  },
  {
    id: "testimonial",
    label: "Testimonial",
    description: "Kundesitat med uthevet stil",
    category: "marketing",
    content: [
      { type: "blockquote", content: [{ type: "paragraph", content: [{ type: "text", text: "\"Etter bare 3 uker med Ditt Produkt merket jeg en tydelig forskjell. Huden min har fått en naturlig, sunn glød som jeg aldri har oppnådd med selvbruning.\"" }] }] },
      { type: "paragraph", content: [{ type: "text", marks: [{ type: "bold" }], text: "— Maria K., 34 år, Oslo" }] },
    ],
  },
  {
    id: "faq-section",
    label: "FAQ-seksjon",
    description: "Accordion med vanlige spørsmål",
    category: "content",
    content: [
      { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Ofte stilte spørsmål" }] },
      {
        type: "accordionWidget",
        attrs: {
          items: [
            { title: "Hvor lang tid tar det å se resultater?", content: "De fleste merker en forskjell etter 2-3 uker med daglig bruk. Full effekt oppnås typisk etter 4-6 uker." },
            { title: "Er produktet trygt å bruke?", content: "Ja, alle ingrediensene er naturlige og produktet er GMP-sertifisert. Betakaroten er et provitamin som kroppen regulerer selv." },
            { title: "Kan jeg avbestille abonnementet?", content: "Ja, du kan avbestille når som helst. Ingen bindingstid, ingen skjulte kostnader." },
          ],
        },
      },
    ],
  },
  {
    id: "cta-box",
    label: "CTA-boks",
    description: "Fremhevet handlingsboks med knapp",
    category: "marketing",
    content: {
      type: "ctaWidget",
      attrs: {
        title: "Bestill Ditt Produkt",
        description: "Første måned kun 179 kr. Fri frakt, ingen bindingstid.",
        buttonText: "Bestill nå",
        buttonUrl: "/bestill",
        style: "primary",
      },
    },
  },
  {
    id: "two-columns-text",
    label: "To kolonner (tekst)",
    description: "Todelt layout for innhold side om side",
    category: "layout",
    content: {
      type: "columnLayout",
      attrs: { columns: 2 },
      content: [
        {
          type: "columnItem",
          content: [
            { type: "heading", attrs: { level: 3 }, content: [{ type: "text", text: "Venstre kolonne" }] },
            { type: "paragraph", content: [{ type: "text", text: "Skriv innholdet for venstre side her. Du kan legge til tekst, bilder, lister og mer." }] },
          ],
        },
        {
          type: "columnItem",
          content: [
            { type: "heading", attrs: { level: 3 }, content: [{ type: "text", text: "Høyre kolonne" }] },
            { type: "paragraph", content: [{ type: "text", text: "Skriv innholdet for høyre side her. Perfekt for sammenligning eller parallell informasjon." }] },
          ],
        },
      ],
    },
  },
  {
    id: "info-callout",
    label: "Info-boks",
    description: "Fremhevet informasjonsboks",
    category: "content",
    content: {
      type: "callout",
      attrs: {
        type: "info",
        title: "Visste du?",
        content: "Betakaroten er et naturlig pigment som finnes i gulrøtter, søtpoteter og andre oransje grønnsaker. Kroppen omdanner det til vitamin A etter behov.",
      },
    },
  },
  {
    id: "testimonial-block",
    label: "Kundevurdering",
    description: "Stilisert kundesitat med navn og rolle",
    category: "marketing",
    content: {
      type: "testimonialWidget",
      attrs: {
        quote: "Etter bare 3 uker med Ditt Produkt merket jeg en tydelig forskjell. Huden min har fått en naturlig, sunn glød!",
        name: "Maria K.",
        role: "34 år, Oslo",
        imageUrl: "",
        style: "light",
      },
    },
  },
  {
    id: "pros-cons-block",
    label: "Fordeler / Ulemper",
    description: "To-kolonne liste med fordeler og ulemper",
    category: "content",
    content: {
      type: "prosConsWidget",
      attrs: {
        prosTitle: "Fordeler",
        consTitle: "Ulemper",
        pros: ["Naturlige ingredienser", "Synlige resultater etter 2-3 uker", "GMP-sertifisert produksjon"],
        cons: ["Tar tid å se full effekt", "Kun tilgjengelig online"],
      },
    },
  },
  {
    id: "checklist-block",
    label: "Sjekkliste",
    description: "Interaktiv avkrysningsliste for lesere",
    category: "content",
    content: {
      type: "checklistWidget",
      attrs: {
        title: "Før du bestiller",
        items: [
          { text: "Les ingredienslisten", checked: false },
          { text: "Sjekk eventuelle allergier", checked: false },
          { text: "Velg riktig pakke for ditt behov", checked: false },
        ],
      },
    },
  },
  {
    id: "stats-block",
    label: "Statistikk / Nøkkeltall",
    description: "Fremhevede tall side om side",
    category: "marketing",
    content: {
      type: "statsWidget",
      attrs: {
        items: [
          { value: "50 000+", label: "Fornøyde kunder" },
          { value: "98%", label: "Anbefaler videre" },
          { value: "21", label: "Naturlige virkestoffer" },
        ],
        style: "light",
      },
    },
  },
];
