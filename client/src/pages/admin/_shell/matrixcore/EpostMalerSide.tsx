import { useMemo } from "react";
import { useSearch } from "wouter";
import { NerveShell, ACCENTS, matrixcoreNav } from "../shared/_shell";
import { EpostMalerTab } from "@/components/admin/EpostMalerTab";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.cyan;

export default function EpostMalerSide() {
  const { t } = useTranslation();
  const search = useSearch();
  const initialType = useMemo(() => {
    const params = new URLSearchParams(search);
    return params.get("type");
  }, [search]);

  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Ditt Produkt"
      productName="MATRIXCORE"
      pageCrumbs={["MatrixCore", "E-postmaler"]}
      pageTitle="E-postmaler"
      pageSubtitle={t("epostMalerSide.pageSubtitle")}
      nav={matrixcoreNav("innst")}
      accent={accent}
    >
      <div className="col-span-12" data-testid="container-epostmaler-side">
        <EpostMalerTab initialType={initialType} />
      </div>
    </NerveShell>
  );
}
