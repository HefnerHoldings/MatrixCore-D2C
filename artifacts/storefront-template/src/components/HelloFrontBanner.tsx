// Task #638 — Demo-banner for Hello-Front-malen.
//
// Vises ÉN gang øverst på storefronten når VITE_FRONT_SLUG=hello-front
// (eller når URL-parameteren ?demo=1 settes). Forteller besøkende at de
// ser på en demo-instans som driftes fra MatrixCORE-admin, og at all
// data er trygg å bla i / leke med.
//
// I tillegg viser banner-et et utvidbart 4-stegs "kom i gang"-panel som
// guider en ny operatør fra Hello-Front-demoen til en ekte produksjons-
// front. Stegene er statiske og skreddersydde for selv-dokumentasjon.
//
// Bevisst lavt support-fotavtrykk:
//   - Ingen state-håndtering, ingen toast-bibliotek.
//   - Bruker `sessionStorage` slik at avvising holder seg innen
//     samme fane uten å forplante seg til nye besøkende.
//   - Ingen nett-kall — alle tekster er statiske bokmål.
//
// Skjult fra admin:
//   - Hvis URL-parameteren `?hideHello=1` settes, eller hvis
//     `localStorage["hello-front-banner-admin-off"]="1"` er satt, vises
//     banner-et ALDRI. Dette gir admin et globalt på/av-bryter uten å
//     trenge en database-kolonne. Lokal-bryteren kan slås av igjen
//     ved å fjerne nøkkelen fra localStorage.

import { useEffect, useMemo, useState } from "react";

const SESSION_KEY = "hello-front-banner-dismissed";
const ADMIN_TOGGLE_KEY = "hello-front-banner-admin-off";
const HELLO_SLUGS = new Set(["hello-front", "storefront-demo-merke"]);

const GUIDE_STEPS: ReadonlyArray<{ title: string; body: string }> = [
  {
    title: "1. Bla rundt i demo-en",
    body: "Klikk gjennom produkter, kategorier og en ekte handlekurv. Ingenting belastes — alle priser og kunder er demo-data.",
  },
  {
    title: "2. Åpne Temaer i admin",
    body: "Gå til matrixCORE → MatrixCore → Temaer. Der ligger Hello-Front og knappen «Lag kopi» som lager en blank kopi til deg.",
  },
  {
    title: "3. Lag din egen kopi",
    body: "Velg slug, navn og primær-farge. CLI-en scripts/create-front.ts gjør det samme fra terminal hvis du foretrekker det.",
  },
  {
    title: "4. Tøm demo-data og lansér",
    body: "Når kopien er klar trykker du «Tøm demo-data» — kun rader merket [hello-front demo] forsvinner. Real-data står urørt.",
  },
];

function shouldShow(): boolean {
  if (typeof window === "undefined") return false;
  if (sessionStorage.getItem(SESSION_KEY) === "1") return false;
  if (localStorage.getItem(ADMIN_TOGGLE_KEY) === "1") return false;
  const params = new URLSearchParams(window.location.search);
  if (params.get("hideHello") === "1") {
    // Persistér admin-bryter for fremtidige besøk fra samme nettleser.
    localStorage.setItem(ADMIN_TOGGLE_KEY, "1");
    return false;
  }
  if (params.get("demo") === "1") return true;
  const envSlug = (import.meta as { env?: { VITE_FRONT_SLUG?: string } }).env?.VITE_FRONT_SLUG;
  if (envSlug && HELLO_SLUGS.has(envSlug)) return true;
  return false;
}

export function HelloFrontBanner() {
  const [visible, setVisible] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    setVisible(shouldShow());
  }, []);

  const guideSteps = useMemo(() => GUIDE_STEPS, []);

  if (!visible) return null;

  return (
    <aside
      role="status"
      data-testid="banner-hello-front"
      style={{
        border: "1px solid #d9d9d9",
        background: "#fafaf7",
        color: "#333",
        padding: "0.75rem 1rem",
        margin: "0 0 1rem 0",
        fontSize: "0.95em",
      }}
    >
      <div
        style={{
          display: "flex",
          gap: "1rem",
          alignItems: "flex-start",
          justifyContent: "space-between",
        }}
      >
        <div>
          <strong style={{ display: "block", marginBottom: "0.25rem" }}>
            Du ser på en Hello-Front demo
          </strong>
          <span style={{ opacity: 0.85 }}>
            Alle produkter, kunder og bestillinger er demo-data fra MatrixCORE-admin.
            Trygt å klikke rundt — ingen ekte transaksjoner skjer.
          </span>
        </div>
        <div style={{ display: "flex", gap: "0.5rem", flexShrink: 0 }}>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            data-testid="button-hello-front-toggle-guide"
            aria-expanded={expanded}
            style={{
              border: "1px solid #c8c8c8",
              background: "#fff",
              color: "#333",
              padding: "0.25rem 0.75rem",
              fontSize: "0.85em",
              cursor: "pointer",
            }}
          >
            {expanded ? "Skjul guide" : "Vis 4-stegs guide"}
          </button>
          <button
            type="button"
            onClick={() => {
              sessionStorage.setItem(SESSION_KEY, "1");
              setVisible(false);
            }}
            data-testid="button-hello-front-dismiss"
            style={{
              border: "1px solid #c8c8c8",
              background: "#fff",
              color: "#333",
              padding: "0.25rem 0.75rem",
              fontSize: "0.85em",
              cursor: "pointer",
            }}
          >
            Skjul
          </button>
        </div>
      </div>
      {expanded && (
        <ol
          data-testid="list-hello-front-guide"
          style={{
            marginTop: "0.75rem",
            paddingLeft: "1.25rem",
            display: "grid",
            gap: "0.4rem",
          }}
        >
          {guideSteps.map((step) => (
            <li key={step.title} data-testid={`item-hello-front-guide-${step.title.split(".")[0]}`}>
              <strong>{step.title}.</strong>{" "}
              <span style={{ opacity: 0.85 }}>{step.body}</span>
            </li>
          ))}
          <li style={{ listStyle: "none", marginTop: "0.4rem", opacity: 0.7, fontSize: "0.85em" }}>
            Tips for admin: legg til <code>?hideHello=1</code> i URL-en for å skjule banner-et
            permanent for denne nettleseren.
          </li>
        </ol>
      )}
    </aside>
  );
}
