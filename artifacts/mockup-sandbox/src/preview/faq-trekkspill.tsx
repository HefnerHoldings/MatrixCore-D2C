import { FAQTrekkspill } from "@blocks";
import { useDemoFlag } from "@/hooks/useDemoFlag";
export default function Preview() {
  const demo = useDemoFlag();
  return (
    <div style={{ padding: 24 }}>
      <FAQTrekkspill variant="placeholder" demoData={demo} />
    </div>
  );
}
