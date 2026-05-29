import * as React from "react";
import { useEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient, useInfiniteQuery } from "@tanstack/react-query";
import { apiRequest, ApiError, queryClient } from "@/lib/queryClient";

// Task #1861 — alle admin-fetcher går nå via `apiRequest` slik at
// `error_code`-kontrakten fra Ordre-API-et (og resten av admin-stacken
// etterhvert) kastes som `ApiError` med strukturert kode + melding.
// Eldre kallsteder som leser `err.message` får fortsatt en lesbar
// streng (apiRequest setter `Error.message` til server-meldingen), mens
// nye komponenter kan `instanceof ApiError`-sjekke og slå opp i18n-nøkler
// via `t("errors:" + err.code)`. Vi unngår dermed at hver feil her
// degraderes til en ren `Error` som mister kode-informasjonen.
export async function fetchJson<T>(url: string): Promise<T> {
  const res = await apiRequest("GET", url);
  return res.json() as Promise<T>;
}

export { ApiError };

// Task #1861 — sentralisert oppslag fra `ApiError.errorCode` til i18n-
// nøkkel under `errors.ORDER.*`. Bruk fra alle Ordre-konsumenter (toast,
// dialog, inline-error) slik at vi ikke har 30 ulike if/else-tre-er
// rundt om i admin-pakken. Faller tilbake til `err.message` (som
// allerede inneholder server-meldingen fra `apiRequest`) når koden ikke
// matcher en kjent nøkkel — på den måten får vi alltid noe synlig, men
// får brukt den lokaliserte teksten for ORDER-kontrakts-feil.
export function resolveApiErrorMessage(
  err: unknown,
  t: (key: string, fallback?: string) => string,
): string {
  if (err instanceof ApiError && err.errorCode) {
    if (err.errorCode.startsWith("ORDER.")) {
      const sub = err.errorCode.slice("ORDER.".length);
      const key = `errors.ORDER.${sub}`;
      const localized = t(key, err.message);
      if (localized && localized !== key) return localized;
    }
    return err.message || err.errorCode;
  }
  if (err instanceof Error) return err.message;
  return String(err);
}

export interface CustomerStats {
  total: number;
  champions: number;
  loyal: number;
  atRisk: number;
  blocked: number;
}

export interface CustomerRow {
  id: string;
  phone: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  totalOrders: number;
  totalRevenue: number;
  cancelledOrders: number;
  rfmSegment: string | null;
  rfmRecency: number | null;
  rfmFrequency: number | null;
  rfmMonetary: number | null;
  fraudScore: number;
  isBlocked: boolean;
  lastOrderAt: string | null;
  createdAt: string;
  // Task #1985 (K-3) — utvidede felter for filter-bar og bulk-action.
  countryCode?: string | null;
  subscriptionStatus?: string | null;
  healthScore?: number | null;
  lastNpsScore?: number | null;
  predictedNextOrderAt?: string | null;
  tags?: string[] | null;
  clv?: number | null;
}

// Task #1985 (K-3) — Filter-input for KundeVerkstedet.
export interface CustomerFilters {
  search?: string;
  rfmSegment?: string;
  countryCode?: string;
  tag?: string;
  subscriptionStatus?: string;
  frontId?: string;
  healthMin?: number;
  healthMax?: number;
  createdFrom?: string;
  createdTo?: string;
  minFraudScore?: number;
  limit?: number;
  offset?: number;
}

export interface OrderStats {
  totalOrders: number;
  completedOrders: number;
  pendingOrders: number;
  cancelledOrders: number;
  failedOrders: number;
  totalRevenue: number;
  pendingRevenue: number;
  averageOrderValue: number;
  ordersBySource: { source: string; count: number; revenue: number }[];
  ordersByStatus: { status: string; count: number }[];
  // Task #891 — forrige sammenlignbare vindu og %-delta. `previous` er null
  // når forrige vindu mangler ordrer; deltaene er null når sammenligning
  // ikke kan beregnes (UI faller tilbake til naken verdi).
  previous?: {
    totalOrders: number;
    completedOrders: number;
    cancelledOrders: number;
    averageOrderValue: number;
  } | null;
  aovDeltaPct?: number | null;
  cancelledDeltaPct?: number | null;
}

export interface OrderRow {
  id: string;
  orderNumber: string | null;
  phone: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  orderValue: number;
  status: string;
  source: string | null;
  utmSource: string | null;
  itemCount: number | null;
  createdAt: string;
}

export interface ProductRow {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
  // Task #1101 + #1882 — `basePriceOre` lagres i mindre enhet (øre) ved Woo/Shopify-
  // import (se Task #1098). `currency` er null når kilden ikke sender
  // den; UI defaultes til NOK ved visning. Begge er null for produkter
  // som ennå ikke har blitt importert med pris.
  basePriceOre: number | null;
  // Task #1882 — Pris-grunnmur. `compareAtPriceOre` er strikethrough-pris,
  // `costPriceOre` er kost-prisen vi måler margin mot. `marginPct` er
  // server-beregnet (`(basePriceOre - costPriceOre) / basePriceOre`) når
  // begge er satt; null ellers.
  compareAtPriceOre: number | null;
  costPriceOre: number | null;
  costBasisSource: string;
  marginPct: number | null;
  currency: string | null;
  // Task #949 / #958 — Primærbilde-URL beriket av admin-products-
  // endepunktet slik at katalog-grid'et og "Sist oppdatert"-listen kan
  // vise thumbnails uten å åpne drawer per rad. Null når produktet ikke
  // har bilder ennå (UI faller tilbake til gradient-plassholder).
  primaryImageUrl?: string | null;
  // Task #1702 — admin-product-list-endepunktet beriker hver rad med
  // antall bilder + antall som mangler alt-tekst slik at produktlisten
  // kan vise alt-tekst-gjeld og tilby filter/kvikk-batch uten å åpne
  // hvert produkt for å lese tilstanden ut av ProductImagesPanel.
  imageCount?: number;
  missingAltCount?: number;
}

export interface ProductStats {
  total: number;
  active: number;
  draft: number;
  archived: number;
  // Task #1424 — antall produkter uten bilder, brukt som teller på
  // "Mangler bilde"-filterchipet i Produkter-katalogen.
  missingImages: number;
}

export function useCustomerStats() {
  return useQuery<CustomerStats>({
    queryKey: ["/api/admin/customers/stats"],
    queryFn: () => fetchJson<CustomerStats>("/api/admin/customers/stats"),
  });
}

export function useCustomers(opts?: CustomerFilters) {
  const params = new URLSearchParams();
  const o = opts ?? {};
  if (o.limit) params.set("limit", String(o.limit));
  if (o.offset) params.set("offset", String(o.offset));
  if (o.rfmSegment) params.set("rfmSegment", o.rfmSegment);
  if (o.search) params.set("search", o.search);
  if (o.countryCode) params.set("countryCode", o.countryCode);
  if (o.tag) params.set("tag", o.tag);
  if (o.subscriptionStatus) params.set("subscriptionStatus", o.subscriptionStatus);
  if (o.frontId) params.set("frontId", o.frontId);
  if (o.healthMin !== undefined) params.set("healthMin", String(o.healthMin));
  if (o.healthMax !== undefined) params.set("healthMax", String(o.healthMax));
  if (o.createdFrom) params.set("createdFrom", o.createdFrom);
  if (o.createdTo) params.set("createdTo", o.createdTo);
  if (o.minFraudScore !== undefined) params.set("minFraudScore", String(o.minFraudScore));
  const qs = params.toString();
  const url = `/api/admin/customers${qs ? `?${qs}` : ""}`;
  return useQuery<CustomerRow[]>({
    queryKey: [url],
    queryFn: () => fetchJson<CustomerRow[]>(url),
  });
}

// Task #1985 (K-3) — Cohort-retensjon. Backend returnerer { cohortMonth,
// cohortSize, retention: Record<monthOffset, percent> }.
export interface CohortRow {
  cohortMonth: string;
  cohortSize: number;
  retention: Record<string, number>;
}
export function useCustomerCohort(months = 12) {
  const url = `/api/admin/customers/cohort?months=${months}`;
  return useQuery<{ months: number; cohorts: CohortRow[] }>({
    queryKey: [url],
    queryFn: () => fetchJson(url),
  });
}

export interface GeoDistribution {
  countries: { country_code: string | null; customers: number }[];
  cities: { city: string | null; customers: number; revenueOre: number }[];
}
export function useCustomerGeoDistribution() {
  const url = `/api/admin/customers/geo-distribution`;
  return useQuery<GeoDistribution>({
    queryKey: [url],
    queryFn: () => fetchJson(url),
  });
}

// Backend returnerer { segments:[{id,name,memberCount}], matrix:[{segmentId,
// cells:[{segmentId,shared,jaccard}]}] }. UI plukker jaccard direkte.
export interface SegmentOverlapCell { segmentId: string; shared: number; jaccard: number }
export interface SegmentOverlapRow { segmentId: string; cells: SegmentOverlapCell[] }
export interface SegmentOverlap {
  segments: { id: string; name: string; memberCount: number }[];
  matrix: SegmentOverlapRow[];
}
export function useSegmentOverlap() {
  const url = `/api/admin/segments/overlap`;
  return useQuery<SegmentOverlap>({
    queryKey: [url],
    queryFn: () => fetchJson(url),
  });
}

// Backend returnerer en flat liste { tag, customers }[]. Hooken eksponerer den
// som-er; konsumenten projiserer til strenger.
export interface CustomerTagRow { tag: string; customers: number }
export function useCustomerTags() {
  const url = `/api/admin/customers/tags`;
  return useQuery<CustomerTagRow[]>({
    queryKey: [url],
    queryFn: () => fetchJson<CustomerTagRow[]>(url),
  });
}

// Bulk-action — feltsett må matche backend-Zod-schemaet (tag, taskTitle,
// taskBody, taskDueAt, taskAssignee). UI fyller bare det aktuelle feltet pr.
// action-type.
export interface BulkCustomerActionInput {
  ids: string[];
  action: "add_tag" | "remove_tag" | "block" | "unblock" | "anonymize" | "create_task";
  tag?: string;
  taskTitle?: string;
  taskBody?: string;
  taskDueAt?: string;
  taskAssignee?: string;
}
export function useBulkCustomerAction() {
  return useMutation({
    mutationFn: async (input: BulkCustomerActionInput) => {
      const res = await apiRequest("POST", `/api/admin/customers/bulk-action`, input);
      return (await res.json()) as { success: boolean; action: string; affected: number };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0] ?? "").startsWith("/api/admin/customers") });
    },
  });
}

export function useExportCustomersCsv() {
  return useMutation({
    mutationFn: async (input: { columns: string[]; filters?: CustomerFilters; ids?: string[] }) => {
      const res = await apiRequest("POST", `/api/admin/customers/export-csv`, input);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `kunder_${new Date().toISOString().split("T")[0]}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      return { ok: true };
    },
  });
}

// Task #1985 (K-3) — Segment-triggers per audience-segment.

export function useOrderStats(days = 30, options?: { retry?: number | boolean }) {
  return useQuery<OrderStats>({
    queryKey: [`/api/orders/stats?days=${days}`],
    queryFn: () => fetchJson<OrderStats>(`/api/orders/stats?days=${days}`),
    ...(options?.retry !== undefined ? { retry: options.retry } : {}),
  });
}

export function useOrders(opts?: { limit?: number }) {
  const params = new URLSearchParams();
  if (opts?.limit) params.set("limit", String(opts.limit));
  const qs = params.toString();
  const url = `/api/orders${qs ? `?${qs}` : ""}`;
  return useQuery<OrderRow[]>({
    queryKey: [url],
    queryFn: () => fetchJson<OrderRow[]>(url),
  });
}

export function useProducts(opts?: { limit?: number; missingImage?: boolean; status?: string; search?: string }) {
  const params = new URLSearchParams();
  if (opts?.limit) params.set("limit", String(opts.limit));
  if (opts?.missingImage) params.set("missingImage", "true");
  if (opts?.status && opts.status !== "all") params.set("status", opts.status);
  if (opts?.search && opts.search.trim()) params.set("search", opts.search.trim());
  const qs = params.toString();
  const url = `/api/admin/products${qs ? `?${qs}` : ""}`;
  return useQuery<ProductRow[]>({
    queryKey: [url],
    queryFn: () => fetchJson<ProductRow[]>(url),
  });
}

// Task #1885 — Server-side cursor-paginert produktliste for store
// kataloger. Bruker `useInfiniteQuery` så `Vis flere` fortsetter å
// hente uten å re-laste alt fra start.
export interface ProductsCursorPage { rows: ProductRow[]; nextCursor: string | null }
export function useProductsCursor(opts?: { limit?: number; missingImage?: boolean; status?: string; search?: string }) {
  const baseParams = new URLSearchParams();
  baseParams.set("paginate", "cursor");
  baseParams.set("limit", String(opts?.limit ?? 60));
  if (opts?.missingImage) baseParams.set("missingImage", "true");
  if (opts?.status && opts.status !== "all") baseParams.set("status", opts.status);
  if (opts?.search && opts.search.trim()) baseParams.set("search", opts.search.trim());
  return useInfiniteQuery<ProductsCursorPage, Error>({
    queryKey: ["/api/admin/products/cursor", baseParams.toString()],
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }) => {
      const params = new URLSearchParams(baseParams);
      if (pageParam) params.set("cursor", String(pageParam));
      return fetchJson<ProductsCursorPage>(`/api/admin/products?${params.toString()}`);
    },
    getNextPageParam: (last) => last.nextCursor,
  });
}

// Task #2106 — Hent produktprofilen (summary, USP-er, ingredienser …) for et
// gitt produkt. Brukes av "Generer innhold"-modalen så redaktøren kan velge
// hvilken produktprofil landingssiden skal genereres ut fra. 404 (ingen
// profil ennå) returneres som `null` slik at UI kan falle tilbake til ren
// produkt-info uten å vise feilmelding.
export interface ProductProfileSummary {
  id: string;
  productId: string;
  summary: string | null;
  usps: string[] | null;
  ingredients: Array<{ name: string; amount: string }> | null;
  audiences: string[] | null;
  // Task #2151 — Compliance-listene fra produkt-profilen så
  // "Generer innhold"-modalen kan arve godkjente og forbudte
  // påstander når den ber backend lage landingssider.
  allowedClaims: string[] | null;
  forbiddenClaims: string[] | null;
}
export function useProductProfile(productId: string | null | undefined) {
  return useQuery<ProductProfileSummary | null>({
    queryKey: ["/api/creative-intelligence/profiles", productId ?? ""],
    enabled: !!productId,
    queryFn: async () => {
      try {
        return await fetchJson<ProductProfileSummary>(
          `/api/creative-intelligence/profiles/${encodeURIComponent(productId!)}`,
        );
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) return null;
        throw err;
      }
    },
  });
}

export interface SalesLeaderboardEntry { productId: string | null; productName: string; productSlug: string | null; unitsSold: number; revenueOre: number }
export interface SalesLeaderboardResponse { days: number; hot: SalesLeaderboardEntry[]; slow: SalesLeaderboardEntry[] }
export function useProductSalesLeaderboard(days = 30, limit = 5) {
  const url = `/api/admin/products/sales-leaderboard?days=${days}&limit=${limit}`;
  return useQuery<SalesLeaderboardResponse>({
    queryKey: [url],
    queryFn: () => fetchJson<SalesLeaderboardResponse>(url),
  });
}

export interface InventoryPredictionItem { sku: string; productId: string | null; productName: string; stockQuantity: number; velocityPerDay: number; daysOfStock: number | null; stockoutAt: string | null; severity: "ok" | "warn" | "crit" }
export interface InventoryPredictionResponse { lookbackDays: number; horizonDays: number; items: InventoryPredictionItem[] }
export function useProductInventoryPrediction(opts?: { lookbackDays?: number; horizonDays?: number }) {
  const params = new URLSearchParams();
  if (opts?.lookbackDays) params.set("lookbackDays", String(opts.lookbackDays));
  if (opts?.horizonDays) params.set("horizonDays", String(opts.horizonDays));
  const qs = params.toString();
  const url = `/api/admin/products/inventory-prediction${qs ? `?${qs}` : ""}`;
  return useQuery<InventoryPredictionResponse>({
    queryKey: [url],
    queryFn: () => fetchJson<InventoryPredictionResponse>(url),
  });
}

export interface MissingDataStats { totalActive: number; missingImage: number; missingDescription: number; missingPrice: number; productsWithMissingAlt: number; totalMissingAltImages: number }
export function useProductMissingDataStats() {
  return useQuery<MissingDataStats>({
    queryKey: ["/api/admin/products/missing-data-stats"],
    queryFn: () => fetchJson<MissingDataStats>("/api/admin/products/missing-data-stats"),
  });
}

// Task #1885 — Bulk-handlinger: status + pris (absolutt, delta i øre,
// eller prosent — backend tillater bare én pris-operasjon om gangen).
export interface BulkUpdateProductsInput {
  ids: string[];
  status?: "active" | "draft" | "archived";
  basePriceOre?: number;
  priceDeltaOre?: number;
  pricePercent?: number;
}
export function useBulkUpdateProducts() {
  const qc = useQueryClient();
  return useMutation<{ updated: number; ids: string[] }, Error, BulkUpdateProductsInput>({
    mutationFn: async (input) => {
      const res = await apiRequest("POST", `/api/admin/products/bulk-update`, input);
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/products"], exact: false });
      qc.invalidateQueries({ queryKey: ["/api/admin/products/cursor"], exact: false });
      qc.invalidateQueries({ queryKey: ["/api/admin/products/stats"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/products/missing-data-stats"] });
    },
  });
}

// Task #1885 — Eksporter valgte (eller hele) katalogen som CSV.
// Returnerer en Blob som kan trigges som nedlasting i UI-en.
export function useExportProductsCsv() {
  return useMutation<Blob, Error, { ids?: string[] }>({
    mutationFn: async (input) => {
      const res = await apiRequest("POST", `/api/admin/products/export-csv`, input);
      return res.blob();
    },
  });
}

export function useCheckProductSlug() {
  return useMutation<{ available: boolean; conflictsWith?: string }, Error, { slug: string; excludeId?: string }>({
    mutationFn: async ({ slug, excludeId }) => {
      const params = new URLSearchParams({ slug });
      if (excludeId) params.set("excludeId", excludeId);
      return fetchJson<{ available: boolean; conflictsWith?: string }>(`/api/admin/products/check-slug?${params.toString()}`);
    },
  });
}

export interface ProductCategoryRow { id: string; slug: string; name: string; description: string | null; sortOrder: number; createdAt: string; updatedAt: string; productCount: number }
export function useProductCategories() {
  return useQuery<{ categories: ProductCategoryRow[] }>({
    queryKey: ["/api/admin/product-categories"],
    queryFn: () => fetchJson<{ categories: ProductCategoryRow[] }>(`/api/admin/product-categories`),
  });
}

export function useProductStats() {
  return useQuery<ProductStats>({
    queryKey: ["/api/admin/products/stats"],
    queryFn: () => fetchJson<ProductStats>("/api/admin/products/stats"),
  });
}

export interface ProductImageRow {
  id: string;
  productId: string;
  url: string;
  alt: string | null;
  isPrimary: boolean;
  sortOrder: number;
  createdAt: string;
}

export function useProductImages(productId: string | null | undefined) {
  const url = productId ? `/api/admin/products/${productId}/images` : "";
  return useQuery<ProductImageRow[]>({
    queryKey: [url],
    queryFn: async () => {
      const data = await fetchJson<{ images: ProductImageRow[] }>(url);
      return data.images;
    },
    enabled: !!productId,
  });
}

function invalidateProductImages(qc: ReturnType<typeof useQueryClient>, productId: string) {
  qc.invalidateQueries({ queryKey: [`/api/admin/products/${productId}/images`] });
  qc.invalidateQueries({ queryKey: ["/api/admin/products"] });
}

export function useAddProductImage(productId: string) {
  const qc = useQueryClient();
  return useMutation<ProductImageRow, Error, { url: string; alt?: string | null; isPrimary?: boolean; sortOrder?: number }>({
    mutationFn: async (body) => {
      const res = await apiRequest("POST", `/api/admin/products/${productId}/images`, body);
      return res.json();
    },
    onSuccess: () => invalidateProductImages(qc, productId),
  });
}

export function useSetPrimaryProductImage(productId: string) {
  const qc = useQueryClient();
  return useMutation<{ ok: boolean }, Error, string>({
    mutationFn: async (imageId) => {
      const res = await apiRequest("PUT", `/api/admin/products/${productId}/images/${imageId}/primary`);
      return res.json();
    },
    onSuccess: () => invalidateProductImages(qc, productId),
  });
}

// Task #960 — oppdater alt-tekst på et produktbilde.
export function useUpdateProductImageAlt(productId: string) {
  const qc = useQueryClient();
  return useMutation<ProductImageRow, Error, { imageId: string; alt: string | null }>({
    mutationFn: async ({ imageId, alt }) => {
      const res = await apiRequest("PATCH", `/api/admin/products/${productId}/images/${imageId}`, { alt });
      return res.json();
    },
    onSuccess: () => invalidateProductImages(qc, productId),
  });
}

// Task #1702 — kvikk-batch fra produktlisten: hent suggest-alt og
// PATCH-lagre for hvert bilde som mangler alt-tekst, uten å åpne
// produktet. Speiler logikken i `ProductImagesPanel.handleGenerate
// MissingAlts` slik at admin kan rydde alt-tekst-gjelden direkte fra
// katalog-griden.
export function useGenerateMissingProductAlts() {
  const qc = useQueryClient();
  return useMutation<
    { productId: string; total: number; done: number; failed: number },
    Error,
    { productId: string }
  >({
    mutationFn: async ({ productId }) => {
      const list = await fetchJson<{ images: { id: string; alt: string | null }[] }>(
        `/api/admin/products/${encodeURIComponent(productId)}/images`,
      );
      const missing = (list.images ?? []).filter(
        (img) => !img.alt || img.alt.trim().length === 0,
      );
      let done = 0;
      let failed = 0;
      for (const img of missing) {
        try {
          const res = await apiRequest(
            "POST",
            `/api/admin/products/${encodeURIComponent(productId)}/images/${encodeURIComponent(img.id)}/suggest-alt`,
          );
          const data = (await res.json()) as { alt?: string };
          const alt = (data?.alt ?? "").trim();
          if (!alt) {
            failed++;
            continue;
          }
          await apiRequest(
            "PATCH",
            `/api/admin/products/${encodeURIComponent(productId)}/images/${encodeURIComponent(img.id)}`,
            { alt },
          );
          done++;
        } catch {
          failed++;
        }
      }
      return { productId, total: missing.length, done, failed };
    },
    onSuccess: ({ productId }) => {
      qc.invalidateQueries({ queryKey: [`/api/admin/products/${productId}/images`] });
      qc.invalidateQueries({ queryKey: ["/api/admin/products"] });
      qc.invalidateQueries({
        predicate: (q) =>
          typeof q.queryKey?.[0] === "string" &&
          (q.queryKey[0] as string).startsWith("/api/admin/products"),
      });
    },
  });
}

// Task #1589 — bulk-oversikt over alt-tekster på tvers av hele katalogen.
export interface ProductImageWithProductRow extends ProductImageRow {
  productName: string;
  productSlug: string;
}
export interface ProductImageAltCoverage {
  total: number;
  withAlt: number;
  missing: number;
}
export interface AllProductImagesResponse {
  images: ProductImageWithProductRow[];
  coverage: ProductImageAltCoverage;
  page: { limit: number; offset: number; returned: number };
}
export function useAllProductImages(opts?: {
  missingAltOnly?: boolean;
  search?: string;
  limit?: number;
  offset?: number;
}) {
  const params = new URLSearchParams();
  if (opts?.missingAltOnly) params.set("missingAlt", "1");
  const search = opts?.search?.trim();
  if (search) params.set("search", search);
  if (opts?.limit != null) params.set("limit", String(opts.limit));
  if (opts?.offset != null && opts.offset > 0) params.set("offset", String(opts.offset));
  const qs = params.toString();
  const url = `/api/admin/products/images/all${qs ? `?${qs}` : ""}`;
  return useQuery<AllProductImagesResponse>({
    queryKey: [url],
    queryFn: () => fetchJson<AllProductImagesResponse>(url),
  });
}

// Task #1589 — oppdater alt-tekst på et produktbilde uten at kalleren må
// vite produkt-id på forhånd (siden katalog-oversikten har det per rad).
// Invaliderer både katalog-oversikten og per-produkt-bildelisten.
export function useUpdateAnyProductImageAlt() {
  const qc = useQueryClient();
  return useMutation<ProductImageRow, Error, { productId: string; imageId: string; alt: string | null }>({
    mutationFn: async ({ productId, imageId, alt }) => {
      const res = await apiRequest("PATCH", `/api/admin/products/${productId}/images/${imageId}`, { alt });
      return res.json();
    },
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: [`/api/admin/products/${vars.productId}/images`] });
      qc.invalidateQueries({ predicate: (q) => {
        const k = q.queryKey?.[0];
        return typeof k === "string" && k.startsWith("/api/admin/products/images/all");
      } });
    },
  });
}

// Task #960 — be om AI-forslag til alt-tekst (lagrer ikke).
export function useSuggestProductImageAlt(productId: string) {
  return useMutation<{ alt: string }, Error, string>({
    mutationFn: async (imageId) => {
      const res = await apiRequest("POST", `/api/admin/products/${productId}/images/${imageId}/suggest-alt`);
      return res.json();
    },
  });
}

export function useDeleteProductImage(productId: string) {
  const qc = useQueryClient();
  return useMutation<{ ok: boolean }, Error, string>({
    mutationFn: async (imageId) => {
      const res = await apiRequest("DELETE", `/api/admin/products/${productId}/images/${imageId}`);
      return res.json();
    },
    onSuccess: () => invalidateProductImages(qc, productId),
  });
}

export interface ProductDetailInventory {
  sku: string;
  stockQuantity: number;
  lowStockThreshold: number;
  stockStatus: string;
  manageStock: boolean;
  expiresAt: string | null;
  lastSyncedAt: string | null;
}

export interface ProductDetailEconomics {
  introPrice: number;
  monthlyPrice: number;
  cogsPerUnit: number;
  shippingCostIntro: number;
  shippingCostRecurring: number;
  platformFeePercent: number;
  notes: string | null;
}

export interface ProductDetailImage {
  id: string;
  url: string;
  alt: string | null;
  isPrimary: boolean;
  sortOrder: number;
  createdAt: string;
}

export interface ProductDetail {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
  images: ProductDetailImage[];
  inventory: ProductDetailInventory | null;
  economics: ProductDetailEconomics | null;
  sales30d: { units: number; revenue: number; orders: number };
}

export class ProductDetailError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export interface ProductExtendedVariant {
  id: string;
  sku: string;
  productName: string;
  stockQuantity: number;
  lowStockThreshold: number;
  stockStatus: string;
  manageStock: boolean;
  priceOre: number | null;
}

export interface ProductExtendedInventoryRow {
  sku: string;
  warehouseCode: string;
  warehouseName: string;
  quantity: number;
  reserved: number;
  updatedAt: string;
  lowStock: boolean;
}

export interface ProductExtendedReview {
  id: string;
  ts: string;
  customerName: string;
  rating: number;
  title: string;
  content: string;
  status: string;
  verifiedPurchase: boolean;
}

export interface ProductExtendedPerformance {
  daily30: Array<{ day: string; units: number; revenue: number }>;
  daily90: Array<{ day: string; units: number; revenue: number }>;
  channels: Array<{ key: string; label: string; units: number; revenue: number; orders: number }>;
}

export interface ProductExtendedMovement {
  id: string;
  ts: string;
  sku: string;
  delta: number;
  reason: string;
  reference: string | null;
  notes: string | null;
  warehouseCode: string | null;
  warehouseName: string | null;
  performedBy: string | null;
}

export interface ProductExtended {
  productId: string;
  slug: string;
  variants: ProductExtendedVariant[];
  inventoryBreakdown: ProductExtendedInventoryRow[];
  recentMovements: ProductExtendedMovement[];
  stockHistory: Array<{ day: string; total: number }>;
  reviews: ProductExtendedReview[];
  performance: ProductExtendedPerformance;
}

export function useProductExtended(id: string | null | undefined) {
  return useQuery<ProductExtended>({
    queryKey: [`/api/admin/products/${id}/extended`],
    queryFn: () => fetchJson<ProductExtended>(`/api/admin/products/${encodeURIComponent(id!)}/extended`),
    enabled: Boolean(id),
  });
}

export function useProductDetail(id: string | null | undefined) {
  return useQuery<ProductDetail>({
    queryKey: [`/api/admin/products/${id}`],
    queryFn: async () => {
      const res = await fetch(`/api/admin/products/${encodeURIComponent(id!)}`, { credentials: "include" });
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new ProductDetailError(text || res.statusText, res.status);
      }
      return res.json() as Promise<ProductDetail>;
    },
    enabled: Boolean(id),
    retry: (count, err) => {
      if (err instanceof ProductDetailError && err.status === 404) return false;
      return count < 2;
    },
  });
}

export interface ActivityEvent {
  id: string;
  kind: "order" | "customer" | "review";
  ts: string;
  label: string;
  sub: string;
  hub: "nettbutikk" | "innhold";
  link: string;
}

// Task #2280 — Samlet aktivitetslogg ("Innsikt → Aktivitet").
export type ActivitySource =
  | "audit_logs"
  | "admin_audit_log"
  | "connector_audit_log"
  | "bundle_audit_log"
  | "ai_audit_logs"
  | "order_events";

export interface UnifiedActivityEvent {
  id: string;
  source: ActivitySource;
  occurredAt: string;
  actorType: "admin" | "system" | "ai" | "customer" | "connector" | "unknown";
  actorId: string | null;
  actorLabel: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  entityLabel: string | null;
  frontId: string | null;
  ipAddress: string | null;
  summary: string;
  details: Record<string, unknown> | null;
}

export interface UnifiedActivityResponse {
  events: UnifiedActivityEvent[];
  total: number;
  limit: number;
  offset: number;
  masked?: boolean;
}

export interface UnifiedActivityFilters {
  sources?: ActivitySource[];
  actorType?: string;
  actorId?: string;
  action?: string;
  entityType?: string;
  entityId?: string;
  frontId?: string;
  search?: string;
  startDate?: string;
  endDate?: string;
  limit?: number;
  offset?: number;
}

export function useUnifiedActivity(filters: UnifiedActivityFilters = {}) {
  const params = new URLSearchParams();
  if (filters.sources && filters.sources.length > 0) params.set("sources", filters.sources.join(","));
  if (filters.actorType) params.set("actorType", filters.actorType);
  if (filters.actorId) params.set("actorId", filters.actorId);
  if (filters.action) params.set("action", filters.action);
  if (filters.entityType) params.set("entityType", filters.entityType);
  if (filters.entityId) params.set("entityId", filters.entityId);
  if (filters.frontId) params.set("frontId", filters.frontId);
  if (filters.search) params.set("search", filters.search);
  if (filters.startDate) params.set("startDate", filters.startDate);
  if (filters.endDate) params.set("endDate", filters.endDate);
  if (typeof filters.limit === "number") params.set("limit", String(filters.limit));
  if (typeof filters.offset === "number") params.set("offset", String(filters.offset));
  const qs = params.toString();
  const url = `/api/admin/activity${qs ? `?${qs}` : ""}`;
  return useQuery<UnifiedActivityResponse>({
    queryKey: [url],
    queryFn: () => fetchJson<UnifiedActivityResponse>(url),
  });
}

export function buildUnifiedActivityCsvUrl(filters: UnifiedActivityFilters = {}): string {
  const params = new URLSearchParams();
  params.set("format", "csv");
  if (filters.sources && filters.sources.length > 0) params.set("sources", filters.sources.join(","));
  if (filters.actorType) params.set("actorType", filters.actorType);
  if (filters.actorId) params.set("actorId", filters.actorId);
  if (filters.action) params.set("action", filters.action);
  if (filters.entityType) params.set("entityType", filters.entityType);
  if (filters.entityId) params.set("entityId", filters.entityId);
  if (filters.frontId) params.set("frontId", filters.frontId);
  if (filters.search) params.set("search", filters.search);
  if (filters.startDate) params.set("startDate", filters.startDate);
  if (filters.endDate) params.set("endDate", filters.endDate);
  return `/api/admin/activity?${params.toString()}`;
}

export function useActivityStream(limit = 20) {
  const url = `/api/admin/activity-stream?limit=${limit}`;
  return useQuery<ActivityEvent[]>({
    queryKey: [url],
    queryFn: () => fetchJson<ActivityEvent[]>(url),
    // SSE-first: slå av intervall-polling når dashboard-stream er åpen.
    refetchInterval: () => (isDashboardLiveConnected() ? false : 15000),
  });
}

export interface DailyBucket {
  day: string;
  label: string;
  revenue: number;
  orders: number;
  completed: number;
  pending: number;
  cancelled: number;
}

export interface DailySnapshot {
  today: DailyBucket;
  yesterday: DailyBucket;
  buckets: DailyBucket[];
  days: number;
}

// Task #608 — Pulse-toppen: Konverteringsrate
// Task #613 — utvidet med previous + deltaPct for trend-pil mot forrige periode.
export interface ConversionRateSnapshot {
  windowDays: number;
  ga4Connected: boolean;
  ga4PropertyId: string | null;
  sessions: number;
  completedOrders: number;
  conversionRate: number | null;
  awaitingFirstSync: boolean;
  previous: {
    sessions: number;
    completedOrders: number;
    conversionRate: number | null;
  } | null;
  deltaPct: number | null;
}

export function useConversionRate(days = 30) {
  const url = `/api/analytics/conversion-rate?days=${days}`;
  return useQuery<ConversionRateSnapshot>({
    queryKey: [url],
    queryFn: () => fetchJson<ConversionRateSnapshot>(url),
    refetchInterval: 60_000,
  });
}

// Task #608 — Pulse-toppen: Gjenkjøpsandel
// Task #613 — utvidet med previous + deltaPct for trend-pil mot forrige periode.
export interface RepurchaseSnapshot {
  windowDays: number;
  totalCustomers: number;
  repeatCustomers: number;
  repurchaseRate: number | null;
  ordersWithoutCustomerId: number;
  previous: {
    totalCustomers: number;
    repeatCustomers: number;
    repurchaseRate: number | null;
  } | null;
  deltaPct: number | null;
}

export function useRepurchaseRate(days = 90) {
  const url = `/api/analytics/repurchase-rate?days=${days}`;
  return useQuery<RepurchaseSnapshot>({
    queryKey: [url],
    queryFn: () => fetchJson<RepurchaseSnapshot>(url),
    refetchInterval: 60_000,
  });
}

export function useDailySnapshot(days = 7, endDate?: string) {
  const params = new URLSearchParams({ days: String(days) });
  if (endDate) params.set("endDate", endDate);
  const url = `/api/analytics/daily-snapshot?${params.toString()}`;
  return useQuery<DailySnapshot>({
    queryKey: [url],
    queryFn: () => fetchJson<DailySnapshot>(url),
    // SSE-first: dashboard-stream invaliderer denne aktivt; polling er
    // kun fall-back når SSE er nede.
    refetchInterval: () => (isDashboardLiveConnected() ? false : 30000),
  });
}

export interface TopProductTrendPoint {
  day: string;
  units: number;
  revenue: number;
}

export interface TopProductRow {
  id: string;
  name: string;
  slug: string;
  category: string;
  units: number;
  revenue: number;
  trend: TopProductTrendPoint[];
  stockStatus: "unknown" | "ok" | "low" | "out";
}

export interface TopProductsResponse {
  range: string;
  days: number;
  products: TopProductRow[];
}

export function useTopProducts(opts?: { range?: "today" | "week" | "month"; limit?: number }) {
  const params = new URLSearchParams();
  params.set("range", opts?.range ?? "week");
  if (opts?.limit) params.set("limit", String(opts.limit));
  const url = `/api/analytics/top-products?${params.toString()}`;
  return useQuery<TopProductsResponse>({
    queryKey: [url],
    queryFn: () => fetchJson<TopProductsResponse>(url),
  });
}

export interface ChannelSplitRow {
  channel: string;
  orders: number;
  revenue: number;
  share: number;
  deltaRevenue: number;
}

export interface ChannelSplitResponse {
  days: number;
  totalOrders: number;
  totalRevenue: number;
  channels: ChannelSplitRow[];
}

export function useChannelSplit(days = 30) {
  const url = `/api/analytics/channel-split?days=${days}`;
  return useQuery<ChannelSplitResponse>({
    queryKey: [url],
    queryFn: () => fetchJson<ChannelSplitResponse>(url),
  });
}

// Task #922 — Per-produkt konverteringstrakt (View → Cart → Purchase).
// Drives av `storefront_product_events` + `order_items` på server-siden
// og brukes av Salgs-rapporten for å vise hvilke produkter som tiltrekker
// trafikk men ikke konverterer.
export interface ProductFunnelRow {
  productSlug: string;
  productName: string;
  views: number;
  addToCarts: number;
  beginCheckouts: number;
  purchases: number;
  viewToCartRate: number | null;
  cartToPurchaseRate: number | null;
  viewToPurchaseRate: number | null;
}

export interface ProductFunnelResponse {
  days: number;
  totalViews: number;
  totalAddToCarts: number;
  totalPurchases: number;
  rows: ProductFunnelRow[];
}

export function useProductFunnel(days = 30) {
  const url = `/api/analytics/product-funnel?days=${days}`;
  return useQuery<ProductFunnelResponse>({
    queryKey: [url],
    queryFn: () => fetchJson<ProductFunnelResponse>(url),
  });
}

// Task #1411 — Scroll-engasjement per produkt. Viser hvor stor andel av
// produkt-besøkene som leste til 50 % og 90 % av siden, slik at
// innholds-teamet kan finne produkt-sider som "bouncer" tidlig.
export interface ProductScrollRow {
  productSlug: string;
  productName: string;
  views: number;
  scroll50: number;
  scroll90: number;
  scroll50Rate: number | null;
  scroll90Rate: number | null;
}

export interface ProductScrollResponse {
  days: number;
  totalViews: number;
  totalScroll50: number;
  totalScroll90: number;
  rows: ProductScrollRow[];
}

export function useProductScrollEngagement(opts: {
  days?: number;
  from?: string;
  to?: string;
} = {}) {
  const params = new URLSearchParams();
  if (opts.from) params.set("from", opts.from);
  if (opts.to) params.set("to", opts.to);
  if (!opts.from && !opts.to) params.set("days", String(opts.days ?? 30));
  const url = `/api/analytics/product-scroll-engagement?${params.toString()}`;
  return useQuery<ProductScrollResponse>({
    queryKey: [url],
    queryFn: () => fetchJson<ProductScrollResponse>(url),
    // Tallene oppdateres når nye events kommer inn — refetch periodisk
    // så panelet føles "live" uten manuell refresh.
    refetchInterval: 60_000,
  });
}

// Task #1514 — Scroll-engasjement per artikkel. Speiler
// `useProductScrollEngagement`, men aggregerer over `view_article*`-events
// for at innholds-teamet kan rangere artikler etter "lese-fullføring".
export interface ArticleScrollRow {
  articleSlug: string;
  articleTitle: string;
  views: number;
  scroll50: number;
  scroll90: number;
  scroll50Rate: number | null;
  scroll90Rate: number | null;
}

export interface ArticleScrollResponse {
  days: number;
  totalViews: number;
  totalScroll50: number;
  totalScroll90: number;
  rows: ArticleScrollRow[];
}

export function useArticleScrollEngagement(opts: {
  days?: number;
  from?: string;
  to?: string;
} = {}) {
  const params = new URLSearchParams();
  if (opts.from) params.set("from", opts.from);
  if (opts.to) params.set("to", opts.to);
  if (!opts.from && !opts.to) params.set("days", String(opts.days ?? 30));
  const url = `/api/analytics/article-scroll-engagement?${params.toString()}`;
  return useQuery<ArticleScrollResponse>({
    queryKey: [url],
    queryFn: () => fetchJson<ArticleScrollResponse>(url),
    refetchInterval: 60_000,
  });
}

export interface InventoryAlert {
  productId: string;
  productName: string;
  slug: string;
  stock: number;
  threshold: number;
  severity: "low" | "out" | "expiring";
}

export interface InventoryAlertsResponse {
  synced: boolean;
  alerts: InventoryAlert[];
  lastSyncedAt: string | null;
  message?: string;
}

export function useInventoryAlerts() {
  return useQuery<InventoryAlertsResponse>({
    queryKey: ["/api/admin/inventory/alerts"],
    queryFn: () => fetchJson<InventoryAlertsResponse>("/api/admin/inventory/alerts"),
  });
}

export interface ContentStats {
  totalArticles: number;
  published: number;
  drafts: number;
  queued: number;
  needsReview: number;
  lastPublished: { title: string; slug: string; publishedAt: string | null } | null;
}

export function useContentStats() {
  return useQuery<ContentStats>({
    queryKey: ["/api/admin/content/stats"],
    queryFn: () => fetchJson<ContentStats>("/api/admin/content/stats"),
    refetchInterval: 30_000,
  });
}

// --- Innholds-studio co-pilot (Task #1136) ---
export interface EditorialBrief {
  date: string;
  headline: string;
  bullets: string[];
  recommendedAction: { label: string; href: string } | null;
  generatedAt: string;
}

export function useEditorialBrief() {
  return useQuery<EditorialBrief>({
    queryKey: ["/api/admin/content/editorial-brief"],
    queryFn: () => fetchJson<EditorialBrief>("/api/admin/content/editorial-brief"),
    staleTime: 5 * 60_000,
  });
}

export interface AiActivityItem {
  id: string;
  type: string;
  title: string;
  consequenceText: string;
  executedAt: string | null;
  revertedAt: string | null;
  status: string;
  reversalToken: string | null;
  revertable: boolean;
  revertWindowRemainingMs: number;
}

export interface AiActivityResponse {
  items: AiActivityItem[];
  revertWindowMs: number;
}

export function useContentAiActivity() {
  return useQuery<AiActivityResponse>({
    queryKey: ["/api/admin/content/ai-activity"],
    queryFn: () => fetchJson<AiActivityResponse>("/api/admin/content/ai-activity"),
    refetchInterval: 60_000,
  });
}

export interface TopicGap {
  categoryId: string;
  categoryName: string;
  categorySlug: string;
  articleCount: number;
  views30d: number;
  suggestedKeyword: string | null;
}

export function useContentTopicGaps() {
  return useQuery<{ gaps: TopicGap[] }>({
    queryKey: ["/api/admin/content/topic-gaps"],
    queryFn: () => fetchJson<{ gaps: TopicGap[] }>("/api/admin/content/topic-gaps"),
    staleTime: 10 * 60_000,
  });
}

export interface AiQueueAnomaly {
  anomaly: boolean;
  oldestAgeMinutes: number;
  oldestSince: string | null;
}

export function useContentAiQueueAnomaly() {
  return useQuery<AiQueueAnomaly>({
    queryKey: ["/api/admin/content/ai-queue-anomaly"],
    queryFn: () => fetchJson<AiQueueAnomaly>("/api/admin/content/ai-queue-anomaly"),
    refetchInterval: 60_000,
  });
}

export interface JobStatus {
  name: string;
  lastRunAt: string | null;
  lastSuccessAt: string | null;
  lastResult: string | null;
  lastError: string | null;
  ageMinutes: number | null;
}

export function useContentJobStatus() {
  return useQuery<{ jobs: JobStatus[] }>({
    queryKey: ["/api/admin/content/job-status"],
    queryFn: () => fetchJson<{ jobs: JobStatus[] }>("/api/admin/content/job-status"),
    refetchInterval: 60_000,
  });
}

// Task #2208 — AI-forslag-cachen sin treff-rate (server-side L1+L2-cache
// foran gpt-4o-mini for artikkel-editoren). Vises som widget i innholds-
// studio så redaktørene ser hvor mye cachen sparer.
export interface SuggestionCacheStats {
  hitsL1: number;
  hitsL2: number;
  misses: number;
  hitRate: number;
  l1Size: number;
  resetAt: string;
}

export function useSuggestionCacheStats() {
  return useQuery<SuggestionCacheStats>({
    queryKey: ["/api/admin/ai/suggestion-cache-stats"],
    queryFn: () => fetchJson<SuggestionCacheStats>("/api/admin/ai/suggestion-cache-stats"),
    refetchInterval: 30_000,
  });
}

// Task #2213 — historisk treff-rate for sparkline.
export interface SuggestionCacheHistoryPoint {
  t: string;
  hitsL1: number;
  hitsL2: number;
  misses: number;
  hitRate: number;
}

export interface SuggestionCacheHistoryResponse {
  range: "24h" | "7d";
  points: SuggestionCacheHistoryPoint[];
}

export function useSuggestionCacheHistory(range: "24h" | "7d" = "24h") {
  return useQuery<SuggestionCacheHistoryResponse>({
    queryKey: ["/api/admin/ai/suggestion-cache-stats/history", range],
    queryFn: () =>
      fetchJson<SuggestionCacheHistoryResponse>(
        `/api/admin/ai/suggestion-cache-stats/history?range=${range}`,
      ),
    refetchInterval: 5 * 60_000,
  });
}

// Task #2087/#2092 — kvalitets-baserte forslag for Innholds-studio
// (low_quality_articles, missing_alt_text, dead_internal_links,
// low_scroll_articles). Backend: server/routes/content-copilot.ts.
export type ContentSuggestionType =
  | "low_quality_articles"
  | "missing_alt_text"
  | "dead_internal_links"
  | "low_scroll_articles";

export interface ContentSuggestionExample {
  id: string;
  title: string;
  slug: string;
}

export interface ContentSuggestion {
  type: ContentSuggestionType;
  title: string;
  description: string;
  count: number;
  articleIds: string[];
  examples: ContentSuggestionExample[];
  metric?: Record<string, number>;
}

export interface ContentSuggestionsResponse {
  suggestions: ContentSuggestion[];
  availableTypes: ContentSuggestionType[];
  generatedAt: string;
}

export function useContentSuggestions() {
  return useQuery<ContentSuggestionsResponse>({
    queryKey: ["/api/admin/content/suggestions"],
    queryFn: () => fetchJson<ContentSuggestionsResponse>("/api/admin/content/suggestions"),
    staleTime: 5 * 60_000,
  });
}

// Task #1139 — «Neste 24t»-tidslinje på Innholds-flyt.
export type ContentUpcomingRisk = "missing_hero" | "missing_sources" | "missing_factcheck";

export interface ContentUpcomingItem {
  id: string;
  type: "scheduled" | "ai_queue_eta" | "autofill_planned";
  title: string;
  eta: string;
  articleId: string | null;
  planItemId: string | null;
  slug: string | null;
  risks: ContentUpcomingRisk[];
}

export interface ContentUpcomingResponse {
  windowHours: number;
  now: string;
  horizon: string;
  items: ContentUpcomingItem[];
}

export function useContentUpcoming(hours: number = 24) {
  const url = `/api/admin/content/upcoming?hours=${hours}`;
  return useQuery<ContentUpcomingResponse>({
    queryKey: [url],
    queryFn: () => fetchJson<ContentUpcomingResponse>(url),
    refetchInterval: 60_000,
  });
}

// Task #1138 — Auto-fyll AI-kø fra SEO-radar og cluster-gap.
export interface ContentAutoFillSettingsDto {
  id: string;
  enabled: boolean;
  threshold: number;
  dailyCap: number;
  monthlyBudgetNok: number;
  sourcesEnabled: { seoGap?: boolean; clusterGap?: boolean; seasonal?: boolean };
  updatedAt: string;
  budget?: { ok: boolean; spentNok: number; capNok: number; remainingNok: number };
}

export interface ContentAutoFillRecentEntryDto {
  source: string;
  topic: string;
  reason: string;
}

export function useContentAutoFillSettings() {
  return useQuery<ContentAutoFillSettingsDto>({
    queryKey: ["/api/admin/content/autofill/settings"],
    queryFn: () => fetchJson<ContentAutoFillSettingsDto>("/api/admin/content/autofill/settings"),
  });
}

export interface ContentAutoFillTodayItem {
  id: string;
  source: string;
  topic: string;
  planItemId: string | null;
  articleId: string | null;
  status: string;
  createdAt: string;
}

export function useContentAutoFillToday() {
  return useQuery<{ count: number; items: ContentAutoFillTodayItem[] }>({
    queryKey: ["/api/admin/content/autofill/today"],
    queryFn: () => fetchJson<{ count: number; items: ContentAutoFillTodayItem[] }>("/api/admin/content/autofill/today"),
    refetchInterval: 60_000,
  });
}

export interface ContentAutoFillRecentDto {
  planItemIds: string[];
  articleIds: string[];
  byPlanItemId: Record<string, ContentAutoFillRecentEntryDto>;
  byArticleId: Record<string, ContentAutoFillRecentEntryDto>;
}

export function useContentAutoFillRecent() {
  return useQuery<ContentAutoFillRecentDto>({
    queryKey: ["/api/admin/content/autofill/recent"],
    queryFn: () => fetchJson<ContentAutoFillRecentDto>("/api/admin/content/autofill/recent"),
    staleTime: 5 * 60_000,
  });
}

export interface ContentVolumePoint {
  month: string;
  generated: number;
  published: number;
}

// Task #407 — Felles tidsvindu-velger for Innholds-studio-grafene.
export type ContentWindowKey = "7d" | "30d" | "90d" | "12mnd";

export function contentWindowToVolumeQuery(windowKey: ContentWindowKey): string {
  switch (windowKey) {
    case "7d":
      return "days=7";
    case "30d":
      return "days=30";
    case "90d":
      return "days=90";
    case "12mnd":
    default:
      return "months=12";
  }
}

export function contentWindowToDays(windowKey: ContentWindowKey): number {
  switch (windowKey) {
    case "7d":
      return 7;
    case "30d":
      return 30;
    case "90d":
      return 90;
    case "12mnd":
    default:
      return 365;
  }
}

export function contentWindowLabel(windowKey: ContentWindowKey): string {
  switch (windowKey) {
    case "7d":
      return "siste 7 dager";
    case "30d":
      return "siste 30 dager";
    case "90d":
      return "siste 90 dager";
    case "12mnd":
    default:
      return "siste 12 mnd";
  }
}

export function useContentVolume(arg: number | ContentWindowKey = 12) {
  const query = typeof arg === "string"
    ? contentWindowToVolumeQuery(arg)
    : `months=${arg}`;
  const url = `/api/admin/content/analytics/volume?${query}`;
  return useQuery<ContentVolumePoint[]>({
    queryKey: [url],
    queryFn: () => fetchJson<ContentVolumePoint[]>(url),
  });
}

export interface ContentTypeRow {
  type: string;
  label: string;
  count: number;
}

export function useContentTypes() {
  return useQuery<ContentTypeRow[]>({
    queryKey: ["/api/admin/content/analytics/types"],
    queryFn: () => fetchJson<ContentTypeRow[]>("/api/admin/content/analytics/types"),
  });
}

export interface ContentPublishedThisWeekRow {
  // Task #407 — `day` er nå en fri etikett-streng (ukedag-kode for 7d-vinduer,
  // "DD.MM" for daglig/ukentlig bucketing, kort månedsnavn for >90d).
  day: string;
  count: number;
}

export function useContentPublishedThisWeek(windowKey?: ContentWindowKey) {
  const days = windowKey ? contentWindowToDays(windowKey) : 7;
  const url = `/api/admin/content/analytics/published-this-week?days=${days}`;
  return useQuery<ContentPublishedThisWeekRow[]>({
    queryKey: [url],
    queryFn: () => fetchJson<ContentPublishedThisWeekRow[]>(url),
  });
}

export interface ContentTopPerformer {
  articleId: string;
  title: string;
  slug: string;
  views7d: number;
  ctr7d: number;
  conversions7d: number;
}

export function useContentTopPerformers(limit: number = 5, windowKey?: ContentWindowKey) {
  const days = windowKey ? contentWindowToDays(windowKey) : 7;
  const url = `/api/admin/content/analytics/top-performers?limit=${limit}&days=${days}`;
  return useQuery<ContentTopPerformer[]>({
    queryKey: [url],
    queryFn: () => fetchJson<ContentTopPerformer[]>(url),
  });
}

export interface MarketingStats {
  activeCampaigns: number;
  openAds: number;
  totalSpend30d: number;
  roas: number;
  cumulativeRevenue: number;
  totalConversions: number;
  activeEmailFlows: number;
}

export function useMarketingStats() {
  return useQuery<MarketingStats>({
    queryKey: ["/api/admin/marketing/stats"],
    queryFn: () => fetchJson<MarketingStats>("/api/admin/marketing/stats"),
  });
}

export interface AdCampaign {
  id: string;
  name: string;
  platform: string;
  campaignType?: string | null;
  objective?: string | null;
  status: string;
  budget: number | null;
  spent: number | null;
  startDate: string | null;
  endDate: string | null;
  createdAt: string;
  updatedAt: string;
  sourceCampaignId?: string | null;
  // Task #2116 — Brukes i KampanjeDetalj for å vite hvilken front
  // kampanjen ligger på når «Publiser til andre fronts»-dialogen åpnes.
  frontId?: string | null;
  goalType?: string | null;
  goalValue?: number | null;
}

export function useAdCampaigns() {
  return useQuery<AdCampaign[]>({
    queryKey: ["/api/admin/ads/campaigns"],
    queryFn: () => fetchJson<AdCampaign[]>("/api/admin/ads/campaigns"),
  });
}

export function useAdCampaign(id: string | null | undefined) {
  return useQuery<AdCampaign>({
    queryKey: [`/api/admin/ads/campaigns/${id}`],
    queryFn: () => fetchJson<AdCampaign>(`/api/admin/ads/campaigns/${id}`),
    enabled: !!id,
  });
}

export interface AdCreative {
  id: string;
  campaignId: string;
  name: string;
  headline: string | null;
  primaryText: string | null;
  description: string | null;
  callToAction: string | null;
  imageUrl: string | null;
  imagePath: string | null;
  landingPageUrl: string | null;
  aiGenerated: boolean;
  copyFramework: string | null;
  status: string;
  // Task #2113 — Utgående publisering. Settes når kreativen har blitt
  // pushet til Meta/Google. Disse vises i UI som status-pill +
  // ekstern-lenke i Annonser-grid'et.
  externalPlatform: string | null;
  externalAdId: string | null;
  externalCampaignId: string | null;
  publishedAt: string | null;
  publishedBy: string | null;
  publishStatus: string | null;
  publishError: string | null;
  createdAt: string;
  updatedAt: string;
}

// Task #2113 — Utgående publisering av en intern kreativ til Meta /
// Google Ads. Returnerer ekstern annonse-ID + status-streng som
// admin-UI viser inline. Feilmeldinger fra adapteren kommer som norsk
// streng i `Error.message` (server lokaliserer dem allerede).
export interface PublishAdCreativeInput {
  creativeId: string;
  platform: "meta" | "google";
  externalCampaignId: string;
  externalAdsetId?: string;
  variantId?: string;
}
export interface PublishAdCreativeResult {
  success: boolean;
  externalAdId: string;
  externalCampaignId: string;
  externalUrl: string | null;
  status: string;
}
export function usePublishAdCreative() {
  const qc = useQueryClient();
  return useMutation<PublishAdCreativeResult, Error, PublishAdCreativeInput>({
    mutationFn: async ({ creativeId, ...body }) => {
      const res = await apiRequest("POST", `/api/admin/ads/creatives/${creativeId}/publish`, body);
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/ads/creatives"], exact: false });
      qc.invalidateQueries({ queryKey: ["/api/admin/ads/variants"], exact: false });
    },
  });
}

// Task #2125 — Pause / aktivér en allerede publisert kreativ via
// plattform-API'en (Meta/Google). Brukes fra Annonse-kortet i admin slik
// at redaktør kan stoppe en brennende annonse uten å logge inn i Ads
// Manager. Server-route oppdaterer `publishStatus` og audit-logger
// handlingen, så vi invaliderer creative-listen for friske status-piller.
export interface ChangePublishedAdStatusResult {
  success: boolean;
  externalAdId: string;
  status: string;
  creative: AdCreative;
}
export function usePauseAdCreative() {
  const qc = useQueryClient();
  return useMutation<ChangePublishedAdStatusResult, Error, { creativeId: string }>({
    mutationFn: async ({ creativeId }) => {
      const res = await apiRequest("POST", `/api/admin/ads/creatives/${creativeId}/pause`, {});
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/ads/creatives"], exact: false });
    },
  });
}
export function useResumeAdCreative() {
  const qc = useQueryClient();
  return useMutation<ChangePublishedAdStatusResult, Error, { creativeId: string }>({
    mutationFn: async ({ creativeId }) => {
      const res = await apiRequest("POST", `/api/admin/ads/creatives/${creativeId}/resume`, {});
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/ads/creatives"], exact: false });
    },
  });
}

// Task #2131 — Manuell "Sjekk status nå"-poll for én publisert kreativ.
// Backend rate-limiter til én per kreativ per 60s og returnerer 429 med
// `retryAfter` (sek) hvis vi spammer. Ved suksess invaliderer vi
// creative-listen så pillen reflekterer ny review-status umiddelbart.
export interface RefreshAdCreativeStatusResult {
  success: boolean;
  changed: boolean;
  status: string;
  previousStatus: string | null;
  rawStatus: string | null;
  reviewMessage: string | null;
}
export function useRefreshAdCreativeStatus() {
  const qc = useQueryClient();
  return useMutation<RefreshAdCreativeStatusResult, Error, { creativeId: string }>({
    mutationFn: async ({ creativeId }) => {
      const res = await apiRequest("POST", `/api/admin/ads/creatives/${creativeId}/refresh-status`, {});
      return res.json();
    },
    onSuccess: (data) => {
      if (data.changed) {
        qc.invalidateQueries({ queryKey: ["/api/admin/ads/creatives"], exact: false });
      }
    },
  });
}

// Task #2130 — Review-historikk for én kreativ. Brukes av popover på
// status-pillen i Annonser-grid'et for å vise tidslinje av status-
// overganger fra `ad-publish-status-sync`-jobben.
export interface AdReviewHistoryItem {
  id: string;
  at: string;
  action: string;
  previousStatus: string | null;
  nextStatus: string | null;
  rawStatus: string | null;
  reviewMessage: string | null;
  platform: string | null;
  adminUser: string | null;
}
export interface AdReviewHistoryResponse {
  creativeId: string;
  items: AdReviewHistoryItem[];
}
export function useAdReviewHistory(creativeId: string | null, enabled: boolean) {
  const url = creativeId ? `/api/admin/ads/creatives/${creativeId}/review-history` : "";
  return useQuery<AdReviewHistoryResponse>({
    queryKey: [url],
    queryFn: () => fetchJson<AdReviewHistoryResponse>(url),
    enabled: enabled && Boolean(creativeId),
  });
}

export function useAdCreatives(opts?: { campaignId?: string }) {
  const params = new URLSearchParams();
  if (opts?.campaignId) params.set("campaignId", opts.campaignId);
  const qs = params.toString();
  const url = `/api/admin/ads/creatives${qs ? `?${qs}` : ""}`;
  return useQuery<AdCreative[]>({
    queryKey: [url],
    queryFn: () => fetchJson<AdCreative[]>(url),
  });
}

export interface AdVariant {
  id: string;
  creativeId: string;
  campaignId: string;
  variantLabel: string | null;
  headline: string | null;
  primaryText: string | null;
  description: string | null;
  callToAction: string | null;
  imageUrl: string | null;
  utmContent: string | null;
  trackingUrl: string | null;
  impressions: number | null;
  clicks: number | null;
  spend: number | null;
  conversions: number | null;
  revenue: number | null;
  ctr: number | null;
  cpa: number | null;
  roas: number | null;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export function useAdVariants(opts?: { campaignId?: string; creativeId?: string }) {
  const params = new URLSearchParams();
  if (opts?.campaignId) params.set("campaignId", opts.campaignId);
  if (opts?.creativeId) params.set("creativeId", opts.creativeId);
  const qs = params.toString();
  const url = `/api/admin/ads/variants${qs ? `?${qs}` : ""}`;
  return useQuery<AdVariant[]>({
    queryKey: [url],
    queryFn: () => fetchJson<AdVariant[]>(url),
  });
}

export interface AttributionTouchRow {
  source: string;
  orders: number;
  revenue: number;
}

export interface AttributionTimeRow {
  source: string;
  avgSeconds: number;
  conversions: number;
}

export interface AttributionReturnRow {
  source: string;
  totalVisitors: number;
  returningVisitors: number;
  returnRate: number;
}

export interface AttributionResponse {
  firstTouch: AttributionTouchRow[];
  lastTouch: AttributionTouchRow[];
  timeToConvert: AttributionTimeRow[];
  returnRate: AttributionReturnRow[];
}

export function useAttribution(days = 30) {
  const url = `/api/analytics/attribution?days=${days}`;
  return useQuery<AttributionResponse>({
    queryKey: [url],
    queryFn: () => fetchJson<AttributionResponse>(url),
  });
}

// Task #1160 — SEO & LLM trafikk-til-konvertering-rapport.
// Aggregerer SEO + LLM-trafikk og kobler dem mot ordrer slik at vi ser
// hvilke AI-plattformer og artikler som faktisk bidrar til salg.
export interface TrafficConversionStripe {
  seoSessions: number;
  llmSessions: number;
  seoConversions: number;
  llmConversions: number;
  seoRevenue: number;
  llmRevenue: number;
  deltas: {
    seoSessions: number | null;
    llmSessions: number | null;
    seoConversions: number | null;
    llmConversions: number | null;
    seoRevenue: number | null;
    llmRevenue: number | null;
  };
}
export interface TrafficConversionChannel {
  channel: string;
  group: "seo" | "llm" | "annet";
  sessions: number;
  conversions: number;
  conversionRate: number;
  revenue: number;
  aov: number;
}
export interface TrafficConversionPage {
  pageUrl: string;
  primarySource: "seo" | "llm" | "annet";
  primaryChannel: string;
  sessions: number;
  conversions: number;
  revenue: number;
  keywords: { query: string; clicks: number }[];
}
export interface TrafficConversionLlm {
  platform: string;
  sessions: number;
  conversions: number;
  conversionRate: number;
  revenue: number;
  vsOrganicConversionRate: number | null;
  topPages: { pageUrl: string; sessions: number; conversions: number; revenue: number }[];
  topReferrerFragments: { fragment: string; sessions: number }[];
}
export interface TrafficConversionDailyPoint {
  date: string;
  seoSessions: number;
  llmSessions: number;
  otherSessions: number;
  seoConversions: number;
  llmConversions: number;
  seoRevenue: number;
  llmRevenue: number;
}
export interface TrafficConversionResponse {
  windowDays: number;
  topStripe: TrafficConversionStripe;
  channelSplit: TrafficConversionChannel[];
  topPages: TrafficConversionPage[];
  llmDeepDive: TrafficConversionLlm[];
  dailyTrend: TrafficConversionDailyPoint[];
  // Task #1163 — fronten rapporten ble filtrert på (null = alle fronter,
  // kun mulig for super-admin).
  frontId?: string | null;
}

export function useTrafficConversion(days = 30, frontId?: string | null) {
  // Task #1163 — `frontId` styrer multi-tenant-filteret. `undefined` lar
  // backend velge basert på sesjonen (vanlig admin); `null`/"all" tvinger
  // "alle fronter" (kun honorert for super-admin); ellers en konkret id.
  const params = new URLSearchParams({ days: String(days) });
  if (frontId === null) params.set("frontId", "all");
  else if (typeof frontId === "string" && frontId.length > 0) params.set("frontId", frontId);
  const url = `/api/analytics/traffic-conversion?${params.toString()}`;
  return useQuery<TrafficConversionResponse>({
    queryKey: [url],
    queryFn: () => fetchJson<TrafficConversionResponse>(url),
  });
}

export interface EmailTemplateRow {
  type: string;
  name: string;
  subject: string;
  htmlContent: string;
  designJson: unknown;
  variables: string[];
  isActive: boolean;
  isCustomized: boolean;
  updatedAt: string | null;
}

export function useEmailTemplates() {
  return useQuery<EmailTemplateRow[]>({
    queryKey: ["/api/admin/email-templates"],
    queryFn: () => fetchJson<EmailTemplateRow[]>("/api/admin/email-templates"),
  });
}

export interface CreativeProjectRow {
  id: string;
  name: string;
  brief: unknown;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export function useCreativeProjects() {
  return useQuery<CreativeProjectRow[]>({
    queryKey: ["/api/admin/studio/projects"],
    queryFn: () => fetchJson<CreativeProjectRow[]>("/api/admin/studio/projects"),
  });
}

export interface ReportRow {
  id: string;
  title: string;
  prompt: string;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export function useReports() {
  return useQuery<ReportRow[]>({
    queryKey: ["/api/admin/reports"],
    queryFn: () => fetchJson<ReportRow[]>("/api/admin/reports"),
  });
}

export type IntegrationStatusBucket = "live" | "ok" | "warn" | "down";

export interface IntegrationsPlatform {
  platform: string;
  status: string;
  bucket: IntegrationStatusBucket;
  consecutiveErrors: number;
  lastSyncAt: string | null;
  lastSuccessfulSync: string | null;
}

export interface IntegrationsStats {
  statusCounts: Record<IntegrationStatusBucket, number>;
  platformStatusCounts: Record<IntegrationStatusBucket, number>;
  webhookStatusCounts: Record<IntegrationStatusBucket, number>;
  platforms: IntegrationsPlatform[];
  webhooksTotal: number;
  webhooksActive: number;
  syncErrors24h: number;
  lastSync: { syncType: string; status: string; startedAt: string | null } | null;
}

export function useIntegrationsStats() {
  return useQuery<IntegrationsStats>({
    queryKey: ["/api/admin/integrations/stats"],
    queryFn: () => fetchJson<IntegrationsStats>("/api/admin/integrations/stats"),
  });
}

export interface SystemStats {
  unreadNotifications: number;
  auditEvents24h: number;
  automationsActive: number;
  autopilot: { enabled: boolean; lastRunAt: string | null; nextRunAt: string | null };
  latestAudit: { action: string; entityType: string; adminUser: string; createdAt: string | null } | null;
}

export function useSystemStats() {
  return useQuery<SystemStats>({
    queryKey: ["/api/admin/system/stats"],
    queryFn: () => fetchJson<SystemStats>("/api/admin/system/stats"),
  });
}

// --- Admin: webhooks, API keys, sites (from HEAD) ---
export interface AdminWebhookRow {
  id: string;
  name: string;
  url: string;
  events: string[] | null;
  isActive: boolean;
  lastTriggeredAt: string | null;
  failureCount: number;
  createdAt: string;
}

export function useAdminWebhooks() {
  return useQuery<AdminWebhookRow[]>({
    queryKey: ["/api/admin/webhooks"],
    queryFn: () => fetchJson<AdminWebhookRow[]>("/api/admin/webhooks"),
  });
}

export interface AdminWebhookDelivery {
  id: string;
  webhookId: string;
  event: string;
  payload: string;
  responseStatus: number | null;
  responseBody: string | null;
  success: boolean;
  attemptCount: number;
  createdAt: string;
}

export function useAdminWebhookDeliveries(webhookId: string | null) {
  return useQuery<AdminWebhookDelivery[]>({
    queryKey: [`/api/admin/webhooks/${webhookId}/deliveries`],
    queryFn: () =>
      fetchJson<AdminWebhookDelivery[]>(
        `/api/admin/webhooks/${webhookId}/deliveries`,
      ),
    enabled: !!webhookId,
  });
}

export interface AdminApiKeyRow {
  id: string;
  name: string;
  keyPrefix: string;
  permissions: string[] | null;
  rateLimit: number | null;
  isActive: boolean;
  lastUsedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export function useAdminApiKeys() {
  return useQuery<AdminApiKeyRow[]>({
    queryKey: ["/api/admin/api-keys"],
    queryFn: () => fetchJson<AdminApiKeyRow[]>("/api/admin/api-keys"),
  });
}

export interface AdminSiteRow {
  id: string;
  name: string;
  displayName: string | null;
  siteType: string | null;
  baseUrl: string;
  themeColor: string | null;
  isActive: boolean | null;
  createdAt: string;
  updatedAt: string;
}

export function useAdminSites() {
  return useQuery<AdminSiteRow[]>({
    queryKey: ["/api/admin/sites"],
    queryFn: () => fetchJson<AdminSiteRow[]>("/api/admin/sites"),
  });
}

// --- Innhold: articles (Task #160) ---
export interface ArticleSummary {
  id: string;
  title: string;
  slug: string;
  status: string;
  excerpt: string | null;
  publishedAt: string | null;
  views: number | null;
  categoryId: string | null;
  featuredImageUrl: string | null;
  featuredImageAlt: string | null;
  authorId: string | null;
  createdAt: string;
  updatedAt: string;
  keywords: string[] | null;
  metaTitle: string | null;
  metaDescription: string | null;
  imageStatus: string | null;
  deletedAt: string | null;
  scheduledAt: string | null;
  unpublishAt: string | null;
  seoScore: number | null;
  readabilityScore: number | null;
  aiQualityScore: number | null;
  sourceArticleId: string | null;
}

export interface ArticleDetail extends ArticleSummary {
  content: string | null;
  articleInternalLinks: unknown[] | null;
}

export function useArticles(opts?: { status?: string; categoryId?: string; limit?: number }) {
  const params = new URLSearchParams();
  if (opts?.status) params.set("status", opts.status);
  if (opts?.categoryId) params.set("categoryId", opts.categoryId);
  if (opts?.limit) params.set("limit", String(opts.limit));
  const qs = params.toString();
  const url = `/api/articles${qs ? `?${qs}` : ""}`;
  return useQuery<ArticleSummary[]>({
    queryKey: [url],
    queryFn: () => fetchJson<ArticleSummary[]>(url),
  });
}

export function useArticle(id: string | null | undefined) {
  return useQuery<ArticleDetail>({
    queryKey: [`/api/articles/${id}`],
    queryFn: () => fetchJson<ArticleDetail>(`/api/articles/${id}`),
    enabled: Boolean(id),
  });
}

// Task #2086 — Aggregert kvalitets-data for én artikkel (score + svakheter +
// updatedAt). Brukes av ArtikkelEditorFullskjerm sitt høyre-panel slik at vi
// ikke lenger leser hardkodede mock-fixturer.
export interface ArticleQualityWeakness {
  tittel: string;
  sub: string;
  alvor: "advarsel" | "info" | "ok";
}
export interface ArticleQuality {
  qualityScore: number;
  qualityTone: "ok" | "warn" | "low";
  qualityText: string;
  weaknesses: ArticleQualityWeakness[];
  wordCount: number;
  internalLinks: number;
  novelty: { status: "green" | "yellow" | "red"; score: number; suggestion: string | null } | null;
  lastSavedAt: string | null;
}
export function useArticleQuality(id: string | null | undefined) {
  return useQuery<ArticleQuality>({
    queryKey: [`/api/admin/articles/${id}/quality`],
    queryFn: () => fetchJson<ArticleQuality>(`/api/admin/articles/${id}/quality`),
    enabled: Boolean(id),
  });
}

// Task #2192 — Streaming AI-forslag til ArtikkelEditor.
// Bruker SSE mot /api/admin/articles/:id/suggestions så editoren kan vise
// tegn etter hvert som de kommer (p50 < 1 s, p95 < 2 s for korte prompts).
export type ArticleSuggestionField = "headline" | "seo" | "paragraph";
export interface UseArticleSuggestionsState {
  text: string;
  status: "idle" | "loading" | "streaming" | "done" | "error";
  error: string | null;
  cached: boolean;
  latencyMs: number | null;
  ttftMs: number | null;
}
export interface UseArticleSuggestionsResult extends UseArticleSuggestionsState {
  request: (input: { field: ArticleSuggestionField; prompt: string }) => Promise<string>;
  reset: () => void;
}
export function useArticleSuggestions(articleId: string | null | undefined): UseArticleSuggestionsResult {
  const [state, setState] = React.useState<UseArticleSuggestionsState>({
    text: "",
    status: "idle",
    error: null,
    cached: false,
    latencyMs: null,
    ttftMs: null,
  });
  const abortRef = React.useRef<AbortController | null>(null);

  const reset = React.useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setState({ text: "", status: "idle", error: null, cached: false, latencyMs: null, ttftMs: null });
  }, []);

  const request = React.useCallback(
    async ({ field, prompt }: { field: ArticleSuggestionField; prompt: string }): Promise<string> => {
      if (!articleId) throw new Error("Mangler artikkel-id");
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setState({ text: "", status: "loading", error: null, cached: false, latencyMs: null, ttftMs: null });

      const startedAt = Date.now();
      let acc = "";
      try {
        const res = await fetch(`/api/admin/articles/${articleId}/suggestions`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
          credentials: "include",
          signal: ctrl.signal,
          body: JSON.stringify({ field, prompt, stream: true }),
        });
        if (!res.ok || !res.body) {
          const msg = `Forslag feilet (${res.status})`;
          setState((s) => ({ ...s, status: "error", error: msg }));
          throw new Error(msg);
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buf = "";
        let firstChunkAt = 0;
        let finalText = "";
        let cached = false;
        let latencyMs: number | null = null;

        const handleEvent = (event: string, data: string) => {
          let payload: Record<string, unknown> = {};
          try {
            payload = JSON.parse(data);
          } catch {
            return;
          }
          if (event === "delta" && typeof payload.text === "string") {
            if (!firstChunkAt) firstChunkAt = Date.now();
            acc += payload.text;
            setState((s) => ({
              ...s,
              text: acc,
              status: "streaming",
              ttftMs: s.ttftMs ?? firstChunkAt - startedAt,
            }));
          } else if (event === "done") {
            finalText = typeof payload.text === "string" && payload.text ? payload.text : acc;
            cached = Boolean(payload.cached);
            latencyMs = typeof payload.latencyMs === "number" ? payload.latencyMs : Date.now() - startedAt;
          } else if (event === "error") {
            const msg = typeof payload.error === "string" ? payload.error : "AI-feil";
            setState((s) => ({ ...s, status: "error", error: msg }));
            throw new Error(msg);
          }
        };

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          let sep: number;
          while ((sep = buf.indexOf("\n\n")) >= 0) {
            const block = buf.slice(0, sep);
            buf = buf.slice(sep + 2);
            let event = "message";
            const dataLines: string[] = [];
            for (const line of block.split("\n")) {
              if (line.startsWith("event:")) event = line.slice(6).trim();
              else if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
            }
            if (dataLines.length) handleEvent(event, dataLines.join("\n"));
          }
        }

        const text = (finalText || acc).trim();
        setState({
          text,
          status: "done",
          error: null,
          cached,
          latencyMs: latencyMs ?? Date.now() - startedAt,
          ttftMs: firstChunkAt ? firstChunkAt - startedAt : null,
        });
        return text;
      } catch (err) {
        if ((err as Error).name === "AbortError") {
          setState({ text: "", status: "idle", error: null, cached: false, latencyMs: null, ttftMs: null });
          return "";
        }
        const msg = err instanceof Error ? err.message : String(err);
        setState((s) => ({ ...s, status: "error", error: msg }));
        throw err;
      }
    },
    [articleId],
  );

  React.useEffect(() => () => abortRef.current?.abort(), []);
  return { ...state, request, reset };
}

// --- Innhold: media library (Task #160) ---
export interface MediaAsset {
  id: string;
  type: string;
  filename: string;
  originalName: string | null;
  mimeType: string | null;
  size: number | null;
  url: string | null;
  altText: string | null;
  title: string | null;
  description: string | null;
  width: number | null;
  height: number | null;
  duration: number | null;
  thumbnailPath: string | null;
  tags: string | null;
  aiGenerated: boolean | null;
  createdAt: string;
  updatedAt: string;
}

export function useMedia(opts?: { type?: string; search?: string; limit?: number }) {
  const params = new URLSearchParams();
  if (opts?.type) params.set("type", opts.type);
  if (opts?.search) params.set("search", opts.search);
  if (opts?.limit) params.set("limit", String(opts.limit));
  const qs = params.toString();
  const url = `/api/media${qs ? `?${qs}` : ""}`;
  return useQuery<MediaAsset[]>({
    queryKey: [url],
    queryFn: () => fetchJson<MediaAsset[]>(url),
  });
}

// --- Campaign pages: unified shape (HEAD utm fields + Task #160 A/B + message-match) ---
export interface CampaignPage {
  id: string;
  campaignId: string | null;
  pageType: string;
  title: string;
  slug: string;
  status: string;
  views: number | null;
  conversions: number | null;
  viewsBySegment?: { anonymous?: number; returning?: number; subscriber?: number } | null;
  conversionsBySegment?: { anonymous?: number; returning?: number; subscriber?: number } | null;
  sections?: import("@shared/schema").CampaignPageSection[] | null;
  seoMeta?: import("@shared/schema").CampaignPageSeoMeta | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  angle: string | null;
  tone: string | null;
  abVariantOf: string | null;
  abVariantLabel: string | null;
  messageMatchScore: number | null;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
}

export type CampaignPageRow = CampaignPage;

export function useCampaignPages() {
  return useQuery<CampaignPage[]>({
    queryKey: ["/api/campaign-pages"],
    queryFn: () => fetchJson<CampaignPage[]>("/api/campaign-pages"),
  });
}

// Task #2083 — Sider-oversikten i admin (Sider.tsx). Returnerer en
// flat liste over alle `campaign_pages` med 7-dagers visnings- og
// konverteringstall aggregert fra `campaign_page_segment_views_daily`,
// pluss tellere brukt til filter-chips.
export interface AdminPageRow {
  id: string;
  campaignId: string | null;
  title: string;
  slug: string;
  pageType: "conversion_lp" | "native_advertorial" | "editorial_review" | string;
  status: string;
  lifetimeViews: number;
  lifetimeConversions: number;
  views7d: number;
  conversions7d: number;
  conversionRate7d: number | null;
  // Task #2091 — Dag-for-dag-array (lengde 7, eldste først) for sparkline
  // i Sider-tabellen. Sider uten daglig aktivitet får [0,0,0,0,0,0,0].
  viewsTrend7d: number[];
  abVariantOf: string | null;
  abVariantLabel: string | null;
  updatedAt: string | null;
  createdAt: string | null;
  publishedAt: string | null;
}
export interface AdminPagesResponse {
  rows: AdminPageRow[];
  counts: {
    all: number;
    conversion_lp: number;
    native_advertorial: number;
    editorial_review: number;
    ab_variants: number;
    drafts: number;
    published: number;
  };
}
export function useAdminPages() {
  return useQuery<AdminPagesResponse>({
    queryKey: ["/api/admin/pages"],
    queryFn: () => fetchJson<AdminPagesResponse>("/api/admin/pages"),
  });
}

// Task #2083 — Reuse av eksisterende `/api/campaign-pages/templates`-
// endepunktet (returnerer `Record<pageType, { label, description, sectionTypes }>`).
export interface PageTemplateSpec {
  label: string;
  description: string;
  sectionTypes: string[];
}
export type PageTemplatesResponse = Record<string, PageTemplateSpec>;
export function usePageTemplates() {
  return useQuery<PageTemplatesResponse>({
    queryKey: ["/api/campaign-pages/templates"],
    queryFn: () => fetchJson<PageTemplatesResponse>("/api/campaign-pages/templates"),
  });
}

// --- Marketing connections, Woo sync, webhook log (from HEAD) ---
export interface MarketingConnectionRow {
  id: string;
  platform: string;
  status: string | null;
  consecutiveErrors: number | null;
  lastSyncAt: string | null;
  lastSuccessfulSync: string | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export function useMarketingConnections() {
  return useQuery<MarketingConnectionRow[]>({
    queryKey: ["/api/marketing/connections"],
    queryFn: () => fetchJson<MarketingConnectionRow[]>("/api/marketing/connections"),
  });
}

export interface WooSyncLogRow {
  id: string;
  syncType: string;
  status: string;
  recordsProcessed: number | null;
  recordsCreated: number | null;
  recordsUpdated: number | null;
  errors: string | null;
  startedAt: string;
  completedAt: string | null;
  duration: number | null;
}

export function useWooSyncLog(opts?: { limit?: number; sinceIso?: string }) {
  const params = new URLSearchParams();
  if (opts?.limit) params.set("limit", String(opts.limit));
  if (opts?.sinceIso) params.set("since", opts.sinceIso);
  const qs = params.toString();
  const url = `/api/admin/woo/sync-log${qs ? `?${qs}` : ""}`;
  return useQuery<WooSyncLogRow[]>({
    queryKey: [url],
    queryFn: () => fetchJson<WooSyncLogRow[]>(url),
  });
}

export interface MarketingWebhookLogRow {
  id: string;
  platform: string | null;
  status: string;
  recordsProcessed: number | null;
  errorMessage: string | null;
  createdAt: string;
}

export function useMarketingWebhookLog() {
  return useQuery<MarketingWebhookLogRow[]>({
    queryKey: ["/api/marketing/webhook-log"],
    queryFn: () => fetchJson<MarketingWebhookLogRow[]>("/api/marketing/webhook-log"),
  });
}

// --- Innhold: keywords, AI visibility, automation, experiments, content plans, internal links (Task #160) ---
export interface TrackedKeyword {
  id: string;
  keyword: string;
  country: string | null;
  source: string | null;
  articleId: string | null;
  articleTitle: string | null;
  isActive: boolean | null;
  position: number | null;
  previousPosition: number | null;
  clicks: number | null;
  impressions: number | null;
  ctr: number | null;
  lastCheckedAt: string | null;
  positionHistory: unknown;
  serpSnapshot: unknown;
  latestSerp: unknown;
  createdAt: string;
}

export function useTrackedKeywords() {
  return useQuery<TrackedKeyword[]>({
    queryKey: ["/api/admin/keywords/tracked"],
    queryFn: () => fetchJson<TrackedKeyword[]>("/api/admin/keywords/tracked"),
  });
}

export interface AiVisibilityCompetitor {
  name: string;
  aiMentions: number;
  avgAiPosition: number | null;
  avgSerpPosition: number | null;
  keywordsTracked: number;
  trend: number | null;
}

export interface AiVisibilityKeywordResult {
  keyword: string;
  shareOfVoice: number;
  sovDelta: number | null;
  positionDelta: number | null;
  serpPosition: number | null;
  citedModels: number;
  models: Record<string, { cited: boolean; position: number | null; responseType: string | null }>;
}

export interface AiVisibilityDashboard {
  currentScore: number | null;
  scoreTrend: number;
  citationRate: number;
  avgShareOfVoice: number;
  keywordsChecked: number;
  keywordsCited: number;
  serpAvgPosition: number | null;
  visibilityGap: number | null;
  history: { score: number | null; weekNumber: number | null; createdAt: string | null }[];
  keywordResults: AiVisibilityKeywordResult[];
  topCompetitors: AiVisibilityCompetitor[];
  lastCheckedAt: string | null;
}

export function useAiVisibility() {
  return useQuery<AiVisibilityDashboard>({
    queryKey: ["/api/admin/ai-visibility"],
    queryFn: () => fetchJson<AiVisibilityDashboard>("/api/admin/ai-visibility"),
  });
}

export interface ScheduleRunSuggestion {
  type: string;
  label: string;
  autoChecked: boolean;
  payload: Record<string, unknown>;
}

export interface AutomationSuggestionsResponse {
  scheduleRunIds: string[];
  suggestions: ScheduleRunSuggestion[];
}

export function useAutomationSuggestions() {
  return useQuery<AutomationSuggestionsResponse>({
    queryKey: ["/api/admin/automation/suggestions"],
    queryFn: () => fetchJson<AutomationSuggestionsResponse>("/api/admin/automation/suggestions"),
  });
}

export interface MarketingExperiment {
  id: string;
  name: string;
  description: string | null;
  status: string;
  productSlug: string | null;
  platforms: string[] | null;
  landingPages: string[] | null;
  weeklyBudget: number | null;
  totalBudget: number | null;
  utmCampaign: string | null;
  startDate: string | null;
  endDate: string | null;
  plannedDurationWeeks: number | null;
  goalDescription: string | null;
  goalMetric: string | null;
  goalTarget: number | null;
  createdBy: string | null;
  // Task #2118 — kobling til ad-kampanje (nullable). Brukes av Kampanje-
  // Detalj-eksperiment-panelet for å vise kun eksperimenter som hører til
  // kampanjen, og for prefill av create-modalen.
  adCampaignId: string | null;
  variantALabel?: string | null;
  variantBLabel?: string | null;
  trafficSplitA?: number | null;
  significancePct?: number | null;
  minSampleSize?: number | null;
  // Task #2118 — aggregerte tall fra experiment_results, brukes til å
  // vise reell progresjon mot minSampleSize i KampanjeDetalj-panelet.
  totalVisits?: number | null;
  totalConversions?: number | null;
  // Task #2128 — vinner-variant satt av admin ved avslutning ("A"/"B").
  winnerVariant?: "A" | "B" | null;
  createdAt: string;
  updatedAt: string;
}

export function useExperiments(opts?: { adCampaignId?: string | null }) {
  const adCampaignId = opts?.adCampaignId ?? null;
  // Stabil query-key med felles prefiks, slik at
  // `invalidateQueries(["/api/admin/experiments"])` rammer både den
  // ufiltrerte listen og alle filter-varianter (Task #2118).
  const queryKey = adCampaignId
    ? ["/api/admin/experiments", { adCampaignId }]
    : ["/api/admin/experiments"];
  const url = adCampaignId
    ? `/api/admin/experiments?adCampaignId=${encodeURIComponent(adCampaignId)}`
    : "/api/admin/experiments";
  return useQuery<MarketingExperiment[]>({
    queryKey,
    queryFn: () => fetchJson<MarketingExperiment[]>(url),
  });
}

// Task #2084 — opprett A/B-test fra modalen i AbTestOppsetter.
export interface CreateExperimentInput {
  name: string;
  description?: string | null;
  goalDescription?: string | null;
  variantALabel: string;
  variantBLabel: string;
  trafficSplitA: number;
  goalMetric: "conversion_rate" | "aov" | "revenue_per_visit" | "cpa" | "roas" | "revenue";
  minSampleSize: number;
  runtimeDays: number;
  significancePct: number;
  productSlug?: string | null;
  // Task #2094 — landingssider per variant (A først, B andre). Lagres i
  // `marketing_experiments.landing_pages` og brukes til å generere
  // UTM-lenker via `/api/admin/experiments/:id/utm-links`.
  landingPages?: string[] | null;
  // Task #2118 — bind eksperiment til en konkret ad-kampanje.
  adCampaignId?: string | null;
}

export function useCreateExperiment() {
  const qc = useQueryClient();
  return useMutation<MarketingExperiment, Error, CreateExperimentInput>({
    mutationFn: async (input) => {
      const res = await apiRequest("POST", "/api/admin/experiments", input);
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/experiments"] });
    },
  });
}

// Task #2095 — aktiver et planlagt eksperiment direkte fra opprettelses-modalen
// så brukeren slipper å gå via en separat "Start"-handling.
export function useActivateExperiment() {
  const qc = useQueryClient();
  return useMutation<MarketingExperiment, Error, string>({
    mutationFn: async (id) => {
      const res = await apiRequest("POST", `/api/admin/experiments/${id}/activate`, {});
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/experiments"] });
    },
  });
}

// Task #2128 — admin avslutter et eksperiment (med valgfri vinner) fra
// KampanjeDetalj. Server-endepunkt /complete fullfører eksperimentet,
// genererer auto-insights og setter winnerVariant hvis oppgitt.
export function useCompleteExperiment() {
  const qc = useQueryClient();
  return useMutation<MarketingExperiment, Error, { id: string; winnerVariant?: "A" | "B" | null }>({
    mutationFn: async ({ id, winnerVariant }) => {
      const res = await apiRequest("POST", `/api/admin/experiments/${id}/complete`, {
        winnerVariant: winnerVariant ?? null,
      });
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/experiments"] });
    },
  });
}

// Task #2168 — UTM-lenker for et eksperiment. Henter genererte URLer per
// landingsside × plattform × annonsetype slik at admin kan kopiere dem
// rett fra A/B-test-listen uten å åpne KampanjeDetalj / MarketingCenter.
export interface ExperimentUtmLink {
  landingPage: string;
  platform: string;
  adType: string;
  url: string;
}

export interface ExperimentUtmLinksResponse {
  experimentId: string;
  // Eldre eksperimenter kan ha `utm_campaign = null` i DB siden serveren
  // returnerer feltet uten coalesce.
  utmCampaign: string | null;
  links: ExperimentUtmLink[];
}

export function useExperimentUtmLinks(experimentId: string | null) {
  return useQuery<ExperimentUtmLinksResponse>({
    queryKey: ["/api/admin/experiments", experimentId, "utm-links"],
    queryFn: () => fetchJson<ExperimentUtmLinksResponse>(`/api/admin/experiments/${experimentId}/utm-links`),
    enabled: !!experimentId,
  });
}

// Task #2118 — Budsjett-pacing for Markedsplassen.
// Aggregert + per-kampanje burnout-projeksjon basert på spend siste 7 dager.
export interface BudgetPacingCampaign {
  campaignId: string;
  name: string;
  platform: string | null;
  budget: number;
  totalSpend: number;
  remainingBudget: number;
  dailyRate: number;
  daysRemaining: number | null;
  projectedExhaustion: string | null;
  alarm: boolean;
}

export interface BudgetPacingResponse {
  generatedAt: string;
  windowDays: number;
  aggregate: {
    activeCampaigns: number;
    totalBudget: number;
    totalSpend: number;
    remainingBudget: number;
    dailyRate: number;
    daysRemaining: number | null;
    projectedExhaustion: string | null;
    alarmCount: number;
  };
  campaigns: BudgetPacingCampaign[];
}

export function useBudgetPacing() {
  return useQuery<BudgetPacingResponse>({
    queryKey: ["/api/admin/marketing/budget-pacing"],
    queryFn: () => fetchJson<BudgetPacingResponse>("/api/admin/marketing/budget-pacing"),
  });
}

export interface ContentPlan {
  id: string;
  month: number;
  year: number;
  status: string;
  totalArticles: number | null;
  approvedBy: string | null;
  approvedAt: string | null;
  notes: string | null;
  createdAt: string;
}

export function useContentPlans() {
  return useQuery<ContentPlan[]>({
    queryKey: ["/api/admin/content-plans"],
    queryFn: () => fetchJson<ContentPlan[]>("/api/admin/content-plans"),
  });
}

export interface ContentPlanItem {
  id: string;
  planId: string;
  searchPhrase: string;
  publishDate: string;
  dayOfWeek: string | null;
  status: string;
  track: string | null;
  articleId: string | null;
  estimatedVolume: number | null;
  estimatedTraffic: number | null;
  competition: string | null;
  relevanceScore: number | null;
  estimatedValue: number | null;
  searchIntent: string | null;
  pillarArticleId: string | null;
  clusterRole: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ContentPlanWithItems {
  plan: ContentPlan;
  items: ContentPlanItem[];
}

export function useContentPlanDetail(id: string | null | undefined) {
  return useQuery<ContentPlanWithItems>({
    queryKey: [`/api/admin/content-plans/${id}`],
    queryFn: () => fetchJson<ContentPlanWithItems>(`/api/admin/content-plans/${id}`),
    enabled: Boolean(id),
  });
}

// Task #2115 — Markedsføringskalender: aggregerte events på tvers av kanaler.
export type MarketingCalendarEventType =
  | "content"
  | "ad_flight"
  | "message"
  | "live"
  | "experiment"
  | "campaign";

export interface MarketingCalendarEvent {
  id: string;
  type: MarketingCalendarEventType;
  title: string;
  start: string;
  end: string | null;
  status: string;
  overdue: boolean;
  link: string | null;
  sub?: string | null;
}

export interface MarketingCalendarEventsResponse {
  year: number;
  month: number;
  from: string;
  to: string;
  events: MarketingCalendarEvent[];
}

export function useMarketingCalendarEvents(year: number, month: number) {
  const url = `/api/admin/marketing-center/calendar-events?year=${year}&month=${month}`;
  return useQuery<MarketingCalendarEventsResponse>({
    queryKey: [url],
    queryFn: () => fetchJson<MarketingCalendarEventsResponse>(url),
  });
}

export interface InternalLinkArticleStat {
  id: string;
  title: string;
  slug: string;
  outgoingLinks: number;
  incomingLinks: number;
}

export function useInternalLinkStats() {
  return useQuery<InternalLinkArticleStat[]>({
    queryKey: ["/api/admin/internal-links/stats"],
    queryFn: () => fetchJson<InternalLinkArticleStat[]>("/api/admin/internal-links/stats"),
  });
}

/** @deprecated Task #1863 — bruk `formatCurrency(amountInOre, currency)`. */
export function formatNok(value: number): string {
  return new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 0 }).format(Math.round(value));
}

// `orders.order_value` lagres som ØRE i databasen (Math.round(total*100) ved
// import — se server/services/store-import/index.ts). Alle aggregater som
// summerer orderValue (totalRevenue, pendingRevenue, averageOrderValue,
// currency-breakdown.revenue, customers.totalRevenue …) er derfor også i øre.
// Bruk denne formatteren i alle visninger som viser slike verdier som kroner.
export function formatOreAsKr(valueOre: number | null | undefined): string {
  if (valueOre == null || !Number.isFinite(valueOre)) return "0";
  return new Intl.NumberFormat("nb-NO", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(valueOre / 100);
}

/**
 * Task #1863 — Sentralisert valuta-formatter for øre-aggregater i admin.
 * Tar inn beløp i ØRE og rendrer via Intl.NumberFormat ("nb-NO", currency).
 * Defaulter til NOK når raden ikke har eksplisitt valuta.
 */
export function formatCurrency(
  amountInOre: number | null | undefined,
  currency: string | null | undefined = "NOK",
): string {
  if (amountInOre == null || !Number.isFinite(amountInOre)) return "—";
  const code = (currency ?? "NOK").toUpperCase();
  try {
    return new Intl.NumberFormat("nb-NO", {
      style: "currency",
      currency: code,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amountInOre / 100);
  } catch {
    // Ukjent valuta-kode — fall tilbake til NOK-stil med kode-suffiks.
    const formatted = new Intl.NumberFormat("nb-NO", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amountInOre / 100);
    return `${formatted} ${code}`;
  }
}

export function formatRelative(iso: string | null | undefined): string {
  if (!iso) return "—";
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "—";
  const diff = Date.now() - then;
  const m = Math.floor(diff / 60000);
  if (m < 1) return "akkurat nå";
  if (m < 60) return `for ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `for ${h} t`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d} d`;
  const mo = Math.floor(d / 30);
  return `${mo} mnd`;
}

export function customerName(c: { firstName: string | null; lastName: string | null; phone: string }): string {
  const fn = (c.firstName || "").trim();
  const ln = (c.lastName || "").trim();
  const full = `${fn} ${ln}`.trim();
  return full || c.phone;
}

export function customerInitials(c: { firstName: string | null; lastName: string | null; phone: string }): string {
  const fn = (c.firstName || "").trim();
  const ln = (c.lastName || "").trim();
  if (fn || ln) {
    return `${fn[0] || ""}${ln[0] || ""}`.toUpperCase() || c.phone.slice(-2);
  }
  return c.phone.slice(-2);
}

// ─── MatrixCore-hub data ──────────────────────────────────────────────────

export interface AdminNotification {
  id: string;
  type: string;
  severity: "critical" | "warning" | "info" | string;
  source: string;
  title: string;
  message: string;
  read: boolean;
  actionUrl: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  readAt: string | null;
}

export function useAdminNotifications() {
  return useQuery<AdminNotification[]>({
    queryKey: ["/api/admin/notifications"],
    queryFn: () => fetchJson<AdminNotification[]>("/api/admin/notifications"),
  });
}

export function useAdminNotificationsUnreadCount() {
  return useQuery<{ count: number }>({
    queryKey: ["/api/admin/notifications/unread-count"],
    queryFn: () => fetchJson<{ count: number }>("/api/admin/notifications/unread-count"),
  });
}

export interface AuditLogEntry {
  id: string;
  adminUser: string;
  adminUsername: string;
  action: string;
  entityType: string;
  entityId: string | null;
  details: Record<string, unknown> | null;
  ipAddress: string | null;
  createdAt: string | null;
}

export interface AuditLogResponse {
  logs: AuditLogEntry[];
  total: number;
}

export interface AuditLogFilters {
  action?: string;
  entityType?: string;
  adminUser?: string;
  startDate?: string;
  endDate?: string;
  aiSuggested?: boolean;
  limit?: number;
  offset?: number;
}

export interface AdminAccessEvent {
  id: string;
  userId: string | null;
  username: string | null;
  role: string | null;
  frontId: string | null;
  ipAddress: string | null;
  method: string | null;
  endpoint: string;
  resourceType: string | null;
  resourceId: string | null;
  outcome: "allowed" | "denied";
  reason: string;
  details: Record<string, unknown> | null;
  createdAt: string | null;
}

export interface AdminAccessLogResponse {
  events: AdminAccessEvent[];
  total: number;
}

export function useAdminAccessLog(limit = 200) {
  const url = `/api/admin/admin-access-log?limit=${limit}`;
  return useQuery<AdminAccessLogResponse>({
    queryKey: [url],
    queryFn: () => fetchJson<AdminAccessLogResponse>(url),
  });
}

// Task #2616 — Auto-refusjons-revisjon for booking/billett.
export interface AdminAutoRefundRow {
  id: string;
  tenantId: string | null;
  frontId: string | null;
  service: string;
  eventKind: string;
  resourceId: string | null;
  resourceName: string | null;
  stripePaymentIntentId: string;
  refundStatus: string;
  refunded: boolean;
  refundId: string | null;
  amountOre: number | null;
  intentStatus: string | null;
  originalError: string | null;
  refundError: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string | null;
}

export interface AdminAutoRefundResponse {
  rows: AdminAutoRefundRow[];
  counts: {
    total: number;
    byStatus: Record<string, number>;
    byService: Record<string, number>;
    byEventKind: Record<string, number>;
    byResource: { resourceId: string; service: string; name: string; count: number }[];
  };
  tenants: { id: string; name: string }[];
  filters: {
    isSuper: boolean;
    tenantFilter: string | null;
    frontFilter: string | null;
    status: string | null;
    service: string | null;
    from: string | null;
    to: string | null;
  };
}

export interface AdminAutoRefundFilters {
  from?: string;
  to?: string;
  status?: string;
  service?: string;
  frontId?: string;
  tenantId?: string;
  limit?: number;
}

export function useAdminBookingAutoRefunds(filters: AdminAutoRefundFilters = {}) {
  const params = new URLSearchParams();
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  if (filters.status) params.set("status", filters.status);
  if (filters.service) params.set("service", filters.service);
  if (filters.frontId) params.set("frontId", filters.frontId);
  if (filters.tenantId) params.set("tenantId", filters.tenantId);
  if (typeof filters.limit === "number") params.set("limit", String(filters.limit));
  const qs = params.toString();
  const url = `/api/admin/booking/auto-refunds${qs ? `?${qs}` : ""}`;
  return useQuery<AdminAutoRefundResponse>({
    queryKey: [url],
    queryFn: () => fetchJson<AdminAutoRefundResponse>(url),
  });
}

export function useAuditLogs(filters: AuditLogFilters = {}) {
  const params = new URLSearchParams();
  if (filters.action) params.set("action", filters.action);
  if (filters.entityType) params.set("entityType", filters.entityType);
  if (filters.adminUser) params.set("adminUser", filters.adminUser);
  if (filters.startDate) params.set("startDate", filters.startDate);
  if (filters.endDate) params.set("endDate", filters.endDate);
  if (filters.aiSuggested) params.set("aiSuggested", "true");
  if (typeof filters.limit === "number") params.set("limit", String(filters.limit));
  if (typeof filters.offset === "number") params.set("offset", String(filters.offset));
  const qs = params.toString();
  const url = `/api/admin/audit-logs${qs ? `?${qs}` : ""}`;
  return useQuery<AuditLogResponse>({
    queryKey: [url],
    queryFn: () => fetchJson<AuditLogResponse>(url),
  });
}

export interface AdminUser {
  id: string;
  username: string;
  email: string;
  role: string;
  displayName: string | null;
  active: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export function useAdminUsers() {
  return useQuery<AdminUser[]>({
    queryKey: ["/api/admin/users"],
    queryFn: () => fetchJson<AdminUser[]>("/api/admin/users"),
  });
}

// Task #2427 — Lett liste over aktive admins som brukes av @-autocomplete
// i timeline-kommentarer. Eget endepunkt fordi `/api/admin/users` krever
// `system`-tilgang som ikke alle support-admins har — alle som kan
// kommentere skal kunne nevne kollegaer.
export interface MentionCandidate {
  id: string;
  username: string;
  displayName: string | null;
}

export function useMentionCandidates(enabled = true) {
  return useQuery<{ users: MentionCandidate[] }>({
    queryKey: ["/api/admin/mention-candidates"],
    queryFn: () => fetchJson<{ users: MentionCandidate[] }>("/api/admin/mention-candidates"),
    enabled,
    staleTime: 60_000,
  });
}

export interface SiteSettings {
  id?: string;
  siteName: string | null;
  tagline: string | null;
  companyName: string | null;
  logoUrl: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  contactAddress: string | null;
  contactZipCode: string | null;
  contactCity: string | null;
  socialFacebook: string | null;
  socialInstagram: string | null;
  socialTiktok: string | null;
  socialYoutube: string | null;
  seoDefaultTitle: string | null;
  seoDefaultDescription: string | null;
  seoDefaultKeywords: string | null;
  seoOgImage: string | null;
  orgNumber: string | null;
  envProdHost: string | null;
  envStagingHost: string | null;
  envDevHost: string | null;
}

export function useSiteSettings() {
  return useQuery<SiteSettings>({
    queryKey: ["/api/admin/site-settings"],
    queryFn: () => fetchJson<SiteSettings>("/api/admin/site-settings"),
  });
}

export function useUpdateSiteSettingsMutation() {
  const qc = useQueryClient();
  return useMutation<SiteSettings, Error, Partial<SiteSettings>>({
    mutationFn: async (patch) => {
      const res = await apiRequest("PUT", "/api/admin/site-settings", patch);
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/site-settings"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/org-settings"] });
      qc.invalidateQueries({ queryKey: ["/api/site-settings"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/environments"] });
    },
  });
}

export interface GlobalSearchOrder {
  id: string;
  wooOrderId: number | null;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string;
  orderValue: number;
  status: string;
  createdAt: string;
}

export interface GlobalSearchArticle {
  id: string;
  title: string;
  slug: string;
  status: string;
  publishedAt: string | null;
  category: string | null;
}

export interface GlobalSearchCustomer {
  id: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string;
  totalOrders: number;
  totalRevenue: number;
  rfmSegment: string | null;
}

export interface GlobalSearchResponse {
  orders: GlobalSearchOrder[];
  articles: GlobalSearchArticle[];
  customers: GlobalSearchCustomer[];
}

export function useGlobalSearch(q: string) {
  const trimmed = q.trim();
  const enabled = trimmed.length >= 2;
  const url = `/api/admin/search?q=${encodeURIComponent(trimmed)}`;
  return useQuery<GlobalSearchResponse>({
    queryKey: [url],
    queryFn: () => fetchJson<GlobalSearchResponse>(url),
    enabled,
  });
}

// =====================================================================
// Task #819 — Utvidet globalt søk for Cmd+K-paletten. Spør den nye
// endepunkten `/api/admin/global-search` som også dekker produkter,
// abonnement og smart-inbox-signaler i tillegg til ordre/kunder/artikler.
// =====================================================================

export interface GlobalSearchProduct {
  id: string;
  name: string;
  slug: string;
  status: string;
}

export interface GlobalSearchSubscription {
  id: string;
  phone: string | null;
  status: string;
  recurringAmount: number | null;
  wooSubscriptionId: string | null;
}

export interface GlobalSearchSignal {
  id: string;
  title: string;
  body: string;
  severity: string;
  createdAt: string;
}

// Søk-respons fra /api/admin/global-search bruker en lett variant av
// GlobalSearchOrder/Customer/Article der rfmSegment/categoryId/totalRevenue
// kan være null. Vi gir derfor egne typer som speiler det server-laget
// faktisk returnerer.
export interface GlobalSearchOrderHit {
  id: string;
  wooOrderId: string | null;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string;
  orderValue: number;
  status: string;
  createdAt: string;
}

export interface GlobalSearchCustomerHit {
  id: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string;
  totalOrders: number;
  totalRevenue: number;
  rfmSegment: string | null;
}

export interface GlobalSearchArticleHit {
  id: string;
  title: string;
  slug: string;
  status: string;
  publishedAt: string | null;
  categoryId: string | null;
}

export interface GlobalSearchV2Response {
  orders: GlobalSearchOrderHit[];
  customers: GlobalSearchCustomerHit[];
  articles: GlobalSearchArticleHit[];
  products: GlobalSearchProduct[];
  subscriptions: GlobalSearchSubscription[];
  signals: GlobalSearchSignal[];
}

export function useGlobalSearchV2(q: string) {
  const trimmed = q.trim();
  const enabled = trimmed.length >= 2;
  const url = `/api/admin/global-search?q=${encodeURIComponent(trimmed)}`;
  return useQuery<GlobalSearchV2Response>({
    queryKey: [url],
    queryFn: () => fetchJson<GlobalSearchV2Response>(url),
    enabled,
    staleTime: 5_000,
  });
}

// Task #1135 — per-bruker layout for Nettbutikk-dashbordet.
export interface NettbutikkLayout {
  order?: string[];
  hidden?: string[];
}

export interface AdminUserPrefs {
  recentRoutes: string[];
  favorites: string[];
  nettbutikkLayout?: NettbutikkLayout | null;
  // Task #2957 — pinnede moduler + rekkefølge fra Modul-katalogen.
  modulerPinned?: string[];
  // Task #2962 — kompakt rad-tetthet på modul-listen, synket på tvers
  // av enheter via prefs i tillegg til localStorage-fallback.
  modulerListeKompakt?: boolean;
  // Task #2963 — sortering + visnings-modus på modul-listen, synket på
  // tvers av enheter. URL-state beholdes som delbar-lenke-fallback.
  // Format på `modulerListeSort`: "<kolonne>:<retning>", null = ikke satt.
  modulerListeSort?: string | null;
  modulerVisModus?: "kort" | "liste" | null;
}

// Task #2957 — Persist pinned modules + ordering from Modul-katalogen.
// Returnerer true ved suksess slik at klienten kan rulle tilbake til
// forrige rekkefølge og varsle brukeren ved feil.
export async function saveModulerPinned(pinned: string[]): Promise<boolean> {
  try {
    const res = await fetch("/api/admin/user-prefs/moduler-pinned", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pinned }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

// Task #2962 — Persist kompakt-valget for modul-listen. localStorage
// brukes som offline-fallback i klienten — denne funksjonen lagrer
// preferansen på server slik at den følger brukeren mellom enheter.
export async function saveModulerListeKompakt(kompakt: boolean): Promise<boolean> {
  try {
    const res = await fetch("/api/admin/user-prefs/moduler-liste-kompakt", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kompakt }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

// Task #2963 — Persist sortering (kolonne+retning) og visnings-modus
// (kort/liste) på modul-listen. URL-state beholdes som
// delbar-lenke-fallback. Partial-merge: kun feltene som er med i body
// oppdateres på server.
export async function saveModulerListeVisning(
  patch: { sort?: string | null; vis?: "kort" | "liste" | null },
): Promise<boolean> {
  try {
    const res = await fetch("/api/admin/user-prefs/moduler-liste-visning", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export function useAdminUserPrefs() {
  return useQuery<AdminUserPrefs>({
    queryKey: ["/api/admin/user-prefs"],
    queryFn: () => fetchJson<AdminUserPrefs>("/api/admin/user-prefs"),
    staleTime: 30_000,
  });
}

export async function saveNettbutikkLayout(layout: NettbutikkLayout): Promise<void> {
  await fetch("/api/admin/user-prefs/nettbutikk-layout", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ layout }),
  }).catch(() => undefined);
}

// =====================================================================
// Task #1135 — Dashboard pulse-hooks (forecast / morning brief / live).
// =====================================================================

export interface ForecastTodayDto {
  available: boolean;
  expectedRevenue: number | null;
  p10: number | null;
  p90: number | null;
  date: string | null;
  generatedAt: string | null;
  modelVersion: string | null;
  confidencePercent: number | null;
}

export function useForecastToday() {
  return useQuery<ForecastTodayDto>({
    queryKey: ["/api/admin/dashboard/forecast-today"],
    queryFn: () => fetchJson<ForecastTodayDto>("/api/admin/dashboard/forecast-today"),
    staleTime: 5 * 60_000,
  });
}

export interface MorningBriefPriorityDto {
  label: string;
  href: string;
  reason: string;
}
export interface MorningBriefDto {
  date: string;
  headline: string;
  bullets: string[];
  priorities: MorningBriefPriorityDto[];
  generatedAt: string;
  cached: boolean;
}

export function useMorningBrief() {
  const qc = useQueryClient();
  const query = useQuery<MorningBriefDto>({
    queryKey: ["/api/admin/dashboard/morning-brief"],
    queryFn: () => fetchJson<MorningBriefDto>("/api/admin/dashboard/morning-brief"),
    staleTime: 30 * 60_000,
  });
  const refresh = useMutation({
    mutationFn: () => fetchJson<MorningBriefDto>("/api/admin/dashboard/morning-brief?force=1"),
    onSuccess: (data) => {
      qc.setQueryData(["/api/admin/dashboard/morning-brief"], data);
    },
  });
  return { ...query, refresh };
}

export interface AiActionTodayDto {
  id: string;
  type: string;
  title: string;
  consequenceText: string;
  executedAt: string;
  executedBy: string | null;
  reversalToken: string | null;
  revertableUntil: string | null;
  status: string;
}

export function useAiActionsToday() {
  const qc = useQueryClient();
  const query = useQuery<{ actions: AiActionTodayDto[]; revertWindowMs: number }>({
    queryKey: ["/api/admin/dashboard/ai-actions-today"],
    queryFn: () => fetchJson<{ actions: AiActionTodayDto[]; revertWindowMs: number }>(
      "/api/admin/dashboard/ai-actions-today",
    ),
    refetchInterval: 60_000,
  });
  const revert = useMutation({
    mutationFn: async (input: { id: string; reversalToken: string }) => {
      const r = await fetch(`/api/admin/ai-copilot/suggestions/${input.id}/revert`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reversalToken: input.reversalToken }),
      });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? "Revert feilet");
      return r.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/dashboard/ai-actions-today"] });
    },
  });
  return { ...query, revert };
}

export interface AnomalyMetricDto {
  metric: "revenue" | "orders";
  actual: number;
  expected: number;
  stdev: number;
  z: number;
  sampleSize: number;
  isAnomaly: boolean;
}

export function useAnomalyBaseline() {
  return useQuery<{ metrics: AnomalyMetricDto[]; weekday: number }>({
    queryKey: ["/api/admin/dashboard/anomaly-baseline"],
    queryFn: () => fetchJson<{ metrics: AnomalyMetricDto[]; weekday: number }>(
      "/api/admin/dashboard/anomaly-baseline",
    ),
    staleTime: 60_000,
  });
}

export interface ProactiveInsightDto {
  id: string;
  tone: "kritisk" | "advarsel" | "mulighet";
  label: string;
  text: string;
  sub: string;
  href: string | null;
}

export function useProactiveInsights() {
  return useQuery<{ items: ProactiveInsightDto[] }>({
    queryKey: ["/api/admin/dashboard/proactive-insights"],
    queryFn: () => fetchJson<{ items: ProactiveInsightDto[] }>(
      "/api/admin/dashboard/proactive-insights",
    ),
    staleTime: 60_000,
  });
}

export interface NlActionDto {
  intent: string;
  label: string;
  href: string | null;
  hint: string;
}

export async function classifyGlobalSearchNl(query: string): Promise<NlActionDto | null> {
  const r = await fetch("/api/admin/global-search/nl", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query }),
  });
  if (!r.ok) return null;
  const body = await r.json().catch(() => ({}));
  return body?.action ?? null;
}

// Task #2088 — naturlig-språk → innholds-handling. Kalles fra ⌘K-paletten
// parallelt med global-search/nl slik at brukeren også får innholds-spesifikke
// forslag (f.eks. «mangler meta», «utkast eldre enn 7 dager», «planlegg
// artikkel om kollagen»).
export interface ContentNlActionDto {
  intent: string;
  message: string;
  href: string | null;
  // Task #2093 — query-keys serveren ber klienten invalidere etter at intent
  // er kjørt. Klienten matcher mot startsWith() slik at parametriserte
  // varianter (`/api/admin/content/ai-activity?limit=20`) også fanges.
  invalidate: string[];
}

const CONTENT_NL_NAV_TO_HREF: Record<string, string> = {
  bibliotek: "/admin/innhold/art",
  kalender: "/admin/innhold/auto",
  pipeline: "/admin/innhold/auto",
  review: "/admin/innhold/art?filter=review",
  studio: "/admin/innhold/studio",
};

export async function classifyContentNl(query: string): Promise<ContentNlActionDto | null> {
  const r = await fetch("/api/admin/content/nl-command", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ command: query }),
  });
  if (!r.ok) return null;
  const body = await r.json().catch(() => ({} as Record<string, unknown>));
  const intent = typeof body?.intent === "string" ? body.intent : "ukjent";
  if (intent === "ukjent") return null;
  const navigateTo = typeof body?.navigateTo === "string" ? body.navigateTo : "";
  const filter = (body?.filter && typeof body.filter === "object") ? body.filter as Record<string, string> : {};
  const baseHref = CONTENT_NL_NAV_TO_HREF[navigateTo] ?? null;
  let href: string | null = baseHref;
  if (baseHref && Object.keys(filter).length > 0) {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(filter)) params.set(k, String(v));
    href = `${baseHref}${baseHref.includes("?") ? "&" : "?"}${params.toString()}`;
  }
  const message = typeof body?.message === "string" ? body.message : "";
  const invalidate = Array.isArray(body?.invalidate)
    ? (body.invalidate as unknown[]).filter((k): k is string => typeof k === "string")
    : [];
  return { intent, message, href, invalidate };
}

// Task #2093 — invalider TanStack-queries hvis første query-key-segment
// (en string-URL) starter med en av nøklene serveren returnerte. Bruker
// predicate-matching siden vi ofte har varianter som
// `["/api/admin/content/ai-activity", { limit: 20 }]`. `staleTime: Infinity`-
// gotcha (autopilot-runs) gjør at uten eksplisitt invalidering vil listene
// henge etter til neste manuelle refresh.
export function invalidateContentKeys(
  qc: { invalidateQueries: (opts: { predicate: (q: { queryKey: readonly unknown[] }) => boolean }) => unknown },
  keys: readonly string[],
): void {
  if (!keys.length) return;
  qc.invalidateQueries({
    predicate: (q) => {
      const first = q.queryKey[0];
      if (typeof first !== "string") return false;
      return keys.some((k) => first === k || first.startsWith(`${k}?`) || first.startsWith(`${k}/`));
    },
  });
}

/**
 * SSE-puls fra dashbordet. Faller tilbake til polling hvis EventSource
 * ikke er tilgjengelig eller mister forbindelsen. Kaller `onSnapshot`
 * når serveren signaliserer endring i dagens tall slik at dashbordet kan
 * invalidere tilhørende queries.
 */
// Task #1135 — modul-singleton som speiler SSE-tilkoblings-status.
// Brukes av useOrderStats/useDailySnapshot/useActivityStream til å
// slå AV intervall-polling når SSE-strømmen er åpen ("SSE-first") og
// slå polling PÅ igjen ved drop. Holder kun én ref-teller siden flere
// dashboard-visninger kan abonnere samtidig.
let __liveConnectedRefs = 0;
export function isDashboardLiveConnected(): boolean {
  return __liveConnectedRefs > 0;
}

export function useDashboardLive(onSnapshot: () => void) {
  const cb = useRef(onSnapshot);
  cb.current = onSnapshot;
  useEffect(() => {
    let stopped = false;
    let es: EventSource | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let connectedHere = false;

    const markConnected = () => {
      if (connectedHere) return;
      connectedHere = true;
      __liveConnectedRefs += 1;
    };
    const markDisconnected = () => {
      if (!connectedHere) return;
      connectedHere = false;
      __liveConnectedRefs = Math.max(0, __liveConnectedRefs - 1);
    };
    const startPolling = () => {
      markDisconnected();
      if (pollTimer) return;
      pollTimer = setInterval(() => { if (!stopped) cb.current(); }, 30_000);
    };
    const stopPolling = () => {
      if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    };

    if (typeof window !== "undefined" && typeof window.EventSource === "function") {
      try {
        es = new EventSource("/api/admin/dashboard/stream", { withCredentials: true });
        es.addEventListener("open", () => { stopPolling(); markConnected(); });
        es.addEventListener("snapshot", () => { stopPolling(); markConnected(); if (!stopped) cb.current(); });
        es.onerror = () => {
          if (es) { es.close(); es = null; }
          startPolling();
        };
      } catch {
        startPolling();
      }
    } else {
      startPolling();
    }

    return () => {
      stopped = true;
      markDisconnected();
      if (es) es.close();
      stopPolling();
    };
  }, []);
}

export async function recordRecentRoute(route: string): Promise<void> {
  if (!route || !route.startsWith("/admin")) return;
  await fetch("/api/admin/user-prefs/recent", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ route }),
  }).catch(() => undefined);
}

export async function toggleFavoriteRoute(route: string, action: "add" | "remove"): Promise<void> {
  if (!route || !route.startsWith("/admin")) return;
  await fetch("/api/admin/user-prefs/favorite", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ route, action }),
  }).catch(() => undefined);
}

// Task #1181 — Persist user-defined ordering of favorite admin routes shown
// i ⌘K-paletten. Returnerer true ved suksess slik at UI kan rulle tilbake
// og varsle brukeren hvis lagringen feiler.
export async function reorderFavoriteRoutes(order: string[]): Promise<boolean> {
  try {
    const res = await fetch("/api/admin/user-prefs/favorite-order", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ order }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export interface AdminTeamMember {
  id: string;
  name: string;
  email: string;
  role: string;
  // Task #2933 — Profilbilde for admin-medlemmer. Vises i Team-listen og
  // i `TeamMedlemDetaljDrawer` der superadmin også kan endre bildet.
  avatarUrl?: string | null;
  // Task #2938 — Stilling/team for admin-medlemmer. Settes av brukeren selv
  // via `/innstillinger` eller av superadmin via `TeamMedlemDetaljDrawer`.
  title?: string | null;
  team?: string | null;
}

export function useAdminTeam() {
  return useQuery<AdminTeamMember[]>({
    queryKey: ["/api/admin/team"],
    queryFn: () => fetchJson<AdminTeamMember[]>("/api/admin/team"),
    staleTime: 60_000,
  });
}

export interface InvoiceRecipient {
  name: string;
  email: string;
  type: "Faktura" | "Kvittering";
  enabled: boolean;
}

// Task #1387 — Support-mottakere vedlikeholdes fra Innstillinger og brukes
// av support-followup-SLA-varsleren. Lagres i samme org-settings-tabell
// som invoiceRecipients for enkelt vedlikehold.
export interface SupportRecipient {
  name: string;
  email: string;
  enabled: boolean;
}

export interface OrgSettings {
  companyName: string | null;
  contactEmail: string | null;
  contactAddress: string | null;
  contactZipCode: string | null;
  contactCity: string | null;
  orgNumber: string | null;
  invoiceRecipients: InvoiceRecipient[];
  supportRecipients: SupportRecipient[];
}

export function useOrgSettings() {
  return useQuery<OrgSettings>({
    queryKey: ["/api/admin/org-settings"],
    queryFn: () => fetchJson<OrgSettings>("/api/admin/org-settings"),
    staleTime: 60_000,
  });
}

export type CompanyProfile = {
  id: string;
  name: string;
  legalName: string | null;
  orgNumber: string | null;
  vatNumber: string | null;
  vatRegistered: boolean | null;
  address: string | null;
  postalCode: string | null;
  city: string | null;
  country: string | null;
  phone: string | null;
  email: string | null;
  bankAccount: string | null;
  iban: string | null;
  bic: string | null;
  isDefault: boolean | null;
};

export function useCompanyProfiles() {
  return useQuery<CompanyProfile[]>({
    queryKey: ["/api/admin/company-profiles"],
    queryFn: () => fetchJson<CompanyProfile[]>("/api/admin/company-profiles"),
    staleTime: 60_000,
  });
}

export function useUpdateInvoiceRecipientsMutation() {
  const qc = useQueryClient();
  return useMutation<{ ok: boolean; invoiceRecipients: InvoiceRecipient[] }, Error, InvoiceRecipient[]>({
    mutationFn: async (recipients) => {
      const res = await apiRequest("PUT", "/api/admin/org-settings/invoice-recipients", { recipients });
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/org-settings"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/site-settings"] });
    },
  });
}

export function useUpdateSupportRecipientsMutation() {
  const qc = useQueryClient();
  return useMutation<{ ok: boolean; supportRecipients: SupportRecipient[] }, Error, SupportRecipient[]>({
    mutationFn: async (recipients) => {
      const res = await apiRequest("PUT", "/api/admin/org-settings/support-recipients", { recipients });
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/org-settings"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/site-settings"] });
    },
  });
}

export interface SegmentPreviewSampleRecipient {
  firstName: string | null;
  lastName: string | null;
  email: string | null;
}

export interface SegmentPreviewResponse {
  segmentName: string;
  totalMatched: number;
  preview: Array<{
    phoneMasked: string | null;
    emailMasked: string | null;
    phoneHash: string | null;
    emailHash: string | null;
    orders: number;
    revenue: number;
    clv?: number;
  }>;
  sampleRecipient: SegmentPreviewSampleRecipient | null;
}

// Bygg segment-modal — live evaluering uten å lagre, og lagring av nytt segment.
export type SegmentRuleClause = { field: string; operator: string; value: string };
export type SegmentRuleCluster = {
  mode: "AND" | "OR";
  conditions: SegmentRuleClause[];
  // Task #1998 (S-2) — NOT-operator: hele klyngen negeres etter eval.
  negate?: boolean;
};
export interface SegmentRulesPayload {
  clusters: SegmentRuleCluster[];
  outerMode: "AND" | "OR";
  // Task #1998 (S-2) — segment-eksklusjon: ekskluder kunder som matcher
  // ett av disse segmentenes materialiserte medlemskap.
  excludeSegmentIds?: string[];
}

export interface SegmentEvaluateResponse {
  count: number;
  preview: Array<{
    firstName: string | null;
    lastName: string | null;
    city: string | null;
    emailMasked: string | null;
    orderCount: number;
    totalRevenue: number;
    clv: number;
  }>;
  aggregate: { aov: number; avgOrders: number; totalRevenue: number };
}

export function useEvaluateSegment(rules: SegmentRulesPayload, opts?: { enabled?: boolean; previewLimit?: number }) {
  const enabled = opts?.enabled ?? true;
  const previewLimit = opts?.previewLimit ?? 5;
  const key = JSON.stringify({ rules, previewLimit });
  return useQuery<SegmentEvaluateResponse>({
    queryKey: ["/api/admin/segments/evaluate", key],
    queryFn: async () => {
      const res = await apiRequest("POST", "/api/admin/segments/evaluate", { rules, previewLimit });
      return res.json();
    },
    enabled,
    placeholderData: (prev) => prev,
    staleTime: 5_000,
  });
}

// Task #1997 (S-1) — segment-mode/refresh-typer for admin-UI.
export type SegmentComputationMode = "live" | "cached" | "materialized" | "frozen";
export type SegmentRefreshSchedule = "manual" | "hourly" | "daily" | "realtime";

export function useCreateSegment() {
  const qc = useQueryClient();
  return useMutation<
    { id: string; name: string },
    Error,
    {
      name: string;
      description?: string;
      rules: SegmentRulesPayload;
      computationMode?: SegmentComputationMode;
      refreshSchedule?: SegmentRefreshSchedule;
      frontId?: string | null;
    }
  >({
    mutationFn: async (body) => {
      const res = await apiRequest("POST", "/api/admin/segments", {
        name: body.name,
        description: body.description ?? null,
        rules: body.rules,
        isActive: true,
        segmentType: "custom_audience",
        platforms: [],
        syncFrequency: "daily",
        computationMode: body.computationMode ?? "live",
        refreshSchedule: body.refreshSchedule ?? "manual",
        frontId: body.frontId ?? null,
      });
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/segments"] });
    },
  });
}

// Task #1997 (S-1) — oppdater segment-mode/schedule eller andre felter.
export function useUpdateSegment() {
  const qc = useQueryClient();
  return useMutation<
    { id: string },
    Error,
    {
      id: string;
      computationMode?: SegmentComputationMode;
      refreshSchedule?: SegmentRefreshSchedule;
      name?: string;
      description?: string;
      rules?: SegmentRulesPayload;
      isActive?: boolean;
    }
  >({
    mutationFn: async ({ id, ...rest }) => {
      const res = await apiRequest("PUT", `/api/admin/segments/${id}`, rest);
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/segments"] });
    },
  });
}

// Task #1997 (S-1) — manuell trigg av recompute.
export function useRecomputeSegment() {
  const qc = useQueryClient();
  return useMutation<
    { status: string; matched: number; entered: number; exited: number },
    Error,
    { id: string; force?: boolean }
  >({
    mutationFn: async ({ id, force }) => {
      const res = await apiRequest("POST", `/api/admin/segments/${id}/recompute`, { force: !!force });
      return res.json();
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ["/api/admin/segments"] });
      qc.invalidateQueries({ queryKey: [`/api/admin/segments/${vars.id}/history`] });
    },
  });
}

// Task #1997 (S-1) — frys/tin opp segment.
export function useFreezeSegment() {
  const qc = useQueryClient();
  return useMutation<
    { ok: boolean; action: string },
    Error,
    { id: string; action: "freeze" | "unfreeze"; targetMode?: SegmentComputationMode }
  >({
    mutationFn: async ({ id, action, targetMode }) => {
      const res = await apiRequest("POST", `/api/admin/segments/${id}/freeze`, { action, targetMode });
      return res.json();
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ["/api/admin/segments"] });
      qc.invalidateQueries({ queryKey: [`/api/admin/segments/${vars.id}/history`] });
    },
  });
}

// Task #1997 (S-1) — historikk for ETT segment.
export interface SegmentHistoryEntry {
  id: string;
  segmentId: string;
  rules: unknown;
  name: string | null;
  description: string | null;
  computationMode: string | null;
  refreshSchedule: string | null;
  changedBy: string | null;
  changedAt: string;
  changeKind: string;
}

export function useSegmentHistory(segmentId: string | null | undefined) {
  const url = segmentId ? `/api/admin/segments/${segmentId}/history` : "";
  return useQuery<SegmentHistoryEntry[]>({
    queryKey: [url],
    queryFn: () => fetchJson<SegmentHistoryEntry[]>(url),
    enabled: Boolean(segmentId),
  });
}

export function useSegmentPreview(segmentId: string | null | undefined) {
  const url = segmentId ? `/api/admin/segments/${segmentId}/preview` : "";
  return useQuery<SegmentPreviewResponse>({
    queryKey: [url],
    queryFn: () => fetchJson<SegmentPreviewResponse>(url),
    enabled: Boolean(segmentId),
  });
}

// ===========================================================================
// Task #1998 (S-2) — Builder-løft: nye hooks for estimat-mode, test-mot-kunde,
// overlap, drift, "Brukt i", lookalike-promotering, bulk-sync, front-scope.
// ===========================================================================

export interface SegmentListItem {
  id: string;
  name: string;
  description: string | null;
  rules: SegmentRulesPayload;
  estimatedSize: number;
  memberCount: number;
  segmentType: string;
  computationMode: string;
  refreshSchedule: string;
  isActive: boolean;
  platforms: string[] | null;
  frontId: string | null;
  lookalikePercentage: number | null;
  lastSyncAt: string | null;
  lastComputedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export function useSegments() {
  return useQuery<SegmentListItem[]>({
    queryKey: ["/api/admin/segments"],
    queryFn: () => fetchJson<SegmentListItem[]>("/api/admin/segments"),
  });
}

export interface SegmentEstimateResponse {
  count: number;
  sampled: boolean;
  samplePercent?: number;
}

export function useEstimateSegment() {
  return useMutation<SegmentEstimateResponse, Error, { rules: SegmentRulesPayload; mode: "exact" | "sample" }>({
    mutationFn: async (body) => {
      const res = await apiRequest("POST", "/api/admin/segments/estimate", body);
      return res.json();
    },
  });
}

// Task #2000 (S-4) — Multi-kanal segment-sync, kostnadsestimat og AI-knapper.
export type AudienceChannel = "meta" | "google" | "klaviyo" | "tiktok" | "snapchat" | "pinterest";

export interface SyncCostBreakdownItem {
  channel: AudienceChannel;
  cpmNok: number;
  estimatedNok: number;
}

export interface SyncCostEstimate {
  memberCount: number;
  breakdown: SyncCostBreakdownItem[];
  totalNok: number;
}

export function useSyncCostEstimate() {
  return useMutation<SyncCostEstimate, Error, { id: string; platforms: AudienceChannel[] }>({
    mutationFn: async ({ id, platforms }) => {
      const res = await apiRequest("POST", `/api/admin/segments/${id}/sync-cost-estimate`, { platforms });
      return res.json();
    },
  });
}

export interface SegmentTestCustomerResponse {
  customer: { id: string; phone: string | null; email: string | null; firstName: string | null; lastName: string | null } | null;
  matches: boolean;
  clusters: Array<{
    index: number;
    mode: "AND" | "OR";
    negate: boolean;
    matched: boolean;
    conditions: Array<{ field: string; operator: string; value: string; matched: boolean }>;
  }>;
}

export function useTestSegmentCustomer() {
  return useMutation<SegmentTestCustomerResponse, Error, { customerId: string; rules: SegmentRulesPayload }>({
    mutationFn: async (body) => {
      const res = await apiRequest("POST", "/api/admin/segments/test-customer", body);
      return res.json();
    },
  });
}

export interface SegmentOverlapResponse {
  segments: Array<{ id: string; name: string; memberCount: number }>;
  pairs: Array<{ a: string; b: string; intersection: number; jaccard: number }>;
}

export function useSegmentOverlapMutation() {
  return useMutation<SegmentOverlapResponse, Error, { segmentIds: string[] }>({
    mutationFn: async (body) => {
      const res = await apiRequest("POST", "/api/admin/segments/overlap", body);
      return res.json();
    },
  });
}

export interface SegmentSizeSnapshot {
  id: string;
  segmentId: string;
  memberCount: number;
  capturedAt: string;
}

export function useSegmentSizeHistory(segmentId: string | null | undefined, limit = 30) {
  const url = segmentId ? `/api/admin/segments/${segmentId}/size-history?limit=${limit}` : "";
  return useQuery<SegmentSizeSnapshot[]>({
    queryKey: [url],
    queryFn: () => fetchJson<SegmentSizeSnapshot[]>(url),
    enabled: Boolean(segmentId),
  });
}

// Task #1999 (S-3) — sammenligning vs base.
export interface SegmentComparisonResponse {
  segmentId: string;
  segmentSize: number;
  baseSize: number;
  segment: { aov: number; clv: number; orders: number; churnRate: number };
  base: { aov: number; clv: number; orders: number; churnRate: number };
  multiples: { aov: number | null; clv: number | null; orders: number | null; churnRate: number | null };
}
export function useSegmentComparison(segmentId: string | null | undefined) {
  const url = segmentId ? `/api/admin/segments/${segmentId}/comparison` : "";
  return useQuery<SegmentComparisonResponse>({
    queryKey: [url],
    queryFn: () => fetchJson<SegmentComparisonResponse>(url),
    enabled: Boolean(segmentId),
  });
}

// Task #1999 (S-3) — daglig medlems-tidsserie.
export interface SegmentTimeseriesResponse {
  days: number;
  points: Array<{ day: string; memberCount: number }>;
}
export function useSegmentTimeseries(segmentId: string | null | undefined, days = 30) {
  const url = segmentId ? `/api/admin/segments/${segmentId}/timeseries?days=${days}` : "";
  return useQuery<SegmentTimeseriesResponse>({
    queryKey: [url],
    queryFn: () => fetchJson<SegmentTimeseriesResponse>(url),
    enabled: Boolean(segmentId),
  });
}

// Task #1999 (S-3) — "brukt i": flows / kampanjer / sends som referer segmentet.
export interface SegmentUsedInResponse {
  crossChannelSends: Array<{ id: string; name: string; status: string }>;
  marketingFlows: Array<{ id: string; name: string; status: string }>;
  automationFlows: Array<{ id: string; name: string; isActive: boolean }>;
  adCampaigns: Array<{ id: string; name: string; status: string }>;
  triggers: SegmentTrigger[];
}
export function useSegmentUsedIn(segmentId: string | null | undefined) {
  const url = segmentId ? `/api/admin/segments/${segmentId}/used-in` : "";
  return useQuery<SegmentUsedInResponse>({
    queryKey: [url],
    queryFn: () => fetchJson<SegmentUsedInResponse>(url),
    enabled: Boolean(segmentId),
  });
}

// Task #1999 (S-3) — entry/exit-trigger-config.
export interface SegmentTrigger {
  id: string;
  segmentId: string;
  eventType: "entered" | "exited";
  flowKind: "marketing" | "automation";
  flowId: string;
  isActive: boolean;
  lastConsumedAt: string | null;
  consumedCount: number;
  createdAt: string;
}
export function useSegmentTriggers(segmentId: string | null | undefined) {
  const url = segmentId ? `/api/admin/segments/${segmentId}/triggers` : "";
  return useQuery<SegmentTrigger[]>({
    queryKey: [url],
    queryFn: () => fetchJson<SegmentTrigger[]>(url),
    enabled: Boolean(segmentId),
  });
}

export type SegmentDriftFlags = Record<string, { latest: number; previous: number; deltaPct: number }>;

export function useSegmentDriftFlags() {
  return useQuery<SegmentDriftFlags>({
    queryKey: ["/api/admin/segments/drift-flags"],
    queryFn: () => fetchJson<SegmentDriftFlags>("/api/admin/segments/drift-flags"),
    staleTime: 60_000,
  });
}

export interface SegmentUsageResponse {
  campaigns: Array<{ id: string; name: string; status: string }>;
  flows: Array<{ id: string; name: string; status: string }>;
}

export function useSegmentUsage(segmentId: string | null | undefined) {
  const url = segmentId ? `/api/admin/segments/${segmentId}/usage` : "";
  return useQuery<SegmentUsageResponse>({
    queryKey: [url],
    queryFn: () => fetchJson<SegmentUsageResponse>(url),
    enabled: Boolean(segmentId),
  });
}

export function useBulkSyncSegments() {
  const qc = useQueryClient();
  return useMutation<
    { results: Array<{ segmentId: string; ok: boolean; error?: string }> },
    Error,
    { segmentIds: string[]; platform: string }
  >({
    mutationFn: async (body) => {
      const res = await apiRequest("POST", "/api/admin/segments/bulk-sync", body);
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/segments"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/sync-runs"] });
    },
  });
}

export function useCreateSegmentTrigger() {
  const qc = useQueryClient();
  return useMutation<
    SegmentTrigger,
    Error,
    { segmentId: string; eventType: "entered" | "exited"; flowKind: "marketing" | "automation"; flowId: string }
  >({
    mutationFn: async ({ segmentId, ...rest }) => {
      const res = await apiRequest("POST", `/api/admin/segments/${segmentId}/triggers`, rest);
      return res.json();
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: [`/api/admin/segments/${vars.segmentId}/triggers`] });
      qc.invalidateQueries({ queryKey: [`/api/admin/segments/${vars.segmentId}/used-in`] });
    },
  });
}

export function useSyncSegment() {
  const qc = useQueryClient();
  return useMutation<{ runs: any[]; count: number }, Error, { id: string; platforms: AudienceChannel[] }>({
    mutationFn: async ({ id, platforms }) => {
      const res = await apiRequest("POST", `/api/admin/segments/${id}/sync`, { platforms });
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/segments"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/sync-runs"] });
    },
  });
}

export function usePromoteSegmentToLookalike() {
  const qc = useQueryClient();
  return useMutation<{ id: string }, Error, { id: string; lookalikePercentage?: number }>({
    mutationFn: async ({ id, lookalikePercentage }) => {
      const res = await apiRequest("POST", `/api/admin/segments/${id}/promote-to-lookalike`, {
        lookalikePercentage: lookalikePercentage ?? 1,
      });
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/segments"] });
    },
  });
}

export function useDeleteSegmentTrigger() {
  const qc = useQueryClient();
  return useMutation<{ ok: boolean }, Error, { segmentId: string; triggerId: string }>({
    mutationFn: async ({ segmentId, triggerId }) => {
      const res = await apiRequest("DELETE", `/api/admin/segments/${segmentId}/triggers/${triggerId}`);
      return res.json();
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: [`/api/admin/segments/${vars.segmentId}/triggers`] });
      qc.invalidateQueries({ queryKey: [`/api/admin/segments/${vars.segmentId}/used-in`] });
    },
  });
}

// Task #1999 (S-3) — CSV-import: opprett frosset segment fra liste.
export interface SegmentImportResponse {
  segment: { id: string; name: string; memberCount: number };
  report: {
    totalInput: number;
    emailsParsed: number;
    phonesParsed: number;
    matchedCount: number;
    unmatchedCount: number;
  };
}
export function useImportSegmentCsv() {
  const qc = useQueryClient();
  return useMutation<SegmentImportResponse, Error, { name: string; description?: string; file: File }>({
    mutationFn: async ({ name, description, file }) => {
      const fd = new FormData();
      fd.append("name", name);
      if (description) fd.append("description", description);
      fd.append("file", file);
      const res = await fetch("/api/admin/segments/import-csv", {
        method: "POST",
        credentials: "include",
        body: fd,
      });
      if (!res.ok) {
        const txt = await res.text().catch(() => "");
        throw new Error(txt || `Import feilet (HTTP ${res.status})`);
      }
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/segments"] });
    },
  });
}

export function useUpdateSegmentFront() {
  const qc = useQueryClient();
  return useMutation<{ id: string }, Error, { id: string; frontId: string | null }>({
    mutationFn: async ({ id, frontId }) => {
      const res = await apiRequest("PATCH", `/api/admin/segments/${id}/front`, { frontId });
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/segments"] });
    },
  });
}

// Mal-bibliotek — ferdige byggesteiner brukeren kan klikke seg inn i
// builderen. Holdes klient-side for å unngå et eget endepunkt for det
// som i praksis er en statisk ressurs.
export interface SegmentTemplate {
  id: string;
  navn: string;
  beskrivelse: string;
  kategori: "RFM" | "Atferd" | "Geografi" | "Lojalitet" | "B2B";
  rules: SegmentRulesPayload;
}

export const SEGMENT_TEMPLATES: SegmentTemplate[] = [
  {
    id: "rfm-champions",
    navn: "Champions (RFM)",
    beskrivelse: "Nylig + ofte + høyt beløp",
    kategori: "RFM",
    rules: { clusters: [{ mode: "AND", conditions: [{ field: "rfm_segment", operator: "equals", value: "champions" }] }], outerMode: "OR" },
  },
  {
    id: "vinnetilbake-90d",
    navn: "Vinn-tilbake (90d inaktive)",
    beskrivelse: "Ingen ordre siste 90 dager + tidligere kunde",
    kategori: "Atferd",
    rules: { clusters: [{ mode: "AND", conditions: [
      { field: "total_orders", operator: "greater_than", value: "0" },
      { field: "created_at", operator: "in_last_days", value: "90" },
    ], negate: true }], outerMode: "AND" },
  },
  {
    id: "promotor-nps",
    navn: "Promotor (NPS ≥ 9)",
    beskrivelse: "Tilfredse ambassadører",
    kategori: "Lojalitet",
    rules: { clusters: [{ mode: "AND", conditions: [{ field: "nps_score", operator: "greater_than", value: "8" }] }], outerMode: "OR" },
  },
  {
    id: "lojalitet-gull",
    navn: "Gull-medlemmer",
    beskrivelse: "lifetime_loyalty_tier = gold",
    kategori: "Lojalitet",
    rules: { clusters: [{ mode: "AND", conditions: [{ field: "lifetime_loyalty_tier", operator: "equals", value: "gold" }] }], outerMode: "OR" },
  },
  {
    id: "b2b-bedrifter",
    navn: "B2B-kunder",
    beskrivelse: "Har org-nummer registrert",
    kategori: "B2B",
    rules: { clusters: [{ mode: "AND", conditions: [{ field: "org_number", operator: "is_not_null", value: "" }] }], outerMode: "OR" },
  },
  {
    id: "kommer-snart",
    navn: "Predikert kjøp (≤7d)",
    beskrivelse: "ML-basert: sannsynlig kjøp neste uke",
    kategori: "Atferd",
    rules: { clusters: [{ mode: "AND", conditions: [{ field: "predicted_next_order_within_days", operator: "in_next_days", value: "7" }] }], outerMode: "OR" },
  },
];

export function useAiSuggestSegmentName() {
  return useMutation<{ name: string; description: string }, Error, { rules: SegmentRulesPayload; memberCount: number }>({
    mutationFn: async (body) => {
      const res = await apiRequest("POST", "/api/admin/segments/ai-name", body);
      return res.json();
    },
  });
}

export interface MlSegmentRecommendation {
  name: string;
  description: string;
  rules: SegmentRulesPayload;
  rationale: string;
}

export function useAiRecommendSegmentsFromMl() {
  return useMutation<{ recommendations: MlSegmentRecommendation[] }, Error, void>({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/admin/segments/ai-recommend-from-ml", {});
      return res.json();
    },
  });
}

export interface AudienceSyncCpm {
  meta: number;
  google: number;
  klaviyo: number;
  tiktok: number;
  snapchat: number;
  pinterest: number;
  updatedAt?: string;
  updatedBy?: string | null;
}

export function useAudienceSyncCpm() {
  return useQuery<AudienceSyncCpm>({
    queryKey: ["/api/admin/audience-sync-cpm"],
    queryFn: () => fetchJson<AudienceSyncCpm>("/api/admin/audience-sync-cpm"),
  });
}

export function useUpdateAudienceSyncCpm() {
  const qc = useQueryClient();
  return useMutation<AudienceSyncCpm, Error, Partial<AudienceSyncCpm>>({
    mutationFn: async (patch) => {
      const res = await apiRequest("PUT", "/api/admin/audience-sync-cpm", patch);
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/audience-sync-cpm"] }),
  });
}

export interface AiProviderStatus {
  activeProvider: string;
  anthropicAvailable: boolean;
  lastError: string | null;
  fallbackCount?: number;
}

export function useAiProviderStatus() {
  return useQuery<AiProviderStatus>({
    queryKey: ["/api/admin/ai-provider-status"],
    queryFn: () => fetchJson<AiProviderStatus>("/api/admin/ai-provider-status"),
  });
}

export interface ChatStatsRow {
  total_chats: string | number;
  converted_chats: string | number;
  checkout_chats: string | number;
  continued_chats: string | number;
  closed_chats: string | number;
  avg_messages: string | number | null;
  engaged_chats: string | number;
}

export function useChatStats() {
  return useQuery<{ stats: ChatStatsRow | null }>({
    queryKey: ["/api/admin/chat/stats"],
    queryFn: () => fetchJson<{ stats: ChatStatsRow | null }>("/api/admin/chat/stats"),
  });
}

export interface AutopilotConfigRow {
  id: string;
  enabled: boolean;
  scheduleDayOfWeek: number;
  scheduleHour: number;
  textsPerRun: number;
  imagesPerRun: number;
  videosPerRun: number;
  landingPagesPerRun: number;
  qualityGateThreshold: number;
  lastRunAt: string | null;
  nextRunAt: string | null;
  updatedAt: string | null;
}

export interface AutopilotRunRow {
  id: string;
  status: string;
  startedAt: string | null;
  completedAt: string | null;
  textsGenerated: number | null;
  imagesGenerated: number | null;
  videosGenerated: number | null;
  landingPagesGenerated: number | null;
  qualityGatePassRate: number | null;
  errorMessage: string | null;
}

export interface AutopilotDashboard {
  config: AutopilotConfigRow;
  lastRun: AutopilotRunRow | null;
  pendingReviewCount: number;
  totalRunsCount: number;
  recentRuns: AutopilotRunRow[];
}

export function useAutopilotDashboard() {
  return useQuery<AutopilotDashboard>({
    queryKey: ["/api/autopilot/dashboard"],
    queryFn: () => fetchJson<AutopilotDashboard>("/api/autopilot/dashboard"),
  });
}

export function useAutopilotRuns(limit = 20) {
  const url = `/api/autopilot/runs?limit=${limit}`;
  return useQuery<AutopilotRunRow[]>({
    queryKey: [url],
    queryFn: () => fetchJson<AutopilotRunRow[]>(url),
  });
}

// Autopilot-styring fra InnholdsAutomatikk: hent + oppdater config + trigg manuell kjøring.
export function useAutopilotConfig() {
  return useQuery<AutopilotConfigRow>({
    queryKey: ["/api/autopilot/config"],
    queryFn: () => fetchJson<AutopilotConfigRow>("/api/autopilot/config"),
  });
}

export function useUpdateAutopilotConfig() {
  const qc = useQueryClient();
  return useMutation<AutopilotConfigRow, Error, Partial<AutopilotConfigRow>>({
    mutationFn: async (body) => {
      const res = await apiRequest("PUT", "/api/autopilot/config", body);
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/autopilot/config"] });
      qc.invalidateQueries({ queryKey: ["/api/autopilot/dashboard"] });
    },
  });
}

// Task #2096 — Generer en landingsside direkte fra "Generer innhold"-modalen
// i Innholds-studio. Backend (`/api/campaign-pages/generate`) lager utkast
// via campaign-page-engine og returnerer hele rad-objektet, slik at klienten
// kan navigere til Sider/LandingsBygger med id-en.
export interface GenerateLandingPageInput {
  pageType: "conversion_lp" | "native_advertorial" | "editorial_review";
  angle: string;
  tone?: string;
  productProfile: {
    name: string;
    description: string;
    ingredients?: string;
    price?: string;
    usp?: string;
  };
  campaignId?: string | null;
  slug?: string;
  // Task #2151 — Compliance-listene som arves fra valgt produkt-profil.
  // Server-schemaet (`generateSchema.brandRules` i campaign-pages.ts)
  // aksepterer allerede begge listene som valgfrie strenger.
  brandRules?: {
    approvedClaims?: string[];
    forbiddenClaims?: string[];
  };
}
export function useGenerateCampaignPage() {
  const qc = useQueryClient();
  return useMutation<CampaignPage, Error, GenerateLandingPageInput>({
    mutationFn: async (input) => {
      const res = await apiRequest("POST", "/api/campaign-pages/generate", input);
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/campaign-pages"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/pages"] });
    },
  });
}

// Task #2096 — Standalone hero-bilde via gpt-image-1; resultatet lagres i
// media-biblioteket og URL-en returneres så modalen kan vise lenken inline.
export function useGenerateStandaloneImage() {
  const qc = useQueryClient();
  return useMutation<{ url: string; alt: string; subject: string }, Error, { subject: string }>({
    mutationFn: async (input) => {
      const res = await apiRequest("POST", "/api/admin/standalone-image/generate", input);
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/media-assets"] });
    },
  });
}

export function useTriggerAutopilot() {
  const qc = useQueryClient();
  return useMutation<AutopilotRunRow, Error, void>({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/autopilot/trigger");
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/autopilot/dashboard"] });
      // Predicate-basert: app bruker `staleTime: Infinity` globalt, så vi må matche
      // ALLE varianter av /api/autopilot/runs?limit=N (kortet bruker limit=5,
      // andre forbrukere kan bruke andre limits) — ikke bare hardkodet limit=20.
      qc.invalidateQueries({
        predicate: (q) => {
          const k = q.queryKey?.[0];
          return typeof k === "string" && k.startsWith("/api/autopilot/runs");
        },
      });
    },
  });
}

export function formatDateTimeNb(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("nb-NO", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

export function formatDateNb(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("nb-NO", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(d);
}

export function formatTimeNb(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("nb-NO", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

export interface MonthlyRevenue {
  labels: string[];
  current: number[];
  previous: number[];
  currentOrders: number[];
  months: number;
}

export function useMonthlyRevenue(months = 12) {
  const url = `/api/analytics/monthly-revenue?months=${months}`;
  return useQuery<MonthlyRevenue>({
    queryKey: [url],
    queryFn: () => fetchJson<MonthlyRevenue>(url),
  });
}

export interface SubscriptionStats {
  active: number;
  cancelled: number;
  onHold: number;
  paused: number;
  expired: number;
  pendingCancel: number;
  cancelAtPeriodEnd: number;
  total: number;
  avgDurationDays: number;
  avgRenewals: number;
  churnRate30d: number;
  churned30d: number;
  avgClv: number;
  avgRecurringAmount: number;
  mrrOre: number;
  arrOre: number;
  expectedNext30DaysOre: number;
  renewalsLast30Days: number;
  renewalSuccessRate: number;
}

export function useSubscriptionStats() {
  return useQuery<SubscriptionStats>({
    queryKey: ["/api/admin/subscriptions/stats"],
    queryFn: () => fetchJson<SubscriptionStats>("/api/admin/subscriptions/stats"),
  });
}

// ----- Task #1869 — Abo UX-løft analytics -----

export interface MrrMovementRow {
  month: string;
  newMrrOre: number;
  expansionMrrOre: number;
  contractionMrrOre: number;
  churnMrrOre: number;
  netMrrOre: number;
}

export function useMrrMovement(months = 12) {
  return useQuery<{ months: number; rows: MrrMovementRow[] }>({
    queryKey: ["/api/admin/subscriptions/mrr-movement", months],
    queryFn: () => fetchJson(`/api/admin/subscriptions/mrr-movement?months=${months}`),
  });
}

export interface ChurnSplitResponse {
  days: number;
  voluntary: number;
  involuntary: number;
  voluntaryRevenueOre: number;
  involuntaryRevenueOre: number;
}

export function useChurnSplit(days = 30) {
  return useQuery<ChurnSplitResponse>({
    queryKey: ["/api/admin/subscriptions/churn-split", days],
    queryFn: () => fetchJson(`/api/admin/subscriptions/churn-split?days=${days}`),
  });
}

export interface CohortRetentionRow {
  cohortMonth: string;
  cohortSize: number;
  retained: number[];
}

export function useCohortRetention(months = 6) {
  return useQuery<{ months: number; rows: CohortRetentionRow[] }>({
    queryKey: ["/api/admin/subscriptions/cohort-retention", months],
    queryFn: () => fetchJson(`/api/admin/subscriptions/cohort-retention?months=${months}`),
  });
}

export interface ClvTrendRow {
  cohortMonth: string;
  cohortSize: number;
  avgClvOre: number;
}

export function useClvTrend(months = 12) {
  return useQuery<{ months: number; rows: ClvTrendRow[] }>({
    queryKey: ["/api/admin/subscriptions/clv-trend", months],
    queryFn: () => fetchJson(`/api/admin/subscriptions/clv-trend?months=${months}`),
  });
}

// Task #3141 — Kansellerings-survey admin-hooks.
export interface CancellationReasonItem { reason: string; count: number }
export interface CancellationFreeTextItem {
  id: string;
  subscriptionId: string;
  customerId: string | null;
  reason: string;
  freeText: string;
  savedBy: string;
  createdAt: string;
}
export interface CancellationSavedByItem { savedBy: string; count: number }
export interface CancellationSurveyReport {
  days: number;
  reasonDistribution: CancellationReasonItem[];
  freeTextResponses: CancellationFreeTextItem[];
  savedByDistribution: CancellationSavedByItem[];
}
export interface CancellationAiSummary {
  suggestions: string[];
  generatedAt: string;
  basedOn: number;
}

export function useCancellationSurveyReport(days = 90) {
  return useQuery<CancellationSurveyReport>({
    queryKey: ["/api/admin/subscriptions/cancellation-survey", days],
    queryFn: () => fetchJson(`/api/admin/subscriptions/cancellation-survey?days=${days}`),
  });
}

export function useCancellationAiSummary() {
  return useQuery<{ summary: CancellationAiSummary | null; recentResponseCount: number }>({
    queryKey: ["/api/admin/subscriptions/cancellation-ai-summary"],
    queryFn: () => fetchJson("/api/admin/subscriptions/cancellation-ai-summary"),
    staleTime: 60 * 60 * 1000,
  });
}

export function useTriggerCancellationAiSummary() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/admin/subscriptions/cancellation-ai-summary/trigger", {});
      return (await res.json()) as { ok: boolean };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/subscriptions/cancellation-ai-summary"] });
    },
  });
}

export function useCancellationResponsesForCustomer(customerId: string | null | undefined) {
  return useQuery<{ responses: CancellationFreeTextItem[] }>({
    queryKey: ["/api/admin/subscriptions/cancellation-survey/customer", customerId],
    queryFn: () => fetchJson(`/api/admin/subscriptions/cancellation-survey/customer/${customerId}`),
    enabled: !!customerId,
  });
}

// Task #3165 — hent kansellerings-survey-svar for ett spesifikt abonnement (primær oppslag).
export function useCancellationResponseForSubscription(subscriptionId: string | null | undefined) {
  return useQuery<{ response: CancellationFreeTextItem | null }>({
    queryKey: ["/api/admin/subscriptions/cancellation-survey/subscription", subscriptionId],
    queryFn: () => fetchJson(`/api/admin/subscriptions/${subscriptionId}/cancellation-survey`),
    enabled: !!subscriptionId,
  });
}

// Lar ekstra-kort prefetche detalj-data når en rad hover-es i lista,
// slik at drawer-åpningen oppleves momentan. Bruker queryClient direkte
// så hooks-trærne ikke må endres for hver ny prefetch-trigger.
export function usePrefetchInternalSubscription() {
  const qc = useQueryClient();
  return (id: string) => {
    if (!id) return;
    qc.prefetchQuery({
      queryKey: internalSubscriptionDetailKey(id),
      queryFn: () => fetchJson<InternalSubscriptionDetailResponse>(`/api/admin/internal-subscriptions/${encodeURIComponent(id)}`),
      staleTime: 60_000,
    });
  };
}

// ----- Subscription plan editor (Task #386) -----

export type SubscriptionPlanPhaseRow = {
  id: string;
  planId: string;
  sequence: number;
  kind: string;
  cycles: number | null;
  priceMode: string;
  value: number;
  label: string | null;
  createdAt: string;
};

export type LoyaltyTierRow = {
  id: string;
  planId: string;
  sequence: number;
  name: string | null;
  thresholdKind: string;
  threshold: number;
  discountMode: string;
  value: number;
  createdAt: string;
};

export type SubscriptionPlanRow = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  productId: string | null;
  productName: string;
  productSlug: string | null;
  basePriceOre: number;
  status: string;
  cycleFrequencyUnit: string;
  cycleFrequencyValue: number;
  quantityPerDelivery: number;
  defaultCycle: unknown;
  createdAt: string;
  updatedAt: string;
  phases: SubscriptionPlanPhaseRow[];
  loyaltyTiers: LoyaltyTierRow[];
  activeSubscriptionsCount: number;
};

export type SubscriptionPlanPhaseInput = {
  sequence: number;
  kind: string;
  cycles: number | null;
  priceMode: string;
  value: number;
  label: string | null;
};

export type LoyaltyTierInput = {
  sequence: number;
  name: string | null;
  thresholdKind: string;
  threshold: number;
  discountMode: string;
  value: number;
};

export type UpsertSubscriptionPlanInput = {
  id?: string;
  name: string;
  slug: string;
  description: string | null;
  productName: string;
  productSlug: string | null;
  basePriceOre: number;
  status: string;
  cycleFrequencyUnit: string;
  cycleFrequencyValue: number;
  quantityPerDelivery: number;
  phases: SubscriptionPlanPhaseInput[];
  loyaltyTiers: LoyaltyTierInput[];
};

export function useSubscriptionPlans() {
  return useQuery<SubscriptionPlanRow[]>({
    queryKey: ["/api/admin/subscription-plans"],
    queryFn: () => fetchJson<SubscriptionPlanRow[]>("/api/admin/subscription-plans"),
  });
}

export function useSubscriptionPlan(id: string | null | undefined) {
  return useQuery<SubscriptionPlanRow>({
    queryKey: ["/api/admin/subscription-plans", id],
    queryFn: () => fetchJson<SubscriptionPlanRow>(`/api/admin/subscription-plans/${id}`),
    enabled: !!id,
  });
}

export function useUpsertSubscriptionPlan() {
  const qc = useQueryClient();
  return useMutation<SubscriptionPlanRow, Error, UpsertSubscriptionPlanInput>({
    mutationFn: async (input) => {
      const { id, ...body } = input;
      const url = id
        ? `/api/admin/subscription-plans/${id}`
        : `/api/admin/subscription-plans`;
      const method = id ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || err.message || `Lagring feilet (${res.status})`);
      }
      return res.json();
    },
    onSuccess: (plan) => {
      qc.invalidateQueries({ queryKey: ["/api/admin/subscription-plans"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/subscription-plans", plan.id] });
      qc.invalidateQueries({ queryKey: ["admin", "subscription-plans"] });
    },
  });
}

// Task #1866 — Plan-versjonering
export interface SubscriptionPlanVersionRow {
  id: string;
  planId: string;
  versionNumber: number;
  basePriceOre: number;
  phases: Array<{ sequence: number; kind: string; cycles: number | null; priceMode: string; value: number; label: string | null }>;
  loyaltyTiers: Array<{ sequence: number; name: string | null; thresholdKind: string; threshold: number; discountMode: string; value: number }>;
  notes: string | null;
  createdBy: string | null;
  createdAt: string;
  activeSubscriptionsCount?: number;
}

export function useSubscriptionPlanVersions(planId: string | null | undefined) {
  return useQuery<SubscriptionPlanVersionRow[]>({
    queryKey: ["/api/admin/subscription-plans", planId, "versions"],
    queryFn: () => fetchJson<SubscriptionPlanVersionRow[]>(`/api/admin/subscription-plans/${planId}/versions`),
    enabled: !!planId,
  });
}

export function useCreateSubscriptionPlanVersion(planId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation<{ version: SubscriptionPlanVersionRow; migratedCount: number }, Error, { notes?: string; migrateExistingSubs?: boolean }>({
    mutationFn: async (body) => {
      const res = await fetch(`/api/admin/subscription-plans/${planId}/versions`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || err.message || `Versjons-opprettelse feilet (${res.status})`);
      }
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/subscription-plans", planId, "versions"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/subscription-plans"] });
    },
  });
}

export function useDeleteSubscriptionPlan() {
  const qc = useQueryClient();
  return useMutation<{ ok: true }, Error, string>({
    mutationFn: async (id) => {
      const res = await fetch(`/api/admin/subscription-plans/${id}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || err.message || `Sletting feilet (${res.status})`);
      }
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/subscription-plans"] });
      qc.invalidateQueries({ queryKey: ["admin", "subscription-plans"] });
    },
  });
}

export interface AtRiskSubscriptionRow {
  id: string;
  status: string;
  cancelAtPeriodEnd: boolean | null;
  cancelledDate: string | null;
  nextBillingAt: string | null;
  recurringAmount: number | null;
  billingPeriod: string | null;
  totalRenewals: number | null;
  engine: string;
  planId: string | null;
  startDate: string | null;
  customerId: string | null;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  rfmSegment: string | null;
  clv: number | null;
}

export function useAtRiskSubscriptions(limit = 10) {
  const url = `/api/admin/subscriptions/at-risk?limit=${limit}`;
  return useQuery<AtRiskSubscriptionRow[]>({
    queryKey: [url],
    queryFn: () => fetchJson<AtRiskSubscriptionRow[]>(url),
  });
}

// =====================================================================
// Task #384 — Interne abonnementer: paginert liste, søk, filter,
// hurtighandlinger.
// =====================================================================

export type InternalSubscriptionNextWindow = "today" | "next7" | "next30" | "overdue";

export interface InternalSubscriptionRow {
  id: string;
  status: string;
  cancelAtPeriodEnd: boolean | null;
  cancelledDate: string | null;
  nextBillingAt: string | null;
  recurringAmount: number | null;
  billingPeriod: string | null;
  totalRenewals: number | null;
  engine: string;
  planId: string | null;
  startDate: string | null;
  updatedAt: string | null;
  createdAt: string | null;
  customerId: string | null;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  rfmSegment: string | null;
  clv: number | null;
  hasSurvey: boolean | null;
  surveyReason: string | null;
}

export interface InternalSubscriptionsPage {
  rows: InternalSubscriptionRow[];
  total: number;
  limit: number;
  offset: number;
}

export interface InternalSubscriptionsParams {
  status?: string;
  planId?: string;
  search?: string;
  nextWindow?: InternalSubscriptionNextWindow;
  limit?: number;
  offset?: number;
}

export const INTERNAL_SUBSCRIPTIONS_QUERY_KEY = ["/api/admin/internal-subscriptions"] as const;

function buildInternalSubscriptionsUrl(params: InternalSubscriptionsParams): string {
  const qs = new URLSearchParams();
  if (params.status) qs.set("status", params.status);
  if (params.planId) qs.set("planId", params.planId);
  if (params.search) qs.set("search", params.search);
  if (params.nextWindow) qs.set("nextWindow", params.nextWindow);
  qs.set("limit", String(params.limit ?? 25));
  qs.set("offset", String(params.offset ?? 0));
  return `/api/admin/internal-subscriptions?${qs.toString()}`;
}

export function useInternalSubscriptions(params: InternalSubscriptionsParams) {
  const url = buildInternalSubscriptionsUrl(params);
  return useQuery<InternalSubscriptionsPage>({
    queryKey: [...INTERNAL_SUBSCRIPTIONS_QUERY_KEY, params],
    queryFn: () => fetchJson<InternalSubscriptionsPage>(url),
    placeholderData: (previousData) => previousData,
  });
}

export interface SubscriptionPlanLite {
  id: string;
  name: string;
  slug: string;
  basePriceOre: number;
  cycleFrequencyUnit: string;
  cycleFrequencyValue: number;
  active?: boolean;
}

export function useSubscriptionPlansLite() {
  return useQuery<SubscriptionPlanLite[]>({
    queryKey: ["/api/admin/subscription-plans"],
    queryFn: () => fetchJson<SubscriptionPlanLite[]>("/api/admin/subscription-plans"),
  });
}

function invalidateInternalSubscriptionLists(qc: ReturnType<typeof useQueryClient>): void {
  qc.invalidateQueries({ queryKey: INTERNAL_SUBSCRIPTIONS_QUERY_KEY });
  qc.invalidateQueries({ queryKey: ["/api/admin/sidebar-counts"] });
  qc.invalidateQueries({ queryKey: ["/api/admin/subscriptions/stats"] });
  qc.invalidateQueries({ queryKey: [`/api/admin/subscriptions/at-risk?limit=10`] });
}

async function postSubscriptionAction(id: string, action: string, body?: unknown): Promise<unknown> {
  const res = await apiRequest("POST", `/api/admin/internal-subscriptions/${id}/${action}`, body ?? {});
  return res.json();
}

export function usePauseSubscription() {
  const qc = useQueryClient();
  return useMutation<unknown, Error, { id: string; until?: string | null }>({
    mutationFn: ({ id, until }) => postSubscriptionAction(id, "pause", until ? { until } : {}),
    onSuccess: () => invalidateInternalSubscriptionLists(qc),
  });
}

export function useResumeSubscription() {
  const qc = useQueryClient();
  return useMutation<unknown, Error, { id: string }>({
    mutationFn: ({ id }) => postSubscriptionAction(id, "resume"),
    onSuccess: () => invalidateInternalSubscriptionLists(qc),
  });
}

export function useSkipNextSubscription() {
  const qc = useQueryClient();
  return useMutation<unknown, Error, { id: string }>({
    mutationFn: ({ id }) => postSubscriptionAction(id, "skip-next"),
    onSuccess: () => invalidateInternalSubscriptionLists(qc),
  });
}

export function useCancelSubscription() {
  const qc = useQueryClient();
  return useMutation<unknown, Error, { id: string; atPeriodEnd: boolean; reason?: string | null }>({
    mutationFn: ({ id, atPeriodEnd, reason }) => postSubscriptionAction(id, "cancel", { atPeriodEnd, ...(reason ? { reason } : {}) }),
    onSuccess: () => invalidateInternalSubscriptionLists(qc),
  });
}

// ===== Task #387 — Manuelt fornyelses-panel =====

export interface RenewalRunPreview {
  subscriptionId: string;
  customerName: string | null;
  unitPriceOre: number;
  quantity: number;
  totalAmountOre: number;
  nextBillingAt: string;
  status: "would-renew" | "skipped" | "error";
  reason?: string;
}

export interface RenewalRunResult {
  considered: number;
  renewed: number;
  skipped: number;
  errors: number;
  totalAmountOre: number;
  dryRun: boolean;
  previews: RenewalRunPreview[];
}

export interface RenewalRunRow {
  id: string;
  startedAt: string;
  finishedAt: string | null;
  processed: number;
  succeeded: number;
  failed: number;
  skipped: number;
  totalAmountOre: number;
  dryRun: boolean;
  subscriptionId: string | null;
  triggeredByUserId: string | null;
  triggerSource: string;
  notes: string | null;
}

export interface RenewalRunsResponse {
  runs: RenewalRunRow[];
  last: RenewalRunRow | null;
}

export const RENEWAL_RUNS_QUERY_KEY = ["/api/admin/internal-subscriptions/_renewal-runs"] as const;

export function useRenewalRuns(limit = 20) {
  return useQuery<RenewalRunsResponse>({
    queryKey: [...RENEWAL_RUNS_QUERY_KEY, limit],
    queryFn: () => fetchJson<RenewalRunsResponse>(`/api/admin/internal-subscriptions/_renewal-runs?limit=${limit}`),
    refetchOnWindowFocus: false,
  });
}

async function postRenewalControl(path: string, body: { subscriptionId?: string; force?: boolean; dryRun?: boolean }): Promise<RenewalRunResult> {
  const res = await apiRequest("POST", `/api/admin/internal-subscriptions/${path}`, body);
  return res.json() as Promise<RenewalRunResult>;
}

export function useDryRunRenewals() {
  const qc = useQueryClient();
  return useMutation<RenewalRunResult, Error, { subscriptionId?: string; force?: boolean }>({
    mutationFn: (body) => postRenewalControl("_dry-run-renewals", body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: RENEWAL_RUNS_QUERY_KEY });
    },
  });
}

export function useForceRunRenewals() {
  const qc = useQueryClient();
  return useMutation<RenewalRunResult, Error, { subscriptionId?: string; force?: boolean }>({
    mutationFn: (body) => postRenewalControl("_run-renewals", body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: RENEWAL_RUNS_QUERY_KEY });
      invalidateInternalSubscriptionLists(qc);
    },
  });
}

// =====================================================================
// Task #1867 — Dunning-pipeline snapshot (AbonnementsMotoren-widget).
// =====================================================================

export interface DunningPipelineSnapshot {
  stages: {
    attempt_1: number;
    attempt_2: number;
    attempt_3: number;
    hard_cancel_7d: number;
    recovered_7d: number;
  };
  totals: {
    activeDunning: number;
    recoveryRate7d: number;
  };
  rows: Array<{
    subscriptionId: string;
    currentStage: string;
    attempts: number;
    nextAttemptAt: string | null;
    lastFailureReason: string | null;
    enteredAt: string;
  }>;
}

export const DUNNING_PIPELINE_QUERY_KEY = [
  "/api/admin/internal-subscriptions/_dunning/pipeline",
] as const;

export function useDunningPipeline() {
  return useQuery<DunningPipelineSnapshot>({
    queryKey: DUNNING_PIPELINE_QUERY_KEY,
    queryFn: () =>
      fetchJson<DunningPipelineSnapshot>(
        "/api/admin/internal-subscriptions/_dunning/pipeline",
      ),
    refetchOnWindowFocus: false,
  });
}

// =====================================================================
// Task #385 — Detalj-drawer for interne abonnementer.
// =====================================================================

export interface SubscriptionPlanPhaseLite {
  id: string;
  planId: string;
  sequence: number;
  kind: string;
  cycles: number | null;
  priceMode: string;
  value: number;
  label: string | null;
}

export interface LoyaltyTierLite {
  id: string;
  planId: string;
  sequence: number;
  name: string | null;
  thresholdKind: string;
  threshold: number;
  discountMode: string;
  value: number;
}

export interface SubscriptionPlanDetail {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  productName: string;
  productSlug: string | null;
  basePriceOre: number;
  status: string;
  cycleFrequencyUnit: string;
  cycleFrequencyValue: number;
  quantityPerDelivery: number;
  phases?: SubscriptionPlanPhaseLite[];
  loyaltyTiers?: LoyaltyTierLite[];
}

export interface InternalSubscriptionDetail {
  id: string;
  status: string;
  customerId: string | null;
  planId: string | null;
  startDate: string | null;
  endDate: string | null;
  cancelledDate: string | null;
  nextBillingAt: string | null;
  nextPaymentDate: string | null;
  recurringAmount: number | null;
  billingPeriod: string | null;
  billingInterval: number | null;
  totalRenewals: number | null;
  cycleFrequencyUnit: string | null;
  cycleFrequencyValue: number | null;
  quantityPerDelivery: number | null;
  currentCycleNumber: number | null;
  pausedUntil: string | null;
  cancelAtPeriodEnd: boolean | null;
  nextPriceOverride: number | null;
  startPhaseId: string | null;
  engine: string;
  createdAt: string;
  updatedAt: string;
  phone: string | null;
  psp?: string | null;
}

export interface SubscriptionEventRow {
  id: string;
  subscriptionId: string;
  kind: string;
  payload: Record<string, unknown> | null;
  actor: string | null;
  createdAt: string;
}

export interface SubscriptionOrderRow {
  id: string;
  status: string | null;
  paymentStatus: string | null;
  orderValue: number | null;
  currency: string | null;
  createdAt: string;
  sourceKind: string | null;
  firstName: string | null;
  lastName: string | null;
}

export interface SubscriptionDunningInfo {
  currentStage: string;
  attempts: number;
  nextAttemptAt: string | null;
  lastAttemptAt: string | null;
  lastFailureReason: string | null;
  declineCode: string | null;
  declineType: "soft" | "hard" | null;
  enteredAt: string;
}

export interface InternalSubscriptionDetailResponse {
  subscription: InternalSubscriptionDetail;
  plan: SubscriptionPlanDetail | null;
  events: SubscriptionEventRow[];
  orders: SubscriptionOrderRow[];
  dunning: SubscriptionDunningInfo | null;
}

export const internalSubscriptionDetailKey = (id: string) =>
  ["/api/admin/internal-subscriptions", id] as const;

export function useInternalSubscription(id: string | null | undefined) {
  return useQuery<InternalSubscriptionDetailResponse>({
    queryKey: internalSubscriptionDetailKey(id ?? ""),
    queryFn: () => fetchJson<InternalSubscriptionDetailResponse>(`/api/admin/internal-subscriptions/${encodeURIComponent(id ?? "")}`),
    enabled: !!id,
  });
}

function invalidateSubscriptionDetail(qc: ReturnType<typeof useQueryClient>, id: string): void {
  qc.invalidateQueries({ queryKey: internalSubscriptionDetailKey(id) });
  invalidateInternalSubscriptionLists(qc);
}

export function useChangeSubscriptionPlan() {
  const qc = useQueryClient();
  return useMutation<unknown, Error, { id: string; newPlanId: string }>({
    mutationFn: ({ id, newPlanId }) => postSubscriptionAction(id, "change-plan", { newPlanId }),
    onSuccess: (_data, vars) => invalidateSubscriptionDetail(qc, vars.id),
  });
}

// Pro-rata swap: see server/services/subscription-actions.ts.
export interface SwapPreviewResponse {
  ok: true;
  fromPlanId: string | null;
  toPlanId: string;
  newPlanName: string;
  newCycleUnit: string;
  newCycleValue: number;
  currentNextBillingAt: string | null;
  immediateNextBillingAt: string;
  proration: {
    cycleDays: number;
    daysRemaining: number;
    oldRecurringAmount: number;
    newPlanPrice: number;
    unusedCreditOre: number;
    newChargeOre: number;
    netChargeOre: number;
    forfeitedCreditOre: number;
  };
}

export type SwapTiming = "immediate" | "at_next_renewal";

export async function fetchSwapPlanPreview(id: string, newPlanId: string): Promise<SwapPreviewResponse> {
  return postSubscriptionAction(id, "swap-plan/preview", { newPlanId }) as Promise<SwapPreviewResponse>;
}

export function useSwapSubscriptionPlan() {
  const qc = useQueryClient();
  return useMutation<unknown, Error, { id: string; newPlanId: string; timing: SwapTiming }>({
    mutationFn: ({ id, newPlanId, timing }) => postSubscriptionAction(id, "swap-plan", { newPlanId, timing }),
    onSuccess: (_data, vars) => invalidateSubscriptionDetail(qc, vars.id),
  });
}

export function useSetNextBilling() {
  const qc = useQueryClient();
  return useMutation<unknown, Error, { id: string; date: string }>({
    mutationFn: ({ id, date }) => postSubscriptionAction(id, "set-next-billing", { date }),
    onSuccess: (_data, vars) => invalidateSubscriptionDetail(qc, vars.id),
  });
}

export function useOverrideNextPrice() {
  const qc = useQueryClient();
  return useMutation<unknown, Error, { id: string; amount: number }>({
    mutationFn: ({ id, amount }) => postSubscriptionAction(id, "override-price", { amount }),
    onSuccess: (_data, vars) => invalidateSubscriptionDetail(qc, vars.id),
  });
}

// Wrap the existing list-only mutations so the drawer can also invalidate
// the single-subscription detail query without losing the list invalidation
// the toolbar already relies on.
export function usePauseSubscriptionDetail() {
  const qc = useQueryClient();
  return useMutation<unknown, Error, { id: string; until?: string | null }>({
    mutationFn: ({ id, until }) => postSubscriptionAction(id, "pause", until ? { until } : {}),
    onSuccess: (_data, vars) => invalidateSubscriptionDetail(qc, vars.id),
  });
}

export function useResumeSubscriptionDetail() {
  const qc = useQueryClient();
  return useMutation<unknown, Error, { id: string }>({
    mutationFn: ({ id }) => postSubscriptionAction(id, "resume"),
    onSuccess: (_data, vars) => invalidateSubscriptionDetail(qc, vars.id),
  });
}

export function useSkipNextSubscriptionDetail() {
  const qc = useQueryClient();
  return useMutation<unknown, Error, { id: string }>({
    mutationFn: ({ id }) => postSubscriptionAction(id, "skip-next"),
    onSuccess: (_data, vars) => invalidateSubscriptionDetail(qc, vars.id),
  });
}

export function useCancelSubscriptionDetail() {
  const qc = useQueryClient();
  return useMutation<unknown, Error, { id: string; atPeriodEnd: boolean }>({
    mutationFn: ({ id, atPeriodEnd }) => postSubscriptionAction(id, "cancel", { atPeriodEnd }),
    onSuccess: (_data, vars) => invalidateSubscriptionDetail(qc, vars.id),
  });
}

// ===== Task #3152 — PSP / BillingProviderAdapter hooks =====

export interface PspSubscriptionSummary {
  providerSubscriptionId: string;
  status: string;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  metadata: Record<string, unknown>;
}

export interface PspInvoice {
  providerInvoiceId: string;
  amount: number;
  currency: string;
  status: string;
  dueDate: string | null;
  paidAt: string | null;
  hostedUrl: string | null;
}

export function usePspStatus(subscriptionId: string | null | undefined) {
  return useQuery<{ ok: true; summary: PspSubscriptionSummary } | { ok: false; error: string; unsupported?: boolean }>({
    queryKey: ["/api/admin/internal-subscriptions", subscriptionId, "psp-status"],
    queryFn: () => fetchJson(`/api/admin/internal-subscriptions/${encodeURIComponent(subscriptionId ?? "")}/psp-status`),
    enabled: !!subscriptionId,
    staleTime: 30_000,
    retry: false,
  });
}

export function usePspInvoices(subscriptionId: string | null | undefined) {
  return useQuery<{ ok: true; invoices: PspInvoice[] } | { ok: false; error: string; unsupported?: boolean }>({
    queryKey: ["/api/admin/internal-subscriptions", subscriptionId, "psp-invoices"],
    queryFn: () => fetchJson(`/api/admin/internal-subscriptions/${encodeURIComponent(subscriptionId ?? "")}/psp-invoices`),
    enabled: !!subscriptionId,
    staleTime: 60_000,
    retry: false,
  });
}

export function usePspPause() {
  const qc = useQueryClient();
  return useMutation<unknown, Error, { id: string; until?: string }>({
    mutationFn: ({ id, until }) => apiRequest("POST", `/api/admin/internal-subscriptions/${encodeURIComponent(id)}/psp-pause`, until ? { until } : {}),
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: ["/api/admin/internal-subscriptions", vars.id, "psp-status"] });
    },
  });
}

export function usePspResume() {
  const qc = useQueryClient();
  return useMutation<unknown, Error, { id: string }>({
    mutationFn: ({ id }) => apiRequest("POST", `/api/admin/internal-subscriptions/${encodeURIComponent(id)}/psp-resume`, {}),
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: ["/api/admin/internal-subscriptions", vars.id, "psp-status"] });
    },
  });
}

export function usePspApplyDiscount() {
  return useMutation<unknown, Error, { id: string; coupon: string }>({
    mutationFn: ({ id, coupon }) => apiRequest("POST", `/api/admin/internal-subscriptions/${encodeURIComponent(id)}/psp-apply-discount`, { coupon }),
  });
}

export async function fetchPspPaymentUpdateLink(
  id: string
): Promise<{ ok: true; url: string; expiresAt: string | null } | { ok: false; error: string; unsupported?: boolean }> {
  return fetchJson(`/api/admin/internal-subscriptions/${encodeURIComponent(id)}/psp-payment-update-link`);
}

export interface ReviewRow {
  id: string;
  productId: string | null;
  customerName: string | null;
  customerEmail: string | null;
  rating: number;
  title: string | null;
  reviewText: string | null;
  status: string;
  helpfulCount: number | null;
  notHelpfulCount: number | null;
  gyllenGlod: number | null;
  hudkvalitet: number | null;
  opplevdVerdi: number | null;
  brukervennlighet: number | null;
  villeAnbefalt: number | null;
  createdAt: string;
}

export function useAdminReviews(opts?: { status?: string; limit?: number }) {
  const params = new URLSearchParams();
  if (opts?.status) params.set("status", opts.status);
  if (opts?.limit) params.set("limit", String(opts.limit));
  const qs = params.toString();
  const url = `/api/admin/reviews${qs ? `?${qs}` : ""}`;
  return useQuery<ReviewRow[]>({
    queryKey: [url],
    queryFn: () => fetchJson<ReviewRow[]>(url),
  });
}

export interface ReviewStats {
  totalReviews: number;
  approvedReviews: number;
  pendingReviews: number;
  averageRating: number;
  attributeAverages: {
    gyllenGlod: number;
    hudkvalitet: number;
    opplevdVerdi: number;
    brukervennlighet: number;
    villeAnbefalt: number;
  };
}

export function useAdminReviewStats() {
  return useQuery<ReviewStats>({
    queryKey: ["/api/admin/reviews/stats"],
    queryFn: () => fetchJson<ReviewStats>("/api/admin/reviews/stats"),
  });
}

// Task #1843 — inline review-moderering fra ProduktDetaljDrawer.
// Optimistisk patch på `/api/admin/products/:productId/extended` så raden
// flytter status umiddelbart, før vi invaliderer for å hente ferskt fra server.
export function useApproveProductReviewInline(productId: string | null | undefined) {
  const queryClient = useQueryClient();
  const extendedKey = [`/api/admin/products/${productId}/extended`];
  return useMutation<unknown, Error, string, { previous: ProductExtended | undefined }>({
    mutationFn: async (reviewId: string) => {
      const res = await apiRequest("POST", `/api/admin/reviews/${reviewId}/approve`);
      return res.json();
    },
    onMutate: async (reviewId) => {
      if (!productId) return { previous: undefined };
      await queryClient.cancelQueries({ queryKey: extendedKey });
      const previous = queryClient.getQueryData<ProductExtended>(extendedKey);
      if (previous) {
        queryClient.setQueryData<ProductExtended>(extendedKey, {
          ...previous,
          reviews: previous.reviews.map((r) => (r.id === reviewId ? { ...r, status: "approved" } : r)),
        });
      }
      return { previous };
    },
    onError: (_err, _reviewId, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(extendedKey, ctx.previous);
    },
    onSettled: () => {
      if (productId) queryClient.invalidateQueries({ queryKey: extendedKey });
      queryClient.invalidateQueries({
        predicate: (q) => {
          const k = q.queryKey?.[0];
          return typeof k === "string" && k.startsWith("/api/admin/reviews");
        },
      });
    },
  });
}

export function useDeleteProductReviewInline(productId: string | null | undefined) {
  const queryClient = useQueryClient();
  const extendedKey = [`/api/admin/products/${productId}/extended`];
  return useMutation<unknown, Error, string, { previous: ProductExtended | undefined }>({
    mutationFn: async (reviewId) => {
      const res = await apiRequest("DELETE", `/api/admin/reviews/${reviewId}`);
      return res.json().catch(() => ({}));
    },
    onMutate: async (reviewId) => {
      if (!productId) return { previous: undefined };
      await queryClient.cancelQueries({ queryKey: extendedKey });
      const previous = queryClient.getQueryData<ProductExtended>(extendedKey);
      if (previous) {
        queryClient.setQueryData<ProductExtended>(extendedKey, {
          ...previous,
          reviews: previous.reviews.filter((r) => r.id !== reviewId),
        });
      }
      return { previous };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(extendedKey, ctx.previous);
    },
    onSettled: () => {
      if (productId) queryClient.invalidateQueries({ queryKey: extendedKey });
      queryClient.invalidateQueries({
        predicate: (q) => {
          const k = q.queryKey?.[0];
          return typeof k === "string" && k.startsWith("/api/admin/reviews");
        },
      });
    },
  });
}

// Task #1859 — inline-redigering av review-tekst (tittel/innhold/rating)
// fra ProduktDetaljDrawer. Bruker eksisterende PUT /api/admin/reviews/:id
// og optimistisk patch på samme `extended`-key som approve/reject/delete.
export function useUpdateProductReviewInline(productId: string | null | undefined) {
  const queryClient = useQueryClient();
  const extendedKey = [`/api/admin/products/${productId}/extended`];
  return useMutation<
    unknown,
    Error,
    { id: string; title: string; content: string; rating: number },
    { previous: ProductExtended | undefined }
  >({
    mutationFn: async ({ id, title, content, rating }) => {
      const res = await apiRequest("PUT", `/api/admin/reviews/${id}`, { title, content, rating });
      return res.json();
    },
    onMutate: async ({ id, title, content, rating }) => {
      if (!productId) return { previous: undefined };
      await queryClient.cancelQueries({ queryKey: extendedKey });
      const previous = queryClient.getQueryData<ProductExtended>(extendedKey);
      if (previous) {
        queryClient.setQueryData<ProductExtended>(extendedKey, {
          ...previous,
          reviews: previous.reviews.map((r) => (r.id === id ? { ...r, title, content, rating } : r)),
        });
      }
      return { previous };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(extendedKey, ctx.previous);
    },
    onSettled: () => {
      if (productId) queryClient.invalidateQueries({ queryKey: extendedKey });
      queryClient.invalidateQueries({
        predicate: (q) => {
          const k = q.queryKey?.[0];
          return typeof k === "string" && k.startsWith("/api/admin/reviews");
        },
      });
    },
  });
}

export function useRejectProductReviewInline(productId: string | null | undefined) {
  const queryClient = useQueryClient();
  const extendedKey = [`/api/admin/products/${productId}/extended`];
  return useMutation<unknown, Error, { id: string; reason?: string }, { previous: ProductExtended | undefined }>({
    mutationFn: async ({ id, reason }) => {
      const res = await apiRequest("POST", `/api/admin/reviews/${id}/reject`, { reason: reason || "Ikke godkjent" });
      return res.json();
    },
    onMutate: async ({ id }) => {
      if (!productId) return { previous: undefined };
      await queryClient.cancelQueries({ queryKey: extendedKey });
      const previous = queryClient.getQueryData<ProductExtended>(extendedKey);
      if (previous) {
        queryClient.setQueryData<ProductExtended>(extendedKey, {
          ...previous,
          reviews: previous.reviews.map((r) => (r.id === id ? { ...r, status: "rejected" } : r)),
        });
      }
      return { previous };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(extendedKey, ctx.previous);
    },
    onSettled: () => {
      if (productId) queryClient.invalidateQueries({ queryKey: extendedKey });
      queryClient.invalidateQueries({
        predicate: (q) => {
          const k = q.queryKey?.[0];
          return typeof k === "string" && k.startsWith("/api/admin/reviews");
        },
      });
    },
  });
}

export interface CommunicationLogRow {
  id: string;
  channel: string;
  type: string;
  recipientAddress: string | null;
  recipientName: string | null;
  senderAddress: string | null;
  subject: string | null;
  status: string;
  errorMessage: string | null;
  relatedEntityType: string | null;
  relatedEntityId: string | null;
  createdAt: string;
  // Task #395 — utboks-felter
  retryCount?: number | null;
  nextRetryAt?: string | null;
  sentAt?: string | null;
}

export interface CommunicationLogResponse {
  logs: CommunicationLogRow[];
  total: number;
  limit: number;
  offset: number;
}

export function useCommunicationLog(opts?: {
  channel?: string;
  status?: string;
  type?: string;
  search?: string;
  dateFrom?: string;
  dateTo?: string;
  limit?: number;
  offset?: number;
  // Task #1146 — Filtrer rader som flush-jobben har gitt opp
  // (status='failed' AND retryCount >= 3). Speiler daily-alert-kriteriene.
  permanentlyFailed?: boolean;
  // Task #468 — Engasjement-nivå-filter for utboks. "high" = e-post er
  // åpnet/klikket (eller SMS er levert ifølge DLR). "low" = sendt men
  // ikke åpnet (eller SMS feilet/ikke levert).
  engagementLevel?: "high" | "low";
}) {
  const params = new URLSearchParams();
  if (opts?.channel) params.set("channel", opts.channel);
  if (opts?.status) params.set("status", opts.status);
  if (opts?.type) params.set("type", opts.type);
  if (opts?.search) params.set("search", opts.search);
  if (opts?.dateFrom) params.set("dateFrom", opts.dateFrom);
  if (opts?.dateTo) params.set("dateTo", opts.dateTo);
  if (opts?.limit) params.set("limit", String(opts.limit));
  if (opts?.offset) params.set("offset", String(opts.offset));
  if (opts?.permanentlyFailed) params.set("permanentlyFailed", "1");
  if (opts?.engagementLevel) params.set("engagementLevel", opts.engagementLevel);
  const qs = params.toString();
  const url = `/api/admin/communication-log${qs ? `?${qs}` : ""}`;
  return useQuery<CommunicationLogResponse>({
    queryKey: [url],
    queryFn: () => fetchJson<CommunicationLogResponse>(url),
  });
}

// Task #1891 — Innboks P1: support_threads-modell.
export interface SupportThreadRow {
  id: string;
  frontId: string | null;
  customerId: string | null;
  customerName: string | null;
  customerEmail: string | null;
  customerPhone: string | null;
  channel: string;
  subject: string | null;
  status: string;
  priority: string;
  slaCategory: string;
  firstResponseAt: string | null;
  resolvedAt: string | null;
  lastCustomerMessageAt: string | null;
  lastAgentMessageAt: string | null;
  assignedTo: string | null;
  createdAt: string;
  metadata: Record<string, unknown> | null;
  // Task #1915 — per-bruker lest-markør for innlogget agent. null = aldri lest.
  readAt?: string | null;
}

export interface SupportThreadListResponse {
  threads: SupportThreadRow[];
  total: number;
  limit: number;
  offset: number;
}

// Task #1918 + #1932 — vedlegg på lagrede meldinger (lest fra
// `support_messages.metadata.attachments` / `communication_logs.metadata.attachments`).
// `objectPath` er allerede normalisert til `/objects/<id>` av serveren,
// og kan brukes direkte som nedlastings-URL.
export interface SupportMessageAttachment {
  filename: string;
  contentType: string | null;
  objectPath: string;
  size: number;
}

export interface SupportThreadMessage {
  id: string;
  direction: "in" | "out" | string;
  channel: string;
  body: string;
  sender: string | null;
  communicationLogId: string | null;
  createdAt: string;
  metadata: (Record<string, unknown> & { attachments?: SupportMessageAttachment[] }) | null;
}

export interface SupportThreadNote {
  id: string;
  authorId: string | null;
  authorName: string | null;
  body: string;
  createdAt: string;
}

export interface SupportThreadCustomer {
  id: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  club: string | null;
  orderCount: number;
  totalSpentOre: number;
  subscriptions: { id: string; status: string }[];
}

export interface SupportThreadDetail {
  thread: SupportThreadRow;
  messages: SupportThreadMessage[];
  notes: SupportThreadNote[];
  customer: SupportThreadCustomer | null;
  sla: {
    category: string;
    firstResponseMinutes: number;
    resolutionMinutes: number;
    ageMinutes: number;
    firstResponseRemainingMinutes: number;
    resolutionRemainingMinutes: number;
    firstResponseBreached: boolean;
    resolutionBreached: boolean;
    escalateOnBreach: boolean;
  } | null;
}

export function useSupportThreads(opts?: { status?: string; channel?: string; search?: string; slaCategory?: string; assignedTo?: string; limit?: number; offset?: number }) {
  const params = new URLSearchParams();
  if (opts?.status) params.set("status", opts.status);
  if (opts?.channel) params.set("channel", opts.channel);
  if (opts?.search) params.set("search", opts.search);
  if (opts?.slaCategory) params.set("slaCategory", opts.slaCategory);
  if (opts?.assignedTo) params.set("assignedTo", opts.assignedTo);
  if (opts?.limit) params.set("limit", String(opts.limit));
  if (opts?.offset) params.set("offset", String(opts.offset));
  const qs = params.toString();
  const url = `/api/admin/support/threads${qs ? `?${qs}` : ""}`;
  return useQuery<SupportThreadListResponse>({
    queryKey: [url],
    queryFn: () => fetchJson<SupportThreadListResponse>(url),
  });
}

export function useSupportThread(id: string | null | undefined) {
  return useQuery<SupportThreadDetail>({
    queryKey: ["/api/admin/support/threads", id],
    queryFn: () => fetchJson<SupportThreadDetail>(`/api/admin/support/threads/${encodeURIComponent(id!)}`),
    enabled: !!id,
  });
}

// Task #1893 — Innboks: tildeling, prioritet, presence, audit, bulk.
function invalidateSupportThreads(qc: ReturnType<typeof useQueryClient>) {
  qc.invalidateQueries({
    predicate: (q) => {
      const k = q.queryKey[0];
      return typeof k === "string" && (
        k.startsWith("/api/admin/support/threads") ||
        k === "/api/admin/inbox/sla-status"
      );
    },
  });
}

export function useAssignSupportThread() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, userId }: { id: string; userId: string | null }) =>
      fetchJson<{ ok: true; assignedTo: string | null }>(
        `/api/admin/support/threads/${encodeURIComponent(id)}/assign`,
        { method: "POST", body: JSON.stringify({ userId }) },
      ),
    onSuccess: () => invalidateSupportThreads(qc),
  });
}

export function useTakeSupportThread() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) =>
      fetchJson<{ ok: true; assignedTo: string }>(
        `/api/admin/support/threads/${encodeURIComponent(id)}/take`,
        { method: "POST" },
      ),
    onSuccess: () => invalidateSupportThreads(qc),
  });
}

export function useSetSupportThreadPriority() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, priority }: { id: string; priority: "low" | "normal" | "high" | "urgent" }) =>
      fetchJson<{ ok: true; priority: string }>(
        `/api/admin/support/threads/${encodeURIComponent(id)}/priority`,
        { method: "POST", body: JSON.stringify({ priority }) },
      ),
    onSuccess: () => invalidateSupportThreads(qc),
  });
}

export interface SupportPresenceViewer {
  userId: string;
  userName: string;
  lastSeenAt: string;
  typing: boolean;
  typingUpdatedAt: string | null;
}

export function useSupportThreadPresence(id: string | null | undefined) {
  return useQuery<{ viewers: SupportPresenceViewer[] }>({
    queryKey: ["/api/admin/support/threads", id, "presence"],
    queryFn: () => fetchJson(`/api/admin/support/threads/${encodeURIComponent(id!)}/presence`),
    enabled: !!id,
    refetchInterval: 15_000,
  });
}

// Task #1915 — Marker tråd som lest for innlogget agent. Invaliderer
// support/threads-listene slik at unread-highlight + teller forsvinner.
export function useMarkSupportThreadRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) =>
      fetchJson<{ ok: true; lastReadAt: string }>(
        `/api/admin/support/threads/${encodeURIComponent(id)}/read`,
        { method: "POST" },
      ),
    onSuccess: () => invalidateSupportThreads(qc),
  });
}

export function useSupportThreadHeartbeat() {
  return useMutation({
    mutationFn: async (input: string | { id: string; typing?: boolean }) => {
      const id = typeof input === "string" ? input : input.id;
      const typing = typeof input === "string" ? false : input.typing === true;
      return fetchJson<{ ok: true }>(`/api/admin/support/threads/${encodeURIComponent(id)}/heartbeat`, {
        method: "POST",
        body: JSON.stringify({ typing }),
      });
    },
  });
}

// Task #1918 — vedlegg-input for støtte-svar med filer.
export interface SupportReplyAttachmentInput {
  objectPath: string;
  filename: string;
  contentType?: string;
  size?: number;
}

export interface SupportAiDraftResult {
  draft: string;
  basedOnMessageId: string;
  generatedAt: string;
  model: string;
  cached: boolean;
}

export function useGenerateSupportAiDraft(threadId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation<SupportAiDraftResult, Error, { force?: boolean } | undefined>({
    mutationFn: async (vars) => {
      if (!threadId) throw new Error("Mangler tråd-id");
      const force = vars?.force ? "?force=1" : "";
      return fetchJson<SupportAiDraftResult>(
        `/api/admin/support/threads/${encodeURIComponent(threadId)}/ai-draft${force}`,
        { method: "POST", body: JSON.stringify({}) },
      );
    },
    onSuccess: () => {
      if (!threadId) return;
      qc.invalidateQueries({ queryKey: ["/api/admin/support/threads", threadId] });
    },
  });
}

export function useDismissSupportAiDraft(threadId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation<{ ok: true; dismissedForMessageId: string | null }, Error, void>({
    mutationFn: async () => {
      if (!threadId) throw new Error("Mangler tråd-id");
      return fetchJson(
        `/api/admin/support/threads/${encodeURIComponent(threadId)}/ai-draft/dismiss`,
        { method: "POST", body: JSON.stringify({}) },
      );
    },
    onSuccess: () => {
      if (!threadId) return;
      qc.invalidateQueries({ queryKey: ["/api/admin/support/threads", threadId] });
    },
  });
}

export interface SupportThreadAuditEntry {
  id: string;
  adminUser: string;
  action: string;
  details: unknown;
  ipAddress: string | null;
  createdAt: string;
}

export function useSupportThreadAudit(id: string | null | undefined) {
  return useQuery<{ entries: SupportThreadAuditEntry[] }>({
    queryKey: ["/api/admin/support/threads", id, "audit"],
    queryFn: () => fetchJson(`/api/admin/support/threads/${encodeURIComponent(id!)}/audit`),
    enabled: !!id,
  });
}

export function useBulkAssignSupportThreads() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ ids, userId }: { ids: string[]; userId: string | null }) =>
      fetchJson<{ ok: true; updated: number }>(`/api/admin/support/threads/bulk-assign`, {
        method: "POST",
        body: JSON.stringify({ ids, userId }),
      }),
    onSuccess: () => invalidateSupportThreads(qc),
  });
}

export function useBulkPrioritySupportThreads() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ ids, priority }: { ids: string[]; priority: "low" | "normal" | "high" | "urgent" }) =>
      fetchJson<{ ok: true; updated: number }>(`/api/admin/support/threads/bulk-priority`, {
        method: "POST",
        body: JSON.stringify({ ids, priority }),
      }),
    onSuccess: () => invalidateSupportThreads(qc),
  });
}

export function useBulkCloseSupportThreads() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (ids: string[]) =>
      fetchJson<{ ok: true; closed: number }>(`/api/admin/support/threads/bulk-close`, {
        method: "POST",
        body: JSON.stringify({ ids }),
      }),
    onSuccess: () => invalidateSupportThreads(qc),
  });
}

export function useBulkMacroSupportThreads() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ ids, macroId }: { ids: string[]; macroId: string }) =>
      fetchJson<{ ok: true; applied: number }>(`/api/admin/support/threads/bulk-macro`, {
        method: "POST",
        body: JSON.stringify({ ids, macroId }),
      }),
    onSuccess: () => invalidateSupportThreads(qc),
  });
}

export async function bulkExportSupportThreadsCsv(ids: string[]): Promise<void> {
  const r = await fetch(`/api/admin/support/threads/bulk-export`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids }),
  });
  if (!r.ok) throw new Error(`Eksport feilet (${r.status})`);
  const blob = await r.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `innboks-saker-${Date.now()}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export interface CommunicationLogStats {
  totalSent: number;
  totalFailed: number;
  failureRate: number;
  last24h: number;
  last7d: number;
}

export function useCommunicationLogStats() {
  return useQuery<CommunicationLogStats>({
    queryKey: ["/api/admin/communication-log/stats"],
    queryFn: () => fetchJson<CommunicationLogStats>("/api/admin/communication-log/stats"),
  });
}

// Task #395 — E-post-utboks
export interface EmailOutboxStats {
  windowMs: number;
  window: string;
  queued: number;
  sent: number;
  bouncing: number;
  failed: number;
  totalInWindow: number;
  bounceRate: number;
  avgDeliveryMs: number | null;
}

export function useEmailOutboxStats(window: "1h" | "24h" | "7d" | "30d" = "24h") {
  const url = `/api/admin/email-outbox/stats?window=${window}`;
  return useQuery<EmailOutboxStats>({
    queryKey: [url],
    queryFn: () => fetchJson<EmailOutboxStats>(url),
    refetchInterval: 15_000,
  });
}

// Task #448 — engagement-rapport per template-kind (open/click-rate fra Resend).
export interface EmailEngagementRow {
  kind: string;
  sent: number;
  delivered: number;
  opened: number;
  clicked: number;
  bounced: number;
  complained: number;
  openRate: number;
  clickRate: number;
}

export function useEmailEngagementByKind(window: "7d" | "30d" = "30d") {
  const url = `/api/admin/email-engagement/by-kind?window=${window}`;
  return useQuery<{ window: string; rows: EmailEngagementRow[] }>({
    queryKey: [url],
    queryFn: () => fetchJson(url),
    refetchInterval: 60_000,
  });
}

// Task #448 — DLR-status per Twilio-flyt for SMS-flows-siden.
export interface SmsDlrFlowRow {
  type: string;
  total: number;
  delivered: number;
  failed: number;
  queued: number;
  deliveryRate: number;
}

export function useSmsDlrByFlow(window: "7d" | "30d" = "30d") {
  const url = `/api/admin/sms-dlr/by-flow?window=${window}`;
  return useQuery<{ window: string; rows: SmsDlrFlowRow[] }>({
    queryKey: [url],
    queryFn: () => fetchJson(url),
    refetchInterval: 60_000,
  });
}

// Task #468 — Engasjement og leveranse per artikkel/kampanje (per relatert
// objekt). Driver "Per relatert objekt"-kortet og topp/bunn-listene i
// Markedsføring → Utboks og SMS-flows.
export interface EmailEngagementByEntityRow {
  entityType: string;
  entityId: string;
  type: string;
  sent: number;
  delivered: number;
  opened: number;
  clicked: number;
  bounced: number;
  openRate: number;
  clickRate: number;
}

export function useEmailEngagementByEntity(
  window: "7d" | "30d" = "30d",
  opts: { entityType?: string; limit?: number } = {},
) {
  const params = new URLSearchParams({ window });
  if (opts.entityType) params.set("entityType", opts.entityType);
  if (opts.limit) params.set("limit", String(opts.limit));
  const url = `/api/admin/email-engagement/by-entity?${params.toString()}`;
  return useQuery<{ window: string; rows: EmailEngagementByEntityRow[] }>({
    queryKey: [url],
    queryFn: () => fetchJson(url),
    refetchInterval: 60_000,
  });
}

export function useEmailEngagementTop(
  order: "best" | "worst" = "best",
  window: "7d" | "30d" = "30d",
  opts: { limit?: number; minSent?: number } = {},
) {
  const params = new URLSearchParams({ window, order });
  if (opts.limit) params.set("limit", String(opts.limit));
  if (opts.minSent) params.set("minSent", String(opts.minSent));
  const url = `/api/admin/email-engagement/top?${params.toString()}`;
  return useQuery<{ window: string; order: string; rows: EmailEngagementByEntityRow[] }>({
    queryKey: [url],
    queryFn: () => fetchJson(url),
    refetchInterval: 60_000,
  });
}

export interface SmsDlrByEntityRow {
  entityType: string;
  entityId: string;
  type: string;
  total: number;
  delivered: number;
  failed: number;
  queued: number;
  deliveryRate: number;
}

export function useSmsDlrByEntity(
  window: "7d" | "30d" = "30d",
  opts: { entityType?: string; limit?: number } = {},
) {
  const params = new URLSearchParams({ window });
  if (opts.entityType) params.set("entityType", opts.entityType);
  if (opts.limit) params.set("limit", String(opts.limit));
  const url = `/api/admin/sms-dlr/by-entity?${params.toString()}`;
  return useQuery<{ window: string; rows: SmsDlrByEntityRow[] }>({
    queryKey: [url],
    queryFn: () => fetchJson(url),
    refetchInterval: 60_000,
  });
}

export function useSmsDlrTop(
  order: "best" | "worst" = "best",
  window: "7d" | "30d" = "30d",
  opts: { limit?: number; minSent?: number } = {},
) {
  const params = new URLSearchParams({ window, order });
  if (opts.limit) params.set("limit", String(opts.limit));
  if (opts.minSent) params.set("minSent", String(opts.minSent));
  const url = `/api/admin/sms-dlr/top?${params.toString()}`;
  return useQuery<{ window: string; order: string; rows: SmsDlrByEntityRow[] }>({
    queryKey: [url],
    queryFn: () => fetchJson(url),
    refetchInterval: 60_000,
  });
}

// Task #448 — topp-sider fra gsc_metrics for SeoRadar.
export interface GscTopPageRow {
  pageUrl: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

export function useGscTopPages(days = 7) {
  const url = `/api/admin/gsc-metrics/top-pages?days=${days}`;
  return useQuery<{ days: number; rows: GscTopPageRow[] }>({
    queryKey: [url],
    queryFn: () => fetchJson(url),
    refetchInterval: 5 * 60_000,
  });
}

// Task #448 — kanal-fordeling fra ga4_metrics for RapportBygger.
export interface Ga4ChannelRow {
  dimensionValue: string;
  sessions: number;
  users: number;
  pageViews: number;
  conversions: number;
  revenue: number;
}

export function useGa4ByChannel(days = 7, dimension: string = "sessionDefaultChannelGroup") {
  const url = `/api/admin/ga4-metrics/by-channel?days=${days}&dimension=${dimension}`;
  return useQuery<{ days: number; dimension: string; rows: Ga4ChannelRow[] }>({
    queryKey: [url],
    queryFn: () => fetchJson(url),
    refetchInterval: 5 * 60_000,
  });
}

export interface RetryResponse {
  ok: boolean;
  status: "sent" | "failed";
  messageId?: string | null;
  retryCount?: number;
  error?: string;
}

export function useRetryCommunicationLog() {
  const qc = useQueryClient();
  return useMutation<RetryResponse, Error, { id: string }>({
    mutationFn: async ({ id }) => {
      const res = await apiRequest("POST", `/api/admin/communication-log/${id}/retry`);
      return res.json();
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/communication-log"] });
      qc.invalidateQueries({ predicate: (q) => {
        const k = q.queryKey?.[0];
        return typeof k === "string" && k.startsWith("/api/admin/communication-log");
      }});
      qc.invalidateQueries({ predicate: (q) => {
        const k = q.queryKey?.[0];
        return typeof k === "string" && k.startsWith("/api/admin/email-outbox/stats");
      }});
      qc.invalidateQueries({ queryKey: ["/api/admin/sidebar-counts"] });
    },
  });
}

export interface BulkRetryResponse {
  ok: boolean;
  attempted: number;
  succeeded: number;
  failed: number;
  errors: Array<{ id: string; error: string }>;
}

// Task #1149 — Inkasso-rader (kind='inkasso_notice') som
// `processInvoiceRemindersFlush` har gitt opp etter MAX_ATTEMPTS forsøk.
// Speiler `useCommunicationLog({ permanentlyFailed: true })` for AI win-back,
// men for lovpålagt §9-varsel-flyten (egen tabell `invoice_reminders`).
export interface FinalFailedInkassoReminderRow {
  id: string;
  invoiceId: string;
  invoiceNumber: string | null;
  customerId: string | null;
  customerName: string | null;
  amount: number | null;
  retryCount: number;
  dueByLawAt: string | null;
  createdAt: string | null;
  flushError: string | null;
  flushFinalFailedAt: string | null;
}

export function useFinalFailedInkassoReminders(limit = 100) {
  const url = `/api/admin/collections/inkasso-final-failed?limit=${limit}`;
  return useQuery<{ items: FinalFailedInkassoReminderRow[]; total: number }>({
    queryKey: [url],
    queryFn: () => fetchJson(url),
  });
}

export function useRequeueFinalFailedInkasso() {
  const qc = useQueryClient();
  return useMutation<{ ok: boolean; id: string; retryCount: number }, Error, { id: string }>({
    mutationFn: async ({ id }) => {
      const res = await apiRequest(
        "POST",
        `/api/admin/collections/inkasso-reminders/${id}/requeue`,
      );
      return res.json();
    },
    onSettled: () => {
      qc.invalidateQueries({
        predicate: (q) => {
          const k = q.queryKey?.[0];
          return typeof k === "string" && k.startsWith("/api/admin/collections/");
        },
      });
      qc.invalidateQueries({ queryKey: ["/api/admin/sidebar-counts"] });
    },
  });
}

// Task #1153 — SMS-purringer (kind='reminder_1', channel='sms') som
// `processInvoiceRemindersFlush` har gitt opp etter MAX_ATTEMPTS forsøk.
// Speiler `useFinalFailedInkassoReminders` for inkasso-varsel-flyten,
// men for vennlig SMS-purring som er like usynlig når flush-jobben gir opp.
export interface FinalFailedSmsReminderRow {
  id: string;
  invoiceId: string;
  invoiceNumber: string | null;
  customerId: string | null;
  customerName: string | null;
  customerPhone: string | null;
  amount: number | null;
  retryCount: number;
  createdAt: string | null;
  flushError: string | null;
  flushFinalFailedAt: string | null;
}

export function useFinalFailedSmsReminders(limit = 100) {
  const url = `/api/admin/collections/sms-final-failed?limit=${limit}`;
  return useQuery<{ items: FinalFailedSmsReminderRow[]; total: number }>({
    queryKey: [url],
    queryFn: () => fetchJson(url),
  });
}

export function useRequeueFinalFailedSms() {
  const qc = useQueryClient();
  return useMutation<{ ok: boolean; id: string; retryCount: number }, Error, { id: string }>({
    mutationFn: async ({ id }) => {
      const res = await apiRequest(
        "POST",
        `/api/admin/collections/sms-reminders/${id}/requeue`,
      );
      return res.json();
    },
    onSettled: () => {
      qc.invalidateQueries({
        predicate: (q) => {
          const k = q.queryKey?.[0];
          return typeof k === "string" && k.startsWith("/api/admin/collections/");
        },
      });
      qc.invalidateQueries({ queryKey: ["/api/admin/sidebar-counts"] });
    },
  });
}

// Task #1146 — Manuell re-trigger for "gitt opp"-rader. Kaller /requeue
// (ikke /retry) — resetter retryCount=0, status=queued — så outbox-flush-
// jobben plukker raden opp som ny ved neste kjøring.
export function useRequeueFinalFailedLog() {
  const qc = useQueryClient();
  return useMutation<{ ok: boolean; status: string; retryCount: number }, Error, { id: string }>({
    mutationFn: async ({ id }) => {
      const res = await apiRequest("POST", `/api/admin/communication-log/${id}/requeue`);
      return res.json();
    },
    onSettled: () => {
      qc.invalidateQueries({ predicate: (q) => {
        const k = q.queryKey?.[0];
        return typeof k === "string" && (
          k.startsWith("/api/admin/communication-log") ||
          k.startsWith("/api/admin/email-outbox/stats")
        );
      }});
      qc.invalidateQueries({ queryKey: ["/api/admin/sidebar-counts"] });
    },
  });
}

// Task #1150 — Bulk-variant av useRequeueFinalFailedLog. Re-trigger alle
// "gitt opp"-rader (status='failed' OG retryCount >= MAX) for en kanal/type
// i én operasjon. Brukes av "Prøv igjen alle"-knappen i Markedsføring →
// Utboks når Permanent feilet-filteret er aktivt.
export function useBulkRequeueFinalFailedLogs() {
  const qc = useQueryClient();
  return useMutation<{ ok: boolean; updated: number; limit: number }, Error, {
    channel?: string;
    type?: string;
    limit?: number;
  }>({
    mutationFn: async (opts) => {
      const params = new URLSearchParams();
      if (opts.channel) params.set("channel", opts.channel);
      if (opts.type) params.set("type", opts.type);
      if (opts.limit) params.set("limit", String(opts.limit));
      const qs = params.toString();
      const url = `/api/admin/email-outbox/bulk-requeue${qs ? `?${qs}` : ""}`;
      const res = await apiRequest("POST", url);
      return res.json();
    },
    onSettled: () => {
      qc.invalidateQueries({ predicate: (q) => {
        const k = q.queryKey?.[0];
        return typeof k === "string" && (
          k.startsWith("/api/admin/communication-log") ||
          k.startsWith("/api/admin/email-outbox/stats")
        );
      }});
      qc.invalidateQueries({ queryKey: ["/api/admin/sidebar-counts"] });
    },
  });
}

export function useBulkRetryEmailOutbox() {
  const qc = useQueryClient();
  return useMutation<BulkRetryResponse, Error, {
    status?: "failed" | "bouncing";
    olderThan?: "1h" | "24h" | "7d" | "30d";
    channel?: string;
    limit?: number;
  }>({
    mutationFn: async (opts) => {
      const params = new URLSearchParams();
      if (opts.status) params.set("status", opts.status);
      if (opts.olderThan) params.set("olderThan", opts.olderThan);
      if (opts.channel) params.set("channel", opts.channel);
      if (opts.limit) params.set("limit", String(opts.limit));
      const qs = params.toString();
      const url = `/api/admin/email-outbox/bulk-retry${qs ? `?${qs}` : ""}`;
      const res = await apiRequest("POST", url);
      return res.json();
    },
    onSettled: () => {
      qc.invalidateQueries({ predicate: (q) => {
        const k = q.queryKey?.[0];
        return typeof k === "string" && (
          k.startsWith("/api/admin/communication-log") ||
          k.startsWith("/api/admin/email-outbox/stats")
        );
      }});
      qc.invalidateQueries({ queryKey: ["/api/admin/sidebar-counts"] });
    },
  });
}

export interface FraudOrder {
  id: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  orderValue: number | null;
  status: string;
  fraudScore: number | null;
  fraudFlags: string | null;
  fraudReviewed: boolean | null;
  ipAddress: string | null;
  city: string | null;
  createdAt: string;
}

export function useFraudHighRisk(opts?: { minScore?: number }) {
  const params = new URLSearchParams();
  if (opts?.minScore != null) params.set("minScore", String(opts.minScore));
  const qs = params.toString();
  const url = `/api/admin/fraud/high-risk-orders${qs ? `?${qs}` : ""}`;
  return useQuery<FraudOrder[]>({
    queryKey: [url],
    queryFn: () => fetchJson<FraudOrder[]>(url),
  });
}

export interface FraudProfile {
  id: string;
  name: string | null;
  description: string | null;
  riskScore: number | null;
  isActive: boolean | null;
  matchCount: number | null;
  lastMatchedAt: string | null;
  createdAt: string;
}

export function useFraudProfiles() {
  return useQuery<FraudProfile[]>({
    queryKey: ["/api/admin/fraud/profiles"],
    queryFn: () => fetchJson<FraudProfile[]>("/api/admin/fraud/profiles"),
  });
}

// =============================================================================
// Task #1758 — Komplett svindel- og tracking-firewall-administrasjon
// =============================================================================

export interface FraudThresholds {
  reviewBandMin: number;
  finalBlockScore: number;
  updatedAt?: string;
  updatedBy?: string;
}
export function useFraudThresholds() {
  return useQuery<{ ok: boolean; thresholds: FraudThresholds }>({
    queryKey: ["/api/admin/fraud-thresholds"],
    queryFn: () => fetchJson("/api/admin/fraud-thresholds"),
  });
}
export function useUpdateFraudThresholds() {
  const qc = useQueryClient();
  return useMutation<unknown, Error, { reviewBandMin: number; finalBlockScore: number }>({
    mutationFn: async (body) => {
      const res = await apiRequest("PATCH", "/api/admin/fraud-thresholds", body);
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/fraud-thresholds"] });
    },
  });
}

export interface FraudRuleEntry {
  id: string;
  label: string;
  sub: string;
  enabled: boolean;
  category: "core" | "vipps" | "klarna";
}
export function useFraudRules() {
  return useQuery<{ ok: boolean; rules: FraudRuleEntry[]; updatedAt?: string; updatedBy?: string }>({
    queryKey: ["/api/admin/fraud-rules"],
    queryFn: () => fetchJson("/api/admin/fraud-rules"),
  });
}
export function useToggleFraudRule() {
  const qc = useQueryClient();
  return useMutation<unknown, Error, { id: string; enabled: boolean }>({
    mutationFn: async ({ id, enabled }) => {
      const res = await apiRequest("PATCH", `/api/admin/fraud-rules/${id}`, { enabled });
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/fraud-rules"] });
    },
  });
}

export interface TrackingFirewallChannels {
  channels: { meta: boolean; google: boolean; tiktok: boolean; ga4: boolean };
  autoDiscardAfterDays: number;
  updatedAt?: string;
  updatedBy?: string;
}
export function useTrackingFirewallChannels() {
  return useQuery<{ ok: boolean } & TrackingFirewallChannels>({
    queryKey: ["/api/admin/tracking-firewall-channels"],
    queryFn: () => fetchJson("/api/admin/tracking-firewall-channels"),
  });
}
export function useUpdateTrackingFirewallChannels() {
  const qc = useQueryClient();
  return useMutation<unknown, Error, { channels: TrackingFirewallChannels["channels"]; autoDiscardAfterDays: number }>({
    mutationFn: async (body) => {
      const res = await apiRequest("PATCH", "/api/admin/tracking-firewall-channels", body);
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/tracking-firewall-channels"] });
    },
  });
}

export interface PendingTrackingRow {
  id: string;
  orderId: string;
  eventKind: string;
  status: string;
  attempts: number;
  lastError: string | null;
  createdAt: string;
  originalEventTime: string | null;
  firedAt: string | null;
  fraudScore: number | null;
  compositeScore: number | null;
  trackingGateStatus: string | null;
  firstName: string | null;
  lastName: string | null;
  frontId: string | null;
  orderValue: number | null;
  orderStatus: string | null;
}
export function usePendingTracking(filters?: { channel?: string; status?: string; ageHours?: number; scoreBand?: "low" | "mid" | "high" | "" }) {
  const params = new URLSearchParams();
  if (filters?.channel) params.set("channel", filters.channel);
  if (filters?.status) params.set("status", filters.status);
  if (filters?.ageHours) params.set("ageHours", String(filters.ageHours));
  if (filters?.scoreBand) params.set("scoreBand", filters.scoreBand);
  const qs = params.toString();
  const url = `/api/admin/pending-tracking${qs ? `?${qs}` : ""}`;
  return useQuery<{ ok: boolean; queue: PendingTrackingRow[] }>({
    queryKey: [url],
    queryFn: () => fetchJson(url),
    refetchInterval: 30_000,
  });
}

// Alternativ tynnere DTO + hook for SvindelSenter-tabellen.
export interface TrackingQueueRow {
  id: string;
  orderId: string;
  eventKind: string;
  status: string;
  attempts: number | null;
  lastError: string | null;
  createdAt: string;
  originalEventTime: string | null;
  firstName: string | null;
  lastName: string | null;
  orderValue: number | null;
  fraudScore: number | null;
  gateStatus: string | null;
  orderStatus: string | null;
}

export function useTrackingQueue(opts?: {
  status?: string; eventKind?: string; channel?: string;
  scoreMin?: number; scoreMax?: number; ageDaysMax?: number;
  frontId?: string; limit?: number;
}) {
  const params = new URLSearchParams();
  if (opts?.status) params.set("status", opts.status);
  if (opts?.eventKind) params.set("eventKind", opts.eventKind);
  if (opts?.channel) params.set("channel", opts.channel);
  if (opts?.scoreMin != null) params.set("scoreMin", String(opts.scoreMin));
  if (opts?.scoreMax != null) params.set("scoreMax", String(opts.scoreMax));
  if (opts?.ageDaysMax != null) params.set("ageDaysMax", String(opts.ageDaysMax));
  if (opts?.frontId) params.set("frontId", opts.frontId);
  if (opts?.limit) params.set("limit", String(opts.limit));
  const qs = params.toString();
  const url = `/api/admin/pending-tracking${qs ? `?${qs}` : ""}`;
  return useQuery<{ ok: boolean; queue: TrackingQueueRow[] }>({
    queryKey: [url],
    queryFn: () => fetchJson<{ ok: boolean; queue: TrackingQueueRow[] }>(url),
    refetchInterval: 30_000,
  });
}

// Task #1758-fix — true audit-feed fra discarded_tracking_log
export interface DiscardedTrackingRow {
  id: string;
  orderId: string;
  eventKind: string;
  reason: string | null;
  rejectedBy: string | null;
  createdAt: string;
  fraudScore: number | null;
  frontId: string | null;
  firstName: string | null;
  lastName: string | null;
}
export function useDiscardedTracking(opts?: {
  eventKind?: string; reason?: string; channel?: string;
  frontId?: string; ageDaysMax?: number; limit?: number;
}) {
  const params = new URLSearchParams();
  if (opts?.eventKind) params.set("eventKind", opts.eventKind);
  if (opts?.reason) params.set("reason", opts.reason);
  if (opts?.channel) params.set("channel", opts.channel);
  if (opts?.frontId) params.set("frontId", opts.frontId);
  if (opts?.ageDaysMax != null) params.set("ageDaysMax", String(opts.ageDaysMax));
  if (opts?.limit) params.set("limit", String(opts.limit));
  const qs = params.toString();
  const url = `/api/admin/discarded-tracking${qs ? `?${qs}` : ""}`;
  return useQuery<{ ok: boolean; log: DiscardedTrackingRow[] }>({
    queryKey: [url],
    queryFn: () => fetchJson<{ ok: boolean; log: DiscardedTrackingRow[] }>(url),
    refetchInterval: 60_000,
  });
}

// Task #1758-fix — per-rad approve/reject for pending tracking-queue.
// Treffer eksisterende /api/admin/orders/:id/tracking/{approve,reject}.
export function useTrackingRowAction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { orderId: string; action: "approve" | "reject"; reason?: string }) => {
      const path = input.action === "approve"
        ? `/api/admin/orders/${input.orderId}/tracking/approve`
        : `/api/admin/orders/${input.orderId}/tracking/reject`;
      const res = await apiRequest("POST", path, input.action === "reject" ? { reason: input.reason ?? "manual_reject" } : {});
      return res.json() as Promise<{ ok: boolean }>;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ predicate: (q) => typeof q.queryKey[0] === "string" && (q.queryKey[0] as string).startsWith("/api/admin/pending-tracking") });
      queryClient.invalidateQueries({ predicate: (q) => typeof q.queryKey[0] === "string" && (q.queryKey[0] as string).startsWith("/api/admin/discarded-tracking") });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/fraud/kpi"] });
    },
  });
}

export function useTrackingBulkAction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { orderIds: string[]; action: "approve" | "reject"; reason?: string }) => {
      const res = await apiRequest("POST", "/api/admin/pending-tracking/bulk", input);
      return res.json() as Promise<{ ok: boolean; count: number }>;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ predicate: (q) => typeof q.queryKey[0] === "string" && (q.queryKey[0] as string).startsWith("/api/admin/pending-tracking") });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/fraud/kpi"] });
    },
  });
}

export interface FraudConfigDto {
  thresholds: { reviewBandMin: number; finalBlockScore: number; gateApprovedMax: number; gatePendingReviewMax: number };
  rules: Array<{ id: string; label: string; description: string; isActive: boolean; order: number }>;
  channels: { meta_capi: boolean; google_ec: boolean; tiktok_capi: boolean; ga4: boolean };
  autoDiscard: { enabled: boolean; afterDays: number };
  frontId?: string | null;
}

export function useFraudConfig(frontId?: string | null) {
  const url = frontId ? `/api/admin/fraud/config?frontId=${encodeURIComponent(frontId)}` : "/api/admin/fraud/config";
  return useQuery<{ ok: boolean } & FraudConfigDto>({
    queryKey: [url],
    queryFn: () => fetchJson<{ ok: boolean } & FraudConfigDto>(url),
  });
}

export function useUpdateFraudConfig(frontId?: string | null) {
  const queryClient = useQueryClient();
  const url = frontId ? `/api/admin/fraud/config?frontId=${encodeURIComponent(frontId)}` : "/api/admin/fraud/config";
  return useMutation({
    mutationFn: async (input: Partial<FraudConfigDto>) => {
      const res = await apiRequest("PUT", url, input);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ predicate: (q) => typeof q.queryKey[0] === "string" && (q.queryKey[0] as string).startsWith("/api/admin/fraud/config") });
    },
  });
}

export function useFraudDecision() {
  const qc = useQueryClient();
  return useMutation<unknown, Error, { orderId: string; action: FraudDecisionAction; reason?: string }>({
    // Task #2181 — mutationKey gir orb-telemetri-bussen et hint så
    // fraud-decisions emittes som `fraud.flagged` i stedet for generisk
    // `job.completed`.
    mutationKey: ["fraud", "decision"],
    mutationFn: async (body) => {
      const res = await apiRequest("POST", `/api/admin/orders/${body.orderId}/fraud-decision`, {
        action: body.action,
        reason: body.reason,
      });
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ predicate: (q) => {
        const k = String(q.queryKey[0] ?? "");
        return k.startsWith("/api/admin/pending-tracking")
          || k.startsWith("/api/admin/discarded-tracking")
          || k.startsWith("/api/admin/fraud/high-risk-orders")
          || k.startsWith("/api/admin/fraud-firewall/kpis")
          || k.startsWith("/api/admin/orders");
      }});
    },
  });
}

export function useFraudDecisionsBulk() {
  const qc = useQueryClient();
  return useMutation<unknown, Error, { orderIds: string[]; action: FraudDecisionAction; reason?: string }>({
    // Task #2181 — Bulk-fraud-decisions tagges også for orb-telemetri.
    mutationKey: ["fraud", "decision", "bulk"],
    mutationFn: async (body) => {
      const res = await apiRequest("POST", "/api/admin/fraud-decisions/bulk", body);
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ predicate: (q) => {
        const k = String(q.queryKey[0] ?? "");
        return k.startsWith("/api/admin/pending-tracking")
          || k.startsWith("/api/admin/discarded-tracking")
          || k.startsWith("/api/admin/fraud/high-risk-orders")
          || k.startsWith("/api/admin/fraud-firewall/kpis");
      }});
    },
  });
}


// Task #396 — Ventende-promoteringer-oversikt for adferds-signaturer.
export interface PendingPromotionMatch {
  visitor_id: string | null;
  created_at: string;
  match_kind: string | null;
  match_score: number | null;
  order_id: string | null;
}

export interface PendingPromotionSignature {
  id: string;
  signature_hash: string;
  status: "candidate" | "active" | "retired";
  observation_count: number | null;
  fraud_hit_count: number | null;
  precision: number | null;
  computed_precision: number | null;
  fingerprint_hashes: string[] | null;
  ip_prefixes: string[] | null;
  contact_hashes: string[] | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  promoted_at: string | null;
  first_seen_at: string | null;
  last_seen_at: string | null;
  recent_matches: PendingPromotionMatch[];
}

export interface PendingPromotionResponse {
  signatures: PendingPromotionSignature[];
  minObservations: number;
}

export function usePendingPromotionSignatures(opts?: { minObservations?: number }) {
  const params = new URLSearchParams();
  if (opts?.minObservations != null) params.set("minObservations", String(opts.minObservations));
  const qs = params.toString();
  const url = `/api/admin/behavioral/signatures/pending-promotion${qs ? `?${qs}` : ""}`;
  return useQuery<PendingPromotionResponse>({
    queryKey: [url],
    queryFn: () => fetchJson<PendingPromotionResponse>(url),
  });
}

export interface BulkLabelSignaturesInput {
  ids: string[];
  action: "confirm" | "retire";
  reason: string;
}

export interface BulkLabelSignaturesResult {
  ok: boolean;
  action: "confirm" | "retire";
  updated: number;
  missing: string[];
  requested: number;
}

export function useBulkLabelSignaturesMutation() {
  const qc = useQueryClient();
  return useMutation<BulkLabelSignaturesResult, Error, BulkLabelSignaturesInput>({
    mutationFn: async (input) => {
      const res = await apiRequest("POST", "/api/admin/behavioral/signatures/bulk-label", input);
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ predicate: (q) => {
        const key = q.queryKey[0];
        return typeof key === "string" && key.startsWith("/api/admin/behavioral/signatures");
      }});
    },
  });
}

export interface PromotionPreviewItem {
  signatureHash: string;
  visitorIds: string[];
  fraudHits: number;
  fingerprintCount: number;
  ipPrefixCount: number;
  contactCount: number;
  projectedStatus: "active" | "candidate";
  alreadyExists: boolean;
  currentStatus: string | null;
}

export interface PromoteSignaturesResponse {
  ok: boolean;
  promoted: number;
  retired: number;
  candidates: number;
  dryRun?: boolean;
  preview?: PromotionPreviewItem[];
}

export function usePromoteSignaturesMutation() {
  const qc = useQueryClient();
  return useMutation<PromoteSignaturesResponse, Error, { dryRun?: boolean }>({
    mutationFn: async ({ dryRun } = {}) => {
      const res = await apiRequest("POST", "/api/admin/behavioral/signatures/promote", { dryRun: dryRun === true });
      return res.json();
    },
    onSuccess: (data) => {
      if (!data.dryRun) {
        qc.invalidateQueries({ predicate: (q) => {
          const key = q.queryKey[0];
          return typeof key === "string" && key.startsWith("/api/admin/behavioral/signatures");
        }});
      }
    },
  });
}

import type { KeyboardEvent } from "react";

export function rowKeyboardProps(onActivate: () => void) {
  return {
    role: "button" as const,
    tabIndex: 0,
    onKeyDown: (e: KeyboardEvent<HTMLTableRowElement>) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onActivate();
      }
    },
  };
}

// Task #224 (T3): Angrerett-saker for Returbehandling-skjermen.
export interface WithdrawalRow {
  withdrawal: {
    id: string;
    orderId: string;
    customerId: string | null;
    frontId: string | null;
    requestedAt: string;
    reason: string | null;
    status: "pending" | "approved" | "in_transit" | "received" | "rejected" | "refunded";
    refundedAt: string | null;
    refundAmount: number | null;
    adminNote: string | null;
    // Task #449 — utvidede felter fra retur-portalen.
    proposedRefundAmount: number | null;
    customerPhotoPath: string | null;
    shippingLabelId: string | null;
    shippingLabelUrl: string | null;
    trackingNumber: string | null;
    carrier: string | null;
    carrierState: string | null;
    carrierUpdatedAt: string | null;
    receivedAt: string | null;
    lineSelections: Array<{ orderItemId: string; quantity: number }> | null;
  };
  order: {
    id: string;
    wooOrderId: string | null;
    firstName: string;
    lastName: string;
    orderValue: number | null;
    status: string | null;
  } | null;
  customer: { id: string; firstName: string | null; lastName: string | null; email: string | null } | null;
  front: { id: string; name: string } | null;
  // Task #630 — siste e-postvarsling fra email_outbox for return_label_ready.
  // Driver "E-post sendt / Levert / Bounce"-pillen i Returbehandling.
  notification: {
    id: string;
    status: string | null;
    toEmail: string | null;
    sentAt: string | null;
    deliveredAt: string | null;
    bouncedAt: string | null;
    complainedAt: string | null;
    lastError: string | null;
    updatedAt: string | null;
  } | null;
}

export function useWithdrawals(opts?: { status?: string; limit?: number }) {
  const params = new URLSearchParams();
  if (opts?.status) params.set("status", opts.status);
  if (opts?.limit) params.set("limit", String(opts.limit));
  const qs = params.toString();
  const url = `/api/admin/withdrawals${qs ? `?${qs}` : ""}`;
  return useQuery<{ withdrawals: WithdrawalRow[] }>({
    queryKey: [url],
    queryFn: () => fetchJson<{ withdrawals: WithdrawalRow[] }>(url),
  });
}

// =====================================================================
// Task #739 — Refusjoner / RMA
// =====================================================================
export type RefundStatus = "open" | "approved" | "rejected" | "received" | "done";
export type RefundReason =
  | "damaged"
  | "wrong_item"
  | "not_as_described"
  | "late_delivery"
  | "duplicate"
  | "fraudulent"
  | "requested_by_customer"
  | "other";
export type RefundType = "full" | "partial";

export interface RefundRow {
  id: string;
  orderId: string;
  frontId: string | null;
  customerId: string | null;
  type: RefundType;
  amountOre: number;
  currency: string;
  reason: RefundReason;
  reasonText: string | null;
  status: RefundStatus;
  createdBy: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  rejectedAt: string | null;
  rejectionReason: string | null;
  receivedAt: string | null;
  restocked: boolean;
  pspRefundReference: string | null;
  pspRefundedAt: string | null;
  adminNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RefundListItem {
  refund: RefundRow;
  order: {
    id: string;
    orderNumber: string | null;
    orderValue: number;
    status: string;
    source: string | null;
    firstName: string | null;
    lastName: string | null;
    phone: string | null;
    email: string | null;
  } | null;
  customer: { id: string; firstName: string | null; lastName: string | null; phone: string; email: string | null } | null;
  front: { id: string; name: string; slug: string } | null;
  // Task #1366 — siste betalings-metode for refusjonens ordre.
  payment: { provider: string; bnplMethod: string | null } | null;
}

export interface RefundStats {
  totalCount: number;
  totalOre: number;
  byStatus: Record<string, { count: number; sumOre: number }>;
  byReason: Record<string, { count: number; sumOre: number }>;
}

export function useRefunds(opts?: {
  status?: RefundStatus[];
  reason?: RefundReason[];
  frontId?: string;
  // Task #1576 — PSP-metode-filter. `provider` mappes mot
  // payments.provider (vipps, klarna, stripe, …) og `bnplMethod` mot
  // metadata.bnplMethod (vipps_senere, klarna_pay_later, …).
  provider?: string[];
  bnplMethod?: string[];
  limit?: number;
}) {
  const params = new URLSearchParams();
  if (opts?.status?.length) params.set("status", opts.status.join(","));
  if (opts?.reason?.length) params.set("reason", opts.reason.join(","));
  if (opts?.frontId) params.set("frontId", opts.frontId);
  if (opts?.provider?.length) params.set("provider", opts.provider.join(","));
  if (opts?.bnplMethod?.length) params.set("bnplMethod", opts.bnplMethod.join(","));
  if (opts?.limit) params.set("limit", String(opts.limit));
  const qs = params.toString();
  const url = `/api/admin/refunds${qs ? `?${qs}` : ""}`;
  return useQuery<{ refunds: RefundListItem[] }>({
    queryKey: [url],
    queryFn: () => fetchJson<{ refunds: RefundListItem[] }>(url),
  });
}

export function useRefundStats() {
  return useQuery<RefundStats>({
    queryKey: ["/api/admin/refunds/stats"],
    queryFn: () => fetchJson<RefundStats>("/api/admin/refunds/stats"),
  });
}

export interface CreateRefundInput {
  orderId: string;
  type: RefundType;
  amountOre?: number;
  reason: RefundReason;
  reasonText?: string | null;
  adminNote?: string | null;
  lines?: Array<{ orderItemId: string; quantity: number; warehouseId?: string | null }>;
  // Task #1865 — admin-aktør som utfører refusjonen. Sendes til
  // backend slik at audit-loggen viser hvem som trykket på knappen
  // (i tillegg til evt. session-basert sporing). Backend ignorerer
  // ukjente felter, så dette er trygt å sende selv om endepunktet
  // ennå ikke har spesifikk støtte.
  actorId?: string | null;
  actorEmail?: string | null;
}

export function useCreateRefund() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: CreateRefundInput) => {
      const res = await apiRequest("POST", "/api/admin/refunds", body);
      return res.json() as Promise<{ refund: RefundRow }>;
    },
    onSuccess: () => {
      // Task #1092 — useRefunds bruker `[url]` der url er
      // "/api/admin/refunds?…", mens stats bruker en fast nøkkel.
      // String-elementer i React Query matches eksakt, ikke prefix, så
      // vi må bruke predicate for å treffe alle filter-varianter.
      qc.invalidateQueries({
        predicate: (q) => {
          const k = q.queryKey[0];
          return typeof k === "string" && k.startsWith("/api/admin/refunds");
        },
      });
    },
  });
}

export type RefundPatchAction = "approve" | "reject" | "receive_restock" | "mark_done" | "set_psp_reference";

export function usePatchRefund() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      id: string;
      action: RefundPatchAction;
      rejectionReason?: string;
      adminNote?: string;
      pspRefundReference?: string;
      defaultWarehouseId?: string | null;
      restock?: boolean;
    }) => {
      const { id, ...body } = input;
      const res = await apiRequest("PATCH", `/api/admin/refunds/${id}`, body);
      return res.json() as Promise<{ refund: RefundRow }>;
    },
    onSuccess: () => {
      // Samme predicate-mønster som useCreateRefund (Task #1092) — string
      // queryKeys må match eksakt, så prefix-baserte invalideringer
      // krever predicate.
      qc.invalidateQueries({
        predicate: (q) => {
          const k = q.queryKey[0];
          return typeof k === "string" && k.startsWith("/api/admin/refunds");
        },
      });
    },
  });
}

export interface FrontSummary {
  id: string;
  slug: string;
  name: string;
  domain: string | null;
  isDefault: boolean;
  isActive: boolean;
}

export function useFronts() {
  return useQuery<FrontSummary[]>({
    queryKey: ["/api/admin/fronts"],
    queryFn: () => fetchJson<FrontSummary[]>("/api/admin/fronts"),
  });
}

export function useDefaultFront() {
  const q = useFronts();
  const front =
    q.data?.find((f) => f.isDefault && f.isActive) ??
    q.data?.find((f) => f.isDefault) ??
    q.data?.find((f) => f.isActive) ??
    q.data?.[0] ??
    null;
  return { ...q, front };
}

// =====================================================================
// Task #340 — bruker-invitasjoner
// =====================================================================
export type InviteStatus = "pending" | "accepted" | "revoked" | "expired";

export interface InviteFrontRole {
  frontId: string;
  role: "owner" | "editor" | "viewer" | "custom";
  customLabel?: string;
}

export interface UserInviteRow {
  id: string;
  email: string;
  role: string;
  displayName: string | null;
  invitedByEmail: string | null;
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
  emailSentAt: string | null;
  createdAt: string;
  // Task #2946 — forhåndsutfylt stilling/team vist i invite-listen.
  // Task #2945 — frontRoles eksponeres så edit-modalen kan prefille.
  title: string | null;
  team: string | null;
  frontRoles: InviteFrontRole[] | null;
  status: InviteStatus;
}

export function useUserInvites() {
  return useQuery<UserInviteRow[]>({
    queryKey: ["/api/admin/invites"],
    queryFn: () => fetchJson<UserInviteRow[]>("/api/admin/invites"),
  });
}

// =====================================================================
// Task #340 — rabatt-koder
// =====================================================================
export interface DiscountCodeRow {
  id: string;
  code: string;
  description: string | null;
  // Task #1966 — Avanserte typer (R-4).
  discountType: "percentage" | "fixed_amount" | "free_shipping" | "tiered" | "bxgy" | "bundle_fixed";
  discountValue: number;
  minOrderValue: number | null;
  maxUses: number | null;
  maxUsesPerCustomer: number | null;
  usesCount: number;
  startsAt: string | null;
  expiresAt: string | null;
  isActive: boolean;
  stackable: boolean;
  channels: string[] | null;
  audience: string | null;
  frontId: string | null;
  scope: "all" | "products" | "categories";
  scopeIds: string[] | null;
  // Task #1966 — Avanserte typer (R-4) — felter.
  tiers: Array<{
    minOrderValueOre: number;
    tierKind: "percent" | "fixed_ore";
    discountValue: number;
  }> | null;
  buyQuantity: number | null;
  getQuantity: number | null;
  getProductIds: string[] | null;
  bundleProductIds: string[] | null;
  bundleTotalOre: number | null;
  batchId: string | null;
  // Task #1965 — Promotion-paraply (R-3).
  triggerKind: "code" | "auto" | null;
  appliesTo: "all" | "subscription" | "one_time" | null;
  priority: number | null;
  stackWith: string[] | null;
  audienceRules: {
    firstOrderOnly?: boolean;
    customerTags?: string[];
    customerSegmentId?: string | null;
    rfmTier?: string[];
    hasActiveSubscription?: boolean | null;
    geoCountry?: string[];
    minOrderCount?: number | null;
  } | null;
  createdByUserId: string | null;
  createdAt: string;
  updatedAt: string;
}

export function useDiscountCodes() {
  return useQuery<DiscountCodeRow[]>({
    queryKey: ["/api/admin/discount-codes"],
    queryFn: () => fetchJson<DiscountCodeRow[]>("/api/admin/discount-codes"),
  });
}

// Task #1964 — UI-gap + quick wins for rabatt-koder.
// Tidsserie pr dag for innløsninger (basert på `orders.discount_code`-snapshot).
export interface DiscountCodeTimeseriesPoint {
  date: string;
  count: number;
  revenueOre: number;
  discountOre: number;
}
export interface DiscountCodeTimeseriesResponse {
  code: string;
  days: number;
  series: DiscountCodeTimeseriesPoint[];
}
export function useDiscountCodeTimeseries(id: string | null, days = 30) {
  const enabled = !!id;
  const url = id ? `/api/admin/discount-codes/${id}/usage-timeseries?days=${days}` : "";
  return useQuery<DiscountCodeTimeseriesResponse>({
    queryKey: [url],
    queryFn: () => fetchJson<DiscountCodeTimeseriesResponse>(url),
    enabled,
  });
}

export interface DiscountCodeTopRow {
  code: string;
  uses: number;
  revenueOre: number;
  discountOre: number;
}
export function useDiscountCodesTopByRevenue(days = 30, limit = 10) {
  const url = `/api/admin/discount-codes/top-by-revenue?days=${days}&limit=${limit}`;
  return useQuery<{ days: number; rows: DiscountCodeTopRow[] }>({
    queryKey: [url],
    queryFn: () => fetchJson<{ days: number; rows: DiscountCodeTopRow[] }>(url),
  });
}

export interface DiscountCodeAuditRow {
  id: string;
  action: string;
  createdAt: string;
  adminUser: string | null;
  details: unknown;
  ipAddress: string | null;
}
export function useDiscountCodeAudit(id: string | null) {
  const enabled = !!id;
  const url = id ? `/api/admin/discount-codes/${id}/audit` : "";
  return useQuery<{ rows: DiscountCodeAuditRow[] }>({
    queryKey: [url],
    queryFn: () => fetchJson<{ rows: DiscountCodeAuditRow[] }>(url),
    enabled,
  });
}

// Task #1966 — Batch-generering + LTV-rapport.
export interface DiscountBatchResponse {
  ok: boolean;
  batchId: string;
  created: DiscountCodeRow[];
  collisions: string[];
}
export function useCreateDiscountCodeBatch() {
  const qc = useQueryClient();
  return useMutation<DiscountBatchResponse, Error, { template: Record<string, unknown>; quantity: number; prefix?: string; length?: number }>({
    mutationFn: async (body) => {
      const r = await fetch("/api/admin/discount-codes/batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(body),
      });
      if (!r.ok) throw new Error((await r.json().catch(() => ({})))?.error ?? "Kunne ikke generere batch");
      return r.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/discount-codes"] });
    },
  });
}

export interface DiscountLtvRow {
  discountCodeId: string;
  code: string;
  frontId: string | null;
  customers: number;
  totalRevenueOre: number;
  avgLtvOre: number;
  baselineAvgLtvOre: number;
  upliftPct: number;
  // Task #1966 — 12-mnd retention pr. kode (andel redeemers med ≥2 ordre).
  retentionRate: number;
  baselineRetentionRate: number;
}
export interface DiscountLtvReport {
  generatedAt: string | null;
  windowMonths: number;
  rows: DiscountLtvRow[];
}
export function useDiscountCodeLtvReport() {
  return useQuery<DiscountLtvReport>({
    queryKey: ["/api/admin/discount-codes/ltv-report"],
    queryFn: () => fetchJson<DiscountLtvReport>("/api/admin/discount-codes/ltv-report"),
  });
}

// =====================================================================
// Sidebar counts (Task #336)
// =====================================================================
export type SidebarHubKey = "nettbutikk" | "innhold" | "marked" | "koblinger" | "matrixcore" | "prosjekter";

export interface SidebarCountsResponse {
  hubs: Record<string, Record<string, number>>;
  generatedAt: string;
  durationMs: number;
}

export const SIDEBAR_COUNTS_QUERY_KEY = ["/api/admin/sidebar-counts"] as const;

export function useSidebarCounts(hub: SidebarHubKey) {
  const query = useQuery<SidebarCountsResponse>({
    queryKey: SIDEBAR_COUNTS_QUERY_KEY,
    queryFn: () => fetchJson<SidebarCountsResponse>("/api/admin/sidebar-counts"),
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
    staleTime: 30_000,
    retry: 1,
  });
  const counts = (query.data?.hubs?.[hub] ?? {}) as Record<string, number>;
  return {
    counts,
    isLoading: query.isLoading,
    isError: query.isError,
    refetch: query.refetch,
  };
}

export interface PlatformUsageLimits {
  aiGenerations: number | null;
  apiCalls: number | null;
  storageGb: number | null;
  users: number | null;
}

export interface PlatformBilling {
  plan: string | null;
  monthlyAmountOre: number | null;
  currency: string;
  nextInvoiceAt: string | null;
  cardBrand: string | null;
  cardLast4: string | null;
  cardExpiry: string | null;
  usageLimits: PlatformUsageLimits;
  configured: boolean;
}

export function usePlatformBilling() {
  return useQuery<PlatformBilling>({
    queryKey: ["/api/admin/platform-billing"],
    queryFn: () => fetchJson<PlatformBilling>("/api/admin/platform-billing"),
    staleTime: 5 * 60_000,
  });
}

export function useUpdatePlatformUsageLimitsMutation() {
  const qc = useQueryClient();
  return useMutation<{ ok: boolean; usageLimits: PlatformUsageLimits }, Error, PlatformUsageLimits>({
    mutationFn: async (limits) => {
      const res = await apiRequest("PUT", "/api/admin/platform-billing/usage-limits", limits);
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/platform-billing"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/platform-usage"] });
    },
  });
}

export interface PlatformUsageItem {
  key: string;
  label: string;
  used: number;
  quota: number | null;
  unit: string;
  source: string;
}

export interface PlatformUsage {
  periodStart: string;
  periodEnd: string;
  items: PlatformUsageItem[];
}

export function usePlatformUsage() {
  return useQuery<PlatformUsage>({
    queryKey: ["/api/admin/platform-usage"],
    queryFn: () => fetchJson<PlatformUsage>("/api/admin/platform-usage"),
    staleTime: 60_000,
  });
}

// Task #2249 — full plattform-billing-config (plan-pris, MVA, overforbruks-
// priser, forbruks-tak). Lagres i `system_settings.platform_billing` og
// brukes av månedsfaktura-jobben.
export interface PlatformBillingConfig {
  basePlanCode: string;
  basePlanName: string;
  basePlanPriceOre: number;
  vatRate: number;
  aiOveragePerUnitOre: number;
  apiOveragePerUnitOre: number;
  smsOveragePerUnitOre: number;
  emailOveragePerUnitOre: number;
  storageOveragePerGbOre: number;
  paymentDueDays: number;
  usageLimits: {
    aiGenerations: number | null;
    apiCalls: number | null;
    smsSent: number | null;
    emailsSent: number | null;
    storageGb: number | null;
    users: number | null;
  };
}

export function usePlatformBillingConfig() {
  return useQuery<{ config: PlatformBillingConfig }>({
    queryKey: ["/api/admin/platform/billing-config"],
    queryFn: () => fetchJson<{ config: PlatformBillingConfig }>("/api/admin/platform/billing-config"),
    staleTime: 60_000,
  });
}

export function useUpdatePlatformBillingConfigMutation() {
  const qc = useQueryClient();
  return useMutation<{ ok: boolean; config: PlatformBillingConfig }, Error, PlatformBillingConfig>({
    mutationFn: async (config) => {
      const res = await apiRequest("POST", "/api/admin/platform/billing-config", config);
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/platform/billing-config"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/platform-billing"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/platform-usage"] });
    },
  });
}

export interface OrderMargin {
  orderId: string | null;
  orderNumber: string | null;
  revenueOre: number;
  cogsOre: number;
  marginOre: number;
  marginPercent: number | null;
  items: number;
  available: boolean;
}

export function useOrderMargin(id?: string | null) {
  const target = id && id.length > 0 ? id : "latest";
  return useQuery<OrderMargin>({
    queryKey: ["/api/admin/orders", target, "margin"],
    queryFn: () => fetchJson<OrderMargin>(`/api/admin/orders/${encodeURIComponent(target)}/margin`),
    staleTime: 60_000,
  });
}

// Task #804 — full ordre-detalj for OrdreDetalj-drawer (linjer, tidslinje,
// betaling, adresse, kontakt). Returnerer 404-response som NotFoundError slik
// at drawer-en kan falle tilbake til mock-data og merke det tydelig.
export interface OrderDetailLine {
  /** Task #1092 — order_items.id, brukes som `orderItemId` i partial refunds. */
  id?: string;
  navn: string;
  antall: number;
  /** Task #1092 — enhetspris i øre (brukes for å regne refusjonsbeløp). */
  unitPriceOre?: number;
  sum: string;
  /** Task #1561 — primær-bilde-URL for produktet (null hvis ingen). */
  bildeUrl?: string | null;
  /** Task #183 — snapshot-SKU fra order_items (null hvis ikke registrert). */
  sku?: string | null;
  /** Task #183 — pre-formatert enhetspris i kroner (f.eks. "kr 349,00"). */
  unitPrisFormatted?: string | null;
  /**
   * Task #1977 — Bundle B-4. Når linjen er en komponent i en bundle:
   * `parentBundleId` peker til `bundles.id`, `bundleInstanceId` grupperer
   * komponentene som hører sammen (én "Legg alle i kurv"-trykk),
   * `bundleComponentId` peker til `bundle_components.id` (for variant-
   * sjekk), og `variantSku` (når satt) er den valgte SKU-en fra
   * `bundle_variants` (kan avvike fra komponentens default-SKU).
   * Drawer-en grupperer linjer på (parentBundleId, bundleInstanceId).
   */
  parentBundleId?: string | null;
  bundleInstanceId?: string | null;
  bundleComponentId?: string | null;
  variantSku?: string | null;
}
export interface OrderDetailTimeStep {
  tid: string;
  tekst: string;
  ferdig: boolean;
  /** Task #955 — "internal" = Mottatt/betaling/manuelt fraktanker; "carrier" = polled tracking-events fra PostNord/Bring. */
  kind?: "internal" | "carrier";
  /** Task #955 — kilde-label for carrier-events (f.eks. "PostNord"). */
  kilde?: string;
}
export interface OrderDetailPayment { metode: string; ref: string }
export interface OrderDetailAddress { gate: string; postnr: string; by: string; frakt: string }
export interface OrderDetailContact { epost: string; tlf: string }

export interface OrderDetailRateAtDate {
  base: string;
  quote: string;
  rate: string;
  effectiveDate: string;
  source: string;
  rateId: string;
  orderDate: string;
  isExactDate: boolean;
  /** Task #1595 — bokført sum i base-valuta (orders.orderValue) og samme sum
   *  konvertert til quote-valuta via `rate`. Begge er null når ordre-summen
   *  mangler eller kursen ikke er numerisk. Pre-formaterte strenger
   *  (Intl.NumberFormat nb-NO, currency style) brukes direkte i UI. */
  orderAmount: number | null;
  orderAmountFormatted: string | null;
  convertedAmount: number | null;
  convertedAmountFormatted: string | null;
}

export interface OrderDetail {
  id: string;
  orderNumber: string | null;
  status: string;
  linjer: OrderDetailLine[];
  tidslinje: OrderDetailTimeStep[];
  betaling: OrderDetailPayment;
  adresse: OrderDetailAddress;
  kontakt: OrderDetailContact;
  /** Task #1438 — kurs aktiv på ordrens createdAt (orderCurrency → displayCurrency). */
  kursPaaOrdreDato?: OrderDetailRateAtDate | null;
  /** Task #1713 — ISO-tidspunkt for siste vellykkede sporings-poll
   * (nyeste shipment_tracking_events.createdAt, fallback shipments.updatedAt).
   * null hvis ordren ikke har en aktiv shipment med tracking ennå. */
  lastPolledAt?: string | null;
  source: "db";
}

export class OrderNotFoundError extends Error {
  constructor(public orderId: string) {
    super(`Ordre ikke funnet: ${orderId}`);
  }
}

async function fetchOrderDetail(id: string): Promise<OrderDetail> {
  const res = await fetch(`/api/admin/orders/${encodeURIComponent(id)}`, { credentials: "include" });
  if (res.status === 404) {
    throw new OrderNotFoundError(id);
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`${res.status} ${res.statusText}${text ? ` — ${text}` : ""}`);
  }
  return res.json() as Promise<OrderDetail>;
}

// Task #1568 — manuell carrier-poll fra OrdreDetalj-drawer-en. Backend
// rate-limit-er pr. shipment (60 sek) og returnerer 429 med
// retryAfterSec hvis polleren akkurat ble kjørt. Ved suksess
// invaliderer vi ordre-detalj-queryen så drawer-en henter de nye
// tracking-eventene umiddelbart.
export interface RefreshTrackingResponse {
  ok: boolean;
  shipmentId: string;
  carrier: string;
  trackingNumber: string | null;
  newEvents: number;
  eventCount: number;
  polledAt: string;
  error: string | null;
}

export function useRefreshOrderTracking(orderId?: string | null) {
  const qc = useQueryClient();
  return useMutation<RefreshTrackingResponse, Error, void>({
    mutationFn: async () => {
      if (!orderId) throw new Error("Mangler ordre-id");
      const res = await apiRequest("POST", `/api/admin/orders/${orderId}/refresh-tracking`);
      return res.json() as Promise<RefreshTrackingResponse>;
    },
    onSuccess: () => {
      if (!orderId) return;
      qc.invalidateQueries({ queryKey: ["/api/admin/orders", orderId, "detail"] });
      qc.invalidateQueries({
        predicate: (q) => {
          const k = q.queryKey[0];
          return typeof k === "string" && k === `/api/admin/orders/${orderId}/shipment`;
        },
      });
    },
  });
}

// Task #1971 — Hent og sett warehouse-ruting for en ordre.
export interface OrderWarehouseRouting {
  currentWarehouseId: string | null;
  currentWarehouse: { id: string; name: string; code: string } | null;
  suggestion: {
    warehouseId: string | null;
    reason: string;
    candidates: Array<{
      warehouseId: string;
      name: string;
      priority: number;
      isDefault: boolean;
      servesCountry: boolean;
      hasStock: boolean;
      missingSkus: string[];
    }>;
  };
  warehouses: Array<{
    id: string; code: string; name: string;
    isDefault: boolean | null; isThreepl: boolean | null;
    servesCountries: string[] | null; priority: number | null;
  }>;
}

export function useOrderWarehouseRouting(orderId?: string | null) {
  const enabled = !!orderId && orderId.length > 0;
  return useQuery<OrderWarehouseRouting, Error>({
    queryKey: ["/api/admin/orders", orderId ?? "", "warehouse-routing"],
    queryFn: async () => {
      const res = await fetch(`/api/admin/orders/${encodeURIComponent(orderId!)}/warehouse-routing`, { credentials: "include" });
      if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
      return res.json() as Promise<OrderWarehouseRouting>;
    },
    enabled,
    staleTime: 30_000,
  });
}

export function useUpdateOrderWarehouse(orderId?: string | null) {
  const qc = useQueryClient();
  return useMutation<{ success: true; warehouseId: string | null }, Error, { warehouseId: string | null }>({
    mutationFn: async ({ warehouseId }) => {
      if (!orderId) throw new Error("Mangler ordre-id");
      const res = await apiRequest("PATCH", `/api/admin/orders/${orderId}/warehouse`, { warehouseId });
      return res.json();
    },
    onSuccess: () => {
      if (!orderId) return;
      qc.invalidateQueries({ queryKey: ["/api/admin/orders", orderId, "warehouse-routing"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/orders", orderId, "detail"] });
    },
  });
}

export function useOrderDetail(id?: string | null) {
  const enabled = !!id && id.length > 0;
  return useQuery<OrderDetail, Error>({
    queryKey: ["/api/admin/orders", id ?? "", "detail"],
    queryFn: () => fetchOrderDetail(id!),
    enabled,
    staleTime: 30_000,
    retry: (failureCount, error) => {
      if (error instanceof OrderNotFoundError) return false;
      return failureCount < 2;
    },
  });
}

// Task #1865 — prefetch ordre-detalj fra liste-rad-hover slik at åpningen
// av drawer-en føles instant. Bruker samme key/staleTime som
// useOrderDetail. Returnerer en stabil callback fra kaller-siden — kalleren
// står for debounce (300 ms) for å unngå at vi piner backend ved skim.
export function usePrefetchOrderDetail() {
  const qc = useQueryClient();
  return (id: string | null | undefined) => {
    if (!id) return;
    qc.prefetchQuery({
      queryKey: ["/api/admin/orders", id, "detail"],
      queryFn: () => fetchOrderDetail(id),
      staleTime: 30_000,
    });
  };
}

// Task #1865 — Audit-tidslinje for sensitive handlinger (etikett,
// refusjon, status-endring). Hentet fra backend-event-tabellen som lages i
// en separat sak; her leser vi bare fra den. 404 og 501 (ikke implementert)
// behandles som "ingen events ennå" slik at UI-en ikke viser feil før
// backend-en er på plass.
export type OrderEventActor = {
  id: string | null;
  email: string | null;
  name: string | null;
} | null;

export interface OrderEventRow {
  id: string;
  ts: string;
  kind: string;
  summary: string | null;
  actor: OrderEventActor;
  diff: Record<string, { from: unknown; to: unknown }> | null;
  // Task #2009 — Auto-rerute-events (warehouse_auto_rerouted /
  // warehouse_auto_reroute_failed) lagrer fra/til-lager-IDer + årsak i
  // payload. Beholdes optional fordi eldre kinds (label_*, refund_issued
  // m.fl.) ikke alltid serialiserer payload.
  payload?: Record<string, unknown> | null;
}

async function fetchOrderEvents(id: string): Promise<OrderEventRow[]> {
  const res = await fetch(`/api/admin/orders/${encodeURIComponent(id)}/events`, { credentials: "include" });
  if (res.status === 404 || res.status === 501) return [];
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`${res.status} ${res.statusText}${text ? ` — ${text}` : ""}`);
  }
  const data = (await res.json()) as { events?: OrderEventRow[] } | OrderEventRow[];
  return Array.isArray(data) ? data : (data.events ?? []);
}

export function useOrderEvents(id?: string | null) {
  const enabled = !!id && id.length > 0;
  return useQuery<OrderEventRow[], Error>({
    queryKey: ["/api/admin/orders", id ?? "", "events"],
    queryFn: () => fetchOrderEvents(id!),
    enabled,
    staleTime: 30_000,
    retry: 1,
  });
}

export interface WooSyncStatus {
  latest: { id: string; syncType: string; status: string; startedAt: string; completedAt: string | null; recordsProcessed: number | null; errors: string | null } | null;
  latestInventory: { id: string; syncType: string; status: string; startedAt: string; completedAt: string | null; recordsProcessed: number | null; errors: string | null } | null;
  connected: boolean;
  totalLast24h: number;
  failuresLast24h: number;
  successLast24h: number;
}

export function useWooSyncStatus() {
  return useQuery<WooSyncStatus>({
    queryKey: ["/api/admin/woo-sync/status"],
    queryFn: () => fetchJson<WooSyncStatus>("/api/admin/woo-sync/status"),
    // Selv-gating polling (Task #429): så lenge siste Woo-sync er aktiv
    // (running/pending/partial) refetcher vi hvert 5. sek, slik at klienten
    // merker overgangen til ferdig/feilet uten manuell refresh. Sett av
    // status-verdier matcher backend (server/routes/sidebar-counts.ts som
    // bruker `('running','pending','partial')`) så badge i sidefelt og
    // polling-gating ikke divergerer.
    refetchInterval: (query) => {
      const data = query.state.data as WooSyncStatus | undefined;
      const s = data?.latest?.status;
      return s === "running" || s === "pending" || s === "partial" ? 5_000 : false;
    },
    refetchIntervalInBackground: false,
    staleTime: 2_000,
  });
}

export function useInvalidateSidebarCounts() {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: SIDEBAR_COUNTS_QUERY_KEY });
  };
}

// =====================================================================
// Badge counts + action items (Task #799)
// =====================================================================
// Disse to endepunktene returnerer 500 ved DB-feil i stedet for å lyve
// med tomme tall (server/routes/intelligence.ts:503-531). Sidebaren
// bruker `isError` herfra til å vise rødt feil-punktum på relaterte
// nav-items, slik at admin oppdager backend-/DB-problemer i stedet for
// å se en stille "0".

export interface BadgeCountsResponse {
  orders: number;
  fraud: number;
  customers: number;
  pendingReviews: number;
}

export const BADGE_COUNTS_QUERY_KEY = ["/api/admin/badge-counts"] as const;

export function useBadgeCounts() {
  return useQuery<BadgeCountsResponse>({
    queryKey: BADGE_COUNTS_QUERY_KEY,
    queryFn: () => fetchJson<BadgeCountsResponse>("/api/admin/badge-counts"),
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
    staleTime: 30_000,
    retry: 1,
  });
}

export interface ActionItemsResponse {
  pendingReviewArticles: Array<{ id: string; title: string | null; slug: string | null; createdAt: string | null; updatedAt: string | null; categoryId: string | null }>;
  fraudHeldOrders: Array<{ id: string; firstName: string | null; lastName: string | null; email: string | null; phone: string | null; fraudScore: number | null; fraudFlags: string | null; orderValue: number | null; createdAt: string | null }>;
  pendingContentPlans: Array<{ id: string; month: number; year: number; status: string; totalArticles: number | null; createdAt: string | null }>;
}

export const ACTION_ITEMS_QUERY_KEY = ["/api/admin/action-items"] as const;

export function useActionItems() {
  return useQuery<ActionItemsResponse>({
    queryKey: ACTION_ITEMS_QUERY_KEY,
    queryFn: () => fetchJson<ActionItemsResponse>("/api/admin/action-items"),
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    staleTime: 15_000,
    retry: 1,
  });
}

// =====================================================================
// Task #337 — Admin "mockup → real data" hooks for de syv sidene.
// =====================================================================

export interface PageList<T> { rows: T[]; page: number; pageSize: number; total: number }

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} — ${await res.text().catch(() => "")}`);
  return res.json() as Promise<T>;
}
async function patchJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "PATCH",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} — ${await res.text().catch(() => "")}`);
  return res.json() as Promise<T>;
}
async function putJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "PUT",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} — ${await res.text().catch(() => "")}`);
  return res.json() as Promise<T>;
}
async function deleteRequest(url: string): Promise<void> {
  const res = await fetch(url, { method: "DELETE", credentials: "include" });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} — ${await res.text().catch(() => "")}`);
}

export const adminModulesApi = {
  // Loyalty
  loyaltyPrograms: (q: { page?: number; search?: string } = {}) => {
    const sp = new URLSearchParams();
    if (q.page) sp.set("page", String(q.page));
    if (q.search) sp.set("search", q.search);
    return fetchJson<PageList<LoyaltyProgramRow>>(`/api/admin/loyalty/programs${sp.toString() ? `?${sp}` : ""}`);
  },
  createLoyaltyProgram: (body: Record<string, unknown>) => postJson<LoyaltyProgramRow>("/api/admin/loyalty/programs", body),
  updateLoyaltyProgram: (id: string, body: Record<string, unknown>) => patchJson<LoyaltyProgramRow>(`/api/admin/loyalty/programs/${id}`, body),
  deleteLoyaltyProgram: (id: string) => deleteRequest(`/api/admin/loyalty/programs/${id}`),
  loyaltyRewards: (programId?: string) => fetchJson<{ rows: LoyaltyRewardRow[] }>(`/api/admin/loyalty/rewards${programId ? `?programId=${programId}` : ""}`),
  createLoyaltyReward: (body: Record<string, unknown>) => postJson<LoyaltyRewardRow>("/api/admin/loyalty/rewards", body),
  updateLoyaltyReward: (id: string, body: Record<string, unknown>) => patchJson<LoyaltyRewardRow>(`/api/admin/loyalty/rewards/${id}`, body),
  deleteLoyaltyReward: (id: string) => deleteRequest(`/api/admin/loyalty/rewards/${id}`),

  // Task #453 — tier-configs (poeng-stigen) per program.
  loyaltyTierConfigs: (programId?: string) =>
    fetchJson<{ rows: LoyaltyTierConfigRow[] }>(`/api/admin/loyalty/tier-configs${programId ? `?programId=${programId}` : ""}`),
  createLoyaltyTierConfig: (body: Record<string, unknown>) => postJson<LoyaltyTierConfigRow>("/api/admin/loyalty/tier-configs", body),
  updateLoyaltyTierConfig: (id: string, body: Record<string, unknown>) => patchJson<LoyaltyTierConfigRow>(`/api/admin/loyalty/tier-configs/${id}`, body),
  deleteLoyaltyTierConfig: (id: string) => deleteRequest(`/api/admin/loyalty/tier-configs/${id}`),

  // Task #757 — kunde-snapshot + ledger + manuell justering for admin-UI.
  loyaltyCustomerLedger: (customerId: string, limit = 100) =>
    fetchJson<LoyaltyCustomerLedgerResponse>(
      `/api/admin/loyalty/customers/${encodeURIComponent(customerId)}/ledger?limit=${limit}`,
    ),
  loyaltyAdjustCustomer: (customerId: string, body: { points: number; note: string }) =>
    postJson<{ success: boolean; balanceAfter: number; ledgerId: string }>(
      `/api/admin/loyalty/customers/${encodeURIComponent(customerId)}/adjust`,
      body,
    ),

  // Task #453 — affiliate admin.
  affiliatePartners: () => fetchJson<{ rows: AffiliatePartnerWithConfig[] }>("/api/admin/affiliates/partners"),
  updateAffiliateConfig: (partnerId: string, body: Record<string, unknown>) =>
    putJson<AffiliatePartnerConfigRow>(`/api/admin/affiliates/configs/${partnerId}`, body),
  affiliateCommissions: (q: { partnerId?: string; period?: string; status?: string; reviewState?: string; limit?: number } = {}) => {
    const sp = new URLSearchParams();
    if (q.partnerId) sp.set("partnerId", q.partnerId);
    if (q.period) sp.set("period", q.period);
    if (q.status) sp.set("status", q.status);
    if (q.reviewState) sp.set("reviewState", q.reviewState);
    if (q.limit) sp.set("limit", String(q.limit));
    return fetchJson<{ rows: AffiliateCommissionRow[] }>(`/api/admin/affiliates/commissions${sp.toString() ? `?${sp}` : ""}`);
  },
  // Task #2121 — manuell gjennomgang av flagged kommisjoner.
  reviewAffiliateCommission: (id: string, body: { action: "clear" | "reject" | "approve"; note?: string }) =>
    patchJson<AffiliateCommissionRow>(`/api/admin/affiliates/commissions/${id}`, body),
  affiliateCommissionAuditLogs: (id: string) =>
    fetchJson<{ logs: AdminAuditLogRow[]; total: number }>(`/api/admin/audit-logs?entityType=affiliate_commission&entityId=${encodeURIComponent(id)}&limit=50`),
  affiliatePayouts: (q: { partnerId?: string; status?: string } = {}) => {
    const sp = new URLSearchParams();
    if (q.partnerId) sp.set("partnerId", q.partnerId);
    if (q.status) sp.set("status", q.status);
    return fetchJson<{ rows: AffiliatePayoutRow[] }>(`/api/admin/affiliates/payouts${sp.toString() ? `?${sp}` : ""}`);
  },
  createAffiliatePayout: (body: { partnerId: string; period: string; invoiceNumber?: string; notes?: string }) =>
    postJson<{ payout: AffiliatePayoutRow; included: number }>("/api/admin/affiliates/payouts", body),
  updateAffiliatePayout: (id: string, body: Record<string, unknown>) => patchJson<AffiliatePayoutRow>(`/api/admin/affiliates/payouts/${id}`, body),

  // Content pipelines
  contentPipelines: (q: { page?: number; search?: string } = {}) => {
    const sp = new URLSearchParams();
    if (q.page) sp.set("page", String(q.page));
    if (q.search) sp.set("search", q.search);
    return fetchJson<PageList<ContentPipelineRow>>(`/api/admin/content/pipelines${sp.toString() ? `?${sp}` : ""}`);
  },
  createContentPipeline: (body: Record<string, unknown>) => postJson<ContentPipelineRow>("/api/admin/content/pipelines", body),
  updateContentPipeline: (id: string, body: Record<string, unknown>) => patchJson<ContentPipelineRow>(`/api/admin/content/pipelines/${id}`, body),
  deleteContentPipeline: (id: string) => deleteRequest(`/api/admin/content/pipelines/${id}`),

  // SMS
  smsFlows: (q: { page?: number; search?: string } = {}) => {
    const sp = new URLSearchParams();
    if (q.page) sp.set("page", String(q.page));
    if (q.search) sp.set("search", q.search);
    return fetchJson<PageList<SmsFlowRow>>(`/api/admin/sms/flows${sp.toString() ? `?${sp}` : ""}`);
  },
  createSmsFlow: (body: Record<string, unknown>) => postJson<SmsFlowRow>("/api/admin/sms/flows", body),
  updateSmsFlow: (id: string, body: Record<string, unknown>) => patchJson<SmsFlowRow>(`/api/admin/sms/flows/${id}`, body),
  deleteSmsFlow: (id: string) => deleteRequest(`/api/admin/sms/flows/${id}`),
  twilioStatus: () => fetchJson<{ connected: boolean; accountSid?: string; reason?: string }>("/api/admin/sms/twilio-status"),

  // Reports
  reportDefinitions: (q: { page?: number; search?: string } = {}) => {
    const sp = new URLSearchParams();
    if (q.page) sp.set("page", String(q.page));
    if (q.search) sp.set("search", q.search);
    return fetchJson<PageList<ReportDefinitionRow>>(`/api/admin/report-definitions${sp.toString() ? `?${sp}` : ""}`);
  },
  createReportDefinition: (body: Record<string, unknown>) => postJson<ReportDefinitionRow>("/api/admin/report-definitions", body),
  updateReportDefinition: (id: string, body: Record<string, unknown>) => patchJson<ReportDefinitionRow>(`/api/admin/report-definitions/${id}`, body),
  deleteReportDefinition: (id: string) => deleteRequest(`/api/admin/report-definitions/${id}`),
  // Task #653 — kolonne-manifest pr. dataSource for drawer-en.
  reportColumnsManifest: () =>
    fetchJson<{ rows: ReportColumnsManifestRow[] }>("/api/admin/report-definitions/columns"),
  // Task #655 — Forhåndsvis output basert på dataSource/filters/format
  // før admin lagrer eller venter til neste scheduler-tick.
  previewReportDefinition: (body: {
    dataSource: string;
    filters?: unknown;
    format?: string;
    name?: string;
    frontId?: string;
    limit?: number;
  }) =>
    postJson<ReportPreviewResult>("/api/admin/report-definitions/preview", body),

  // Task #636 — Automation flows + run-history (driver AutomatiseringsBygger
  // og status-pillene i SmsFlows / InnholdsAutomatikk / RapportBygger).
  automationFlows: (q: { page?: number; search?: string } = {}) => {
    const sp = new URLSearchParams();
    if (q.page) sp.set("page", String(q.page));
    if (q.search) sp.set("search", q.search);
    return fetchJson<PageList<AutomationFlowRow>>(`/api/admin/automation/flows${sp.toString() ? `?${sp}` : ""}`);
  },
  createAutomationFlow: (body: Record<string, unknown>) => postJson<AutomationFlowRow>("/api/admin/automation/flows", body),
  updateAutomationFlow: (id: string, body: Record<string, unknown>) => patchJson<AutomationFlowRow>(`/api/admin/automation/flows/${id}`, body),
  deleteAutomationFlow: (id: string) => deleteRequest(`/api/admin/automation/flows/${id}`),
  runAutomationFlow: (id: string) => postJson<{ ok: boolean; matchCount?: number; error?: string }>(`/api/admin/automation/flows/${id}/run`, {}),
  automationRuns: (q: { kind?: string; referenceId?: string; limit?: number; offset?: number; status?: string; since?: string } = {}) => {
    const sp = new URLSearchParams();
    if (q.kind) sp.set("kind", q.kind);
    if (q.referenceId) sp.set("referenceId", q.referenceId);
    if (q.limit) sp.set("limit", String(q.limit));
    if (q.offset) sp.set("offset", String(q.offset));
    if (q.status) sp.set("status", q.status);
    if (q.since) sp.set("since", q.since);
    return fetchJson<{ rows: AutomationRunRow[]; total: number }>(`/api/admin/automation/runs${sp.toString() ? `?${sp}` : ""}`);
  },

  // Gift card designs
  giftCardDesigns: (q: { page?: number; search?: string } = {}) => {
    const sp = new URLSearchParams();
    if (q.page) sp.set("page", String(q.page));
    if (q.search) sp.set("search", q.search);
    return fetchJson<PageList<GiftCardDesignRow>>(`/api/admin/gift-cards/designs${sp.toString() ? `?${sp}` : ""}`);
  },
  createGiftCardDesign: (body: Record<string, unknown>) => postJson<GiftCardDesignRow>("/api/admin/gift-cards/designs", body),
  updateGiftCardDesign: (id: string, body: Record<string, unknown>) => patchJson<GiftCardDesignRow>(`/api/admin/gift-cards/designs/${id}`, body),
  deleteGiftCardDesign: (id: string) => deleteRequest(`/api/admin/gift-cards/designs/${id}`),

  // Source health
  sourceHealth: (sourceId: string) => fetchJson<{ rows: SourceHealthCheckRow[] }>(`/api/admin/sources/${sourceId}/health`),
  createSourceHealth: (sourceId: string, body: Record<string, unknown>) => postJson<SourceHealthCheckRow>(`/api/admin/sources/${sourceId}/health`, body),
  deleteSourceHealth: (id: string) => deleteRequest(`/api/admin/sources/health/${id}`),
  // Task #393 — aggregert helse pr kilde + manuell test-nå.
  sourceHealthSummary: () => fetchJson<{ rows: SourceHealthSummaryRow[] }>("/api/admin/sources/health-summary"),
  testSourceHealthNow: (sourceId: string) =>
    postJson<SourceHealthTestResult>(`/api/admin/sources/${sourceId}/health/test-now`, {}),

  // Snippets (Task #394)
  snippets: (q: { page?: number; search?: string; frontId?: string } = {}) => {
    const sp = new URLSearchParams();
    if (q.page) sp.set("page", String(q.page));
    if (q.search) sp.set("search", q.search);
    if (q.frontId) sp.set("frontId", q.frontId);
    return fetchJson<SnippetListResponse>(`/api/admin/snippets${sp.toString() ? `?${sp}` : ""}`);
  },
  createSnippet: (body: Record<string, unknown>) => postJson<SnippetRow>("/api/admin/snippets", body),
  updateSnippet: (id: string, body: Record<string, unknown>) => patchJson<SnippetRow>(`/api/admin/snippets/${id}`, body),
  deleteSnippet: (id: string) => deleteRequest(`/api/admin/snippets/${id}`),

  // Task #452 — Marketing orchestration: flows, push, publisering, cross-channel.
  marketingFlows: (q: { search?: string; channel?: string } = {}) => {
    const sp = new URLSearchParams();
    if (q.search) sp.set("search", q.search);
    if (q.channel) sp.set("channel", q.channel);
    return fetchJson<{ rows: MarketingFlowRow[]; total: number }>(`/api/admin/marketing/flows${sp.toString() ? `?${sp}` : ""}`);
  },
  marketingFlow: (id: string) => fetchJson<MarketingFlowRow>(`/api/admin/marketing/flows/${id}`),
  createMarketingFlow: (body: Record<string, unknown>) => postJson<MarketingFlowRow>("/api/admin/marketing/flows", body),
  updateMarketingFlow: (id: string, body: Record<string, unknown>) => patchJson<MarketingFlowRow>(`/api/admin/marketing/flows/${id}`, body),
  deleteMarketingFlow: (id: string) => deleteRequest(`/api/admin/marketing/flows/${id}`),

  publishCampaign: (id: string, body: { platforms: string[]; budget?: number; notes?: string }) =>
    postJson<{ campaignId: string; platforms: string[]; results: MarketingPublishResult[] }>(`/api/admin/marketing/campaigns/${id}/publish`, body),
  updateCampaignBudget: (id: string, body: { platform?: string; budget: number }) =>
    postJson<{ campaignId: string; budget: number; results: MarketingPublishResult[] }>(`/api/admin/marketing/campaigns/${id}/budget`, body),
  campaignPublishLog: (id: string) =>
    fetchJson<{ rows: MarketingPublishLogRow[] }>(`/api/admin/marketing/campaigns/${id}/publish-log`),

  marketingPushStatus: () =>
    fetchJson<{ configured: boolean; reason: string | null; publicKey: string | null; activeSubscribers: number }>("/api/admin/marketing/push/status"),
  sendTestPush: (body: { title: string; body: string; url?: string; endpoint?: string }) =>
    postJson<{ sent: boolean; endpoint: string }>("/api/admin/marketing/push/test", body),

  crossChannelSends: () => fetchJson<{ rows: CrossChannelSendRow[] }>("/api/admin/marketing/cross-channel"),
  previewCrossChannel: (body: { audienceSegmentId?: string | null; priority: string[] }) =>
    postJson<CrossChannelPreview>("/api/admin/marketing/cross-channel/preview", body),
  sendCrossChannel: (body: Record<string, unknown>) => postJson<CrossChannelSendRow>("/api/admin/marketing/cross-channel/send", body),
};

export interface MarketingFlowRow {
  id: string;
  frontId: string | null;
  name: string;
  description: string | null;
  channels: string[];
  trigger: string;
  triggerConfig: Record<string, unknown> | null;
  definition: { nodes: Array<Record<string, unknown>>; edges?: Array<Record<string, unknown>> };
  version: number;
  status: string;
  isActive: boolean;
  lastRunAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MarketingPublishResult {
  status: string;
  externalId: string | null;
  summary: string;
  error: string | null;
}

export interface MarketingPublishLogRow {
  id: string;
  campaignId: string;
  platform: string;
  action: string;
  status: string;
  externalId: string | null;
  requestedBudget: number | null;
  payload: Record<string, unknown>;
  responseSummary: string | null;
  error: string | null;
  initiatedBy: string | null;
  createdAt: string;
}

export interface CrossChannelSendRow {
  id: string;
  frontId: string | null;
  name: string;
  audienceSegmentId: string | null;
  message: { push?: { title: string; body: string; url?: string }; email?: { subject: string; html?: string; text?: string }; sms?: { body: string } };
  priority: string[];
  status: string;
  totalReached: number | null;
  channelStats: Record<string, unknown> | null;
  initiatedBy: string | null;
  createdAt: string;
  sentAt: string | null;
  updatedAt: string;
}

export interface CrossChannelPreview {
  audienceSize: number;
  reach: { push: number; email: number; sms: number };
  fanout: { push: number; email: number; sms: number };
  unreached: number;
}

export function useMarketingFlows(q: { search?: string; channel?: string } = {}) {
  return useQuery({
    queryKey: ["marketing-flows", q],
    queryFn: () => adminModulesApi.marketingFlows(q),
    refetchOnWindowFocus: false,
  });
}

export function useMarketingFlow(id: string | null | undefined) {
  return useQuery({
    queryKey: ["marketing-flow", id],
    queryFn: () => adminModulesApi.marketingFlow(id as string),
    enabled: !!id,
    refetchOnWindowFocus: false,
  });
}

export function useMarketingPushStatus() {
  return useQuery({
    queryKey: ["marketing-push-status"],
    queryFn: () => adminModulesApi.marketingPushStatus(),
    refetchOnWindowFocus: false,
  });
}

export function useCrossChannelSends() {
  return useQuery({
    queryKey: ["marketing-cross-channel"],
    queryFn: () => adminModulesApi.crossChannelSends(),
    refetchOnWindowFocus: false,
  });
}

export function useCampaignPublishLog(id: string | null | undefined) {
  return useQuery({
    queryKey: ["campaign-publish-log", id],
    queryFn: () => adminModulesApi.campaignPublishLog(id as string),
    enabled: !!id,
    refetchOnWindowFocus: false,
  });
}

export interface LoyaltyProgramRow {
  id: string; frontId: string | null; name: string; description: string | null;
  pointsPerNok: number; isActive: boolean; createdAt: string; updatedAt: string;
}
export interface LoyaltyRewardRow {
  id: string; programId: string; name: string; kind: string;
  pointsCost: number; valueText: string | null; isActive: boolean; createdAt: string;
}

// Task #453 — admin-side row-typer for tier-stigen + affiliate-modulen.
export interface LoyaltyTierConfigRow {
  id: string; programId: string; name: string; sequence: number;
  pointsRequired: number; rewardMultiplierBps: number; perksJson: Record<string, unknown> | null;
  badgeColor: string | null; createdAt: string; updatedAt: string;
}

// Task #757 — kunde-snapshot + ledger-rader fra
// `GET /api/admin/loyalty/customers/:id/ledger`. Server-en returnerer
// snapshot øverst og ledger-historikk i `history`.
export type LoyaltyLedgerEventKind =
  | "purchase" | "review" | "referral_signup" | "referral_completed"
  | "redeem" | "manual_adjust" | "expire";
export interface LoyaltyLedgerRow {
  id: string;
  programId: string;
  customerId: string;
  eventKind: LoyaltyLedgerEventKind;
  points: number;
  balanceAfter: number;
  orderId: string | null;
  referralId: string | null;
  rewardId: string | null;
  note: string | null;
  // Task #1080 — fyltes for `manual_adjust`-events. `adminUserName` er
  // displayName fra users (falls back til username) og brukes til å vise
  // "Justert av <navn>" i ledger-listen.
  adminUserId: string | null;
  adminUserName: string | null;
  createdAt: string;
}
export interface LoyaltyResolvedTier {
  id: string; sequence: number; name: string; threshold: number;
  discountMode: string; discountValue: number; perkText: string | null;
  isCurrent?: boolean; isNext?: boolean;
}
export interface LoyaltyCustomerLedgerResponse {
  balance: number;
  lifetimePoints: number;
  currentTier: LoyaltyResolvedTier | null;
  nextTier: LoyaltyResolvedTier | null;
  history: LoyaltyLedgerRow[];
}
export interface AffiliatePartnerConfigRow {
  id: string; partnerId: string;
  commissionRateBps: number; payoutKind: "company" | "individual" | "external";
  payoutMethod: string;
  recipientName: string | null; orgNumber: string | null; personalNumber: string | null;
  bankAccount: string | null; iban: string | null;
  notes: string | null; createdAt: string; updatedAt: string;
}
export interface AffiliatePartnerWithConfig {
  id: string; name: string; email: string | null; isActive: boolean | null;
  utmSources: string[] | null;
  config: AffiliatePartnerConfigRow | null;
}
export interface AffiliateCommissionRow {
  id: string; partnerId: string; orderId: string;
  baseAmountOre: number; commissionAmountOre: number; rateBps: number;
  // Task #2117 — utvidet med postback-statusene `pending`/`approved`/
  // `flagged` som brukes av postback-pipelinen og manuell-review-gate.
  status: "open" | "pending" | "approved" | "flagged" | "included" | "paid" | "void";
  payoutId: string | null; periodYearMonth: string;
  notes: string | null; createdAt: string;
  partnerName: string | null;
  orderTotalAmount: number | null;
  orderCreatedAt: string | null;
  // Task #2117 / #2121 — postback- og fraud-felter for manuell gjennomgang.
  source?: "order" | "postback";
  externalConversionId?: string | null;
  clickIp?: string | null;
  fraudScore?: number;
  fraudFlags?: string[];
  reviewState?: "auto_approved" | "pending_review" | "cleared" | "rejected";
  utmSource?: string | null;
  note?: string | null;
}
// Task #2121 — Audit-logg-rad fra `/api/admin/audit-logs`.
export interface AdminAuditLogRow {
  id: string;
  adminUser: string;
  action: string;
  entityType: string;
  entityId: string;
  details: Record<string, unknown> | null;
  ipAddress: string | null;
  createdAt: string;
  adminUsername?: string;
  adminDisplayName?: string;
}
export interface AffiliatePayoutRow {
  id: string; partnerId: string; periodYearMonth: string;
  amountOre: number; commissionCount: number;
  status: "draft" | "pending" | "paid" | "void";
  payoutKind: "company" | "individual" | "external";
  recipientName: string | null; orgNumber: string | null; personalNumber: string | null;
  bankAccount: string | null; iban: string | null;
  invoiceNumber: string | null;
  notes: string | null;
  scheduledAt: string | null; paidAt: string | null;
  createdAt: string; updatedAt: string;
  partnerName?: string | null;
}
export interface ContentPipelineRow {
  id: string; frontId: string | null; name: string; trigger: string;
  model: string; autoPublish: boolean; publishMode: "ai_first" | "human_first"; status: string; settings: Record<string, unknown>;
  runCount7d: number; approvalRate: number; lastRunAt: string | null; createdAt: string; updatedAt: string;
}
export interface SmsFlowRow {
  id: string; frontId: string | null; name: string; trigger: string;
  description: string | null; isActive: boolean; createdAt: string; updatedAt: string;
}
export interface ReportDefinitionRow {
  id: string; frontId: string | null; name: string; dataSource: string; visualization: string;
  filters: Record<string, unknown>; schedule: string | null; recipients: string[]; format: string;
  lastSentAt: string | null; createdAt: string; updatedAt: string;
  isActive?: boolean; nextRunAt?: string | null;
}
// Task #653 — kolonne-manifest pr. dataSource (matcher
// `getReportColumnsManifest()` på server-siden).
// Task #682 — typede filter-felter (string/number/date/enum) som
// drawer-en bygger en strukturert editor av (key-dropdown + typed value-
// input + add/remove-rader). Kontrakt matcher
// `getReportColumnsManifest()` på server-siden.
export type ReportFilterFieldType = "string" | "number" | "date" | "enum";
export type ReportFilterFieldOp = "eq" | "gte" | "lte" | "contains" | "in";
export interface ReportFilterFieldManifest {
  key: string;
  label: string;
  type: ReportFilterFieldType;
  op: ReportFilterFieldOp;
  // Task #1332 — operatorene admin kan velge i den nye multi-rad-editoren.
  // Tom/missing → behandle som [op] (single default).
  allowedOps?: ReportFilterFieldOp[];
  // Kun satt for type="enum".
  allowed?: string[];
}
export interface ReportColumnsManifestRow {
  dataSource: string;
  columns: string[];
  defaultColumns: string[];
  // Task #682 — generelle typede filter-felter.
  filterFields?: ReportFilterFieldManifest[];
  // Task #673 — bakoverkompatibel utdrag med kun enum-feltene.
  enumFilters?: Array<{ key: string; label: string; allowed: string[] }>;
  // Task #672 — numerisk-terskel-filtre (min/max). Tom liste når
  // dataSource ikke har numerisk-filtre. Drawer-en eksponerer to
  // input-felter pr. nøkkel og lagrer valg i `filters[key] = { min, max }`.
  numericFilters?: Array<{ key: string; label: string; min: number | null; max: number | null }>;
}
// Task #655 — Forhåndsvisnings-respons fra
// POST /api/admin/report-definitions/preview.
export interface ReportPreviewResult {
  format: "csv" | "html" | "pdf";
  columns: string[];
  rows: Array<Record<string, unknown>>;
  summary: string;
  sampleSize: number;
  csv?: string;
  html?: string;
  pdfBase64?: string;
}
// Task #636 — automation runtime types.
export interface AutomationFlowRow {
  id: string; frontId: string | null; name: string; trigger: string; description: string | null;
  isActive: boolean; nodes: unknown[]; edges: unknown[]; settings: Record<string, unknown>;
  lastRunAt: string | null; createdAt: string; updatedAt: string;
  // Task #1314 — antall påfølgende failed-runs (samme tall som Orb-varselet
  // bruker). 0 hvis siste run var completed/skipped/running. Gjør at flow-
  // listen kan vise streak-badge uten å åpne kjørings-loggen.
  currentFailureStreak: number;
}
export interface AutomationRunRow {
  id: string; kind: string; referenceId: string | null; frontId: string | null;
  status: "running" | "completed" | "failed" | "skipped";
  startedAt: string; finishedAt: string | null;
  errorMessage: string | null;
  details: Record<string, unknown> | null;
}
export interface GiftCardDesignRow {
  id: string; frontId: string | null; name: string; gradient: string;
  isDefault: boolean; isActive: boolean; createdAt: string;
}
export interface SourceHealthCheckRow {
  id: string; sourceId: string; label: string; status: string;
  note: string | null; lastRunAt: string; createdAt: string;
}
export interface SourceHealthSummaryRow {
  sourceId: string;
  status: "ok" | "warn" | "crit" | "unknown";
  consecutiveErrors: number;
  lastRunAt: string | null;
  note: string | null;
  label: string | null;
}
export interface SourceHealthTestResult {
  sourceId: string;
  sourceName: string;
  status: "ok" | "warn" | "crit";
  note: string;
  durationMs: number;
}
export type SnippetProvider = "meta" | "ga4" | "gtm" | "tiktok" | "linkedin" | "pinterest" | "snapchat" | "klaviyo" | "custom";
export type SnippetLocation = "head_start" | "head_end" | "body_start" | "body_end";
export interface SnippetRow {
  id: string; frontId: string | null; name: string;
  provider: SnippetProvider; location: SnippetLocation;
  payload: string; isActive: boolean;
  createdAt: string; updatedAt: string;
}
export interface SnippetListResponse extends PageList<SnippetRow> {
  activeCount: number;
}

export function useLoyaltyPrograms(opts: { page?: number; search?: string } = {}) {
  return useQuery<PageList<LoyaltyProgramRow>>({
    queryKey: ["/api/admin/loyalty/programs", opts],
    queryFn: () => adminModulesApi.loyaltyPrograms(opts),
  });
}
export function useLoyaltyRewards(programId?: string) {
  return useQuery<{ rows: LoyaltyRewardRow[] }>({
    queryKey: ["/api/admin/loyalty/rewards", programId ?? null],
    queryFn: () => adminModulesApi.loyaltyRewards(programId),
  });
}

// Task #757 — kunde-ledger + snapshot. Brukes av MedlemDetaljDrawer for å
// vise saldo, livstidspoeng og siste 100 ledger-rader, og for å invalidere
// cache etter en manuell justering.
export function useLoyaltyCustomerLedger(customerId: string | null | undefined, limit = 100) {
  return useQuery<LoyaltyCustomerLedgerResponse>({
    queryKey: ["/api/admin/loyalty/customers/ledger", customerId, limit],
    queryFn: () => adminModulesApi.loyaltyCustomerLedger(customerId as string, limit),
    enabled: !!customerId,
  });
}
export function useContentPipelines(opts: { page?: number; search?: string } = {}) {
  return useQuery<PageList<ContentPipelineRow>>({
    queryKey: ["/api/admin/content/pipelines", opts],
    queryFn: () => adminModulesApi.contentPipelines(opts),
  });
}
export function useSmsFlows(opts: { page?: number; search?: string } = {}) {
  return useQuery<PageList<SmsFlowRow>>({
    queryKey: ["/api/admin/sms/flows", opts],
    queryFn: () => adminModulesApi.smsFlows(opts),
  });
}
export function useTwilioStatus() {
  return useQuery<{ connected: boolean; accountSid?: string; reason?: string }>({
    queryKey: ["/api/admin/sms/twilio-status"],
    queryFn: () => adminModulesApi.twilioStatus(),
  });
}
export function useReportDefinitions(opts: { page?: number; search?: string } = {}) {
  return useQuery<PageList<ReportDefinitionRow>>({
    queryKey: ["/api/admin/report-definitions", opts],
    queryFn: () => adminModulesApi.reportDefinitions(opts),
  });
}
// Task #653 — manifest brukes av RapportBygger-drawer-en. Cacher i 5 min
// fordi listen er statisk pr. deploy (komes fra runner-registret).
export function useReportColumnsManifest() {
  return useQuery<{ rows: ReportColumnsManifestRow[] }>({
    queryKey: ["/api/admin/report-definitions/columns"],
    queryFn: () => adminModulesApi.reportColumnsManifest(),
    staleTime: 5 * 60 * 1000,
  });
}
// Task #636 — automation runtime hooks.
export function useAutomationFlows(opts: { page?: number; search?: string } = {}) {
  return useQuery<PageList<AutomationFlowRow>>({
    queryKey: ["/api/admin/automation/flows", opts],
    queryFn: () => adminModulesApi.automationFlows(opts),
  });
}
export function useAutomationRuns(opts: { kind?: string; referenceId?: string; limit?: number; offset?: number; status?: string; since?: string } = {}) {
  return useQuery<{ rows: AutomationRunRow[]; total: number }>({
    queryKey: ["/api/admin/automation/runs", opts],
    queryFn: () => adminModulesApi.automationRuns(opts),
  });
}
export function useGiftCardDesigns(opts: { page?: number; search?: string } = {}) {
  return useQuery<PageList<GiftCardDesignRow>>({
    queryKey: ["/api/admin/gift-cards/designs", opts],
    queryFn: () => adminModulesApi.giftCardDesigns(opts),
  });
}
export function useSnippets(opts: { page?: number; search?: string; frontId?: string } = {}) {
  return useQuery<SnippetListResponse>({
    queryKey: ["/api/admin/snippets", opts],
    queryFn: () => adminModulesApi.snippets(opts),
  });
}
export function useSourceHealth(sourceId: string) {
  return useQuery<{ rows: SourceHealthCheckRow[] }>({
    queryKey: ["/api/admin/sources/health", sourceId],
    queryFn: () => adminModulesApi.sourceHealth(sourceId),
    enabled: !!sourceId,
  });
}

// Task #393 — aggregert helse pr kilde, brukes av Koblinger-hub for å vise
// HealthDot på hvert kilde-kort. Refetcher hvert minutt som standard så
// bakgrunnsjobben blir synlig uten manuell reload. Driftskø-fanen sender
// inn `refetchInterval: false` når det ikke er aktive jobber, slik at
// auto-refresh kun kjører når noe faktisk skjer (Task #429).
export function useSourceHealthSummary(opts?: {
  refetchInterval?: number | false;
  enabled?: boolean;
}) {
  return useQuery<{ rows: SourceHealthSummaryRow[] }>({
    queryKey: ["/api/admin/sources/health-summary"],
    queryFn: () => adminModulesApi.sourceHealthSummary(),
    refetchInterval: opts?.refetchInterval ?? 60_000,
    enabled: opts?.enabled ?? true,
  });
}

// =====================================================================
// Task #391 — Engine-tenant admin (nøkkelrotasjon, rate-limit, scoring).
// =====================================================================

export interface EngineTenantRow {
  id: string;
  displayName: string;
  apiKeyHint: string | null;
  apiKeyHashPrefix: string;
  scoringWeights: Record<string, number>;
  shareSignaturesIn: boolean;
  shareSignaturesOut: boolean;
  rateLimitPerMin: number;
  retentionDays: number;
  webhookUrl: string | null;
  consentNotice: string | null;
  allowedOrigins: string[];
  isActive: boolean;
  rotatedAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  lastRequestAt: string | null;
  totalRequests: number;
  hasPendingOneTimeKey: boolean;
}

export interface EngineTenantAuditRow {
  id: string;
  adminUser: string;
  action: string;
  details: Record<string, unknown> | null;
  createdAt: string | null;
}

export interface EngineTenantPatch {
  displayName?: string;
  isActive?: boolean;
  rateLimitPerMin?: number;
  allowedOrigins?: string[];
  scoringWeights?: Record<string, number>;
}

export interface EngineRotateKeyResponse {
  tenant_id: string;
  api_key: string;
  hint: string;
  hash_prefix: string;
  rotated_at: string;
  note: string;
}

export interface EngineOneTimeKeyResponse {
  tenant_id: string;
  api_key: string;
  hint?: string;
  note: string;
}

export function useEngineTenants() {
  return useQuery<{ rows: EngineTenantRow[] }>({
    queryKey: ["/api/admin/engine/tenants"],
    queryFn: () => fetchJson<{ rows: EngineTenantRow[] }>("/api/admin/engine/tenants"),
  });
}

export function useEngineTenantAudit(tenantId: string | null) {
  return useQuery<{ rows: EngineTenantAuditRow[] }>({
    queryKey: ["/api/admin/engine/tenants/audit", tenantId],
    queryFn: () => fetchJson<{ rows: EngineTenantAuditRow[] }>(`/api/admin/engine/tenants/${tenantId}/audit`),
    enabled: !!tenantId,
  });
}

export function usePatchEngineTenant() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (args: { id: string; patch: EngineTenantPatch }) => {
      return patchJson<{ ok: boolean; changed: boolean; before?: Record<string, unknown>; after?: Record<string, unknown> }>(
        `/api/admin/engine/tenants/${args.id}`,
        args.patch,
      );
    },
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: ["/api/admin/engine/tenants"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/engine/tenants/audit", variables.id] });
    },
  });
}

export function useRotateEngineTenantKey() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      return postJson<EngineRotateKeyResponse>(`/api/admin/engine/tenants/${id}/rotate-key`, {});
    },
    onSuccess: (_data, id) => {
      qc.invalidateQueries({ queryKey: ["/api/admin/engine/tenants"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/engine/tenants/audit", id] });
    },
  });
}

export function useIssueEngineTenantOneTimeKey() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      return postJson<EngineOneTimeKeyResponse>(`/api/admin/engine/tenants/${id}/issue-onetime-key`, {});
    },
    onSuccess: (_data, id) => {
      qc.invalidateQueries({ queryKey: ["/api/admin/engine/tenants"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/engine/tenants/audit", id] });
    },
  });
}

export async function fetchEngineOneTimeKey(tenantId: string): Promise<EngineOneTimeKeyResponse> {
  const res = await fetch(`/api/admin/engine/onetime-key/${tenantId}`, { credentials: "include" });
  if (res.status === 410) {
    throw new Error("gone");
  }
  if (res.status === 404) {
    throw new Error("not_found");
  }
  if (!res.ok) {
    throw new Error(`${res.status} ${res.statusText}`);
  }
  return res.json() as Promise<EngineOneTimeKeyResponse>;
}

// ─────────────────────────────────────────────────────────────────────────────
// GA4-koblingsflate (Task #392)
// Hooks som driver `Ga4Konfig`-siden under Koblinger-hub. Status-hook
// refetcher hvert 60. sekund slik at OAuth-callback og bakgrunns-syncer
// blir synlige uten manuell reload.
// ─────────────────────────────────────────────────────────────────────────────

export interface Ga4Status {
  connected: boolean;
  propertyId: string | null;
  propertyName: string | null;
  hasAnalyticsScope: boolean;
  lastSyncAt: string | null;
  rowsLast24h: number;
}

export interface Ga4Property {
  name: string;
  displayName: string;
  propertyId: string;
}

export interface Ga4SyncHistoryEntry {
  date: string;
  syncedAt: string | null;
  rowsImported: number;
  sessions: number;
  pageViews: number;
  durationMs: number | null;
  error: string | null;
}

export function useGa4Status() {
  return useQuery<Ga4Status>({
    queryKey: ["/api/ga4/status"],
    queryFn: () => fetchJson<Ga4Status>("/api/ga4/status"),
    refetchInterval: 60_000,
  });
}

export function useGa4Properties(enabled: boolean) {
  return useQuery<{ properties: Ga4Property[] }>({
    queryKey: ["/api/ga4/properties"],
    queryFn: () => fetchJson<{ properties: Ga4Property[] }>("/api/ga4/properties"),
    enabled,
  });
}

export function useSelectGa4Property() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { propertyId: string; propertyName?: string }) =>
      apiRequest("POST", "/api/ga4/select-property", input).then((r) => r.json()),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/ga4/status"] });
      qc.invalidateQueries({ queryKey: ["/api/ga4/sync-history"] });
      qc.invalidateQueries({ predicate: (q) => Array.isArray(q.queryKey) && q.queryKey[0] === "ga4-metrics" });
    },
  });
}

export function useTriggerGa4Sync() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => apiRequest("POST", "/api/ga4/sync").then((r) => r.json()),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/ga4/status"] });
      qc.invalidateQueries({ queryKey: ["/api/ga4/sync-history"] });
      qc.invalidateQueries({ predicate: (q) => Array.isArray(q.queryKey) && q.queryKey[0] === "ga4-metrics" });
    },
  });
}

export function useDisconnectGa4() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => apiRequest("DELETE", "/api/ga4/connection").then((r) => r.json()),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/ga4/status"] });
      qc.invalidateQueries({ queryKey: ["/api/ga4/properties"] });
      qc.invalidateQueries({ queryKey: ["/api/ga4/sync-history"] });
      qc.invalidateQueries({ predicate: (q) => Array.isArray(q.queryKey) && q.queryKey[0] === "ga4-metrics" });
    },
  });
}

export function useGa4SyncHistory(days = 30) {
  return useQuery<{ history: Ga4SyncHistoryEntry[]; days: number }>({
    queryKey: ["/api/ga4/sync-history", days],
    queryFn: () => fetchJson<{ history: Ga4SyncHistoryEntry[]; days: number }>(`/api/ga4/sync-history?days=${days}`),
  });
}


// =====================================================================
// Task #389 — Studio render-kø (video render jobs)
// =====================================================================

export type RenderJobStatus =
  | "pending"
  | "processing"
  | "completed"
  | "failed"
  | "cancelled";

export interface RenderQueueStats {
  pending: number;
  active: number;
  processing: number;
  completed24h: number;
  failed24h: number;
  cancelled24h: number;
  queueDepth: number;
}

export interface RenderJobRow {
  id: string;
  status: RenderJobStatus;
  templateId: string;
  format: string;
  durationSec: number;
  props: Record<string, unknown> | null;
  outputPath: string | null;
  outputUrl: string | null;
  mediaAssetId: string | null;
  campaignId: string | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RenderJobsFilters {
  status?: RenderJobStatus | "all";
  template?: string;
  campaignId?: string;
  limit?: number;
}

export const RENDER_QUEUE_KEY = ["/api/admin/studio/render-queue"] as const;
export const RENDER_JOBS_KEY = ["/api/admin/studio/render-jobs"] as const;

function shouldPollRender(jobs: RenderJobRow[] | undefined, queue: RenderQueueStats | undefined): boolean {
  if (queue && (queue.pending > 0 || queue.processing > 0 || queue.active > 0)) return true;
  if (!jobs) return false;
  return jobs.some((j) => j.status === "pending" || j.status === "processing");
}

export function useRenderQueue() {
  return useQuery<RenderQueueStats>({
    queryKey: RENDER_QUEUE_KEY,
    queryFn: () => fetchJson<RenderQueueStats>("/api/admin/studio/render-queue"),
    refetchInterval: (query) => {
      const data = query.state.data as RenderQueueStats | undefined;
      if (!data) return 5_000;
      return data.pending > 0 || data.processing > 0 || data.active > 0 ? 5_000 : false;
    },
    refetchIntervalInBackground: false,
    staleTime: 2_000,
  });
}

function buildRenderJobsKey(filters: RenderJobsFilters = {}) {
  return [
    ...RENDER_JOBS_KEY,
    filters.status ?? "all",
    filters.template ?? "all",
    filters.campaignId ?? "all",
    filters.limit ?? 100,
  ] as const;
}

export function useRenderJobs(filters: RenderJobsFilters = {}) {
  return useQuery<RenderJobRow[]>({
    queryKey: buildRenderJobsKey(filters),
    queryFn: () => {
      const sp = new URLSearchParams();
      if (filters.status && filters.status !== "all") sp.set("status", filters.status);
      if (filters.template) sp.set("template", filters.template);
      if (filters.campaignId) sp.set("campaignId", filters.campaignId);
      sp.set("limit", String(filters.limit ?? 100));
      return fetchJson<RenderJobRow[]>(`/api/admin/studio/render-jobs?${sp.toString()}`);
    },
    refetchInterval: (query) => {
      const data = query.state.data as RenderJobRow[] | undefined;
      return shouldPollRender(data, undefined) ? 5_000 : false;
    },
    refetchIntervalInBackground: false,
    staleTime: 2_000,
  });
}

function invalidateRenderQueries(qc: ReturnType<typeof useQueryClient>) {
  qc.invalidateQueries({ queryKey: RENDER_QUEUE_KEY });
  qc.invalidateQueries({ queryKey: RENDER_JOBS_KEY });
  qc.invalidateQueries({ queryKey: SIDEBAR_COUNTS_QUERY_KEY });
}

export function useRetryRenderJob() {
  const qc = useQueryClient();
  return useMutation<{ jobId: string; status: string; message?: string }, Error, { id: string }>({
    mutationFn: async ({ id }) => {
      const res = await fetch(`/api/admin/studio/render-jobs/${encodeURIComponent(id)}/retry`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
      });
      if (!res.ok) throw new Error(`${res.status} ${res.statusText} — ${await res.text().catch(() => "")}`);
      return res.json();
    },
    onSuccess: () => invalidateRenderQueries(qc),
  });
}

export function useCancelRenderJob() {
  const qc = useQueryClient();
  return useMutation<{ jobId: string; status: string }, Error, { id: string }>({
    mutationFn: async ({ id }) => {
      const res = await fetch(`/api/admin/studio/render-jobs/${encodeURIComponent(id)}/cancel`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
      });
      if (!res.ok) throw new Error(`${res.status} ${res.statusText} — ${await res.text().catch(() => "")}`);
      return res.json();
    },
    onSuccess: () => invalidateRenderQueries(qc),
  });
}

export function useDeleteRenderJob() {
  const qc = useQueryClient();
  return useMutation<{ jobId: string; deleted: boolean }, Error, { id: string }>({
    mutationFn: async ({ id }) => {
      const res = await fetch(`/api/admin/studio/render-jobs/${encodeURIComponent(id)}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) throw new Error(`${res.status} ${res.statusText} — ${await res.text().catch(() => "")}`);
      return res.json();
    },
    onSuccess: () => invalidateRenderQueries(qc),
  });
}


// =====================================================================
// Task #429 — Driftskø: schedule-runs (innhold/rapporter) + Woo-sync logg
// =====================================================================

export type ScheduleRunStatus =
  | "queued"
  | "scheduled"
  | "dispatching"
  | "running"
  | "completed"
  | "failed"
  | "cancelled";

export interface ScheduleRunRow {
  id: string;
  scheduleId: string | null;
  articleId: string | null;
  status: ScheduleRunStatus;
  keyword: string | null;
  categoryId: string | null;
  imageGenerated: boolean | null;
  errorMessage: string | null;
  mode: string | null;
  scheduledFor: string | null;
  settingsSnapshot: Record<string, unknown> | null;
  costEstimatedNok: number | null;
  costActualNok: number | null;
  qualityAvg: number | null;
  imageQualityAvg: number | null;
  manualEditsCount: number | null;
  startedAt: string | null;
  completedAt: string | null;
  articleTitle: string | null;
  articleSlug: string | null;
  articleStatus: string | null;
}

const SCHEDULE_RUNS_KEY = ["/api/admin/schedule-runs"] as const;

function shouldPollScheduleRuns(rows: ScheduleRunRow[] | undefined): boolean {
  if (!rows) return false;
  return rows.some((r) =>
    r.status === "queued" || r.status === "running" ||
    r.status === "scheduled" || r.status === "dispatching"
  );
}

export function useScheduleRunsRecent(limit = 100) {
  return useQuery<ScheduleRunRow[]>({
    queryKey: [...SCHEDULE_RUNS_KEY, "recent", limit],
    queryFn: () => fetchJson<ScheduleRunRow[]>(`/api/admin/schedule-runs?limit=${limit}`),
    refetchInterval: (query) => {
      const data = query.state.data as ScheduleRunRow[] | undefined;
      return shouldPollScheduleRuns(data) ? 5_000 : false;
    },
    refetchIntervalInBackground: false,
    staleTime: 2_000,
  });
}

// Task #436 — Historikk for én planlagt jobb (siste ~10 søsken-kjøringer).
export interface ScheduleRunHistoryRow {
  id: string;
  status: ScheduleRunStatus;
  mode: string | null;
  articleId: string | null;
  articleTitle: string | null;
  articleSlug: string | null;
  articleStatus: string | null;
  keyword: string | null;
  errorMessage: string | null;
  costActualNok: number | null;
  costEstimatedNok: number | null;
  qualityAvg: number | null;
  settingsSnapshot: Record<string, unknown> | null;
  startedAt: string | null;
  completedAt: string | null;
}

export interface ScheduleRunHistoryResponse {
  groupKey: "scheduleId" | "articleId" | "keyword" | "none";
  items: ScheduleRunHistoryRow[];
}

export function useScheduleRunHistory(id: string | null | undefined) {
  return useQuery<ScheduleRunHistoryResponse>({
    queryKey: [...SCHEDULE_RUNS_KEY, "history", id ?? null],
    queryFn: () =>
      fetchJson<ScheduleRunHistoryResponse>(
        `/api/admin/schedule-runs/${encodeURIComponent(String(id))}/history`,
      ),
    enabled: !!id,
    staleTime: 5_000,
  });
}

export function useRetryScheduleRun() {
  const qc = useQueryClient();
  return useMutation<{ id: string; status: string }, Error, { id: string }>({
    mutationFn: async ({ id }) => {
      const res = await fetch(`/api/admin/schedule-runs/${encodeURIComponent(id)}/retry`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
      });
      if (!res.ok) throw new Error(`${res.status} ${res.statusText} — ${await res.text().catch(() => "")}`);
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: SCHEDULE_RUNS_KEY });
      qc.invalidateQueries({ queryKey: SIDEBAR_COUNTS_QUERY_KEY });
    },
  });
}

// Task #438 — La operatører avbryte schedule-runs direkte fra driftskøen.
// Endepunktet aksepterer kun avbrytbare statuser
// (queued/scheduled/dispatching/running). Singel- og bulk-mutasjon deler
// invaliderings-strategi så fane-badgen og side-badgen følger med umiddelbart.
export function useCancelScheduleRun() {
  const qc = useQueryClient();
  return useMutation<{ id: string; status: string }, Error, { id: string }>({
    mutationFn: async ({ id }) => {
      const res = await fetch(`/api/admin/schedule-runs/${encodeURIComponent(id)}/cancel`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
      });
      if (!res.ok) throw new Error(`${res.status} ${res.statusText} — ${await res.text().catch(() => "")}`);
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: SCHEDULE_RUNS_KEY });
      qc.invalidateQueries({ queryKey: SIDEBAR_COUNTS_QUERY_KEY });
    },
  });
}

export interface CancelScheduleRunsBulkResult {
  requested: number;
  cancelled: number;
  cancelledIds: string[];
  skipped: { id: string; status: string; reason: string }[];
}

export function useCancelScheduleRunsBulk() {
  const qc = useQueryClient();
  return useMutation<CancelScheduleRunsBulkResult, Error, { ids: string[] }>({
    mutationFn: async ({ ids }) => {
      const res = await fetch(`/api/admin/schedule-runs/cancel-bulk`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      });
      if (!res.ok) throw new Error(`${res.status} ${res.statusText} — ${await res.text().catch(() => "")}`);
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: SCHEDULE_RUNS_KEY });
      qc.invalidateQueries({ queryKey: SIDEBAR_COUNTS_QUERY_KEY });
    },
  });
}

// ===========================================================================
// Admin-ordreliste (paginert) — speiler server/storage/orders.ts AdminOrderRow
// ===========================================================================

export interface AdminOrderItemSummary {
  productName: string;
  productSlug: string | null;
  sku: string | null;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  /** Task #1561 — primær-bilde-URL for produktet (null hvis ingen). */
  primaryImageUrl?: string | null;
}

export interface AdminOrderRow {
  id: string;
  orderNumber: string | null;
  createdAt: string;
  status: string;
  orderValue: number;
  currency: string | null;
  /** Task #829 — valutaen kunden så i kassen (orders.display_currency). */
  displayCurrency: string | null;
  phone: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  customerId: string | null;
  customerType: "new" | "returning" | "subscriber" | "unknown";
  customerTotalOrders: number;
  isRenewal: boolean;
  subscriptionId: string | null;
  sourceKind: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  fraudScore: number;
  compositeFraudScore: number | null;
  itemCount: number;
  primaryProductName: string | null;
  primaryProductSlug: string | null;
  primarySku: string | null;
  /** Task #1561 — primær-bilde-URL for ordrens første linje. */
  primaryImageUrl?: string | null;
  items: AdminOrderItemSummary[];
  /** Task #451 — orders.kind (online/manual/draft/b2b). */
  kind: string;
  countryCode: string | null;
  /** Task #1864 — tracking-firewall-status: pending/approved/rejected/null. */
  trackingGateStatus?: string | null;
  /** Task #1987 — lager ordren rutes til (orders.warehouse_id). */
  warehouseId?: string | null;
  /** Task #1987 — kort kode (warehouses.code). */
  warehouseCode?: string | null;
  /** Task #1987 — visningsnavn (warehouses.name). */
  warehouseName?: string | null;
}

export interface AdminOrdersResult {
  rows: AdminOrderRow[];
  total: number;
  limit: number;
  offset: number;
}

export type AdminOrderSortBy = "createdAt" | "orderValue" | "status" | "customer" | "fraudScore" | "displayCurrency";

export interface UseOrdersListParams {
  limit?: number;
  offset?: number;
  search?: string;
  sortBy?: AdminOrderSortBy;
  sortDir?: "asc" | "desc";
  status?: string[];
  source?: string[];
  /** Task #451 — orders.kind filter (online/manual/draft/b2b). */
  kind?: string[];
  /** Task #1987 — orders.warehouse_id filter. "__none__" = ikke rutet. */
  warehouseId?: string[];
  /** Task #896 — filter på orders.display_currency (vist valuta i kassen). */
  displayCurrency?: string[];
  campaign?: string;
  dateFrom?: string;
  dateTo?: string;
  sku?: string;
  customerType?: "new" | "returning" | "subscriber";
  isRenewal?: boolean;
  hasSubscription?: boolean;
}

// Bygger query-strengen for /api/admin/orders. Trekker konsekvent rene
// strenger så queryKey blir stabil — TanStack vil derav cache identisk filter.
export function buildOrdersListQuery(p: UseOrdersListParams): string {
  const params = new URLSearchParams();
  if (p.limit !== undefined) params.set("limit", String(p.limit));
  if (p.offset !== undefined) params.set("offset", String(p.offset));
  if (p.search) params.set("search", p.search);
  if (p.sortBy) params.set("sortBy", p.sortBy);
  if (p.sortDir) params.set("sortDir", p.sortDir);
  if (p.status && p.status.length > 0) {
    for (const s of p.status) params.append("status", s);
  }
  if (p.source && p.source.length > 0) {
    for (const s of p.source) params.append("source", s);
  }
  if (p.kind && p.kind.length > 0) {
    for (const k of p.kind) params.append("kind", k);
  }
  if (p.warehouseId && p.warehouseId.length > 0) {
    for (const w of p.warehouseId) params.append("warehouseId", w);
  }
  if (p.displayCurrency && p.displayCurrency.length > 0) {
    for (const c of p.displayCurrency) params.append("displayCurrency", c);
  }
  if (p.campaign) params.set("campaign", p.campaign);
  if (p.dateFrom) params.set("dateFrom", p.dateFrom);
  if (p.dateTo) params.set("dateTo", p.dateTo);
  if (p.sku) params.set("sku", p.sku);
  if (p.customerType) params.set("customerType", p.customerType);
  if (p.isRenewal !== undefined) params.set("isRenewal", String(p.isRenewal));
  if (p.hasSubscription !== undefined) params.set("hasSubscription", String(p.hasSubscription));
  return params.toString();
}

export function useOrdersList(params: UseOrdersListParams) {
  const qs = buildOrdersListQuery(params);
  const url = `/api/admin/orders${qs ? `?${qs}` : ""}`;
  return useQuery<AdminOrdersResult>({
    queryKey: [url],
    queryFn: () => fetchJson<AdminOrdersResult>(url),
    placeholderData: (prev) => prev, // beholder forrige page mens neste lastes
    staleTime: 5_000,
  });
}

// ===========================================================================
// Task #2512 — Unified salg-liste (vare-ordre + bookinger + event-billetter)
// returnert av GET /api/admin/orders/unified. Hver rad har en `kind`-tag
// så admin kan se alt salg på ett sted.
// ===========================================================================

export type UnifiedOrderKind = "product" | "booking" | "ticket";

export interface UnifiedOrderRow {
  kind: UnifiedOrderKind;
  id: string;
  reference: string;
  createdAt: string;
  scheduledFor?: string | null;
  customerName: string;
  customerEmail: string | null;
  totalOre: number;
  currency: string;
  status: string;
  productOrServiceName: string;
  tenantId: string;
  frontId?: string | null;
}

export interface UnifiedOrdersResult {
  items: UnifiedOrderRow[];
}

export function useUnifiedOrdersList(params: { limit?: number; enabled?: boolean } = {}) {
  const limit = params.limit ?? 100;
  const url = `/api/admin/orders/unified?limit=${limit}`;
  return useQuery<UnifiedOrdersResult>({
    queryKey: [url],
    queryFn: () => fetchJson<UnifiedOrdersResult>(url),
    enabled: params.enabled !== false,
    placeholderData: (prev) => prev,
    staleTime: 5_000,
  });
}

// Task #932 — antall ordrer per visningsvaluta. Brukes til å vise telleren
// "EUR · 12" på Valuta-chipsene i admin-ordrelisten. Dropper limit/offset
// og selve `displayCurrency`-filteret slik at chips alltid viser totalen
// for hver valuta innen øvrige aktive filtre.
export interface OrdersCurrencyBreakdownResult {
  // Task #1442 — `revenue` er sum av `orders.order_value` per visningsvaluta,
  // uten konvertering. Brukes til lite omsetnings-panel under chipsene i
  // admin-ordrelisten.
  rows: { currency: string | null; count: number; revenue: number }[];
}

export function useOrdersCurrencyBreakdown(params: UseOrdersListParams) {
  const { displayCurrency: _ignored, limit: _l, offset: _o, ...rest } = params;
  const qs = buildOrdersListQuery(rest);
  const url = `/api/admin/orders/currency-breakdown${qs ? `?${qs}` : ""}`;
  return useQuery<OrdersCurrencyBreakdownResult>({
    queryKey: [url],
    queryFn: () => fetchJson<OrdersCurrencyBreakdownResult>(url),
    placeholderData: (prev) => prev,
    staleTime: 5_000,
  });
}

// ===========================================================================
// Kunde-360 reise — speiler /api/admin/customers/:id/journey
// ===========================================================================

export interface JourneyPageView {
  id: string;
  url: string;
  title: string | null;
  referrer: string | null;
  durationMs: number | null;
  createdAt: string;
}

export interface JourneyBehavioral {
  totalDurationMs: number;
  pageViewCount: number;
  timeToCheckoutMs: number | null;
  scrollDepthMaxPct: number | null;
  pasteEventCount: number;
  fieldCorrectionCount: number;
  mouseLinearityScore: number | null;
  honeypotFilled: boolean;
  webdriverDetected: boolean;
  headlessSignals: string[];
  resultedInOrderId: string | null;
  firstEventAt: string | null;
  lastEventAt: string | null;
  eventCount: number;
}

export interface JourneySession {
  id: string;
  visitorId: string;
  firstSeen: string;
  lastSeen: string | null;
  referrer: string | null;
  landingPage: string | null;
  device: string | null;
  browser: string | null;
  country: string | null;
  trafficType: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  pageViews: JourneyPageView[];
  behavioral: JourneyBehavioral | null;
}

export interface JourneyTouchpoint {
  id: string;
  visitorId: string;
  sessionId: string | null;
  page: string;
  scrollDepthMax: number | null;
  scrollDepthAvg: number | null;
  timeOnPageMs: number | null;
  ctaClickCount: number | null;
  formInteractions: number | null;
  exitIntent: boolean | null;
  exitIntentCount: number | null;
  bounced: boolean | null;
  deviceType: string | null;
  createdAt: string;
}

export interface JourneyIdentityNode {
  id: string;
  kind: string;
  normalizedValue: string;
  isFlagged: boolean | null;
}

export interface JourneyIdentityEdge {
  id: string;
  nodeAId: string;
  nodeBId: string;
  orderId: string | null;
  observedAt: string;
}

export interface JourneyFraudProfile {
  id: string;
  visitorId: string;
  firstSeenAt: string | null;
  lastSeenAt: string | null;
  sessionCount: number;
  orderCount: number;
  lastCompositeScore: number | null;
  lastScoreBreakdown: unknown;
  lastScoreAt: string | null;
  preferredFingerprintIds: string[];
  preferredIps: string[];
  manualLabel: string | null;
  labelSource: string | null;
  labelReason: string | null;
}

export interface JourneySignal {
  id: string;
  visitorId: string | null;
  sessionId: string | null;
  eventKind: string;
  occurredAt: string;
  context: unknown;
  metrics: unknown;
}

export interface CustomerJourney {
  summary: {
    customerId: string;
    totalOrders: number;
    totalRevenue: number;
    firstOrderAt: string | null;
    lastOrderAt: string | null;
    visitorIdCount: number;
  };
  visitorIds: string[];
  sessions: JourneySession[];
  touchpoints: JourneyTouchpoint[];
  identity: { nodes: JourneyIdentityNode[]; edges: JourneyIdentityEdge[] };
  fraud: { profiles: JourneyFraudProfile[]; recentSignals: JourneySignal[] };
}

export function useCustomerJourney(customerId: string | null | undefined) {
  return useQuery<CustomerJourney>({
    queryKey: [`/api/admin/customers/${customerId ?? ""}/journey`],
    queryFn: () => fetchJson<CustomerJourney>(`/api/admin/customers/${encodeURIComponent(customerId!)}/journey`),
    enabled: !!customerId,
  });
}

// ===== Org-profil auto-fyll: Brønnøysund + nettside-skann =====

export interface OrgLookupBrregFields {
  companyName?: string;
  orgNumber?: string;
  contactAddress?: string;
  contactZipCode?: string;
  contactCity?: string;
  homepage?: string;
}

export interface OrgLookupBrregResponse {
  source: "brreg";
  orgNumber: string;
  fields: OrgLookupBrregFields;
  meta: {
    orgform?: string;
    naering?: string;
    antallAnsatte?: number | null;
    stiftet?: string | null;
    konkurs?: boolean;
    underAvvikling?: boolean;
  };
}

export function useOrgLookupBrregMutation() {
  return useMutation<OrgLookupBrregResponse, Error, { orgNumber: string }>({
    mutationFn: async ({ orgNumber }) => {
      const res = await apiRequest("POST", "/api/admin/org-lookup/brreg", { orgNumber });
      return res.json();
    },
  });
}

export interface OrgLookupScanFields {
  siteName?: string;
  tagline?: string;
  seoDefaultTitle?: string;
  seoDefaultDescription?: string;
  logoUrl?: string;
  contactEmail?: string;
  contactPhone?: string;
  socialFacebook?: string;
  socialInstagram?: string;
  socialTiktok?: string;
  socialYoutube?: string;
}

export interface OrgLookupScanResponse {
  source: "website";
  url: string;
  fields: OrgLookupScanFields;
  meta: {
    finalUrl: string;
    title?: string;
    bytes: number;
    truncated: boolean;
  };
}

export function useOrgLookupScanMutation() {
  return useMutation<OrgLookupScanResponse, Error, { url: string }>({
    mutationFn: async ({ url }) => {
      const res = await apiRequest("POST", "/api/admin/org-lookup/scan-website", { url });
      return res.json();
    },
  });
}

// =====================================================================
// Task #482 — Tema- og blokk-system per front
// =====================================================================
export type ThemeKind = "built_in" | "custom";

export interface ThemeDefinition {
  fonts: { heading: string; body: string; scale: number };
  colors: {
    primary: string; secondary: string; accent: string;
    background: string; surface: string; text: string;
    muted: string; border: string;
  };
  radius: { sm: number; md: number; lg: number };
  shadows: { card: string; button: string };
  buttons: { style: "rounded" | "pill" | "square"; weight: "regular" | "medium" | "bold" };
  hero: { style: "fullbleed" | "split" | "minimal" | "magazine"; overlay: number };
}

export interface ThemeRow {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  kind: ThemeKind;
  definition: ThemeDefinition;
  previewImageUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FrontThemeOverrideRow {
  id: string;
  frontId: string;
  themeId: string;
  overrides: Partial<ThemeDefinition>;
  blockOverrides: Record<string, { defaultProps?: Record<string, unknown>; defaultStyling?: Record<string, unknown> }>;
  updatedAt: string;
}

export interface BlockFieldSpec {
  key: string;
  label: string;
  type: "text" | "textarea" | "url" | "color" | "image" | "select" | "number" | "boolean";
  options?: string[];
  default?: unknown;
}

export interface BlockDefinitionRow {
  id: string;
  kind: string;
  version: number;
  label: string;
  icon: string;
  description: string;
  schema: BlockFieldSpec[];
  defaultStyling: Record<string, unknown>;
  defaultProps: Record<string, unknown>;
  isCore: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BlockVariantRow {
  id: string;
  baseBlockId: string;
  name: string;
  description: string | null;
  overrides: { defaultProps?: Record<string, unknown>; defaultStyling?: Record<string, unknown> };
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export function useThemes() {
  return useQuery<ThemeRow[]>({
    queryKey: ["/api/admin/themes"],
    queryFn: () => fetchJson<ThemeRow[]>("/api/admin/themes"),
  });
}

export function useTheme(id: string | null | undefined) {
  return useQuery<ThemeRow>({
    queryKey: ["/api/admin/themes", id],
    queryFn: () => fetchJson<ThemeRow>(`/api/admin/themes/${id}`),
    enabled: !!id,
  });
}

export function useCreateTheme() {
  const qc = useQueryClient();
  return useMutation<ThemeRow, Error, Partial<ThemeRow>>({
    mutationFn: async (body) => {
      const res = await apiRequest("POST", "/api/admin/themes", body);
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/themes"] }),
  });
}

export function useUpdateTheme() {
  const qc = useQueryClient();
  return useMutation<ThemeRow, Error, { id: string; body: Partial<ThemeRow> }>({
    mutationFn: async ({ id, body }) => {
      const res = await apiRequest("PATCH", `/api/admin/themes/${id}`, body);
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/themes"] }),
  });
}

export function useDeleteTheme() {
  const qc = useQueryClient();
  return useMutation<void, Error, string>({
    mutationFn: async (id) => {
      await apiRequest("DELETE", `/api/admin/themes/${id}`);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/themes"] }),
  });
}

export function useImportTheme() {
  const qc = useQueryClient();
  return useMutation<ThemeRow, Error, { theme: { slug: string; name: string; description?: string | null; definition: Record<string, unknown> }; overwrite?: boolean }>({
    mutationFn: async (body) => {
      const res = await apiRequest("POST", "/api/admin/themes/import", body);
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/themes"] }),
  });
}

export function useFrontThemeOverride(frontId: string | null | undefined) {
  return useQuery<FrontThemeOverrideRow | null>({
    queryKey: ["/api/admin/front-theme-overrides", frontId],
    queryFn: () => fetchJson<FrontThemeOverrideRow | null>(`/api/admin/front-theme-overrides/${frontId}`),
    enabled: !!frontId,
  });
}

export function useUpsertFrontThemeOverride() {
  const qc = useQueryClient();
  return useMutation<FrontThemeOverrideRow, Error, { frontId: string; themeId: string; overrides?: Partial<ThemeDefinition>; blockOverrides?: Record<string, { defaultProps?: Record<string, unknown>; defaultStyling?: Record<string, unknown> }> }>({
    mutationFn: async ({ frontId, ...body }) => {
      const res = await apiRequest("PUT", `/api/admin/front-theme-overrides/${frontId}`, body);
      return res.json();
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ["/api/admin/front-theme-overrides", vars.frontId] });
      qc.invalidateQueries({ queryKey: ["/api/admin/front-theme-overrides"] });
    },
  });
}

export function useBlockDefinitions(opts?: { activeOnly?: boolean }) {
  const qs = opts?.activeOnly ? "?active=true" : "";
  return useQuery<BlockDefinitionRow[]>({
    queryKey: ["/api/admin/block-definitions", opts?.activeOnly ?? false],
    queryFn: () => fetchJson<BlockDefinitionRow[]>(`/api/admin/block-definitions${qs}`),
  });
}

export function useCreateBlockDefinition() {
  const qc = useQueryClient();
  return useMutation<BlockDefinitionRow, Error, Partial<BlockDefinitionRow>>({
    mutationFn: async (body) => {
      const res = await apiRequest("POST", "/api/admin/block-definitions", body);
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/block-definitions"] }),
  });
}

export function useUpdateBlockDefinition() {
  const qc = useQueryClient();
  return useMutation<BlockDefinitionRow, Error, { id: string; body: Partial<BlockDefinitionRow> }>({
    mutationFn: async ({ id, body }) => {
      const res = await apiRequest("PATCH", `/api/admin/block-definitions/${id}`, body);
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/block-definitions"] }),
  });
}

export function useDeleteBlockDefinition() {
  const qc = useQueryClient();
  return useMutation<void, Error, string>({
    mutationFn: async (id) => {
      await apiRequest("DELETE", `/api/admin/block-definitions/${id}`);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/block-definitions"] }),
  });
}

export function useBlockVariants(opts?: { baseBlockId?: string }) {
  const qs = opts?.baseBlockId ? `?baseBlockId=${encodeURIComponent(opts.baseBlockId)}` : "";
  return useQuery<BlockVariantRow[]>({
    queryKey: ["/api/admin/block-variants", opts?.baseBlockId ?? null],
    queryFn: () => fetchJson<BlockVariantRow[]>(`/api/admin/block-variants${qs}`),
  });
}

export function useCreateBlockVariant() {
  const qc = useQueryClient();
  return useMutation<BlockVariantRow, Error, Partial<BlockVariantRow>>({
    mutationFn: async (body) => {
      const res = await apiRequest("POST", "/api/admin/block-variants", body);
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/block-variants"] }),
  });
}

export function useUpdateBlockVariant() {
  const qc = useQueryClient();
  return useMutation<BlockVariantRow, Error, { id: string; body: Partial<BlockVariantRow> }>({
    mutationFn: async ({ id, body }) => {
      const res = await apiRequest("PATCH", `/api/admin/block-variants/${id}`, body);
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/block-variants"] }),
  });
}

export function useDeleteBlockVariant() {
  const qc = useQueryClient();
  return useMutation<void, Error, string>({
    mutationFn: async (id) => {
      await apiRequest("DELETE", `/api/admin/block-variants/${id}`);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/block-variants"] }),
  });
}

// ----- AI Pulse (Task #612) ----------------------------------------------

export type AiPulseSeverity = "info" | "warn" | "alert";
export type AiPulseStatus = "pending" | "shown" | "skipped" | "acted";

export interface AiPulseInsightRow {
  id: string;
  dateKey: string;
  signalType: string;
  signalScore: number;
  severity: AiPulseSeverity;
  title: string;
  message: string;
  actionLabel: string | null;
  actionTab: string | null;
  actionHub: string | null;
  status: AiPulseStatus;
  createdAt: string;
  shownAt: string | null;
  skippedAt: string | null;
  actedAt: string | null;
  llmFallbackUsed: boolean;
}

export interface AiPulseTodayResponse {
  insight: AiPulseInsightRow;
  fromCache: boolean;
}

export function useAiPulseToday() {
  return useQuery<AiPulseTodayResponse>({
    queryKey: ["/api/admin/ai-pulse/today"],
    queryFn: () => fetchJson<AiPulseTodayResponse>("/api/admin/ai-pulse/today"),
    staleTime: 5 * 60 * 1000,
  });
}

// Task #619 — Historikk: liste over nyeste anbefalinger med status og
// tidsstempler. Brukes av "Historikk"-popoveren i PulseToppen 1C.
export type AiPulseHistoryStatusFilter = "all" | "acted" | "skipped" | "shown" | "pending";

export interface AiPulseHistoryResponse {
  items: AiPulseInsightRow[];
}

export function useAiPulseHistory(opts: { limit?: number; status?: AiPulseHistoryStatusFilter; enabled?: boolean } = {}) {
  const limit = opts.limit ?? 30;
  const status = opts.status && opts.status !== "all" ? opts.status : null;
  const params = new URLSearchParams();
  params.set("limit", String(limit));
  if (status) params.set("status", status);
  const url = `/api/admin/ai-pulse/history?${params.toString()}`;
  return useQuery<AiPulseHistoryResponse>({
    queryKey: [url],
    queryFn: () => fetchJson<AiPulseHistoryResponse>(url),
    enabled: opts.enabled ?? true,
    staleTime: 60_000,
  });
}

export function useSkipAiPulse() {
  const qc = useQueryClient();
  return useMutation<{ insight: AiPulseInsightRow }, Error, string>({
    mutationFn: async (id) => {
      const res = await apiRequest("POST", `/api/admin/ai-pulse/${id}/skip`);
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/ai-pulse/today"] }),
  });
}

// Task #841 — Multi-front gavekort-saldo. Hooks som gir admin-UI tilgang
// til kort-listen, transaksjoner og liability-rapport.
export interface GiftCardRow {
  id: string;
  code: string;
  initialBalanceOre: number;
  currentBalanceOre: number;
  status: "active" | "blocked" | "exhausted" | "expired" | "voided";
  frontScope: "global" | "fronts";
  frontIds: string[];
  issuedFrontId: string | null;
  customerId: string | null;
  recipientEmail: string | null;
  recipientName: string | null;
  expiresAt: string | null;
  note: string | null;
  createdAt: string;
}

export interface GiftCardTransactionRow {
  id: string;
  giftCardId: string;
  kind: "issue" | "redeem" | "refund" | "adjust" | "expire" | "void";
  amountOre: number;
  balanceAfterOre: number;
  orderId: string | null;
  customerId: string | null;
  frontId: string | null;
  performedBy: string | null;
  note: string | null;
  createdAt: string;
}

export interface GiftCardLiabilityRow {
  frontId: string | null;
  cardCount: number;
  initialBalanceOre: number;
  outstandingBalanceOre: number;
}

export function useGiftCards(opts: { page?: number; pageSize?: number; status?: string; search?: string } = {}) {
  const sp = new URLSearchParams();
  if (opts.page) sp.set("page", String(opts.page));
  if (opts.pageSize) sp.set("pageSize", String(opts.pageSize));
  if (opts.status) sp.set("status", opts.status);
  if (opts.search) sp.set("search", opts.search);
  const url = `/api/admin/gift-cards${sp.toString() ? `?${sp}` : ""}`;
  return useQuery<{ rows: GiftCardRow[]; page: number; pageSize: number; total: number }>({
    queryKey: [url],
    queryFn: () => fetchJson(url),
  });
}

export function useGiftCardTransactions(id: string | null) {
  return useQuery<{ rows: GiftCardTransactionRow[] }>({
    queryKey: [`/api/admin/gift-cards/${id}/transactions`],
    queryFn: () => fetchJson(`/api/admin/gift-cards/${id}/transactions`),
    enabled: !!id,
  });
}

export interface GiftCardAutoExpiryRun {
  startedAt: string;
  finishedAt: string | null;
  expiredCount: number;
  trigger: "scheduler" | "liability_report" | "manual";
}

export interface GiftCardLiabilityReport {
  rows: GiftCardLiabilityRow[];
  byMonth: Array<{ month: string; status: string; cardCount: number; outstandingBalanceOre: number }>;
  totalOutstandingOre: number;
  totalExpiredOre: number;
  // Task #926 — siste auto-utløp-kjøring vist i liability-rapporten.
  lastAutoExpiryRun: GiftCardAutoExpiryRun | null;
}

export function useGiftCardLiability() {
  return useQuery<GiftCardLiabilityReport>({
    queryKey: ["/api/admin/gift-cards/liability-report"],
    queryFn: () => fetchJson("/api/admin/gift-cards/liability-report"),
  });
}

// Task #947 — Påminnelses-rapport: per terskel og front, hvor mange
// påminnelser ble sendt, åpnet og hvor mange førte til faktisk bruk
// av kortet før utløp.
// Task #1445 — Felles økonomi-felt som beriker hver rad i påminnelses-
// rapporten med kostnad, inntekt-vunnet og ROI pr terskel.
export interface GiftCardReminderEconomicsFields {
  revenueOre: number;
  costOre: number;
  profitOre: number;
  roi: number | null;
  costPerConversionOre: number | null;
  avgRevenuePerConversionOre: number | null;
  breakEvenConversions: number | null;
}
export interface GiftCardReminderReportRow extends GiftCardReminderEconomicsFields {
  thresholdDays: number;
  frontId: string | null;
  sent: number;
  delivered: number;
  opened: number;
  bounced: number;
  usedBeforeExpiry: number;
  openRate: number;
  conversionRate: number;
}
export interface GiftCardReminderAggregateRow extends GiftCardReminderEconomicsFields {
  thresholdDays: number;
  sent: number;
  delivered: number;
  opened: number;
  bounced: number;
  usedBeforeExpiry: number;
  openRate: number;
  conversionRate: number;
}
export interface GiftCardReminderReport {
  frontFilter: string | null;
  economics: { costPerEmailOre: number };
  byThreshold: GiftCardReminderAggregateRow[];
  byThresholdAndFront: GiftCardReminderReportRow[];
}

export function useGiftCardReminderReport(opts: { frontId?: string | null } = {}) {
  const sp = new URLSearchParams();
  if (opts.frontId) sp.set("frontId", opts.frontId);
  const url = `/api/admin/gift-cards/reminders/report${sp.toString() ? `?${sp}` : ""}`;
  return useQuery<GiftCardReminderReport>({
    queryKey: [url],
    queryFn: () => fetchJson(url),
  });
}

export function useIssueGiftCard() {
  const qc = useQueryClient();
  return useMutation<GiftCardRow, Error, {
    amountOre: number;
    recipientEmail?: string | null;
    recipientName?: string | null;
    note?: string | null;
    expiresAt?: string | null;
    frontScope?: "global" | "fronts";
    frontIds?: string[];
    designId?: string | null;
  }>({
    mutationFn: async (body) => {
      const res = await apiRequest("POST", "/api/admin/gift-cards", body);
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/gift-cards"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/gift-cards/liability-report"] });
    },
  });
}

export function useVoidGiftCard() {
  const qc = useQueryClient();
  return useMutation<GiftCardRow, Error, { id: string; note: string }>({
    mutationFn: async ({ id, note }) => {
      const res = await apiRequest("POST", `/api/admin/gift-cards/${id}/void`, { note });
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/gift-cards"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/gift-cards/liability-report"] });
    },
  });
}

export function useAdjustGiftCard() {
  const qc = useQueryClient();
  return useMutation<GiftCardRow, Error, { id: string; deltaOre: number; note?: string }>({
    mutationFn: async ({ id, ...body }) => {
      const res = await apiRequest("POST", `/api/admin/gift-cards/${id}/adjust`, body);
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/gift-cards"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/gift-cards/liability-report"] });
    },
  });
}

export function useSetGiftCardStatus() {
  const qc = useQueryClient();
  return useMutation<GiftCardRow, Error, { id: string; status: "active" | "blocked"; note?: string }>({
    mutationFn: async ({ id, ...body }) => {
      const res = await apiRequest("POST", `/api/admin/gift-cards/${id}/status`, body);
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/gift-cards"] });
    },
  });
}

export function useRefundGiftCard() {
  const qc = useQueryClient();
  return useMutation<GiftCardRow, Error, { id: string; amountOre: number; note?: string }>({
    mutationFn: async ({ id, ...body }) => {
      const res = await apiRequest("POST", `/api/admin/gift-cards/${id}/refund`, body);
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/gift-cards"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/gift-cards/liability-report"] });
    },
  });
}

export function useActAiPulse() {
  const qc = useQueryClient();
  return useMutation<{ insight: AiPulseInsightRow }, Error, string>({
    mutationFn: async (id) => {
      const res = await apiRequest("POST", `/api/admin/ai-pulse/${id}/act`);
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/ai-pulse/today"] }),
  });
}

// ---------------------------------------------------------------------
// Task #946 — Gavekort utløps-påminnelser (eier-styrt tekst + terskler).
// ---------------------------------------------------------------------
export interface GiftCardReminderSettingsRow {
  id: string;
  frontId: string | null;
  thresholdsDays: number[];
  subjectTemplate: string;
  bodyHtmlTemplate: string;
  bodyTextTemplate: string;
  isActive: boolean;
  updatedAt: string;
}

export interface GiftCardReminderSettingsResponse {
  row: GiftCardReminderSettingsRow | null;
  effective: {
    frontId: string | null;
    thresholdsDays: number[];
    subjectTemplate: string;
    bodyHtmlTemplate: string;
    bodyTextTemplate: string;
    isActive: boolean;
  };
  defaults: {
    thresholdsDays: number[];
    subjectTemplate: string;
    bodyHtmlTemplate: string;
    bodyTextTemplate: string;
  };
  variables: string[];
}

export function useGiftCardReminderSettings() {
  return useQuery<GiftCardReminderSettingsResponse>({
    queryKey: ["/api/admin/gift-cards/reminder-settings"],
    queryFn: () => fetchJson("/api/admin/gift-cards/reminder-settings"),
  });
}

export function useSaveGiftCardReminderSettings() {
  const qc = useQueryClient();
  return useMutation<GiftCardReminderSettingsRow, Error, {
    thresholdsDays: number[];
    subjectTemplate: string;
    bodyHtmlTemplate: string;
    bodyTextTemplate: string;
    isActive?: boolean;
  }>({
    mutationFn: async (body) => {
      const res = await apiRequest("PUT", "/api/admin/gift-cards/reminder-settings", body);
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/gift-cards/reminder-settings"] });
    },
  });
}

export function useResetGiftCardReminderSettings() {
  const qc = useQueryClient();
  return useMutation<void, Error, void>({
    mutationFn: async () => {
      await apiRequest("DELETE", "/api/admin/gift-cards/reminder-settings");
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/gift-cards/reminder-settings"] });
    },
  });
}

// ===========================================================================
// Task #1864 — Lagrede visninger (saved views) for admin-lister.
// ===========================================================================
export interface AdminSavedView {
  id: string;
  name: string;
  scope: string;
  query: string;
  createdAt: string;
  createdBy: string | null;
}

export function useSavedViews(scope: string) {
  return useQuery<{ views: AdminSavedView[] }>({
    queryKey: [`/api/admin/saved-views/${scope}`],
    queryFn: () => fetchJson<{ views: AdminSavedView[] }>(`/api/admin/saved-views/${scope}`),
  });
}

export function useCreateSavedView(scope: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { name: string; query: string }) => {
      const res = await apiRequest("POST", `/api/admin/saved-views/${scope}`, input);
      return res.json() as Promise<{ view: AdminSavedView; views: AdminSavedView[] }>;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [`/api/admin/saved-views/${scope}`] });
    },
  });
}

export function useDeleteSavedView(scope: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("DELETE", `/api/admin/saved-views/${scope}/${id}`);
      return res.json() as Promise<{ views: AdminSavedView[] }>;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [`/api/admin/saved-views/${scope}`] });
    },
  });
}

// ===========================================================================
// Task #1894 — Innboks P4: KPI, agent-leaderboard, send-svar, AI-utkast SSE,
// KB-bruk-teller, telemetry-events.
// ===========================================================================

export interface SupportInboxKpi {
  days: number;
  open: number;
  resolvedInWindow: number;
  avgFirstResponseMinutes: number;
  avgResolutionMinutes: number;
  csat: { total: number; average: number };
  openByCategory: Array<{ category: string; count: number }>;
}

export function useSupportInboxKpi(days = 7) {
  return useQuery<SupportInboxKpi>({
    queryKey: ["/api/admin/support/inbox-kpi", days],
    queryFn: () => fetchJson<SupportInboxKpi>(`/api/admin/support/inbox-kpi?days=${days}`),
  });
}

export interface SupportAgentStats {
  days: number;
  agents: Array<{
    agentId: string;
    sends: number;
    aiDraftUsed: number;
    kbInserted: number;
    macroUsed: number;
    avgSendLatencyMs: number;
    // Task #1923 — CSAT per agent (snitt + antall + daglig sparkline-trend
    // siste `days` dager, eldst → nyest, null der ingen svar finnes).
    csatAverage: number | null;
    csatCount: number;
    csatTrend: Array<number | null>;
  }>;
}

export function useSupportAgentStats(days = 30) {
  return useQuery<SupportAgentStats>({
    queryKey: ["/api/admin/support/agent-stats", days],
    queryFn: () => fetchJson<SupportAgentStats>(`/api/admin/support/agent-stats?days=${days}`),
  });
}

export function useSendSupportReply() {
  const qc = useQueryClient();
  return useMutation<
    { ok: boolean; messageId?: string },
    Error,
    { threadId: string; body: string; channel?: "email" | "sms"; subject?: string; attachments?: SupportReplyAttachmentInput[] }
  >({
    mutationFn: async ({ threadId, body, channel, subject, attachments }) => {
      // Task #1918 — når agenten har lagt ved filer, går vi via /reply
      // (e-post-only, full Resend-vedleggs-pipeline). Ellers fortsetter
      // vi via /messages som støtter både e-post og SMS.
      if (attachments && attachments.length > 0) {
        const res = await apiRequest("POST", `/api/admin/support/threads/${encodeURIComponent(threadId)}/reply`, {
          body, attachments,
        });
        return res.json();
      }
      const res = await apiRequest("POST", `/api/admin/support/threads/${encodeURIComponent(threadId)}/messages`, {
        body, channel, subject,
      });
      return res.json();
    },
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: [`/api/admin/support/threads/${vars.threadId}`] });
      qc.invalidateQueries({
        predicate: (q) =>
          Array.isArray(q.queryKey) &&
          typeof q.queryKey[0] === "string" &&
          q.queryKey[0].startsWith("/api/admin/support/threads"),
      });
    },
  });
}

export function useInsertKb() {
  // Best-effort POST — UI-en bryr seg ikke om svaret, og en 5xx skal
  // ikke hindre at agenten faktisk får limt inn artikkelen.
  return useMutation<{ ok: boolean; usageCount: number } | null, Error, string>({
    mutationFn: async (id: string) => {
      try {
        const res = await apiRequest("POST", `/api/admin/kb/${encodeURIComponent(id)}/used`);
        return res.json();
      } catch {
        return null;
      }
    },
  });
}

export function useLogSupportEvent() {
  return useMutation<void, Error, { threadId: string; kind: string; payload?: Record<string, unknown> }>({
    mutationFn: async ({ threadId, kind, payload }) => {
      try {
        await apiRequest("POST", `/api/admin/support/threads/${encodeURIComponent(threadId)}/events`, { kind, payload });
      } catch {
        // Telemetry skal aldri blokkere UI.
      }
    },
  });
}

// SSE-wrapper rundt /threads/:id/ai-draft. Kalles imperativt fra
// drawer-en (ikke en hook) — yielder delta-strenger og avsluttes med
// done({text, kbIds}). Aborter via AbortSignal hvis brukeren lukker
// drawer eller starter ny generering.
export async function generateAiDraftStream(
  threadId: string,
  onToken: (delta: string) => void,
  signal?: AbortSignal,
): Promise<{ text: string; kbIds: string[] }> {
  const res = await fetch(`/api/admin/support/threads/${encodeURIComponent(threadId)}/ai-draft`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
    credentials: "include",
    signal,
  });
  if (!res.ok || !res.body) {
    const txt = await res.text().catch(() => "");
    throw new Error(`AI-utkast feilet: ${res.status} ${txt.slice(0, 200)}`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  let full = "";
  let kbIds: string[] = [];
  let done = false;
  while (!done) {
    const { value, done: streamDone } = await reader.read();
    if (streamDone) break;
    buf += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buf.indexOf("\n\n")) !== -1) {
      const block = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      const lines = block.split("\n");
      let event = "message";
      let data = "";
      for (const ln of lines) {
        if (ln.startsWith("event:")) event = ln.slice(6).trim();
        else if (ln.startsWith("data:")) data += ln.slice(5).trim();
      }
      if (!data) continue;
      try {
        const parsed = JSON.parse(data);
        if (event === "token" && typeof parsed.delta === "string") {
          full += parsed.delta;
          onToken(parsed.delta);
        } else if (event === "done") {
          full = parsed.text ?? full;
          kbIds = Array.isArray(parsed.kbIds) ? parsed.kbIds : [];
          done = true;
        } else if (event === "error") {
          throw new Error(String(parsed.error ?? "AI-utkast feilet"));
        }
      } catch (err) {
        if (event === "error") throw err;
      }
    }
  }
  return { text: full, kbIds };
}


// ===========================================================================
// Task #1941 — Tilbud / Sales offers (NerveShell-side)
// ===========================================================================
//
// Hookene under speiler resten av admin-stacken (React Query, sentralisert
// invalidation) slik at Tilbud-siden deler cache med Ordre-siden. Mutations
// (Send/Cancel/Convert) invaliderer både offer-listene OG /api/orders så
// konvertering reflekteres umiddelbart i ordretabellen.

export type SalesOfferStatus = "draft" | "sent" | "viewed" | "accepted" | "expired" | "cancelled" | "declined";

export interface SalesOfferRow {
  id: string;
  token: string;
  customerName: string | null;
  companyName: string | null;
  orgNumber: string | null;
  email: string | null;
  phone: string | null;
  subtotalExVatOre: number;
  vatTotalOre: number;
  totalIncVatOre: number;
  currency: string | null;
  status: SalesOfferStatus;
  kind: string;
  expiresAt: string | null;
  createdAt: string;
  sentAt: string | null;
  viewedAt: string | null;
  acceptedAt: string | null;
  paymentLinkUrl: string | null;
  publicUrl: string | null;
  convertedOrderId: string | null;
}

export interface SalesOfferListResponse {
  offers: SalesOfferRow[];
  total: number;
  limit: number;
  offset: number;
}

export interface SalesOfferLine {
  productName?: string;
  sku?: string | null;
  productSlug?: string | null;
  qty?: number;
  unitPriceExVat?: number;
  vatRate?: number;
  sum?: number;
  [key: string]: unknown;
}

export interface SalesOfferDetail {
  id: string;
  token: string;
  customerId: string | null;
  customerName: string;
  customerEmail: string | null;
  customerPhone: string | null;
  customerCompanyName: string | null;
  customerOrgNumber: string | null;
  customerAddress: string | null;
  customerZipCode: string | null;
  customerCity: string | null;
  customerCountryCode: string;
  status: SalesOfferStatus;
  kind: string;
  lines: SalesOfferLine[];
  subtotalExVat: number;
  vatTotal: number;
  totalIncVat: number;
  currency: string;
  vatTreatment: string;
  ossScheme: string | null;
  expiresAt: string | null;
  paymentLinkUrl: string | null;
  paymentMethod: string | null;
  paymentTerms: string | null;
  sentAt: string | null;
  viewedAt: string | null;
  acceptedAt: string | null;
  convertedOrderId: string | null;
  convertedInvoiceId: string | null;
  notes: string | null;
  internalNotes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UseSalesOffersOptions {
  status?: string;
  search?: string;
  limit?: number;
  offset?: number;
  sortBy?: "createdAt" | "expiresAt" | "totalIncVat";
  sortDir?: "asc" | "desc";
}

function buildSalesOffersUrl(opts: UseSalesOffersOptions): string {
  const params = new URLSearchParams();
  if (opts.status) params.set("status", opts.status);
  if (opts.search && opts.search.trim()) params.set("q", opts.search.trim());
  params.set("limit", String(opts.limit ?? 50));
  params.set("offset", String(opts.offset ?? 0));
  params.set("sortBy", opts.sortBy ?? "createdAt");
  params.set("sortDir", opts.sortDir ?? "desc");
  return `/api/admin/sales/offers?${params.toString()}`;
}

export function useSalesOffers(opts: UseSalesOffersOptions = {}) {
  const url = buildSalesOffersUrl(opts);
  return useQuery<SalesOfferListResponse>({
    queryKey: [url],
    queryFn: () => fetchJson<SalesOfferListResponse>(url),
  });
}

export function useSalesOfferDetail(id: string | null | undefined) {
  return useQuery<{ offer: SalesOfferDetail; publicUrl: string | null }>({
    queryKey: [`/api/admin/sales/offers/${id ?? ""}`],
    queryFn: () => fetchJson<{ offer: SalesOfferDetail; publicUrl: string | null }>(
      `/api/admin/sales/offers/${id}`,
    ),
    enabled: !!id,
  });
}


// Task #1943 — kunde-autosuggest for prislister (samme endepunkt som NyOrdreModal).
export interface SalesCustomerSuggestion {
  id: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  customerType: string | null;
  companyName: string | null;
  orgNumber: string | null;
}
export function useSearchSalesCustomers(search: string, customerType?: "b2b" | "b2c") {
  const trimmed = search.trim();
  const params = new URLSearchParams();
  params.set("q", trimmed);
  if (customerType) params.set("type", customerType);
  const url = `/api/admin/sales/customers/search?${params.toString()}`;
  return useQuery<{ customers: SalesCustomerSuggestion[] }>({
    queryKey: [url],
    queryFn: () => fetchJson<{ customers: SalesCustomerSuggestion[] }>(url),
    enabled: trimmed.length >= 2,
  });
}

function invalidateSalesOffers(qc: ReturnType<typeof useQueryClient>) {
  qc.invalidateQueries({
    predicate: (q) => {
      const k = q.queryKey?.[0];
      return typeof k === "string" && k.startsWith("/api/admin/sales/offers");
    },
  });
  // Konvertering oppretter en ny ordre — invalider ordre-cachen så
  // Ordre-siden viser den uten manuell refresh.
  qc.invalidateQueries({
    predicate: (q) => {
      const k = q.queryKey?.[0];
      return typeof k === "string" && (k.startsWith("/api/orders") || k.startsWith("/api/admin/orders"));
    },
  });
}

export function useSendSalesOffer() {
  const qc = useQueryClient();
  return useMutation<{ offer: SalesOfferDetail; publicUrl: string | null }, Error, string>({
    mutationFn: async (id) => {
      const res = await apiRequest("POST", `/api/admin/sales/offers/${id}/send`);
      return res.json();
    },
    onSuccess: () => invalidateSalesOffers(qc),
  });
}

export function useCancelSalesOffer() {
  const qc = useQueryClient();
  return useMutation<{ offer: SalesOfferDetail }, Error, string>({
    mutationFn: async (id) => {
      const res = await apiRequest("POST", `/api/admin/sales/offers/${id}/cancel`);
      return res.json();
    },
    onSuccess: () => invalidateSalesOffers(qc),
  });
}

export interface ConvertSalesOfferResponse {
  orderId?: string;
  invoiceId?: string | null;
  alreadyConverted?: boolean;
  offer?: SalesOfferDetail;
}

export function useConvertSalesOffer() {
  const qc = useQueryClient();
  return useMutation<
    ConvertSalesOfferResponse,
    Error,
    { id: string; issueInvoice?: boolean }
  >({
    mutationFn: async ({ id, issueInvoice }) => {
      const res = await apiRequest("POST", `/api/admin/sales/offers/${id}/convert`, {
        issueInvoice: issueInvoice ?? true,
      });
      return res.json();
    },
    onSuccess: () => invalidateSalesOffers(qc),
  });
}

// =====================================================================
// Task #1984 — Kunde360 K-2: Notater, oppgaver, helse, lojalitet,
// abo-sammendrag, nylige saker, tags, inline SMS og merge.
// =====================================================================

export interface CustomerNote {
  id: string;
  body: string;
  pinned: boolean;
  createdAt: string;
  adminId: string | null;
  adminName: string | null;
  // Task #2386 — Edit-historikk for notater. null før første redigering.
  updatedAt: string | null;
  updatedBy: string | null;
  updatedByName: string | null;
}

// Task #2386 — Inline kommentarer på en kundes aktivitets-tidslinje.
export interface CustomerActivityComment {
  id: string;
  eventKey: string;
  body: string;
  adminId: string | null;
  adminName: string | null;
  // Task #2420 — null = topp-nivå-kommentar; ellers id-en til foreldre.
  parentCommentId: string | null;
  createdAt: string;
  // Task #2429 — Edit-spor: null før første redigering. Brukes til å vise
  // "redigert av X kl Y" og som backing-data for konflikt-banneren.
  updatedAt: string | null;
  updatedBy: string | null;
  updatedByName: string | null;
}

export function useCustomerActivityComments(customerId: string | null | undefined) {
  return useQuery<{ comments: CustomerActivityComment[] }>({
    queryKey: [`/api/admin/customers/${customerId ?? ""}/activity-comments`],
    queryFn: () => fetchJson(`/api/admin/customers/${encodeURIComponent(customerId!)}/activity-comments`),
    enabled: !!customerId,
  });
}

export function useCreateActivityComment(customerId: string) {
  const qc = useQueryClient();
  return useMutation<{ comment: CustomerActivityComment }, Error, { eventKey: string; body: string; parentCommentId?: string | null }>({
    mutationFn: async (input) => {
      const res = await apiRequest("POST", `/api/admin/customers/${encodeURIComponent(customerId)}/activity-comments`, input);
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: [`/api/admin/customers/${customerId}/activity-comments`] }),
  });
}

// Task #2429 — PATCH for inline-edit av aktivitets-kommentar. Eier samme
// invaliderings-mønster som create/delete så listen oppdateres etter save.
// Task #2436 — Full redigeringshistorikk for kommentarer og notater.
// Server returnerer alle tidligere versjoner + nåværende; bare forfatter
// eller superadmin får body-feltet, andre får `redacted: true` med
// `body: null` så UI kan vise metadata (forfatter + tidsstempel) uten
// å lekke sensitivt innhold.
export interface CommentRevisionEntry {
  id?: string;
  editorId: string | null;
  editorName: string | null;
  editedAt: string | null;
  body: string | null;
  redacted: boolean;
}
export interface CommentRevisionResponse {
  current: Omit<CommentRevisionEntry, "id">;
  revisions: CommentRevisionEntry[];
  canViewBody: boolean;
}

export function useNoteRevisions(customerId: string, noteId: string | null) {
  return useQuery<CommentRevisionResponse>({
    queryKey: [`/api/admin/customers/${customerId}/notes/${noteId ?? ""}/revisions`],
    queryFn: () => fetchJson(`/api/admin/customers/${encodeURIComponent(customerId)}/notes/${encodeURIComponent(noteId!)}/revisions`),
    enabled: !!noteId,
  });
}

export function useActivityCommentRevisions(customerId: string, commentId: string | null) {
  return useQuery<CommentRevisionResponse>({
    queryKey: [`/api/admin/customers/${customerId}/activity-comments/${commentId ?? ""}/revisions`],
    queryFn: () => fetchJson(`/api/admin/customers/${encodeURIComponent(customerId)}/activity-comments/${encodeURIComponent(commentId!)}/revisions`),
    enabled: !!commentId,
  });
}

export function useUpdateActivityComment(customerId: string) {
  const qc = useQueryClient();
  return useMutation<{ comment: CustomerActivityComment }, Error, { commentId: string; body: string }>({
    mutationFn: async ({ commentId, body }) => {
      const res = await apiRequest("PATCH", `/api/admin/customers/${encodeURIComponent(customerId)}/activity-comments/${encodeURIComponent(commentId)}`, { body });
      return res.json();
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: [`/api/admin/customers/${customerId}/activity-comments`] });
      // Task #2436 — revisjon-cache for denne kommentaren må refreshes
      // så historikk-popoveren viser den ferske snapshoten umiddelbart.
      qc.invalidateQueries({ queryKey: [`/api/admin/customers/${customerId}/activity-comments/${vars.commentId}/revisions`] });
    },
  });
}

export function useDeleteActivityComment(customerId: string) {
  const qc = useQueryClient();
  return useMutation<{ ok: boolean }, Error, string>({
    mutationFn: async (commentId) => {
      const res = await apiRequest("DELETE", `/api/admin/customers/${encodeURIComponent(customerId)}/activity-comments/${encodeURIComponent(commentId)}`);
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: [`/api/admin/customers/${customerId}/activity-comments`] }),
  });
}

export function useCustomerNotes(customerId: string | null | undefined) {
  return useQuery<{ notes: CustomerNote[] }>({
    queryKey: [`/api/admin/customers/${customerId ?? ""}/notes`],
    queryFn: () => fetchJson(`/api/admin/customers/${encodeURIComponent(customerId!)}/notes`),
    enabled: !!customerId,
  });
}

export function useCreateCustomerNote(customerId: string) {
  const qc = useQueryClient();
  return useMutation<{ note: CustomerNote }, Error, { body: string; pinned?: boolean }>({
    mutationFn: async (input) => {
      const res = await apiRequest("POST", `/api/admin/customers/${encodeURIComponent(customerId)}/notes`, input);
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: [`/api/admin/customers/${customerId}/notes`] }),
  });
}

export function useUpdateCustomerNote(customerId: string) {
  const qc = useQueryClient();
  return useMutation<{ note: CustomerNote }, Error, { noteId: string; pinned?: boolean; body?: string }>({
    mutationFn: async ({ noteId, ...rest }) => {
      const res = await apiRequest("PATCH", `/api/admin/customers/${encodeURIComponent(customerId)}/notes/${encodeURIComponent(noteId)}`, rest);
      return res.json();
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: [`/api/admin/customers/${customerId}/notes`] });
      // Task #2436 — refresh revisjon-historikk for det redigerte notatet.
      qc.invalidateQueries({ queryKey: [`/api/admin/customers/${customerId}/notes/${vars.noteId}/revisions`] });
    },
  });
}

export function useDeleteCustomerNote(customerId: string) {
  const qc = useQueryClient();
  return useMutation<{ ok: boolean }, Error, string>({
    mutationFn: async (noteId) => {
      const res = await apiRequest("DELETE", `/api/admin/customers/${encodeURIComponent(customerId)}/notes/${encodeURIComponent(noteId)}`);
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: [`/api/admin/customers/${customerId}/notes`] }),
  });
}

export interface CustomerTask {
  id: string;
  title: string;
  body: string | null;
  assignee: string | null;
  assigneeName: string | null;
  dueAt: string | null;
  status: "open" | "done" | "cancelled";
  relatedThreadId: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export function useCustomerTasks(customerId: string | null | undefined) {
  return useQuery<{ tasks: CustomerTask[] }>({
    queryKey: [`/api/admin/customers/${customerId ?? ""}/tasks`],
    queryFn: () => fetchJson(`/api/admin/customers/${encodeURIComponent(customerId!)}/tasks`),
    enabled: !!customerId,
  });
}

export function useCreateCustomerTask(customerId: string) {
  const qc = useQueryClient();
  return useMutation<{ task: CustomerTask }, Error, {
    title: string; body?: string | null; assignee?: string | null; dueAt?: string | null; relatedThreadId?: string | null;
  }>({
    mutationFn: async (input) => {
      const res = await apiRequest("POST", `/api/admin/customers/${encodeURIComponent(customerId)}/tasks`, input);
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: [`/api/admin/customers/${customerId}/tasks`] }),
  });
}

export function useUpdateCustomerTask(customerId: string) {
  const qc = useQueryClient();
  return useMutation<{ task: CustomerTask }, Error, {
    taskId: string; title?: string; body?: string | null; assignee?: string | null; dueAt?: string | null; status?: "open" | "done" | "cancelled";
  }>({
    mutationFn: async ({ taskId, ...rest }) => {
      const res = await apiRequest("PATCH", `/api/admin/customers/${encodeURIComponent(customerId)}/tasks/${encodeURIComponent(taskId)}`, rest);
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: [`/api/admin/customers/${customerId}/tasks`] }),
  });
}

export interface CustomerHealthHistoryPoint {
  snapshotDate: string;
  healthScore: number;
  components: Record<string, number> | null;
}

export interface CustomerHealthCurrent {
  snapshot: {
    healthScore: number;
    components: Record<string, number>;
  };
  denormalized: {
    healthScore: number | null;
    healthScoreUpdatedAt: string | null;
    predictedNextOrderAt: string | null;
    predictedClv12mOre: number | null;
    lastNpsScore: number | null;
  };
}

export function useCustomerHealthHistory(customerId: string | null | undefined, days = 90) {
  return useQuery<{ days: number; history: CustomerHealthHistoryPoint[] }>({
    queryKey: [`/api/admin/customers/${customerId ?? ""}/health-history?days=${days}`],
    queryFn: () => fetchJson(`/api/admin/customers/${encodeURIComponent(customerId!)}/health-history?days=${days}`),
    enabled: !!customerId,
  });
}

export function useCustomerHealthCurrent(customerId: string | null | undefined) {
  return useQuery<CustomerHealthCurrent>({
    queryKey: [`/api/admin/customers/${customerId ?? ""}/health-current`],
    queryFn: () => fetchJson(`/api/admin/customers/${encodeURIComponent(customerId!)}/health-current`),
    enabled: !!customerId,
  });
}

export interface CustomerLoyaltySnapshot {
  pointsBalance: number;
  tier?: string | null;
  tierName?: string | null;
  pointsToNextTier?: number | null;
  streakDaysActive?: number | null;
  [k: string]: unknown;
}

export function useCustomerLoyaltySnapshot(customerId: string | null | undefined) {
  return useQuery<CustomerLoyaltySnapshot>({
    queryKey: [`/api/admin/customers/${customerId ?? ""}/loyalty-snapshot`],
    queryFn: () => fetchJson(`/api/admin/customers/${encodeURIComponent(customerId!)}/loyalty-snapshot`),
    enabled: !!customerId,
  });
}

export interface CustomerSubscriptionSummary {
  subscriptions: Array<{
    id: string; status: string; productSlug: string | null;
    nextBillingAt: string | null; nextPaymentDate: string | null;
    pausedUntil: string | null; frontId: string | null;
  }>;
  activeCount: number;
  nextBillingAt: string | null;
  daysUntilNext: number | null;
}

export function useCustomerSubscriptionSummary(customerId: string | null | undefined) {
  return useQuery<CustomerSubscriptionSummary>({
    queryKey: [`/api/admin/customers/${customerId ?? ""}/subscription-summary`],
    queryFn: () => fetchJson(`/api/admin/customers/${encodeURIComponent(customerId!)}/subscription-summary`),
    enabled: !!customerId,
  });
}

export interface CustomerCase {
  id: string; subject: string | null; channel: string;
  status: string; priority: string; slaCategory: string;
  createdAt: string;
  lastCustomerMessageAt: string | null;
  lastAgentMessageAt: string | null;
  resolvedAt: string | null;
}

export function useCustomerRecentCases(customerId: string | null | undefined, limit = 5) {
  return useQuery<{ cases: CustomerCase[] }>({
    queryKey: [`/api/admin/customers/${customerId ?? ""}/recent-cases?limit=${limit}`],
    queryFn: () => fetchJson(`/api/admin/customers/${encodeURIComponent(customerId!)}/recent-cases?limit=${limit}`),
    enabled: !!customerId,
  });
}

export function useUpdateCustomerTags(customerId: string) {
  const qc = useQueryClient();
  return useMutation<{ tags: string[] }, Error, string[]>({
    mutationFn: async (tags) => {
      const res = await apiRequest("PATCH", `/api/admin/customers/${encodeURIComponent(customerId)}/tags`, { tags });
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [`/api/admin/customers/${customerId}`] });
      qc.invalidateQueries({ predicate: (q) => Array.isArray(q.queryKey) && typeof q.queryKey[0] === "string" && (q.queryKey[0] as string).startsWith("/api/admin/customers") });
    },
  });
}

export function useSendCustomerSms(customerId: string) {
  return useMutation<{ success: boolean; message: string; providerSid: string | null }, Error, { body: string }>({
    mutationFn: async (input) => {
      const res = await apiRequest("POST", `/api/admin/customers/${encodeURIComponent(customerId)}/send-sms`, input);
      return res.json();
    },
  });
}

export function useSendCustomerEmail(customerId: string) {
  return useMutation<{ success: boolean }, Error, { subject: string; htmlContent: string }>({
    mutationFn: async (input) => {
      const res = await apiRequest("POST", `/api/admin/customers/${encodeURIComponent(customerId)}/send-email`, input);
      return res.json();
    },
  });
}

export interface CustomerRecommendationsResponse {
  summary: string;
  actions: Array<{
    title: string;
    description: string;
    priority: "high" | "medium" | "low";
    actionType: "send_email" | "adjust_rfm" | "block_customer" | "manual_followup" | "note";
    params?: Record<string, string>;
  }>;
}

export function useCustomerRecommendations(customerId: string) {
  return useMutation<CustomerRecommendationsResponse, Error, void>({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/admin/customers/${encodeURIComponent(customerId)}/recommendations`);
      return res.json();
    },
  });
}

export function useMergeCustomers() {
  const qc = useQueryClient();
  return useMutation<
    { success: boolean; primaryId: string; mergedCount: number; ordersMoved: number; message: string },
    Error,
    { primaryId: string; duplicateIds: string[] }
  >({
    mutationFn: async (input) => {
      const res = await apiRequest("POST", `/api/admin/customers/merge`, input);
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ predicate: (q) => Array.isArray(q.queryKey) && typeof q.queryKey[0] === "string" && (q.queryKey[0] as string).startsWith("/api/admin/customers") });
    },
  });
}

// ===================================================================
// Task #2248 — Plattform-fakturering (vi → kunde-firma).
// ===================================================================
export interface PlatformInvoiceLineApi {
  id: string;
  invoiceId: string;
  kind: "plan" | "overage" | "adjustment" | "discount";
  description: string;
  metric: string | null;
  quantity: number;
  unitPriceOre: number;
  amountOre: number;
  vatRate: number;
  sortOrder: number;
}

export interface PlatformInvoiceApi {
  id: string;
  invoiceNumber: string;
  periodStart: string;
  periodEnd: string;
  subtotalOre: number;
  vatOre: number;
  totalOre: number;
  currency: string;
  status: "draft" | "issued" | "paid" | "overdue" | "void";
  kid: string | null;
  dueAt: string | null;
  paidAt: string | null;
  paidReference: string | null;
  meta: Record<string, unknown>;
}

export function usePlatformInvoices() {
  return useQuery<{ invoices: PlatformInvoiceApi[] }>({
    queryKey: ["/api/admin/platform/invoices"],
    queryFn: () => fetchJson<{ invoices: PlatformInvoiceApi[] }>("/api/admin/platform/invoices"),
    staleTime: 60_000,
  });
}

export function usePlatformInvoice(id: string | null | undefined) {
  return useQuery<{ invoice: PlatformInvoiceApi; lines: PlatformInvoiceLineApi[] }>({
    queryKey: ["/api/admin/platform/invoices", id],
    queryFn: () => fetchJson(`/api/admin/platform/invoices/${encodeURIComponent(id!)}`),
    enabled: !!id,
    staleTime: 60_000,
  });
}

// Task #2387 — send-historikk for en plattform-faktura.
export interface PlatformInvoiceEmailHistoryRow {
  id: string;
  email: string;
  name: string | null;
  status: string;
  attemptCount: number;
  lastError: string | null;
  messageId: string | null;
  sentAt: string | null;
  updatedAt: string | null;
  role: "customer" | "internal";
}

export function usePlatformInvoiceEmailHistory(id: string | null | undefined) {
  return useQuery<{ history: PlatformInvoiceEmailHistoryRow[] }>({
    queryKey: ["/api/admin/platform/invoices", id, "email-history"],
    queryFn: () => fetchJson(`/api/admin/platform/invoices/${encodeURIComponent(id!)}/email-history`),
    enabled: !!id,
    staleTime: 15_000,
  });
}

export interface SendPlatformInvoiceEmailInput {
  id: string;
  recipients: Array<{ email: string; name?: string | null; role?: "customer" | "internal" }>;
  continueOnError?: boolean;
  forceResend?: boolean;
}
export interface SendPlatformInvoiceEmailResultRow {
  email: string;
  ok: boolean;
  outboxId: string | null;
  messageId: string | null;
  error?: string;
}
export interface SendPlatformInvoiceEmailResponse {
  ok: boolean;
  sent: number;
  failed: number;
  results: SendPlatformInvoiceEmailResultRow[];
}

export function useSendPlatformInvoiceEmailMutation() {
  const qc = useQueryClient();
  return useMutation<SendPlatformInvoiceEmailResponse, Error, SendPlatformInvoiceEmailInput>({
    mutationFn: async ({ id, recipients, continueOnError = true, forceResend = false }) => {
      const res = await apiRequest(
        "POST",
        `/api/admin/platform/invoices/${encodeURIComponent(id)}/send-email`,
        { recipients, continueOnError, forceResend },
      );
      return res.json();
    },
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: ["/api/admin/platform/invoices", vars.id, "email-history"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/platform/invoices", vars.id] });
      qc.invalidateQueries({ queryKey: ["/api/admin/platform/invoices"] });
    },
  });
}

export function useMarkPlatformInvoicePaidMutation() {
  const qc = useQueryClient();
  return useMutation<{ ok: boolean; invoice: PlatformInvoiceApi }, Error, { id: string; reference?: string | null }>({
    mutationFn: async ({ id, reference }) => {
      const res = await apiRequest("POST", `/api/admin/platform/invoices/${encodeURIComponent(id)}/mark-paid`, { reference: reference ?? null });
      return res.json();
    },
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: ["/api/admin/platform/invoices"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/platform/invoices", vars.id] });
    },
  });
}

// Task #2390 — Tilkoblings-detaljer for KildeDetalj-siden.
export interface SourceConnectionDetail {
  kind: "site" | "connection";
  id: string;
  // site-felter
  name?: string;
  siteType?: string | null;
  baseUrl?: string;
  isActive?: boolean | null;
  themeColor?: string | null;
  stripeEnabled?: boolean | null;
  hasWooCredentials?: boolean;
  // connection-felter
  platform?: string;
  accountId?: string | null;
  accountName?: string | null;
  status?: string;
  syncFrequency?: string | null;
  lastSyncAt?: string | null;
  lastSuccessfulSync?: string | null;
  consecutiveErrors?: number;
  tokenExpiresAt?: string | null;
  syncError?: string | null;
  hasAccessToken?: boolean;
  hasRefreshToken?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export function useSourceConnectionDetail(sourceId: string | null) {
  return useQuery<SourceConnectionDetail>({
    queryKey: [`/api/admin/sources/${sourceId}/connection-detail`],
    queryFn: () =>
      fetchJson<SourceConnectionDetail>(
        `/api/admin/sources/${sourceId}/connection-detail`,
      ),
    enabled: !!sourceId && (sourceId.startsWith("site-") || sourceId.startsWith("conn-")),
    retry: false,
  });
}

// Task #2390 — Engangs backfill av WooCommerce-ordrelinjer.
export function useWooBackfillOrderItemsMutation() {
  const qc = useQueryClient();
  return useMutation<{ status: string; limit: number }, Error, { limit?: number } | undefined>({
    mutationFn: async (input) => {
      const res = await apiRequest("POST", "/api/admin/woo/backfill-order-items", input ?? {});
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/woo/sync-log"] });
    },
  });
}

export function useGeneratePlatformInvoiceMutation() {
  const qc = useQueryClient();
  return useMutation<
    { ok: boolean; created: boolean; invoice: PlatformInvoiceApi; lines: PlatformInvoiceLineApi[] },
    Error,
    { period?: "previous" | "current" }
  >({
    mutationFn: async (input) => {
      const res = await apiRequest("POST", `/api/admin/platform/invoices/run-now`, input ?? {});
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/platform/invoices"] });
    },
  });
}

// =====================================================================
// Task #2411 — Unified prislister (Steg 6 fra Task #2375).
// CRUD-hooks for /api/admin/unified-pricing.
// =====================================================================
export type UnifiedPriceListChannel = "b2c" | "b2b" | "subscription" | "campaign" | "wholesale_cross_org" | "all";

export interface UnifiedPriceListRow {
  id: string;
  tenantId: string | null;
  organizationId: string | null;
  organizationName: string | null;
  brandId: string | null;
  brandName: string | null;
  name: string;
  description: string | null;
  currency: string;
  channel: UnifiedPriceListChannel;
  priority: number;
  defaultDiscountPct: number;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  active: boolean;
  legacySource: string | null;
  legacySourceId: string | null;
  itemCount: number;
  assignmentCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface UnifiedPriceListItemRow {
  id: string;
  priceListId: string;
  productId: string | null;
  variantId: string | null;
  productSlug: string | null;
  sku: string | null;
  productName: string | null;
  priceOre: number;
  minQuantity: number;
  fulfillmentMethod: string;
  cycleIndexMin: number | null;
  cycleIndexMax: number | null;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  pricingRules: { mustBlock: boolean; hasWarn: boolean; blockReasons: string[]; warnReasons: string[] } | null;
}

export interface UnifiedPriceListAssignmentRow {
  id: string;
  priceListId: string;
  customerId: string | null;
  customerLabel: string | null;
  businessAccountId: string | null;
  businessAccountLabel: string | null;
  segmentKey: string | null;
  orgNumber: string | null;
  priority: number;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  notes: string | null;
}

export interface UnifiedPriceListDetail {
  list: UnifiedPriceListRow;
  items: UnifiedPriceListItemRow[];
  assignments: UnifiedPriceListAssignmentRow[];
}

function invalidateUnifiedPricing(qc: ReturnType<typeof useQueryClient>, id?: string | null) {
  qc.invalidateQueries({ queryKey: ["/api/admin/unified-pricing/lists"] });
  if (id) qc.invalidateQueries({ queryKey: [`/api/admin/unified-pricing/lists/${id}`] });
}

export function useUnifiedPriceLists() {
  return useQuery<{ lists: UnifiedPriceListRow[] }>({
    queryKey: ["/api/admin/unified-pricing/lists"],
    queryFn: () => fetchJson<{ lists: UnifiedPriceListRow[] }>("/api/admin/unified-pricing/lists"),
  });
}

export function useUnifiedPriceListDetail(id: string | null) {
  return useQuery<UnifiedPriceListDetail>({
    queryKey: [`/api/admin/unified-pricing/lists/${id}`],
    queryFn: () => fetchJson<UnifiedPriceListDetail>(`/api/admin/unified-pricing/lists/${id}`),
    enabled: !!id,
  });
}

export interface UpsertUnifiedPriceListInput {
  name: string;
  currency?: string;
  channel: UnifiedPriceListChannel;
  priority?: number;
  defaultDiscountPct?: number;
  active?: boolean;
  description?: string | null;
  organizationId?: string | null;
  brandId?: string | null;
  effectiveFrom?: string | null;
  effectiveTo?: string | null;
}

export function useCreateUnifiedPriceList() {
  const qc = useQueryClient();
  return useMutation<{ list: UnifiedPriceListRow }, Error, UpsertUnifiedPriceListInput>({
    mutationFn: async (body) => {
      const res = await apiRequest("POST", "/api/admin/unified-pricing/lists", body);
      return res.json();
    },
    onSuccess: () => invalidateUnifiedPricing(qc),
  });
}

export function useUpdateUnifiedPriceList() {
  const qc = useQueryClient();
  return useMutation<{ list: UnifiedPriceListRow }, Error, { id: string; patch: Partial<UpsertUnifiedPriceListInput> }>({
    mutationFn: async ({ id, patch }) => {
      const res = await apiRequest("PATCH", `/api/admin/unified-pricing/lists/${id}`, patch);
      return res.json();
    },
    onSuccess: (_d, vars) => invalidateUnifiedPricing(qc, vars.id),
  });
}

export function useDeleteUnifiedPriceList() {
  const qc = useQueryClient();
  return useMutation<void, Error, string>({
    mutationFn: async (id) => { await apiRequest("DELETE", `/api/admin/unified-pricing/lists/${id}`); },
    onSuccess: () => invalidateUnifiedPricing(qc),
  });
}

export interface UpsertUnifiedItemInput {
  productId?: string | null;
  variantId?: string | null;
  productSlug?: string | null;
  sku?: string | null;
  productName?: string | null;
  priceOre: number;
  minQuantity?: number;
  fulfillmentMethod?: string;
  cycleIndexMin?: number | null;
  cycleIndexMax?: number | null;
  effectiveFrom?: string | null;
  effectiveTo?: string | null;
}

export function useCreateUnifiedItem() {
  const qc = useQueryClient();
  return useMutation<{ item: UnifiedPriceListItemRow }, Error, { priceListId: string; body: UpsertUnifiedItemInput }>({
    mutationFn: async ({ priceListId, body }) => {
      const res = await apiRequest("POST", `/api/admin/unified-pricing/lists/${priceListId}/items`, body);
      return res.json();
    },
    onSuccess: (_d, vars) => invalidateUnifiedPricing(qc, vars.priceListId),
  });
}

export function useUpdateUnifiedItem() {
  const qc = useQueryClient();
  return useMutation<{ item: UnifiedPriceListItemRow }, Error, { priceListId: string; itemId: string; patch: Partial<UpsertUnifiedItemInput> }>({
    mutationFn: async ({ itemId, patch }) => {
      const res = await apiRequest("PATCH", `/api/admin/unified-pricing/items/${itemId}`, patch);
      return res.json();
    },
    onSuccess: (_d, vars) => invalidateUnifiedPricing(qc, vars.priceListId),
  });
}

export function useDeleteUnifiedItem() {
  const qc = useQueryClient();
  return useMutation<void, Error, { priceListId: string; itemId: string }>({
    mutationFn: async ({ itemId }) => { await apiRequest("DELETE", `/api/admin/unified-pricing/items/${itemId}`); },
    onSuccess: (_d, vars) => invalidateUnifiedPricing(qc, vars.priceListId),
  });
}

export interface CreateUnifiedAssignmentInput {
  customerId?: string | null;
  businessAccountId?: string | null;
  segmentKey?: string | null;
  orgNumber?: string | null;
  priority?: number;
  notes?: string | null;
}

export function useCreateUnifiedAssignment() {
  const qc = useQueryClient();
  return useMutation<{ assignment: UnifiedPriceListAssignmentRow }, Error, { priceListId: string; body: CreateUnifiedAssignmentInput }>({
    mutationFn: async ({ priceListId, body }) => {
      const res = await apiRequest("POST", `/api/admin/unified-pricing/lists/${priceListId}/assignments`, body);
      return res.json();
    },
    onSuccess: (_d, vars) => invalidateUnifiedPricing(qc, vars.priceListId),
  });
}

export function useDeleteUnifiedAssignment() {
  const qc = useQueryClient();
  return useMutation<void, Error, { priceListId: string; assignmentId: string }>({
    mutationFn: async ({ assignmentId }) => { await apiRequest("DELETE", `/api/admin/unified-pricing/assignments/${assignmentId}`); },
    onSuccess: (_d, vars) => invalidateUnifiedPricing(qc, vars.priceListId),
  });
}

// ---------------------------------------------------------------
// Task #3142 — MRR-dashboard hooks
// ---------------------------------------------------------------
export interface MrrSeriesRow {
  month: string;
  existingMrrOre: number;
  activationMrrOre: number;
  expansionMrrOre: number;
  contractionMrrOre: number;
  churnMrrOre: number;
  activeCount: number;
  netMrrOre: number;
}

export interface MrrPlanRow {
  planId: string;
  planName: string;
  activeCount: number;
  mrrOre: number;
  activationMrrOre: number;
  expansionMrrOre: number;
  contractionMrrOre: number;
  churnMrrOre: number;
  date: string;
  sparkline?: number[];
}

export interface MrrKpis {
  totalMrrOre: number;
  arrOre: number;
  growthRatePct: number;
  activeSubscribers: number;
  churnRatePct: number;
  avgMrrPerCustomerOre: number;
  estimatedLtvOre: number;
}

export interface MrrDataCompleteness {
  requestedMonths: number;
  coveredMonths: number;
  missingMonths: string[];
  isComplete: boolean;
}

export interface MrrDashboardData {
  months: number;
  from?: string;
  to?: string;
  series: MrrSeriesRow[];
  plans: MrrPlanRow[];
  kpis: MrrKpis;
  dataCompleteness?: MrrDataCompleteness;
}

export function useMrrDashboard(months = 12, planId?: string) {
  const params = new URLSearchParams({ months: String(months) });
  if (planId) params.set("planId", planId);
  return useQuery<MrrDashboardData>({
    queryKey: ["/api/admin/analytics/mrr", months, planId ?? ""],
    queryFn: () => fetchJson(`/api/admin/analytics/mrr?${params.toString()}`),
    staleTime: 5 * 60_000,
  });
}

// =====================================================================
// Task #3143 — PSP event ledger
// =====================================================================

export interface PspEventListRow {
  id: string;
  provider: string;
  eventId: string;
  eventType: string;
  customerId: string | null;
  subscriptionId: string | null;
  tenantId: string | null;
  frontId: string | null;
  processedAt: string | null;
  retryCount: number;
  linkedActionId: string | null;
  createdAt: string;
}

export interface PspEventListResponse {
  rows: PspEventListRow[];
  total: number;
}

export interface PspEventFilters {
  provider?: string;
  eventType?: string;
  processed?: boolean;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
}

function buildPspEventsUrl(filters: PspEventFilters): string {
  const params = new URLSearchParams();
  if (filters.provider) params.set("provider", filters.provider);
  if (filters.eventType) params.set("eventType", filters.eventType);
  if (filters.processed !== undefined) params.set("processed", String(filters.processed));
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  if (filters.limit !== undefined) params.set("limit", String(filters.limit));
  if (filters.offset !== undefined) params.set("offset", String(filters.offset));
  const qs = params.toString();
  return `/api/admin/webhooks/events${qs ? `?${qs}` : ""}`;
}

export function usePspWebhookEvents(filters: PspEventFilters = {}) {
  return useQuery<PspEventListResponse>({
    queryKey: ["/api/admin/webhooks/events", filters],
    queryFn: () => fetchJson<PspEventListResponse>(buildPspEventsUrl(filters)),
    staleTime: 15_000,
  });
}

export function useReplayPspEvent() {
  const qc = useQueryClient();
  return useMutation<{ ok: boolean; message: string }, Error, string>({
    mutationFn: async (id: string) => {
      const res = await apiRequest("POST", `/api/admin/webhooks/events/${id}/replay`);
      return res.json();
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["/api/admin/webhooks/events"] });
    },
  });
}

// Task #3143 — fullt event-objekt inkl. rawPayload og normalizedPayload.
export interface PspEventDetail extends PspEventListRow {
  rawPayload: Record<string, unknown>;
  normalizedPayload: Record<string, unknown>;
  dedupKey: string | null;
}

export function usePspWebhookEventDetail(id: string | null) {
  return useQuery<PspEventDetail>({
    queryKey: ["/api/admin/webhooks/events", id],
    queryFn: () => fetchJson<PspEventDetail>(`/api/admin/webhooks/events/${id}`),
    enabled: !!id,
    staleTime: 30_000,
  });
}

// Task #3147 — Plan-detail drilldown: henter MRR-serie for én enkelt plan.
export function useMrrPlanDetail(planId: string | null, months = 12) {
  const params = new URLSearchParams({ months: String(months) });
  if (planId) params.set("planId", planId);
  return useQuery<MrrDashboardData>({
    queryKey: ["/api/admin/analytics/mrr/plan-detail", planId, months],
    queryFn: () => fetchJson(`/api/admin/analytics/mrr?${params.toString()}`),
    enabled: planId !== null,
    staleTime: 5 * 60_000,
  });
}

// =====================================================================
// Task #3144 — Revenue Action Queue + Customer Revenue Profiles
// =====================================================================

export interface RevenueActionCustomer {
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string | null;
}

export interface RevenueAction {
  id: string;
  tenantId: string;
  customerId: string;
  subscriptionId: string | null;
  actionType: string;
  priority: "high" | "medium" | "low";
  suggestedAction: string | null;
  estimatedMrrAtRiskOre: number;
  expectedEffect: string | null;
  requiresApproval: boolean;
  assignedTo: string | null;
  dueAt: string | null;
  status: "open" | "approved" | "done" | "dismissed";
  outcome: string | null;
  closedAt: string | null;
  createdAt: string;
  customer: RevenueActionCustomer;
  churnProbability: number | null;
  paymentHealthScore: number | null;
  customerMrrOre: number;
  confirmedSavedMrrOre: number | null;
}

export interface RevenueActionsResponse {
  actions: RevenueAction[];
  total: number;
  status: string;
  type: string | null;
  priority: string | null;
}

export interface RevenueProfile {
  customerId: string;
  tenantId: string;
  paymentHealthScore: number;
  usageHealthScore: number;
  churnProbability: number;
  expansionPotential: number;
  totalMrrOre: number;
  ltvOre: number;
  lastPaymentStatus: string | null;
  openDunningStage: string | null;
  lastCalculatedAt: string | null;
  customer: RevenueActionCustomer;
  openActionsCount: number;
}

export interface RevenueProfilesResponse {
  profiles: RevenueProfile[];
  total: number;
}

export function useRevenueActions(
  status: string = "open",
  type?: string,
  priority?: string,
  assignedTo?: string,
  limit = 50,
  recoveryFilter?: string,
) {
  const params = new URLSearchParams({ status, limit: String(limit) });
  if (type) params.set("type", type);
  if (priority) params.set("priority", priority);
  if (assignedTo) params.set("assignedTo", assignedTo);
  if (recoveryFilter && recoveryFilter !== "all") params.set("recoveryFilter", recoveryFilter);
  return useQuery<RevenueActionsResponse>({
    queryKey: ["/api/admin/revenue/actions", status, type ?? "", priority ?? "", assignedTo ?? "", limit, recoveryFilter ?? "all"],
    queryFn: () => fetchJson<RevenueActionsResponse>(`/api/admin/revenue/actions?${params.toString()}`),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
}

export function useRevenueProfiles(
  sortBy: string = "churn_probability",
  sortDir: "asc" | "desc" = "desc",
  search?: string,
  limit = 100,
) {
  const params = new URLSearchParams({ sortBy, sortDir, limit: String(limit) });
  if (search) params.set("search", search);
  return useQuery<RevenueProfilesResponse>({
    queryKey: ["/api/admin/revenue/profiles", sortBy, sortDir, search ?? "", limit],
    queryFn: () => fetchJson<RevenueProfilesResponse>(`/api/admin/revenue/profiles?${params.toString()}`),
    staleTime: 60_000,
  });
}

export function usePatchRevenueAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      status,
      outcome,
      assignedTo,
      savedMrrOre,
    }: {
      id: string;
      status?: string;
      outcome?: string;
      assignedTo?: string | null;
      savedMrrOre?: number;
    }) => {
      const res = await apiRequest("PATCH", `/api/admin/revenue/actions/${id}`, {
        ...(status !== undefined ? { status } : {}),
        ...(outcome !== undefined ? { outcome } : {}),
        ...(assignedTo !== undefined ? { assignedTo } : {}),
        ...(savedMrrOre !== undefined ? { savedMrrOre } : {}),
      });
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0] ?? "").startsWith("/api/admin/revenue") });
    },
  });
}

export function useTriggerRevenueScoring() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/admin/revenue/score", {});
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0] ?? "").startsWith("/api/admin/revenue") });
    },
  });
}

// -----------------------------------------------------------------------
// Task #3160 — Revenue Historikk: lukkede handlinger + ROI-aggregater
// -----------------------------------------------------------------------
export interface RevenueHistorikkSummary {
  doneCount: number;
  dismissedCount: number;
  mrrRisikoHaandtertOre: number;
  mrrRisikoAvvistOre: number;
  confirmedSavedMrrOre: number;
}

export interface RevenueHistorikkWeek {
  weekStart: string;
  doneCount: number;
  dismissedCount: number;
}

export interface RevenueHistorikkAction {
  id: string;
  customerId: string;
  actionType: string;
  priority: string;
  suggestedAction: string | null;
  estimatedMrrAtRiskOre: number;
  expectedEffect: string | null;
  status: string;
  outcome: string | null;
  closedAt: string | null;
  createdAt: string;
  customer: RevenueActionCustomer;
  confirmedSavedMrrOre: number | null;
}

export interface RevenueHistorikkResponse {
  summary: RevenueHistorikkSummary;
  weeklyTrend: RevenueHistorikkWeek[];
  actions: RevenueHistorikkAction[];
  total: number;
}

export function useRevenueHistorikk(type?: string, status?: string, limit = 100) {
  const params = new URLSearchParams({ limit: String(limit) });
  if (type) params.set("type", type);
  if (status) params.set("status", status);
  return useQuery<RevenueHistorikkResponse>({
    queryKey: ["/api/admin/revenue/historikk", type ?? "", status ?? "", limit],
    queryFn: () => fetchJson<RevenueHistorikkResponse>(`/api/admin/revenue/historikk?${params.toString()}`),
    staleTime: 60_000,
  });
}

// =====================================================================
// Task #3145 — Agent Control Tower: KPIs + runs + config
// =====================================================================

export interface AgentKpi {
  agentType: "dunning_intelligence" | "cancellation_save" | "trial_conversion";
  totalRuns: number;
  successRate: number;
  savedMrrOre: number;
  failedRuns: number;
  avgLatencyMs: number | null;
  avgCostUsd: number | null;
  promptVersion: string;
  enabled: boolean;
  lastRunAt: string | null;
}

export interface AgentRun {
  id: string;
  tenantId: string;
  agentType: string;
  triggeredBy: string | null;
  input: Record<string, unknown>;
  output: Record<string, unknown>;
  modelUsed: string | null;
  promptVersion: string | null;
  approvalRequired: boolean;
  approvedBy: string | null;
  approvedAt: string | null;
  outcome: "pending" | "success" | "rejected" | "no_action" | "error";
  outcomeNote: string | null;
  savedMrrOre: number;
  latencyMs: number | null;
  costUsd: number | null;
  revenueActionId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AgentRunsResponse {
  runs: AgentRun[];
  total: number;
}

export function useAgentKpis() {
  return useQuery<AgentKpi[]>({
    queryKey: ["/api/admin/revenue/agents/kpis"],
    queryFn: () => fetchJson<AgentKpi[]>("/api/admin/revenue/agents/kpis"),
    staleTime: 60_000,
    refetchInterval: 120_000,
  });
}

export interface AgentKpiWeekPoint {
  weekStart: string;
  successRate: number;
  savedMrrOre: number;
  totalRuns: number;
}

export type AgentKpiTrend = Record<string, AgentKpiWeekPoint[]>;

export function useAgentKpiTrend(weeks = 8) {
  return useQuery<AgentKpiTrend>({
    queryKey: ["/api/admin/revenue/agents/kpis/trend", weeks],
    queryFn: () => fetchJson<AgentKpiTrend>(`/api/admin/revenue/agents/kpis/trend?weeks=${weeks}`),
    staleTime: 120_000,
    refetchInterval: 300_000,
  });
}

export function useAgentRuns(opts: {
  agentType?: string;
  outcome?: string;
  limit?: number;
  offset?: number;
} = {}) {
  const params = new URLSearchParams();
  if (opts.agentType) params.set("agentType", opts.agentType);
  if (opts.outcome) params.set("outcome", opts.outcome);
  if (opts.limit) params.set("limit", String(opts.limit));
  if (opts.offset) params.set("offset", String(opts.offset));
  const qs = params.toString();
  return useQuery<AgentRunsResponse>({
    queryKey: ["/api/admin/revenue/agents/runs", opts.agentType ?? "", opts.outcome ?? "", opts.limit ?? 50, opts.offset ?? 0],
    queryFn: () => fetchJson<AgentRunsResponse>(`/api/admin/revenue/agents/runs${qs ? "?" + qs : ""}`),
    staleTime: 30_000,
  });
}

export function usePatchAgentConfig() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      agentType,
      enabled,
      approvalThreshold,
    }: {
      agentType: string;
      enabled?: boolean;
      approvalThreshold?: string;
    }) => {
      const res = await apiRequest("PATCH", `/api/admin/revenue/agents/${agentType}/config`, {
        ...(enabled !== undefined ? { enabled } : {}),
        ...(approvalThreshold !== undefined ? { approvalThreshold } : {}),
      });
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0] ?? "").startsWith("/api/admin/revenue/agents") });
    },
  });
}

export function useTriggerAgentEval() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/admin/revenue/agents/eval", {});
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0] ?? "").startsWith("/api/admin/revenue/agents") });
    },
  });
}

// Task #3205 — Innstillinger for godkjennings-varslings-kanaler
export interface AgentNotifySettings {
  channels: "email" | "sms" | "both";
  adminPhone: string;
}

export function useAgentNotifySettings() {
  return useQuery<AgentNotifySettings>({
    queryKey: ["/api/admin/revenue/agents/notify-settings"],
    queryFn: () => fetchJson<AgentNotifySettings>("/api/admin/revenue/agents/notify-settings"),
    staleTime: 60_000,
  });
}

export function usePatchAgentNotifySettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: Partial<AgentNotifySettings>) => {
      const res = await apiRequest("PATCH", "/api/admin/revenue/agents/notify-settings", body);
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/revenue/agents/notify-settings"] });
    },
  });
}

// Task #3183 — Superadmin-knapp for MRR-utfall-backfill i Agent Control Tower
export interface BackfillOutcomesResult {
  ok: boolean;
  doneCount: number;
  dismissedCount: number;
}

export function useBackfillAgentOutcomes() {
  const qc = useQueryClient();
  return useMutation<BackfillOutcomesResult, Error, void>({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/admin/revenue/agents/backfill-outcomes", {});
      return res.json() as Promise<BackfillOutcomesResult>;
    },
    onSuccess: () => {
      qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0] ?? "").startsWith("/api/admin/revenue/agents") });
    },
  });
}

// =====================================================================
// Task #3146 — MRR backfill
// Task #3154 — Fremgangs-indikator under backfill (SSE-streaming)
// =====================================================================

export interface MrrBackfillResult {
  months: number;
  snapshotsWritten: number;
  snapshotsFailed: number;
  results: Array<{ date: string; planCount: number }>;
  errors: Array<{ date: string; error: string }>;
}

export interface MrrBackfillProgress {
  done: number;
  total: number;
}

export function useMrrBackfill() {
  const qc = useQueryClient();
  const [isPending, setIsPending] = React.useState(false);
  const [progress, setProgress] = React.useState<MrrBackfillProgress | null>(null);

  const mutateAsync = React.useCallback(async ({ months = 12 }: { months?: number } = {}): Promise<MrrBackfillResult> => {
    setIsPending(true);
    setProgress(null);
    try {
      const res = await fetch(`/api/admin/analytics/mrr/backfill?months=${months}`, {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) {
        const text = await res.text().catch(() => String(res.status));
        throw new Error(text || `Backfill feilet (${res.status})`);
      }
      const reader = res.body!.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let result: MrrBackfillResult | null = null;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          const payload = JSON.parse(line.slice(6));
          if (payload.type === "progress") {
            setProgress({ done: payload.done, total: payload.total });
          } else if (payload.type === "done") {
            result = payload as MrrBackfillResult;
          }
        }
      }

      qc.invalidateQueries({ queryKey: ["/api/admin/analytics/mrr"] });
      return result!;
    } finally {
      setIsPending(false);
    }
  }, [qc]);

  return { mutateAsync, isPending, progress };
}

export function useApproveAgentRun() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      runId,
      action,
      outcomeNote,
    }: {
      runId: string;
      action: "approve" | "reject";
      outcomeNote?: string;
    }) => {
      const res = await apiRequest("PATCH", `/api/admin/revenue/agents/${runId}/approve`, {
        action,
        ...(outcomeNote ? { outcomeNote } : {}),
      });
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0] ?? "").startsWith("/api/admin/revenue/agents") });
    },
  });
}

// Task #3164 — Survey-varsel mottakere (system_settings).
export function useCancellationSurveyNotifyRecipients() {
  return useQuery<{ recipients: string[]; fallbackActive: boolean }>({
    queryKey: ["/api/admin/subscriptions/cancellation-survey-notify-recipients"],
    queryFn: () => fetchJson("/api/admin/subscriptions/cancellation-survey-notify-recipients"),
  });
}

export function useUpdateCancellationSurveyNotifyRecipients() {
  const qc = useQueryClient();
  return useMutation<{ recipients: string[] }, Error, string[]>({
    mutationFn: async (recipients) => {
      const res = await apiRequest("PUT", "/api/admin/subscriptions/cancellation-survey-notify-recipients", { recipients });
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/subscriptions/cancellation-survey-notify-recipients"] });
    },
  });
}
