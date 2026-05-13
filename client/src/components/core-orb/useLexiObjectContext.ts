import { useMemo } from "react";
import { useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";

export interface LexiObjectContext {
  type: "order" | "customer" | "subscription" | "ad_creative" | "review" | "purchase_order" | "unknown";
  id?: string;
  data?: any;
  routePath: string;
}

const ROUTE_PATTERNS: Array<{
  re: RegExp;
  type: LexiObjectContext["type"];
  cacheKey: (id: string) => unknown[];
}> = [
  { re: /^\/admin\/ordre\/([^\/]+)/, type: "order", cacheKey: (id) => ["/api/admin/orders", id] },
  { re: /^\/admin\/kunder\/([^\/]+)/, type: "customer", cacheKey: (id) => ["/api/admin/customers", id] },
  { re: /^\/admin\/abo\/([^\/]+)/, type: "subscription", cacheKey: (id) => ["/api/admin/subscriptions", id] },
  { re: /^\/admin\/marked\/annonser\/([^\/]+)/, type: "ad_creative", cacheKey: (id) => ["/api/admin/ad-creatives", id] },
  { re: /^\/admin\/anmeldelser\/([^\/]+)/, type: "review", cacheKey: (id) => ["/api/admin/reviews", id] },
  { re: /^\/admin\/lager\/innkjop\/([^\/]+)/, type: "purchase_order", cacheKey: (id) => ["/api/admin/purchase-orders", id] },
];

export function useLexiObjectContext(): LexiObjectContext {
  const [location] = useLocation();
  const qc = useQueryClient();
  return useMemo(() => {
    for (const p of ROUTE_PATTERNS) {
      const m = location.match(p.re);
      if (m) {
        const id = decodeURIComponent(m[1]);
        const data = qc.getQueryData(p.cacheKey(id));
        return { type: p.type, id, data, routePath: location };
      }
    }
    return { type: "unknown", routePath: location };
  }, [location, qc]);
}
