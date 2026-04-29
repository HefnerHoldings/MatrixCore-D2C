import { useCallback } from "react";

export type OrbSummonButtonVariant = "dark" | "light";

interface OrbSummonButtonProps {
  variant?: OrbSummonButtonVariant;
  label?: string;
  shortcut?: string;
  className?: string;
}

export function summonAdminOrb() {
  try {
    window.dispatchEvent(new CustomEvent("admin-orb:summon"));
  } catch {
    /* no-op */
  }
}

export function OrbSummonButton({
  variant = "dark",
  label = "AI",
  shortcut = "⌥A",
  className,
}: OrbSummonButtonProps) {
  const onClick = useCallback(() => summonAdminOrb(), []);

  const isLight = variant === "light";
  const bgIdle = isLight ? "rgba(212,175,55,0.10)" : "rgba(212,175,55,0.06)";
  const bgHover = isLight ? "rgba(212,175,55,0.18)" : "rgba(212,175,55,0.10)";
  const ringColor = isLight ? "rgba(184,134,11,0.45)" : "rgba(212,175,55,0.22)";
  const labelColor = isLight ? "#8b6914" : "#f0d060";
  const kbdBg = isLight ? "rgba(184,134,11,0.10)" : "rgba(212,175,55,0.10)";
  const kbdColor = isLight ? "#8b6914" : "#e8c030";
  const kbdRing = isLight ? "rgba(184,134,11,0.30)" : "rgba(212,175,55,0.20)";

  return (
    <button
      type="button"
      onClick={onClick}
      className={`group relative inline-flex items-center gap-2 pl-1.5 pr-2.5 h-7 rounded-full transition ${className ?? ""}`}
      style={{
        background: bgIdle,
        boxShadow: `inset 0 0 0 1px ${ringColor}`,
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.background = bgHover;
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.background = bgIdle;
      }}
      data-testid="btn-ai-orb-summon"
      aria-label="Hent frem AI-assistent"
      aria-keyshortcuts="Alt+A"
      title="AI-assistent (Alt+A) — trykk for å vekke orben"
    >
      <span className="relative w-4 h-4 shrink-0" aria-hidden="true">
        <span
          className="absolute inset-0 rounded-full opacity-70 blur-[3px]"
          style={{
            background:
              "radial-gradient(circle, #f0d060 0%, #c8930a 60%, transparent 100%)",
          }}
        />
        <span
          className="absolute inset-[2px] rounded-full"
          style={{
            background:
              "radial-gradient(circle at 30% 30%, #fff6d0 0%, #f0d060 30%, #c8930a 70%, #8b6914 100%)",
            boxShadow:
              "inset 0 0 4px rgba(255,255,255,0.4), 0 0 6px rgba(212,175,55,0.5)",
          }}
        />
        <span
          className="absolute inset-0 rounded-full animate-ping opacity-40"
          style={{
            background: "radial-gradient(circle, #D4AF37 0%, transparent 70%)",
          }}
        />
      </span>
      <span className="text-[11px] font-medium" style={{ color: labelColor }}>
        {label}
      </span>
      <kbd
        className="text-[9px] font-mono rounded px-1 py-0.5 leading-none"
        style={{
          background: kbdBg,
          color: kbdColor,
          boxShadow: `inset 0 0 0 1px ${kbdRing}`,
        }}
      >
        {shortcut}
      </kbd>
    </button>
  );
}
