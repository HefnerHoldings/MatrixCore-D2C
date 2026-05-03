import {
  AnmeldelsesStripe,
  BundleBlokk,
  FAQTrekkspill,
  Footer,
  HeroBlokk,
  MegaMeny,
  ProduktGrid,
  USPStripe,
} from "@blocks";
import { SideSkall } from "./_skall";

export default function Preview() {
  return (
    <SideSkall
      side="produkt"
      beskrivelse="MegaMeny + HeroBlokk(bilde) + USPStripe + BundleBlokk + AnmeldelsesStripe + ProduktGrid(karusell) + FAQTrekkspill + Footer"
    >
      <MegaMeny variant="desktop" />
      <HeroBlokk variant="bilde" />
      <USPStripe />
      <BundleBlokk />
      <AnmeldelsesStripe />
      <ProduktGrid variant="karusell" />
      <FAQTrekkspill />
      <Footer />
    </SideSkall>
  );
}
