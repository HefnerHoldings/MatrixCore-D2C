// Task #772 — Statisk Kontakt-skall med design-slots.
import { DesignSlot } from "@/components/DesignSlot";

export default function Kontakt() {
  return (
    <section data-testid="page-kontakt">
      <h1>Kontakt oss</h1>
      <DesignSlot id="contact-channels" label="Kontakt-kanaler" hint="E-post, telefon, åpningstider." />
      <DesignSlot id="contact-form" label="Kontakt-skjema" hint="Navn, e-post, melding — sender mot support-kanalen." />
      <DesignSlot id="contact-faq-link" label="FAQ-lenke" hint="Henvis til vanlige spørsmål før kontakt." />
      <DesignSlot id="contact-address" label="Adresse / kart" hint="Fysisk adresse og evt. kart-embed." />
    </section>
  );
}
