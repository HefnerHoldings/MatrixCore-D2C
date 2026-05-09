// Task #1965 — Promotion-paraply (R-3): deterministisk stack-matrix.
//
// Hver promotion har en `stackWith`-array (kinds den lar seg
// kombinere med) og en `priority`. To promotions A og B kan stable
// hvis OG bare hvis B.kind ∈ A.stackWith OG A.kind ∈ B.stackWith
// (gjensidig opt-in). Når flere kandidater finnes velger vi greedy
// etter priority desc og dropper de som ikke er pairwise-stack-
// kompatible med settet vi allerede har valgt.
//
// Holdes pure (ingen DB) så den kan brukes både i checkout-pipelinen
// (engangskjøp) og i `computeRenewalPrice` (abo-fornyelse).

import { PROMOTION_STACK_KINDS, type PromotionStackKind } from "@shared/schema";

export interface PromotionRef {
  /** Kind matcher en av PROMOTION_STACK_KINDS — definerer hvilken
   * kategori andre promotions ser denne som når de evaluerer
   * `stackWith`. */
  kind: PromotionStackKind;
  /** Høyere = vinner ved konflikt. Default 0 hvis caller ikke setter. */
  priority: number;
  /** Hvilke kinds denne lar seg kombinere med. Tom liste ⇒ ikke
   * stable med noen (eksklusiv vinner). */
  stackWith: PromotionStackKind[];
  /** Opaque identifier brukt for debug/logging — ikke for matchning. */
  id?: string;
}

/**
 * Returnerer true hvis `a` og `b` gjensidig kan stable. Tom
 * `stackWith` ⇒ promotionen er eksklusiv (kan kun stå alene).
 */
export function canStack(a: PromotionRef, b: PromotionRef): boolean {
  if (!a.stackWith || a.stackWith.length === 0) return false;
  if (!b.stackWith || b.stackWith.length === 0) return false;
  return a.stackWith.includes(b.kind) && b.stackWith.includes(a.kind);
}

/**
 * Greedy stack-policy: sorter kandidater etter priority desc og
 * legg til neste kandidat hvis den er stack-kompatibel med ALLE
 * allerede-valgte. Stable og deterministisk: ved lik priority
 * brytes lik av `id` (alfabetisk) så samme input alltid gir samme
 * output (viktig for replays/audit).
 */
export function combinePromotionsByPriority(
  candidates: PromotionRef[],
): PromotionRef[] {
  const sorted = [...candidates].sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    return (a.id ?? "").localeCompare(b.id ?? "");
  });
  const chosen: PromotionRef[] = [];
  for (const cand of sorted) {
    if (chosen.every((c) => canStack(c, cand))) {
      chosen.push(cand);
    }
  }
  return chosen;
}

/**
 * Default-stackWith for legacy promotions (ingen eksplisitt config).
 * Bevarer eksisterende oppførsel: phase + loyalty + multi_sub stacker
 * fritt (slik computeRenewalPrice allerede gjør i dag).
 */
export const LEGACY_OPEN_STACK: PromotionStackKind[] = [...PROMOTION_STACK_KINDS];
