import { DesignSlot } from "@/components/DesignSlot";

export default function Vilkar() {
  return (
    <section data-testid="page-vilkar">
      <h1>Vilkår</h1>
      <DesignSlot id="vilkar-intro" label="Vilkår-intro" hint="Kort innledning før selve teksten." />
      <DesignSlot id="vilkar-body" label="Vilkår-tekst" hint="Hentes fra /articles/vilkar eller /legal/:kind i v2.">
        <p>
          Denne malen henter ikke vilkårene fra admin enda — i en ekte front
          vil <code>/api/storefront/v1/articles/vilkar</code> brukes (eller
          en dedikert <code>/api/storefront/v1/legal/:kind</code> i v2).
        </p>
      </DesignSlot>
      <DesignSlot id="vilkar-contact" label="Vilkår-kontakt" hint="Hvem kontakter du for spørsmål om vilkår." />
    </section>
  );
}
