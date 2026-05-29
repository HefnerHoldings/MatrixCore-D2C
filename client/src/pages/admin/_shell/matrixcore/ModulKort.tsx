// Task #2950 — Komprimert modul-kort + BackendLiveHealthRow trekt ut til egen
// fil. Kortet er strippet ned til 4-5 hoved-elementer (lead-glyph, tittel,
// status-prikk, 1-linje beskrivelse, actions). Tag-pills, "Hybrid"-badge og
// "bygger på N"-tekst er flyttet inn i hover-popover. Live-helsen er
// komprimert til én linje med tooltip-detalj.

import type { LucideIcon, ReactNode } from "react";
import { useState } from "react";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { AlertTriangle, BookOpen, Info, Power, Star } from "lucide-react";
import type { NerveAccent } from "../shared/_shell";
import {
  deriveHealth,
  formatLastRun,
  type ModuleHealthEntry,
} from "@/hooks/useModuleHealth";

export type ModulStatus = "Levert" | "Delvis" | "Ikke startet" | "Aktiv" | "Advarsel" | "Ukjent";

export const STATUS_META: Record<
  ModulStatus,
  { label: string; dotClass: string; textClass: string }
> = {
  Levert: { label: "Levert", dotClass: "bg-emerald-500", textClass: "text-emerald-700 dark:text-emerald-400" },
  Delvis: { label: "Delvis", dotClass: "bg-amber-500", textClass: "text-amber-700 dark:text-amber-400" },
  "Ikke startet": { label: "Ikke startet", dotClass: "bg-zinc-400", textClass: "text-zinc-500" },
  Aktiv: { label: "Aktiv", dotClass: "bg-emerald-500", textClass: "text-emerald-700 dark:text-emerald-400" },
  Advarsel: { label: "Advarsel", dotClass: "bg-amber-500", textClass: "text-amber-700 dark:text-amber-400" },
  Ukjent: { label: "Ukjent", dotClass: "bg-zinc-300", textClass: "text-zinc-500" },
};

export interface LeadGlyph {
  text?: string;
  icon?: LucideIcon;
}

export interface ModulKortAction {
  label: string;
  onClick: () => void;
  testid: string;
  disabled?: boolean;
  title?: string;
  icon?: LucideIcon;
}

export interface ModulKortProps {
  id: string;
  testIdPrefix: "backend" | "modul";
  accent: NerveAccent;
  /** Glyph i venstre-kant (A–O-bokstav for backend-koblede, ellers første bokstav). */
  leadGlyph: LeadGlyph;
  /** Hvis modul-en er koblet til en A–O-kategori (vises som lite badge). */
  backendLetter?: string;
  navn: string;
  beskrivelse: string;
  status?: ModulStatus;
  /** Vises kun i hover-popover. */
  typeLabel?: string;
  tags?: string[];
  /** Ids til prereqs (vises som "bygger på N" i popover). */
  prereqIds?: string[];
  /** Navn på prereqs som ikke er klare (vises i popover som advarsel). */
  blockedBy?: string[];
  primary?: ModulKortAction;
  secondary?: ModulKortAction;
  /** Komprimert live-helse-rad. */
  liveHealth?: ReactNode;
  /** Pin-/favoritt-tilstand. Hvis satt vises stjerne-knapp. */
  pinned?: boolean;
  onTogglePin?: () => void;
}

export function ModulKort(props: ModulKortProps) {
  const {
    id,
    testIdPrefix,
    accent,
    leadGlyph,
    backendLetter,
    navn,
    beskrivelse,
    status,
    typeLabel,
    tags,
    prereqIds,
    blockedBy,
    primary,
    secondary,
    liveHealth,
    pinned,
    onTogglePin,
  } = props;

  const Icon = leadGlyph.icon;
  const PIcon = primary?.icon;
  const SIcon = secondary?.icon;

  const harDetaljer =
    !!typeLabel || (tags && tags.length > 0) || (prereqIds && prereqIds.length > 0) || (blockedBy && blockedBy.length > 0);

  return (
    <div
      data-testid={`card-${testIdPrefix}-${id}`}
      tabIndex={0}
      className={[
        "group relative flex flex-col gap-1.5 rounded-md border bg-white/70 dark:bg-zinc-900/40 px-3 py-2.5 transition-all outline-none",
        "border-zinc-200/70 dark:border-zinc-800/60 hover:border-zinc-300 dark:hover:border-zinc-700 border-l-4",
      ].join(" ")}
      style={{ borderLeftColor: accent.hex }}
    >
      <div className="flex items-center gap-2 min-w-0">
        <span
          className="inline-flex items-center justify-center w-6 h-6 rounded text-[11px] font-mono font-semibold shrink-0"
          style={{ background: `${accent.hex}18`, color: accent.hex }}
          data-testid={`glyph-${testIdPrefix}-${id}`}
        >
          {Icon ? <Icon className="w-3.5 h-3.5" /> : leadGlyph.text}
        </span>
        <span className="text-[13px] font-medium tracking-tight truncate flex-1 min-w-0">{navn}</span>
        {backendLetter && testIdPrefix === "modul" && (
          <span
            className="text-[10px] font-mono font-semibold px-1 rounded shrink-0"
            style={{ background: `${accent.hex}22`, color: accent.hex }}
            data-testid={`backend-letter-${id}`}
            title={`Knyttet til backend-kategori ${backendLetter}`}
          >
            {backendLetter}
          </span>
        )}
        {status && (
          <span
            className={`flex items-center gap-1 text-[10px] shrink-0 ${STATUS_META[status].textClass}`}
            data-testid={`status-${id}`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${STATUS_META[status].dotClass}`} />
            {STATUS_META[status].label}
          </span>
        )}
        {onTogglePin && (
          <button
            type="button"
            onClick={onTogglePin}
            data-testid={`btn-pin-${testIdPrefix}-${id}`}
            aria-label={pinned ? "Fjern favoritt" : "Pin som favoritt"}
            title={pinned ? "Fjern favoritt" : "Pin som favoritt"}
            aria-pressed={pinned}
            className={`shrink-0 rounded p-0.5 transition-colors ${
              pinned
                ? "text-amber-500 hover:text-amber-600"
                : "text-zinc-300 hover:text-amber-500 dark:text-zinc-600"
            }`}
          >
            <Star className={`w-3.5 h-3.5 ${pinned ? "fill-current" : ""}`} />
          </button>
        )}
      </div>

      <p className="text-[11px] text-zinc-600 dark:text-zinc-400 leading-snug line-clamp-1">{beskrivelse}</p>

      {liveHealth}

      {(primary || secondary || harDetaljer) && (
        <div className="flex flex-wrap items-center gap-1 mt-auto pt-0.5">
          {primary && (
            <Button
              data-testid={primary.testid}
              size="sm"
              variant="ghost"
              className="h-6 px-1.5 text-[11px]"
              onClick={primary.onClick}
              disabled={primary.disabled}
              title={primary.title}
            >
              {PIcon ? <PIcon className="w-3 h-3 mr-1" /> : <Power className="w-3 h-3 mr-1" />}
              {primary.label}
            </Button>
          )}
          {secondary && (
            <Button
              data-testid={secondary.testid}
              size="sm"
              variant="ghost"
              className="h-6 px-1.5 text-[11px]"
              onClick={secondary.onClick}
            >
              {SIcon ? <SIcon className="w-3 h-3 mr-1" /> : <BookOpen className="w-3 h-3 mr-1" />}
              {secondary.label}
            </Button>
          )}
          {harDetaljer && (
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-6 px-1.5 text-[11px] ml-auto text-zinc-500"
                  data-testid={`btn-mer-${id}`}
                  aria-label="Mer info"
                >
                  <Info className="w-3 h-3" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-72 p-3 space-y-2 text-[11px]">
                {typeLabel && (
                  <div>
                    <span className="text-[9px] uppercase tracking-wider text-zinc-500 font-mono">Type</span>
                    <div className="mt-0.5">
                      <Badge variant="secondary" className="text-[10px]">
                        {typeLabel}
                      </Badge>
                    </div>
                  </div>
                )}
                {tags && tags.length > 0 && (
                  <div>
                    <span className="text-[9px] uppercase tracking-wider text-zinc-500 font-mono">Tagger</span>
                    <div className="mt-0.5 flex flex-wrap gap-1">
                      {tags.map((t) => (
                        <Badge key={t} variant="outline" className="text-[10px] font-mono">
                          {t}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}
                {prereqIds && prereqIds.length > 0 && (
                  <div>
                    <span className="text-[9px] uppercase tracking-wider text-zinc-500 font-mono">
                      Bygger på {prereqIds.length}
                    </span>
                    <div className="mt-0.5 text-zinc-600 font-mono text-[10px] break-words">
                      {prereqIds.join(", ")}
                    </div>
                  </div>
                )}
                {blockedBy && blockedBy.length > 0 && (
                  <div
                    className="flex items-start gap-1.5 text-amber-700 dark:text-amber-400 bg-amber-500/10 border border-amber-500/30 rounded px-2 py-1.5"
                    data-testid={`blocked-by-${id}`}
                  >
                    <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
                    <span>Blokkert av: {blockedBy.join(", ")}</span>
                  </div>
                )}
              </PopoverContent>
            </Popover>
          )}
        </div>
      )}
    </div>
  );
}

// Task #2950 — Komprimert til én linje: `● Aktiv · 4t · Tenant: På`.
// Full feilmelding og env-mangler-liste eksponeres via `title=`-tooltip,
// ikke som egne badges/rader. Returnerer null hvis vi ikke har data eller
// hele endepunktet er nede (fail-soft til hardkodet visning).
//
// Task #2948 — Når `lastError` er satt og modulen har `automationKinds`,
// er hele raden klikkbar og sender brukeren til Jobber-siden med
// `?kind=<første automationKind>` forhåndsutfylt.
export function BackendLiveHealthRow({
  id,
  entry,
  available,
  automationKinds,
}: {
  id: string;
  entry: ModuleHealthEntry | undefined;
  available: boolean;
  automationKinds?: string[];
}) {
  const [, navigate] = useLocation();

  if (!available || !entry) return null;
  const derived = deriveHealth(entry);
  const sist = formatLastRun(entry.lastRunAt);
  const envMangler = entry.envOk === false;
  const harFeil = Boolean(entry.lastError);
  const tenant = entry.perTenantEnabled;

  const firstKind =
    harFeil && automationKinds && automationKinds.length > 0
      ? automationKinds[0]
      : null;
  const jobberHref = firstKind
    ? `/admin/matrixcore/jobber?kind=${encodeURIComponent(firstKind)}`
    : null;

  const pillMeta =
    derived === "advarsel"
      ? { dot: "bg-amber-500", text: "text-amber-700 dark:text-amber-400", label: "Advarsel" }
      : derived === "ok"
      ? { dot: "bg-emerald-500", text: "text-emerald-700 dark:text-emerald-400", label: "Aktiv" }
      : { dot: "bg-zinc-300", text: "text-zinc-500", label: "Ukjent" };

  const tooltipParts: string[] = [];
  if (sist) tooltipParts.push(`Sist kjørt: ${sist}`);
  if (envMangler) tooltipParts.push("Env-vars mangler");
  if (harFeil && entry.lastError) tooltipParts.push(`Feil: ${entry.lastError}`);
  if (jobberHref) tooltipParts.push("Klikk for å se feil-loggen");
  const tooltip = tooltipParts.join(" · ");

  return (
    <div
      className={[
        "flex items-center gap-1.5 text-[10px] text-zinc-500",
        jobberHref
          ? "cursor-pointer rounded hover:bg-amber-50 dark:hover:bg-amber-950/20 hover:text-amber-700 dark:hover:text-amber-400 -mx-1 px-1 transition-colors"
          : "",
      ].join(" ")}
      data-testid={`live-health-${id}`}
      title={tooltip || undefined}
      onClick={
        jobberHref
          ? (e) => {
              e.stopPropagation();
              navigate(jobberHref);
            }
          : undefined
      }
      role={jobberHref ? "link" : undefined}
      tabIndex={jobberHref ? 0 : undefined}
      onKeyDown={
        jobberHref
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                navigate(jobberHref);
              }
            }
          : undefined
      }
    >
      <span
        className={`inline-flex items-center gap-1 ${pillMeta.text}`}
        data-testid={`live-pill-${id}`}
      >
        <span className={`w-1.5 h-1.5 rounded-full ${pillMeta.dot}`} />
        <span className="font-medium">{pillMeta.label}</span>
      </span>
      {sist && (
        <>
          <span className="text-zinc-400">·</span>
          <span data-testid={`live-last-run-${id}`}>{sist}</span>
        </>
      )}
      {tenant !== null && tenant !== undefined && (
        <>
          <span className="text-zinc-400">·</span>
          <span data-testid={`live-tenant-${id}`}>Tenant: {tenant ? "På" : "Av"}</span>
        </>
      )}
      {envMangler && (
        <>
          <span className="text-zinc-400">·</span>
          <span className="text-amber-700 dark:text-amber-400" data-testid={`live-env-${id}`}>
            env mangler
          </span>
        </>
      )}
      {harFeil && (
        <AlertTriangle
          className="w-3 h-3 text-amber-600 dark:text-amber-400 shrink-0"
          data-testid={`live-error-${id}`}
        />
      )}
      {jobberHref && (
        <span className="text-amber-600 dark:text-amber-400 underline underline-offset-2 ml-0.5">
          Se logg
        </span>
      )}
    </div>
  );
}

// Task #2952 — Tett liste-rad for power-brukere. Speiler ModulKort sin
// data-modell, men i én rad: glyph · navn · kategori · status · handlinger
// · stjerne.
export interface ModulRadProps extends ModulKortProps {
  /** Vises som liten kategori-etikett til høyre for navn. */
  kategoriNavn?: string;
}

export function ModulRad(props: ModulRadProps) {
  const {
    id,
    testIdPrefix,
    accent,
    leadGlyph,
    backendLetter,
    navn,
    beskrivelse,
    status,
    kategoriNavn,
    primary,
    secondary,
    pinned,
    onTogglePin,
  } = props;

  const Icon = leadGlyph.icon;
  const PIcon = primary?.icon;
  const SIcon = secondary?.icon;

  return (
    <div
      data-testid={`row-${testIdPrefix}-${id}`}
      tabIndex={0}
      className="group flex items-center gap-2 rounded-md border border-zinc-200/70 dark:border-zinc-800/60 bg-white/70 dark:bg-zinc-900/40 px-2.5 py-1.5 hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors border-l-4 outline-none"
      style={{ borderLeftColor: accent.hex }}
    >
      <span
        className="inline-flex items-center justify-center w-5 h-5 rounded text-[10px] font-mono font-semibold shrink-0"
        style={{ background: `${accent.hex}18`, color: accent.hex }}
        data-testid={`glyph-${testIdPrefix}-${id}`}
      >
        {Icon ? <Icon className="w-3 h-3" /> : leadGlyph.text}
      </span>
      <span className="text-[12px] font-medium tracking-tight truncate shrink-0 max-w-[40%]">{navn}</span>
      {backendLetter && testIdPrefix === "modul" && (
        <span
          className="text-[10px] font-mono font-semibold px-1 rounded shrink-0"
          style={{ background: `${accent.hex}22`, color: accent.hex }}
          data-testid={`backend-letter-row-${id}`}
          title={`Knyttet til backend-kategori ${backendLetter}`}
        >
          {backendLetter}
        </span>
      )}
      {kategoriNavn && (
        <span className="text-[10px] text-zinc-500 truncate shrink-0" data-testid={`row-kategori-${id}`}>
          {kategoriNavn}
        </span>
      )}
      <span className="text-[11px] text-zinc-500 truncate min-w-0 flex-1 hidden md:inline">
        {beskrivelse}
      </span>
      {status && (
        <span
          className={`flex items-center gap-1 text-[10px] shrink-0 ${STATUS_META[status].textClass}`}
          data-testid={`row-status-${id}`}
          title={STATUS_META[status].label}
        >
          <span className={`w-1.5 h-1.5 rounded-full ${STATUS_META[status].dotClass}`} />
          <span className="hidden lg:inline">{STATUS_META[status].label}</span>
        </span>
      )}
      <div className="flex items-center gap-1 shrink-0">
        {primary && (
          <Button
            data-testid={primary.testid}
            size="sm"
            variant="ghost"
            className="h-6 px-1.5 text-[11px]"
            onClick={primary.onClick}
            disabled={primary.disabled}
            title={primary.title}
          >
            {PIcon ? <PIcon className="w-3 h-3 mr-1" /> : <Power className="w-3 h-3 mr-1" />}
            {primary.label}
          </Button>
        )}
        {secondary && (
          <Button
            data-testid={secondary.testid}
            size="sm"
            variant="ghost"
            className="h-6 px-1.5 text-[11px]"
            onClick={secondary.onClick}
          >
            {SIcon ? <SIcon className="w-3 h-3 mr-1" /> : <BookOpen className="w-3 h-3 mr-1" />}
            {secondary.label}
          </Button>
        )}
        {onTogglePin && (
          <button
            type="button"
            onClick={onTogglePin}
            data-testid={`btn-pin-row-${testIdPrefix}-${id}`}
            aria-label={pinned ? "Fjern favoritt" : "Pin som favoritt"}
            title={pinned ? "Fjern favoritt" : "Pin som favoritt"}
            aria-pressed={pinned}
            className={`shrink-0 rounded p-0.5 transition-colors ${
              pinned
                ? "text-amber-500 hover:text-amber-600"
                : "text-zinc-300 hover:text-amber-500 dark:text-zinc-600"
            }`}
          >
            <Star className={`w-3.5 h-3.5 ${pinned ? "fill-current" : ""}`} />
          </button>
        )}
      </div>
    </div>
  );
}
