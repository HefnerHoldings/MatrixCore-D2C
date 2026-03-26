import { Hero } from "@/components/landing/Hero";
import { TrustBar } from "@/components/landing/TrustBar";
import { Benefits } from "@/components/landing/Benefits";
import { FeatureSpotlight } from "@/components/landing/FeatureSpotlight";
import { HowItWorks } from "@/components/landing/HowItWorks";
import { Reviews } from "@/components/landing/Reviews";
import { FAQ } from "@/components/landing/FAQ";
import { Footer } from "@/components/landing/Footer";
import { StickyCTA } from "@/components/landing/StickyCTA";
import { ComparisonTable } from "@/components/landing/ComparisonTable";
import { ImageCTA } from "@/components/landing/ImageCTA";
import { LifestyleCTA } from "@/components/landing/LifestyleCTA";
import { OrderSection } from "@/components/landing/OrderSection";
import { TrustTransition } from "@/components/landing/TrustTransition";
import { motion, useScroll, useSpring } from "framer-motion";
import { SEOHead } from "@/components/SEOHead";
import { ReviewSection } from "@/components/ReviewSection";

import { Header } from "@/components/landing/Header";
import { PageContentSection } from "@/components/PageContentSection";

export default function Home() {
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, {
    stiffness: 100,
    damping: 30,
    restDelta: 0.001
  });

  return (
    <div className="min-h-screen bg-background text-foreground font-sans selection:bg-primary/30 selection:text-primary-foreground">
      <SEOHead 
        title="Betakaroten - Norges beste kosttilskudd for naturlig solbrun hud"
        description="Oppdag Norges mest effektive betakaroten-tilskudd. Naturlig gylden brunfarge, styrket hud og hår. 21 aktive ingredienser inkludert Black Carrot. Gratis frakt og 40% velkomstrabatt."
        keywords="betakaroten, beste betakaroten, betakaroten kosttilskudd, naturlig betakaroten, betakaroten for solbrun, Royal Tan, betakaroten Norge, solbrun uten sol"
        canonicalPath="/"
        jsonLd={[
          {
            "@context": "https://schema.org",
            "@type": "Product",
            "name": "Royal Tan Betakaroten",
            "description": "Norges mest effektive betakaroten-tilskudd med 21 aktive ingredienser for naturlig gylden brunfarge, sterk hud og vakkert hår.",
            "brand": { "@type": "Brand", "name": "Royal Tan" },
            "url": "https://betakaroten.plus",
            "image": "https://betakaroten.plus/og-image.png",
            "offers": {
              "@type": "Offer",
              "priceCurrency": "NOK",
              "price": "399",
              "availability": "https://schema.org/InStock",
              "url": "https://betakaroten.plus/bestill",
              "seller": { "@type": "Organization", "name": "Riverty Health AS" },
              "hasMerchantReturnPolicy": {
                "@type": "MerchantReturnPolicy",
                "applicableCountry": "NO",
                "returnPolicyCategory": "https://schema.org/MerchantReturnFiniteReturnWindow",
                "merchantReturnDays": 14,
                "returnMethod": "https://schema.org/ReturnByMail",
                "returnFees": "https://schema.org/FreeReturn"
              },
              "shippingDetails": {
                "@type": "OfferShippingDetails",
                "shippingDestination": {
                  "@type": "DefinedRegion",
                  "addressCountry": "NO"
                },
                "shippingRate": {
                  "@type": "MonetaryAmount",
                  "value": "0",
                  "currency": "NOK"
                },
                "deliveryTime": {
                  "@type": "ShippingDeliveryTime",
                  "handlingTime": {
                    "@type": "QuantitativeValue",
                    "minValue": 1,
                    "maxValue": 2,
                    "unitCode": "DAY"
                  },
                  "transitTime": {
                    "@type": "QuantitativeValue",
                    "minValue": 2,
                    "maxValue": 5,
                    "unitCode": "DAY"
                  }
                }
              }
            }
          },
          {
            "@context": "https://schema.org",
            "@type": "WebSite",
            "name": "Betakaroten.plus",
            "url": "https://betakaroten.plus",
            "description": "Norges ledende nettbutikk for betakaroten-kosttilskudd",
            "inLanguage": "nb-NO"
          },
          {
            "@context": "https://schema.org",
            "@type": "Organization",
            "name": "Royal Tan",
            "url": "https://betakaroten.plus",
            "logo": "https://betakaroten.plus/og-image.png",
            "sameAs": [],
            "contactPoint": {
              "@type": "ContactPoint",
              "contactType": "customer service",
              "availableLanguage": "Norwegian"
            }
          }
        ]}
      />
      
      {/* Scroll Progress Bar */}
      <motion.div
        className="fixed top-0 left-0 right-0 h-1 bg-primary z-[60] origin-left shadow-[0_0_10px_var(--color-primary)]"
        style={{ scaleX }}
      />

      <Header />

      <main>
        <Hero />
        <TrustBar />
        <div id="comparison"><ComparisonTable /></div>
        <HowItWorks />
        <FeatureSpotlight />
        <Benefits />
        <TrustTransition />
        <OrderSection />
        <LifestyleCTA />
        <div id="reviews"><Reviews /></div>
        <ReviewSection />
        <FAQ />
        <ImageCTA />
        <PageContentSection path="/" />
      </main>

      <Footer />
      <StickyCTA />
    </div>
  );
}
