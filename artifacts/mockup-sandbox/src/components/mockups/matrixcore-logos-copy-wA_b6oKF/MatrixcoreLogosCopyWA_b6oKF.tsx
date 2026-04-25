import { WordmarkRule } from "./WordmarkRule";

/**
 * Showcase: WordmarkRule on a light background (transparent logo).
 * Used as a design-system reference for the canonical MatrixCORE wordmark.
 */
export default function MatrixcoreLogosCopyWA_b6oKF() {
  return (
    <div className="min-h-screen w-full bg-white flex flex-col items-center justify-center p-6 relative overflow-hidden font-sans">
      <div
        className="absolute left-6 top-1/2 -translate-y-1/2 text-[10px] uppercase font-mono text-black/40"
        style={{ letterSpacing: "0.3em" }}
      >
        For lys bakgrunn · Transparent
      </div>

      <WordmarkRule size={48} variant="light" />

      <div
        className="absolute bottom-6 text-[9px] uppercase font-mono text-black/40"
        style={{ letterSpacing: "0.25em" }}
      >
        WordmarkRule · Lys
      </div>
    </div>
  );
}
