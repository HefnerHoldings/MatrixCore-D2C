import { TabletShowcase } from "@/components/landing/TabletShowcase";
import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { OrderSection } from "@/components/landing/OrderSection";

export default function BenefitsPage() {
  return (
    <div className="min-h-screen bg-background font-sans">
      <Header />
      <main className="pt-24">
        <TabletShowcase />
        <OrderSection />
      </main>
      <Footer />
    </div>
  );
}
