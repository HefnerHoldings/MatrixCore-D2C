import type { WidgetSuggestion, WidgetType, WidgetPosition } from "@shared/schema";

// ----------------------------------------------------------------------------
// Smart widget recommender — analyserer ferdiggenerert artikkel-HTML og
// foreslår hvor eksisterende editor-widgets kan plasseres. Heuristisk og
// raskt; bruker IKKE LLM. Reglene speiler de 12 eksisterende widget-typene.
// ----------------------------------------------------------------------------

// ----------------------------------------------------------------------------
// Kanonisk DOM-signatur per widget — speiler det Tiptap-utvidelsene faktisk
// parser (se client/src/components/editor-widgets/*.tsx). De fleste widgets
// bruker `data-type="<widgetType>"` (TOC, Stats, Akkordion, ProsCons, Callout,
// Checklist, CTA, Related, Testimonial), men tre widgets bruker den eldre
// `data-widget="..."`-attributten med en kort verdi:
//   - embed-widget       → div[data-widget="embed"]
//   - image-gallery-w.   → div[data-widget="image-gallery"]
//   - column-layout      → div[data-widget="columns"]
// Denne registreringen er kilden-til-sannhet for både eksisterende-deteksjon
// og injeksjons-HTML, slik at auto-injiserte noder faktisk gjenkjennes av
// editor-parserne (Task #637 review-runde 6 fix).
type WidgetDomSignature = {
  attr: "data-type" | "data-widget";
  value: string;
};

export const WIDGET_DOM_REGISTRY: Record<WidgetType, WidgetDomSignature> = {
  "toc-widget":              { attr: "data-type",   value: "toc-widget" },
  "stats-widget":            { attr: "data-type",   value: "stats-widget" },
  "accordion-widget":        { attr: "data-type",   value: "accordion-widget" },
  "pros-cons-widget":        { attr: "data-type",   value: "pros-cons-widget" },
  "callout":                 { attr: "data-type",   value: "callout" },
  "checklist-widget":        { attr: "data-type",   value: "checklist-widget" },
  "cta-widget":              { attr: "data-type",   value: "cta-widget" },
  "related-content-widget":  { attr: "data-type",   value: "related-content-widget" },
  "testimonial-widget":      { attr: "data-type",   value: "testimonial-widget" },
  "image-gallery-widget":    { attr: "data-widget", value: "image-gallery" },
  "embed-widget":            { attr: "data-widget", value: "embed" },
  "column-layout":           { attr: "data-widget", value: "columns" },
};

// Reverskart for `findExistingWidgetTypes`: matcher en attributtverdi tilbake
// til den kanoniske `WidgetType`-strengen vi bruker i suggestion-objekter.
const REVERSE_DOM_REGISTRY: { attr: "data-type" | "data-widget"; value: string; widgetType: WidgetType }[] =
  (Object.entries(WIDGET_DOM_REGISTRY) as [WidgetType, WidgetDomSignature][])
    .map(([widgetType, sig]) => ({ ...sig, widgetType }));

export interface RecommendOptions {
  /** Eksisterende widgets i artikkelen (data-type-strings). Brukes for å
   *  unngå å foreslå duplikater. */
  existingWidgetTypes?: Set<string>;
  /** Terskel for hva som regnes som "auto-injiser". Standard 0.8. */
  autoInjectThreshold?: number;
}

interface H2Match {
  index: number;
  pos: number;
  endPos: number;
  heading: string;
  /** Tekst-kropp under denne H2 frem til neste H2 (eller slutten) */
  body: string;
}

function stripTags(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function findH2s(html: string): H2Match[] {
  const re = /<h2[^>]*>([\s\S]*?)<\/h2>/gi;
  const matches: H2Match[] = [];
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(html)) !== null) {
    matches.push({
      index: i++,
      pos: m.index,
      endPos: m.index + m[0].length,
      heading: stripTags(m[1]),
      body: "",
    });
  }
  for (let k = 0; k < matches.length; k++) {
    const start = matches[k].endPos;
    const end = k + 1 < matches.length ? matches[k + 1].pos : html.length;
    matches[k].body = stripTags(html.slice(start, end));
  }
  return matches;
}

/** Finn eksisterende widgets i HTML basert på den kanoniske DOM-signaturen
 *  (både `data-type="..."` og `data-widget="..."`-noder). Returnerer settet
 *  av matchende `WidgetType`-strenger slik at duplikat-deteksjonen i
 *  `recommendWidgets` virker uavhengig av om widgetene ble lagt inn av
 *  recommenderen vår eller manuelt fra editor-utvidelsene. */
export function findExistingWidgetTypes(html: string): Set<string> {
  const found = new Set<string>();
  const dataTypeRe = /data-type="([^"]+)"/g;
  const dataWidgetRe = /data-widget="([^"]+)"/g;
  let m: RegExpExecArray | null;
  while ((m = dataTypeRe.exec(html)) !== null) {
    const hit = REVERSE_DOM_REGISTRY.find(r => r.attr === "data-type" && r.value === m![1]);
    if (hit) found.add(hit.widgetType);
  }
  while ((m = dataWidgetRe.exec(html)) !== null) {
    const hit = REVERSE_DOM_REGISTRY.find(r => r.attr === "data-widget" && r.value === m![1]);
    if (hit) found.add(hit.widgetType);
  }
  return found;
}

const FAQ_HEADING_RE = /(ofte\s+stilte\s+spørsmål|spørsmål\s+og\s+svar|FAQ\b)/i;
const QUESTION_HEADING_RE = /\?\s*$/;
const PROS_CONS_RE = /(fordeler\s+og\s+ulemper|fordeler|ulemper)/i;
const COMPARISON_RE = /(sammenli|vs\.?|versus|forskjell\s+mellom)/i;
const CTA_RE = /(prøv\s+gratis|kontakt\s+oss|bestill\s+nå|registrer\s+deg|abonner|kjøp\s+nå|meld\s+deg\s+på)/i;
const TESTIMONIAL_RE = /(kunde\s*sier|anbefaling\s+fra|erfaring\s+med|brukeranmeldelse|sitat:)/i;
const NUMBERED_LIST_RE = /<ol\b/i;
const CHECKLIST_HEADING_RE = /(sjekkliste|huskeliste|tips\s+for|slik\s+gjør\s+du)/i;
const EMBED_HINT_RE = /(youtube\.com|youtu\.be|vimeo\.com|spotify\.com\/embed)/i;
const RELATED_HEADING_RE = /(relatert|les\s+også|se\s+også|videre\s+lesning)/i;

/** Tell tall-mønstre i kroppen (prosenttall, "X kr", "5 ganger", store tall). */
function countNumericInsights(text: string): number {
  const pct = (text.match(/\d+(?:[.,]\d+)?\s?%/g) || []).length;
  const kr = (text.match(/\d[\d\s]*\s?kr\b/gi) || []).length;
  const big = (text.match(/\b\d{3,}\b/g) || []).length;
  return pct + kr + big;
}

/** Heuristikk-konfidens, klemt til [0,1]. */
function confidence(base: number, ...signals: number[]): number {
  let c = base;
  for (const s of signals) c = Math.min(1, c + s);
  return Math.max(0, Math.min(1, c));
}

export function recommendWidgets(
  html: string,
  opts: RecommendOptions = {},
): WidgetSuggestion[] {
  const existing = opts.existingWidgetTypes ?? findExistingWidgetTypes(html);
  const autoThreshold = opts.autoInjectThreshold ?? 0.8;
  const h2s = findH2s(html);
  const plainAll = stripTags(html);
  const out: WidgetSuggestion[] = [];

  function alreadyHas(type: WidgetType): boolean {
    return existing.has(type);
  }

  function push(s: Omit<WidgetSuggestion, "injected">) {
    out.push({ ...s, injected: s.confidence >= autoThreshold });
  }

  // 1. TOC: 4+ H2 — sterkt signal. 3 H2 — middels.
  if (!alreadyHas("toc-widget")) {
    if (h2s.length >= 4) {
      push({
        widgetType: "toc-widget",
        position: "before-first-h2",
        confidence: confidence(0.9, h2s.length >= 6 ? 0.05 : 0),
        reason: `Artikkelen har ${h2s.length} hovedseksjoner — innholdsfortegnelse hjelper leseren å hoppe.`,
        attrs: { "data-title": "Innholdsfortegnelse" },
      });
    } else if (h2s.length === 3) {
      push({
        widgetType: "toc-widget",
        position: "before-first-h2",
        confidence: 0.55,
        reason: "Tre seksjoner gir nytte av en kort innholdsfortegnelse.",
        attrs: { "data-title": "Innholdsfortegnelse" },
      });
    }
  }

  // 2. Stats: H2 med mye tall (3+ tall-treff) → Stats-widget
  if (!alreadyHas("stats-widget")) {
    for (const h of h2s) {
      const numHits = countNumericInsights(h.body);
      if (numHits >= 3) {
        push({
          widgetType: "stats-widget",
          position: "after-h2-index",
          h2Index: h.index,
          confidence: confidence(0.75, numHits >= 5 ? 0.1 : 0),
          reason: `Seksjonen «${h.heading}» inneholder ${numHits} tall — visualiser som statistikk-blokk.`,
        });
        break; // én Stats-widget er nok
      }
    }
  }

  // 3. Akkordion: FAQ-mønster (overskrift som matcher FAQ + minst 2 H3 som ender med ?)
  if (!alreadyHas("accordion-widget")) {
    for (const h of h2s) {
      if (FAQ_HEADING_RE.test(h.heading)) {
        const h3Re = /<h3[^>]*>([\s\S]*?)<\/h3>/gi;
        const sectionHtml = html.slice(h.endPos, h.index + 1 < h2s.length ? h2s[h.index + 1].pos : html.length);
        const questions: string[] = [];
        let mm: RegExpExecArray | null;
        while ((mm = h3Re.exec(sectionHtml)) !== null) {
          const q = stripTags(mm[1]);
          if (QUESTION_HEADING_RE.test(q)) questions.push(q);
        }
        if (questions.length >= 2) {
          push({
            widgetType: "accordion-widget",
            position: "after-h2-index",
            h2Index: h.index,
            confidence: confidence(0.88, questions.length >= 4 ? 0.07 : 0),
            reason: `FAQ-mønster oppdaget (${questions.length} spørsmål) — vis som sammenleggbar akkordion.`,
          });
          break;
        }
      }
    }
  }

  // 4. Pros/Cons: heading med "fordeler og ulemper" eller sammenlikningsspråk + UL/OL i seksjonen
  if (!alreadyHas("pros-cons-widget")) {
    for (const h of h2s) {
      if (PROS_CONS_RE.test(h.heading) || COMPARISON_RE.test(h.heading)) {
        push({
          widgetType: "pros-cons-widget",
          position: "after-h2-index",
          h2Index: h.index,
          confidence: PROS_CONS_RE.test(h.heading) ? 0.85 : 0.6,
          reason: `Seksjonen «${h.heading}» behandler avveininger — vis fordeler/ulemper i to kolonner.`,
        });
        break;
      }
    }
  }

  // 5. Callout: kildehenvisninger / studier / forskningsspråk i kroppen
  if (!alreadyHas("callout")) {
    const citationHits = (plainAll.match(/(ifølge\s+(en\s+)?stud(ie|ier)|forskning\s+viser|en\s+ny\s+studie|kilde:)/gi) || []).length;
    if (citationHits >= 2) {
      push({
        widgetType: "callout",
        position: "after-first-h2",
        confidence: confidence(0.7, citationHits >= 4 ? 0.1 : 0),
        reason: `${citationHits} forsknings-/kildehenvisninger — fremhev hovedfunnet i en callout.`,
        attrs: { "data-variant": "info" },
      });
    }
  }

  // 6. Checklist: heading om sjekkliste / "slik gjør du" + numrert liste
  if (!alreadyHas("checklist-widget")) {
    for (const h of h2s) {
      const hasOl = NUMBERED_LIST_RE.test(html.slice(h.endPos, h.index + 1 < h2s.length ? h2s[h.index + 1].pos : html.length));
      if (CHECKLIST_HEADING_RE.test(h.heading) && hasOl) {
        push({
          widgetType: "checklist-widget",
          position: "after-h2-index",
          h2Index: h.index,
          confidence: 0.78,
          reason: `«${h.heading}» med stegvis liste — gjør om til interaktiv sjekkliste.`,
        });
        break;
      }
    }
  }

  // 7. CTA: trigg-fraser i siste tredel av artikkelen
  if (!alreadyHas("cta-widget")) {
    const tailStart = Math.floor(plainAll.length * 0.66);
    const tail = plainAll.slice(tailStart);
    if (CTA_RE.test(tail)) {
      push({
        widgetType: "cta-widget",
        position: "end-of-article",
        confidence: 0.82,
        reason: "Konverteringssignal i avslutningen — legg på en tydelig CTA-blokk.",
      });
    }
  }

  // 8. Testimonial: sitat-/kundeerfaring-mønster
  if (!alreadyHas("testimonial-widget")) {
    if (TESTIMONIAL_RE.test(plainAll)) {
      push({
        widgetType: "testimonial-widget",
        position: "after-first-h2",
        confidence: 0.65,
        reason: "Anbefalings-/sitatmønster oppdaget — vis som dedikert testimonial.",
      });
    }
  }

  // 9. Embed: lenke til youtube/vimeo/spotify
  if (!alreadyHas("embed-widget")) {
    if (EMBED_HINT_RE.test(html)) {
      push({
        widgetType: "embed-widget",
        position: "after-first-h2",
        confidence: 0.85,
        reason: "Ekstern medielenke oppdaget — bygg den inn som rik embed.",
      });
    }
  }

  // 10. Related content: heading "les også"/"relatert" — legg widget i stedet for liste
  if (!alreadyHas("related-content-widget")) {
    for (const h of h2s) {
      if (RELATED_HEADING_RE.test(h.heading)) {
        push({
          widgetType: "related-content-widget",
          position: "after-h2-index",
          h2Index: h.index,
          confidence: 0.7,
          reason: `«${h.heading}» — vis som visuelt relatert-innhold-rutenett.`,
        });
        break;
      }
    }
  }

  // Sorter sterkeste først så frontend kan vise dem i prioritert rekkefølge
  out.sort((a, b) => b.confidence - a.confidence);
  return out;
}

// ----------------------------------------------------------------------------
// Injeksjon — bygg HTML-strenger som matcher det Tiptap-utvidelsene parser.
// ----------------------------------------------------------------------------

function injectionHtml(s: WidgetSuggestion): string {
  // Bruk den kanoniske DOM-signaturen (data-type vs. data-widget) slik at
  // injiserte noder faktisk gjenkjennes av editor-parserne. Uten dette
  // ville f.eks. embed-widget bli emittert som `<div data-type="embed-widget">`
  // som EmbedWidget.parseHTML (`div[data-widget="embed"]`) ikke matcher.
  const sig = WIDGET_DOM_REGISTRY[s.widgetType];
  const extraAttrs = Object.entries(s.attrs || {})
    .map(([k, v]) => ` ${k}="${escapeAttr(v)}"`)
    .join("");
  // Body genereres tomt — Tiptap fyller standard-attributter ved parse.
  return `<div ${sig.attr}="${sig.value}"${extraAttrs}></div>`;
}

function escapeAttr(v: string): string {
  return v.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

/** Setter inn én widget-suggesion i HTML på riktig sted og returnerer ny HTML. */
export function injectWidget(html: string, s: WidgetSuggestion): string {
  const widgetHtml = injectionHtml(s);
  const h2s = findH2s(html);

  if (s.position === "end-of-article") {
    return html + "\n" + widgetHtml;
  }
  if (s.position === "before-first-h2" || s.position === "after-first-h2") {
    if (!h2s.length) return widgetHtml + "\n" + html;
    const target = h2s[0];
    if (s.position === "before-first-h2") {
      return html.slice(0, target.pos) + widgetHtml + "\n" + html.slice(target.pos);
    }
    return html.slice(0, target.endPos) + "\n" + widgetHtml + html.slice(target.endPos);
  }
  if (s.position === "before-h2-index" || s.position === "after-h2-index") {
    const idx = s.h2Index ?? 0;
    const target = h2s[idx];
    if (!target) return html + "\n" + widgetHtml;
    if (s.position === "before-h2-index") {
      return html.slice(0, target.pos) + widgetHtml + "\n" + html.slice(target.pos);
    }
    return html.slice(0, target.endPos) + "\n" + widgetHtml + html.slice(target.endPos);
  }
  return html + "\n" + widgetHtml;
}

/** Auto-injiserer alle høy-konfidens forslag, returnerer oppdatert HTML +
 *  forslagslisten med `injected` oppdatert.
 *
 *  Hopper alltid over forslag der widget-typen allerede finnes i HTML-en
 *  — dette dobler som forsvar-i-dybden hvis et kallested skulle komme til
 *  å mate inn forslag som ikke ble forhåndsfiltrert via `recommendWidgets`
 *  (som normalt allerede dropper duplikat-typer). Forslagene markeres med
 *  `injected: false` slik at frontend kan vise dem som "Allerede til
 *  stede" hvis ønskelig. */
export function autoInjectHighConfidence(
  html: string,
  suggestions: WidgetSuggestion[],
  threshold: number = 0.8,
): { html: string; suggestions: WidgetSuggestion[] } {
  let updatedHtml = html;
  const updated: WidgetSuggestion[] = [];
  // Snapshot eksisterende widget-typer ÉN gang før vi starter å sette inn —
  // ellers ville en widget vi nettopp injiserte blokkert et annet forslag
  // av samme type i samme runde (lite sannsynlig, men deterministisk).
  const alreadyPresent = findExistingWidgetTypes(html);
  // Sorter i posisjonsrekkefølge så vi setter inn fra slutten av dokumentet
  // — slik forskyves ikke posisjoner i suggesions vi ennå ikke har behandlet.
  const ordered = [...suggestions].sort((a, b) => {
    const order = (s: WidgetSuggestion): number => {
      if (s.position === "end-of-article") return 9999;
      if (s.position === "before-first-h2") return -1;
      if (s.position === "after-first-h2") return 0;
      return (s.h2Index ?? 0) + (s.position === "after-h2-index" ? 0.5 : 0);
    };
    return order(b) - order(a);
  });
  const now = new Date().toISOString();
  for (const s of ordered) {
    if (alreadyPresent.has(s.widgetType)) {
      // Allerede til stede — hopp over for å unngå duplikat selv om
      // forslaget overstiger konfidens-terskelen.
      updated.push({ ...s, injected: false });
      continue;
    }
    if (s.confidence >= threshold) {
      updatedHtml = injectWidget(updatedHtml, s);
      updated.push({ ...s, injected: true, injectedAt: now });
    } else {
      updated.push({ ...s, injected: false });
    }
  }
  // Tilbake i konfidens-rekkefølge for visning
  updated.sort((a, b) => b.confidence - a.confidence);
  return { html: updatedHtml, suggestions: updated };
}
