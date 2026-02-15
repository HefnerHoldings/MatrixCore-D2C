import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import { Monitor, Globe, Cpu, Wifi, MapPin, Fingerprint, ChevronDown, ChevronRight, Eye, Smartphone, Tablet, Shield } from "lucide-react";
import { PaginationControls } from "@/components/ui/pagination-controls";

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
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function truncateId(id: string) {
  if (id.length <= 12) return id;
  return id.slice(0, 6) + "…" + id.slice(-4);
}

function DetailSection({ title, icon: Icon, children }: { title: string; icon: any; children: React.ReactNode }) {
  return (
    <div className="bg-stone-50 rounded-lg p-4">
      <h4 className="font-medium text-stone-800 mb-3 text-sm flex items-center gap-2">
        <Icon size={16} className="text-[#D4AF37]" />
        {title}
      </h4>
      <div className="grid grid-cols-2 md:grid-cols-3 gap-3 text-sm">
        {children}
      </div>
    </div>
  );
}

function DetailField({ label, value }: { label: string; value: string | number | boolean | null | undefined }) {
  let display = "—";
  if (value === true) display = "Ja";
  else if (value === false) display = "Nei";
  else if (value !== null && value !== undefined && value !== "") display = String(value);

  return (
    <div>
      <span className="text-stone-500 text-xs uppercase tracking-wider block mb-1">{label}</span>
      <span className="text-stone-800 text-xs break-all">{display}</span>
    </div>
  );
}

function VisitorDetailPanel({ visitor }: { visitor: VisitorProfile }) {
  return (
    <motion.div
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: "auto" }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ duration: 0.2 }}
      className="overflow-hidden"
    >
      <div className="bg-white border border-stone-200 rounded-lg mx-2 mb-3 p-5 space-y-4" data-testid={`detail-visitor-${visitor.visitorId}`}>
        <DetailSection title="Enhet & Skjerm" icon={Monitor}>
          <DetailField label="Enhetstype" value={visitor.deviceType} />
          <DetailField label="Skjermoppløsning" value={visitor.screenResolution} />
          <DetailField label="Viewport" value={visitor.viewportSize} />
          <DetailField label="Pikselforhold" value={visitor.pixelRatio} />
          <DetailField label="Fargedybde" value={visitor.colorDepth} />
          <DetailField label="Touch-støtte" value={visitor.touchSupport} />
          <DetailField label="GPU" value={visitor.gpu} />
        </DetailSection>

        <DetailSection title="Nettleser & System" icon={Globe}>
          <DetailField label="Nettleser" value={visitor.browserName} />
          <DetailField label="Versjon" value={visitor.browserVersion} />
          <DetailField label="OS" value={visitor.osName} />
          <DetailField label="OS-versjon" value={visitor.osVersion} />
          <DetailField label="Plattform" value={visitor.platform} />
          <DetailField label="Språk" value={visitor.language} />
          <DetailField label="Tidssone" value={visitor.timezone} />
          <DetailField label="Cookies" value={visitor.cookiesEnabled} />
          <DetailField label="DNT" value={visitor.doNotTrack} />
          <DetailField label="Plugins" value={visitor.plugins} />
          <DetailField label="Annonseblokkerer" value={visitor.adBlocker} />
        </DetailSection>

        <DetailSection title="Tilkobling & Maskinvare" icon={Cpu}>
          <DetailField label="Tilkoblingstype" value={visitor.connectionType} />
          <DetailField label="Nedlastingshastighet" value={visitor.downlink ? `${visitor.downlink} Mbps` : null} />
          <DetailField label="RTT" value={visitor.rtt ? `${visitor.rtt} ms` : null} />
          <DetailField label="CPU-kjerner" value={visitor.cpuCores} />
          <DetailField label="Enhetsminne" value={visitor.deviceMemory ? `${visitor.deviceMemory} GB` : null} />
        </DetailSection>

        <DetailSection title="IP & Lokasjon" icon={MapPin}>
          <DetailField label="IP-adresse" value={visitor.ipAddress} />
          <DetailField label="By" value={visitor.city} />
          <DetailField label="Region" value={visitor.region} />
          <DetailField label="Land" value={visitor.country} />
          <DetailField label="Tidssone" value={visitor.ipTimezone} />
          <DetailField label="Koordinater" value={visitor.latitude && visitor.longitude ? `${visitor.latitude}, ${visitor.longitude}` : null} />
          <DetailField label="ISP" value={visitor.isp} />
          <DetailField label="VPN mistenkt" value={visitor.vpnSuspected} />
          <DetailField label="VPN-årsak" value={visitor.vpnReason} />
        </DetailSection>

        <div className="bg-stone-50 rounded-lg p-4">
          <h4 className="font-medium text-stone-800 mb-3 text-sm flex items-center gap-2">
            <Shield size={16} className="text-[#D4AF37]" />
            Brukeragent
          </h4>
          <p className="text-xs text-stone-600 font-mono break-all bg-white rounded p-2 border border-stone-200">
            {visitor.userAgent || "—"}
          </p>
        </div>
      </div>
    </motion.div>
  );
}

export function VisitorsTab() {
  const [currentPage, setCurrentPage] = useState(1);
  const [expandedVisitorId, setExpandedVisitorId] = useState<string | null>(null);

  const { data, isLoading } = useQuery<{ visitors: VisitorProfile[]; total: number }>({
    queryKey: ["admin-visitor-profiles", currentPage],
    queryFn: async () => {
      const offset = (currentPage - 1) * PAGE_SIZE;
      const res = await fetch(`/api/admin/visitor-profiles?limit=${PAGE_SIZE}&offset=${offset}`, {
        credentials: "include",
      });
      if (!res.ok) return { visitors: [], total: 0 };
      return res.json();
    },
  });

  const visitors = data?.visitors ?? [];
  const total = data?.total ?? 0;

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} data-testid="panel-visitors-tab">
      <h2 className="text-2xl font-serif text-[#1C1C1C] mb-2">Besøkerprofiler</h2>
      <p className="text-stone-500 mb-8 text-sm">Detaljert fingeravtrykk og enhetsdata for alle besøkende</p>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
        {[
          { label: "Totalt besøkende", value: total, icon: Fingerprint, color: "text-[#D4AF37]" },
          { label: "Mobil", value: visitors.filter(v => v.deviceType?.toLowerCase().includes("mobile")).length, icon: Smartphone, color: "text-blue-500" },
          { label: "Desktop", value: visitors.filter(v => !v.deviceType?.toLowerCase().includes("mobile") && !v.deviceType?.toLowerCase().includes("tablet")).length, icon: Monitor, color: "text-green-500" },
          { label: "Tablet", value: visitors.filter(v => v.deviceType?.toLowerCase().includes("tablet")).length, icon: Tablet, color: "text-orange-500" },
        ].map((kpi, idx) => {
          const Icon = kpi.icon;
          return (
            <motion.div
              key={kpi.label}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: idx * 0.05 }}
              className="bg-white rounded-xl p-5 shadow-sm"
              data-testid={`card-kpi-${kpi.label.toLowerCase().replace(/\s/g, "-")}`}
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-stone-500 text-sm">{kpi.label}</span>
                <Icon size={18} className={kpi.color} />
              </div>
              <p className="text-2xl font-bold text-[#1C1C1C]">{kpi.value.toLocaleString("nb-NO")}</p>
            </motion.div>
          );
        })}
      </div>

      <div className="bg-white rounded-xl p-6 shadow-sm" data-testid="panel-visitors-table">
        {isLoading ? (
          <div className="flex items-center justify-center py-12">
            <div className="animate-spin w-6 h-6 border-2 border-[#D4AF37] border-t-transparent rounded-full" />
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-stone-200">
                    <th className="text-left py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Besøker-ID</th>
                    <th className="text-left py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Enhet</th>
                    <th className="text-left py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">OS</th>
                    <th className="text-left py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Nettleser</th>
                    <th className="text-left py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Lokasjon</th>
                    <th className="text-left py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Språk</th>
                    <th className="text-left py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Tilkobling</th>
                    <th className="text-left py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">VPN</th>
                    <th className="text-right py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Besøk</th>
                    <th className="text-right py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Sist sett</th>
                  </tr>
                </thead>
                <tbody>
                  {visitors.map((visitor) => {
                    const DeviceIcon = getDeviceIcon(visitor.deviceType);
                    const isExpanded = expandedVisitorId === visitor.visitorId;
                    return (
                      <tr key={visitor.visitorId} className="contents" data-testid={`row-visitor-${visitor.visitorId}`}>
                        <td colSpan={10} className="p-0">
                          <table className="w-full">
                            <tbody>
                              <tr
                                className="border-b border-stone-50 hover:bg-stone-50 transition-colors cursor-pointer"
                                onClick={() => setExpandedVisitorId(isExpanded ? null : visitor.visitorId)}
                              >
                                <td className="py-3 font-mono text-xs text-stone-700">
                                  <div className="flex items-center gap-1.5">
                                    {isExpanded ? <ChevronDown size={14} className="text-stone-400" /> : <ChevronRight size={14} className="text-stone-400" />}
                                    {truncateId(visitor.visitorId)}
                                  </div>
                                </td>
                                <td className="py-3">
                                  <div className="flex items-center gap-1.5">
                                    <DeviceIcon size={14} className="text-stone-400" />
                                    <span className="text-stone-700">{visitor.deviceType || "—"}</span>
                                  </div>
                                </td>
                                <td className="py-3 text-stone-700">{visitor.osName || "—"}</td>
                                <td className="py-3 text-stone-700">{visitor.browserName || "—"}</td>
                                <td className="py-3 text-stone-700">
                                  {[visitor.city, visitor.country].filter(Boolean).join(", ") || "—"}
                                </td>
                                <td className="py-3 text-stone-700">{visitor.language || "—"}</td>
                                <td className="py-3 text-stone-700">{visitor.connectionType || "—"}</td>
                                <td className="py-3">
                                  {visitor.vpnSuspected ? (
                                    <span className="inline-flex items-center px-2 py-0.5 text-[11px] font-semibold bg-amber-100 text-amber-700 rounded" title={visitor.vpnReason || ""}>Mistenkt</span>
                                  ) : (
                                    <span className="inline-flex items-center px-2 py-0.5 text-[11px] font-semibold bg-green-100 text-green-700 rounded">Nei</span>
                                  )}
                                </td>
                                <td className="py-3 text-right text-stone-700 tabular-nums">{visitor.visitCount ?? "—"}</td>
                                <td className="py-3 text-right text-stone-500 text-xs">{formatDate(visitor.lastSeenAt)}</td>
                              </tr>
                              <AnimatePresence>
                                {isExpanded && (
                                  <tr>
                                    <td colSpan={10} className="p-0">
                                      <VisitorDetailPanel visitor={visitor} />
                                    </td>
                                  </tr>
                                )}
                              </AnimatePresence>
                            </tbody>
                          </table>
                        </td>
                      </tr>
                    );
                  })}
                  {visitors.length === 0 && (
                    <tr>
                      <td colSpan={10} className="py-12 text-center text-stone-400">
                        Ingen besøkerprofiler funnet
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <PaginationControls
              currentPage={currentPage}
              totalItems={total}
              pageSize={PAGE_SIZE}
              onPageChange={setCurrentPage}
            />
          </>
        )}
      </div>
    </motion.div>
  );
}
