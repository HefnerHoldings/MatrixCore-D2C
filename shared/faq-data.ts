export interface FaqItem {
  question: string;
  answer: string;
  category: "subscription" | "shipping" | "payment" | "product";
}

export interface FaqBrandContext {
  brandName: string;
  supportEmail: string;
  returnAddress: string;
  returnFee: string;
}

export const getFaqs = (ctx: FaqBrandContext): FaqItem[] => [
  {
    question: "Kan jeg bestille enkeltprodukt uten abonnement?",
    answer: "Produktene selges kun som abonnement, men uten bindingstid. Hvis du ikke ønsker flere pakker etter første bestilling, må du si opp innen 14 dager fra fakturadato.",
    category: "subscription"
  },
  {
    question: "Hvordan sier jeg opp abonnementet?",
    answer: `Oppsigelse må skje innen 14 dager etter fakturadato. Du kan si opp ved å sende e-post til ${ctx.supportEmail}. Ved for sen oppsigelse forplikter du deg til å motta neste planlagte levering før abonnementet opphører.`,
    category: "subscription"
  },
  {
    question: "Jeg bestilte samme produkt to ganger, har jeg to abonnement?",
    answer: "Nei, det er kun mulig å ha ett abonnement per kunde, per produkt. Hvis du har registrert lik informasjon (navn, adresse, e-post, tlf) på begge bestillingene, vil systemet kun registrere ett aktivt abonnement.",
    category: "subscription"
  },
  {
    question: "Hvorfor fikk jeg en pakke etter jeg sa opp?",
    answer: "Vi har en oppsigelsesfrist på 14 dager etter fakturadato. Hvis oppsigelsen kom etter denne fristen, eller ordren allerede var klargjort for utsendelse, kan du motta en siste leveranse. Denne leveransen må betales i henhold til vilkårene.",
    category: "subscription"
  },
  {
    question: "Hvor lang er leveringstiden?",
    answer: "Første pakke har inntil 2 ukers leveringstid. Påfølgende pakker i abonnementet sendes ut med 80-90 dagers mellomrom (da hver pakke inneholder 90 dagers forbruk), slik at du mottar ny pakke før du går tom. Normal leveringstid etter utsendelse er 3-10 dager.",
    category: "shipping"
  },
  {
    question: "Jeg har ikke mottatt ordrebekreftelse?",
    answer: "Ordrebekreftelse sendes automatisk til e-posten du oppga. Sjekk spam/søppelpost. Hvis du kom til 'takk for kjøpet'-siden, er bestillingen registrert. Kontakt oss hvis du trenger en ny kopi.",
    category: "shipping"
  },
  {
    question: "Pakken kommer ikke frem, hva gjør jeg?",
    answer: "Hvis pakken ikke dukker opp, kan det skyldes at postkassen var full, låst eller dårlig merket. Du plikter å gi beskjed til oss om savnet leveranse innen rimelig tid, ellers vil betalingskravet opprettholdes. Sjekk også at du har registrert korrekt adresse.",
    category: "shipping"
  },
  {
    question: "Kan jeg angre kjøpet?",
    answer: "Du har 14 dagers ubetinget angrerett på den første forsendelsen. Pakken må returneres intakt i original emballasje, og du må dekke returporto. Angreretten gjelder kun ved avtaleinngåelse (første pakke), ikke på videre abonnementspakker.",
    category: "subscription"
  },
  {
    question: "Hvor sender jeg retur?",
    answer: `Returer sendes til: ${ctx.returnAddress}. Husk at retur av pakker utenfor angrerett (f.eks. ved nektet mottak eller uavhentet pakke) medfører et returgebyr på ${ctx.returnFee}.`,
    category: "shipping"
  },
  {
    question: "Hvordan betaler jeg?",
    answer: "Faktura sendes alltid sammen med produktet. Betal innen forfallsdato for å unngå gebyrer.",
    category: "payment"
  },
  {
    question: "Adresseendring",
    answer: `Du må melde adresseendring til oss så raskt som mulig på ${ctx.supportEmail}. Kostnader ved forsendelser sendt til feil adresse (f.eks. portogebyr på 79 kr for ny utsendelse) må dekkes av deg som kunde.`,
    category: "shipping"
  },
  {
    question: `Hva inneholder ${ctx.brandName}?`,
    answer: `${ctx.brandName} inneholder virkestoffer som bidrar til en sunn kropp innenfra. Produktet er et kosttilskudd og skal tas daglig for best effekt. Se pakningsvedlegget for fullstendig innholdsfortegnelse og anbefalt dosering.`,
    category: "product"
  },
  {
    question: `Hvordan bruker jeg ${ctx.brandName}?`,
    answer: "Ta anbefalt dose daglig, helst til et måltid for bedre opptak. Effekten bygger seg opp gradvis over tid. Hver pakke inneholder 90 dagers forbruk. Se pakningsvedlegget for detaljert informasjon om dosering.",
    category: "product"
  },
  {
    question: "Jeg har ikke fått svar på e-posten min?",
    answer: `Kundeservice svarer normalt innen 1-3 virkedager (mandag til fredag, kl. 09:00–15:00). Henvendelser registreres fra dato og tid de mottas, ikke når de blir besvart. Hvis du ikke har fått svar, vennligst sjekk følgende: 1) At du har sendt til riktig e-postadresse (${ctx.supportEmail}) uten skrivefeil. 2) Sjekk spam- og søppelpostmappen din, da vårt svar kan ha havnet der. 3) Legg til ${ctx.supportEmail} som en godkjent avsender i din e-postklient.`,
    category: "subscription"
  }
];

export const topicToCategoryMap: Record<string, string[]> = {
  cancel: ["subscription"],
  delivery: ["shipping"],
  return: ["shipping", "subscription"],
  payment: ["payment"],
  product: ["product", "subscription"],
  other: ["subscription", "shipping", "payment", "product"],
};

export const norwegianStopWords = new Set([
  "og", "i", "jeg", "det", "at", "en", "et", "den", "til", "er", "som",
  "på", "de", "med", "han", "av", "ikke", "ikkje", "der", "så", "var",
  "meg", "seg", "men", "ett", "har", "om", "vi", "min", "mitt", "ha",
  "hadde", "hun", "nå", "over", "da", "ved", "fra", "du", "ut", "sin",
  "dem", "oss", "opp", "man", "kan", "hans", "hvor", "eller", "hva",
  "skal", "selv", "sjøl", "her", "alle", "vil", "bli", "ble", "blei",
  "blitt", "kunne", "inn", "når", "være", "kom", "noen", "noe", "ville",
  "dere", "som", "deres", "kun", "ja", "etter", "ned", "skulle", "denne",
  "for", "deg", "si", "sine", "sitt", "mot", "å", "meget", "hvorfor",
  "dette", "disse", "uten", "hvordan", "ingen", "din", "ditt", "blir",
  "samme", "hvilken", "hvilke", "sånn", "inni", "mellom", "vår", "hver",
  "hvem", "vors", "hvis", "både", "bare", "mitt", "vite", "hjelp",
  "hjelpe", "trenger", "lurer", "spørsmål",
]);

export function normalizeText(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[?!.,;:'"()\[\]{}<>\/\\@#$%^&*+=~`]/g, " ")
    .split(/\s+/)
    .filter(w => w.length > 1 && !norwegianStopWords.has(w));
}

export function calculateFaqMatchScore(query: string, faq: FaqItem): number {
  const queryWords = normalizeText(query);
  if (queryWords.length === 0) return 0;

  const questionWords = normalizeText(faq.question);
  const answerWords = normalizeText(faq.answer);
  const allFaqWords = new Set([...questionWords, ...answerWords]);

  let matchCount = 0;
  let questionMatchCount = 0;

  for (const word of queryWords) {
    if (allFaqWords.has(word)) matchCount++;
    if (questionWords.includes(word)) questionMatchCount++;
  }

  const overlapRatio = matchCount / queryWords.length;
  const questionBonus = questionMatchCount / queryWords.length * 0.3;

  return Math.min(overlapRatio + questionBonus, 1.0);
}
