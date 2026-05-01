import { Route, Router, Switch } from "wouter";
import PartnerPortal from "./PartnerPortal";
import { resolveTenant } from "./lib/tenant";

// Hele appen ER partner-portalen — alle ruter renderer det samme
// shell-komponentet, som internt avgjør hvilken seksjon som vises basert
// på `useLocation()`.
//
// Når tenant kommer fra `/t/<slug>/...`-prefiks (sjelden multi-tenant-
// modus) setter vi `Router base="/t/<slug>"` slik at `setLocation("/")`
// fortsatt blir relativ til prefikset. På subdomene-modus er base tom og
// router fungerer som før.
export default function App() {
  const tenant = resolveTenant();
  return (
    <Router base={tenant.basePath || ""}>
      <Switch>
        <Route path="/:rest*" component={PartnerPortal} />
      </Switch>
    </Router>
  );
}
