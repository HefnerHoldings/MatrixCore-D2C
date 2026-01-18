import { Hero } from "@/components/landing/Hero";
import { TrustBar } from "@/components/landing/TrustBar";
import { Benefits } from "@/components/landing/Benefits";
import { FeatureSpotlight } from "@/components/landing/FeatureSpotlight";
import { RoutineSpotlight } from "@/components/landing/RoutineSpotlight";
import { HowItWorks } from "@/components/landing/HowItWorks";
import { Reviews } from "@/components/landing/Reviews";
import { FAQ } from "@/components/landing/FAQ";
import { ComplianceBlock } from "@/components/landing/ComplianceBlock";
import { Footer } from "@/components/landing/Footer";
import { StickyCTA } from "@/components/landing/StickyCTA";
import { ComparisonTable } from "@/components/landing/ComparisonTable";
import { ImageCTA } from "@/components/landing/ImageCTA";
import { LifestyleCTA } from "@/components/landing/LifestyleCTA";
import { DailyRoutineCTA } from "@/components/landing/DailyRoutineCTA";
import { OrderSection } from "@/components/landing/OrderSection";
import { motion, useScroll, useSpring } from "framer-motion";
import { SEOHead } from "@/components/SEOHead";

import { Header } from "@/components/landing/Header";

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
        <DailyRoutineCTA />
        <FeatureSpotlight />
        <RoutineSpotlight />
        <Benefits />
        <ImageCTA />
        <OrderSection />
        <LifestyleCTA />
        <div id="reviews"><Reviews /></div>
        <FAQ />
      </main>

      <Footer />
      <StickyCTA />
    </div>
  );
}
