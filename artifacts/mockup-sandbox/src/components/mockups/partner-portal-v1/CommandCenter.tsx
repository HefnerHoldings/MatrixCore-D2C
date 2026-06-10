import React from "react";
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
  Percent, 
  DollarSign, 
  Activity,
  ArrowUpRight,
  ArrowRight,
  Sparkles,
  Search,
  Bell,
  Settings,
  ChevronDown
} from "lucide-react";

export function CommandCenter() {
  return (
    <div className="min-h-screen bg-[#050505] text-stone-300 font-sans selection:bg-[#D4AF37]/30 selection:text-[#D4AF37]">
      {/* Top Navigation */}
      <nav className="sticky top-0 z-50 border-b border-stone-800 bg-[#0a0a0a]/80 backdrop-blur-md">
        <div className="px-6 flex h-16 items-center justify-between">
          <div className="flex items-center gap-8">
            <div className="flex items-center gap-3">
              <div className="h-8 w-8 rounded bg-gradient-to-br from-[#D4AF37] to-[#8A7325] flex items-center justify-center">
                <span className="text-black font-serif font-bold text-lg">V</span>
              </div>
              <div className="flex flex-col">
                <span className="text-white font-semibold leading-none tracking-tight">Ditt Selskap</span>
                <span className="text-[10px] text-[#D4AF37] font-medium tracking-widest uppercase leading-none mt-1">Ads Portal</span>
              </div>
            </div>
            
            <div className="hidden md:flex items-center gap-1 bg-stone-900/50 p-1 rounded-lg border border-stone-800">
              <NavItem icon={LayoutDashboard} label="Oversikt" active />
              <NavItem icon={Megaphone} label="Kampanjer" />
              <NavItem icon={PlusCircle} label="Ads Builder" />
              <NavItem icon={Link2} label="URL Builder" />
              <NavItem icon={FileBarChart} label="Rapporter" />
              <NavItem icon={Brain} label="AI Analyse" highlight />
            </div>
          </div>

          <div className="flex items-center gap-4">
            <div className="hidden lg:flex relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-stone-500" />
              <input 
                type="text" 
                placeholder="Søk i data..." 
                className="h-9 w-64 bg-stone-900 border border-stone-800 rounded-md pl-9 pr-3 text-sm text-white placeholder:text-stone-600 focus:outline-none focus:border-[#D4AF37]/50 focus:ring-1 focus:ring-[#D4AF37]/50 transition-all"
              />
            </div>
            
            <div className="flex items-center gap-2 border-l border-stone-800 pl-4">
              <button className="h-9 w-9 flex items-center justify-center rounded-md hover:bg-stone-900 text-stone-400 hover:text-white transition-colors relative">
                <Bell className="h-4 w-4" />
                <span className="absolute top-2 right-2 h-1.5 w-1.5 rounded-full bg-[#D4AF37]"></span>
              </button>
              <button className="h-9 w-9 flex items-center justify-center rounded-md hover:bg-stone-900 text-stone-400 hover:text-white transition-colors">
                <Settings className="h-4 w-4" />
              </button>
              <div className="h-9 flex items-center gap-2 pl-2 cursor-pointer hover:opacity-80 transition-opacity">
                <div className="h-8 w-8 rounded-full bg-stone-800 border border-stone-700 flex items-center justify-center text-white text-xs font-medium">
                  VM
                </div>
                <div className="hidden lg:flex flex-col">
                  <span className="text-sm font-medium text-white leading-none">Ditt Selskap Media AS</span>
                  <span className="text-xs text-stone-500 leading-none mt-1">Partner ID: #8492</span>
                </div>
                <ChevronDown className="h-4 w-4 text-stone-500 ml-1" />
              </div>
            </div>
          </div>
        </div>
      </nav>

      {/* Main Content */}
      <main className="p-6 max-w-[1600px] mx-auto space-y-6">
        
        {/* Header Section */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-white tracking-tight">Oversikt</h1>
            <p className="text-sm text-stone-400 mt-1">Ytelse for alle aktive kampanjer inneværende måned.</p>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex bg-stone-900 rounded-md border border-stone-800 p-0.5">
              <button className="px-3 py-1.5 text-xs font-medium bg-stone-800 text-white rounded shadow-sm">30 dager</button>
              <button className="px-3 py-1.5 text-xs font-medium text-stone-400 hover:text-white rounded">7 dager</button>
              <button className="px-3 py-1.5 text-xs font-medium text-stone-400 hover:text-white rounded">I dag</button>
            </div>
            <button className="h-9 px-4 bg-[#D4AF37] hover:bg-[#C4A030] text-black font-medium text-sm rounded-md transition-colors flex items-center gap-2 shadow-[0_0_15px_rgba(212,175,55,0.15)]">
              <FileBarChart className="h-4 w-4" />
              Last ned rapport
            </button>
          </div>
        </div>

        {/* KPIs */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
          <KpiCard 
            title="Aktivitet" 
            value="4" 
            subtitle="Aktive kampanjer"
            icon={Activity} 
            trend="+1 fra forrige md"
            trendUp={true}
          />
          <KpiCard 
            title="Visninger" 
            value="342 500" 
            subtitle="Totale eksponeringer"
            icon={Eye} 
            trend="+12.5%"
            trendUp={true}
          />
          <KpiCard 
            title="Klikk" 
            value="12 847" 
            subtitle="Trafikk generert"
            icon={MousePointerClick} 
            trend="+8.2%"
            trendUp={true}
          />
          <KpiCard 
            title="Konverteringsrate" 
            value="3.8%" 
            subtitle="Gjennomsnittlig CVR"
            icon={Percent} 
            trend="-0.4%"
            trendUp={false}
          />
          <KpiCard 
            title="Inntekt" 
            value="245 000 NOK" 
            subtitle="Estimerte provisjoner"
            icon={DollarSign} 
            trend="+18.4%"
            trendUp={true}
            highlight={true}
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Main Chart Area */}
          <div className="lg:col-span-2 space-y-6">
            <div className="bg-[#0a0a0a] border border-stone-800 rounded-xl p-5 relative overflow-hidden">
              <div className="absolute top-0 right-0 w-64 h-64 bg-[#D4AF37]/5 rounded-full blur-3xl -mr-20 -mt-20 pointer-events-none"></div>
              
              <div className="flex justify-between items-center mb-6 relative z-10">
                <div>
                  <h2 className="text-base font-semibold text-white">Ytelsestrend</h2>
                  <p className="text-xs text-stone-400">Klikk vs. Konverteringer per uke</p>
                </div>
                <button className="text-xs flex items-center gap-1 text-[#D4AF37] hover:text-white transition-colors">
                  Detaljert visning <ArrowUpRight className="h-3 w-3" />
                </button>
              </div>

              {/* Simulated Chart */}
              <div className="h-64 flex items-end gap-2 sm:gap-4 lg:gap-6 mt-4 relative z-10">
                <div className="absolute inset-0 flex flex-col justify-between pointer-events-none">
                  {[0, 1, 2, 3, 4].map(i => (
                    <div key={i} className="w-full h-px bg-stone-800/50"></div>
                  ))}
                </div>
                
                {/* Chart Bars */}
                {[
                  { click: 40, conv: 30 },
                  { click: 55, conv: 45 },
                  { click: 45, conv: 35 },
                  { click: 70, conv: 60 },
                  { click: 60, conv: 55 },
                  { click: 85, conv: 75 },
                  { click: 100, conv: 90 },
                ].map((data, i) => (
                  <div key={i} className="flex-1 flex flex-col justify-end items-center gap-1 group relative">
                    <div className="w-full flex justify-center items-end gap-1 px-1">
                      <div 
                        className="w-full max-w-[12px] bg-stone-700 rounded-t-sm transition-all duration-500 group-hover:bg-stone-500" 
                        style={{ height: `${data.click}%` }}
                      ></div>
                      <div 
                        className="w-full max-w-[12px] bg-gradient-to-t from-[#8A7325] to-[#D4AF37] rounded-t-sm transition-all duration-500 group-hover:shadow-[0_0_10px_rgba(212,175,55,0.4)]" 
                        style={{ height: `${data.conv}%` }}
                      ></div>
                    </div>
                    <span className="text-[10px] text-stone-500 mt-2">Uke {i + 1}</span>
                  </div>
                ))}
              </div>
              
              <div className="flex items-center justify-center gap-6 mt-6">
                <div className="flex items-center gap-2">
                  <div className="w-2 h-2 rounded-full bg-stone-700"></div>
                  <span className="text-xs text-stone-400">Klikk</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-2 h-2 rounded-full bg-[#D4AF37]"></div>
                  <span className="text-xs text-stone-400">Konverteringer</span>
                </div>
              </div>
            </div>

            {/* Campaign Table */}
            <div className="bg-[#0a0a0a] border border-stone-800 rounded-xl overflow-hidden">
              <div className="p-5 border-b border-stone-800 flex justify-between items-center">
                <h2 className="text-base font-semibold text-white">Topp Kampanjer</h2>
                <button className="text-xs text-stone-400 hover:text-white transition-colors">Se alle</button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="text-xs text-stone-500 bg-stone-900/30">
                    <tr>
                      <th className="px-5 py-3 font-medium">Kampanjenavn</th>
                      <th className="px-5 py-3 font-medium text-right">Visninger</th>
                      <th className="px-5 py-3 font-medium text-right">Klikk</th>
                      <th className="px-5 py-3 font-medium text-right">CVR</th>
                      <th className="px-5 py-3 font-medium text-right">Provisjon</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-800/50">
                    <tr className="hover:bg-stone-900/30 transition-colors">
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-2">
                          <div className="w-1.5 h-1.5 rounded-full bg-green-500"></div>
                          <span className="font-medium text-white">Sommer Sol 2025</span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#D4AF37]/10 text-[#D4AF37] border border-[#D4AF37]/20">Topp</span>
                        </div>
                      </td>
                      <td className="px-5 py-4 text-right text-stone-300">185 400</td>
                      <td className="px-5 py-4 text-right text-stone-300">8 230</td>
                      <td className="px-5 py-4 text-right text-emerald-400">4.2%</td>
                      <td className="px-5 py-4 text-right font-medium text-white">145 000 NOK</td>
                    </tr>
                    <tr className="hover:bg-stone-900/30 transition-colors">
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-2">
                          <div className="w-1.5 h-1.5 rounded-full bg-green-500"></div>
                          <span className="font-medium text-white">Vår Energi Bundle</span>
                        </div>
                      </td>
                      <td className="px-5 py-4 text-right text-stone-300">95 100</td>
                      <td className="px-5 py-4 text-right text-stone-300">3 150</td>
                      <td className="px-5 py-4 text-right text-stone-400">3.3%</td>
                      <td className="px-5 py-4 text-right font-medium text-white">62 500 NOK</td>
                    </tr>
                    <tr className="hover:bg-stone-900/30 transition-colors">
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-2">
                          <div className="w-1.5 h-1.5 rounded-full bg-yellow-500"></div>
                          <span className="font-medium text-white">Influencer Samarbeid Q2</span>
                        </div>
                      </td>
                      <td className="px-5 py-4 text-right text-stone-300">45 000</td>
                      <td className="px-5 py-4 text-right text-stone-300">1 100</td>
                      <td className="px-5 py-4 text-right text-stone-400">3.8%</td>
                      <td className="px-5 py-4 text-right font-medium text-white">25 000 NOK</td>
                    </tr>
                    <tr className="hover:bg-stone-900/30 transition-colors">
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-2">
                          <div className="w-1.5 h-1.5 rounded-full bg-stone-600"></div>
                          <span className="font-medium text-stone-400">Høstkampanje (Planlagt)</span>
                        </div>
                      </td>
                      <td className="px-5 py-4 text-right text-stone-500">-</td>
                      <td className="px-5 py-4 text-right text-stone-500">-</td>
                      <td className="px-5 py-4 text-right text-stone-500">-</td>
                      <td className="px-5 py-4 text-right font-medium text-stone-500">-</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Right Sidebar Area */}
          <div className="space-y-6">
            {/* AI Insights Card */}
            <div className="bg-gradient-to-b from-[#111] to-[#0a0a0a] border border-[#D4AF37]/20 rounded-xl p-5 relative overflow-hidden group">
              <div className="absolute top-0 right-0 p-4 opacity-10 group-hover:opacity-20 transition-opacity">
                <Brain className="h-24 w-24 text-[#D4AF37]" />
              </div>
              <div className="flex items-center gap-2 mb-4">
                <Sparkles className="h-4 w-4 text-[#D4AF37]" />
                <h2 className="text-sm font-semibold text-[#D4AF37]">AI Innsikt</h2>
              </div>
              <p className="text-sm text-stone-300 leading-relaxed relative z-10">
                Kampanjen <strong className="text-white">Sommer Sol 2025</strong> overpresterer på mobile flater. Vår AI anbefaler å øke budsjettallokeringen for mobil med 15% for å maksimere ROI de neste 7 dagene.
              </p>
              <button className="mt-4 text-xs font-medium bg-[#D4AF37]/10 text-[#D4AF37] hover:bg-[#D4AF37]/20 px-3 py-2 rounded transition-colors flex items-center gap-2 w-full justify-center">
                Se full analyse <ArrowRight className="h-3 w-3" />
              </button>
            </div>

            {/* Activity Feed */}
            <div className="bg-[#0a0a0a] border border-stone-800 rounded-xl p-5">
              <div className="flex justify-between items-center mb-6">
                <h2 className="text-base font-semibold text-white">Siste Aktivitet</h2>
              </div>
              
              <div className="space-y-0 relative before:absolute before:inset-0 before:ml-2.5 before:-translate-x-px md:before:mx-auto md:before:translate-x-0 before:h-full before:w-0.5 before:bg-gradient-to-b before:from-transparent before:via-stone-800 before:to-transparent hidden"></div>
              
              <div className="relative border-l border-stone-800 ml-3 pl-5 space-y-6">
                <ActivityItem 
                  title="Konvertering registrert" 
                  desc="Sommer Sol 2025 - 450 NOK" 
                  time="10 min siden"
                  type="conversion"
                />
                <ActivityItem 
                  title="Ny kampanje opprettet" 
                  desc="Høstkampanje ble konfigurert." 
                  time="2 timer siden"
                  type="system"
                />
                <ActivityItem 
                  title="AI Analyse fullført" 
                  desc="Ny innsikt tilgjengelig for Sommer Sol 2025." 
                  time="4 timer siden"
                  type="ai"
                />
                <ActivityItem 
                  title="Utbetaling behandlet" 
                  desc="Ukentlig utbetaling: 45 000 NOK." 
                  time="1 dag siden"
                  type="payment"
                />
                <ActivityItem 
                  title="Konvertering registrert" 
                  desc="Sommer Sol 2025 - 900 NOK" 
                  time="1 dag siden"
                  type="conversion"
                />
                <ActivityItem 
                  title="Milepæl nådd" 
                  desc="1000 nye visninger - Vår Energi." 
                  time="2 dager siden"
                  type="milestone"
                />
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

function NavItem({ icon: Icon, label, active, highlight }: { icon: any, label: string, active?: boolean, highlight?: boolean }) {
  return (
    <button className={`
      flex items-center gap-2 px-3 py-1.5 rounded-md text-sm font-medium transition-all
      ${active 
        ? 'bg-stone-800 text-white shadow-sm' 
        : highlight 
          ? 'text-[#D4AF37] hover:bg-[#D4AF37]/10' 
          : 'text-stone-400 hover:text-white hover:bg-stone-800/50'
      }
    `}>
      <Icon className="h-4 w-4" />
      {label}
    </button>
  );
}

function KpiCard({ title, value, subtitle, icon: Icon, trend, trendUp, highlight }: any) {
  return (
    <div className={`p-5 rounded-xl border ${highlight ? 'bg-gradient-to-br from-[#1a1505] to-[#0a0a0a] border-[#D4AF37]/30' : 'bg-[#0a0a0a] border-stone-800'}`}>
      <div className="flex justify-between items-start">
        <div className="space-y-1">
          <p className="text-xs font-medium text-stone-400">{title}</p>
          <p className={`text-2xl font-bold tracking-tight ${highlight ? 'text-[#D4AF37]' : 'text-white'}`}>{value}</p>
        </div>
        <div className={`p-2 rounded-lg ${highlight ? 'bg-[#D4AF37]/10 text-[#D4AF37]' : 'bg-stone-900 text-stone-400'}`}>
          <Icon className="h-4 w-4" />
        </div>
      </div>
      <div className="mt-4 flex items-center justify-between text-xs">
        <span className="text-stone-500">{subtitle}</span>
        <span className={`font-medium flex items-center gap-1 ${trendUp ? 'text-emerald-400' : 'text-red-400'}`}>
          {trendUp ? <TrendingUp className="h-3 w-3" /> : <TrendingUp className="h-3 w-3 rotate-180" />}
          {trend}
        </span>
      </div>
    </div>
  );
}

function ActivityItem({ title, desc, time, type }: { title: string, desc: string, time: string, type: 'conversion' | 'system' | 'ai' | 'payment' | 'milestone' }) {
  
  const getTypeStyles = () => {
    switch(type) {
      case 'conversion': return 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30';
      case 'ai': return 'bg-[#D4AF37]/20 text-[#D4AF37] border-[#D4AF37]/30';
      case 'payment': return 'bg-blue-500/20 text-blue-400 border-blue-500/30';
      case 'milestone': return 'bg-purple-500/20 text-purple-400 border-purple-500/30';
      default: return 'bg-stone-800 text-stone-400 border-stone-700';
    }
  };

  const getIcon = () => {
    switch(type) {
      case 'conversion': return <DollarSign className="h-3 w-3" />;
      case 'ai': return <Brain className="h-3 w-3" />;
      case 'payment': return <ArrowUpRight className="h-3 w-3" />;
      case 'milestone': return <Sparkles className="h-3 w-3" />;
      default: return <Settings className="h-3 w-3" />;
    }
  };

  return (
    <div className="relative">
      <div className={`absolute -left-[29px] top-0.5 h-5 w-5 rounded-full border flex items-center justify-center bg-[#0a0a0a] ${getTypeStyles()}`}>
        {getIcon()}
      </div>
      <div className="space-y-1">
        <div className="flex justify-between items-start gap-4">
          <h4 className="text-sm font-medium text-white leading-none">{title}</h4>
          <span className="text-[10px] text-stone-500 whitespace-nowrap">{time}</span>
        </div>
        <p className="text-xs text-stone-400">{desc}</p>
      </div>
    </div>
  );
}
