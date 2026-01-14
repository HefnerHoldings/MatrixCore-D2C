import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { BuyModal } from "./BuyModal";
import { cn } from "@/lib/utils";
import { Menu, X, ShoppingBag } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { useLocation } from "wouter";

export function Header() {
  const [isScrolled, setIsScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [location, setLocation] = useLocation();
  const isHome = location === '/';
  const useDarkText = isScrolled || mobileMenuOpen || !isHome;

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

  const navItems = [
    { label: 'Fordeler', path: '/fordeler' },
    { label: 'Slik fungerer det', id: 'how-it-works' },
    { label: 'Testresultat', id: 'comparison' },
    { label: 'Omtaler', id: 'reviews' },
    { label: 'FAQ', id: 'faq' }
  ];

  return (
    <header className="fixed top-0 left-0 right-0 z-50 flex flex-col font-sans">
      {/* Top Announcement Bar - Slides up when scrolled */}
      <div 
        className={cn(
          "bg-[#1C1C1C] text-white text-[10px] md:text-xs font-medium tracking-widest uppercase text-center transition-all duration-300 overflow-hidden",
          isScrolled ? "h-0 py-0" : "h-9 py-2.5"
        )}
      >
        <div className="container mx-auto px-4 flex justify-between items-center h-full">
           <span className="hidden md:inline text-white/40">Norskprodusert kvalitet</span>
           <span>
             <span className="text-[#D4AF37]">Best i Test 2026</span> — Gratis frakt på alle ordre over 500,-
           </span>
           <span className="hidden md:inline text-white/40">100% Fornøydgaranti</span>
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
        <div className="container mx-auto px-4 flex justify-between items-center">
          {/* Logo */}
          <div 
            className="flex items-center gap-3 cursor-pointer group"
            onClick={() => setLocation('/')}
          >
             <div className={cn(
               "w-12 h-12 rounded-full flex items-center justify-center overflow-hidden transition-all duration-300 relative shrink-0",
               isScrolled || mobileMenuOpen ? "bg-white" : "bg-black/20 backdrop-blur-sm"
             )}>
                <svg viewBox="0 0 100 100" className="w-full h-full">
                 <defs>
                   <linearGradient id="gold-gradient" x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stopColor="#BF953F">
                        <animate attributeName="stop-color" values="#BF953F; #FCF6BA; #BF953F" dur="4s" repeatCount="indefinite" />
                      </stop>
                      <stop offset="25%" stopColor="#FCF6BA">
                        <animate attributeName="stop-color" values="#FCF6BA; #B38728; #FCF6BA" dur="4s" repeatCount="indefinite" />
                      </stop>
                      <stop offset="50%" stopColor="#B38728">
                         <animate attributeName="stop-color" values="#B38728; #FBF5B7; #B38728" dur="4s" repeatCount="indefinite" />
                      </stop>
                      <stop offset="75%" stopColor="#FBF5B7">
                         <animate attributeName="stop-color" values="#FBF5B7; #AA771C; #FBF5B7" dur="4s" repeatCount="indefinite" />
                      </stop>
                      <stop offset="100%" stopColor="#AA771C">
                         <animate attributeName="stop-color" values="#AA771C; #BF953F; #AA771C" dur="4s" repeatCount="indefinite" />
                      </stop>
                   </linearGradient>
                   <clipPath id="header-logo-clip">
                     <circle cx="50" cy="50" r="46" />
                   </clipPath>
                 </defs>
                 <circle cx="50" cy="50" r="46" fill="none" stroke="url(#gold-gradient)" strokeWidth="4" />
                 <g clipPath="url(#header-logo-clip)">
                   <text x="35" y="88" fontFamily="Times New Roman, serif" fontSize="85" fill="url(#gold-gradient)" textAnchor="middle">R</text>
                   <text 
                     x="72" 
                     y="88" 
                     fontFamily="Times New Roman, serif" 
                     fontSize="85" 
                     fill={useDarkText ? "#1C1C1C" : "#E5E5E5"} 
                     textAnchor="middle" 
                     style={{ mixBlendMode: 'multiply' }}
                   >T</text>
                 </g>
               </svg>
             </div>
             <div className="flex flex-col">
               <span className={cn(
                 "text-xl font-serif font-bold tracking-wider leading-none transition-colors", 
                 useDarkText ? "text-[#1C1C1C]" : "text-[#1C1C1C] md:text-white"
               )}>
                ROYAL TAN
               </span>
               <span className={cn(
                 "text-[8px] uppercase tracking-[0.3em] font-medium opacity-60 leading-none mt-1",
                 useDarkText ? "text-stone-500" : "text-stone-600 md:text-white/80"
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
            <BuyModal>
              <Button 
                size="sm" 
                className={cn(
                  "hidden md:flex items-center gap-2 rounded-full px-6 transition-all duration-300",
                  useDarkText 
                    ? "bg-[#1C1C1C] hover:bg-[#1C1C1C]/90 text-white" 
                    : "bg-[#FDFCF8] hover:bg-white text-[#1C1C1C]"
                )}
              >
                <ShoppingBag size={16} />
                <span>Bestill Nå</span>
              </Button>
            </BuyModal>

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
                <BuyModal>
                  <Button className="w-full bg-[#1C1C1C] text-white h-12 text-lg rounded-full">
                    Bestill Nå - 40% rabatt
                  </Button>
                </BuyModal>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
