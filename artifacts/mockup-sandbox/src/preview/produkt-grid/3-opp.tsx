import { ProduktGrid } from "@blocks";
import { useDemoFlag } from "@/hooks/useDemoFlag";
export default function Preview() {
  const demo = useDemoFlag();
  return (
    <div style={{ padding: 24 }}>
      <ProduktGrid variant="3-opp" demoData={demo} />
    </div>
  );
}
