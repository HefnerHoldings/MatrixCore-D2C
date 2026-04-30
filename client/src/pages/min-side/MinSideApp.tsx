import { useState, useEffect, useMemo } from "react";
import { Route, Switch, Link, useLocation, Redirect } from "wouter";
import { useQuery, useMutation } from "@tanstack/react-query";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  Calendar,
  CheckCircle,
  ChevronDown,
  ClipboardList,
  Copy,
  Gift,
  Home,
  LogOut,
  MapPin,
  Pause,
  Play,
  Settings,
  Share2,
  ShieldCheck,
  SkipForward,
  Sparkles,
  Star,
  XCircle,
  AlertCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { cn } from "@/lib/utils";
import { getLoyaltyTierStyle } from "@/lib/loyalty-tier";

// ---------- Types ----------

interface PortalCustomer {
  id: string;
  firstName: string | null;
  lastName: string | null;
  phone: string;
  email: string | null;
  address: string | null;
  zipCode: string | null;
  city: string | null;
}

function fullName(c: { firstName: string | null; lastName: string | null }): string {
  return [c.firstName, c.lastName].filter(Boolean).join(" ").trim();
}

interface PortalLoyaltyTier {
  sequence: number;
  name: string | null;
  threshold: number;
  thresholdKind: string;
  discountMode: string | null;
  discountValue: number;
  isCurrent: boolean;
  isNext: boolean;
}

interface PortalLoyalty {
  tierName: string | null;
  tierSequence: number;
  discountMode: string | null;
  discountValue: number;
  nextTierName: string | null;
  nextTierThreshold: number | null;
  renewalsToNextTier: number | null;
  nextTierDiscountMode: string | null;
  nextTierDiscountValue: number;
  tiers?: PortalLoyaltyTier[];
}

interface PortalSubscription {
  id: string;
  engine: string;
  status: string;
  planId: string | null;
  planName: string | null;
  basePrice: number | null;
  recurringAmount: number | null;
  nextBillingAt: string | null;
  nextPaymentDate: string | null;
  pausedUntil: string | null;
  cancelAtPeriodEnd: boolean | null;
  cancelledDate: string | null;
  cycleFrequencyUnit: string | null;
  cycleFrequencyValue: number | null;
  quantityPerDelivery: number | null;
  currentCycleNumber: number | null;
  startDate: string | null;
  loyalty: PortalLoyalty | null;
}

interface PortalOrder {
  id: string;
  wooOrderId: string | null;
  status: string;
  wooStatus: string | null;
  totalAmount: number | null;
  productName: string | null;
  quantity: number | null;
  sourceKind: string | null;
  subscriptionId: string | null;
  parentOrderId: string | null;
  isRenewal: boolean;
  createdAt: string;
}

interface PortalOrdersResponse {
  total: number;
  limit: number;
  offset: number;
  orders: PortalOrder[];
}

interface MeResponse {
  customer: PortalCustomer;
  subscriptions: PortalSubscription[];
}

// ---------- Helpers ----------

function formatNoDate(d: string | null | undefined): string {
  if (!d) return "—";
  const date = new Date(d);
  if (isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("nb-NO", { day: "numeric", month: "long", year: "numeric" });
}

function formatPrice(ore: number | null | undefined): string {
  if (ore == null) return "—";
  return `${(ore / 100).toLocaleString("nb-NO")} kr`;
}

function statusLabel(s: PortalSubscription): { text: string; tone: "ok" | "warn" | "err" | "muted" } {
  if (s.status === "cancelled") return { text: "Sagt opp", tone: "err" };
  if (s.cancelAtPeriodEnd) return { text: "Avsluttes etter neste leveranse", tone: "warn" };
  if (s.status === "paused") return { text: s.pausedUntil ? `Pauset til ${formatNoDate(s.pausedUntil)}` : "Pauset", tone: "warn" };
  if (s.status === "active") return { text: "Aktiv", tone: "ok" };
  return { text: s.status, tone: "muted" };
}

function orderStatusLabel(o: PortalOrder): string {
  const s = (o.wooStatus || o.status || "").toLowerCase();
  const map: Record<string, string> = {
    completed: "Levert",
    processing: "Under behandling",
    pending: "Venter",
    "on-hold": "På vent",
    cancelled: "Kansellert",
    refunded: "Refundert",
    failed: "Mislyktes",
  };
  return map[s] || o.wooStatus || o.status || "Ukjent";
}

function isMutableSubscription(s: PortalSubscription): boolean {
  return s.engine === "internal" && s.status !== "cancelled";
}

// ---------- Login ----------

type LoginMethod = "phone" | "email";

function LoginScreen() {
  // Pre-fill phone or email from query params so customers landing here right
  // after the bestill thank-you screen can request a code in one tap.
  const initial = (() => {
    if (typeof window === "undefined") return { method: "phone" as LoginMethod, phone: "", email: "" };
    try {
      const params = new URLSearchParams(window.location.search);
      const p = params.get("phone")?.trim() || "";
      const e = params.get("email")?.trim() || "";
      // If only email was provided, default the method to email.
      const method: LoginMethod = !p && e ? "email" : "phone";
      return { method, phone: p, email: e };
    } catch {
      return { method: "phone" as LoginMethod, phone: "", email: "" };
    }
  })();

  const [method, setMethod] = useState<LoginMethod>(initial.method);
  const [step, setStep] = useState<"identifier" | "code">("identifier");
  const [phone, setPhone] = useState(initial.phone);
  const [email, setEmail] = useState(initial.email);
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [, setLocation] = useLocation();

  async function handleRequest(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    if (method === "phone") {
      if (phone.replace(/\D/g, "").length < 8) {
        setError("Skriv inn et gyldig telefonnummer");
        return;
      }
    } else {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        setError("Skriv inn en gyldig e-postadresse");
        return;
      }
    }
    setLoading(true);
    try {
      const body = method === "phone" ? { phone } : { email: email.trim() };
      const res = await apiRequest("POST", "/api/customer-portal/auth/request-code", body);
      const data = await res.json();
      setInfo(
        data.message ||
          (method === "phone"
            ? "Vi har sendt en kode på SMS."
            : "Vi har sendt en kode på e-post."),
      );
      setStep("code");
    } catch (err: any) {
      setError(err?.message?.includes(":") ? err.message.split(":").slice(1).join(":").trim() : "Kunne ikke sende kode. Prøv igjen.");
    } finally {
      setLoading(false);
    }
  }

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    if (!/^\d{6}$/.test(code)) {
      setError("Koden må være 6 sifre");
      return;
    }
    setLoading(true);
    try {
      const body = method === "phone" ? { phone, code } : { email: email.trim(), code };
      await apiRequest("POST", "/api/customer-portal/auth/verify-code", body);
      await queryClient.invalidateQueries({ queryKey: ["/api/customer-portal/me"] });
      setLocation("/min-side");
    } catch (err: any) {
      setError(err?.message?.includes(":") ? err.message.split(":").slice(1).join(":").trim() : "Innlogging feilet.");
    } finally {
      setLoading(false);
    }
  }

  function switchMethod(next: LoginMethod) {
    if (next === method || loading) return;
    setMethod(next);
    setError(null);
    setInfo(null);
  }

  const identifierLabel = method === "phone" ? "telefonnummer" : "e-postadresse";

  return (
    <div className="min-h-screen bg-stone-50 flex items-center justify-center px-4 py-12">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md"
      >
        <div className="text-center mb-6">
          <h1 className="text-3xl font-light text-stone-900 mb-1" style={{ fontFamily: "Georgia, serif" }}>Min side</h1>
          <p className="text-stone-500 text-sm">Royal Tan</p>
        </div>
        <Card className="border-stone-200 shadow-sm">
          <CardContent className="p-6">
            {step === "identifier" && (
              <>
                <div
                  className="grid grid-cols-2 gap-1 p-1 mb-5 bg-stone-100 rounded-md"
                  role="tablist"
                  aria-label="Velg innloggingsmåte"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={method === "phone"}
                    onClick={() => switchMethod("phone")}
                    disabled={loading}
                    className={`text-sm py-2 rounded transition-colors ${
                      method === "phone"
                        ? "bg-white text-stone-900 shadow-sm font-medium"
                        : "text-stone-600 hover:text-stone-900"
                    }`}
                    data-testid="tab-method-phone"
                  >
                    Telefon
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={method === "email"}
                    onClick={() => switchMethod("email")}
                    disabled={loading}
                    className={`text-sm py-2 rounded transition-colors ${
                      method === "email"
                        ? "bg-white text-stone-900 shadow-sm font-medium"
                        : "text-stone-600 hover:text-stone-900"
                    }`}
                    data-testid="tab-method-email"
                  >
                    E-post
                  </button>
                </div>
                <form onSubmit={handleRequest} className="space-y-4">
                  {method === "phone" ? (
                    <div>
                      <Label htmlFor="phone">Telefonnummer</Label>
                      <Input
                        id="phone"
                        type="tel"
                        autoComplete="tel"
                        placeholder="+47 123 45 678"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        disabled={loading}
                        className="mt-1.5"
                        data-testid="input-phone"
                      />
                      <p className="text-xs text-stone-500 mt-1.5">
                        Vi sender en engangskode på SMS. Ingen passord trengs.
                      </p>
                    </div>
                  ) : (
                    <div>
                      <Label htmlFor="email">E-postadresse</Label>
                      <Input
                        id="email"
                        type="email"
                        autoComplete="email"
                        placeholder="navn@eksempel.no"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        disabled={loading}
                        className="mt-1.5"
                        data-testid="input-email"
                      />
                      <p className="text-xs text-stone-500 mt-1.5">
                        Vi sender en engangskode på e-post. Ingen passord trengs.
                      </p>
                    </div>
                  )}
                  {error && (
                    <div className="text-sm text-red-600 bg-red-50 border border-red-100 rounded p-2.5 flex gap-2" data-testid="text-login-error">
                      <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                      <span>{error}</span>
                    </div>
                  )}
                  <Button
                    type="submit"
                    disabled={loading}
                    className="w-full bg-[#D4AF37] hover:bg-[#B8962E] text-black"
                    data-testid="button-request-code"
                  >
                    {loading ? "Sender..." : "Send kode"}
                  </Button>
                </form>
              </>
            )}
            {step === "code" && (
              <form onSubmit={handleVerify} className="space-y-4">
                <div>
                  <Label htmlFor="code">Engangskode</Label>
                  <Input
                    id="code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    placeholder="6 sifre"
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                    disabled={loading}
                    className="mt-1.5 text-center tracking-[0.4em] text-lg font-mono"
                    data-testid="input-code"
                  />
                  {info && <p className="text-xs text-stone-500 mt-1.5">{info}</p>}
                </div>
                {error && (
                  <div className="text-sm text-red-600 bg-red-50 border border-red-100 rounded p-2.5 flex gap-2" data-testid="text-verify-error">
                    <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}
                <Button type="submit" disabled={loading} className="w-full bg-[#D4AF37] hover:bg-[#B8962E] text-black" data-testid="button-verify-code">
                  {loading ? "Logger inn..." : "Logg inn"}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  className="w-full"
                  onClick={() => {
                    setStep("identifier");
                    setCode("");
                    setError(null);
                    setInfo(null);
                  }}
                  data-testid="button-back-to-identifier"
                >
                  Bruk en annen {identifierLabel}
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
        <div className="text-center mt-6 text-sm">
          <Link href="/" className="text-stone-500 hover:text-stone-700" data-testid="link-back-to-site">← Tilbake til betakaroten.plus</Link>
        </div>
      </motion.div>
    </div>
  );
}

// ---------- Layout ----------

function PortalShell({ children, customer, onLogout }: {
  children: React.ReactNode;
  customer: PortalCustomer;
  onLogout: () => void;
}) {
  const [location] = useLocation();
  const [logoutDialogOpen, setLogoutDialogOpen] = useState(false);
  const navItems = [
    { path: "/min-side", label: "Oversikt", icon: Home },
    { path: "/min-side/bestillinger", label: "Bestillinger", icon: ClipboardList },
    { path: "/min-side/lojalitet", label: "Lojalitet", icon: Sparkles },
    { path: "/min-side/verv", label: "Verv en venn", icon: Gift },
    { path: "/min-side/adresse", label: "Adresse", icon: MapPin },
  ];

  return (
    <div className="min-h-screen bg-stone-50">
      <header className="bg-white border-b border-stone-200 sticky top-0 z-20">
        <div className="max-w-4xl mx-auto px-4 py-3 flex items-center justify-between">
          <div>
            <h1 className="text-base font-medium text-stone-900" style={{ fontFamily: "Georgia, serif" }}>Min side</h1>
            <p className="text-xs text-stone-500" data-testid="text-customer-name">{fullName(customer) || customer.phone}</p>
          </div>
          <Button variant="ghost" size="sm" onClick={() => setLogoutDialogOpen(true)} data-testid="button-logout">
            <LogOut className="w-4 h-4 mr-1.5" />
            Logg ut
          </Button>
          <AlertDialog open={logoutDialogOpen} onOpenChange={setLogoutDialogOpen}>
            <AlertDialogContent data-testid="dialog-confirm-logout">
              <AlertDialogHeader>
                <AlertDialogTitle>Vil du logge ut?</AlertDialogTitle>
                <AlertDialogDescription>
                  Du blir logget ut av Min side og må logge inn igjen for å se bestillinger og adresser.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel data-testid="button-cancel-logout">Avbryt</AlertDialogCancel>
                <AlertDialogAction
                  data-testid="button-confirm-logout"
                  onClick={() => { setLogoutDialogOpen(false); onLogout(); }}
                >
                  Logg ut
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
        <nav className="max-w-4xl mx-auto px-4 flex overflow-x-auto -mb-px">
          {navItems.map((item) => {
            const isActive = item.path === "/min-side"
              ? location === "/min-side"
              : location.startsWith(item.path);
            return (
              <Link
                key={item.path}
                href={item.path}
                className={`flex items-center gap-1.5 px-3 py-2.5 text-sm border-b-2 whitespace-nowrap transition-colors ${
                  isActive ? "border-[#D4AF37] text-stone-900 font-medium" : "border-transparent text-stone-500 hover:text-stone-800"
                }`}
                data-testid={`nav-${item.label.toLowerCase()}`}
              >
                <item.icon className="w-4 h-4" />
                {item.label}
              </Link>
            );
          })}
        </nav>
      </header>
      <main className="max-w-4xl mx-auto px-4 py-6">{children}</main>
    </div>
  );
}

// ---------- Subscription card + actions ----------

function SubscriptionCard({ sub, customer }: { sub: PortalSubscription; customer: PortalCustomer }) {
  const [, setLocation] = useLocation();
  const status = statusLabel(sub);
  const mutable = isMutableSubscription(sub);
  const { toast } = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [showDateInput, setShowDateInput] = useState(false);
  const [newDate, setNewDate] = useState("");
  const [showPauseInput, setShowPauseInput] = useState(false);
  const [pauseUntil, setPauseUntil] = useState("");
  const [showLoyaltyLadder, setShowLoyaltyLadder] = useState(false);

  async function runAction(name: string, fn: () => Promise<Response>, successMsg: string) {
    setBusy(name);
    try {
      await fn();
      await queryClient.invalidateQueries({ queryKey: ["/api/customer-portal/me"] });
      toast({ title: "Lagret", description: successMsg });
    } catch (err: any) {
      toast({
        title: "Noe gikk galt",
        description: err?.message?.includes(":") ? err.message.split(":").slice(1).join(":").trim() : "Prøv igjen.",
        variant: "destructive",
      });
    } finally {
      setBusy(null);
      setShowDateInput(false);
      setShowPauseInput(false);
    }
  }

  function frequencyLabel(): string {
    if (!sub.cycleFrequencyUnit || !sub.cycleFrequencyValue) return "";
    const unitMap: Record<string, string> = { day: "dag", days: "dag", week: "uke", weeks: "uke", month: "måned", months: "måned" };
    const u = unitMap[sub.cycleFrequencyUnit] || sub.cycleFrequencyUnit;
    return `Hver ${sub.cycleFrequencyValue} ${u}`;
  }

  // Mirror the API window: customers can move next delivery 2-90 days out.
  const minDateInput = useMemo(() => {
    const d = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
    return d.toISOString().split("T")[0];
  }, []);

  const maxDateInput = useMemo(() => {
    const d = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000);
    return d.toISOString().split("T")[0];
  }, []);

  return (
    <Card className="border-stone-200" data-testid={`card-subscription-${sub.id}`}>
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle className="text-base font-medium text-stone-900" data-testid={`text-plan-name-${sub.id}`}>
              {sub.planName || "Royal Tan"}
            </CardTitle>
            <p className="text-xs text-stone-500 mt-0.5">
              {frequencyLabel()}
              {sub.quantityPerDelivery && sub.quantityPerDelivery > 1 ? ` · ${sub.quantityPerDelivery} stk per levering` : ""}
            </p>
          </div>
          <Badge
            variant="outline"
            className={
              status.tone === "ok"
                ? "bg-green-50 text-green-700 border-green-200"
                : status.tone === "warn"
                ? "bg-amber-50 text-amber-700 border-amber-200"
                : status.tone === "err"
                ? "bg-red-50 text-red-700 border-red-200"
                : "bg-stone-50 text-stone-700 border-stone-200"
            }
            data-testid={`status-subscription-${sub.id}`}
          >
            {status.text}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-4 text-sm">
          <div>
            <p className="text-stone-500 text-xs uppercase tracking-wider mb-1">Neste leveranse</p>
            <p className="font-medium text-stone-900" data-testid={`text-next-date-${sub.id}`}>{formatNoDate(sub.nextBillingAt || sub.nextPaymentDate)}</p>
          </div>
          <div>
            <p className="text-stone-500 text-xs uppercase tracking-wider mb-1">Pris per leveranse</p>
            <p className="font-medium text-stone-900" data-testid={`text-price-${sub.id}`}>{formatPrice(sub.recurringAmount)}</p>
          </div>
        </div>

        {sub.loyalty && (sub.loyalty.tierName || sub.loyalty.discountValue > 0 || sub.loyalty.nextTierName) && (() => {
          const loyaltyTierStyle = getLoyaltyTierStyle(sub.loyalty.tierName);
          const isTopLoyaltyTier = Boolean(sub.loyalty.tierName && !sub.loyalty.nextTierName);
          return (
            <div
              className="text-xs bg-[#FAF6EC] border border-[#E8DDB8] rounded p-3 space-y-1"
              data-testid={`section-loyalty-${sub.id}`}
            >
              {sub.loyalty.tierName && (
                <p className="text-[#1C1C1C] flex items-center gap-2 flex-wrap" data-testid={`text-loyalty-tier-${sub.id}`}>
                  <span className="font-medium">Lojalitetsnivå:</span>
                  <span
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider",
                      isTopLoyaltyTier ? loyaltyTierStyle.solidBadgeClass : loyaltyTierStyle.badgeClass
                    )}
                    title={`Lojalitetsnivå: ${sub.loyalty.tierName}`}
                    data-testid={`badge-loyalty-tier-${sub.id}`}
                  >
                    {sub.loyalty.tierName}
                  </span>
                  {sub.loyalty.discountValue > 0 && (
                    <span className="text-[#B8962E]">
                      {sub.loyalty.discountMode === "percent"
                        ? `${sub.loyalty.discountValue}% rabatt`
                        : `${(sub.loyalty.discountValue / 100).toLocaleString("nb-NO")} kr rabatt`}
                    </span>
                  )}
                </p>
              )}
              {sub.loyalty.nextTierName && sub.loyalty.renewalsToNextTier != null && sub.loyalty.renewalsToNextTier > 0 && (() => {
                const nextTierStyle = getLoyaltyTierStyle(sub.loyalty.nextTierName);
                const threshold = sub.loyalty.nextTierThreshold;
                const remaining = sub.loyalty.renewalsToNextTier;
                const completed = threshold != null ? Math.max(0, threshold - remaining) : null;
                const pct = threshold != null && threshold > 0 && completed != null
                  ? Math.min(100, Math.max(0, Math.round((completed / threshold) * 100)))
                  : null;
                const nextDiscountValue = sub.loyalty.nextTierDiscountValue;
                const nextDiscountMode = sub.loyalty.nextTierDiscountMode;
                const nextDiscountText = nextDiscountValue > 0
                  ? nextDiscountMode === "percent"
                    ? `${nextDiscountValue}% rabatt`
                    : `${(nextDiscountValue / 100).toLocaleString("nb-NO")} kr rabatt`
                  : null;
                return (
                  <div className="space-y-1.5 pt-1" data-testid={`progress-loyalty-next-${sub.id}`}>
                    {pct != null && completed != null && threshold != null ? (
                      <>
                        <div
                          className="h-1.5 w-full rounded-full bg-[#E8DDB8]/60 overflow-hidden"
                          role="progressbar"
                          aria-valuemin={0}
                          aria-valuemax={threshold}
                          aria-valuenow={completed}
                          aria-label={`Fremgang mot ${sub.loyalty.nextTierName}`}
                        >
                          <div
                            className={cn("h-full rounded-full transition-all", nextTierStyle.dotClass)}
                            style={{ width: `${pct}%` }}
                            data-testid={`progress-loyalty-bar-${sub.id}`}
                          />
                        </div>
                        <p className="text-stone-600" data-testid={`text-loyalty-next-${sub.id}`}>
                          {completed} av {threshold} leveranser til{" "}
                          <span className="font-medium">{sub.loyalty.nextTierName}</span>
                        </p>
                      </>
                    ) : (
                      <p className="text-stone-600" data-testid={`text-loyalty-next-${sub.id}`}>
                        Du når <span className="font-medium">{sub.loyalty.nextTierName}</span> om{" "}
                        {remaining} {remaining === 1 ? "leveranse" : "leveranser"}.
                      </p>
                    )}
                    {nextDiscountText && (
                      <p className="text-[#B8962E]" data-testid={`text-loyalty-next-discount-${sub.id}`}>
                        <span className="font-medium">{sub.loyalty.nextTierName}</span> = {nextDiscountText}
                      </p>
                    )}
                  </div>
                );
              })()}
              {sub.loyalty.tiers && sub.loyalty.tiers.length > 0 && (
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => setShowLoyaltyLadder((v) => !v)}
                    className="flex items-center gap-1 text-[11px] font-medium text-[#7A5C00] hover:text-[#5A4400] transition-colors"
                    aria-expanded={showLoyaltyLadder}
                    aria-controls={`loyalty-ladder-${sub.id}`}
                    data-testid={`button-toggle-loyalty-ladder-${sub.id}`}
                  >
                    <ChevronDown
                      className={cn(
                        "h-3 w-3 transition-transform",
                        showLoyaltyLadder && "rotate-180",
                      )}
                    />
                    {showLoyaltyLadder ? "Skjul alle nivåer" : "Se alle nivåer og rabatter"}
                  </button>
                  {showLoyaltyLadder && (
                    <ul
                      id={`loyalty-ladder-${sub.id}`}
                      className="mt-2 space-y-1.5"
                      data-testid={`list-loyalty-ladder-${sub.id}`}
                    >
                      {sub.loyalty.tiers.map((tier) => {
                        const tierStyle = getLoyaltyTierStyle(tier.name);
                        const discountText = tier.discountValue > 0
                          ? tier.discountMode === "percent"
                            ? `${tier.discountValue}% rabatt`
                            : `${(tier.discountValue / 100).toLocaleString("nb-NO")} kr rabatt`
                          : null;
                        const thresholdLabel = tier.threshold === 0
                          ? "Fra start"
                          : `Fra ${tier.threshold} ${tier.threshold === 1 ? "leveranse" : "leveranser"}`;
                        return (
                          <li
                            key={tier.sequence}
                            className={cn(
                              "flex items-center gap-2 rounded px-2 py-1.5 text-[11px]",
                              tier.isCurrent
                                ? "bg-white border border-[#B8962E] ring-1 ring-[#B8962E]/30"
                                : tier.isNext
                                ? "bg-white/70 border border-[#E8DDB8]"
                                : "bg-transparent border border-transparent",
                            )}
                            data-testid={`row-loyalty-tier-${sub.id}-${tier.sequence}`}
                          >
                            <span
                              className={cn(
                                "inline-block h-2 w-2 rounded-full flex-shrink-0",
                                tierStyle.dotClass,
                              )}
                              aria-hidden="true"
                            />
                            <span
                              className={cn(
                                "font-medium text-[#1C1C1C] truncate",
                                tier.isCurrent && "text-[#7A5C00]",
                              )}
                              data-testid={`text-loyalty-tier-name-${sub.id}-${tier.sequence}`}
                            >
                              {tier.name || `Nivå ${tier.sequence + 1}`}
                            </span>
                            {tier.isCurrent && (
                              <span
                                className="rounded-full bg-[#B8962E] px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-white"
                                data-testid={`badge-loyalty-current-${sub.id}-${tier.sequence}`}
                              >
                                Nå
                              </span>
                            )}
                            {tier.isNext && (
                              <span
                                className="rounded-full bg-[#E8DDB8] px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-[#7A5C00]"
                                data-testid={`badge-loyalty-next-${sub.id}-${tier.sequence}`}
                              >
                                Neste
                              </span>
                            )}
                            <span className="ml-auto flex items-center gap-2 text-stone-600 flex-shrink-0">
                              <span data-testid={`text-loyalty-tier-threshold-${sub.id}-${tier.sequence}`}>
                                {thresholdLabel}
                              </span>
                              {discountText && (
                                <span
                                  className="text-[#B8962E] font-medium"
                                  data-testid={`text-loyalty-tier-discount-${sub.id}-${tier.sequence}`}
                                >
                                  {discountText}
                                </span>
                              )}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              )}
            </div>
          );
        })()}

        {sub.engine !== "internal" && (
          <div className="text-xs text-stone-500 bg-stone-50 border border-stone-200 rounded p-3" data-testid={`note-legacy-${sub.id}`}>
            Dette abonnementet administreres av vårt eldre system. Ta kontakt med kundeservice for endringer.
          </div>
        )}

        {mutable && (
          <>
            {/* Inline date editor */}
            {showDateInput && (
              <div className="bg-stone-50 border border-stone-200 rounded p-3 space-y-2">
                <Label htmlFor={`new-date-${sub.id}`} className="text-xs">Velg ny dato</Label>
                <Input
                  id={`new-date-${sub.id}`}
                  type="date"
                  min={minDateInput}
                  max={maxDateInput}
                  value={newDate}
                  onChange={(e) => setNewDate(e.target.value)}
                  data-testid={`input-new-date-${sub.id}`}
                />
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    disabled={!newDate || !!busy}
                    onClick={() =>
                      runAction(
                        "change-date",
                        () =>
                          apiRequest("POST", `/api/customer-portal/subscription/${sub.id}/change-next-date`, {
                            date: new Date(newDate + "T09:00:00.000Z").toISOString(),
                          }),
                        "Neste leveranse er flyttet.",
                      )
                    }
                    className="bg-[#D4AF37] hover:bg-[#B8962E] text-black"
                    data-testid={`button-confirm-date-${sub.id}`}
                  >
                    Bekreft
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setShowDateInput(false)} data-testid={`button-cancel-date-${sub.id}`}>
                    Avbryt
                  </Button>
                </div>
              </div>
            )}

            {showPauseInput && (
              <div className="bg-stone-50 border border-stone-200 rounded p-3 space-y-2">
                <Label htmlFor={`pause-until-${sub.id}`} className="text-xs">
                  Pause til (valgfritt — la stå tomt for ubestemt tid)
                </Label>
                <Input
                  id={`pause-until-${sub.id}`}
                  type="date"
                  min={minDateInput}
                  value={pauseUntil}
                  onChange={(e) => setPauseUntil(e.target.value)}
                  data-testid={`input-pause-until-${sub.id}`}
                />
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    disabled={!!busy}
                    onClick={() =>
                      runAction(
                        "pause",
                        () =>
                          apiRequest("POST", `/api/customer-portal/subscription/${sub.id}/pause`, {
                            until: pauseUntil ? new Date(pauseUntil + "T09:00:00.000Z").toISOString() : null,
                          }),
                        "Abonnementet er pauset.",
                      )
                    }
                    className="bg-[#D4AF37] hover:bg-[#B8962E] text-black"
                    data-testid={`button-confirm-pause-${sub.id}`}
                  >
                    Bekreft pause
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setShowPauseInput(false)} data-testid={`button-cancel-pause-${sub.id}`}>
                    Avbryt
                  </Button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-2 pt-1">
              {sub.status !== "paused" && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setShowDateInput((v) => !v);
                    setShowPauseInput(false);
                  }}
                  disabled={!!busy}
                  data-testid={`button-change-date-${sub.id}`}
                >
                  <Calendar className="w-3.5 h-3.5 mr-1.5" />
                  Endre dato
                </Button>
              )}
              {sub.status === "active" && !sub.cancelAtPeriodEnd && (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy === "skip"}
                    onClick={() =>
                      runAction(
                        "skip",
                        () => apiRequest("POST", `/api/customer-portal/subscription/${sub.id}/skip-next`),
                        "Vi hopper over neste leveranse.",
                      )
                    }
                    data-testid={`button-skip-next-${sub.id}`}
                  >
                    <SkipForward className="w-3.5 h-3.5 mr-1.5" />
                    {busy === "skip" ? "Lagrer..." : "Hopp over neste"}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setShowPauseInput((v) => !v);
                      setShowDateInput(false);
                    }}
                    disabled={!!busy}
                    data-testid={`button-pause-${sub.id}`}
                  >
                    <Pause className="w-3.5 h-3.5 mr-1.5" />
                    Pause
                  </Button>
                </>
              )}
              {sub.status === "paused" && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy === "resume"}
                  onClick={() =>
                    runAction(
                      "resume",
                      () => apiRequest("POST", `/api/customer-portal/subscription/${sub.id}/resume`),
                      "Abonnementet er aktivt igjen.",
                    )
                  }
                  data-testid={`button-resume-${sub.id}`}
                >
                  <Play className="w-3.5 h-3.5 mr-1.5" />
                  {busy === "resume" ? "Lagrer..." : "Start igjen"}
                </Button>
              )}
              {!sub.cancelAtPeriodEnd && sub.status !== "cancelled" && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-red-600 hover:text-red-700 hover:bg-red-50 ml-auto"
                  onClick={() => setLocation(`/min-side/oppsigelse/${sub.id}`)}
                  data-testid={`button-go-cancel-${sub.id}`}
                >
                  <XCircle className="w-3.5 h-3.5 mr-1.5" />
                  Si opp
                </Button>
              )}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

// ---------- Dashboard ----------

function Dashboard({ data }: { data: MeResponse }) {
  const active = data.subscriptions.filter((s) => s.status !== "cancelled");
  const cancelled = data.subscriptions.filter((s) => s.status === "cancelled");
  return (
    <div className="space-y-6">
      <section>
        <h2 className="text-sm font-medium text-stone-500 uppercase tracking-wider mb-3">Mine abonnementer</h2>
        {active.length === 0 && (
          <Card className="border-stone-200">
            <CardContent className="p-6 text-center text-stone-500 text-sm" data-testid="text-no-active-subs">
              Du har ingen aktive abonnementer.
              <div className="mt-3">
                <Link href="/bestill">
                  <Button size="sm" className="bg-[#D4AF37] hover:bg-[#B8962E] text-black" data-testid="button-go-bestill">
                    Bestill Royal Tan
                  </Button>
                </Link>
              </div>
            </CardContent>
          </Card>
        )}
        <div className="space-y-3">
          {active.map((s) => <SubscriptionCard key={s.id} sub={s} customer={data.customer} />)}
        </div>
      </section>
      {cancelled.length > 0 && (
        <section>
          <h2 className="text-sm font-medium text-stone-500 uppercase tracking-wider mb-3">Tidligere abonnementer</h2>
          <div className="space-y-3">
            {cancelled.map((s) => <SubscriptionCard key={s.id} sub={s} customer={data.customer} />)}
          </div>
        </section>
      )}
    </div>
  );
}

// ---------- Orders ----------

function OrdersView() {
  // Paginate the order history so a long-time customer can browse without
  // dumping hundreds of rows into the DOM at once.
  const PAGE_SIZE = 20;
  const [page, setPage] = useState(0);
  const offset = page * PAGE_SIZE;
  const { data, isLoading, isFetching } = useQuery<PortalOrdersResponse>({
    queryKey: ["/api/customer-portal/orders", { limit: PAGE_SIZE, offset }],
    queryFn: async () => {
      const res = await fetch(
        `/api/customer-portal/orders?limit=${PAGE_SIZE}&offset=${offset}`,
        { credentials: "include" },
      );
      if (!res.ok) throw new Error(`Failed to load orders: ${res.status}`);
      return res.json();
    },
  });

  if (isLoading) {
    return <div className="text-center text-stone-500 py-12 text-sm" data-testid="text-orders-loading">Laster...</div>;
  }
  const orders = data?.orders ?? [];
  const total = data?.total ?? 0;
  const hasPrev = page > 0;
  const hasNext = offset + orders.length < total;
  return (
    <div className="space-y-3">
      <h2 className="text-sm font-medium text-stone-500 uppercase tracking-wider mb-1">Bestillinger</h2>
      {orders.length === 0 && (
        <Card className="border-stone-200">
          <CardContent className="p-6 text-center text-stone-500 text-sm" data-testid="text-no-orders">
            Ingen bestillinger ennå.
          </CardContent>
        </Card>
      )}
      {orders.map((o) => {
        const isRenewal = o.isRenewal || o.sourceKind === "renewal";
        return (
          <Card key={o.id} className="border-stone-200" data-testid={`card-order-${o.id}`}>
            <CardContent className="p-4 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-sm font-medium text-stone-900 truncate" data-testid={`text-order-product-${o.id}`}>
                  {o.productName || "Royal Tan"}
                  {o.quantity && o.quantity > 1 ? ` × ${o.quantity}` : ""}
                </p>
                <div className="flex flex-wrap gap-x-3 gap-y-1 mt-1 text-xs text-stone-500">
                  <span data-testid={`text-order-date-${o.id}`}>{formatNoDate(o.createdAt)}</span>
                  {o.wooOrderId && <span>#{o.wooOrderId}</span>}
                  {isRenewal && (
                    <span className="text-[#B8962E]" data-testid={`text-order-renewal-${o.id}`}>
                      Fornyelse
                    </span>
                  )}
                  {!isRenewal && o.subscriptionId && (
                    <span className="text-stone-500" data-testid={`text-order-firstdelivery-${o.id}`}>
                      Første leveranse
                    </span>
                  )}
                </div>
              </div>
              <div className="text-right flex-shrink-0">
                <p className="text-sm font-medium text-stone-900" data-testid={`text-order-amount-${o.id}`}>{formatPrice(o.totalAmount)}</p>
                <Badge variant="outline" className="mt-1 text-xs" data-testid={`text-order-status-${o.id}`}>
                  {orderStatusLabel(o)}
                </Badge>
              </div>
            </CardContent>
          </Card>
        );
      })}
      {(hasPrev || hasNext) && (
        <div className="flex items-center justify-between pt-2" data-testid="orders-pagination">
          <Button
            variant="outline"
            size="sm"
            disabled={!hasPrev || isFetching}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            data-testid="button-orders-prev"
          >
            Forrige
          </Button>
          <span className="text-xs text-stone-500" data-testid="text-orders-pagecount">
            {offset + 1}–{offset + orders.length} av {total}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={!hasNext || isFetching}
            onClick={() => setPage((p) => p + 1)}
            data-testid="button-orders-next"
          >
            Neste
          </Button>
        </div>
      )}
    </div>
  );
}

// ---------- Lojalitet & Verv (Task #453) ----------
// Begge bruker `requireCustomerSession`-baserte endepunkter på serveren —
// alt vises read-only utenom innløsing av belønning og kopier-lenke.

interface LoyaltyResponse {
  balance: number;
  lifetimePoints: number;
  currentTier: { name: string; perksJson?: unknown } | null;
  nextTier: { name: string; pointsRequired: number } | null;
  pointsToNextTier: number | null;
  ladder: Array<{ id: string; name: string; pointsRequired: number; sequence: number }>;
  history: Array<{
    id: string;
    eventKind: string;
    points: number;
    balanceAfter: number;
    note: string | null;
    createdAt: string;
  }>;
  rewards: Array<{
    id: string;
    name: string;
    kind: string;
    pointsCost: number;
    valueText: string | null;
    canRedeem: boolean;
  }>;
}

const EVENT_LABELS: Record<string, string> = {
  purchase: "Kjøp",
  review: "Anmeldelse",
  referral_bonus_referrer: "Verving — bonus til deg",
  referral_bonus_referee: "Velkomstbonus (vervet)",
  redemption: "Innløst belønning",
  manual_adjustment: "Justering",
  expiration: "Utløpt",
};

function LoyaltyView() {
  const { data, isLoading, refetch } = useQuery<LoyaltyResponse>({
    queryKey: ["/api/customer-portal/loyalty"],
    queryFn: async () => {
      const res = await fetch("/api/customer-portal/loyalty", { credentials: "include" });
      if (!res.ok) throw new Error("Kunne ikke laste lojalitets-data");
      return res.json();
    },
  });
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const redeem = useMutation({
    mutationFn: async (rewardId: string) => {
      const res = await fetch("/api/customer-portal/loyalty/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ rewardId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Innløsing feilet");
      return json;
    },
    onSuccess: (json) => {
      setFeedback(`Innløst: ${json.rewardName}. Saldo: ${json.balanceAfter} poeng.`);
      setError(null);
      refetch();
    },
    onError: (err: Error) => {
      setError(err.message);
      setFeedback(null);
    },
  });

  if (isLoading || !data) {
    return <div className="text-center text-stone-500 py-12 text-sm" data-testid="text-loyalty-loading">Laster...</div>;
  }

  const tierName = data.currentTier?.name ?? "Ingen tier ennå";
  const nextTier = data.nextTier;
  const progressPct = nextTier && nextTier.pointsRequired > 0
    ? Math.min(100, Math.round((data.balance / nextTier.pointsRequired) * 100))
    : 100;

  return (
    <div className="space-y-6">
      <h2 className="text-sm font-medium text-stone-500 uppercase tracking-wider">Lojalitet</h2>

      <Card className="border-stone-200 bg-gradient-to-br from-amber-50 to-stone-50" data-testid="card-loyalty-summary">
        <CardContent className="p-6">
          <div className="flex items-baseline justify-between mb-4">
            <div>
              <p className="text-xs uppercase tracking-wider text-stone-500">Poengsaldo</p>
              <p className="text-3xl font-medium text-stone-900" style={{ fontFamily: "Georgia, serif" }} data-testid="text-loyalty-balance">
                {data.balance.toLocaleString("nb-NO")}
              </p>
              <p className="text-xs text-stone-500 mt-1" data-testid="text-loyalty-lifetime">
                Totalt opptjent: {data.lifetimePoints.toLocaleString("nb-NO")} poeng
              </p>
            </div>
            <Badge className="bg-[#D4AF37] hover:bg-[#B8962E] text-black border-0" data-testid="badge-loyalty-tier">
              <Star className="w-3 h-3 mr-1" />{tierName}
            </Badge>
          </div>
          {nextTier && (
            <div data-testid="text-loyalty-next-tier">
              <div className="flex items-center justify-between text-xs text-stone-600 mb-1.5">
                <span>Neste: {nextTier.name}</span>
                <span>{data.pointsToNextTier?.toLocaleString("nb-NO")} poeng igjen</span>
              </div>
              <div className="w-full h-2 bg-stone-200 rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#D4AF37] transition-all"
                  style={{ width: `${progressPct}%` }}
                  data-testid="bar-loyalty-progress"
                />
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {data.ladder.length > 0 && (
        <section>
          <h3 className="text-xs font-medium text-stone-500 uppercase tracking-wider mb-2">Tier-stigen</h3>
          <Card className="border-stone-200">
            <CardContent className="p-4 space-y-2">
              {data.ladder.map((t) => {
                const reached = data.lifetimePoints >= t.pointsRequired;
                return (
                  <div key={t.id} className="flex items-center justify-between text-sm" data-testid={`row-tier-${t.id}`}>
                    <span className={reached ? "text-stone-900 font-medium" : "text-stone-500"}>
                      {reached && <CheckCircle className="inline w-4 h-4 mr-1 text-emerald-600" />}
                      {t.name}
                    </span>
                    <span className="text-xs text-stone-500">{t.pointsRequired.toLocaleString("nb-NO")} poeng</span>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        </section>
      )}

      <section>
        <h3 className="text-xs font-medium text-stone-500 uppercase tracking-wider mb-2">Belønninger</h3>
        {feedback && (
          <div className="text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md p-3 mb-3" data-testid="text-loyalty-feedback">
            {feedback}
          </div>
        )}
        {error && (
          <div className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-md p-3 mb-3" data-testid="text-loyalty-error">
            {error}
          </div>
        )}
        {data.rewards.length === 0 ? (
          <Card className="border-stone-200">
            <CardContent className="p-6 text-center text-stone-500 text-sm" data-testid="text-no-rewards">
              Ingen belønninger tilgjengelig akkurat nå.
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-2">
            {data.rewards.map((r) => (
              <Card key={r.id} className="border-stone-200" data-testid={`card-reward-${r.id}`}>
                <CardContent className="p-4 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-stone-900" data-testid={`text-reward-name-${r.id}`}>{r.name}</p>
                    {r.valueText && <p className="text-xs text-stone-500 mt-0.5">{r.valueText}</p>}
                    <p className="text-xs text-stone-500 mt-0.5">{r.pointsCost.toLocaleString("nb-NO")} poeng</p>
                  </div>
                  <Button
                    size="sm"
                    disabled={!r.canRedeem || redeem.isPending}
                    onClick={() => redeem.mutate(r.id)}
                    className="bg-[#D4AF37] hover:bg-[#B8962E] text-black disabled:bg-stone-200 disabled:text-stone-400"
                    data-testid={`button-redeem-${r.id}`}
                  >
                    {r.canRedeem ? "Innløs" : "Ikke nok poeng"}
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </section>

      <section>
        <h3 className="text-xs font-medium text-stone-500 uppercase tracking-wider mb-2">Poeng-historikk</h3>
        <Card className="border-stone-200">
          <CardContent className="p-0">
            {data.history.length === 0 ? (
              <p className="p-6 text-center text-stone-500 text-sm" data-testid="text-no-history">Ingen poeng-bevegelser ennå.</p>
            ) : (
              <ul className="divide-y divide-stone-100">
                {data.history.map((h) => (
                  <li key={h.id} className="px-4 py-3 flex items-center justify-between text-sm" data-testid={`row-history-${h.id}`}>
                    <div>
                      <p className="text-stone-900">{EVENT_LABELS[h.eventKind] ?? h.eventKind}</p>
                      <p className="text-xs text-stone-500">{formatNoDate(h.createdAt)}{h.note ? ` — ${h.note}` : ""}</p>
                    </div>
                    <span className={`text-sm font-medium ${h.points >= 0 ? "text-emerald-700" : "text-red-700"}`} data-testid={`text-history-points-${h.id}`}>
                      {h.points >= 0 ? "+" : ""}{h.points.toLocaleString("nb-NO")}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </section>
    </div>
  );
}

interface ReferralsResponse {
  code: string;
  link: string;
  rewardPerConversion: number;
  refereeBonus: number;
  convertedCount: number;
  totalRewardEarned: number;
  history: Array<{
    id: string;
    status: string;
    refereePhone: string | null;
    refereeEmail: string | null;
    rewardPoints: number;
    convertedAt: string | null;
    createdAt: string;
  }>;
}

const REFERRAL_STATUS_LABEL: Record<string, string> = {
  pending: "Venter",
  converted: "Konvertert",
  expired: "Utløpt",
  blocked: "Blokkert",
};

function ReferralsView() {
  const { data, isLoading } = useQuery<ReferralsResponse>({
    queryKey: ["/api/customer-portal/referrals"],
    queryFn: async () => {
      const res = await fetch("/api/customer-portal/referrals", { credentials: "include" });
      if (!res.ok) throw new Error("Kunne ikke laste verve-data");
      return res.json();
    },
  });
  const [copied, setCopied] = useState(false);

  if (isLoading || !data) {
    return <div className="text-center text-stone-500 py-12 text-sm" data-testid="text-referrals-loading">Laster...</div>;
  }

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(data.link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignorer — brukeren kan kopiere manuelt fra inputfeltet.
    }
  };
  const shareNative = async () => {
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({
          title: "betakaroten.plus — få 200 poeng",
          text: `Bruk koden ${data.code} og få ${data.refereeBonus} velkomstpoeng på betakaroten.plus`,
          url: data.link,
        });
      } catch {
        // Bruker avbrøt — ingen handling.
      }
    } else {
      copyLink();
    }
  };

  return (
    <div className="space-y-6">
      <h2 className="text-sm font-medium text-stone-500 uppercase tracking-wider">Verv en venn</h2>

      <Card className="border-stone-200 bg-gradient-to-br from-emerald-50 to-stone-50" data-testid="card-referral-hero">
        <CardContent className="p-6">
          <div className="flex items-center gap-3 mb-3">
            <Gift className="w-5 h-5 text-[#B8962E]" />
            <p className="text-sm text-stone-700">
              Få <strong>{data.rewardPerConversion} poeng</strong> for hver venn som bestiller — vennen får <strong>{data.refereeBonus} poeng</strong> i velkomstgave.
            </p>
          </div>
          <div className="space-y-3">
            <div>
              <Label className="text-xs text-stone-500">Din verve-kode</Label>
              <p className="text-2xl font-mono tracking-widest text-stone-900 mt-1" data-testid="text-referral-code">{data.code}</p>
            </div>
            <div>
              <Label className="text-xs text-stone-500">Din verve-lenke</Label>
              <div className="flex gap-2 mt-1">
                <Input value={data.link} readOnly className="font-mono text-xs" data-testid="input-referral-link" />
                <Button onClick={copyLink} size="sm" variant="outline" className="shrink-0" data-testid="button-copy-link">
                  <Copy className="w-4 h-4 mr-1" />{copied ? "Kopiert" : "Kopier"}
                </Button>
                <Button onClick={shareNative} size="sm" className="bg-[#D4AF37] hover:bg-[#B8962E] text-black shrink-0" data-testid="button-share-link">
                  <Share2 className="w-4 h-4 mr-1" />Del
                </Button>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-2 gap-3">
        <Card className="border-stone-200">
          <CardContent className="p-4">
            <p className="text-xs uppercase tracking-wider text-stone-500">Konverteringer</p>
            <p className="text-2xl font-medium text-stone-900 mt-1" data-testid="text-referral-converted-count">{data.convertedCount}</p>
          </CardContent>
        </Card>
        <Card className="border-stone-200">
          <CardContent className="p-4">
            <p className="text-xs uppercase tracking-wider text-stone-500">Totalt opptjent</p>
            <p className="text-2xl font-medium text-stone-900 mt-1" data-testid="text-referral-total-points">
              {data.totalRewardEarned.toLocaleString("nb-NO")}
            </p>
            <p className="text-xs text-stone-500">poeng</p>
          </CardContent>
        </Card>
      </div>

      <section>
        <h3 className="text-xs font-medium text-stone-500 uppercase tracking-wider mb-2">Verve-historikk</h3>
        <Card className="border-stone-200">
          <CardContent className="p-0">
            {data.history.length === 0 ? (
              <p className="p-6 text-center text-stone-500 text-sm" data-testid="text-no-referrals">
                Ingen vervinger ennå. Del lenken din for å komme i gang.
              </p>
            ) : (
              <ul className="divide-y divide-stone-100">
                {data.history.map((r) => (
                  <li key={r.id} className="px-4 py-3 flex items-center justify-between text-sm" data-testid={`row-referral-${r.id}`}>
                    <div>
                      <p className="text-stone-900">
                        {r.refereePhone || r.refereeEmail || "Ny venn"}
                      </p>
                      <p className="text-xs text-stone-500">
                        {REFERRAL_STATUS_LABEL[r.status] ?? r.status}
                        {r.convertedAt ? ` — ${formatNoDate(r.convertedAt)}` : ` — registrert ${formatNoDate(r.createdAt)}`}
                      </p>
                    </div>
                    {r.status === "converted" && (
                      <span className="text-sm font-medium text-emerald-700" data-testid={`text-referral-points-${r.id}`}>
                        +{r.rewardPoints}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </section>
    </div>
  );
}

// ---------- Address ----------

function AddressView({ customer }: { customer: PortalCustomer }) {
  const [firstName, setFirstName] = useState(customer.firstName || "");
  const [lastName, setLastName] = useState(customer.lastName || "");
  const [email, setEmail] = useState(customer.email || "");
  const [address, setAddress] = useState(customer.address || "");
  const [zipCode, setZipCode] = useState(customer.zipCode || "");
  const [city, setCity] = useState(customer.city || "");
  const { toast } = useToast();

  const m = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("PUT", "/api/customer-portal/me/address", {
        firstName, lastName, email, address, zipCode, city,
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/customer-portal/me"] });
      toast({ title: "Adresse oppdatert", description: "Vi bruker den nye adressen ved neste leveranse." });
    },
    onError: (err: any) => {
      toast({
        title: "Kunne ikke lagre",
        description: err?.message?.includes(":") ? err.message.split(":").slice(1).join(":").trim() : "Prøv igjen.",
        variant: "destructive",
      });
    },
  });

  return (
    <div className="space-y-4">
      <h2 className="text-sm font-medium text-stone-500 uppercase tracking-wider">Adresse og kontakt</h2>
      <Card className="border-stone-200">
        <CardContent className="p-5 space-y-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              m.mutate();
            }}
            className="space-y-4"
          >
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="firstName">Fornavn</Label>
                <Input id="firstName" value={firstName} onChange={(e) => setFirstName(e.target.value)} className="mt-1.5" data-testid="input-first-name" />
              </div>
              <div>
                <Label htmlFor="lastName">Etternavn</Label>
                <Input id="lastName" value={lastName} onChange={(e) => setLastName(e.target.value)} className="mt-1.5" data-testid="input-last-name" />
              </div>
            </div>
            <div>
              <Label htmlFor="email">E-post</Label>
              <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1.5" data-testid="input-email" />
            </div>
            <div>
              <Label htmlFor="address">Gateadresse</Label>
              <Input id="address" value={address} onChange={(e) => setAddress(e.target.value)} className="mt-1.5" data-testid="input-address" />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <Label htmlFor="zipCode">Postnr.</Label>
                <Input id="zipCode" value={zipCode} onChange={(e) => setZipCode(e.target.value)} className="mt-1.5" data-testid="input-zip" />
              </div>
              <div className="col-span-2">
                <Label htmlFor="city">Sted</Label>
                <Input id="city" value={city} onChange={(e) => setCity(e.target.value)} className="mt-1.5" data-testid="input-city" />
              </div>
            </div>
            <div>
              <Label className="text-stone-500 text-xs">Telefonnummer</Label>
              <p className="text-sm text-stone-700 mt-1" data-testid="text-customer-phone">{customer.phone}</p>
              <p className="text-xs text-stone-500 mt-1">Telefonnummeret kan ikke endres her — kontakt kundeservice.</p>
            </div>
            <Button type="submit" disabled={m.isPending} className="bg-[#D4AF37] hover:bg-[#B8962E] text-black" data-testid="button-save-address">
              {m.isPending ? "Lagrer..." : "Lagre"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

// ---------- Cancel flow ----------

function CancelView({ subscriptionId, data }: { subscriptionId: string; data: MeResponse }) {
  const [, setLocation] = useLocation();
  const sub = data.subscriptions.find((s) => s.id === subscriptionId);
  const [reason, setReason] = useState("");
  const [mode, setMode] = useState<"atPeriodEnd" | "immediate">("atPeriodEnd");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const { toast } = useToast();

  if (!sub) {
    return (
      <div className="text-center py-12 text-stone-500" data-testid="text-cancel-not-found">
        Fant ikke abonnementet.
        <div className="mt-3">
          <Link href="/min-side"><Button variant="outline" size="sm">Tilbake</Button></Link>
        </div>
      </div>
    );
  }

  if (done) {
    return (
      <div className="space-y-4">
        <Card className="border-stone-200">
          <CardContent className="p-6 text-center" data-testid="text-cancel-done">
            <CheckCircle className="w-10 h-10 text-green-600 mx-auto mb-3" />
            <h2 className="text-lg font-medium text-stone-900 mb-1">Oppsigelse registrert</h2>
            <p className="text-sm text-stone-500 mb-4">Vi har sendt en bekreftelse på e-post og SMS.</p>
            <Button onClick={() => setLocation("/min-side")} className="bg-[#D4AF37] hover:bg-[#B8962E] text-black" data-testid="button-back-after-cancel">
              Tilbake til Min side
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  async function submit() {
    setBusy(true);
    try {
      await apiRequest("POST", `/api/customer-portal/subscription/${subscriptionId}/cancel`, {
        atPeriodEnd: mode === "atPeriodEnd",
        reason: reason.trim() || undefined,
      });
      await queryClient.invalidateQueries({ queryKey: ["/api/customer-portal/me"] });
      setDone(true);
    } catch (err: any) {
      toast({
        title: "Kunne ikke si opp",
        description: err?.message?.includes(":") ? err.message.split(":").slice(1).join(":").trim() : "Prøv igjen.",
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <Link href="/min-side" className="inline-flex items-center text-sm text-stone-500 hover:text-stone-800" data-testid="link-back-from-cancel">
        <ArrowLeft className="w-4 h-4 mr-1" />
        Tilbake
      </Link>
      <Card className="border-stone-200">
        <CardHeader>
          <CardTitle className="text-lg font-medium text-stone-900">Si opp abonnement</CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="bg-stone-50 border border-stone-200 rounded p-3 text-sm">
            <p className="text-stone-700">{sub.planName || "Royal Tan"}</p>
            <p className="text-stone-500 text-xs mt-1">Neste leveranse: {formatNoDate(sub.nextBillingAt)}</p>
          </div>

          <div className="space-y-2">
            <Label className="text-sm">Når skal abonnementet avsluttes?</Label>
            <div className="space-y-2">
              <label className="flex gap-3 items-start p-3 border rounded cursor-pointer hover:bg-stone-50">
                <input
                  type="radio"
                  className="mt-1"
                  checked={mode === "atPeriodEnd"}
                  onChange={() => setMode("atPeriodEnd")}
                  data-testid="radio-cancel-at-period-end"
                />
                <div>
                  <p className="text-sm font-medium text-stone-900">Etter neste leveranse ({formatNoDate(sub.nextBillingAt)})</p>
                  <p className="text-xs text-stone-500 mt-0.5">Du får én siste leveranse, deretter avsluttes abonnementet.</p>
                </div>
              </label>
              <label className="flex gap-3 items-start p-3 border rounded cursor-pointer hover:bg-stone-50">
                <input
                  type="radio"
                  className="mt-1"
                  checked={mode === "immediate"}
                  onChange={() => setMode("immediate")}
                  data-testid="radio-cancel-immediate"
                />
                <div>
                  <p className="text-sm font-medium text-stone-900">Umiddelbart</p>
                  <p className="text-xs text-stone-500 mt-0.5">Ingen flere leveranser blir sendt.</p>
                </div>
              </label>
            </div>
          </div>

          <div>
            <Label htmlFor="reason" className="text-sm">Hvorfor sier du opp? <span className="text-stone-400 font-normal">(valgfritt)</span></Label>
            <Textarea
              id="reason"
              value={reason}
              onChange={(e) => setReason(e.target.value.slice(0, 500))}
              placeholder="Tilbakemelding hjelper oss å bli bedre."
              className="mt-1.5"
              rows={3}
              data-testid="input-cancel-reason"
            />
            <p className="text-xs text-stone-400 mt-1 text-right">{reason.length}/500</p>
          </div>

          <div className="flex gap-2">
            <Button
              onClick={submit}
              disabled={busy}
              variant="destructive"
              data-testid="button-confirm-cancel"
            >
              {busy ? "Sender..." : "Bekreft oppsigelse"}
            </Button>
            <Link href="/min-side">
              <Button variant="ghost" data-testid="button-keep-subscription">Behold abonnement</Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

// ---------- Top-level app ----------

export default function MinSideApp() {
  const [location, setLocation] = useLocation();
  const { toast } = useToast();

  const { data, isLoading, isError, error } = useQuery<MeResponse | null>({
    queryKey: ["/api/customer-portal/me"],
    queryFn: async ({ queryKey }) => {
      const res = await fetch(queryKey.join("/") as string, { credentials: "include" });
      if (res.status === 401) return null;
      if (!res.ok) throw new Error(`${res.status}: ${(await res.text()) || res.statusText}`);
      return res.json();
    },
    retry: false,
  });

  // If we're at /min-side/login but already logged in, kick to dashboard.
  useEffect(() => {
    if (data && location === "/min-side/login") setLocation("/min-side");
  }, [data, location, setLocation]);

  async function handleLogout() {
    try {
      await apiRequest("POST", "/api/customer-portal/auth/logout");
    } catch {}
    queryClient.setQueryData(["/api/customer-portal/me"], null);
    queryClient.invalidateQueries({ queryKey: ["/api/customer-portal/me"] });
    setLocation("/min-side/login");
    toast({ title: "Logget ut" });
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-stone-50 flex items-center justify-center">
        <div className="text-stone-500 text-sm" data-testid="text-loading">Laster...</div>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="min-h-screen bg-stone-50 flex items-center justify-center px-4">
        <div className="text-center text-stone-500 text-sm" data-testid="text-error">
          Noe gikk galt. <Link href="/" className="text-stone-800 underline">Gå tilbake</Link>
        </div>
      </div>
    );
  }

  // Not logged in — show login (also handles /min-side/login explicitly).
  if (!data) {
    return <LoginScreen />;
  }

  return (
    <PortalShell customer={data.customer} onLogout={handleLogout}>
      <Switch>
        <Route path="/min-side" component={() => <Dashboard data={data} />} />
        <Route path="/min-side/bestillinger" component={() => <OrdersView />} />
        <Route path="/min-side/lojalitet" component={() => <LoyaltyView />} />
        <Route path="/min-side/verv" component={() => <ReferralsView />} />
        <Route path="/min-side/adresse" component={() => <AddressView customer={data.customer} />} />
        <Route path="/min-side/oppsigelse/:id">
          {(params) => <CancelView subscriptionId={params.id} data={data} />}
        </Route>
        <Route path="/min-side/login">
          <Redirect to="/min-side" />
        </Route>
        <Route>
          <div className="text-center py-12 text-stone-500 text-sm" data-testid="text-not-found">
            Siden finnes ikke. <Link href="/min-side" className="text-stone-800 underline">Til oversikt</Link>
          </div>
        </Route>
      </Switch>
    </PortalShell>
  );
}
