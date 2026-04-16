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
import { RevealSection } from "@/components/RevealSection";

import { Header } from "@/components/landing/Header";
import { PageContentSection } from "@/components/PageContentSection";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

interface ProductInfo {
  price: string;
  currency: string;
  aggregateRating: { ratingValue: string; reviewCount: string } | null;
}

export default function Home() {
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, {
    stiffness: 100,
    damping: 30,
    restDelta: 0.001
  });

  const { data: productInfo } = useQuery<ProductInfo>({
    queryKey: ["/api/product-info"],
  });

  const productSchema = useMemo(() => {
    const price = productInfo?.price || "399";
    const currency = productInfo?.currency || "NOK";
    const aggregateRating = productInfo?.aggregateRating
      ? {
          "aggregateRating": {
            "@type": "AggregateRating",
            "ratingValue": productInfo.aggregateRating.ratingValue,
            "bestRating": "5",
            "worstRating": "1",
            "reviewCount": productInfo.aggregateRating.reviewCount,
          }
        }
      : {};

    return {
      "@context": "https://schema.org",
      "@type": "Product",
      "name": "Royal Tan Betakaroten",
      "description": "Norges mest effektive betakaroten-tilskudd med 21 aktive ingredienser for naturlig gylden brunfarge, sterk hud og vakkert hår.",
      "brand": { "@type": "Brand", "name": "Royal Tan" },
      "url": "https://betakaroten.plus",
      "image": "https://betakaroten.plus/og-image.png",
      ...aggregateRating,
      "offers": {
        "@type": "Offer",
        "priceCurrency": currency,
        "price": price,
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
            "currency": currency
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
    };
  }, [productInfo]);

  const jsonLdSchemas = useMemo(() => [
    productSchema,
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
  ], [productSchema]);

  return (
    <motion.div
      className="min-h-screen bg-background text-foreground font-sans selection:bg-primary/30 selection:text-primary-foreground"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.5, ease: "easeOut" }}
    >
      <SEOHead 
        title="Betakaroten - Norges beste kosttilskudd for naturlig solbrun hud"
        description="Oppdag Norges mest effektive betakaroten-tilskudd. Naturlig gylden brunfarge, styrket hud og hår. 21 aktive ingredienser inkludert Black Carrot. Gratis frakt og 40% velkomstrabatt."
        keywords="betakaroten, beste betakaroten, betakaroten kosttilskudd, naturlig betakaroten, betakaroten for solbrun, Royal Tan, betakaroten Norge, solbrun uten sol"
        canonicalPath="/"
        jsonLd={jsonLdSchemas}
      />
      
      {/* Scroll Progress Bar */}
      <motion.div
        className="fixed top-0 left-0 right-0 h-[2px] bg-primary z-[60] origin-left"
        style={{ scaleX, boxShadow: "0 0 8px rgba(212,175,55,0.6)" }}
      />

      <Header />

      <main>
        {/* Hero — no reveal wrapper, loads immediately */}
        <Hero />

        <RevealSection delay={0.05}>
          <TrustBar />
        </RevealSection>

        <RevealSection delay={0.05}>
          <div id="comparison">
            <ComparisonTable />
          </div>
        </RevealSection>

        <RevealSection delay={0.05}>
          <HowItWorks />
        </RevealSection>

        <RevealSection delay={0.05}>
          <FeatureSpotlight />
        </RevealSection>

        <RevealSection delay={0.05}>
          <Benefits />
        </RevealSection>

        <RevealSection delay={0.05}>
          <TrustTransition />
        </RevealSection>

        <RevealSection delay={0.05} distance={20}>
          <OrderSection />
        </RevealSection>

        <RevealSection delay={0.05}>
          <LifestyleCTA />
        </RevealSection>

        <RevealSection delay={0.05}>
          <div id="reviews">
            <Reviews />
          </div>
        </RevealSection>

        <RevealSection delay={0.05}>
          <ReviewSection />
        </RevealSection>

        <RevealSection delay={0.05}>
          <FAQ />
        </RevealSection>

        <RevealSection delay={0.05}>
          <ImageCTA />
        </RevealSection>

        <RevealSection delay={0.05}>
          <PageContentSection path="/" />
        </RevealSection>
      </main>

      <Footer />
      <StickyCTA />
    </motion.div>
  );
}
