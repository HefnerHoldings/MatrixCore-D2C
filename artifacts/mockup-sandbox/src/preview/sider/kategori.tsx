import {
  Footer,
  HeroBlokk,
  KategoriKort,
  MegaMeny,
  ProduktGrid,
  USPStripe,
} from "@blocks";
import { SideSkall } from "./_skall";

export default function Preview() {
  return (
    <SideSkall
      side="kategori"
      beskrivelse="MegaMeny + HeroBlokk(tekst) + KategoriKort + ProduktGrid(3-opp) + USPStripe + Footer"
    >
      <MegaMeny variant="desktop" />
      <HeroBlokk variant="tekst" />
      <KategoriKort />
      <ProduktGrid variant="3-opp" />
      <USPStripe />
      <Footer />
    </SideSkall>
  );
}
