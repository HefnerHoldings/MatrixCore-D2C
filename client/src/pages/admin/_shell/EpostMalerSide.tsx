import { useMemo } from "react";
import { useSearch } from "wouter";
import { NerveShell, ACCENTS, matrixcoreNav } from "./_shell";
import { EpostMalerTab } from "@/components/admin/EpostMalerTab";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.cyan;

export default function EpostMalerSide() {
  const search = useSearch();
  const initialType = useMemo(() => {
    const params = new URLSearchParams(search);
    return params.get("type");
  }, [search]);

  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Royal Tan"
      productName="MATRIXCORE"
      pageCrumbs={["MatrixCore", "E-postmaler"]}
      pageTitle="E-postmaler"
      pageSubtitle={"Rediger transaksjons- og varsel-e-poster med visuell editor og live forhåndsvisning"}
      nav={matrixcoreNav("innst")}
      accent={accent}
    >
      <div className="col-span-12" data-testid="container-epostmaler-side">
        <EpostMalerTab initialType={initialType} />
      </div>
    </NerveShell>
  );
}
