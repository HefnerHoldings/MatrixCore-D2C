// Task #772 — DesignChecklistOverlay.
//
// Vises øverst på siden i design-modus (`?design=1`). Skanner DOM-en
// etter `data-design-slot`-noder og rapporterer hvor mange som er
// `configured` vs `placeholder`, samt en liste over hva som mangler.
//
// Bevisst lett: ingen state-management, ingen API-kall — den leser kun
// hva sidene allerede har deklarert via DesignSlot.

import { useEffect, useState } from "react";
import { isDesignMode, listDesignSlots } from "./DesignSlot";

interface SlotInfo {
  id: string;
  label: string;
  status: "configured" | "placeholder";
}

function readLabelFor(id: string): string {
  if (typeof document === "undefined") return id;
  const node = document.querySelector(`[data-design-slot="${id}"]`);
  if (!node) return id;
  // Vi tar første tekstnode-strofe i header-stripen som rendres øverst
  // i hvert slot. Hvis noden ikke har label-stripe, faller vi tilbake
  // til id-en så listen aldri blir tom.
  const labelNode = node.querySelector("div > span");
  return labelNode?.textContent?.trim() || id;
}

export interface DesignChecklistOverlayProps {
  /** Override design-modus-deteksjon (snapshot/test-bruk). */
  forceDesignMode?: boolean;
}

export function DesignChecklistOverlay({ forceDesignMode }: DesignChecklistOverlayProps = {}) {
  const [active] = useState<boolean>(() => forceDesignMode ?? isDesignMode());
  const [slots, setSlots] = useState<SlotInfo[]>([]);

  useEffect(() => {
    if (!active) return;
    if (typeof document === "undefined") return;

    let scheduled = false;
    function scan() {
      scheduled = false;
      const found = listDesignSlots(document).map((s) => ({
        id: s.id,
        label: readLabelFor(s.id),
        status: s.status,
      }));
      setSlots(found);
    }
    function schedule() {
      if (scheduled) return;
      scheduled = true;
      // Mikrotask gir batching av mange samtidige DOM-mutasjoner (typisk
      // ved async SDK-load eller route-skift som monterer mange slots
      // samtidig).
      Promise.resolve().then(scan);
    }

    // Første scan etter mount.
    schedule();

    // Re-scan ved DOM-endringer (slots som monteres etter SDK-load,
    // pages som mountes via wouter route-skift, conditional rendering
    // av seksjoner osv.).
    const observer = new MutationObserver(() => schedule());
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-design-slot", "data-design-status"],
    });

    // popstate dekker tilbake/frem-navigering. Wouter sin pushState ved
    // klikk monterer/avmonterer routes i DOM-en, som MutationObseveren
    // allerede plukker opp — så vi trenger ikke patche history.
    window.addEventListener("popstate", schedule);

    return () => {
      observer.disconnect();
      window.removeEventListener("popstate", schedule);
    };
  }, [active]);

  if (!active) return null;

  const total = slots.length;
  const configured = slots.filter((s) => s.status === "configured").length;
  const missing = slots.filter((s) => s.status === "placeholder");

  return (
    <aside
      data-testid="design-checklist-overlay"
      data-design-total={total}
      data-design-configured={configured}
      style={{
        border: "1px solid #b07aff",
        background: "#f7f3ff",
        borderRadius: 8,
        padding: "10px 14px",
        margin: "0 0 16px",
        fontSize: 13,
        color: "#3d1f7a",
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 6,
          fontWeight: 600,
        }}
      >
        <span>Design-modus</span>
        <span data-testid="design-checklist-counter">
          {configured}/{total} designet
        </span>
      </div>
      {missing.length > 0 ? (
        <div>
          <div style={{ marginBottom: 4 }}>Du må designe:</div>
          <ul
            data-testid="design-checklist-missing"
            style={{ margin: 0, paddingLeft: 18 }}
          >
            {missing.map((s) => (
              <li key={s.id} data-testid={`design-checklist-item-${s.id}`}>
                {s.label} <em style={{ color: "#7a5fc0" }}>(placeholder)</em>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div data-testid="design-checklist-done">Alle slots er konfigurert ✓</div>
      )}
    </aside>
  );
}
