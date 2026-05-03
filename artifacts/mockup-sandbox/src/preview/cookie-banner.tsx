import { CookieBanner } from "@blocks";
import { useDemoFlag } from "@/hooks/useDemoFlag";
export default function Preview() {
  const demo = useDemoFlag();
  return (
    <div style={{ padding: 24 }}>
      <CookieBanner variant="placeholder" demoData={demo} />
    </div>
  );
}
