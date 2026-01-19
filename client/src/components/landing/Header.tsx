import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Menu, X, ShoppingBag } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { useLocation } from "wouter";

export function Header() {
  const [isScrolled, setIsScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [location, setLocation] = useLocation();
  const isHome = location === '/';
  const darkHeroPages = ['/slik-fungerer-det', '/teknologi', '/ingredienser', '/bestill', '/takk', '/historier', '/'];
  const hasDarkHero = darkHeroPages.includes(location);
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
    { label: 'Slik fungerer det', path: '/fordeler' },
    { label: 'Virkestoffer', path: '/slik-fungerer-det' },
    { label: 'Historier', path: '/historier' },
    { label: 'Support', path: '/support' }
  ];

  return (
    <header className="fixed top-0 left-0 right-0 z-50 flex flex-col font-sans">
      {/* Top Announcement Bar - Slides up when scrolled */}
      <div 
        className={cn(
          "bg-gradient-to-r from-[#0D0D0D] via-[#1A1A1A] to-[#0D0D0D] text-white text-[10px] md:text-xs font-medium tracking-widest uppercase text-center transition-all duration-300 overflow-hidden border-b border-[#D4AF37]/20",
          isScrolled ? "h-0 py-0 border-0" : "h-10 py-2.5"
        )}
      >
        <div className="container mx-auto px-4 max-w-7xl flex justify-between items-center h-full">
           <span className="hidden md:inline text-[#D4AF37]/50 tracking-[0.2em]">Norskutviklet for kvalitet</span>
           <span className="flex items-center gap-2">
             <span className="w-1.5 h-1.5 rounded-full bg-[#D4AF37] animate-pulse" />
             <span className="text-[#D4AF37]">Premium Ingredients</span> 
             <span className="text-white/60">—</span>
             <span className="text-white/80">Resultater på 3-6 uker</span>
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
                <span className={cn(useDarkText ? "text-[#1C1C1C]" : "text-[#1C1C1C] md:text-white")}>TAN</span>
               </span>
               <span className={cn(
                 "text-[8px] uppercase tracking-[0.3em] font-medium leading-none mt-1",
                 useDarkText ? "text-stone-500" : "text-stone-600 md:text-white/60"
               )}>by Vita Pura</span>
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
          <div className="flex items-center gap-4">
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
    </header>
  );
}
