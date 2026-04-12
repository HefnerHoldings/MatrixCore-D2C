import React, { useState, useCallback } from "react";
import {
  ArrowUpRight, ArrowDownRight, Minus, Check, Copy
} from "lucide-react";

export type AdsPartnersSection = "oversikt" | "partnere-kampanjer" | "url-builder" | "sporingsrapporter" | "ai-analyse";

export const sectionMap: Record<string, AdsPartnersSection> = {
  oversikt: "oversikt",
  "partnere-kampanjer": "partnere-kampanjer",
  partnere: "partnere-kampanjer",
  "url-builder": "url-builder",
  sporingsrapporter: "sporingsrapporter",
  "ai-analyse": "ai-analyse",
};

export interface AdsPartnersSeksjonProps {
  initialSection?: string;
}

export const MOCK_PARTNERS = [
  { id: "p1", name: "VG Native", email: "native@vg.no", isActive: true, accessLevel: "write" as const, campaigns: ["c1", "c2"], revenue: 245000, conversions: 312, visitors: 18500 },
  { id: "p2", name: "Dagbladet Content", email: "content@db.no", isActive: true, accessLevel: "read" as const, campaigns: ["c3"], revenue: 178000, conversions: 198, visitors: 14200 },
  { id: "p3", name: "Nettavisen Display", email: "display@nettavisen.no", isActive: true, accessLevel: "write" as const, campaigns: ["c4", "c5"], revenue: 132000, conversions: 156, visitors: 22400 },
  { id: "p4", name: "Influencer Anna K", email: "anna@influencer.no", isActive: false, accessLevel: "read" as const, campaigns: ["c6"], revenue: 45000, conversions: 67, visitors: 5600 },
  { id: "p5", name: "Aller Media", email: "ads@aller.no", isActive: true, accessLevel: "write" as const, campaigns: ["c7"], revenue: 198000, conversions: 245, visitors: 16800 },
];

export interface MockAd {
  id: string; name: string; landingPage: string; trackingUrl: string;
  impressions: number; clicks: number; conversions: number; revenue: number;
}

export interface MockAdset {
  id: string; format: "native" | "content" | "display"; name: string;
  ads: MockAd[];
  bannerSizes?: string[];
  placementTypes?: string[];
}

export interface MockCampaign {
  id: string; name: string; partnerId: string;
  type: "native" | "content" | "display";
  model: "CPC" | "CPA" | "CPM" | "flat";
  costPerUnit: number; budget: number; spent: number;
  status: "active" | "paused" | "completed";
  adsets: MockAdset[];
}

export const MOCK_CAMPAIGNS: MockCampaign[] = [
  { id: "c1", name: "Sommerkampanje 2026", partnerId: "p1", type: "native" as const, model: "CPC" as const, costPerUnit: 4.5, budget: 50000, spent: 32000, status: "active" as const,
    adsets: [
      { id: "as1", format: "native" as const, name: "Native artikler", ads: [
        { id: "ad1", name: "Variant A - Sommerglød", landingPage: "/produkter/solkrem-spf50", trackingUrl: "", impressions: 45000, clicks: 1800, conversions: 95, revenue: 78000 },
        { id: "ad2", name: "Variant B - Strandklar", landingPage: "/produkter/bronzing-olje", trackingUrl: "", impressions: 38000, clicks: 1520, conversions: 72, revenue: 54000 },
      ]},
    ]},
  { id: "c2", name: "Høstkolleksjon", partnerId: "p1", type: "content" as const, model: "CPA" as const, costPerUnit: 85, budget: 30000, spent: 18500, status: "active" as const,
    adsets: [
      { id: "as2", format: "content" as const, name: "Sponset innhold", placementTypes: ["artikkel", "guide"], ads: [
        { id: "ad3", name: "Hudpleie-guide", landingPage: "/guider/hudpleie-host", trackingUrl: "", impressions: 28000, clicks: 1120, conversions: 48, revenue: 42000 },
      ]},
    ]},
  { id: "c3", name: "Dagbladet Native Q2", partnerId: "p2", type: "native" as const, model: "CPM" as const, costPerUnit: 120, budget: 40000, spent: 28000, status: "active" as const,
    adsets: [
      { id: "as3", format: "native" as const, name: "Redaksjonelt native", ads: [
        { id: "ad4", name: "Anti-age fokus", landingPage: "/produkter/anti-age-serum", trackingUrl: "", impressions: 52000, clicks: 2080, conversions: 110, revenue: 98000 },
        { id: "ad5", name: "Dagrutine", landingPage: "/guider/morgenrutine", trackingUrl: "", impressions: 31000, clicks: 1240, conversions: 58, revenue: 45000 },
      ]},
    ]},
  { id: "c4", name: "Display Banner Kampanje", partnerId: "p3", type: "display" as const, model: "CPM" as const, costPerUnit: 85, budget: 25000, spent: 15000, status: "active" as const,
    adsets: [
      { id: "as4", format: "display" as const, name: "Bannere", bannerSizes: ["300x250", "728x90", "160x600"], ads: [
        { id: "ad6", name: "Produktbanner", landingPage: "/produkter", trackingUrl: "", impressions: 120000, clicks: 2400, conversions: 86, revenue: 72000 },
      ]},
    ]},
  { id: "c5", name: "Retargeting Display", partnerId: "p3", type: "display" as const, model: "CPC" as const, costPerUnit: 3.2, budget: 15000, spent: 8500, status: "paused" as const,
    adsets: [
      { id: "as5", format: "display" as const, name: "Retargeting", bannerSizes: ["300x250", "320x50"], ads: [
        { id: "ad7", name: "Forlatte handlekurver", landingPage: "/handlekurv", trackingUrl: "", impressions: 65000, clicks: 1950, conversions: 42, revenue: 38000 },
      ]},
    ]},
  { id: "c6", name: "Influencer Pakke", partnerId: "p4", type: "content" as const, model: "flat" as const, costPerUnit: 15000, budget: 15000, spent: 15000, status: "completed" as const,
    adsets: [
      { id: "as6", format: "content" as const, name: "Instagram + blogg", placementTypes: ["instagram", "blogg"], ads: [
        { id: "ad8", name: "Produktanmeldelse", landingPage: "/produkter/favoritter", trackingUrl: "", impressions: 18000, clicks: 900, conversions: 67, revenue: 45000 },
      ]},
    ]},
  { id: "c7", name: "Aller Premium Content", partnerId: "p5", type: "native" as const, model: "CPA" as const, costPerUnit: 95, budget: 45000, spent: 32000, status: "active" as const,
    adsets: [
      { id: "as7", format: "native" as const, name: "Premium native", ads: [
        { id: "ad9", name: "Luksus hudpleie", landingPage: "/produkter/premium-linje", trackingUrl: "", impressions: 42000, clicks: 2100, conversions: 145, revenue: 128000 },
        { id: "ad10", name: "Gavesett", landingPage: "/produkter/gavesett", trackingUrl: "", impressions: 28000, clicks: 1400, conversions: 100, revenue: 70000 },
      ]},
    ]},
];

export const LANDING_PAGES = [
  { path: "/produkter/solkrem-spf50", name: "Solkrem SPF50", convRate: 5.3, bounce: 32, avgTime: "2:45" },
  { path: "/produkter/bronzing-olje", name: "Bronzing Olje", convRate: 4.7, bounce: 38, avgTime: "2:12" },
  { path: "/guider/hudpleie-host", name: "Hudpleie Guide", convRate: 4.3, bounce: 28, avgTime: "3:50" },
  { path: "/produkter/anti-age-serum", name: "Anti-Age Serum", convRate: 5.6, bounce: 30, avgTime: "2:30" },
  { path: "/guider/morgenrutine", name: "Morgenrutine", convRate: 4.1, bounce: 35, avgTime: "4:10" },
  { path: "/produkter", name: "Produktoversikt", convRate: 3.2, bounce: 42, avgTime: "1:55" },
  { path: "/handlekurv", name: "Handlekurv", convRate: 2.2, bounce: 55, avgTime: "1:20" },
  { path: "/produkter/favoritter", name: "Favoritter", convRate: 7.4, bounce: 22, avgTime: "3:05" },
  { path: "/produkter/premium-linje", name: "Premium Linje", convRate: 6.1, bounce: 25, avgTime: "2:55" },
  { path: "/produkter/gavesett", name: "Gavesett", convRate: 5.8, bounce: 27, avgTime: "2:40" },
];

export function formatKr(value: number): string {
  return value.toLocaleString("nb-NO", { minimumFractionDigits: 0, maximumFractionDigits: 0 }) + " kr";
}

export function generateTrackingUrl(campaignId: string, adsetId: string, adId: string, landingPage: string): string {
  return `${window.location.origin}${landingPage}?utm_source=partner&utm_medium=paid&utm_campaign=${campaignId}&utm_content=${adId}&adset=${adsetId}`;
}

export function generatePixelSnippet(campaignId: string, adId: string): string {
  return `<img src="${window.location.origin}/api/track/impression?cid=${campaignId}&aid=${adId}" width="1" height="1" style="display:none" />`;
}

export function CopyBtn({ text, label }: { text: string; label?: string }): React.JSX.Element {
  const [copied, setCopied] = useState(false);
  const handleCopy = useCallback(() => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [text]);
  return (
    <button onClick={handleCopy} className="inline-flex items-center gap-1 text-[10px] text-stone-400 hover:text-[#D4AF37] transition-colors" data-testid={`button-copy-${label || "text"}`}>
      {copied ? <Check size={10} className="text-emerald-500" /> : <Copy size={10} />}
      {copied ? "Kopiert!" : "Kopier"}
    </button>
  );
}

export function KPICard({ icon: Icon, label, value, sub, trend }: { icon: React.ComponentType<{ size?: number; className?: string }>; label: string; value: string; sub?: string; trend?: number }) {
  return (
    <div className="bg-[#1C1C1C] border border-stone-700/50 p-4" data-testid={`kpi-${label.toLowerCase().replace(/\s/g, "-")}`}>
      <div className="flex items-center justify-between mb-2">
        <div className="w-7 h-7 flex items-center justify-center text-stone-500"><Icon size={14} /></div>
        {trend !== undefined && (
          <span className={`flex items-center gap-0.5 text-[10px] font-medium ${trend > 0 ? "text-emerald-400" : trend < 0 ? "text-red-400" : "text-stone-500"}`}>
            {trend > 0 ? <ArrowUpRight size={10} /> : trend < 0 ? <ArrowDownRight size={10} /> : <Minus size={10} />}
            {Math.abs(trend)}%
          </span>
        )}
      </div>
      <p className="text-xl font-bold text-white">{value}</p>
      <p className="text-[10px] text-stone-400 mt-1">{label}</p>
      {sub && <p className="text-[9px] text-stone-500 mt-0.5">{sub}</p>}
    </div>
  );
}
