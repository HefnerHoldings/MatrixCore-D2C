// Task #846 — Hjelper for A/B-emnefelt-tester på survey-invitasjoner.
//
// En undersøkelse kan deklarere subject-varianter i `surveys.config.subjectVariants`
// (en liste med `{ key, weight, subject }`). Hvis listen finnes velger vi
// deterministisk ut én variant per (surveyId, mottaker) ved å hash-mappe
// e-post (eller telefon) modulo summen av vektene. Det betyr at samme
// mottaker alltid får samme variant — viktig hvis vi sender retries — og at
// fordelingen følger vekten over tid.
//
// Hvis ingen varianter er deklarert returnerer vi `{ key: "default" }` slik
// at rapporten har en stabil baseline-rad å vise.

import { createHash } from "node:crypto";

export interface SubjectVariantConfig {
  key: string;
  weight: number;
  subject: string;
}

export interface PickedVariant {
  key: string;
  subject: string | null;
}

function parseVariants(configRaw: unknown): SubjectVariantConfig[] {
  if (!configRaw || typeof configRaw !== "object") return [];
  const list = (configRaw as { subjectVariants?: unknown }).subjectVariants;
  if (!Array.isArray(list)) return [];
  const out: SubjectVariantConfig[] = [];
  for (const v of list) {
    if (!v || typeof v !== "object") continue;
    const key = String((v as { key?: unknown }).key ?? "").trim();
    const subject = String((v as { subject?: unknown }).subject ?? "").trim();
    const weight = Number((v as { weight?: unknown }).weight ?? 1);
    if (!key || !subject) continue;
    out.push({ key, subject, weight: Number.isFinite(weight) && weight > 0 ? weight : 1 });
  }
  return out;
}

export function pickSubjectVariant(args: {
  surveyConfig: unknown;
  recipientKey: string;
}): PickedVariant {
  const variants = parseVariants(args.surveyConfig);
  if (variants.length === 0) return { key: "default", subject: null };
  const totalWeight = variants.reduce((a, v) => a + v.weight, 0);
  const hash = createHash("sha1").update(`${args.recipientKey}`).digest();
  // Bruk de første 4 bytes av sha1 som usignet 32-bit int for stabil bucketing.
  const bucket = hash.readUInt32BE(0) % totalWeight;
  let acc = 0;
  for (const v of variants) {
    acc += v.weight;
    if (bucket < acc) return { key: v.key, subject: v.subject };
  }
  const last = variants[variants.length - 1];
  return { key: last.key, subject: last.subject };
}
