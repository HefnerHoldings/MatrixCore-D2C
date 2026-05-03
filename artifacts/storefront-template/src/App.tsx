import { Route, Switch, Link } from "wouter";
import Home from "./pages/Home";
import Product from "./pages/Product";
import Category from "./pages/Category";
import Checkout from "./pages/Checkout";
import Takk from "./pages/Takk";
import Portal from "./pages/Portal";
import Vilkar from "./pages/Vilkar";
import { TrackingRoot } from "./components/TrackingRoot";
import { HelloFrontBanner } from "./components/HelloFrontBanner";
import { ExitIntentOverlay } from "./components/ExitIntentOverlay";

export default function App() {
  return (
    <div style={{ fontFamily: "system-ui, sans-serif", maxWidth: 960, margin: "0 auto", padding: 16 }}>
      <TrackingRoot />
      <HelloFrontBanner />
      {/* Exit-intent-overlay. Vises én gang per økt når
          brukeren beveger seg ut av siden. Konfig via admin (mockup:
          DEFAULT_EXIT_INTENT). */}
      <ExitIntentOverlay />
      <header style={{ marginBottom: 24, borderBottom: "1px solid #eee", paddingBottom: 12 }}>
        <nav style={{ display: "flex", gap: 16, fontSize: 14 }}>
          <Link href="/">Hjem</Link>
          <Link href="/portal">Min side</Link>
          <Link href="/vilkar">Vilkår</Link>
        </nav>
      </header>
      <main>
        <Switch>
          <Route path="/" component={Home} />
          <Route path="/produkt/:slug" component={Product} />
          <Route path="/kategori/:slug" component={Category} />
          <Route path="/kasse" component={Checkout} />
          <Route path="/takk/:orderId" component={Takk} />
          <Route path="/portal" component={Portal} />
          <Route path="/vilkar" component={Vilkar} />
          <Route>
            <div>Side ikke funnet.</div>
          </Route>
        </Switch>
      </main>
    </div>
  );
}
