import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { Menu, X, ShoppingBag, User, LogOut, ChevronRight, Star } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { getLoyaltyTierStyle } from "@/lib/loyalty-tier";

export function Header() {
  const [isScrolled, setIsScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [logoutDialogOpen, setLogoutDialogOpen] = useState(false);
  const [location, setLocation] = useLocation();
  const { toast } = useToast();

  // Detect if customer has an active portal session (cookie-based).
  // We don't render anything different if it fails — just used to label the link.
  type PortalMe = {
    customer?: {
      firstName?: string | null;
      lastName?: string | null;
      email?: string | null;
      phone?: string | null;
    };
    subscriptions?: Array<{
      currentCycleNumber?: number | null;
      loyalty: {
        tierName: string | null;
        tierSequence: number;
        nextTierName: string | null;
        nextTierThreshold?: number | null;
        renewalsToNextTier?: number | null;
      } | null;
    }>;
  } | null;
  const { data: portalMe } = useQuery<PortalMe>({
    queryKey: ["/api/customer-portal/me"],
    queryFn: async ({ queryKey }) => {
      const res = await fetch(queryKey.join("/") as string, { credentials: "include" });
      if (res.status === 401) return null;
      if (!res.ok) return null;
      return res.json();
    },
    retry: false,
    staleTime: 60_000,
  });
  const isLoggedIn = Boolean(portalMe?.customer);
  const customer = portalMe?.customer;
  const customerFirstName = customer?.firstName?.trim() || "";
  const customerLastName = customer?.lastName?.trim() || "";
  const customerInitials = [customerFirstName, customerLastName]
    .filter(Boolean)
    .map((n) => n.charAt(0).toUpperCase())
    .join("")
    .slice(0, 2);
  const customerLabel = customerFirstName || customerInitials || "Min side";
  const accountDisplayName = (
    customerFirstName ||
    customer?.email?.trim() ||
    customer?.phone?.trim() ||
    "Innlogget"
  );
  // Subline shows the account identifier when we already used the name as the
  // headline, otherwise just confirms the session state. We avoid implying a
  // last-login timestamp we don't actually track on the customer record.
  const accountSubline = customerFirstName
    ? (customer?.email?.trim() || customer?.phone?.trim() || "Innlogget")
    : "Innlogget";

  // Pick the highest loyalty tier across the customer's subscriptions.
  // We carry `currentCycleNumber` from the same subscription so we can render a
  // progress bar relative to `nextTierThreshold`. Falls back to null silently
  // when no loyalty info is available.
  const topLoyaltyEntry = (portalMe?.subscriptions ?? [])
    .filter((s) => Boolean(s.loyalty && s.loyalty.tierName))
    .sort((a, b) => (b.loyalty?.tierSequence ?? 0) - (a.loyalty?.tierSequence ?? 0))[0] ?? null;
  const topLoyalty = topLoyaltyEntry?.loyalty ?? null;
  const isTopTier = Boolean(topLoyalty && !topLoyalty.nextTierName);
  const tierStyle = getLoyaltyTierStyle(topLoyalty?.tierName);
  // Progress to next tier (0..1). Only meaningful when there is a next tier and
  // the API provided both the threshold and the customer's current cycle count.
  const nextThreshold = topLoyalty?.nextTierThreshold ?? null;
  const currentCycle = topLoyaltyEntry?.currentCycleNumber ?? null;
  const renewalsLeft = topLoyalty?.renewalsToNextTier ?? null;
  const hasNextTierProgress = Boolean(
    topLoyalty?.nextTierName && renewalsLeft != null && renewalsLeft > 0
  );
  const tierProgressRatio =
    hasNextTierProgress && nextThreshold && nextThreshold > 0 && currentCycle != null
      ? Math.max(0, Math.min(1, currentCycle / nextThreshold))
      : null;
  const nextTierTooltipText = hasNextTierProgress
    ? `Du når ${topLoyalty!.nextTierName} om ${renewalsLeft} ${renewalsLeft === 1 ? "leveranse" : "leveranser"}`
    : null;
  const isHome = location === '/';
  const darkHeroPages = ['/slik-fungerer-det', '/teknologi', '/ingredienser', '/virkestoffer', '/bestill', '/takk', '/historier', '/', '/blogg', '/lp/solklar', '/lp/naturlig-glod', '/lp/tilbud', '/lp/vitenskap', '/erfaringer', '/videoomtale', '/vilkar-produktomtaler'];
  const isBlogArticle = location.startsWith('/') && !darkHeroPages.includes(location) && location !== '/blogg' && location !== '/support' && location !== '/personvern' && location !== '/vilkar' && location !== '/admin' && location.length > 1;
  const hasDarkHero = darkHeroPages.includes(location) || isBlogArticle;
  const useDarkText = isScrolled || mobileMenuOpen || (!isHome && !hasDarkHero);

  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 20);
    };
    window.addEventListener("scroll", handleScroll);
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  const handleNavigation = (item: { label: string, id?: string, path?: string }) => {
    setMobileMenuOpen(false);
    
    if (item.path) {
      setLocation(item.path);
      return;
    }

    if (item.id) {
      if (location !== '/') {
        setLocation('/');
        // Use a small timeout to allow navigation to complete before scrolling
        setTimeout(() => {
          const element = document.getElementById(item.id!);
          if (element) {
            element.scrollIntoView({ behavior: "smooth" });
          }
        }, 100);
      } else {
        const element = document.getElementById(item.id);
        if (element) {
          element.scrollIntoView({ behavior: "smooth" });
        }
      }
    }
  };

  const requestLogout = () => {
    setMobileMenuOpen(false);
    setLogoutDialogOpen(true);
  };

  const handleLogout = async () => {
    setLogoutDialogOpen(false);
    try {
      await apiRequest("POST", "/api/customer-portal/auth/logout");
    } catch {}
    queryClient.setQueryData(["/api/customer-portal/me"], null);
    queryClient.invalidateQueries({ queryKey: ["/api/customer-portal/me"] });
    toast({ title: "Logget ut" });
  };

  const scrollToOrderForm = () => {
    setMobileMenuOpen(false);
    const orderForm = document.getElementById('order-form');
    if (orderForm) {
      orderForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      // If not on homepage, navigate there first
      if (location !== '/') {
        setLocation('/');
        setTimeout(() => {
          const element = document.getElementById('order-form');
          if (element) {
            element.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        }, 100);
      }
    }
  };

  const navItems = [
    { label: 'Slik fungerer det', path: '/slik-fungerer-det' },
    { label: 'Virkestoffer', path: '/virkestoffer' },
    { label: 'Magasin', path: '/blogg' },
    { label: 'Support', path: '/support' }
  ];

  return (
    <header className="fixed top-0 left-0 right-0 z-50 flex flex-col font-sans">
      {/* Top Announcement Bar - Always visible, follows menu */}
      <div 
        className="bg-gradient-to-r from-[#0D0D0D] via-[#1A1A1A] to-[#0D0D0D] text-white text-[10px] md:text-xs font-medium tracking-widest uppercase text-center h-10 py-2.5 border-b border-[#D4AF37]/20"
      >
        <div className="container mx-auto px-4 max-w-7xl flex justify-between items-center h-full">
           <span className="hidden md:inline text-[#D4AF37]/50 tracking-[0.2em]">Norskutviklet for kvalitet</span>
           <span className="flex items-center gap-2">
             <span className="w-1.5 h-1.5 rounded-full bg-[#D4AF37] animate-pulse" />
             <span><span className="text-white/80">Ikke bare et</span> <span className="text-[#D4AF37]">betakaroten</span><span className="text-white/80">, men et helhetlig</span> <span className="text-[#D4AF37]">skjønnhetsprodukt</span></span>
           </span>
           <span className="hidden md:inline text-[#D4AF37]/50 tracking-[0.2em]">21 aktive ingredienser</span>
        </div>
      </div>
      {/* Main Navbar */}
      <div
        className={cn(
          "w-full transition-all duration-300 border-b",
          isScrolled || mobileMenuOpen
            ? "bg-white/95 backdrop-blur-md border-stone-200/50 py-3 shadow-sm"
            : "bg-transparent border-transparent py-6"
        )}
      >
        <div className="container mx-auto px-4 max-w-7xl flex justify-between items-center">
          {/* Logo */}
          <div 
            className="flex items-center gap-3 cursor-pointer group"
            onClick={() => setLocation('/')}
          >
             <div className="flex flex-col">
               <span className="text-xl font-serif tracking-wider leading-none transition-colors">
                <span className="text-[#D4AF37]">ROYAL</span>{" "}
                <span className={cn(useDarkText ? "text-[#1C1C1C]" : "text-white")}>TAN</span>
               </span>
               <span className={cn(
                 "text-[8px] uppercase tracking-[0.3em] font-medium leading-none mt-1",
                 useDarkText ? "text-stone-500" : "text-stone-600 md:text-white/60"
               )}>by Ditt Selskap</span>
             </div>
          </div>

          {/* Desktop Nav */}
          <nav className="hidden md:flex items-center gap-10">
            {navItems.map((item) => (
               <button 
                 key={item.label}
                 onClick={() => handleNavigation(item)}
                 className={cn(
                   "text-sm font-medium transition-colors uppercase tracking-wider hover:text-[#D4AF37] relative group py-2",
                   useDarkText ? "text-stone-600" : "text-white/90"
                 )}
               >
                 {item.label}
                 <span className="absolute bottom-0 left-0 w-0 h-px bg-[#D4AF37] transition-all duration-300 group-hover:w-full" />
               </button>
            ))}
          </nav>

          {/* CTA & Mobile Toggle */}
          <div className="flex items-center gap-2 md:gap-3">
            {isLoggedIn ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    aria-label={`Min side-meny${customerFirstName ? ` (innlogget som ${customerFirstName})` : ""}`}
                    title={customerFirstName ? `Innlogget som ${customerFirstName}` : "Min side"}
                    data-testid="button-min-side-header"
                    className={cn(
                      "flex items-center gap-2 rounded-full transition-colors hover:text-[#D4AF37] px-3 py-2 md:px-4 text-sm font-medium uppercase tracking-wider ring-1 ring-[#D4AF37]/40",
                      useDarkText ? "text-stone-700" : "text-white/90"
                    )}
                  >
                    <User size={16} className="text-[#D4AF37]" />
                    <span className="hidden md:inline normal-case tracking-normal">
                      Hei,{" "}
                      <span className="font-semibold" data-testid="text-customer-name-header">
                        {customerLabel}
                      </span>
                    </span>
                    <span className="md:hidden font-semibold normal-case tracking-normal" data-testid="text-customer-initials-header">
                      {customerInitials || customerFirstName || "Min side"}
                    </span>
                    {topLoyalty?.tierName && (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span
                            className="hidden md:inline-flex flex-col items-stretch gap-0.5"
                            aria-label={
                              nextTierTooltipText
                                ? `Lojalitetsnivå: ${topLoyalty.tierName}. ${nextTierTooltipText}`
                                : `Lojalitetsnivå: ${topLoyalty.tierName}`
                            }
                            data-testid="badge-loyalty-tier-header"
                          >
                            <span
                              className={cn(
                                "inline-flex items-center justify-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider normal-case",
                                isTopTier ? tierStyle.solidBadgeClass : tierStyle.badgeClass
                              )}
                            >
                              {isTopTier && <Star size={10} className="fill-current" />}
                              <span className="tracking-normal">{topLoyalty.tierName}</span>
                            </span>
                            {tierProgressRatio != null && (
                              <span
                                className="block h-0.5 w-full overflow-hidden rounded-full bg-[#D4AF37]/15"
                                role="progressbar"
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-valuenow={Math.round(tierProgressRatio * 100)}
                                aria-label={nextTierTooltipText ?? undefined}
                                data-testid="progress-loyalty-tier-header"
                              >
                                <span
                                  className="block h-full bg-[#D4AF37] transition-all duration-500"
                                  style={{ width: `${Math.round(tierProgressRatio * 100)}%` }}
                                />
                              </span>
                            )}
                          </span>
                        </TooltipTrigger>
                        <TooltipContent
                          side="bottom"
                          className="bg-[#1C1C1C] text-white"
                          data-testid="tooltip-loyalty-tier-header"
                        >
                          {nextTierTooltipText ?? `Lojalitetsnivå: ${topLoyalty.tierName}`}
                        </TooltipContent>
                      </Tooltip>
                    )}
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56" data-testid="menu-min-side">
                  <DropdownMenuLabel className="px-2 py-2">
                    <div
                      className="text-sm font-serif text-stone-900 truncate"
                      data-testid="text-account-name-header"
                      title={accountDisplayName}
                    >
                      {accountDisplayName}
                    </div>
                    <div
                      className="text-[11px] text-stone-500 font-normal mt-0.5 truncate"
                      data-testid="text-account-subline-header"
                      title={accountSubline}
                    >
                      {accountSubline}
                    </div>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    data-testid="menu-item-min-side"
                    onSelect={() => { setMobileMenuOpen(false); setLocation('/min-side'); }}
                    className="cursor-pointer"
                  >
                    <User size={16} className="mr-2 text-[#D4AF37]" />
                    Min side
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    data-testid="button-logout-header"
                    onSelect={() => { requestLogout(); }}
                    className="cursor-pointer text-stone-700 focus:text-stone-900"
                  >
                    <LogOut size={16} className="mr-2" />
                    Logg ut
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <button
                onClick={() => { setMobileMenuOpen(false); setLocation('/min-side'); }}
                aria-label="Logg inn på Min side"
                title="Logg inn"
                data-testid="link-min-side-header"
                className={cn(
                  "flex items-center gap-2 rounded-full transition-colors hover:text-[#D4AF37] px-3 py-2 md:px-4 text-sm font-medium uppercase tracking-wider",
                  useDarkText ? "text-stone-700" : "text-white/90"
                )}
              >
                <User size={16} />
                <span className="hidden md:inline">Min side</span>
              </button>
            )}
            <Button 
              size="sm" 
              onClick={scrollToOrderForm}
              className={cn(
                "hidden md:flex items-center gap-2 rounded-full px-6 transition-all duration-300 hover:scale-105 hover:shadow-lg relative overflow-hidden group",
                useDarkText 
                  ? "bg-[#1C1C1C] hover:bg-[#1C1C1C]/90 text-white hover:shadow-[#D4AF37]/20" 
                  : "bg-[#FDFCF8] hover:bg-white text-[#1C1C1C] hover:shadow-white/30"
              )}
            >
              <span className="absolute inset-0 bg-gradient-to-r from-transparent via-white/20 to-transparent -translate-x-full group-hover:translate-x-full transition-transform duration-700" />
              <ShoppingBag size={16} className="relative z-10 group-hover:animate-bounce" />
              <span className="relative z-10">Bestill Nå</span>
            </Button>

            <button 
              className={cn(
                "md:hidden p-2 transition-colors",
                useDarkText ? "text-[#1C1C1C]" : "text-white"
              )}
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            >
              {mobileMenuOpen ? <X /> : <Menu />}
            </button>
          </div>
        </div>
      </div>
      {/* Mobile Menu */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div 
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="bg-white border-b border-stone-100 overflow-hidden md:hidden shadow-xl"
          >
             <div className="container mx-auto px-4 py-6 flex flex-col gap-4">
              {navItems.map((item) => (
                 <button 
                   key={item.label}
                   onClick={() => handleNavigation(item)}
                   className="text-left py-3 text-stone-800 font-serif text-lg border-b border-stone-50 last:border-0 flex justify-between items-center group"
                 >
                   {item.label}
                   <span className="text-[#D4AF37] opacity-0 -translate-x-2 group-hover:opacity-100 group-hover:translate-x-0 transition-all">→</span>
                 </button>
              ))}
              <button
                onClick={() => { setMobileMenuOpen(false); setLocation('/min-side'); }}
                data-testid="link-min-side-mobile"
                className={cn(
                  "text-left py-3 text-stone-800 font-serif text-lg flex justify-between items-center group",
                  isLoggedIn ? "" : "border-b border-stone-50"
                )}
              >
                <span className="flex items-center gap-3 flex-wrap">
                  <User size={20} className={cn(isLoggedIn ? "text-[#D4AF37]" : "text-stone-500")} />
                  {isLoggedIn ? (
                    <span data-testid="text-customer-name-mobile">
                      Hei, <span className="font-semibold">{customerLabel}</span>
                    </span>
                  ) : (
                    "Min side"
                  )}
                  {isLoggedIn && topLoyalty?.tierName && (
                    <span className="inline-flex flex-col items-start gap-1">
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider",
                          isTopTier ? tierStyle.solidBadgeClass : tierStyle.badgeClass
                        )}
                        title={
                          nextTierTooltipText
                            ? `Lojalitetsnivå: ${topLoyalty.tierName}. ${nextTierTooltipText}`
                            : `Lojalitetsnivå: ${topLoyalty.tierName}`
                        }
                        aria-label={
                          nextTierTooltipText
                            ? `Lojalitetsnivå: ${topLoyalty.tierName}. ${nextTierTooltipText}`
                            : `Lojalitetsnivå: ${topLoyalty.tierName}`
                        }
                        data-testid="badge-loyalty-tier-mobile"
                      >
                        {isTopTier && <Star size={10} className="fill-current" />}
                        <span className="tracking-normal">{topLoyalty.tierName}</span>
                      </span>
                      {nextTierTooltipText && (
                        <span
                          className="text-[11px] font-sans normal-case tracking-normal text-stone-600"
                          data-testid="text-loyalty-next-mobile"
                        >
                          {nextTierTooltipText}
                        </span>
                      )}
                    </span>
                  )}
                </span>
                <span className="text-[#D4AF37] opacity-0 -translate-x-2 group-hover:opacity-100 group-hover:translate-x-0 transition-all">→</span>
              </button>
              {isLoggedIn && (
                <>
                  <div
                    className="pl-9 pr-1 py-2 border-b border-stone-50"
                    data-testid="account-info-mobile"
                  >
                    <div
                      className="text-sm font-serif text-stone-900 truncate"
                      data-testid="text-account-name-mobile"
                      title={accountDisplayName}
                    >
                      {accountDisplayName}
                    </div>
                    <div
                      className="text-[11px] text-stone-500 mt-0.5 truncate"
                      data-testid="text-account-subline-mobile"
                      title={accountSubline}
                    >
                      {accountSubline}
                    </div>
                  </div>
                  <button
                    onClick={() => { requestLogout(); }}
                    data-testid="button-logout-mobile"
                    className="text-left py-3 pl-9 text-stone-600 text-base border-b border-stone-50 flex justify-between items-center group"
                  >
                    <span className="flex items-center gap-3">
                      <LogOut size={18} className="text-stone-500" />
                      Logg ut
                    </span>
                    <ChevronRight size={16} className="text-stone-400 opacity-0 group-hover:opacity-100 transition-opacity" />
                  </button>
                </>
              )}
              <div className="pt-4">
                <Button 
                  onClick={scrollToOrderForm}
                  className="w-full bg-[#1C1C1C] text-white h-12 text-lg rounded-full"
                >
                  Bestill Nå - 40% rabatt
                </Button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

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
              onClick={() => { void handleLogout(); }}
            >
              Logg ut
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </header>
  );
}
