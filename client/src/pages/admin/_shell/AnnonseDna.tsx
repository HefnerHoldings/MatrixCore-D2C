// Task #609 — Annonse-DNA-flata under MatrixCore → MERKEVARE.
//
// Pakker den eksisterende `CreativeDnaSection`-tabellen (eksportert fra
// `KreativIntelligensTab.tsx`, der den fortsatt nås via Markeds-hub-en) i
// standard NerveShell + felles Merkevare-banner og krysslenker. Ingen
// dataendringer — leser fortsatt `/api/creative-intelligence/creative-dna`.
import { CreativeDnaSection } from "@/components/admin/KreativIntelligensTab";
import { HubTabs, AI_SENTER_HUB_TABS } from "./HubTabs";
import { ACCENTS, NerveShell, matrixcoreNav } from "./_shell";
import { MerkevareInfoBanner, MerkevareCrossLinks } from "./_MerkevareKontekst";
import { GenererteAnnonserPanel } from "./_GenererteAnnonserPanel";

const accent = ACCENTS.violet;

export default function AnnonseDna() {
  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["MatrixCore", "Merkevare", "Annonse-DNA"]}
      pageTitle="Annonse-DNA"
      pageSubtitle="Kreativ-DNA-katalog som mater hook, vinkel og format inn i annonse-genereringen"
      nav={matrixcoreNav("annonse-dna")}
      accent={accent}
    >
      <HubTabs activeId="annonse-dna" tabs={AI_SENTER_HUB_TABS} />
      <div className="bg-stone-50 -m-6 p-6 min-h-full" data-testid="container-annonse-dna">
        <MerkevareInfoBanner />
        <div className="bg-white border border-stone-200 p-6">
          <CreativeDnaSection />
        </div>
        <GenererteAnnonserPanel />
        <MerkevareCrossLinks currentSlug="annonse-dna" />
      </div>
    </NerveShell>
  );
}
