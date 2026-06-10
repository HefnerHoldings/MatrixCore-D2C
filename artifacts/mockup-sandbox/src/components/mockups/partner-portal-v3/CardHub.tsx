import React from "react";
import { 
  BarChart3, 
  Brain, 
  ChevronRight, 
  FileText, 
  Link2, 
  Megaphone, 
  PlusCircle, 
  TrendingUp, 
  Users, 
  MousePointerClick,
  Eye,
  CreditCard
} from "lucide-react";

export function CardHub() {
  return (
    <div className="min-h-screen bg-[#050505] text-stone-300 font-sans selection:bg-[#D4AF37]/30">
      {/* Header */}
      <header className="sticky top-0 z-50 bg-[#050505]/80 backdrop-blur-md border-b border-white/5">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#D4AF37] to-[#8C7326] flex items-center justify-center p-[1px]">
              <div className="w-full h-full bg-[#050505] rounded-full flex items-center justify-center">
                <span className="text-[#D4AF37] font-serif font-bold text-xs tracking-wider">VP</span>
              </div>
            </div>
            <div>
              <h1 className="text-sm font-semibold text-white tracking-wide">Ditt Selskap Ads Portal</h1>
              <p className="text-[10px] text-stone-500 uppercase tracking-widest">Partner Dashboard</p>
            </div>
          </div>
          
          <div className="flex items-center gap-4">
            <div className="hidden sm:flex flex-col items-end">
              <span className="text-xs font-medium text-stone-300">Ditt Selskap Media AS</span>
              <span className="text-[10px] text-stone-500">Premium Partner</span>
            </div>
            <div className="w-8 h-8 rounded-full bg-stone-800 border border-white/10 overflow-hidden flex items-center justify-center">
              <Users size={14} className="text-stone-400" />
            </div>
          </div>
        </div>
      </header>

      {/* Main Hub */}
      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
        <div className="mb-10">
          <h2 className="text-3xl font-light text-white mb-2">Velkommen tilbake.</h2>
          <p className="text-stone-400 text-sm">Her er din portefølje for denne måneden.</p>
        </div>

        {/* Grid Layout */}
        <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-6 auto-rows-[220px]">
          
          {/* Oversikt Card - Large spanning 2 cols/2 rows */}
          <button className="group relative col-span-1 md:col-span-2 lg:col-span-2 row-span-2 rounded-3xl bg-[#111] border border-white/5 overflow-hidden text-left transition-all duration-500 hover:border-[#D4AF37]/30 hover:shadow-[0_0_40px_-10px_rgba(212,175,55,0.15)] hover:-translate-y-1">
            <div className="absolute inset-0 bg-gradient-to-br from-white/5 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
            <div className="p-8 h-full flex flex-col">
              <div className="flex items-start justify-between mb-auto">
                <div className="w-12 h-12 rounded-2xl bg-[#D4AF37]/10 flex items-center justify-center border border-[#D4AF37]/20">
                  <BarChart3 size={24} className="text-[#D4AF37]" />
                </div>
                <div className="w-8 h-8 rounded-full bg-white/5 flex items-center justify-center opacity-0 -translate-x-2 group-hover:opacity-100 group-hover:translate-x-0 transition-all duration-500">
                  <ChevronRight size={16} className="text-white" />
                </div>
              </div>
              
              <div>
                <h3 className="text-xl font-medium text-white mb-6">Oversikt</h3>
                
                <div className="grid grid-cols-2 gap-x-8 gap-y-6">
                  <div>
                    <p className="text-xs text-stone-500 uppercase tracking-wider mb-1 flex items-center gap-1.5"><CreditCard size={12}/> Inntekt</p>
                    <p className="text-2xl font-light text-white">245 000 <span className="text-sm text-stone-500">NOK</span></p>
                  </div>
                  <div>
                    <p className="text-xs text-stone-500 uppercase tracking-wider mb-1 flex items-center gap-1.5"><MousePointerClick size={12}/> Klikk</p>
                    <p className="text-2xl font-light text-white">12 847</p>
                  </div>
                  <div>
                    <p className="text-xs text-stone-500 uppercase tracking-wider mb-1 flex items-center gap-1.5"><Eye size={12}/> Visninger</p>
                    <p className="text-2xl font-light text-white">342 500</p>
                  </div>
                  <div>
                    <p className="text-xs text-stone-500 uppercase tracking-wider mb-1 flex items-center gap-1.5"><TrendingUp size={12}/> Konvertering</p>
                    <p className="text-2xl font-light text-[#D4AF37]">3.8%</p>
                  </div>
                </div>
              </div>
            </div>
          </button>

          {/* Kampanjer Card - 1 col, 1 row */}
          <button className="group relative col-span-1 rounded-3xl bg-gradient-to-br from-[#1a1a1a] to-[#0a0a0a] border border-white/5 overflow-hidden text-left transition-all duration-500 hover:border-white/20 hover:shadow-[0_0_30px_-10px_rgba(255,255,255,0.05)] hover:-translate-y-1">
            <div className="absolute inset-0 bg-noise opacity-[0.03] mix-blend-overlay pointer-events-none" />
            <div className="p-6 h-full flex flex-col justify-between">
              <div className="flex items-start justify-between">
                <div className="w-10 h-10 rounded-xl bg-white/5 flex items-center justify-center">
                  <Megaphone size={20} className="text-stone-300" />
                </div>
                <div className="px-2.5 py-1 rounded-full bg-green-500/10 border border-green-500/20 text-green-400 text-xs font-medium">
                  4 Aktive
                </div>
              </div>
              
              <div>
                <h3 className="text-lg font-medium text-white mb-1">Kampanjer</h3>
                <p className="text-xs text-stone-400 truncate">Beste: "Sommer Sol 2025"</p>
              </div>
            </div>
          </button>

          {/* AI Analyse - 1 col, 2 rows */}
          <button className="group relative col-span-1 row-span-1 md:row-span-2 rounded-3xl bg-[#111] border border-indigo-500/10 overflow-hidden text-left transition-all duration-500 hover:border-indigo-500/30 hover:shadow-[0_0_40px_-10px_rgba(99,102,241,0.15)] hover:-translate-y-1">
            <div className="absolute inset-0 bg-gradient-to-b from-indigo-500/5 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
            <div className="p-6 h-full flex flex-col">
              <div className="flex items-start justify-between mb-auto">
                <div className="w-10 h-10 rounded-xl bg-indigo-500/10 flex items-center justify-center border border-indigo-500/20">
                  <Brain size={20} className="text-indigo-400" />
                </div>
              </div>
              
              <div className="mt-8 space-y-4">
                <div>
                  <h3 className="text-lg font-medium text-white mb-1">AI Analyse</h3>
                  <p className="text-xs text-stone-400 leading-relaxed">Få innsikt i målgrupper og anbefalinger for neste trekk.</p>
                </div>
                
                <div className="bg-black/40 rounded-xl p-3 border border-white/5 backdrop-blur-sm">
                  <p className="text-[10px] text-indigo-300 leading-snug">
                    <span className="font-semibold block mb-1">Innsikt:</span>
                    Konverteringsraten er 12% høyere på ettermiddagen. Vurder å øke budsjettet.
                  </p>
                </div>
              </div>
            </div>
          </button>

          {/* Ads Builder - 1 col, 1 row */}
          <button className="group relative col-span-1 rounded-3xl bg-[#111] border border-white/5 overflow-hidden text-left transition-all duration-500 hover:border-white/20 hover:-translate-y-1">
            <div className="p-6 h-full flex flex-col justify-between">
              <div className="flex items-start justify-between">
                <div className="w-10 h-10 rounded-xl bg-white/5 flex items-center justify-center group-hover:scale-110 transition-transform duration-500">
                  <PlusCircle size={20} className="text-stone-300" />
                </div>
              </div>
              <div>
                <h3 className="text-lg font-medium text-white mb-1">Ads Builder</h3>
                <p className="text-xs text-stone-400">Lag nye annonser</p>
              </div>
            </div>
          </button>

          {/* URL Builder - 1 col, 1 row */}
          <button className="group relative col-span-1 rounded-3xl bg-[#111] border border-white/5 overflow-hidden text-left transition-all duration-500 hover:border-white/20 hover:-translate-y-1">
            <div className="p-6 h-full flex flex-col justify-between">
              <div className="flex items-start justify-between">
                <div className="w-10 h-10 rounded-xl bg-white/5 flex items-center justify-center group-hover:rotate-12 transition-transform duration-500">
                  <Link2 size={20} className="text-stone-300" />
                </div>
              </div>
              <div>
                <h3 className="text-lg font-medium text-white mb-1">URL Builder</h3>
                <p className="text-xs text-stone-400">Generer sporingslenker</p>
              </div>
            </div>
          </button>

          {/* Rapporter - 1 col, 1 row */}
          <button className="group relative col-span-1 md:col-span-2 lg:col-span-1 rounded-3xl bg-[#111] border border-white/5 overflow-hidden text-left transition-all duration-500 hover:border-white/20 hover:-translate-y-1">
            <div className="absolute inset-0 bg-[url('data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMjAiIGhlaWdodD0iMjAiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+PGNpcmNsZSBjeD0iMSIgY3k9IjEiIHI9IjEiIGZpbGw9InJnYmEoMjU1LDI1NSwyNTUsMC4wNSkiLz48L3N2Zz4=')] opacity-50" />
            <div className="p-6 h-full flex flex-col justify-between relative z-10">
              <div className="flex items-start justify-between">
                <div className="w-10 h-10 rounded-xl bg-white/5 flex items-center justify-center">
                  <FileText size={20} className="text-stone-300" />
                </div>
              </div>
              <div>
                <h3 className="text-lg font-medium text-white mb-1">Rapporter</h3>
                <p className="text-xs text-stone-400">Eksportér og del</p>
              </div>
            </div>
          </button>

        </div>
      </main>
    </div>
  );
}
