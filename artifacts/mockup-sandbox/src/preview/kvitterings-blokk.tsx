import { KvitteringsBlokk } from "@blocks";
import { useDemoFlag } from "@/hooks/useDemoFlag";
export default function Preview() {
  const demo = useDemoFlag();
  return (
    <div style={{ padding: 24 }}>
      <KvitteringsBlokk variant="placeholder" demoData={demo} />
    </div>
  );
}
