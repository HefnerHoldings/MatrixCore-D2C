// Task #772 — Generisk kampanje-landingsside, separat fra Home.
// Brukes for utgående markedsføring (Meta/Google Ads, e-post-flow) og
// kobler seg eventuelt til LandingsBygger-konfig via slug i URL.

import { useRoute } from "wouter";
import { DesignSlot } from "@/components/DesignSlot";
import { DesignSlotsProvider } from "@/components/DesignSlotsProvider";

export default function Landing() {
  const [, params] = useRoute<{ slug: string }>("/landing/:slug");
  const slug = params?.slug ?? "default";

  return (
    <DesignSlotsProvider surface="page:landing">
      <section data-testid="page-landing" data-landing-slug={slug}>
        <DesignSlot id="landing-hero" label="Landings-hero" hint="Kampanje-spesifikk overskrift, undertekst og CTA." />
        <DesignSlot id="landing-usp" label="USP-stripe" hint="3-5 punkter som svarer 'hvorfor akkurat denne kampanjen'." />
        <DesignSlot id="landing-social-proof" label="Social proof" hint="Trustpilot/anmeldelser/kjente logoer." />
        <DesignSlot id="landing-product" label="Produkt-blokk" hint="Konvertering — pris, tilbud, kjøp-knapp." />
        <DesignSlot id="landing-faq" label="FAQ" hint="Korte svar på vanlige innvendinger." />
        <DesignSlot id="landing-footer" label="Footer/legal" hint="Vilkår-lenker, kontakt-info, betingelser." />
      </section>
    </DesignSlotsProvider>
  );
}
