export type FakturaMottakerType = "Faktura" | "Kvittering";

export type FakturaMottaker = {
  navn: string;
  epost: string;
  type: FakturaMottakerType;
  paa: boolean;
};

export const fakturaMottakere: FakturaMottaker[] = [
  { navn: "Silje Larsen",   epost: "silje@royal-tan.no",    type: "Faktura",    paa: true  },
  { navn: "Marius Olsen",   epost: "marius@royal-tan.no",   type: "Faktura",    paa: true  },
  { navn: "Henrik Vatn",    epost: "regnskap@royal-tan.no", type: "Faktura",    paa: true  },
  { navn: "Anna Bergersen", epost: "anna@royal-tan.no",     type: "Kvittering", paa: false },
];
