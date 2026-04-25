/**
 * WordmarkRule — the canonical MatrixCORE wordmark.
 *
 * Pure typography: bold "MATRIX" + thin "CORE" — both at the same size,
 * all-caps — under a horizontal rule that doubles as a one-shot loading
 * indicator: teal fill grows from the left tick to ~28% width, glows at
 * the leading edge, then holds (does not loop). The right tick remains
 * dim — a destination marker that hasn't been reached yet.
 *
 * Used as a reusable primitive across the system — single source of truth
 * for the wordmark design.
 */
export function WordmarkRule({
  size = 40,
  variant = "dark",
  className = "",
  loading = true,
}: {
  size?: number;
  variant?: "dark" | "light";
  className?: string;
  /** When true (default), the rule animates as a loading progress bar. */
  loading?: boolean;
}) {
  const fontPx = Math.round(size * 0.66);
  const tickH = Math.max(6, Math.round(size * 0.22));
  const ruleStroke = Math.max(1.25, size * 0.045);

  const isDark = variant === "dark";
  const matrixColor = isDark ? "#ffffff" : "#0a0a0a";
  const coreColor = isDark ? "#a1a1aa" : "#71717a";
  const ruleColor = "#10b981";
  const trackColor = isDark ? "#3f3f46" : "#d4d4d8";

  return (
    <div
      className={`inline-flex flex-col items-stretch ${className}`}
      role="img"
      aria-label="MATRIX CORE"
    >
      {/* Keyframes are idempotent — safe to inline per instance. */}
      <style>{`
        @keyframes wordmarkRuleLoadOnce {
          0%   { width: 0%; }
          100% { width: 28%; }
        }
      `}</style>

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
        {/* Track — dim, full width */}
        <div
          aria-hidden
          className="absolute left-0 right-0"
          style={{
            top: "50%",
            height: ruleStroke,
            background: trackColor,
            transform: "translateY(-50%)",
            borderRadius: ruleStroke / 2,
          }}
        />

        {/* Fill — teal, animates 0% → 28% once and holds */}
        <div
          aria-hidden
          className="absolute left-0"
          style={{
            top: "50%",
            height: ruleStroke,
            background: ruleColor,
            transform: "translateY(-50%)",
            borderRadius: ruleStroke / 2,
            boxShadow: `0 0 ${ruleStroke * 2}px ${ruleColor}, 0 0 ${ruleStroke * 4}px ${ruleColor}80`,
            width: loading ? "0%" : "28%",
            animation: loading
              ? "wordmarkRuleLoadOnce 1.6s ease-out 0.2s forwards"
              : undefined,
          }}
        />

        {/* Left end-tick — always lit (origin) */}
        <div
          aria-hidden
          className="absolute left-0"
          style={{
            top: 0,
            bottom: 0,
            width: ruleStroke,
            background: ruleColor,
            borderRadius: ruleStroke / 2,
            boxShadow: `0 0 ${ruleStroke * 1.5}px ${ruleColor}`,
          }}
        />

        {/* Right end-tick — dim destination marker */}
        <div
          aria-hidden
          className="absolute right-0"
          style={{
            top: 0,
            bottom: 0,
            width: ruleStroke,
            background: trackColor,
            borderRadius: ruleStroke / 2,
          }}
        />
      </div>
    </div>
  );
}
