// Task #607 — Brandbook-wrapper for admin-shellen.
//
// Pakker den eksisterende `BrandbookPage`-komponenten (i
// `client/src/components/admin/BrandbookPage.tsx`) i standard NerveShell med
// MatrixCore-konteksten, slik at den kan nås via det nye nav-itemet
// MatrixCore → ORG → "Brandbook" (rute `/admin/matrixcore/brandbook`).
import BrandbookPageComponent from "@/components/admin/BrandbookPage";
import { ACCENTS, NerveShell, matrixcoreNav } from "./_shell";

const accent = ACCENTS.violet;

export default function Brandbook() {
  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["MatrixCore", "Organisasjon", "Brandbook"]}
      pageTitle="Brandbook"
      pageSubtitle="Merkevare-DNA, fargesystem, typografi, stemme og kreativ-matrise"
      nav={matrixcoreNav("brandbook")}
      accent={accent}
    >
      <div className="bg-stone-50 -m-6 p-6 min-h-full" data-testid="container-brandbook">
        <BrandbookPageComponent />
      </div>
    </NerveShell>
  );
}
