import { Link } from "wouter";

export interface HubTab {
  id: string;
  label: string;
  href: string;
}

export function HubTabs({
  activeId,
  tabs,
  ariaLabel = "Hub-faner",
}: {
  activeId: string;
  tabs: HubTab[];
  ariaLabel?: string;
}) {
  // Hver "fane" er en egen URL — derfor er semantikken navigasjon, ikke en
  // ARIA-tabwidget. Aktiv lenke markeres med aria-current="page" slik at
  // skjermlesere annonserer den som gjeldende side.
  return (
    <nav
      className="flex items-center gap-1 border-b border-slate-200 -mt-2 mb-4 overflow-x-auto"
      data-testid="hub-tabs"
      aria-label={ariaLabel}
    >
      {tabs.map((t) => {
        const active = t.id === activeId;
        return (
          <Link
            key={t.id}
            href={t.href}
            className={`px-4 py-2 text-[12px] font-medium whitespace-nowrap border-b-2 -mb-px transition-colors ${
              active
                ? "border-blue-600 text-blue-700"
                : "border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300"
            }`}
            data-testid={`tab-hub-${t.id}`}
            aria-current={active ? "page" : undefined}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}

export const ORDRE_HUB_TABS: HubTab[] = [
  { id: "ordre", label: "Ordre", href: "/admin/nettbutikk/ordre" },
  { id: "ref", label: "Refusjoner & returer", href: "/admin/nettbutikk/ref" },
];

export const RABATT_HUB_TABS: HubTab[] = [
  { id: "rabatt", label: "Rabatt-koder", href: "/admin/nettbutikk/rabatt" },
  { id: "gavekort", label: "Gavekort-design", href: "/admin/nettbutikk/gavekort" },
  { id: "gavekort-saldo", label: "Gavekort-saldo", href: "/admin/nettbutikk/gavekort-saldo" },
  // Task #946 — Påminnelses-tekst og terskler for utløpende gavekort.
  { id: "gavekort-paminnelser", label: "Påminnelser", href: "/admin/nettbutikk/gavekort-paminnelser" },
];

export const ABO_HUB_TABS: HubTab[] = [
  { id: "abo", label: "Kunder", href: "/admin/nettbutikk/abo" },
  { id: "abo-kampanjer", label: "Abo-kampanjer", href: "/admin/nettbutikk/abo-kampanjer" },
  { id: "abo-planer", label: "Abo-planer", href: "/admin/nettbutikk/abo-planer" },
];

// Task #966 Fase 2 — Svindel-hub samler tidligere "Svindel-senter" (SALG) +
// "Review-kø" + "Adferds-profiler" + "Signaturer" (RISIKO).
export const SVINDEL_HUB_TABS: HubTab[] = [
  { id: "svindel", label: "Svindel-senter", href: "/admin/nettbutikk/svindel" },
  { id: "review", label: "Review-kø", href: "/admin/nettbutikk/review" },
  { id: "fraud-profiles", label: "Adferds-profiler", href: "/admin/nettbutikk/fraud-profiles" },
  { id: "fraud-signatures", label: "Signaturer", href: "/admin/nettbutikk/fraud-signatures" },
];

// Task #966 Fase 2 — Avstemming-hub samler PSP-avstemming + Bank-matching.
export const AVSTEMMING_HUB_TABS: HubTab[] = [
  { id: "avstemming", label: "PSP-avstemming", href: "/admin/nettbutikk/avstemming" },
  { id: "regnskap-import", label: "Bank-matching", href: "/admin/nettbutikk/regnskap-import" },
];

// Task #966 Fase 2 — Lager-hub samler Lager + Innkjøps-ordrer + Pris-import.
// Bundles & kit forblir egen rad (produkt-konstruksjon, ikke forsyning).
export const LAGER_HUB_TABS: HubTab[] = [
  { id: "lager", label: "Lager", href: "/admin/nettbutikk/lager" },
  { id: "innkjop", label: "Innkjøps-ordrer", href: "/admin/nettbutikk/innkjop" },
  { id: "pris-import", label: "Pris-import", href: "/admin/nettbutikk/pris-import" },
];
