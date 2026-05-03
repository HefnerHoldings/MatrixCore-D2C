import { HeroBlokk } from "@blocks";
import { useDemoFlag } from "@/hooks/useDemoFlag";
export default function Preview() {
  const demo = useDemoFlag();
  return (
    <div style={{ padding: 24 }}>
      <HeroBlokk variant="bilde" demoData={demo} />
    </div>
  );
}
