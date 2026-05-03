import {
  AnmeldelsesStripe,
  Footer,
  KvitteringsBlokk,
  LojalitetsWidget,
  MegaMeny,
  ProduktGrid,
} from "@blocks";
import { SideSkall } from "./_skall";

export default function Preview() {
  return (
    <SideSkall
      side="takk"
      beskrivelse="MegaMeny + KvitteringsBlokk + LojalitetsWidget + ProduktGrid(karusell) + AnmeldelsesStripe + Footer"
    >
      <MegaMeny variant="desktop" />
      <KvitteringsBlokk />
      <LojalitetsWidget />
      <ProduktGrid variant="karusell" />
      <AnmeldelsesStripe />
      <Footer />
    </SideSkall>
  );
}
