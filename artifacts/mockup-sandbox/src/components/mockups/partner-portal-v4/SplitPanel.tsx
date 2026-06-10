import React, { useState } from "react";
import { 
  LayoutDashboard, 
  Megaphone, 
  PlusCircle, 
  Link2, 
  FileBarChart, 
  Brain,
  Activity,
  ArrowUpRight,
  TrendingUp,
  MousePointerClick,
  Eye,
  Banknote,
  Search,
  Filter,
  MoreVertical,
  ChevronDown,
  Bell,
  Settings
} from "lucide-react";

export function SplitPanel() {
  const [activeItem, setActiveItem] = useState("oversikt");
  const [activeCampaign, setActiveCampaign] = useState("all");

  const navItems = [
    { id: "oversikt", label: "Oversikt", icon: LayoutDashboard },
    { id: "kampanjer", label: "Kampanjer", icon: Megaphone },
    { id: "ads-builder", label: "Ads Builder", icon: PlusCircle },
    { id: "url-builder", label: "URL Builder", icon: Link2 },
    { id: "rapporter", label: "Rapporter", icon: FileBarChart },
    { id: "ai-analyse", label: "AI Analyse", icon: Brain },
  ];

  const campaigns = [
    { id: "sommer-sol-2025", name: "Sommer Sol 2025", status: "Aktiv", clicks: "4.2k", conv: "4.1%" },
    { id: "vitamin-d-boost", name: "Vitamin D Boost", status: "Aktiv", clicks: "3.8k", conv: "3.9%" },
    { id: "host-detox", name: "Høst Detox", status: "Aktiv", clicks: "2.9k", conv: "3.5%" },
    { id: "nyar-glow", name: "Nyår Glow", status: "Aktiv", clicks: "1.9k", conv: "3.2%" },
  ];

  const activities = [
    { time: "10:42", text: "Konvertering registrert fra 'Sommer Sol 2025'", value: "+ 450 NOK" },
    { time: "09:15", text: "AI Analyse genererte ny innsikt for 'Vitamin D Boost'", value: "Vis detaljer" },
    { time: "I går 16:30", text: "Konvertering registrert fra 'Høst Detox'", value: "+ 450 NOK" },
    { time: "I går 14:10", text: "Kampanjebudsjett varsel: 80% brukt på 'Nyår Glow'", value: "Kritisk" },
    { time: "I går 11:05", text: "Konvertering registrert fra 'Sommer Sol 2025'", value: "+ 450 NOK" },
    { time: "I forgårs", text: "Ukentlig rapport generert og sendt på e-post", value: "Last ned PDF" },
  ];

  return (
    <div className="h-screen w-full bg-[#0A0A0A] text-stone-300 font-sans flex flex-col overflow-hidden selection:bg-[#D4AF37] selection:text-black">
      {/* Top Bar - Trading terminal style, extremely slim */}
      <header className="h-10 bg-[#111111] border-b border-stone-800/50 flex items-center justify-between px-4 shrink-0 text-xs">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2">
            <div className="w-5 h-5 rounded-sm bg-[#D4AF37] flex items-center justify-center text-black font-bold text-[10px]">
              VP
            </div>
            <span className="font-bold text-white tracking-wide uppercase text-[11px]">Ditt Selskap Ads Portal</span>
          </div>
          <div className="h-4 w-px bg-stone-800"></div>
          <span className="text-stone-500 uppercase tracking-widest font-medium">Partner:</span>
          <span className="text-[#D4AF37] font-medium">Ditt Selskap Media AS</span>
        </div>
        
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2 text-stone-500">
            <div className="w-2 h-2 rounded-full bg-green-500/80 shadow-[0_0_8px_rgba(34,197,94,0.5)]"></div>
            <span>System Status: Online</span>
          </div>
          <div className="h-4 w-px bg-stone-800"></div>
          <button className="text-stone-400 hover:text-white transition-colors">
            <Bell size={14} />
          </button>
          <button className="text-stone-400 hover:text-white transition-colors">
            <Settings size={14} />
          </button>
        </div>
      </header>

      {/* Main Workspace */}
      <div className="flex-1 flex overflow-hidden">
        
        {/* Left Panel - Control Rail */}
        <aside className="w-72 bg-[#141414] border-r border-stone-800/50 flex flex-col shrink-0 overflow-y-auto custom-scrollbar">
          
          {/* Navigation */}
          <div className="p-3 border-b border-stone-800/50">
            <h2 className="text-[10px] font-bold text-stone-500 uppercase tracking-widest mb-2 px-2">Moduler</h2>
            <nav className="space-y-0.5">
              {navItems.map((item) => (
                <button
                  key={item.id}
                  onClick={() => setActiveItem(item.id)}
                  className={`w-full flex items-center gap-3 px-3 py-2 rounded-md text-sm transition-all ${
                    activeItem === item.id 
                      ? "bg-[#D4AF37]/10 text-[#D4AF37] font-medium shadow-[inset_2px_0_0_#D4AF37]" 
                      : "text-stone-400 hover:text-stone-200 hover:bg-stone-800/30"
                  }`}
                >
                  <item.icon size={16} strokeWidth={activeItem === item.id ? 2.5 : 2} />
                  <span>{item.label}</span>
                </button>
              ))}
            </nav>
          </div>

          {/* Active Campaigns Rail */}
          <div className="p-3 flex-1">
            <div className="flex items-center justify-between px-2 mb-2">
              <h2 className="text-[10px] font-bold text-stone-500 uppercase tracking-widest">Aktive Kampanjer (4)</h2>
              <button className="text-stone-500 hover:text-white"><PlusCircle size={12} /></button>
            </div>
            
            <div className="space-y-1">
              <button 
                onClick={() => setActiveCampaign("all")}
                className={`w-full text-left px-3 py-2 rounded border transition-all ${
                  activeCampaign === "all"
                    ? "bg-[#1A1A1A] border-[#D4AF37]/30 text-white"
                    : "bg-transparent border-transparent text-stone-400 hover:bg-[#1A1A1A] hover:border-stone-800"
                }`}
              >
                <div className="text-xs font-medium">Aggregert Visning</div>
                <div className="text-[10px] text-stone-500">Alle aktive kampanjer</div>
              </button>
              
              {campaigns.map((camp) => (
                <button 
                  key={camp.id}
                  onClick={() => setActiveCampaign(camp.id)}
                  className={`w-full text-left px-3 py-2.5 rounded border transition-all group ${
                    activeCampaign === camp.id
                      ? "bg-[#1A1A1A] border-[#D4AF37]/30 text-white"
                      : "bg-transparent border-transparent text-stone-400 hover:bg-[#1A1A1A] hover:border-stone-800"
                  }`}
                >
                  <div className="flex justify-between items-center mb-1">
                    <div className="text-xs font-medium truncate pr-2 group-hover:text-white transition-colors">{camp.name}</div>
                    <div className="w-1.5 h-1.5 rounded-full bg-green-500/80 shrink-0"></div>
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-stone-500">
                    <span className="flex items-center gap-1"><MousePointerClick size={10} /> {camp.clicks}</span>
                    <span className="flex items-center gap-1"><TrendingUp size={10} /> {camp.conv}</span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </aside>

        {/* Right Panel - Detailed Workspace */}
        <main className="flex-1 bg-[#0A0A0A] flex flex-col min-w-0 overflow-y-auto custom-scrollbar">
          
          {/* Workspace Header */}
          <div className="h-14 border-b border-stone-800/50 flex items-center justify-between px-6 shrink-0 bg-[#0F0F0F]">
            <div className="flex items-center gap-3">
              <h1 className="text-lg font-medium text-white tracking-tight">Oversikt</h1>
              <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-stone-800 text-stone-400 border border-stone-700">Denna måneden</span>
            </div>
            
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-500" />
                <input 
                  type="text" 
                  placeholder="Søk i data..." 
                  className="bg-[#141414] border border-stone-800 text-stone-300 text-xs rounded pl-8 pr-3 py-1.5 focus:outline-none focus:border-[#D4AF37]/50 focus:ring-1 focus:ring-[#D4AF37]/20 w-48 transition-all"
                />
              </div>
              <button className="p-1.5 rounded border border-stone-800 text-stone-400 hover:text-white hover:border-stone-600 bg-[#141414] transition-all">
                <Filter size={14} />
              </button>
              <button className="flex items-center gap-2 px-3 py-1.5 rounded border border-[#D4AF37]/30 text-[#D4AF37] hover:bg-[#D4AF37]/10 hover:border-[#D4AF37]/50 bg-[#D4AF37]/5 text-xs font-medium transition-all">
                Last ned rapport
                <ChevronDown size={14} />
              </button>
            </div>
          </div>

          {/* Workspace Content */}
          <div className="p-6 max-w-6xl w-full mx-auto space-y-6">
            
            {/* KPI Row - Trading style data blocks */}
            <div className="grid grid-cols-4 gap-4">
              <div className="bg-[#111111] border border-stone-800/80 rounded-lg p-4 flex flex-col justify-between group hover:border-[#D4AF37]/30 transition-colors">
                <div className="flex justify-between items-start mb-4">
                  <div className="flex items-center gap-2 text-stone-400 text-xs font-medium uppercase tracking-wider">
                    <MousePointerClick size={14} />
                    <span>Klikk</span>
                  </div>
                  <span className="text-[10px] text-green-400 font-medium bg-green-400/10 px-1.5 py-0.5 rounded border border-green-400/20">+12.4%</span>
                </div>
                <div>
                  <div className="text-3xl font-light text-white tracking-tight">12,847</div>
                  <div className="text-[10px] text-stone-500 mt-1">Gjennomsnitt 428 per dag</div>
                </div>
              </div>

              <div className="bg-[#111111] border border-stone-800/80 rounded-lg p-4 flex flex-col justify-between group hover:border-[#D4AF37]/30 transition-colors">
                <div className="flex justify-between items-start mb-4">
                  <div className="flex items-center gap-2 text-stone-400 text-xs font-medium uppercase tracking-wider">
                    <Eye size={14} />
                    <span>Visninger</span>
                  </div>
                  <span className="text-[10px] text-green-400 font-medium bg-green-400/10 px-1.5 py-0.5 rounded border border-green-400/20">+8.1%</span>
                </div>
                <div>
                  <div className="text-3xl font-light text-white tracking-tight">342,500</div>
                  <div className="text-[10px] text-stone-500 mt-1">Gjennomsnitt 11.4k per dag</div>
                </div>
              </div>

              <div className="bg-[#111111] border border-stone-800/80 rounded-lg p-4 flex flex-col justify-between group hover:border-[#D4AF37]/30 transition-colors">
                <div className="flex justify-between items-start mb-4">
                  <div className="flex items-center gap-2 text-stone-400 text-xs font-medium uppercase tracking-wider">
                    <Activity size={14} />
                    <span>Konverteringer</span>
                  </div>
                  <span className="text-[10px] text-stone-500 font-medium bg-stone-800 px-1.5 py-0.5 rounded border border-stone-700">-0.2%</span>
                </div>
                <div>
                  <div className="text-3xl font-light text-white tracking-tight flex items-baseline gap-1">
                    3.8<span className="text-lg text-stone-500">%</span>
                  </div>
                  <div className="text-[10px] text-stone-500 mt-1">Totalt 488 salg</div>
                </div>
              </div>

              <div className="bg-[#141414] border border-[#D4AF37]/30 rounded-lg p-4 flex flex-col justify-between relative overflow-hidden shadow-[0_0_15px_rgba(212,175,55,0.05)]">
                <div className="absolute top-0 right-0 w-32 h-32 bg-[#D4AF37]/10 blur-3xl rounded-full -translate-y-1/2 translate-x-1/2 pointer-events-none"></div>
                <div className="flex justify-between items-start mb-4 relative z-10">
                  <div className="flex items-center gap-2 text-[#D4AF37] text-xs font-medium uppercase tracking-wider">
                    <Banknote size={14} />
                    <span>Inntekt</span>
                  </div>
                  <span className="text-[10px] text-green-400 font-medium bg-green-400/10 px-1.5 py-0.5 rounded border border-green-400/20">+15.3%</span>
                </div>
                <div className="relative z-10">
                  <div className="text-3xl font-medium text-white tracking-tight">245,000 <span className="text-lg font-light text-stone-400">NOK</span></div>
                  <div className="text-[10px] text-[#D4AF37]/70 mt-1">Estimerte utbetalinger denne måneden</div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-6">
              {/* Chart Placeholder Area */}
              <div className="col-span-2 bg-[#111111] border border-stone-800/80 rounded-lg p-5">
                <div className="flex items-center justify-between mb-6">
                  <h3 className="text-sm font-medium text-white">Ytelsesanalyse</h3>
                  <div className="flex gap-2">
                    <div className="flex items-center gap-1.5 text-[10px] text-stone-400">
                      <div className="w-2 h-2 rounded-full bg-[#D4AF37]"></div>
                      Inntekt
                    </div>
                    <div className="flex items-center gap-1.5 text-[10px] text-stone-400">
                      <div className="w-2 h-2 rounded-full bg-stone-600"></div>
                      Klikk
                    </div>
                  </div>
                </div>
                
                {/* Abstract Chart Representation */}
                <div className="h-64 flex items-end gap-2 pt-4 relative">
                  {/* Y-axis labels */}
                  <div className="absolute left-0 top-0 bottom-0 flex flex-col justify-between text-[10px] text-stone-600 font-mono pb-6">
                    <span>10k</span>
                    <span>7.5k</span>
                    <span>5k</span>
                    <span>2.5k</span>
                    <span>0</span>
                  </div>
                  
                  <div className="absolute left-8 right-0 top-0 bottom-6 border-b border-l border-stone-800/50">
                    <div className="absolute top-1/4 left-0 right-0 border-t border-stone-800/30 border-dashed"></div>
                    <div className="absolute top-2/4 left-0 right-0 border-t border-stone-800/30 border-dashed"></div>
                    <div className="absolute top-3/4 left-0 right-0 border-t border-stone-800/30 border-dashed"></div>
                    
                    {/* Bars */}
                    <div className="absolute left-0 right-0 bottom-0 h-full flex items-end justify-between px-4">
                      {[40, 35, 50, 45, 60, 55, 70, 65, 80, 75, 90, 85, 95, 80].map((h, i) => (
                        <div key={i} className="w-[4%] flex items-end gap-[1px] group relative">
                          <div className="w-full bg-stone-700/50 rounded-t-sm transition-all duration-300 group-hover:bg-stone-500" style={{ height: `${h * 0.7}%` }}></div>
                          <div className="w-full bg-[#D4AF37]/80 rounded-t-sm transition-all duration-300 group-hover:bg-[#D4AF37]" style={{ height: `${h}%` }}></div>
                          
                          {/* Tooltip on hover */}
                          <div className="absolute -top-10 left-1/2 -translate-x-1/2 bg-[#222] border border-stone-700 rounded px-2 py-1 text-[9px] text-white opacity-0 group-hover:opacity-100 whitespace-nowrap z-20 pointer-events-none">
                            {i + 1}. Nov: {(h * 120).toLocaleString()} NOK
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                  
                  {/* X-axis labels */}
                  <div className="absolute bottom-0 left-8 right-0 flex justify-between px-4 text-[10px] text-stone-600 font-mono">
                    <span>01</span>
                    <span>05</span>
                    <span>10</span>
                    <span>15</span>
                    <span>20</span>
                    <span>25</span>
                    <span>30</span>
                  </div>
                </div>
              </div>

              {/* Activity Feed */}
              <div className="col-span-1 bg-[#111111] border border-stone-800/80 rounded-lg p-5 flex flex-col">
                <div className="flex items-center justify-between mb-6 shrink-0">
                  <h3 className="text-sm font-medium text-white">Nylig Aktivitet</h3>
                  <button className="text-[10px] text-[#D4AF37] hover:text-white transition-colors">Se alle</button>
                </div>
                
                <div className="flex-1 overflow-y-auto pr-2 custom-scrollbar space-y-4">
                  {activities.map((act, i) => (
                    <div key={i} className="relative pl-4">
                      {/* Timeline dot & line */}
                      <div className="absolute left-0 top-1.5 w-1.5 h-1.5 rounded-full bg-[#D4AF37]/70 shadow-[0_0_5px_rgba(212,175,55,0.4)]"></div>
                      {i !== activities.length - 1 && (
                        <div className="absolute left-[2px] top-3 bottom-[-16px] w-[1px] bg-stone-800"></div>
                      )}
                      
                      <div className="text-[10px] text-stone-500 font-mono mb-0.5">{act.time}</div>
                      <div className="text-xs text-stone-300 leading-snug">{act.text}</div>
                      <div className="text-[10px] text-[#D4AF37] font-medium mt-1 inline-flex items-center gap-1 hover:text-white cursor-pointer transition-colors">
                        {act.value}
                        {act.value.includes("Vis") || act.value.includes("Last") ? <ArrowUpRight size={10} /> : null}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
            
            {/* AI Insights Bar */}
            <div className="bg-gradient-to-r from-[#141414] to-[#1A1810] border border-[#D4AF37]/20 rounded-lg p-4 flex items-center justify-between">
              <div className="flex items-center gap-4">
                <div className="w-10 h-10 rounded-full bg-[#D4AF37]/10 flex items-center justify-center border border-[#D4AF37]/30 text-[#D4AF37]">
                  <Brain size={18} />
                </div>
                <div>
                  <h4 className="text-sm font-medium text-white flex items-center gap-2">
                    AI Innsikt: 'Sommer Sol 2025' underpresterer i helgene
                    <span className="px-1.5 py-0.5 rounded text-[8px] uppercase tracking-widest bg-[#D4AF37]/20 text-[#D4AF37] border border-[#D4AF37]/30">Ny</span>
                  </h4>
                  <p className="text-xs text-stone-400 mt-0.5">Vår analysemodell foreslår å omfordele 15% av budsjettet til ukedager for å øke ROI med anslagsvis 4.2%.</p>
                </div>
              </div>
              <button className="px-4 py-2 bg-[#D4AF37] hover:bg-[#C4A030] text-black text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 shadow-[0_0_15px_rgba(212,175,55,0.3)]">
                Bruk anbefaling
              </button>
            </div>

          </div>
        </main>
      </div>

      {/* Global styles for custom scrollbar to match terminal vibe */}
      <style dangerouslySetInnerHTML={{__html: `
        .custom-scrollbar::-webkit-scrollbar {
          width: 4px;
          height: 4px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: transparent;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: #2a2a2a;
          border-radius: 4px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover {
          background: #3a3a3a;
        }
      `}} />
    </div>
  );
}
