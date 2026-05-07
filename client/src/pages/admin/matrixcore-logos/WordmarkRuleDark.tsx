import { WordmarkRule } from "./WordmarkRule";

import { useTranslation } from "react-i18next";
/**
 * Showcase: WordmarkRule on a dark background (transparent logo).
 * Used as a design-system reference for the canonical MatrixCORE wordmark.
 */
export default function WordmarkRuleDark() {
  return (
    <div className="min-h-screen w-full bg-[#0A0A0F] flex flex-col items-center justify-center p-6 relative overflow-hidden font-sans">
      <div
        className="absolute left-6 top-1/2 -translate-y-1/2 text-[10px] uppercase font-mono text-white/30"
        style={{ letterSpacing: "0.3em" }}
      >
        {t("wordmarkRuleDark:forMoerkBakgrunnTransparent")}
      </div>

      <WordmarkRule size={48} variant="dark" />

      <div
        className="absolute bottom-6 text-[9px] uppercase font-mono text-white/30"
        style={{ letterSpacing: "0.25em" }}
      >
        {t("wordmarkRuleDark:wordmarkRuleMoerk")}
      </div>
    </div>
  );
}
