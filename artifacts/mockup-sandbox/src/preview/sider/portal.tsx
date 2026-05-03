import {
  FAQTrekkspill,
  Footer,
  LojalitetsWidget,
  MegaMeny,
  ProduktGrid,
  SegmentHero,
} from "@blocks";
import { SideSkall } from "./_skall";

export default function Preview() {
  return (
    <SideSkall
      side="portal"
      beskrivelse="MegaMeny + SegmentHero(returnerende) + LojalitetsWidget + ProduktGrid(3-opp) + FAQTrekkspill + Footer"
    >
      <MegaMeny variant="desktop" />
      <SegmentHero variant="returnerende" />
      <LojalitetsWidget />
      <ProduktGrid variant="3-opp" />
      <FAQTrekkspill />
      <Footer />
    </SideSkall>
  );
}
