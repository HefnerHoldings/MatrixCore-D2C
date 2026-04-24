export type SlashCommandCategory = "ai" | "system" | "navigation" | "dnd";

export interface SlashCommand {
  cmd: string;
  label: string;
  desc: string;
  category: SlashCommandCategory;
  navTab?: string;
}

export const SLASH_COMMANDS: SlashCommand[] = [
  { cmd: "/brief", label: "Dagens brief", desc: "Få en kort oppsummering for i dag", category: "ai" },
  { cmd: "/fokus", label: "Hva bør jeg fokusere på", desc: "Få en prioritert liste over hva som haster", category: "ai" },
  { cmd: "/hjelp", label: "Vis hjelp", desc: "Liste alle kommandoer og hurtigtaster", category: "system" },
  { cmd: "/clear", label: "Tøm samtale", desc: "Start en ny samtale (sletter historikk)", category: "system" },
  { cmd: "/dnd1", label: "Ikke forstyrr i 1 time", desc: "Demp proaktive varsler i én time", category: "dnd" },
  { cmd: "/dnd4", label: "Ikke forstyrr i 4 timer", desc: "Demp proaktive varsler i fire timer", category: "dnd" },
  { cmd: "/dndoff", label: "Skru av Ikke forstyrr", desc: "Slå av dempemodus med en gang", category: "dnd" },
  { cmd: "/dashboard", label: "Gå til Dashboard", desc: "Åpne hovedoversikten", category: "navigation", navTab: "dashboard" },
  { cmd: "/kunder", label: "Gå til Kunder/Salg", desc: "Åpne kunde- og salgsoversikten", category: "navigation", navTab: "salg" },
  { cmd: "/innhold", label: "Gå til Innhold", desc: "Åpne innholdsproduksjonen", category: "navigation", navTab: "innhold" },
  { cmd: "/markedsforing", label: "Gå til Markedsføring", desc: "Åpne markedsføringspanelet", category: "navigation", navTab: "markedsforing" },
  { cmd: "/analyse", label: "Gå til Analyse", desc: "Åpne analyse og innsikt", category: "navigation", navTab: "innsikt" },
  { cmd: "/system", label: "Gå til System", desc: "Åpne systeminnstillinger", category: "navigation", navTab: "system" },
];

export const AI_PROMPT_FOR_COMMAND: Record<string, string> = {
  "/brief": "Gi meg en kort brief for i dag — viktigste KPI, hva som har endret seg siden i går, og hva som haster mest. Maks 4-5 setninger.",
  "/fokus": "Hva bør jeg fokusere på akkurat nå? List opp de 3 viktigste tingene jeg bør gjøre i dag, prioritert etter hva som gir mest effekt.",
};

export const HELP_TEXT = `Tilgjengelige kommandoer:

AI-handlinger:
  /brief — Dagens brief
  /fokus — Hva bør jeg fokusere på

System:
  /hjelp — Vis denne hjelpen
  /clear — Tøm samtale

Ikke forstyrr:
  /dnd1 — Demp varsler i 1 time
  /dnd4 — Demp varsler i 4 timer
  /dndoff — Slå av Ikke forstyrr

Navigasjon:
  /dashboard, /kunder, /innhold,
  /markedsforing, /analyse, /system

Hurtigtaster:
  ⌘K / Ctrl+K — Åpne/lukk Orb-chat
  ⌘⇧K / Ctrl+Shift+K — Start stemmeopptak
  Esc — Lukk chat
  Mellomrom (hold) — Snakk
  ↑ / ↓ / Tab — Naviger slash-meny`;

export interface PageSuggestion {
  label: string;
  prompt: string;
}

const SUGGESTIONS_BY_TAB: Record<string, PageSuggestion[]> = {
  dashboard: [
    { label: "Gi meg dagens brief", prompt: "Gi meg en kort brief for i dag — viktigste KPI og hva som haster." },
    { label: "Hva haster nå?", prompt: "Hva er de viktigste tingene jeg bør ta tak i akkurat nå?" },
    { label: "Hvordan ligger vi an mot målet?", prompt: "Hvordan ligger vi an mot omsetningsmålet for måneden?" },
    { label: "Sammenlign med forrige uke", prompt: "Sammenlign nøkkeltallene med forrige uke. Hva har endret seg mest?" },
  ],
  salg: [
    { label: "Hvilke kunder er i ferd med å forsvinne?", prompt: "Hvilke kunder har høy churn-risiko akkurat nå?" },
    { label: "Vis dagens ordrer", prompt: "Oppsummer dagens ordrer — antall, omsetning og avvik." },
    { label: "Topp 5 kunder denne måneden", prompt: "Hvem er topp 5 kunder etter omsetning denne måneden?" },
    { label: "Refusjons- og kanselleringsrate", prompt: "Hva er kansellerings- og refusjonsraten siste 30 dager?" },
  ],
  innhold: [
    { label: "Hvilke artikler trenger oppdatering?", prompt: "Hvilke publiserte artikler bør oppdateres basert på trafikk og alder?" },
    { label: "Foreslå neste artikkel", prompt: "Foreslå en ny artikkel jeg burde skrive basert på søketrender og innholdsplanen." },
    { label: "Status på innholdspipeline", prompt: "Hva er status på innholdspipelinen — hva venter på godkjenning og hva publiseres snart?" },
    { label: "Topp 5 artikler etter trafikk", prompt: "Hvilke 5 artikler gir mest organisk trafikk akkurat nå?" },
  ],
  markedsforing: [
    { label: "Hvilke kampanjer presterer best?", prompt: "Hvilke aktive kampanjer presterer best målt mot ROAS?" },
    { label: "Foreslå ny kampanjevinkel", prompt: "Foreslå en ny kampanjevinkel basert på dagens målgruppedata og produktposisjonering." },
    { label: "Stopp kampanjer som taper penger", prompt: "Hvilke kampanjer bør jeg pause eller justere på grunn av lav ROAS?" },
    { label: "Status på partner-aktivitet", prompt: "Hvordan presterer partnerne våre denne måneden?" },
  ],
  innsikt: [
    { label: "Forklar trafikkmønsteret", prompt: "Hva er det mest interessante mønsteret i trafikken siste 30 dager?" },
    { label: "Hvor kommer konverteringene fra?", prompt: "Hvilke kanaler driver mest konvertering akkurat nå?" },
    { label: "Vis attribusjonsrapport", prompt: "Gi meg en kort attribusjonsanalyse for siste 30 dager." },
    { label: "Topp søkeord vi rangerer for", prompt: "Hvilke søkeord rangerer vi best for, og hvor har vi størst potensial?" },
  ],
  system: [
    { label: "Helsesjekk på systemet", prompt: "Kjør en kjapp helsesjekk — er noen jobber feilende eller integrasjoner nede?" },
    { label: "Kjør SEO-audit", prompt: "Kjør en full SEO-audit og oppsummer resultatet." },
    { label: "Hva har feilet siste 24t?", prompt: "Hvilke feil eller advarsler er logget siste 24 timer?" },
    { label: "Status på integrasjoner", prompt: "Hvilke integrasjoner er aktive og hvilke trenger oppmerksomhet?" },
  ],
};

const SUGGESTIONS_BY_EXPANDED_VIEW: Record<string, PageSuggestion[]> = {
  "article-studio": [
    { label: "Forbedre tittelen", prompt: "Foreslå 3 sterkere alternative titler for denne artikkelen." },
    { label: "SEO-sjekk denne", prompt: "Gjør en kort SEO-analyse av denne artikkelen og foreslå konkrete forbedringer." },
    { label: "Foreslå interne lenker", prompt: "Hvilke interne lenker bør jeg legge til i denne artikkelen?" },
    { label: "Skriv en bedre ingress", prompt: "Skriv en mer fengende ingress for denne artikkelen." },
  ],
};

export function getSuggestionsForContext(activeTab: string, expandedView?: string): PageSuggestion[] {
  if (expandedView && SUGGESTIONS_BY_EXPANDED_VIEW[expandedView]) {
    return SUGGESTIONS_BY_EXPANDED_VIEW[expandedView];
  }
  return SUGGESTIONS_BY_TAB[activeTab] || SUGGESTIONS_BY_TAB.dashboard;
}

export function filterSlashCommands(query: string): SlashCommand[] {
  const q = query.toLowerCase();
  if (!q || q === "/") return SLASH_COMMANDS;
  return SLASH_COMMANDS.filter(c =>
    c.cmd.toLowerCase().startsWith(q) ||
    c.label.toLowerCase().includes(q.slice(1)) ||
    c.desc.toLowerCase().includes(q.slice(1))
  );
}

export function isSlashInput(value: string): boolean {
  return value.startsWith("/") && !value.includes("\n") && !/\s/.test(value);
}

const RECENT_KEY = "orb_recent_commands";
const MAX_RECENT = 6;

export function getRecentCommands(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(x => typeof x === "string").slice(0, MAX_RECENT) : [];
  } catch {
    return [];
  }
}

export function pushRecentCommand(cmd: string): string[] {
  try {
    const current = getRecentCommands().filter(c => c !== cmd);
    const next = [cmd, ...current].slice(0, MAX_RECENT);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    return next;
  } catch {
    return getRecentCommands();
  }
}

const DND_KEY = "orb_dnd_until";

export function readDndUntil(): number | null {
  try {
    const raw = localStorage.getItem(DND_KEY);
    if (!raw) return null;
    const ts = Number(raw);
    if (!Number.isFinite(ts) || ts <= Date.now()) {
      localStorage.removeItem(DND_KEY);
      return null;
    }
    return ts;
  } catch {
    return null;
  }
}

export function writeDndUntil(ts: number | null) {
  try {
    if (ts === null) localStorage.removeItem(DND_KEY);
    else localStorage.setItem(DND_KEY, String(ts));
  } catch {}
}

export function formatDndRemaining(untilTs: number): string {
  const ms = Math.max(0, untilTs - Date.now());
  const totalMin = Math.ceil(ms / 60000);
  if (totalMin >= 60) {
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    return m > 0 ? `${h}t ${m}m` : `${h}t`;
  }
  return `${totalMin}m`;
}
