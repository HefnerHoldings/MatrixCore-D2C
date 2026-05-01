import { Route, Switch } from "wouter";
import PartnerPortal from "./PartnerPortal";

// Hele appen ER partner-portalen — alle ruter renderer det samme
// shell-komponentet, som internt avgjør hvilken seksjon som vises basert
// på `useLocation()`. Dette matcher hvordan PartnerPortal allerede
// fungerer; vi trenger bare en wouter-router som fanger alle stier slik
// at `setLocation()` virker som forventet.
export default function App() {
  return (
    <Switch>
      <Route path="/:rest*" component={PartnerPortal} />
    </Switch>
  );
}
