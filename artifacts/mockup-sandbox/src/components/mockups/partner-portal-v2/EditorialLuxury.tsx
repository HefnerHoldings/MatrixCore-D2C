import React, { useState } from "react";
import { 
  LayoutDashboard, 
  Megaphone, 
  PlusCircle, 
  Link2, 
  FileBarChart, 
  Brain,
  ChevronRight,
  ArrowUpRight,
  TrendingUp,
  Activity,
  ArrowRight
} from "lucide-react";

export function EditorialLuxury() {
  const [activeSection, setActiveSection] = useState("oversikt");

  const NAV_ITEMS = [
    { id: "oversikt", label: "Oversikt", icon: LayoutDashboard },
    { id: "kampanjer", label: "Kampanjer", icon: Megaphone },
    { id: "ads-builder", label: "Ads Builder", icon: PlusCircle },
    { id: "url-builder", label: "URL Builder", icon: Link2 },
    { id: "rapporter", label: "Rapporter", icon: FileBarChart },
    { id: "ai-analyse", label: "AI Analyse", icon: Brain },
  ];

  const RECENT_ACTIVITY = [
    { id: 1, action: "Ny kampanje opprettet", details: "Sommer Sol 2025", time: "2 timer siden", type: "campaign" },
    { id: 2, action: "AI Analyse generert", details: "Optimalisering for konverteringer", time: "5 timer siden", type: "ai" },
    { id: 3, action: "Utbetaling behandlet", details: "245,000 NOK", time: "I går", type: "finance" },
    { id: 4, action: "URL bygget", details: "Instagram Story Track", time: "I går", type: "link" },
    { id: 5, action: "Milepæl nådd", details: "10,000 klikk denne uken", time: "3 dager siden", type: "achievement" },
  ];

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-[#f4f4f5] font-sans flex selection:bg-[#d4af37] selection:text-black">
      {/* Thin Sidebar */}
      <aside className="w-20 lg:w-24 border-r border-[#ffffff10] flex flex-col items-center py-8 z-10 shrink-0 sticky top-0 h-screen">
        <div className="mb-12">
          <div className="w-10 h-10 rounded-full border border-[#d4af37]/30 flex items-center justify-center bg-gradient-to-br from-[#1a1a1a] to-[#0a0a0a]">
            <span className="font-serif text-[#d4af37] text-lg italic">VP</span>
          </div>
        </div>

        <nav className="flex-1 flex flex-col gap-8 w-full px-4">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveSection(item.id)}
                className={`group relative flex flex-col items-center justify-center w-full gap-2 transition-all duration-500 ease-out ${
                  isActive ? "text-[#d4af37]" : "text-[#71717a] hover:text-[#f4f4f5]"
                }`}
              >
                <div className={`relative p-3 rounded-xl transition-all duration-500 ${
                  isActive ? "bg-[#d4af37]/10" : "group-hover:bg-[#ffffff05]"
                }`}>
                  <Icon size={20} strokeWidth={isActive ? 1.5 : 1} />
                </div>
                <span className={`text-[10px] uppercase tracking-[0.15em] transition-all duration-500 ${
                  isActive ? "font-medium opacity-100" : "opacity-0 group-hover:opacity-100"
                }`}>
                  {item.label}
                </span>
                
                {/* Active Indicator */}
                {isActive && (
                  <div className="absolute right-0 top-1/2 -translate-y-1/2 w-0.5 h-8 bg-[#d4af37] rounded-l-full shadow-[0_0_8px_#d4af37]" />
                )}
              </button>
            );
          })}
        </nav>

        <div className="mt-auto">
          <div className="w-10 h-10 rounded-full border border-[#ffffff10] overflow-hidden grayscale hover:grayscale-0 transition-all duration-500 cursor-pointer">
            <img src="https://api.dicebear.com/7.x/avataaars/svg?seed=VitaPura&backgroundColor=0a0a0a" alt="Profile" className="w-full h-full object-cover opacity-80" />
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 flex flex-col">
        {/* Header */}
        <header className="px-10 lg:px-16 py-10 flex items-end justify-between border-b border-[#ffffff05]">
          <div>
            <p className="text-[#d4af37] uppercase tracking-[0.2em] text-xs font-medium mb-3">Partner Portal</p>
            <h1 className="text-4xl lg:text-6xl font-serif font-light tracking-tight text-white">Oversikt</h1>
          </div>
          <div className="text-right hidden sm:block">
            <p className="text-[#71717a] text-sm uppercase tracking-widest mb-1">Velkommen tilbake</p>
            <p className="text-xl font-light text-white">Ditt Selskap Media AS</p>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto p-10 lg:px-16 lg:py-12 space-y-16">
          
          {/* Hero Welcome Section */}
          <section className="relative rounded-2xl overflow-hidden border border-[#ffffff10] group">
            <div className="absolute inset-0 bg-gradient-to-r from-[#0a0a0a] via-[#0a0a0a]/80 to-transparent z-10" />
            <img 
              src="/__mockup/images/editorial-hero.png" 
              alt="Luxury Editorial Background" 
              className="w-full h-[400px] object-cover object-center group-hover:scale-105 transition-transform duration-1000"
            />
            
            <div className="absolute inset-0 z-20 p-10 flex flex-col justify-center max-w-2xl">
              <h2 className="text-4xl font-serif font-light mb-6 leading-tight">
                Elegansen bak <br/>
                <span className="text-[#d4af37] italic">ytelse.</span>
              </h2>
              <p className="text-[#a1a1aa] text-lg font-light leading-relaxed mb-8 max-w-md">
                Dine kampanjer for Ditt Produkt leverer enestående resultater. 
                Gjennomgå ukens estetiske og analytiske høydepunkter.
              </p>
              <div>
                <button className="px-8 py-3 bg-white text-black text-sm uppercase tracking-widest font-medium rounded-none hover:bg-[#d4af37] transition-colors duration-300 flex items-center gap-3">
                  Se full AI Analyse <ArrowRight size={16} />
                </button>
              </div>
            </div>
          </section>

          {/* Key Metrics - Editorial Style */}
          <section>
            <div className="flex items-center justify-between mb-8 border-b border-[#ffffff10] pb-4">
              <h3 className="text-lg uppercase tracking-[0.15em] text-[#d4af37] font-medium">Nøkkeltall</h3>
              <span className="text-[#71717a] text-sm uppercase tracking-widest">Denne måneden</span>
            </div>
            
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-px bg-[#ffffff05] border border-[#ffffff05]">
              {/* Metric 1 */}
              <div className="bg-[#0a0a0a] p-8 hover:bg-[#111111] transition-colors duration-500 flex flex-col justify-between">
                <p className="text-[#71717a] uppercase tracking-widest text-xs mb-8 flex items-center justify-between">
                  Klikk
                  <Activity size={14} className="text-[#d4af37]" />
                </p>
                <div>
                  <div className="text-5xl font-serif font-light mb-2">12 847</div>
                  <p className="text-sm text-[#4ade80] flex items-center gap-1 font-light tracking-wide">
                    <TrendingUp size={14} /> +14.2%
                  </p>
                </div>
              </div>

              {/* Metric 2 */}
              <div className="bg-[#0a0a0a] p-8 hover:bg-[#111111] transition-colors duration-500 flex flex-col justify-between">
                <p className="text-[#71717a] uppercase tracking-widest text-xs mb-8 flex items-center justify-between">
                  Visninger
                  <LayoutDashboard size={14} className="text-[#d4af37]" />
                </p>
                <div>
                  <div className="text-5xl font-serif font-light mb-2">342.5K</div>
                  <p className="text-sm text-[#4ade80] flex items-center gap-1 font-light tracking-wide">
                    <TrendingUp size={14} /> +8.4%
                  </p>
                </div>
              </div>

              {/* Metric 3 */}
              <div className="bg-[#0a0a0a] p-8 hover:bg-[#111111] transition-colors duration-500 flex flex-col justify-between">
                <p className="text-[#71717a] uppercase tracking-widest text-xs mb-8 flex items-center justify-between">
                  Konverteringer
                  <Brain size={14} className="text-[#d4af37]" />
                </p>
                <div>
                  <div className="text-5xl font-serif font-light mb-2 text-[#d4af37]">3.8%</div>
                  <p className="text-sm text-[#4ade80] flex items-center gap-1 font-light tracking-wide">
                    <TrendingUp size={14} /> +1.2%
                  </p>
                </div>
              </div>

              {/* Metric 4 */}
              <div className="bg-[#0a0a0a] p-8 hover:bg-[#111111] transition-colors duration-500 flex flex-col justify-between relative overflow-hidden">
                <div className="absolute inset-0 bg-gradient-to-br from-[#d4af37]/5 to-transparent pointer-events-none" />
                <p className="text-[#71717a] uppercase tracking-widest text-xs mb-8 flex items-center justify-between relative z-10">
                  Inntekt
                  <ArrowUpRight size={14} className="text-[#d4af37]" />
                </p>
                <div className="relative z-10">
                  <div className="text-4xl lg:text-5xl font-serif font-light mb-2">245K <span className="text-xl text-[#71717a]">NOK</span></div>
                  <p className="text-sm text-[#4ade80] flex items-center gap-1 font-light tracking-wide">
                    <TrendingUp size={14} /> +22.1%
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* Bottom Section - Split */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-16 pb-12">
            
            {/* Active Campaigns */}
            <section className="lg:col-span-2">
              <div className="flex items-center justify-between mb-8 border-b border-[#ffffff10] pb-4">
                <h3 className="text-lg uppercase tracking-[0.15em] font-medium">Topp Kampanjer</h3>
                <button className="text-[#71717a] hover:text-[#d4af37] text-sm uppercase tracking-widest transition-colors flex items-center gap-2">
                  Se alle <ChevronRight size={14} />
                </button>
              </div>

              <div className="space-y-6">
                {[
                  { name: "Sommer Sol 2025", clicks: "8,240", conv: "4.2%", rev: "155,000 NOK", status: "Aktiv" },
                  { name: "Vårglød Influencer", clicks: "3,150", conv: "3.5%", rev: "65,000 NOK", status: "Aktiv" },
                  { name: "Retargeting Premium", clicks: "1,457", conv: "2.8%", rev: "25,000 NOK", status: "Aktiv" }
                ].map((camp, i) => (
                  <div key={i} className="group flex flex-col sm:flex-row sm:items-center justify-between p-6 border border-[#ffffff10] hover:border-[#d4af37]/50 bg-[#050505] transition-all duration-300 cursor-pointer">
                    <div className="mb-4 sm:mb-0">
                      <div className="flex items-center gap-3 mb-2">
                        <div className="w-2 h-2 rounded-full bg-[#d4af37] shadow-[0_0_5px_#d4af37]" />
                        <h4 className="text-xl font-serif font-light">{camp.name}</h4>
                      </div>
                      <p className="text-[#71717a] text-sm tracking-wide">4 Annonsesett aktive</p>
                    </div>
                    
                    <div className="flex items-center gap-8 sm:gap-12">
                      <div className="text-left sm:text-right">
                        <p className="text-[10px] uppercase tracking-widest text-[#71717a] mb-1">Klikk</p>
                        <p className="font-light">{camp.clicks}</p>
                      </div>
                      <div className="text-left sm:text-right">
                        <p className="text-[10px] uppercase tracking-widest text-[#71717a] mb-1">Konv.</p>
                        <p className="font-light text-[#d4af37]">{camp.conv}</p>
                      </div>
                      <div className="text-left sm:text-right hidden sm:block">
                        <p className="text-[10px] uppercase tracking-widest text-[#71717a] mb-1">Inntekt</p>
                        <p className="font-light">{camp.rev}</p>
                      </div>
                      <ArrowUpRight size={20} className="text-[#333] group-hover:text-[#d4af37] transition-colors ml-4 hidden sm:block" />
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* Activity Feed */}
            <section className="lg:col-span-1">
              <div className="flex items-center justify-between mb-8 border-b border-[#ffffff10] pb-4">
                <h3 className="text-lg uppercase tracking-[0.15em] font-medium text-[#71717a]">Aktivitet</h3>
              </div>

              <div className="relative before:absolute before:inset-0 before:ml-2.5 before:-translate-x-px md:before:mx-auto md:before:translate-x-0 before:h-full before:w-0.5 before:bg-gradient-to-b before:from-transparent before:via-[#ffffff10] before:to-transparent">
                {RECENT_ACTIVITY.map((activity, i) => (
                  <div key={activity.id} className="relative flex items-start gap-6 mb-8 group">
                    <div className="absolute left-2.5 w-0.5 h-full bg-[#ffffff10] -translate-x-1/2 top-6 group-last:hidden" />
                    
                    <div className="relative z-10 w-5 h-5 rounded-full border border-[#d4af37]/30 bg-[#0a0a0a] flex items-center justify-center shrink-0 mt-1">
                      <div className="w-1.5 h-1.5 rounded-full bg-[#d4af37] opacity-50 group-hover:opacity-100 transition-opacity" />
                    </div>
                    
                    <div className="flex-1">
                      <p className="text-xs uppercase tracking-widest text-[#71717a] mb-1">{activity.time}</p>
                      <h4 className="text-base font-medium text-white mb-0.5">{activity.action}</h4>
                      <p className="text-sm font-light text-[#a1a1aa]">{activity.details}</p>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
          
        </div>
      </main>
    </div>
  );
}
