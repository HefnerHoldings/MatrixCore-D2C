import { Hero } from "@/components/landing/Hero";
import { TrustBar } from "@/components/landing/TrustBar";
import { Benefits } from "@/components/landing/Benefits";
import { HowItWorks } from "@/components/landing/HowItWorks";
import { IngredientsPanel } from "@/components/landing/IngredientsPanel";
import { Reviews } from "@/components/landing/Reviews";
import { FAQ } from "@/components/landing/FAQ";
import { ComplianceBlock } from "@/components/landing/ComplianceBlock";
import { Footer } from "@/components/landing/Footer";
import { StickyCTA } from "@/components/landing/StickyCTA";
import { ComparisonTable } from "@/components/landing/ComparisonTable";
import { ImageCTA } from "@/components/landing/ImageCTA";
import { LifestyleCTA } from "@/components/landing/LifestyleCTA";
import { DailyRoutineCTA } from "@/components/landing/DailyRoutineCTA";
import { motion, useScroll, useSpring } from "framer-motion";

export default function Home() {
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, {
    stiffness: 100,
    damping: 30,
    restDelta: 0.001
  });

  return (
    <div className="min-h-screen bg-background text-foreground font-sans selection:bg-primary/30 selection:text-primary-foreground">
      {/* Scroll Progress Bar */}
      <motion.div
        className="fixed top-0 left-0 right-0 h-1 bg-primary z-50 origin-left shadow-[0_0_10px_var(--color-primary)]"
        style={{ scaleX }}
      />

      <nav className="fixed top-0 left-0 right-0 z-40 bg-background/80 backdrop-blur-md border-b border-white/5 h-16 flex items-center">
        <div className="container mx-auto px-4 flex justify-between items-center">
          <span className="text-xl font-serif font-bold text-primary tracking-wider">ROYAL TAN</span>
          <div className="hidden md:flex gap-6 text-sm font-medium text-muted-foreground">
            <a href="#comparison" className="hover:text-primary transition-colors">Testresultat</a>
            <a href="#ingredients" className="hover:text-primary transition-colors">Ingredienser</a>
            <a href="#reviews" className="hover:text-primary transition-colors">Omtaler</a>
          </div>
        </div>
      </nav>

      <main>
        <Hero />
        <TrustBar />
        <div id="comparison"><ComparisonTable /></div>
        <HowItWorks />
        <Benefits />
        <DailyRoutineCTA />
        <ImageCTA />
        <IngredientsPanel />
        <LifestyleCTA />
        <div id="reviews"><Reviews /></div>
        <FAQ />
        <ComplianceBlock />
      </main>

      <Footer />
      <StickyCTA />
    </div>
  );
}
