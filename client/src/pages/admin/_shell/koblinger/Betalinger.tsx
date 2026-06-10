// Task #1664 — Samlet Betalinger-side med 4 faner (Stripe / Vipps / Klarna /
// Webhook-replay) som tidligere var 4 separate sidebar-rader under
// Koblinger → Infrastruktur. Hver fane bruker den eksisterende
// `*BetalingerPanel`-komponenten i `embedded`-modus slik at funksjonalitet
// og data-testid-er er bevart. URL-ene `/admin/koblinger/{stripe|vipps|
// klarna|betalinger/replay}` virker fortsatt — wouter routes dem hit og
// fanen velges fra URL-slugen.
import { useMemo } from "react";
import { useLocation } from "wouter";
import { ACCENTS, NerveShell } from "../shared/_shell";
import { useKoblingerNav } from "./useKoblingerNav";
import { StripeBetalingerPanel } from "./StripeBetalinger";
import { VippsBetalingerPanel } from "./VippsBetalinger";
import { KlarnaBetalingerPanel } from "./KlarnaBetalinger";
import { WebhookReplayPanel } from "./WebhookReplay";

const accent = ACCENTS.violet;

type TabKey = "stripe" | "vipps" | "klarna" | "replay";

const TABS: ReadonlyArray<{ key: TabKey; label: string; path: string }> = [
  { key: "stripe", label: "Stripe", path: "/admin/koblinger/stripe" },
  { key: "vipps", label: "Vipps", path: "/admin/koblinger/vipps" },
  { key: "klarna", label: "Klarna", path: "/admin/koblinger/klarna" },
  { key: "replay", label: "Webhook-replay", path: "/admin/koblinger/betalinger/replay" },
];

export function tabFromPath(location: string): TabKey {
  // wouter's `useLocation()` kan returnere både med og uten query/hash —
  // strip dem før matching slik at deep-links med ?front=… eller #anchor
  // også åpner riktig fane (Task #1664 code-review).
  const pathname = location.split("?")[0].split("#")[0];
  if (pathname.endsWith("/betalinger/replay")) return "replay";
  if (pathname.endsWith("/vipps")) return "vipps";
  if (pathname.endsWith("/klarna")) return "klarna";
  // /admin/koblinger/betalinger og /admin/koblinger/stripe → Stripe (default).
  return "stripe";
}

function TabButton({
  active, label, onClick, testId,
}: { active: boolean; label: string; onClick: () => void; testId: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testId}
      className={`px-4 py-2 text-sm border-b-2 transition-colors ${
        active
          ? "border-violet-600 text-slate-900 font-semibold"
          : "border-transparent text-slate-500 hover:text-slate-700"
      }`}
    >
      {label}
    </button>
  );
}

export default function Betalinger() {
  const [location, setLocation] = useLocation();
  const activeTab = useMemo<TabKey>(() => tabFromPath(location), [location]);
  // Sidebar-aktiv state: marker nav-raden "betalinger" som aktiv på alle
  // fire faner. `useKoblingerNav` matcher mot id `betalinger`.
  const nav = useKoblingerNav("betalinger");

  return (
    <NerveShell
      activeHub="koblinger"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Koblinger", "Betalinger"]}
      pageTitle="Betalinger"
      pageSubtitle="Per-front PSP-konfigurasjon, transaksjonslogg, refusjon og webhook-replay"
      nav={nav}
      accent={accent}
    >
      <div className="border-b border-slate-200 mb-4 flex flex-wrap" data-testid="tabs-betalinger">
        {TABS.map((t) => (
          <TabButton
            key={t.key}
            active={activeTab === t.key}
            label={t.label}
            testId={`tab-betalinger-${t.key}`}
            onClick={() => {
              if (location !== t.path) setLocation(t.path);
            }}
          />
        ))}
      </div>

      {activeTab === "stripe" && <StripeBetalingerPanel embedded />}
      {activeTab === "vipps" && <VippsBetalingerPanel embedded />}
      {activeTab === "klarna" && <KlarnaBetalingerPanel embedded />}
      {activeTab === "replay" && <WebhookReplayPanel />}
    </NerveShell>
  );
}
