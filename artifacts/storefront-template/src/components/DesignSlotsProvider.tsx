// Task #780 — DesignSlotsProvider.
//
// Henter admin-styrt slot-innhold for én side (surface) og eksponerer det
// via React-context slik at hver `<DesignSlot id="...">` kan slå opp sin
// tekst uten å gjøre eget API-kall. Hvis admin ikke har lagret noe, faller
// fronten tilbake til "tom-skinn"-renderingen som før.
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { sdk } from "@/lib/sdk";
import type { DesignSlotContent } from "@matrixcore/storefront-sdk";

type SlotMap = Record<string, DesignSlotContent>;

interface ContextValue {
  surface: string;
  slots: SlotMap;
}

const DesignSlotsContext = createContext<ContextValue | null>(null);

export interface DesignSlotsProviderProps {
  /** Sidens surface-id, f.eks. "page:home". */
  surface: string;
  /** Pre-loaded slots — brukes i tester for å unngå API-kall. */
  initialSlots?: SlotMap;
  children: ReactNode;
}

export function DesignSlotsProvider({ surface, initialSlots, children }: DesignSlotsProviderProps) {
  const [slots, setSlots] = useState<SlotMap>(initialSlots ?? {});

  useEffect(() => {
    if (initialSlots) return;
    // Defensiv: testene mocker `sdk` per side og trenger ikke kjenne til
    // `getDesignSlots`. Hvis metoden ikke finnes, hopp over hentingen og
    // la fronten falle tilbake til tom-skinn (samme som før Task #780).
    const fn = (sdk as unknown as { getDesignSlots?: (s: string) => Promise<{ slots?: SlotMap }> })
      .getDesignSlots;
    if (typeof fn !== "function") return;
    let cancelled = false;
    Promise.resolve()
      .then(() => fn.call(sdk, surface))
      .then((res) => {
        if (cancelled) return;
        setSlots((res?.slots ?? {}) as SlotMap);
      })
      .catch(() => {
        // Tom-skinn er gyldig fallback — ikke kast ut sluttkunden hvis
        // admin-API-et er nede.
      });
    return () => {
      cancelled = true;
    };
  }, [surface, initialSlots]);

  return (
    <DesignSlotsContext.Provider value={{ surface, slots }}>
      {children}
    </DesignSlotsContext.Provider>
  );
}

/** Returnerer admin-konfigurert innhold for en slot, eller `null`. */
export function useDesignSlotContent(slotId: string): DesignSlotContent | null {
  const ctx = useContext(DesignSlotsContext);
  if (!ctx) return null;
  return ctx.slots[slotId] ?? null;
}
