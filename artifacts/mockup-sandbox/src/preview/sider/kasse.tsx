import {
  ExitIntentOverlay,
  Footer,
  MegaMeny,
  ProduktGrid,
  USPStripe,
} from "@blocks";
import { SideSkall } from "./_skall";

export default function Preview() {
  return (
    <SideSkall
      side="kasse"
      beskrivelse="MegaMeny + USPStripe + ProduktGrid(karusell) + ExitIntentOverlay + Footer"
    >
      <MegaMeny variant="desktop" />
      <USPStripe />
      <ProduktGrid variant="karusell" />
      <ExitIntentOverlay />
      <Footer />
    </SideSkall>
  );
}
