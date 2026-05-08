// Task #1561 — Felles thumbnail-komponent for admin-lister (ordre, lager,
// innkjøp). Speiler mønsteret fra Produkter.tsx (rad/grid):
// - Bruker primær-bilde-URL hvis satt
// - Faller tilbake til en gradient + initialer slik at radene fortsatt har
//   en visuell ankerpunkt når et produkt mangler bilde.
import React from "react";

const GRADIENTS = [
  "from-amber-500 to-rose-600",
  "from-violet-600 to-fuchsia-600",
  "from-sky-500 to-indigo-600",
  "from-emerald-500 to-teal-600",
  "from-rose-500 to-pink-600",
  "from-orange-500 to-amber-600",
] as const;

export function gradientForKey(key: string | null | undefined): string {
  if (!key) return GRADIENTS[0];
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return GRADIENTS[h % GRADIENTS.length];
}

export function initialsFor(name: string | null | undefined): string {
  if (!name) return "—";
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "—";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export interface ProductThumbProps {
  url?: string | null;
  name?: string | null;
  /** Brukes som nøkkel for gradient-fallback (typisk slug eller SKU). */
  fallbackKey?: string | null;
  /** Tailwind-størrelse, f.eks. "w-9 h-9". Default w-8 h-8. */
  size?: string;
  testIdPrefix?: string;
  testIdSuffix?: string;
  // Task #1600 — Når satt blir thumbnailen klikkbar (åpner produkt-drawer).
  // Wrappes da i en `<button>` slik at Enter/Space funker som forventet,
  // og klikket stopper propagation så rad-onClick ikke trigges samtidig.
  onActivate?: () => void;
  /** Aria-label for aktiverings-knappen. Default "Vis produkt {name}". */
  activateLabel?: string;
}

export function ProductThumb({
  url,
  name,
  fallbackKey,
  size = "w-8 h-8",
  testIdPrefix = "thumb",
  testIdSuffix,
  onActivate,
  activateLabel,
}: ProductThumbProps): JSX.Element {
  const sfx = testIdSuffix ? `-${testIdSuffix}` : "";
  const visual = url ? (
    <img
      src={url}
      alt={name ?? ""}
      loading="lazy"
      className={`${size} rounded object-cover border border-slate-100 shrink-0`}
      data-testid={`img-${testIdPrefix}${sfx}`}
    />
  ) : (
    <div
      className={`${size} rounded bg-gradient-to-br ${gradientForKey(fallbackKey ?? name)} grid place-items-center shrink-0`}
      data-testid={`placeholder-${testIdPrefix}${sfx}`}
      aria-label={name ? `Mangler bilde for ${name}` : "Mangler bilde"}
    >
      <span className="text-white text-[9px] font-bold tracking-tight">{initialsFor(name)}</span>
    </div>
  );

  if (!onActivate) return visual;

  const label = activateLabel ?? (name ? `Vis produkt ${name}` : "Vis produkt");
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onActivate();
      }}
      onKeyDown={(e) => {
        // Stopp Enter/Space fra å boble opp til rad-handlere
        if (e.key === "Enter" || e.key === " ") e.stopPropagation();
      }}
      className="rounded shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 hover:opacity-90 transition"
      aria-label={label}
      title={label}
      data-testid={`btn-thumb-${testIdPrefix}${sfx}`}
    >
      {visual}
    </button>
  );
}
