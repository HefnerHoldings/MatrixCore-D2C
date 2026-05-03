import type { CSSProperties, ReactNode } from "react";

export interface DemoImage {
  type: "image";
  alt: string;
  background: string;
  emoji?: string;
}

export interface DemoButton {
  type: "button";
  label: string;
  tone?: "primary" | "secondary" | "ghost";
}

export interface DemoStars {
  type: "stars";
  count: number;
  total?: number;
}

export interface DemoList {
  type: "list";
  items: string[];
}

export interface DemoVideo {
  type: "video";
  title: string;
  background: string;
}

export type DemoValue =
  | string
  | DemoImage
  | DemoButton
  | DemoStars
  | DemoList
  | DemoVideo;

const DEMO_DATA: Record<string, DemoValue> = {
  // HeroBlokk
  "hero.title": "Vårens nyheter er her",
  "hero.body":
    "Oppdag friske farger, bærekraftige stoffer og tidløse silhuetter — håndplukket av designerne våre.",
  "hero.eyebrow": "Ny kolleksjon · 2026",
  "hero.cta": { type: "button", label: "Se kolleksjonen", tone: "primary" },
  "hero.image": {
    type: "image",
    alt: "Modell i lys vårjakke",
    background: "linear-gradient(135deg, #fde68a, #f59e0b)",
    emoji: "🌸",
  },
  "hero.media": {
    type: "image",
    alt: "Stemningsbilde fra kampanjen",
    background: "linear-gradient(135deg, #c7d2fe, #6366f1)",
    emoji: "🌿",
  },
  "hero.video": {
    type: "video",
    title: "Bak kulissene · 0:42",
    background: "linear-gradient(135deg, #1e293b, #334155)",
  },

  // USPStripe
  "usp.1": "🚚  Fri frakt over 499 kr",
  "usp.2": "↩️  60 dagers åpent kjøp",
  "usp.3": "🌱  Klimanøytral levering",

  // ProduktGrid (1–5)
  ...Object.fromEntries(
    [
      ["Linskjorte Aurora", "499 kr"],
      ["Strikkegenser Fjord", "799 kr"],
      ["Bukse Stille", "649 kr"],
      ["Sneakers Tindra", "1 199 kr"],
      ["Kåpe Nordlys", "1 899 kr"],
    ].flatMap(([title, pris], idx) => {
      const i = idx + 1;
      return [
        [
          `produkt.${i}.image`,
          {
            type: "image",
            alt: title,
            background: [
              "linear-gradient(135deg, #fce7f3, #ec4899)",
              "linear-gradient(135deg, #d1fae5, #10b981)",
              "linear-gradient(135deg, #dbeafe, #3b82f6)",
              "linear-gradient(135deg, #fef3c7, #f59e0b)",
              "linear-gradient(135deg, #ede9fe, #8b5cf6)",
            ][idx],
            emoji: ["👚", "🧶", "👖", "👟", "🧥"][idx],
          } satisfies DemoImage,
        ],
        [`produkt.${i}.title`, title],
        [`produkt.${i}.pris`, pris],
      ];
    }),
  ),

  // BundleBlokk
  "bundle.komp.1": {
    type: "image",
    alt: "Hudpleie-serum",
    background: "linear-gradient(135deg, #fef3c7, #fbbf24)",
    emoji: "🧴",
  },
  "bundle.komp.2": {
    type: "image",
    alt: "Fuktighetskrem",
    background: "linear-gradient(135deg, #ddd6fe, #8b5cf6)",
    emoji: "🪞",
  },
  "bundle.komp.3": {
    type: "image",
    alt: "Solkrem SPF 50",
    background: "linear-gradient(135deg, #fed7aa, #f97316)",
    emoji: "☀️",
  },
  "bundle.pris": "Pakkepris 749 kr · spar 250 kr",
  "bundle.cta": { type: "button", label: "Legg pakken i kurv", tone: "primary" },

  // KategoriKort (1–3)
  "kategori.1.image": {
    type: "image",
    alt: "Dame",
    background: "linear-gradient(135deg, #fbcfe8, #db2777)",
    emoji: "👗",
  },
  "kategori.1.navn": "Dame",
  "kategori.2.image": {
    type: "image",
    alt: "Herre",
    background: "linear-gradient(135deg, #bfdbfe, #2563eb)",
    emoji: "🧥",
  },
  "kategori.2.navn": "Herre",
  "kategori.3.image": {
    type: "image",
    alt: "Barn",
    background: "linear-gradient(135deg, #bbf7d0, #16a34a)",
    emoji: "🧒",
  },
  "kategori.3.navn": "Barn",

  // SegmentHero (per segment)
  "segment.placeholder.image": {
    type: "image",
    alt: "Generell",
    background: "linear-gradient(135deg, #e2e8f0, #94a3b8)",
    emoji: "🛍",
  },
  "segment.placeholder.title": "Velkommen inn",
  "segment.placeholder.body": "Utforsk utvalget vårt av nyheter og bestselgere.",
  "segment.placeholder.cta": { type: "button", label: "Se utvalget", tone: "primary" },

  "segment.anonym.image": {
    type: "image",
    alt: "Ny besøkende",
    background: "linear-gradient(135deg, #fef3c7, #f59e0b)",
    emoji: "👋",
  },
  "segment.anonym.title": "Velkommen til Nord & Co.",
  "segment.anonym.body":
    "Få 10 % på første kjøp når du melder deg på nyhetsbrevet.",
  "segment.anonym.cta": { type: "button", label: "Bli medlem", tone: "primary" },

  "segment.returnerende.image": {
    type: "image",
    alt: "Returnerende kunde",
    background: "linear-gradient(135deg, #c7d2fe, #4f46e5)",
    emoji: "🔁",
  },
  "segment.returnerende.title": "Velkommen tilbake, Ida",
  "segment.returnerende.body":
    "Vi har plukket nye favoritter basert på det du så på sist.",
  "segment.returnerende.cta": { type: "button", label: "Fortsett å handle", tone: "primary" },

  "segment.abonnent.image": {
    type: "image",
    alt: "Abonnent",
    background: "linear-gradient(135deg, #fde68a, #d97706)",
    emoji: "⭐",
  },
  "segment.abonnent.title": "Hei Ida — VIP-tilgang åpen",
  "segment.abonnent.body":
    "Som medlem får du tidlig tilgang til vårens drop, åpent i 24 timer.",
  "segment.abonnent.cta": { type: "button", label: "Handle VIP-drop", tone: "primary" },

  // AnmeldelsesStripe (1–3)
  "anmeldelse.1.stjerner": { type: "stars", count: 5 },
  "anmeldelse.1.tekst":
    "Helt nydelig kvalitet — sitter perfekt og fargen er akkurat som på bildet.",
  "anmeldelse.1.navn": "Marte H.",
  "anmeldelse.2.stjerner": { type: "stars", count: 5 },
  "anmeldelse.2.tekst":
    "Rask levering og fin innpakning. Kjøper definitivt igjen!",
  "anmeldelse.2.navn": "Jonas R.",
  "anmeldelse.3.stjerner": { type: "stars", count: 4 },
  "anmeldelse.3.tekst":
    "Veldig fornøyd med passformen. Trakk én stjerne for litt lang leveringstid.",
  "anmeldelse.3.navn": "Sofie K.",

  // FAQTrekkspill
  "faq.1.spørsmål": "Hvor lang er leveringstiden?",
  "faq.2.spørsmål": "Hva koster retur?",
  "faq.3.spørsmål": "Kan jeg endre størrelse etter bestilling?",
  "faq.4.spørsmål": "Hvordan vasker jeg ullplaggene?",

  // LojalitetsWidget
  "lojalitet.poeng": "1 240 poeng",
  "lojalitet.nivå": "Nivå: Sølv · 260 poeng til Gull",
  "lojalitet.cta": { type: "button", label: "Løs inn poeng", tone: "secondary" },

  // ExitIntentOverlay
  "exit.title": "Vent litt — 10 % i avskjedsgave",
  "exit.body":
    "Skriv inn e-posten din så sender vi rabattkoden rett i innboksen.",
  "exit.email-input": "din@epost.no",
  "exit.cta": { type: "button", label: "Send meg koden", tone: "primary" },
  "exit.dismiss": { type: "button", label: "Nei takk", tone: "ghost" },

  // CookieBanner
  "cookie.tekst":
    "Vi bruker informasjonskapsler for å gi deg en bedre opplevelse, måle trafikk og personalisere innhold.",
  "cookie.accepter": { type: "button", label: "Godta alle", tone: "primary" },
  "cookie.tilpass": { type: "button", label: "Tilpass", tone: "secondary" },
  "cookie.avvis": { type: "button", label: "Bare nødvendige", tone: "ghost" },

  // Footer
  "footer.kol.1": {
    type: "list",
    items: ["Om oss", "Bærekraft", "Karriere", "Presse"],
  },
  "footer.kol.2": {
    type: "list",
    items: ["Kundeservice", "Frakt & retur", "Størrelsesguide", "Kontakt"],
  },
  "footer.kol.3": {
    type: "list",
    items: ["Personvern", "Vilkår", "Cookies", "Klagebehandling"],
  },
  "footer.nyhetsbrev":
    "Få 10 % rabatt — meld deg på nyhetsbrevet vårt.",
  "footer.copyright": "© 2026 Nord & Co. AS · Org.nr 999 888 777",

  // MegaMeny — desktop kolonner
  "mega.kol.1.tittel": "Dame",
  "mega.kol.1.lenker": {
    type: "list",
    items: ["Nyheter", "Kjoler", "Overdeler", "Bukser", "Yttertøy"],
  },
  "mega.kol.2.tittel": "Herre",
  "mega.kol.2.lenker": {
    type: "list",
    items: ["Nyheter", "Skjorter", "Gensere", "Bukser", "Yttertøy"],
  },
  "mega.kol.3.tittel": "Barn",
  "mega.kol.3.lenker": {
    type: "list",
    items: ["Baby", "Småbarn", "Skolealder", "Sko", "Tilbehør"],
  },
  "mega.kol.4.tittel": "Hjem",
  "mega.kol.4.lenker": {
    type: "list",
    items: ["Sengetøy", "Servise", "Stearinlys", "Tekstiler", "Gaver"],
  },

  // MegaMeny — mobil
  "mobil.toppbar": "🔍  Søk i butikken",
  "mobil.lenke.1": "Dame",
  "mobil.lenke.2": "Herre",
  "mobil.lenke.3": "Barn",
  "mobil.lenke.4": "Hjem",
  "mobil.lenke.5": "Tilbud",

  // QuizSteg
  "quiz.fremdrift": "Steg 2 av 4",
  "quiz.spørsmål": "Hvilken stil passer best til hverdagen din?",
  "quiz.svar.1": { type: "button", label: "Klassisk & tidløs", tone: "secondary" },
  "quiz.svar.2": { type: "button", label: "Sporty & avslappet", tone: "secondary" },
  "quiz.svar.3": { type: "button", label: "Trendy & uttrykksfull", tone: "secondary" },
  "quiz.svar.4": { type: "button", label: "Minimalistisk", tone: "secondary" },
  "quiz.neste": { type: "button", label: "Neste steg", tone: "primary" },

  // KvitteringsBlokk
  "kvittering.takk": "Tusen takk for bestillingen, Ida!",
  "kvittering.ordrenr": "Ordre #NC-204912",
  "kvittering.status": "Status: Pakkes nå",
  "kvittering.linjer": {
    type: "list",
    items: [
      "Linskjorte Aurora · str. M · 499 kr",
      "Strikkegenser Fjord · str. M · 799 kr",
      "Frakt · 0 kr (medlem)",
      "Totalt · 1 298 kr",
    ],
  },
  "kvittering.cta": { type: "button", label: "Spor pakken", tone: "primary" },
};

export function getDemoValue(label: string): DemoValue | undefined {
  return DEMO_DATA[label];
}

export function hasDemoValue(label: string): boolean {
  return label in DEMO_DATA;
}

const BUTTON_TONE_STYLES: Record<NonNullable<DemoButton["tone"]>, CSSProperties> = {
  primary: {
    background: "#0f172a",
    color: "#f8fafc",
    border: "1px solid #0f172a",
  },
  secondary: {
    background: "#ffffff",
    color: "#0f172a",
    border: "1px solid #0f172a",
  },
  ghost: {
    background: "transparent",
    color: "#475569",
    border: "1px solid #cbd5e1",
  },
};

export function renderDemoValue(value: DemoValue): ReactNode {
  if (typeof value === "string") {
    return <span style={{ display: "block", lineHeight: 1.4 }}>{value}</span>;
  }
  if (value.type === "image") {
    return (
      <div
        role="img"
        aria-label={value.alt}
        style={{
          width: "100%",
          height: "100%",
          minHeight: "inherit",
          background: value.background,
          borderRadius: 4,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: 32,
        }}
      >
        {value.emoji ?? ""}
      </div>
    );
  }
  if (value.type === "video") {
    return (
      <div
        style={{
          width: "100%",
          height: "100%",
          minHeight: "inherit",
          background: value.background,
          borderRadius: 4,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "#f8fafc",
          gap: 10,
          fontSize: 14,
          fontWeight: 500,
        }}
      >
        <span style={{ fontSize: 28 }}>▶</span>
        <span>{value.title}</span>
      </div>
    );
  }
  if (value.type === "button") {
    const tone = value.tone ?? "primary";
    return (
      <span
        style={{
          ...BUTTON_TONE_STYLES[tone],
          padding: "8px 16px",
          borderRadius: 6,
          fontSize: 13,
          fontWeight: 500,
          display: "inline-block",
        }}
      >
        {value.label}
      </span>
    );
  }
  if (value.type === "stars") {
    const total = value.total ?? 5;
    return (
      <span style={{ letterSpacing: 2, color: "#f59e0b", fontSize: 16 }}>
        {"★".repeat(value.count)}
        <span style={{ color: "#cbd5e1" }}>
          {"★".repeat(Math.max(0, total - value.count))}
        </span>
      </span>
    );
  }
  if (value.type === "list") {
    return (
      <ul
        style={{
          margin: 0,
          padding: 0,
          listStyle: "none",
          display: "grid",
          gap: 4,
          width: "100%",
          textAlign: "left",
          fontSize: 13,
          color: "#0f172a",
        }}
      >
        {value.items.map((item, i) => (
          <li key={i}>{item}</li>
        ))}
      </ul>
    );
  }
  return null;
}
