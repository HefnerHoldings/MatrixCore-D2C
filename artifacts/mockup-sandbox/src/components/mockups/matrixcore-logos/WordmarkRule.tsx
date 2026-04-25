/**
 * WordmarkRule — the canonical MatrixCORE wordmark.
 *
 * Pure typography: bold "Matrix" + light, sperret "CORE", underlined by a
 * teal/emerald rule with vertical end-ticks on each side.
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
  const matrixPx = Math.round(size * 0.62);
  const corePx = Math.round(size * 0.40);
  const ruleH = 10;
  const ruleW = Math.round(size * 4.4);

  const isDark = variant === "dark";
  const matrixColor = isDark ? "#fafafa" : "#0a0a0a";
  const coreColor = isDark ? "#71717a" : "#71717a";
  const ruleColor = "#10b981";

  return (
    <div
      className={`flex flex-col items-start ${className}`}
      role="img"
      aria-label="MatrixCORE"
    >
      <div
        className="flex items-baseline leading-none whitespace-nowrap"
        style={{ gap: Math.round(size * 0.18) }}
      >
        <span
          style={{
            fontSize: matrixPx,
            fontWeight: 700,
            color: matrixColor,
            letterSpacing: "-0.01em",
          }}
        >
          Matrix
        </span>
        <span
          style={{
            fontSize: corePx,
            fontWeight: 400,
            color: coreColor,
            letterSpacing: "0.22em",
            fontFamily:
              "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
          }}
        >
          CORE
        </span>
      </div>

      <svg
        width={ruleW}
        height={ruleH}
        viewBox={`0 0 ${ruleW} ${ruleH}`}
        aria-hidden="true"
        style={{ marginTop: Math.round(size * 0.10), display: "block" }}
      >
        <line
          x1="1"
          x2={ruleW - 1}
          y1="5"
          y2="5"
          stroke={ruleColor}
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <line
          x1="1.5"
          x2="1.5"
          y1="0"
          y2="10"
          stroke={ruleColor}
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <line
          x1={ruleW - 1.5}
          x2={ruleW - 1.5}
          y1="0"
          y2="10"
          stroke={ruleColor}
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}
