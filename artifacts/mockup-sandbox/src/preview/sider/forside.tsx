import {
  AnmeldelsesStripe,
  CookieBanner,
  Footer,
  MegaMeny,
  ProduktGrid,
  SegmentHero,
  USPStripe,
} from "@blocks";
import { SideSkall } from "./_skall";

export default function Preview() {
  return (
    <SideSkall
      side="forside"
      beskrivelse="MegaMeny + SegmentHero + USPStripe + ProduktGrid + AnmeldelsesStripe + Footer + CookieBanner"
    >
      <MegaMeny variant="desktop" />
      <SegmentHero variant="anonym" />
      <USPStripe />
      <ProduktGrid variant="4-opp" />
      <AnmeldelsesStripe />
      <Footer />
      <CookieBanner />
    </SideSkall>
  );
}
