import { Route, Switch, Link } from "wouter";
import Home from "./pages/Home";
import Product from "./pages/Product";
import Category from "./pages/Category";
import Checkout from "./pages/Checkout";
import Takk from "./pages/Takk";
import Portal from "./pages/Portal";
import Vilkar from "./pages/Vilkar";
import Quiz from "./pages/Quiz";
import Live from "./pages/Live";
import Landing from "./pages/Landing";
import OmOss from "./pages/OmOss";
import Kontakt from "./pages/Kontakt";
import Rebestill from "./pages/Rebestill";
import Forhandsfyll from "./pages/Forhandsfyll";
import Undersokelse from "./pages/Undersokelse";
import Article from "./pages/Article";
import Sok from "./pages/Sok";
import AngrerettRetur from "./pages/AngrerettRetur";
import ReturStatus from "./pages/ReturStatus";
import OrdreTidslinje from "./pages/min-side/ordre/Tidslinje";
import BookingPage from "./pages/Booking";
import ReschedulePage from "./pages/Reschedule";
import BilletterPage from "./pages/Billetter";
import BillettPage from "./pages/min-side/Billett";
import { TrackingRoot } from "./components/TrackingRoot";
import { HelloFrontBanner } from "./components/HelloFrontBanner";
import { ExitIntentOverlay } from "./components/ExitIntentOverlay";
import { DesignChecklistOverlay } from "./components/DesignChecklistOverlay";
import { CookieBanner } from "./components/CookieBanner";
import { ChatBubble } from "./components/ChatBubble";
import { LocalePicker } from "./components/LocalePicker";
import { I18nProvider } from "./lib/i18n";

export default function App() {
  return (
    <I18nProvider>
    <div style={{ fontFamily: "system-ui, sans-serif", maxWidth: 960, margin: "0 auto", padding: 16 }}>
      <TrackingRoot />
      <HelloFrontBanner />
      {/* Exit-intent-overlay. Vises én gang per økt når
          brukeren beveger seg ut av siden. Konfig via admin (mockup:
          DEFAULT_EXIT_INTENT). */}
      <ExitIntentOverlay />
      {/* Task #772 — Design-checklist øverst, kun aktiv i ?design=1 / dev. */}
      <DesignChecklistOverlay />
      {/* Task #581 — Cookie-banner mountes globalt slik at samtykke-dialogen
          vises på alle storefront-ruter. Komponenten henter konfig via SDK
          og rendrer ingenting når feature er av i prod (se task #563). */}
      <CookieBanner />
      {/* Task #2445 — Helpdesk MVP-1: chat med Orb førstelinje + handoff. */}
      <ChatBubble />
      <header style={{ marginBottom: 24, borderBottom: "1px solid #eee", paddingBottom: 12 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
          <nav style={{ display: "flex", gap: 16, fontSize: 14, flexWrap: "wrap" }}>
            <Link href="/">Hjem</Link>
            <Link href="/portal">Min side</Link>
            <Link href="/quiz">Quiz</Link>
            <Link href="/om-oss">Om oss</Link>
            <Link href="/kontakt">Kontakt</Link>
            <Link href="/vilkar">Vilkår</Link>
          </nav>
          {/* Task #828 — Språk + valuta-velger. Vises kun når fronten
              støtter mer enn én verdi i hver dimensjon. */}
          <LocalePicker />
        </div>
      </header>
      <main>
        <Switch>
          <Route path="/" component={Home} />
          <Route path="/produkt/:slug" component={Product} />
          <Route path="/kategori/:slug" component={Category} />
          <Route path="/kasse" component={Checkout} />
          <Route path="/takk/:orderId" component={Takk} />
          <Route path="/portal" component={Portal} />
          <Route path="/min-side/ordre/:orderId" component={OrdreTidslinje} />
          <Route path="/booking" component={BookingPage} />
          <Route path="/booking/endre" component={ReschedulePage} />
          <Route path="/billetter" component={BilletterPage} />
          <Route path="/min-side/billetter/:id" component={BillettPage} />
          <Route path="/vilkar/:kind" component={Vilkar} />
          <Route path="/vilkar" component={Vilkar} />
          <Route path="/quiz" component={Quiz} />
          <Route path="/live/:slug" component={Live} />
          <Route path="/landing/:slug" component={Landing} />
          <Route path="/om-oss" component={OmOss} />
          <Route path="/kontakt" component={Kontakt} />
          <Route path="/rebestill/:nonce" component={Rebestill} />
          <Route path="/forhandsfyll/:token" component={Forhandsfyll} />
          <Route path="/undersokelse/:token" component={Undersokelse} />
          <Route path="/artikkel/:slug" component={Article} />
          <Route path="/sok" component={Sok} />
          <Route path="/angrerett" component={AngrerettRetur} />
          <Route path="/angrerett-retur" component={AngrerettRetur} />
          <Route path="/retur/status/:token" component={ReturStatus} />
          <Route>
            <div>Side ikke funnet.</div>
          </Route>
        </Switch>
      </main>
    </div>
    </I18nProvider>
  );
}
