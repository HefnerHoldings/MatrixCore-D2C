import { Route, Switch, Link } from "wouter";
import { Suspense, lazy, useState } from "react";
import AdminDebugBanner from "./components/AdminDebugBanner";
import SearchModal from "./components/SearchModal";
import { ChatBubble } from "./components/ChatBubble";

const Home = lazy(() => import("./pages/Home"));
const SlikFungererDet = lazy(() => import("./pages/SlikFungererDet"));
const Virkestoffer = lazy(() => import("./pages/Virkestoffer"));
const Teknologi = lazy(() => import("./pages/Teknologi"));
const Bestill = lazy(() => import("./pages/Bestill"));
const Takk = lazy(() => import("./pages/Takk"));
const Vilkar = lazy(() => import("./pages/Vilkar"));
const Integritetspolicy = lazy(() => import("./pages/Integritetspolicy"));
const AngrerettRetur = lazy(() => import("./pages/AngrerettRetur"));
const ReturStatus = lazy(() => import("./pages/ReturStatus"));
const Blogg = lazy(() => import("./pages/Blogg"));
const Article = lazy(() => import("./pages/Article"));
const Category = lazy(() => import("./pages/Category"));
const MinSide = lazy(() => import("./pages/MinSide"));
const Anmeldelse = lazy(() => import("./pages/Anmeldelse"));
const Undersokelse = lazy(() => import("./pages/Undersokelse"));
const UndersokelseOpplasting = lazy(() => import("./pages/UndersokelseOpplasting"));
const Landing = lazy(() => import("./pages/Landing"));
const NotFound = lazy(() => import("./pages/NotFound"));
const Sok = lazy(() => import("./pages/Sok"));
const Medlemskap = lazy(() => import("./pages/Medlemskap"));
const MinSideMedlemskap = lazy(() => import("./pages/MinSideMedlemskap"));
const MinSideBedriftMedlemmer = lazy(() => import("./pages/MinSideBedriftMedlemmer"));
const MinSideBedriftInnstillinger = lazy(() => import("./pages/MinSideBedriftInnstillinger"));
const MinSideGave = lazy(() => import("./pages/MinSideGave"));
const MinSideGaveClaim = lazy(() => import("./pages/MinSideGaveClaim"));
const MinSideOverforingClaim = lazy(() => import("./pages/MinSideOverforingClaim"));

function PageLoader() {
  return <div className="rt-card" style={{ textAlign: "center" }}>Laster …</div>;
}

export default function App() {
  const [searchOpen, setSearchOpen] = useState(false);
  return (
    <div className="rt-shell">
      {/* Task #2445 — Helpdesk MVP-1. */}
      <ChatBubble />
      <header className="rt-header">
        <Link href="/" className="rt-brand">Ditt Produkt</Link>
        <nav className="rt-nav">
          <Link href="/slik-fungerer-det">Slik fungerer det</Link>
          <Link href="/virkestoffer">Virkestoffer</Link>
          <Link href="/teknologi">Teknologi</Link>
          <Link href="/blogg">Blogg</Link>
          <Link href="/min-side">Min side</Link>
          <button
            type="button"
            data-testid="button-open-search"
            aria-label="Søk"
            onClick={() => setSearchOpen(true)}
            style={{
              background: "transparent",
              border: "none",
              cursor: "pointer",
              fontSize: "1.1rem",
              padding: "0 8px",
              color: "inherit",
            }}
          >
            🔍
          </button>
          <Link href="/bestill" className="rt-button" style={{ padding: "8px 16px", fontSize: "0.85rem" }}>Bestill</Link>
        </nav>
      </header>

      <SearchModal open={searchOpen} onClose={() => setSearchOpen(false)} />

      <main>
        <Suspense fallback={<PageLoader />}>
          <Switch>
            <Route path="/" component={Home} />
            <Route path="/slik-fungerer-det" component={SlikFungererDet} />
            <Route path="/virkestoffer" component={Virkestoffer} />
            <Route path="/teknologi" component={Teknologi} />
            <Route path="/bestill" component={Bestill} />
            <Route path="/takk/:orderId" component={Takk} />
            <Route path="/takk" component={Takk} />
            <Route path="/vilkar" component={Vilkar} />
            <Route path="/integritetspolicy" component={Integritetspolicy} />
            <Route path="/angrerett" component={AngrerettRetur} />
            <Route path="/angrerett-retur" component={AngrerettRetur} />
            <Route path="/retur/status/:token" component={ReturStatus} />
            <Route path="/blogg" component={Blogg} />
            <Route path="/blogg/:slug" component={Article} />
            <Route path="/artikkel/:slug" component={Article} />
            <Route path="/kategori/:slug" component={Category} />
            <Route path="/min-side/medlemskap/gave/:token" component={MinSideGaveClaim} />
            <Route path="/min-side/medlemskap/overforing/:token" component={MinSideOverforingClaim} />
            <Route path="/min-side/medlemskap" component={MinSideMedlemskap} />
            <Route path="/min-side/bedrift/medlemmer" component={MinSideBedriftMedlemmer} />
            <Route path="/min-side/bedrift/innstillinger" component={MinSideBedriftInnstillinger} />
            <Route path="/min-side/gave" component={MinSideGave} />
            <Route path="/min-side/:rest*" component={MinSide} />
            <Route path="/min-side" component={MinSide} />
            <Route path="/anmeldelse/:token" component={Anmeldelse} />
            <Route path="/undersokelse/opplasting/:token" component={UndersokelseOpplasting} />
            <Route path="/undersokelse/:token" component={Undersokelse} />
            <Route path="/landing/:slug" component={Landing} />
            <Route path="/sok" component={Sok} />
            <Route path="/medlemskap" component={Medlemskap} />
            <Route component={NotFound} />
          </Switch>
        </Suspense>
      </main>

      <footer className="rt-footer">
        <div>© {new Date().getFullYear()} Ditt Produkt</div>
        <nav style={{ display: "flex", gap: 16 }}>
          <Link href="/vilkar">Vilkår</Link>
          <Link href="/integritetspolicy">Personvern</Link>
          <Link href="/angrerett">Angrerett &amp; retur</Link>
        </nav>
      </footer>

      <AdminDebugBanner />
    </div>
  );
}
