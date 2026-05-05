// Task #772 — Statisk Om oss-skall med design-slots.
import { DesignSlot } from "@/components/DesignSlot";
import { DesignSlotsProvider } from "@/components/DesignSlotsProvider";

export default function OmOss() {
  return (
    <DesignSlotsProvider surface="page:om-oss">
      <section data-testid="page-om-oss">
        <h1>Om oss</h1>
        <DesignSlot id="about-story" label="Vår historie" hint="Kort historie om hvorfor butikken finnes." />
        <DesignSlot id="about-team" label="Team / grunnleggere" hint="Bilder + navn på folka bak." />
        <DesignSlot id="about-values" label="Verdier" hint="Hva butikken står for (bærekraft, kvalitet, lokal produksjon)." />
        <DesignSlot id="about-press" label="Presse / utmerkelser" hint="Logoer fra magasiner og priser." />
      </section>
    </DesignSlotsProvider>
  );
}
