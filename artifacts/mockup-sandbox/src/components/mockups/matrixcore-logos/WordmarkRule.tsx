/**
 * WordmarkRule — the canonical MatrixCORE wordmark.
 *
 * Pure typography: bold "MATRIX" + thin, lighter "CORE" — both at the same
 * size, all-caps — underlined by a teal/emerald rule that spans the full
 * wordmark width with vertical end-ticks on each side.
 * No icon, no glyph — the rule is the only graphical element.
 *
 * Used as a reusable primitive across the system. The admin-shell sidebar
 * in `_shell.tsx` consumes this directly — this is the single source of
 * truth for the wordmark design.
 */
export function WordmarkRule({
  size = 40,
  variant = "dark",
  className = "",
}: {
  size?: number;
  variant?: "dark" | "light";
  className?: string;
}) {
  const fontPx = Math.round(size * 0.66);
  const tickH = Math.max(6, Math.round(size * 0.20));
  const ruleStroke = Math.max(1.25, size * 0.04);

  const isDark = variant === "dark";
  const matrixColor = isDark ? "#ffffff" : "#0a0a0a";
  const coreColor = isDark ? "#a1a1aa" : "#71717a";
  const ruleColor = "#10b981";

  return (
    <div
      className={`inline-flex flex-col items-stretch ${className}`}
      role="img"
      aria-label="MATRIX CORE"
    >
      <div
        className="flex items-baseline leading-none whitespace-nowrap"
        style={{ gap: Math.round(size * 0.18) }}
      >
        <span
          style={{
            fontSize: fontPx,
            fontWeight: 800,
            color: matrixColor,
            letterSpacing: "-0.02em",
          }}
        >
          MATRIX
        </span>
        <span
          style={{
            fontSize: fontPx,
            fontWeight: 300,
            color: coreColor,
            letterSpacing: "0.02em",
          }}
        >
          CORE
        </span>
      </div>

      <div
        className="relative w-full"
        style={{
          marginTop: Math.round(size * 0.22),
          height: tickH,
        }}
      >
        {/* horizontal rule */}
        <div
          aria-hidden
          className="absolute left-0 right-0"
          style={{
            top: "50%",
            height: ruleStroke,
            background: ruleColor,
            transform: "translateY(-50%)",
            borderRadius: ruleStroke / 2,
          }}
        />
        {/* left end-tick */}
        <div
          aria-hidden
          className="absolute left-0"
          style={{
            top: 0,
            bottom: 0,
            width: ruleStroke,
            background: ruleColor,
            borderRadius: ruleStroke / 2,
          }}
        />
        {/* right end-tick */}
        <div
          aria-hidden
          className="absolute right-0"
          style={{
            top: 0,
            bottom: 0,
            width: ruleStroke,
            background: ruleColor,
            borderRadius: ruleStroke / 2,
          }}
        />
      </div>
    </div>
  );
}
