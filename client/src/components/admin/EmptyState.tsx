// Task #638 — Felles tom-tilstand for admin-sider.
//
// Et "Hello-World"-prinsipp for matrixCORE: hver tomme admin-flate skal
// fortelle brukeren (eller en agent) HVA siden gjør, HVA den brukes til,
// HVORDAN man kommer i gang og HVOR i admin-strukturen den hører hjemme —
// med et synlig "Lag demo-data"-tilbud når Hello-Front-seeden er aktiv.
//
// Innholdet for hver side hentes fra `client/src/lib/admin-empty-states.ts`,
// slik at språket er konsistent og lett å revidere uten å pirke i sidene.

import { ReactNode } from "react";

export interface EmptyStateUseCase {
  title: string;
  body?: string;
}

export interface EmptyStateSetupStep {
  label: string;
  /** Valgfri lenke (klikkes som intern admin-rute eller dokument-anker). */
  href?: string;
  /** Hjelpe-tekst som vises bleknet under steget. */
  hint?: string;
}

export interface EmptyStateContent {
  title: string;
  oneLineWhat: string;
  useCases: EmptyStateUseCase[];
  setupSteps: EmptyStateSetupStep[];
  /** Brødsmule som "matrixCORE → Innhold → Artikler". */
  adminPath: string;
  /** Lite ikon eller tegn som passer over headeren (1–2 unicode-tegn). */
  illustration?: string;
}

export interface EmptyStateProps extends EmptyStateContent {
  /** Aksjons-knapp øverst til høyre (typisk "Ny x"). */
  primaryAction?: {
    label: string;
    onClick: () => void;
    testId?: string;
  };
  /** Sekundære knapper (f.eks. "Lag demo-data"). */
  secondaryActions?: Array<{
    label: string;
    onClick: () => void;
    testId?: string;
  }>;
  /** Ekstra innhold under stegene (f.eks. en kort link-rad). */
  footer?: ReactNode;
  /** Test-id-prefiks så hver bruk får unike id-er. */
  testIdPrefix?: string;
}

/**
 * Selv-dokumenterende tom-tilstand for admin-sider.
 *
 * Layout:
 *   ┌────────────────────────────────────────────────┐
 *   │ ◇  matrixCORE → Innhold → Artikler             │
 *   │ Artikler                                       │
 *   │ Her holder du alt redaksjonelt innhold samlet. │
 *   │                                                │
 *   │ HVA KAN DU BRUKE DENNE SIDEN TIL               │
 *   │  • Publisere og oppdatere artikler             │
 *   │  • Følge med på SEO- og LLM-score              │
 *   │                                                │
 *   │ KOM I GANG                                     │
 *   │  1. Velg "Ny artikkel"                         │
 *   │  2. ...                                        │
 *   │                                                │
 *   │  [ Ny artikkel ]   [ Lag demo-data ]           │
 *   └────────────────────────────────────────────────┘
 */
export function EmptyState({
  title,
  oneLineWhat,
  useCases,
  setupSteps,
  adminPath,
  illustration = "◇",
  primaryAction,
  secondaryActions,
  footer,
  testIdPrefix = "empty-state",
}: EmptyStateProps) {
  return (
    <div
      className="border border-stone-200 bg-white px-8 py-9"
      data-testid={testIdPrefix}
    >
      <div className="flex flex-col gap-1 mb-6">
        <div
          className="text-[10px] font-mono uppercase tracking-[0.18em] text-stone-500"
          data-testid={`${testIdPrefix}-path`}
        >
          {adminPath}
        </div>
        <div className="flex items-baseline gap-2">
          <span className="text-stone-400 text-base" aria-hidden>
            {illustration}
          </span>
          <h2
            className="text-xl font-medium text-stone-900"
            data-testid={`${testIdPrefix}-title`}
          >
            {title}
          </h2>
        </div>
        <p
          className="text-sm text-stone-700 max-w-2xl"
          data-testid={`${testIdPrefix}-what`}
        >
          {oneLineWhat}
        </p>
      </div>

      <div className="grid gap-8 md:grid-cols-2 mb-6">
        <section data-testid={`${testIdPrefix}-usecases`}>
          <div className="text-[10px] font-mono uppercase tracking-[0.18em] text-stone-500 mb-2">
            Hva kan du bruke siden til
          </div>
          <ul className="space-y-2">
            {useCases.map((u, i) => (
              <li
                key={`${i}-${u.title}`}
                className="text-[13px] text-stone-800 leading-snug"
                data-testid={`${testIdPrefix}-usecase-${i}`}
              >
                <span className="font-medium">{u.title}</span>
                {u.body ? (
                  <span className="text-stone-600"> — {u.body}</span>
                ) : null}
              </li>
            ))}
          </ul>
        </section>

        <section data-testid={`${testIdPrefix}-steps`}>
          <div className="text-[10px] font-mono uppercase tracking-[0.18em] text-stone-500 mb-2">
            Slik kommer du i gang
          </div>
          <ol className="space-y-2">
            {setupSteps.map((s, i) => (
              <li
                key={`${i}-${s.label}`}
                className="text-[13px] text-stone-800 leading-snug flex gap-2"
                data-testid={`${testIdPrefix}-step-${i}`}
              >
                <span className="font-mono text-stone-400 tabular-nums shrink-0 w-4">
                  {i + 1}.
                </span>
                <span>
                  {s.href ? (
                    <a
                      href={s.href}
                      className="underline decoration-stone-300 hover:decoration-stone-700"
                    >
                      {s.label}
                    </a>
                  ) : (
                    s.label
                  )}
                  {s.hint ? (
                    <span className="block text-[12px] text-stone-500 mt-0.5">
                      {s.hint}
                    </span>
                  ) : null}
                </span>
              </li>
            ))}
          </ol>
        </section>
      </div>

      {(primaryAction || secondaryActions?.length) && (
        <div className="flex flex-wrap items-center gap-2 pt-4 border-t border-stone-100">
          {primaryAction ? (
            <button
              type="button"
              onClick={primaryAction.onClick}
              className="bg-stone-900 text-white text-[13px] px-4 py-1.5 hover:bg-stone-700"
              data-testid={primaryAction.testId ?? `${testIdPrefix}-primary`}
            >
              {primaryAction.label}
            </button>
          ) : null}
          {secondaryActions?.map((a, i) => (
            <button
              key={`${i}-${a.label}`}
              type="button"
              onClick={a.onClick}
              className="border border-stone-300 bg-white text-stone-800 text-[13px] px-3 py-1.5 hover:bg-stone-50"
              data-testid={a.testId ?? `${testIdPrefix}-secondary-${i}`}
            >
              {a.label}
            </button>
          ))}
        </div>
      )}

      {footer ? (
        <div className="pt-4 mt-4 border-t border-stone-100 text-[12px] text-stone-600">
          {footer}
        </div>
      ) : null}
    </div>
  );
}
