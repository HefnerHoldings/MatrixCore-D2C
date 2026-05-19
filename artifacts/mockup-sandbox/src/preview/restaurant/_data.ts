export type BordForm = "rund" | "rektangel" | "kvadrat";

export interface Bord {
  id: string;
  navn: string;
  form: BordForm;
  seter: number;
  x: number;
  y: number;
  status?: "ledig" | "reservert" | "valgt";
}

export interface MenyRett {
  id: string;
  navn: string;
  beskrivelse: string;
  pris: number;
  kategori: "forrett" | "hovedrett" | "dessert" | "drikke";
  allergener?: string[];
}

export const SAL_BORD: Bord[] = [
  { id: "b1", navn: "1", form: "rund", seter: 2, x: 6, y: 8, status: "reservert" },
  { id: "b2", navn: "2", form: "rund", seter: 2, x: 22, y: 8, status: "ledig" },
  { id: "b3", navn: "3", form: "rektangel", seter: 4, x: 44, y: 8, status: "valgt" },
  { id: "b4", navn: "4", form: "rektangel", seter: 4, x: 70, y: 8, status: "ledig" },
  { id: "b5", navn: "5", form: "kvadrat", seter: 4, x: 6, y: 38, status: "ledig" },
  { id: "b6", navn: "6", form: "kvadrat", seter: 4, x: 26, y: 38, status: "reservert" },
  { id: "b7", navn: "7", form: "rund", seter: 6, x: 48, y: 38, status: "ledig" },
  { id: "b8", navn: "8", form: "rektangel", seter: 8, x: 70, y: 38, status: "ledig" },
  { id: "b9", navn: "9", form: "rund", seter: 2, x: 6, y: 70, status: "ledig" },
  { id: "b10", navn: "10", form: "rund", seter: 2, x: 22, y: 70, status: "ledig" },
  { id: "b11", navn: "Bar 1", form: "kvadrat", seter: 2, x: 44, y: 70, status: "reservert" },
  { id: "b12", navn: "Bar 2", form: "kvadrat", seter: 2, x: 60, y: 70, status: "ledig" },
];

export const MENY: MenyRett[] = [
  { id: "m1", navn: "Råmarinert kveite", beskrivelse: "Med fennikel og sitrus", pris: 18500, kategori: "forrett", allergener: ["fisk"] },
  { id: "m2", navn: "Sellerirot-velouté", beskrivelse: "Brent smør og hasselnøtt", pris: 16500, kategori: "forrett", allergener: ["melk", "nøtter"] },
  { id: "m3", navn: "Lammecarré", beskrivelse: "Urtekrust, rotgrønnsaker, demi-glace", pris: 39500, kategori: "hovedrett" },
  { id: "m4", navn: "Torsk fra Lofoten", beskrivelse: "Sprøstekt skinn, ertepuré, beurre blanc", pris: 36500, kategori: "hovedrett", allergener: ["fisk", "melk"] },
  { id: "m5", navn: "Sopprisotto", beskrivelse: "Karl Johan, trøffelolje, parmesan", pris: 28500, kategori: "hovedrett", allergener: ["melk"] },
  { id: "m6", navn: "Sjokoladefondant", beskrivelse: "Vaniljeis og bringebær", pris: 14500, kategori: "dessert", allergener: ["egg", "melk", "gluten"] },
  { id: "m7", navn: "Ostetallerken", beskrivelse: "Tre norske oster, fikenkompott", pris: 16500, kategori: "dessert", allergener: ["melk"] },
  { id: "m8", navn: "Husets aperitif", beskrivelse: "Sparkling med hyllebær", pris: 12500, kategori: "drikke" },
  { id: "m9", navn: "Vinpakke 3 glass", beskrivelse: "Sommelier-utvalg", pris: 49500, kategori: "drikke" },
];

export const TIDS_SPOR = [
  "17:00", "17:30", "18:00", "18:30", "19:00", "19:30", "20:00", "20:30", "21:00",
];
