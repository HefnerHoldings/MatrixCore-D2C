import { useState, useMemo, Fragment } from "react";
import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import {
  Monitor,
  Globe,
  Cpu,
  Wifi,
  MapPin,
  Fingerprint,
  ChevronDown,
  ChevronUp,
  Eye,
  Smartphone,
  Tablet,
  Shield,
  ShieldAlert,
  BarChart3,
  Signal,
  Search,
} from "lucide-react";
import { PaginationControls } from "@/components/ui/pagination-controls";
import { Input } from "@/components/ui/input";
import { apiRequest } from "@/lib/admin-utils";
import { FullScreenHeader } from "@/components/admin/shared/FullScreenHeader";

import { useTranslation } from "react-i18next";
interface VisitorProfile {
  id: string;
  visitorId: string;
  deviceType: string | null;
  screenResolution: string | null;
  viewportSize: string | null;
  pixelRatio: number | null;
  colorDepth: number | null;
  touchSupport: boolean | null;
  gpu: string | null;
  browserName: string | null;
  browserVersion: string | null;
  osName: string | null;
  osVersion: string | null;
  platform: string | null;
  language: string | null;
  timezone: string | null;
  cookiesEnabled: boolean | null;
  doNotTrack: boolean | null;
  plugins: string | null;
  adBlocker: boolean | null;
  connectionType: string | null;
  downlink: number | null;
  rtt: number | null;
  cpuCores: number | null;
  deviceMemory: number | null;
  ipAddress: string | null;
  city: string | null;
  region: string | null;
  country: string | null;
  ipTimezone: string | null;
  latitude: number | null;
  longitude: number | null;
  isp: string | null;
  userAgent: string | null;
  vpnSuspected: boolean | null;
  vpnReason: string | null;
  visitCount: number | null;
  deviceBrand: string | null;
  deviceModel: string | null;
  lastSeenAt: string | null;
  createdAt: string;
}

const PAGE_SIZE = 20;

function getDeviceIcon(deviceType: string | null) {
  if (!deviceType) return Monitor;
  const dt = deviceType.toLowerCase();
  if (dt.includes("mobile") || dt.includes("phone")) return Smartphone;
  if (dt.includes("tablet")) return Tablet;
  return Monitor;
}

function formatDate(dateStr: string | null) {
  if (!dateStr) return "—";
  return new Date(dateStr).toLocaleString("nb-NO", {
    day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit",
  });
}

function truncateId(id: string) {
  if (id.length <= 12) return id;
  return id.slice(0, 6) + "…" + id.slice(-4);
}

function DetailField({ label, value }: { label: string; value: string | number | boolean | null | undefined }) {
  let display = "—";
  if (value === true) display = "Ja";
  else if (value === false) display = "Nei";
  else if (value !== null && value !== undefined && value !== "") display = String(value);

  return (
    <div>
      <span className="text-stone-500 text-[10px] uppercase tracking-wider block mb-0.5">{label}</span>
      <span className="text-stone-800 text-xs break-all">{display}</span>
    </div>
  );
}

function DistributionBar({ items, total }: { items: { label: string; count: number; color: string }[]; total: number }) {
  return (
    <div className="space-y-1.5">
      {items.filter(i => i.count > 0).slice(0, 6).map(item => {
        const pct = total > 0 ? Math.round((item.count / total) * 100) : 0;
        return (
          <div key={item.label} className="flex items-center gap-2">
            <span className="text-xs text-stone-600 w-24 truncate" title={item.label}>{item.label}</span>
            <div className="flex-1 h-2.5 bg-stone-100 overflow-hidden">
              <div className={`h-full ${item.color}`} style={{ width: `${pct}%` }} />
            </div>
            <span className="text-[10px] text-stone-500 tabular-nums w-12 text-right">{item.count} ({pct}%)</span>
          </div>
        );
      })}
    </div>
  );
}

function VisitorDetailPanel({ visitor }: { visitor: VisitorProfile }) {
  const sections = [
    {
      title: "Enhet & Skjerm", icon: Monitor,
      fields: [
        { label: "Enhetstype", value: visitor.deviceType },
        { label: "Merke", value: visitor.deviceBrand },
        { label: "Modell", value: visitor.deviceModel },
        { label: "Skjerm", value: visitor.screenResolution },
        { label: "Viewport", value: visitor.viewportSize },
        { label: "Pikselforhold", value: visitor.pixelRatio },
        { label: "Fargedybde", value: visitor.colorDepth },
        { label: "Touch", value: visitor.touchSupport },
        { label: "GPU", value: visitor.gpu },
      ],
    },
    {
      title: "Nettleser & System", icon: Globe,
      fields: [
        { label: "Nettleser", value: visitor.browserName },
        { label: "Versjon", value: visitor.browserVersion },
        { label: "OS", value: visitor.osName },
        { label: "OS-versjon", value: visitor.osVersion },
        { label: "Plattform", value: visitor.platform },
        { label: t("visitorsTab:spraak"), value: visitor.language },
        { label: "Tidssone", value: visitor.timezone },
        { label: "Cookies", value: visitor.cookiesEnabled },
        { label: "DNT", value: visitor.doNotTrack },
        { label: "Plugins", value: visitor.plugins },
        { label: "Annonseblokkerer", value: visitor.adBlocker },
      ],
    },
    {
      title: "Tilkobling & Maskinvare", icon: Cpu,
      fields: [
        { label: "Tilkobling", value: visitor.connectionType },
        { label: "Hastighet", value: visitor.downlink ? `${visitor.downlink} Mbps` : null },
        { label: "RTT", value: visitor.rtt ? `${visitor.rtt} ms` : null },
        { label: "CPU-kjerner", value: visitor.cpuCores },
        { label: "Minne", value: visitor.deviceMemory ? `${visitor.deviceMemory} GB` : null },
      ],
    },
    {
      title: "IP & Lokasjon", icon: MapPin,
      fields: [
        { label: "IP", value: visitor.ipAddress },
        { label: "By", value: visitor.city },
        { label: "Region", value: visitor.region },
        { label: "Land", value: visitor.country },
        { label: "Tidssone", value: visitor.ipTimezone },
        { label: "Koordinater", value: visitor.latitude && visitor.longitude ? `${visitor.latitude}, ${visitor.longitude}` : null },
        { label: "ISP", value: visitor.isp },
        { label: "VPN mistenkt", value: visitor.vpnSuspected },
        { label: t("visitorsTab:vPNAarsak"), value: visitor.vpnReason },
      ],
    },
  ];

  return (
    <motion.div
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: "auto" }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ duration: 0.2 }}
      className="overflow-hidden"
    >
      <div className="px-5 pb-4 pl-9 border-t border-stone-100">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3">
          {sections.map(section => {
            const Icon = section.icon;
            return (
              <div key={section.title} className="border border-stone-200 p-3">
                <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider mb-2 flex items-center gap-1">
                  <Icon size={10} /> {section.title}
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {section.fields.map(f => (
                    <DetailField key={f.label} label={f.label} value={f.value} />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
        {visitor.userAgent && (
          <div className="border border-stone-200 p-3 mt-3">
            <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider mb-1.5 flex items-center gap-1">
              <Shield size={10} /> Brukeragent
            </p>
            <p className="text-[10px] text-stone-600 font-mono break-all bg-stone-50 p-2">{visitor.userAgent}</p>
          </div>
        )}
      </div>
    </motion.div>
  );
}

interface VisitorsTabProps {
  initialSearch?: string;
  onBack?: () => void;
}

export function VisitorsTab({ initialSearch, onBack }: VisitorsTabProps = {}) {
  const [currentPage, setCurrentPage] = useState(1);
  const [expandedVisitorId, setExpandedVisitorId] = useState<string | null>(null);
  const [showDistributions, setShowDistributions] = useState(true);
  const [searchFilter, setSearchFilter] = useState(initialSearch || "");

  const { data, isLoading, error } = useQuery<{ visitors: VisitorProfile[]; total: number }>({
    queryKey: ["admin-visitor-profiles", currentPage, searchFilter],
    queryFn: async () => {
      const offset = (currentPage - 1) * PAGE_SIZE;
      const searchParam = searchFilter ? `&search=${encodeURIComponent(searchFilter)}` : "";
      return apiRequest<{ visitors: VisitorProfile[]; total: number }>(`/api/admin/visitor-profiles?limit=${PAGE_SIZE}&offset=${offset}${searchParam}`);
    },
  });

  const { data: adBlockerStats } = useQuery<{ total: number; withAdBlocker: number; percentage: number }>({
    queryKey: ["admin-adblocker-stats"],
    queryFn: () => apiRequest("/api/admin/adblocker-stats"),
  });

  const { data: vpnStats } = useQuery<{ total: number; vpnSuspected: number; percentage: number }>({
    queryKey: ["admin-vpn-stats"],
    queryFn: () => apiRequest("/api/admin/vpn-stats"),
  });

  if (error) {
    return <p className="text-sm text-stone-500 text-center py-4">Kunne ikke laste data</p>;
  }

  const visitors = data?.visitors ?? [];
  const total = data?.total ?? 0;

  const distributions = useMemo(() => {
    const deviceCounts: Record<string, number> = {};
    const browserCounts: Record<string, number> = {};
    const osCounts: Record<string, number> = {};
    const countryCounts: Record<string, number> = {};
    const connectionCounts: Record<string, number> = {};
    let mobileCount = 0, desktopCount = 0, tabletCount = 0;

    visitors.forEach(v => {
      const dt = v.deviceType?.toLowerCase() || "";
      if (dt.includes("mobile")) mobileCount++;
      else if (dt.includes("tablet")) tabletCount++;
      else desktopCount++;

      const device = v.deviceType || "Ukjent";
      deviceCounts[device] = (deviceCounts[device] || 0) + 1;

      const browser = v.browserName || "Ukjent";
      browserCounts[browser] = (browserCounts[browser] || 0) + 1;

      const os = v.osName || "Ukjent";
      osCounts[os] = (osCounts[os] || 0) + 1;

      const country = v.country || "Ukjent";
      countryCounts[country] = (countryCounts[country] || 0) + 1;

      const conn = v.connectionType || "Ukjent";
      connectionCounts[conn] = (connectionCounts[conn] || 0) + 1;
    });

    const sortEntries = (counts: Record<string, number>) =>
      Object.entries(counts).sort(([, a], [, b]) => b - a).map(([label, count]) => ({ label, count, color: "bg-stone-400" }));

    return {
      mobileCount, desktopCount, tabletCount,
      browsers: sortEntries(browserCounts).map((item, i) => ({ ...item, color: ["bg-stone-700", "bg-stone-500", "bg-[#D4AF37]", "bg-stone-400", "bg-stone-300", "bg-stone-200"][i] || "bg-stone-400" })),
      os: sortEntries(osCounts).map((item, i) => ({ ...item, color: ["bg-stone-700", "bg-stone-500", "bg-[#D4AF37]", "bg-stone-400", "bg-stone-300", "bg-stone-200"][i] || "bg-stone-400" })),
      countries: sortEntries(countryCounts).map((item, i) => ({ ...item, color: ["bg-stone-700", "bg-stone-500", "bg-[#D4AF37]", "bg-stone-400", "bg-stone-300", "bg-stone-200"][i] || "bg-stone-400" })),
      connections: sortEntries(connectionCounts).map((item, i) => ({ ...item, color: ["bg-stone-700", "bg-stone-500", "bg-[#D4AF37]", "bg-stone-400", "bg-stone-300", "bg-stone-200"][i] || "bg-stone-400" })),
    };
  }, [visitors]);

  return (
    <div data-testid="panel-visitors-tab">
      {onBack && (
        <FullScreenHeader
          title={t("visitorsTab:besoekerprofiler")}
          icon={<Fingerprint size={16} />}
          onBack={onBack}
        />
      )}
      <div className="mb-6">
        <h2 className="text-2xl font-bold text-stone-900">{t("visitorsTab:besoekerprofiler")}</h2>
        <p className="text-stone-500 text-sm mt-1">{t("visitorsTab:38DatapunkterPerBesoekendeFingeravtrykk")}</p>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-px border border-stone-200 bg-stone-200 mb-6" data-testid="visitor-kpis">
        <div className="px-4 py-3 bg-white">
          <div className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1"><Fingerprint size={10} /> Totalt</div>
          <p className="text-xl font-bold text-stone-900 mt-0.5" data-testid="text-visitors-total">{total.toLocaleString("nb-NO")}</p>
        </div>
        <div className="px-4 py-3 bg-white">
          <div className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1"><Smartphone size={10} /> Mobil</div>
          <p className="text-xl font-bold text-stone-900 mt-0.5" data-testid="text-visitors-mobile">{distributions.mobileCount}</p>
        </div>
        <div className="px-4 py-3 bg-white">
          <div className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1"><Monitor size={10} /> Desktop</div>
          <p className="text-xl font-bold text-stone-900 mt-0.5" data-testid="text-visitors-desktop">{distributions.desktopCount}</p>
        </div>
        <div className="px-4 py-3 bg-white">
          <div className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1"><Tablet size={10} /> Tablet</div>
          <p className="text-xl font-bold text-stone-900 mt-0.5" data-testid="text-visitors-tablet">{distributions.tabletCount}</p>
        </div>
        <div className="px-4 py-3 bg-white">
          <div className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1"><ShieldAlert size={10} /> Annonseblokkerer</div>
          <p className={`text-xl font-bold mt-0.5 ${(adBlockerStats?.percentage ?? 0) > 30 ? "text-stone-500" : "text-stone-900"}`} data-testid="text-visitors-adblocker">
            {adBlockerStats?.percentage ?? 0}%
          </p>
          <p className="text-[10px] text-stone-400 mt-0.5">{adBlockerStats?.withAdBlocker ?? 0} av {adBlockerStats?.total ?? 0}</p>
        </div>
        <div className="px-4 py-3 bg-white">
          <div className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1"><Wifi size={10} /> VPN mistenkt</div>
          <p className={`text-xl font-bold mt-0.5 ${(vpnStats?.vpnSuspected ?? 0) > 0 ? "text-stone-500" : "text-stone-900"}`} data-testid="text-visitors-vpn">
            {vpnStats?.vpnSuspected ?? 0}
          </p>
          <p className="text-[10px] text-stone-400 mt-0.5">{vpnStats?.percentage ?? 0}% {t("visitorsTab:avBesoekende")}</p>
        </div>
      </div>

      <div className="border border-stone-200 bg-white mb-6">
        <button
          className="w-full flex items-center justify-between px-5 py-3 border-b border-stone-200 hover:bg-stone-50 transition-colors"
          onClick={() => setShowDistributions(!showDistributions)}
          data-testid="button-toggle-distributions"
        >
          <h3 className="text-sm font-medium text-stone-800 flex items-center gap-2">
            <BarChart3 size={15} className="text-stone-500" />
            Enhets- og nettleserfordeling
          </h3>
          {showDistributions ? <ChevronUp size={15} className="text-stone-500" /> : <ChevronDown size={15} className="text-stone-500" />}
        </button>

        {showDistributions && (
          <div className="p-5 grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
            <div>
              <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider mb-3">Nettlesere</p>
              <DistributionBar items={distributions.browsers} total={visitors.length} />
            </div>
            <div>
              <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider mb-3">Operativsystem</p>
              <DistributionBar items={distributions.os} total={visitors.length} />
            </div>
            <div>
              <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider mb-3">Land</p>
              <DistributionBar items={distributions.countries} total={visitors.length} />
            </div>
            <div>
              <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider mb-3">Tilkobling</p>
              <DistributionBar items={distributions.connections} total={visitors.length} />
            </div>
          </div>
        )}
      </div>

      <div className="border border-stone-200 bg-white" data-testid="panel-visitors-table">
        <div className="flex items-center gap-3 px-5 py-3 border-b border-stone-200">
          <div className="relative flex-1 max-w-xs">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-500" />
            <Input
              placeholder={t("visitorsTab:soekPaaIpByNettleser")}
              value={searchFilter}
              onChange={(e) => { setSearchFilter(e.target.value); setCurrentPage(1); }}
              className="pl-9 rounded-none border-stone-200"
              data-testid="input-search-visitors"
            />
          </div>
        </div>
        {isLoading ? (
          <div className="flex items-center justify-center py-12">
            <div className="animate-spin w-6 h-6 border-2 border-stone-400 border-t-transparent rounded-full" />
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-stone-200 bg-stone-50">
                    <th className="text-left py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">{t("visitorsTab:besoekerId")}</th>
                    <th className="text-left py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Enhet</th>
                    <th className="text-left py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">OS</th>
                    <th className="text-left py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Nettleser</th>
                    <th className="text-left py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Lokasjon</th>
                    <th className="text-left py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Tilkobling</th>
                    <th className="text-center py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Privatliv</th>
                    <th className="text-right py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">{t("visitorsTab:besoek")}</th>
                    <th className="text-right py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Sist sett</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {visitors.map((visitor) => {
                    const DeviceIcon = getDeviceIcon(visitor.deviceType);
                    const isExpanded = expandedVisitorId === visitor.visitorId;
                    return (
                      <Fragment key={visitor.visitorId}>
                        <tr
                          className={`cursor-pointer hover:bg-stone-50 transition-colors ${isExpanded ? "bg-stone-50" : ""}`}
                          onClick={() => setExpandedVisitorId(isExpanded ? null : visitor.visitorId)}
                          data-testid={`row-visitor-${visitor.visitorId}`}
                        >
                          <td className="py-2.5 px-4 font-mono text-xs text-stone-700 whitespace-nowrap">
                            <span className="flex items-center gap-1">
                              {isExpanded ? <ChevronDown size={12} className="text-stone-500 shrink-0" /> : <Eye size={12} className="text-stone-500 shrink-0" />}
                              {truncateId(visitor.visitorId)}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap">
                            <span className="flex items-center gap-1.5">
                              <DeviceIcon size={13} className="text-stone-500 shrink-0" />
                              <span className="text-stone-700 text-xs">{visitor.deviceType || "—"}</span>
                            </span>
                          </td>
                          <td className="py-2.5 px-4 text-stone-700 text-xs whitespace-nowrap">{visitor.osName || "—"}</td>
                          <td className="py-2.5 px-4 text-stone-700 text-xs whitespace-nowrap">{visitor.browserName || "—"}</td>
                          <td className="py-2.5 px-4 text-stone-700 text-xs whitespace-nowrap">
                            {[visitor.city, visitor.country].filter(Boolean).join(", ") || "—"}
                          </td>
                          <td className="py-2.5 px-4 text-stone-700 text-xs whitespace-nowrap">
                            {visitor.connectionType ? (
                              <span className="flex items-center gap-1">
                                <Signal size={10} className="text-stone-500 shrink-0" /> {visitor.connectionType}
                              </span>
                            ) : "—"}
                          </td>
                          <td className="py-2.5 px-4 text-center whitespace-nowrap">
                            <span className="flex items-center gap-1.5 justify-center">
                              {visitor.vpnSuspected && (
                                <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-stone-100 text-stone-600" title={visitor.vpnReason || ""}>VPN</span>
                              )}
                              {visitor.adBlocker && (
                                <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-stone-100 text-stone-500">AdBlock</span>
                              )}
                              {!visitor.vpnSuspected && !visitor.adBlocker && (
                                <span className="text-[10px] text-stone-500">—</span>
                              )}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 text-right text-stone-700 tabular-nums text-xs whitespace-nowrap">{visitor.visitCount ?? "—"}</td>
                          <td className="py-2.5 px-4 text-right text-stone-500 text-[11px] whitespace-nowrap">{formatDate(visitor.lastSeenAt)}</td>
                        </tr>
                        {isExpanded && (
                          <tr data-testid={`detail-visitor-${visitor.visitorId}`}>
                            <td colSpan={9} className="p-0">
                              <AnimatePresence>
                                <VisitorDetailPanel visitor={visitor} />
                              </AnimatePresence>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                  {visitors.length === 0 && (
                    <tr>
                      <td colSpan={9} className="py-12 text-center text-stone-500">{t("visitorsTab:ingenBesoekerprofilerFunnet")}</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="border-t border-stone-200 px-5 py-2">
              <PaginationControls currentPage={currentPage} totalItems={total} pageSize={PAGE_SIZE} onPageChange={setCurrentPage} />
            </div>
          </>
        )}
      </div>
    </div>
  );
}
