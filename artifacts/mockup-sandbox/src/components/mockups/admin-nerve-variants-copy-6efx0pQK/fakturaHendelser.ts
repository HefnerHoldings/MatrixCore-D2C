import { useEffect, useState } from "react";

export type FakturaHendelse = {
  id: string;
  type: "epost-sendt" | "epost-feilet" | "betaling-mottatt" | "purret" | "opprettet";
  tekst: string;
  tidspunkt: string;
  feilmelding?: string;
};

const STORAGE_KEY = "mockup.fakturaHendelser.v1";
const EVENT_NAME = "mockup:fakturaHendelser:changed";

type Store = Record<string, FakturaHendelse[]>;

function readStore(): Store {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Store) : {};
  } catch {
    return {};
  }
}

function writeStore(store: Store): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    window.dispatchEvent(new CustomEvent(EVENT_NAME));
  } catch {
    // ignore quota errors in mockup
  }
}

export function getHendelser(fakturaNr: string): FakturaHendelse[] {
  const store = readStore();
  return store[fakturaNr] ?? [];
}

export function getAlleHendelser(): Store {
  return readStore();
}

export function appendHendelse(fakturaNr: string, h: Omit<FakturaHendelse, "id" | "tidspunkt"> & { tidspunkt?: string }): FakturaHendelse {
  const store = readStore();
  const eksisterende = store[fakturaNr] ?? [];
  const ny: FakturaHendelse = {
    id: `h-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    tidspunkt: h.tidspunkt ?? new Date().toISOString(),
    type: h.type,
    tekst: h.tekst,
    ...(h.feilmelding ? { feilmelding: h.feilmelding } : {}),
  };
  store[fakturaNr] = [ny, ...eksisterende];
  writeStore(store);
  return ny;
}

export function useFakturaHendelser(fakturaNr: string): FakturaHendelse[] {
  const [hendelser, setHendelser] = useState<FakturaHendelse[]>(() => getHendelser(fakturaNr));

  useEffect(() => {
    setHendelser(getHendelser(fakturaNr));
    function refresh() {
      setHendelser(getHendelser(fakturaNr));
    }
    function onStorage(e: StorageEvent) {
      if (e.key === STORAGE_KEY) refresh();
    }
    window.addEventListener(EVENT_NAME, refresh);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(EVENT_NAME, refresh);
      window.removeEventListener("storage", onStorage);
    };
  }, [fakturaNr]);

  return hendelser;
}

export function useAlleFakturaHendelser(): Record<string, FakturaHendelse[]> {
  const [store, setStore] = useState<Record<string, FakturaHendelse[]>>(() => getAlleHendelser());

  useEffect(() => {
    setStore(getAlleHendelser());
    function refresh() {
      setStore(getAlleHendelser());
    }
    function onStorage(e: StorageEvent) {
      if (e.key === STORAGE_KEY) refresh();
    }
    window.addEventListener(EVENT_NAME, refresh);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(EVENT_NAME, refresh);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  return store;
}

export function formatHendelseTid(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString("nb-NO", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export function formatHendelseTidKort(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString("nb-NO", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}
