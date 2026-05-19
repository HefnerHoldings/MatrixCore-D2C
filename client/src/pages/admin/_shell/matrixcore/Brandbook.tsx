// Task #607 — Brandbook-wrapper for admin-shellen.
// Task #609 — Flyttet til ny "MERKEVARE"-seksjon (var ORG) og pakket inn med
// felles forklaringsbanner + krysslenker til AI-stemme og Annonse-DNA.
//
// Pakker den eksisterende `BrandbookPage`-komponenten (i
// `client/src/components/admin/BrandbookPage.tsx`) i standard NerveShell med
// MatrixCore-konteksten, slik at den kan nås via nav-itemet
// MatrixCore → MERKEVARE → "Brandbook" (rute `/admin/matrixcore/brandbook`).
import BrandbookPageComponent from "@/components/admin/BrandbookPage";
import { ACCENTS, NerveShell, matrixcoreNav } from "../shared/_shell";
import { MerkevareInfoBanner, MerkevareCrossLinks } from "../shared/_MerkevareKontekst";
import { BrandbookBruksPanel } from "../shared/_BrandbookBruksPanel";

const accent = ACCENTS.violet;

export default function Brandbook() {
  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["MatrixCore", "Merkevare", "Brandbook"]}
      pageTitle="Brandbook"
      pageSubtitle="Merkevare-DNA, fargesystem, typografi, stemme og kreativ-matrise"
      nav={matrixcoreNav("brandbook")}
      accent={accent}
    >
      <div className="bg-stone-50 -m-6 p-6 min-h-full" data-testid="container-brandbook">
        <MerkevareInfoBanner />
        <BrandbookPageComponent />
        <BrandbookBruksPanel />
        <MerkevareCrossLinks currentSlug="brandbook" />
      </div>
    </NerveShell>
  );
}
