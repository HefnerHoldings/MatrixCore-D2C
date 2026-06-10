import React, { useState } from "react";
import {
  LayoutDashboard,
  Megaphone,
  PlusCircle,
  Link2,
  FileBarChart,
  Brain,
  TrendingUp,
  MousePointerClick,
  Eye,
  Target,
  DollarSign,
  Activity,
  ChevronRight,
  Menu,
  Bell,
  Search,
  LogOut,
  Sparkles
} from "lucide-react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  AreaChart,
  Area
} from "recharts";

const chartData = [
  { name: "1. Mai", views: 4000, clicks: 240, revenue: 3200 },
  { name: "5. Mai", views: 3000, clicks: 139, revenue: 2100 },
  { name: "10. Mai", views: 2000, clicks: 980, revenue: 15000 },
  { name: "15. Mai", views: 2780, clicks: 390, revenue: 4500 },
  { name: "20. Mai", views: 1890, clicks: 480, revenue: 6000 },
  { name: "25. Mai", views: 2390, clicks: 380, revenue: 5200 },
  { name: "30. Mai", views: 3490, clicks: 430, revenue: 7000 },
];

const activityFeed = [
  { id: 1, title: "Ny konvertering", desc: "Salg via 'Sommer Sol 2025'", time: "10 minutter siden", amount: "+849 NOK" },
  { id: 2, title: "AI Analyse Klar", desc: "Ny innsikt for helgekampanjen", time: "1 time siden", amount: "" },
  { id: 3, title: "Ny konvertering", desc: "Salg via 'Influencer Promo'", time: "3 timer siden", amount: "+1299 NOK" },
  { id: 4, title: "Mål oppnådd", desc: "Passerte 10,000 klikk denne måneden", time: "I går", amount: "" },
  { id: 5, title: "Ny kampanje", desc: "'Høstglød' ble publisert", time: "2 dager siden", amount: "" },
];

export function GlassMorphism() {
  const [activeNav, setActiveNav] = useState("oversikt");

  const navItems = [
    { id: "oversikt", label: "Oversikt", icon: LayoutDashboard },
    { id: "kampanjer", label: "Kampanjer", icon: Megaphone },
    { id: "ads-builder", label: "Ads Builder", icon: PlusCircle },
    { id: "url-builder", label: "URL Builder", icon: Link2 },
    { id: "rapporter", label: "Rapporter", icon: FileBarChart },
    { id: "ai-analyse", label: "AI Analyse", icon: Brain },
  ];

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-stone-200 font-sans selection:bg-amber-500/30 overflow-hidden relative">
      {/* Background Orbs */}
      <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] rounded-full bg-amber-600/10 blur-[120px] pointer-events-none" />
      <div className="absolute bottom-[-10%] right-[-5%] w-[50%] h-[50%] rounded-full bg-orange-700/10 blur-[150px] pointer-events-none" />
      <div className="absolute top-[30%] left-[60%] w-[20%] h-[20%] rounded-full bg-amber-500/5 blur-[100px] pointer-events-none" />

      <div className="flex h-screen p-4 md:p-6 gap-6 relative z-10">
        
        {/* Floating Sidebar */}
        <aside className="hidden lg:flex flex-col w-64 rounded-3xl bg-white/5 backdrop-blur-xl border border-white/10 shadow-[0_8px_32px_0_rgba(0,0,0,0.3)] overflow-hidden">
          <div className="p-6 pb-2">
            <div className="flex items-center gap-3 mb-8">
              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-amber-400 to-orange-600 flex items-center justify-center shadow-lg shadow-amber-500/20">
                <span className="text-black font-bold text-lg">V</span>
              </div>
              <div>
                <h1 className="text-white font-semibold text-lg tracking-wide leading-tight">Ditt Selskap</h1>
                <p className="text-amber-500/80 text-xs font-medium tracking-widest uppercase">ADS PORTAL</p>
              </div>
            </div>
            <div className="px-1 mb-6">
              <p className="text-xs text-white/40 uppercase tracking-widest font-semibold mb-3">Partner</p>
              <div className="flex items-center gap-3 bg-white/5 p-3 rounded-xl border border-white/5">
                <div className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center border border-white/10 text-white font-medium">
                  VP
                </div>
                <div className="overflow-hidden">
                  <p className="text-sm text-white font-medium truncate">Ditt Selskap Media AS</p>
                  <div className="flex items-center gap-2 mt-0.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    <p className="text-xs text-white/50 truncate">4 Aktive kampanjer</p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <nav className="flex-1 px-4 space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveNav(item.id)}
                  className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all duration-300 ${
                    isActive
                      ? "bg-white/10 text-white shadow-[inset_0_1px_1px_rgba(255,255,255,0.1)] border border-white/10"
                      : "text-white/60 hover:text-white hover:bg-white/5"
                  }`}
                >
                  <Icon size={18} className={isActive ? "text-amber-400" : ""} />
                  <span className="font-medium text-sm">{item.label}</span>
                  {item.id === "ai-analyse" && (
                    <span className="ml-auto flex h-5 w-5 items-center justify-center rounded-full bg-amber-500/20 text-[10px] text-amber-400 border border-amber-500/30">
                      <Sparkles size={10} />
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
          
          <div className="p-4 mt-auto">
            <button className="w-full flex items-center gap-3 px-4 py-3 rounded-xl text-white/60 hover:text-white hover:bg-white/5 transition-all duration-300">
              <LogOut size={18} />
              <span className="font-medium text-sm">Logg ut</span>
            </button>
          </div>
        </aside>

        {/* Main Content Area */}
        <main className="flex-1 flex flex-col min-w-0 h-full">
          {/* Top Header */}
          <header className="flex items-center justify-between mb-6 px-2">
            <div className="flex items-center gap-4">
              <button className="lg:hidden w-10 h-10 flex items-center justify-center rounded-xl bg-white/5 backdrop-blur-md border border-white/10 text-white">
                <Menu size={20} />
              </button>
              <div>
                <h2 className="text-2xl font-bold text-white tracking-tight">Oversikt</h2>
                <p className="text-sm text-white/50">Velkommen tilbake. Her er din ytelse for denne måneden.</p>
              </div>
            </div>
            
            <div className="flex items-center gap-4">
              <div className="relative hidden md:block">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-white/40" size={16} />
                <input 
                  type="text" 
                  placeholder="Søk i kampanjer..." 
                  className="bg-white/5 border border-white/10 rounded-full pl-10 pr-4 py-2 text-sm text-white placeholder:text-white/30 focus:outline-none focus:border-amber-500/50 focus:bg-white/10 transition-all w-64"
                />
              </div>
              <button className="relative w-10 h-10 flex items-center justify-center rounded-full bg-white/5 backdrop-blur-md border border-white/10 text-white hover:bg-white/10 transition-all">
                <Bell size={18} />
                <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-amber-500 shadow-[0_0_8px_rgba(245,158,11,0.8)]" />
              </button>
            </div>
          </header>

          {/* Scrollable Content */}
          <div className="flex-1 overflow-y-auto pr-2 pb-10 space-y-6">
            
            {/* KPI Cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-5 rounded-3xl bg-white/5 backdrop-blur-xl border border-white/10 shadow-[0_8px_32px_0_rgba(0,0,0,0.2)] relative overflow-hidden group">
                <div className="absolute inset-0 bg-gradient-to-br from-amber-500/5 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
                <div className="flex justify-between items-start mb-4 relative z-10">
                  <div className="p-2 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-400">
                    <MousePointerClick size={20} />
                  </div>
                  <span className="text-xs font-medium text-emerald-400 bg-emerald-400/10 px-2 py-1 rounded-full border border-emerald-400/20 flex items-center gap-1">
                    <TrendingUp size={10} /> +12.5%
                  </span>
                </div>
                <div className="relative z-10">
                  <p className="text-sm font-medium text-white/50 mb-1">Totale Klikk</p>
                  <h3 className="text-3xl font-bold text-white tracking-tight">12,847</h3>
                </div>
              </div>

              <div className="p-5 rounded-3xl bg-white/5 backdrop-blur-xl border border-white/10 shadow-[0_8px_32px_0_rgba(0,0,0,0.2)] relative overflow-hidden group">
                <div className="absolute inset-0 bg-gradient-to-br from-amber-500/5 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
                <div className="flex justify-between items-start mb-4 relative z-10">
                  <div className="p-2 rounded-xl bg-purple-500/10 border border-purple-500/20 text-purple-400">
                    <Eye size={20} />
                  </div>
                  <span className="text-xs font-medium text-emerald-400 bg-emerald-400/10 px-2 py-1 rounded-full border border-emerald-400/20 flex items-center gap-1">
                    <TrendingUp size={10} /> +8.2%
                  </span>
                </div>
                <div className="relative z-10">
                  <p className="text-sm font-medium text-white/50 mb-1">Visninger</p>
                  <h3 className="text-3xl font-bold text-white tracking-tight">342,500</h3>
                </div>
              </div>

              <div className="p-5 rounded-3xl bg-white/5 backdrop-blur-xl border border-white/10 shadow-[0_8px_32px_0_rgba(0,0,0,0.2)] relative overflow-hidden group">
                <div className="absolute inset-0 bg-gradient-to-br from-amber-500/5 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
                <div className="flex justify-between items-start mb-4 relative z-10">
                  <div className="p-2 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400">
                    <Target size={20} />
                  </div>
                  <span className="text-xs font-medium text-amber-400 bg-amber-400/10 px-2 py-1 rounded-full border border-amber-400/20 flex items-center gap-1">
                    <Activity size={10} /> Stabil
                  </span>
                </div>
                <div className="relative z-10">
                  <p className="text-sm font-medium text-white/50 mb-1">Konverteringsrate</p>
                  <h3 className="text-3xl font-bold text-white tracking-tight">3.8%</h3>
                </div>
              </div>

              <div className="p-5 rounded-3xl bg-white/5 backdrop-blur-xl border border-white/10 shadow-[0_8px_32px_0_rgba(0,0,0,0.2)] relative overflow-hidden group">
                <div className="absolute inset-0 bg-gradient-to-br from-amber-500/10 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
                <div className="flex justify-between items-start mb-4 relative z-10">
                  <div className="p-2 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400">
                    <DollarSign size={20} />
                  </div>
                  <span className="text-xs font-medium text-emerald-400 bg-emerald-400/10 px-2 py-1 rounded-full border border-emerald-400/20 flex items-center gap-1">
                    <TrendingUp size={10} /> +24.1%
                  </span>
                </div>
                <div className="relative z-10">
                  <p className="text-sm font-medium text-white/50 mb-1">Inntekt (NOK)</p>
                  <h3 className="text-3xl font-bold text-white tracking-tight">245,000</h3>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              
              {/* Chart Section */}
              <div className="lg:col-span-2 p-6 rounded-3xl bg-white/5 backdrop-blur-xl border border-white/10 shadow-[0_8px_32px_0_rgba(0,0,0,0.2)]">
                <div className="flex items-center justify-between mb-8">
                  <div>
                    <h3 className="text-lg font-semibold text-white">Ytelse over tid</h3>
                    <p className="text-sm text-white/50">Inntekt vs Klikk denne måneden</p>
                  </div>
                  <select className="bg-white/5 border border-white/10 text-white text-sm rounded-lg px-3 py-1.5 focus:outline-none appearance-none">
                    <option>Siste 30 dager</option>
                    <option>Siste 7 dager</option>
                    <option>I år</option>
                  </select>
                </div>
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={chartData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                      <defs>
                        <linearGradient id="colorRevenue" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.3} />
                          <stop offset="95%" stopColor="#f59e0b" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#ffffff10" vertical={false} />
                      <XAxis dataKey="name" stroke="#ffffff40" fontSize={12} tickLine={false} axisLine={false} />
                      <YAxis stroke="#ffffff40" fontSize={12} tickLine={false} axisLine={false} tickFormatter={(val) => `kr ${val}`} />
                      <Tooltip 
                        contentStyle={{ backgroundColor: 'rgba(20, 20, 20, 0.8)', backdropFilter: 'blur(10px)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '12px', color: '#fff' }}
                        itemStyle={{ color: '#fff' }}
                      />
                      <Area type="monotone" dataKey="revenue" stroke="#f59e0b" strokeWidth={3} fillOpacity={1} fill="url(#colorRevenue)" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Right Column */}
              <div className="space-y-6">
                
                {/* Top Campaign */}
                <div className="p-6 rounded-3xl bg-gradient-to-br from-amber-500/10 to-orange-600/5 backdrop-blur-xl border border-amber-500/20 shadow-[0_8px_32px_0_rgba(0,0,0,0.2)] relative overflow-hidden">
                  <div className="absolute top-0 right-0 w-32 h-32 bg-amber-500/20 blur-[50px] rounded-full pointer-events-none" />
                  <div className="flex items-center gap-2 mb-4 relative z-10">
                    <Sparkles size={16} className="text-amber-400" />
                    <h3 className="text-sm font-semibold text-amber-400 uppercase tracking-wider">Topp Kampanje</h3>
                  </div>
                  <h4 className="text-2xl font-bold text-white mb-2 relative z-10">Sommer Sol 2025</h4>
                  <p className="text-sm text-white/60 mb-6 relative z-10">Denne kampanjen driver 42% av din totale inntekt denne måneden.</p>
                  
                  <div className="space-y-3 relative z-10">
                    <div className="flex justify-between items-end">
                      <div>
                        <p className="text-xs text-white/50 mb-1">Konverteringsrate</p>
                        <p className="text-lg font-semibold text-white">5.2%</p>
                      </div>
                      <div className="h-8 w-16 bg-white/5 rounded flex items-end justify-between px-1 pb-1">
                        <div className="w-2 bg-amber-500/40 h-[40%] rounded-sm" />
                        <div className="w-2 bg-amber-500/60 h-[70%] rounded-sm" />
                        <div className="w-2 bg-amber-400 h-[90%] rounded-sm shadow-[0_0_8px_rgba(251,191,36,0.5)]" />
                      </div>
                    </div>
                    <button className="w-full py-2.5 bg-amber-500 hover:bg-amber-400 text-black font-medium text-sm rounded-xl transition-colors mt-2 shadow-[0_0_15px_rgba(245,158,11,0.3)]">
                      Se detaljer
                    </button>
                  </div>
                </div>

                {/* Activity Feed */}
                <div className="p-6 rounded-3xl bg-white/5 backdrop-blur-xl border border-white/10 shadow-[0_8px_32px_0_rgba(0,0,0,0.2)]">
                  <div className="flex justify-between items-center mb-6">
                    <h3 className="text-lg font-semibold text-white">Siste aktivitet</h3>
                    <button className="text-xs text-amber-400 hover:text-amber-300">Se alle</button>
                  </div>
                  <div className="space-y-5">
                    {activityFeed.map((item, index) => (
                      <div key={item.id} className="relative flex gap-4">
                        {index !== activityFeed.length - 1 && (
                          <div className="absolute left-[11px] top-6 bottom-[-20px] w-px bg-white/10" />
                        )}
                        <div className="relative z-10 w-6 h-6 rounded-full bg-white/10 border border-white/20 flex-shrink-0 flex items-center justify-center mt-0.5">
                          <div className="w-2 h-2 rounded-full bg-amber-400" />
                        </div>
                        <div className="flex-1">
                          <div className="flex justify-between items-start">
                            <p className="text-sm font-medium text-white">{item.title}</p>
                            {item.amount && <span className="text-xs font-semibold text-emerald-400 bg-emerald-400/10 px-1.5 py-0.5 rounded">{item.amount}</span>}
                          </div>
                          <p className="text-xs text-white/50 mt-0.5">{item.desc}</p>
                          <p className="text-[10px] text-white/30 mt-1 uppercase tracking-wider">{item.time}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

              </div>
            </div>
            
          </div>
        </main>
      </div>
    </div>
  );
}
