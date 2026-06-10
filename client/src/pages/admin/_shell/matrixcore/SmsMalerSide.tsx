// Task #633 — Admin-side for SMS-mal-overstyringer.
import { NerveShell, ACCENTS, matrixcoreNav } from "../shared/_shell";
import { SmsMalerTab } from "@/components/admin/SmsMalerTab";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.cyan;

export default function SmsMalerSide() {
  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Ditt Produkt"
      productName="MATRIXCORE"
      pageCrumbs={["MatrixCore", "SMS-maler"]}
      pageTitle="SMS-maler"
      pageSubtitle={"Rediger transaksjons-SMS-er (frakt, retur, sporing) — endringer brukes ved neste utsending."}
      nav={matrixcoreNav("sms-maler")}
      accent={accent}
    >
      <div className="col-span-12" data-testid="container-sms-maler-side">
        <SmsMalerTab />
      </div>
    </NerveShell>
  );
}
