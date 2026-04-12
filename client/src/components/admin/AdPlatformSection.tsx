import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import { apiRequest } from "@/lib/admin-utils";
import {
  Loader2,
  RefreshCw,
  AlertCircle,
  CheckCircle,
  Clock,
  ExternalLink,
  Zap,
  Search,
  TrendingUp,
  TrendingDown,
  ArrowUpRight,
  ArrowDownRight,
  Sparkles,
  Link2,
  Unlink,
  Eye,
  ChevronDown,
  ChevronRight,
  AlertTriangle,
  DollarSign,
  Target,
  Activity,
  Monitor,
  Server,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { format } from "date-fns";
import { nb } from "date-fns/locale";

interface SyncConnection {
  id: string;
  platform: string;
  status: string;
  accountId: string | null;
  accountName: string | null;
  lastSyncAt: string | null;
  lastSuccessfulSync: string | null;
  consecutiveErrors: number;
  syncError: string | null;
  syncFrequency: string | null;
}

interface SyncStatus {
  connections: SyncConnection[];
  nextSync: string;
  syncSchedule: string;
}

interface SearchTerm {
  id: string;
  searchTerm: string;
  campaignId: string | null;
  matchType: string | null;
  impressions: number;
  clicks: number;
  conversions: number;
  spend: number;
  ctr: string;
  conversionRate: string;
  date: string;
  isWasted: boolean;
  isOpportunity: boolean;
}

interface AdPerformance {
  id: string;
  platform: string;
  campaignId: string | null;
  campaignName: string | null;
  adId: string;
  adName: string | null;
  headline: string | null;
  description: string | null;
  primaryText: string | null;
  imageUrl: string | null;
  impressions: number;
  clicks: number;
  conversions: number;
  spend: number;
  ctr: string;
  cpc: number;
  cpa: number;
  roas: string;
  date: string;
}

interface OptimizationReport {
  summary: string;
  winnerPatterns: string[];
  loserPatterns: string[];
  suggestions: Array<{ headline: string; primaryText: string; reasoning: string }>;
  actionItems: string[];
}

interface ConversionStats {
  stats: {
    last7d: { fired: number; pending: number; fraudBlocked: number; cancelled: number };
    last30d: { fired: number; pending: number; fraudBlocked: number; cancelled: number };
  };
  qualityScore: { last7d: number; last30d: number };
  config: {
    googleAdsConnected: boolean;
    googleTagId: string;
    googleAdsId: string;
    conversionLabel: string;
    enhancedConversions: boolean;
  };
}

export function ConversionTrackingSection() {
  const { data, isLoading } = useQuery<ConversionStats>({
    queryKey: ["/api/marketing/conversion-stats"],
    refetchInterval: 60000,
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-8">
        <Loader2 className="w-5 h-5 animate-spin text-stone-400" />
      </div>
    );
  }

  const stats = data?.stats;
  const config = data?.config;
  const quality = data?.qualityScore;

  return (
    <div className="space-y-4" data-testid="conversion-tracking-section">
      <h3 className="text-sm font-semibold text-stone-900">Konverteringssporing</h3>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-px bg-stone-200 border border-stone-200">
        <div className="bg-white p-3">
          <p className="text-[10px] uppercase tracking-wider text-stone-500">Google Tag</p>
          <div className="flex items-center gap-1 mt-1">
            {config?.googleTagId ? (
              <CheckCircle className="w-3 h-3 text-green-600" />
            ) : (
              <AlertCircle className="w-3 h-3 text-stone-400" />
            )}
            <span className="text-xs font-medium text-stone-900">{config?.googleTagId || "Ikke satt"}</span>
          </div>
        </div>
        <div className="bg-white p-3">
          <p className="text-[10px] uppercase tracking-wider text-stone-500">Google Ads</p>
          <div className="flex items-center gap-1 mt-1">
            {config?.googleAdsConnected ? (
              <CheckCircle className="w-3 h-3 text-green-600" />
            ) : (
              <AlertCircle className="w-3 h-3 text-amber-500" />
            )}
            <span className="text-xs font-medium text-stone-900">{config?.googleAdsId || "Ikke konfigurert"}</span>
          </div>
        </div>
        <div className="bg-white p-3">
          <p className="text-[10px] uppercase tracking-wider text-stone-500">Enhanced Conv.</p>
          <div className="flex items-center gap-1 mt-1">
            <CheckCircle className="w-3 h-3 text-green-600" />
            <span className="text-xs font-medium text-stone-900">Aktiv (server-side)</span>
          </div>
        </div>
        <div className="bg-white p-3">
          <p className="text-[10px] uppercase tracking-wider text-stone-500">Conv. Label</p>
          <div className="flex items-center gap-1 mt-1">
            {config?.conversionLabel === '(konfigurert)' ? (
              <CheckCircle className="w-3 h-3 text-green-600" />
            ) : (
              <AlertTriangle className="w-3 h-3 text-amber-500" />
            )}
            <span className="text-xs font-medium text-stone-900">{config?.conversionLabel || "Ikke satt"}</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="border border-stone-200 p-4 bg-white">
          <p className="text-xs font-semibold text-stone-700 mb-3">Siste 7 dager</p>
          <div className="space-y-2">
            <div className="flex justify-between items-center">
              <span className="text-xs text-stone-500">Sendt til Google/Meta</span>
              <span className="text-sm font-semibold text-green-700" data-testid="text-conversions-fired-7d">{stats?.last7d.fired || 0}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-xs text-stone-500">Blokkert (svindel)</span>
              <span className="text-sm font-semibold text-red-600" data-testid="text-conversions-blocked-7d">{stats?.last7d.fraudBlocked || 0}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-xs text-stone-500">Venter</span>
              <span className="text-sm font-medium text-amber-600" data-testid="text-conversions-pending-7d">{stats?.last7d.pending || 0}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-xs text-stone-500">Kansellert</span>
              <span className="text-sm font-medium text-stone-400" data-testid="text-conversions-cancelled-7d">{stats?.last7d.cancelled || 0}</span>
            </div>
            <div className="pt-2 border-t border-stone-100 flex justify-between items-center">
              <span className="text-xs font-medium text-stone-700">Kvalitet</span>
              <span className={`text-sm font-bold ${(quality?.last7d ?? 100) >= 80 ? 'text-green-700' : (quality?.last7d ?? 100) >= 50 ? 'text-amber-600' : 'text-red-600'}`} data-testid="text-quality-7d">
                {quality?.last7d ?? 100}%
              </span>
            </div>
          </div>
        </div>

        <div className="border border-stone-200 p-4 bg-white">
          <p className="text-xs font-semibold text-stone-700 mb-3">Siste 30 dager</p>
          <div className="space-y-2">
            <div className="flex justify-between items-center">
              <span className="text-xs text-stone-500">Sendt til Google/Meta</span>
              <span className="text-sm font-semibold text-green-700" data-testid="text-conversions-fired-30d">{stats?.last30d.fired || 0}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-xs text-stone-500">Blokkert (svindel)</span>
              <span className="text-sm font-semibold text-red-600" data-testid="text-conversions-blocked-30d">{stats?.last30d.fraudBlocked || 0}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-xs text-stone-500">Venter</span>
              <span className="text-sm font-medium text-amber-600" data-testid="text-conversions-pending-30d">{stats?.last30d.pending || 0}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-xs text-stone-500">Kansellert</span>
              <span className="text-sm font-medium text-stone-400" data-testid="text-conversions-cancelled-30d">{stats?.last30d.cancelled || 0}</span>
            </div>
            <div className="pt-2 border-t border-stone-100 flex justify-between items-center">
              <span className="text-xs font-medium text-stone-700">Kvalitet</span>
              <span className={`text-sm font-bold ${(quality?.last30d ?? 100) >= 80 ? 'text-green-700' : (quality?.last30d ?? 100) >= 50 ? 'text-amber-600' : 'text-red-600'}`} data-testid="text-quality-30d">
                {quality?.last30d ?? 100}%
              </span>
            </div>
          </div>
        </div>
      </div>

      <div className="p-3 bg-stone-50 border border-stone-200">
        <p className="text-xs text-stone-600">
          <strong>Slik fungerer det:</strong> Konverteringer sendes til Google Ads og Meta først etter at ordren er bekreftet i WooCommerce (processing/completed). 
          Ordrer som flagges av svindelsystemet blokkeres automatisk fra å sende konverteringssignaler, 
          slik at annonseplattformene kun optimerer mot ekte kunder.
        </p>
      </div>
    </div>
  );
}

interface GoogleAdsAccount {
  customerId: string;
  descriptiveName: string;
  currencyCode: string;
  timeZone: string;
  isManager: boolean;
}

interface GoogleAdsConfigStatus {
  config: { hasClientId: boolean; hasClientSecret: boolean; hasDeveloperToken: boolean; allSet: boolean };
  connection: { status: string; accountId: string | null; accountName: string | null; hasRefreshToken: boolean; lastSyncAt: string | null; lastSuccessfulSync: string | null; consecutiveErrors: number; syncError: string | null } | null;
  steps: { oauthCredentials: boolean; developerToken: boolean; oauthCompleted: boolean; accountSelected: boolean; fullyConnected: boolean };
}

export function PlatformConnectionsSection() {
  const queryClient = useQueryClient();
  const [metaToken, setMetaToken] = useState("");
  const [metaAccountId, setMetaAccountId] = useState("");
  const [showAccountSelector, setShowAccountSelector] = useState(false);
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);

  const urlParams = new URLSearchParams(window.location.search);
  const shouldShowAccountSelector = urlParams.get("google_ads_select_account") === "1";

  const { data: syncStatus, isLoading } = useQuery<SyncStatus>({
    queryKey: ["/api/marketing/sync-status"],
    refetchInterval: 30000,
  });

  const { data: configStatus } = useQuery<GoogleAdsConfigStatus>({
    queryKey: ["/api/marketing/google-ads/config-status"],
    refetchInterval: 60000,
  });

  const googleConn = syncStatus?.connections.find((c: any) => c.platform === "google");

  const { data: accountsData, isLoading: accountsLoading, error: accountsError } = useQuery<{ accounts: GoogleAdsAccount[]; currentAccountId: string | null }>({
    queryKey: ["/api/auth/google-ads/accounts"],
    enabled: showAccountSelector || shouldShowAccountSelector || (googleConn?.status === "pending_account"),
    retry: 1,
  });

  useEffect(() => {
    if (shouldShowAccountSelector) {
      setShowAccountSelector(true);
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete("google_ads_select_account");
        window.history.replaceState({}, "", url.pathname + url.search);
      } catch {
        window.history.replaceState({}, "", window.location.pathname);
      }
    }
  }, []);

  const syncNow = useMutation({
    mutationFn: () => apiRequest("/api/marketing/sync-now", { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/marketing/sync-status"] });
      queryClient.invalidateQueries({ queryKey: ["/api/marketing/ad-performance"] });
      queryClient.invalidateQueries({ queryKey: ["/api/marketing/search-terms"] });
    },
  });

  const connectMeta = useMutation({
    mutationFn: () => apiRequest("/api/marketing/connect/meta", {
      method: "POST",
      body: JSON.stringify({ accessToken: metaToken, accountId: metaAccountId }),
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/marketing/sync-status"] });
      setMetaToken("");
      setMetaAccountId("");
    },
  });

  const connectGoogle = useMutation({
    mutationFn: async () => {
      const data = await apiRequest<{ authUrl?: string; error?: string }>("/api/auth/google-ads/authorize");
      if (data.authUrl) {
        window.location.href = data.authUrl;
      } else if (data.error) {
        throw new Error(data.error);
      }
    },
  });

  const selectAccount = useMutation({
    mutationFn: async ({ customerId, accountName }: { customerId: string; accountName: string }) => {
      return apiRequest<{ success: boolean }>("/api/auth/google-ads/select-account", {
        method: "POST",
        body: JSON.stringify({ customerId, accountName }),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/marketing/sync-status"] });
      queryClient.invalidateQueries({ queryKey: ["/api/marketing/google-ads/config-status"] });
      setShowAccountSelector(false);
      setSelectedAccountId(null);
    },
  });

  const disconnect = useMutation({
    mutationFn: (platform: string) => apiRequest(`/api/marketing/disconnect/${platform}`, { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/marketing/sync-status"] });
      queryClient.invalidateQueries({ queryKey: ["/api/marketing/google-ads/config-status"] });
    },
  });

  const metaConn = syncStatus?.connections.find((c: any) => c.platform === "meta");
  const isGooglePendingAccount = googleConn?.status === "pending_account";
  const isGoogleConnected = googleConn?.status === "connected";
  const missingDevToken = configStatus && !configStatus.config.hasDeveloperToken;

  return (
    <div className="space-y-4" data-testid="platform-connections-section">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-stone-900">Plattformtilkoblinger</h3>
        <div className="flex items-center gap-2 text-xs text-stone-500">
          <Clock className="w-3 h-3" />
          <span>Neste sync: {syncStatus?.nextSync || "---"}</span>
        </div>
      </div>

      {missingDevToken && (
        <div className="p-3 rounded-lg border border-amber-200 bg-amber-50" data-testid="developer-token-guide">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 mt-0.5 flex-shrink-0" />
            <div>
              <p className="text-xs font-semibold text-amber-800">Developer Token mangler</p>
              <p className="text-xs text-amber-700 mt-1">
                Google Ads API krever en Developer Token fra din MCC-konto. Slik henter du den:
              </p>
              <ol className="text-xs text-amber-700 mt-1 list-decimal list-inside space-y-0.5">
                <li>Logg inn på <a href="https://ads.google.com" target="_blank" rel="noopener noreferrer" className="underline">Google Ads</a> med MCC-kontoen</li>
                <li>Klikk Verktoy og innstillinger &gt; API-senter</li>
                <li>Kopier Developer Token (Test eller Production)</li>
                <li>Legg den til som hemmelighet: <code className="bg-amber-100 px-1 rounded">GOOGLE_ADS_DEVELOPER_TOKEN</code></li>
              </ol>
            </div>
          </div>
        </div>
      )}

      {(showAccountSelector || isGooglePendingAccount) && (
        <div className="p-4 rounded-lg border border-blue-200 bg-blue-50" data-testid="account-selector">
          <div className="flex items-center gap-2 mb-3">
            <Target className="w-4 h-4 text-blue-600" />
            <p className="text-sm font-semibold text-blue-900">Velg Google Ads-konto</p>
          </div>
          <p className="text-xs text-blue-700 mb-3">
            OAuth er fullfort. Velg hvilken Google Ads-konto du vil synkronisere data fra:
          </p>

          {accountsLoading ? (
            <div className="flex items-center gap-2 py-4 justify-center">
              <Loader2 className="w-4 h-4 animate-spin text-blue-500" />
              <span className="text-xs text-blue-600">Henter kontoer...</span>
            </div>
          ) : accountsError ? (
            <div className="p-3 rounded bg-red-50 border border-red-200">
              <p className="text-xs text-red-700 font-medium">Kunne ikke hente kontoer</p>
              <p className="text-xs text-red-600 mt-1">{accountsError instanceof Error ? accountsError.message : "Ukjent feil. Sjekk at Developer Token er satt korrekt."}</p>
              <Button
                size="sm"
                variant="outline"
                onClick={() => queryClient.invalidateQueries({ queryKey: ["/api/auth/google-ads/accounts"] })}
                className="text-xs mt-2"
                data-testid="button-retry-accounts"
              >
                <RefreshCw className="w-3 h-3 mr-1" /> Prov igjen
              </Button>
            </div>
          ) : accountsData?.accounts && accountsData.accounts.length > 0 ? (
            <div className="space-y-2">
              {accountsData.accounts.map(account => (
                <label
                  key={account.customerId}
                  className={`flex items-center gap-3 p-3 rounded border cursor-pointer transition-colors ${
                    selectedAccountId === account.customerId
                      ? "border-blue-400 bg-blue-100"
                      : "border-blue-200 bg-white hover:border-blue-300"
                  }`}
                  data-testid={`account-option-${account.customerId}`}
                >
                  <input
                    type="radio"
                    name="google-ads-account"
                    value={account.customerId}
                    checked={selectedAccountId === account.customerId}
                    onChange={() => setSelectedAccountId(account.customerId)}
                    className="accent-blue-600"
                  />
                  <div className="flex-1">
                    <p className="text-sm font-medium text-stone-900">
                      {account.descriptiveName}
                      {account.isManager && <span className="ml-1 text-xs text-blue-600">(MCC)</span>}
                    </p>
                    <p className="text-xs text-stone-500">
                      ID: {account.customerId} &middot; {account.currencyCode} &middot; {account.timeZone}
                    </p>
                  </div>
                </label>
              ))}
              {selectAccount.isError && (
                <div className="p-2 rounded bg-red-50 border border-red-200 mt-2">
                  <p className="text-xs text-red-700">{selectAccount.error instanceof Error ? selectAccount.error.message : "Kunne ikke velge konto"}</p>
                </div>
              )}
              <div className="flex gap-2 mt-3">
                <Button
                  size="sm"
                  onClick={() => {
                    const account = accountsData.accounts.find(a => a.customerId === selectedAccountId);
                    if (account) {
                      selectAccount.mutate({ customerId: account.customerId, accountName: account.descriptiveName });
                    }
                  }}
                  disabled={!selectedAccountId || selectAccount.isPending}
                  className="text-xs bg-blue-600 hover:bg-blue-700 text-white"
                  data-testid="button-select-account"
                >
                  {selectAccount.isPending ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <CheckCircle className="w-3 h-3 mr-1" />}
                  Velg konto
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setShowAccountSelector(false)}
                  className="text-xs"
                  data-testid="button-cancel-account-select"
                >
                  Avbryt
                </Button>
              </div>
            </div>
          ) : (
            <div className="text-center py-4">
              <p className="text-xs text-blue-700">Ingen kontoer funnet. Sjekk at Developer Token er satt og at kontoen har API-tilgang.</p>
              <Button
                size="sm"
                variant="outline"
                onClick={() => queryClient.invalidateQueries({ queryKey: ["/api/auth/google-ads/accounts"] })}
                className="text-xs mt-2"
                data-testid="button-retry-accounts"
              >
                <RefreshCw className="w-3 h-3 mr-1" /> Prov igjen
              </Button>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-lg border border-stone-200 p-4 bg-white" data-testid="connection-google">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-full bg-blue-50 flex items-center justify-center">
                <span className="text-sm font-bold text-blue-600">G</span>
              </div>
              <div>
                <p className="font-medium text-sm text-stone-900">Google Ads</p>
                <p className="text-xs text-stone-500">
                  {isGoogleConnected && googleConn?.accountId
                    ? (googleConn.accountName || googleConn.accountId)
                    : isGooglePendingAccount
                    ? "Velg konto..."
                    : "Ikke tilkoblet"}
                </p>
              </div>
            </div>
            {isGoogleConnected ? (
              <span className="flex items-center gap-1 text-xs font-medium text-green-600">
                <CheckCircle className="w-3 h-3" /> Tilkoblet
              </span>
            ) : isGooglePendingAccount ? (
              <span className="flex items-center gap-1 text-xs font-medium text-amber-600">
                <Clock className="w-3 h-3" /> Venter på konto
              </span>
            ) : (
              <span className="flex items-center gap-1 text-xs font-medium text-stone-400">
                <AlertCircle className="w-3 h-3" /> Frakoblet
              </span>
            )}
          </div>

          {googleConn?.syncError && (
            <div className="mb-3 p-2 rounded bg-red-50 border border-red-100">
              <p className="text-xs text-red-600">{googleConn.syncError}</p>
              <p className="text-xs text-red-400 mt-1">Feil #{googleConn.consecutiveErrors}</p>
            </div>
          )}

          {googleConn?.lastSuccessfulSync && (
            <p className="text-xs text-stone-500 mb-3">
              Siste sync: {format(new Date(googleConn.lastSuccessfulSync), "d. MMM HH:mm", { locale: nb })}
            </p>
          )}

          <div className="flex gap-2 flex-wrap">
            {isGoogleConnected ? (
              <>
                <Button size="sm" variant="outline" onClick={() => disconnect.mutate("google")} className="text-xs" data-testid="button-disconnect-google">
                  <Unlink className="w-3 h-3 mr-1" /> Koble fra
                </Button>
                <Button size="sm" variant="outline" onClick={() => setShowAccountSelector(true)} className="text-xs" data-testid="button-change-account">
                  <Target className="w-3 h-3 mr-1" /> Bytt konto
                </Button>
              </>
            ) : isGooglePendingAccount ? (
              <Button size="sm" onClick={() => setShowAccountSelector(true)} className="text-xs bg-blue-600 hover:bg-blue-700 text-white" data-testid="button-select-google-account">
                <Target className="w-3 h-3 mr-1" /> Velg konto
              </Button>
            ) : (
              <Button size="sm" onClick={() => connectGoogle.mutate()} disabled={connectGoogle.isPending} className="text-xs bg-blue-600 hover:bg-blue-700 text-white" data-testid="button-connect-google">
                {connectGoogle.isPending ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Link2 className="w-3 h-3 mr-1" />}
                Koble Google Ads
              </Button>
            )}
          </div>
        </div>

        <div className="rounded-lg border border-stone-200 p-4 bg-white" data-testid="connection-meta">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-full bg-indigo-50 flex items-center justify-center">
                <span className="text-sm font-bold text-indigo-600">M</span>
              </div>
              <div>
                <p className="font-medium text-sm text-stone-900">Meta Ads</p>
                <p className="text-xs text-stone-500">{metaConn?.accountId || "Ikke tilkoblet"}</p>
              </div>
            </div>
            {metaConn?.status === "connected" ? (
              <span className="flex items-center gap-1 text-xs font-medium text-green-600">
                <CheckCircle className="w-3 h-3" /> Tilkoblet
              </span>
            ) : (
              <span className="flex items-center gap-1 text-xs font-medium text-stone-400">
                <AlertCircle className="w-3 h-3" /> Frakoblet
              </span>
            )}
          </div>

          {metaConn?.syncError && (
            <div className="mb-3 p-2 rounded bg-red-50 border border-red-100">
              <p className="text-xs text-red-600">{metaConn.syncError}</p>
              <p className="text-xs text-red-400 mt-1">Feil #{metaConn.consecutiveErrors}</p>
            </div>
          )}

          {metaConn?.lastSuccessfulSync && (
            <p className="text-xs text-stone-500 mb-3">
              Siste sync: {format(new Date(metaConn.lastSuccessfulSync), "d. MMM HH:mm", { locale: nb })}
            </p>
          )}

          {metaConn?.status === "connected" ? (
            <Button size="sm" variant="outline" onClick={() => disconnect.mutate("meta")} className="text-xs" data-testid="button-disconnect-meta">
              <Unlink className="w-3 h-3 mr-1" /> Koble fra
            </Button>
          ) : (
            <div className="space-y-2">
              <input
                type="text"
                placeholder="Access Token"
                value={metaToken}
                onChange={e => setMetaToken(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-stone-200 rounded-md bg-white"
                data-testid="input-meta-token"
              />
              <input
                type="text"
                placeholder="Account ID (act_XXXXXXXX)"
                value={metaAccountId}
                onChange={e => setMetaAccountId(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-stone-200 rounded-md bg-white"
                data-testid="input-meta-account-id"
              />
              <Button
                size="sm"
                onClick={() => connectMeta.mutate()}
                disabled={connectMeta.isPending || !metaToken || !metaAccountId}
                className="text-xs bg-indigo-600 hover:bg-indigo-700 text-white w-full"
                data-testid="button-connect-meta"
              >
                {connectMeta.isPending ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Link2 className="w-3 h-3 mr-1" />}
                Koble til
              </Button>
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between pt-2 border-t border-stone-100">
        <p className="text-xs text-stone-500">
          Synkroniseringsplan: {syncStatus?.syncSchedule || "07:00, 12:00, 19:00 norsk tid"}
        </p>
        <Button
          size="sm"
          variant="outline"
          onClick={() => syncNow.mutate()}
          disabled={syncNow.isPending}
          className="text-xs"
          data-testid="button-sync-now"
        >
          {syncNow.isPending ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <RefreshCw className="w-3 h-3 mr-1" />}
          Synkroniser nå
        </Button>
      </div>
    </div>
  );
}

export function SearchTermsSection() {
  const [sortBy, setSortBy] = useState<"spend" | "conversions">("spend");
  const [filter, setFilter] = useState<"all" | "wasted" | "opportunity">("all");

  const { data: terms = [], isLoading } = useQuery<SearchTerm[]>({
    queryKey: ["/api/marketing/search-terms", { days: 30 }],
  });

  const sorted = [...terms].sort((a, b) =>
    sortBy === "spend" ? b.spend - a.spend : b.conversions - a.conversions
  );

  const filtered = sorted.filter(t => {
    if (filter === "wasted") return t.isWasted;
    if (filter === "opportunity") return t.isOpportunity;
    return true;
  });

  const wastedCount = terms.filter(t => t.isWasted).length;
  const wastedSpend = terms.filter(t => t.isWasted).reduce((s, t) => s + t.spend, 0);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-8">
        <Loader2 className="w-5 h-5 animate-spin text-stone-400" />
      </div>
    );
  }

  return (
    <div className="space-y-4" data-testid="search-terms-section">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-stone-900">Søkeordrapport (Google Ads)</h3>
        <span className="text-xs text-stone-500">{terms.length} søkeord siste 30 dager</span>
      </div>

      {wastedCount > 0 && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-100 flex items-start gap-2" data-testid="alert-wasted-keywords">
          <AlertTriangle className="w-4 h-4 text-red-500 mt-0.5 flex-shrink-0" />
          <div>
            <p className="text-sm font-medium text-red-700">
              {wastedCount} bortkastede søkeord ({wastedSpend.toLocaleString("nb-NO")} kr)
            </p>
            <p className="text-xs text-red-500 mt-0.5">
              Søkeord med &gt;500 kr spend og 0 konverteringer. Vurder å legge dem til som negative søkeord.
            </p>
          </div>
        </div>
      )}

      <div className="flex gap-2 flex-wrap">
        <button
          onClick={() => setFilter("all")}
          className={`px-3 py-1 text-xs rounded-full border transition-colors ${filter === "all" ? "bg-stone-900 text-white border-stone-900" : "bg-white text-stone-600 border-stone-200 hover:border-stone-300"}`}
          data-testid="filter-all-terms"
        >
          Alle ({terms.length})
        </button>
        <button
          onClick={() => setFilter("wasted")}
          className={`px-3 py-1 text-xs rounded-full border transition-colors ${filter === "wasted" ? "bg-red-600 text-white border-red-600" : "bg-white text-red-600 border-red-200 hover:border-red-300"}`}
          data-testid="filter-wasted-terms"
        >
          Bortkastede ({wastedCount})
        </button>
        <button
          onClick={() => setFilter("opportunity")}
          className={`px-3 py-1 text-xs rounded-full border transition-colors ${filter === "opportunity" ? "bg-green-600 text-white border-green-600" : "bg-white text-green-600 border-green-200 hover:border-green-300"}`}
          data-testid="filter-opportunity-terms"
        >
          Muligheter ({terms.filter(t => t.isOpportunity).length})
        </button>
        <div className="ml-auto flex gap-1">
          <button
            onClick={() => setSortBy("spend")}
            className={`px-2 py-1 text-xs rounded border ${sortBy === "spend" ? "bg-stone-100 border-stone-300" : "bg-white border-stone-200"}`}
            data-testid="sort-spend"
          >
            <DollarSign className="w-3 h-3 inline" /> Spend
          </button>
          <button
            onClick={() => setSortBy("conversions")}
            className={`px-2 py-1 text-xs rounded border ${sortBy === "conversions" ? "bg-stone-100 border-stone-300" : "bg-white border-stone-200"}`}
            data-testid="sort-conversions"
          >
            <Target className="w-3 h-3 inline" /> Konv.
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="text-center py-6">
          <Search className="w-8 h-8 mx-auto text-stone-300 mb-2" />
          <p className="text-sm text-stone-500">
            {terms.length === 0
              ? "Ingen søkeorddata ennå. Koble til Google Ads og vent på sync."
              : "Ingen søkeord matcher filteret."}
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-stone-200">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-stone-50 border-b border-stone-200">
                <th className="text-left px-3 py-2 font-medium text-stone-600">Søkeord</th>
                <th className="text-right px-3 py-2 font-medium text-stone-600">Visninger</th>
                <th className="text-right px-3 py-2 font-medium text-stone-600">Klikk</th>
                <th className="text-right px-3 py-2 font-medium text-stone-600">CTR</th>
                <th className="text-right px-3 py-2 font-medium text-stone-600">Konv.</th>
                <th className="text-right px-3 py-2 font-medium text-stone-600">Kostnad</th>
                <th className="text-center px-3 py-2 font-medium text-stone-600">Type</th>
              </tr>
            </thead>
            <tbody>
              {filtered.slice(0, 50).map((t, i) => (
                <tr
                  key={t.id || i}
                  className={`border-b border-stone-100 hover:bg-stone-50 transition-colors ${
                    t.isWasted ? "bg-red-50/50" : t.isOpportunity ? "bg-green-50/50" : ""
                  }`}
                  data-testid={`row-search-term-${i}`}
                >
                  <td className="px-3 py-2 font-medium text-stone-900 max-w-[200px] truncate">
                    {t.searchTerm}
                    {t.isWasted && <span className="ml-1 text-red-500 text-[10px]">BORTKASTET</span>}
                    {t.isOpportunity && <span className="ml-1 text-green-500 text-[10px]">MULIGHET</span>}
                  </td>
                  <td className="px-3 py-2 text-right text-stone-600">{(t.impressions || 0).toLocaleString("nb-NO")}</td>
                  <td className="px-3 py-2 text-right text-stone-600">{(t.clicks || 0).toLocaleString("nb-NO")}</td>
                  <td className="px-3 py-2 text-right text-stone-600">{(parseFloat(t.ctr) * 100).toFixed(1)}%</td>
                  <td className={`px-3 py-2 text-right font-medium ${t.conversions > 0 ? "text-green-600" : "text-stone-400"}`}>
                    {t.conversions}
                  </td>
                  <td className="px-3 py-2 text-right text-stone-600">{(t.spend || 0).toLocaleString("nb-NO")} kr</td>
                  <td className="px-3 py-2 text-center">
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-stone-100 text-stone-600">
                      {t.matchType || "—"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function AdPerformanceSection() {
  const queryClient = useQueryClient();
  const [showAiReport, setShowAiReport] = useState(false);
  const [expandedAd, setExpandedAd] = useState<string | null>(null);

  const { data: perfData, isLoading } = useQuery<{ ads: AdPerformance[]; top3: AdPerformance[]; bottom3: AdPerformance[] }>({
    queryKey: ["/api/marketing/ad-performance", { days: 30 }],
  });

  const aiOptimize = useMutation({
    mutationFn: () => apiRequest("/api/marketing/ai-optimize", { method: "POST", body: JSON.stringify({ days: 30 }) }),
    onSuccess: () => setShowAiReport(true),
  });

  const { data: reports = [] } = useQuery<Array<{ id: string; reportJson: OptimizationReport; createdAt: string }>>({
    queryKey: ["/api/marketing/optimization-reports"],
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-8">
        <Loader2 className="w-5 h-5 animate-spin text-stone-400" />
      </div>
    );
  }

  const ads = perfData?.ads || [];
  const top3 = perfData?.top3 || [];
  const bottom3 = perfData?.bottom3 || [];

  return (
    <div className="space-y-4" data-testid="ad-performance-section">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-stone-900">Annonseytelse</h3>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => aiOptimize.mutate()}
            disabled={aiOptimize.isPending || ads.length < 2}
            className="text-xs"
            data-testid="button-ai-optimize"
          >
            {aiOptimize.isPending ? (
              <Loader2 className="w-3 h-3 mr-1 animate-spin" />
            ) : (
              <Sparkles className="w-3 h-3 mr-1" />
            )}
            AI-optimering
          </Button>
        </div>
      </div>

      {ads.length === 0 ? (
        <div className="text-center py-6">
          <Eye className="w-8 h-8 mx-auto text-stone-300 mb-2" />
          <p className="text-sm text-stone-500">
            Ingen annonsedata ennå. Koble til en plattform og vent på sync.
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-lg border border-green-200 p-3 bg-green-50/50">
              <h4 className="text-xs font-semibold text-green-700 mb-2 flex items-center gap-1">
                <TrendingUp className="w-3 h-3" /> Topp 3 (beste ROAS)
              </h4>
              {top3.map((a, i) => (
                <div key={a.id || i} className="flex items-center justify-between py-1.5 border-b border-green-100 last:border-0" data-testid={`top-ad-${i}`}>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-stone-900 truncate">{a.headline || a.adName || "—"}</p>
                    <p className="text-[10px] text-stone-500">{a.platform} · {a.campaignName}</p>
                  </div>
                  <div className="text-right ml-2 flex-shrink-0">
                    <p className="text-xs font-bold text-green-600">{parseFloat(a.roas || "0").toFixed(1)}x ROAS</p>
                    <p className="text-[10px] text-stone-500">{a.spend?.toLocaleString("nb-NO")} kr</p>
                  </div>
                </div>
              ))}
            </div>

            <div className="rounded-lg border border-red-200 p-3 bg-red-50/50">
              <h4 className="text-xs font-semibold text-red-700 mb-2 flex items-center gap-1">
                <TrendingDown className="w-3 h-3" /> Bunn 3 (laveste ROAS)
              </h4>
              {bottom3.map((a, i) => (
                <div key={a.id || i} className="flex items-center justify-between py-1.5 border-b border-red-100 last:border-0" data-testid={`bottom-ad-${i}`}>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-stone-900 truncate">{a.headline || a.adName || "—"}</p>
                    <p className="text-[10px] text-stone-500">{a.platform} · {a.campaignName}</p>
                  </div>
                  <div className="text-right ml-2 flex-shrink-0">
                    <p className="text-xs font-bold text-red-600">{parseFloat(a.roas || "0").toFixed(1)}x ROAS</p>
                    <p className="text-[10px] text-stone-500">{a.spend?.toLocaleString("nb-NO")} kr</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border border-stone-200">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-stone-50 border-b border-stone-200">
                  <th className="text-left px-3 py-2 font-medium text-stone-600">Annonse</th>
                  <th className="text-center px-2 py-2 font-medium text-stone-600">Plattform</th>
                  <th className="text-right px-2 py-2 font-medium text-stone-600">Visn.</th>
                  <th className="text-right px-2 py-2 font-medium text-stone-600">Klikk</th>
                  <th className="text-right px-2 py-2 font-medium text-stone-600">CTR</th>
                  <th className="text-right px-2 py-2 font-medium text-stone-600">Konv.</th>
                  <th className="text-right px-2 py-2 font-medium text-stone-600">CPA</th>
                  <th className="text-right px-2 py-2 font-medium text-stone-600">ROAS</th>
                  <th className="text-right px-2 py-2 font-medium text-stone-600">Spend</th>
                </tr>
              </thead>
              <tbody>
                {ads.slice(0, 30).map((a, i) => {
                  const roas = parseFloat(a.roas || "0");
                  return (
                    <tr
                      key={a.id || i}
                      className="border-b border-stone-100 hover:bg-stone-50 transition-colors cursor-pointer"
                      onClick={() => setExpandedAd(expandedAd === a.adId ? null : a.adId)}
                      data-testid={`row-ad-perf-${i}`}
                    >
                      <td className="px-3 py-2">
                        <p className="font-medium text-stone-900 truncate max-w-[200px]">{a.headline || a.adName || "—"}</p>
                        {expandedAd === a.adId && a.description && (
                          <p className="text-[10px] text-stone-500 mt-0.5">{a.description}</p>
                        )}
                      </td>
                      <td className="px-2 py-2 text-center">
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                          a.platform === "google" ? "bg-blue-50 text-blue-600" : "bg-indigo-50 text-indigo-600"
                        }`}>
                          {a.platform === "google" ? "G" : "M"}
                        </span>
                      </td>
                      <td className="px-2 py-2 text-right text-stone-600">{(a.impressions || 0).toLocaleString("nb-NO")}</td>
                      <td className="px-2 py-2 text-right text-stone-600">{(a.clicks || 0).toLocaleString("nb-NO")}</td>
                      <td className="px-2 py-2 text-right text-stone-600">{(parseFloat(a.ctr || "0") * 100).toFixed(1)}%</td>
                      <td className={`px-2 py-2 text-right font-medium ${a.conversions > 0 ? "text-green-600" : "text-stone-400"}`}>
                        {a.conversions}
                      </td>
                      <td className="px-2 py-2 text-right text-stone-600">
                        {a.cpa ? `${a.cpa.toLocaleString("nb-NO")} kr` : "—"}
                      </td>
                      <td className={`px-2 py-2 text-right font-bold ${roas >= 3 ? "text-green-600" : roas >= 1 ? "text-amber-600" : "text-red-500"}`}>
                        {roas.toFixed(1)}x
                      </td>
                      <td className="px-2 py-2 text-right text-stone-600">{(a.spend || 0).toLocaleString("nb-NO")} kr</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      <AnimatePresence>
        {(aiOptimize.data || (showAiReport && reports.length > 0)) && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="rounded-lg border border-amber-200 bg-amber-50/50 p-4 space-y-3"
            data-testid="ai-optimization-report"
          >
            <h4 className="text-sm font-semibold text-amber-800 flex items-center gap-1">
              <Sparkles className="w-4 h-4" /> AI-optimeringsrapport
            </h4>
            {(() => {
              const report: OptimizationReport | undefined = (aiOptimize.data as any)?.report || reports[0]?.reportJson;
              if (!report) return null;
              return (
                <>
                  <p className="text-sm text-stone-700">{report.summary}</p>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <p className="text-xs font-semibold text-green-700 mb-1">Vinnermønstre:</p>
                      <ul className="space-y-1">
                        {report.winnerPatterns?.map((p, i) => (
                          <li key={i} className="text-xs text-stone-600 flex items-start gap-1">
                            <ArrowUpRight className="w-3 h-3 text-green-500 mt-0.5 flex-shrink-0" /> {p}
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-red-700 mb-1">Tapermønstre:</p>
                      <ul className="space-y-1">
                        {report.loserPatterns?.map((p, i) => (
                          <li key={i} className="text-xs text-stone-600 flex items-start gap-1">
                            <ArrowDownRight className="w-3 h-3 text-red-500 mt-0.5 flex-shrink-0" /> {p}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  {report.suggestions?.length > 0 && (
                    <div>
                      <p className="text-xs font-semibold text-amber-800 mb-2">Foreslåtte nye annonser:</p>
                      <div className="space-y-2">
                        {report.suggestions.map((s, i) => (
                          <div key={i} className="p-3 rounded-lg bg-white border border-amber-100">
                            <p className="text-sm font-medium text-stone-900">{s.headline}</p>
                            <p className="text-xs text-stone-600 mt-1">{s.primaryText}</p>
                            <p className="text-[10px] text-amber-600 mt-1 italic">{s.reasoning}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {report.actionItems?.length > 0 && (
                    <div>
                      <p className="text-xs font-semibold text-stone-700 mb-1">Tiltak:</p>
                      <ul className="space-y-1">
                        {report.actionItems.map((item, i) => (
                          <li key={i} className="text-xs text-stone-600">• {item}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              );
            })()}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

interface TrackingEvent {
  event: string;
  last24h: number | null;
  last7d: number | null;
  errors24h: number;
  errors7d: number;
  lastFired: string | null;
  lastError?: string | null;
  lastErrorMsg?: string | null;
  status: "active" | "idle" | "inactive" | "configured";
  type: "server" | "client";
  description?: string;
  pending?: number;
}

interface TrackingHealthData {
  facebook: TrackingEvent[];
  google: TrackingEvent[];
  summary: {
    fbTotalSent7d: number;
    fbTotalErrors7d: number;
    fbHealthScore: number;
    gTotalFired7d: number;
    gTotalBlocked7d: number;
    gHealthScore: number;
  };
  config: {
    googleTagId: string;
    googleAdsId: string;
    conversionLabel: string;
    enhancedConversions: boolean;
    fbPixelId: string;
    googleAdsConnected: boolean;
  };
}

function StatusDot({ status }: { status: TrackingEvent["status"] }) {
  const colors = {
    active: "bg-green-500",
    idle: "bg-amber-500",
    inactive: "bg-red-500",
    configured: "bg-blue-500",
  };
  return (
    <span className={`inline-block w-2 h-2 rounded-full ${colors[status]}`} />
  );
}

function statusLabel(status: TrackingEvent["status"]) {
  switch (status) {
    case "active": return "Aktiv";
    case "idle": return "Inaktiv 24t";
    case "inactive": return "Ikke fyrt";
    case "configured": return "Klient";
  }
}

function formatEventTime(ts: string | null) {
  if (!ts) return "—";
  try {
    const d = new Date(ts);
    if (isNaN(d.getTime())) return "—";
    return format(d, "dd.MM HH:mm", { locale: nb });
  } catch {
    return "—";
  }
}

const eventTooltips: Record<string, Record<string, string>> = {
  facebook: {
    "PageView": "Fyres ved hvert sidebesøk. Grunnleggende for retargeting og publikumsbygging i Meta",
    "ViewContent": "Fyres når bruker ser produktinnhold. Brukes til å bygge interessebaserte publikum",
    "InitiateCheckout": "Fyres når bestillingsskjema vises. Signal for kjøpsintensjon",
    "AddPaymentInfo": "Fyres når betalingsinfo sendes. Sterkt kjøpsintensjon-signal",
    "Purchase": "Konverteringsevent. Fyres etter bekreftet ordre fra WooCommerce",
    "Lead": "Fyres ved nyhetsbrev-registrering. Brukes for lead-optimering",
    "Subscribe": "Abonnement-event. Fyres ved abonnementsbekreftelse",
  },
  google: {
    "conversion (Purchase)": "Server-side konvertering via Enhanced Conversions. Sendes med brukerdata etter WooCommerce-bekreftelse",
    "view_item": "Fyres på produktsider (/, /teknologi, /virkestoffer) — ikke på /bestill. Gir Google informasjon om produktinteresse",
    "begin_checkout": "Fyres når bestillingsskjemaet vises. Viktig funnel-signal for Google Ads Smart Bidding",
    "add_payment_info": "Fyres når bruker sender betalingsinfo. Sterkt kjøpssignal for budoptimering",
    "generate_lead": "Fyres ved nyhetsbrev-påmelding. Brukes for lead-baserte kampanjer",
    "scroll (>25%)": "Engagement-signal. Fyres når bruker scroller mer enn 25% av siden",
    "cta_click": "Fyres når bruker klikker en CTA-knapp. Engagement-signal for annonsekvalitet",
    "page_view (GA4)": "Standard GA4 sidevisning med page_type parameter for segmentering",
  },
};

function EventTable({ events, platform }: { events: TrackingEvent[]; platform: "facebook" | "google" }) {
  const tooltips = eventTooltips[platform] || {};
  return (
    <div className="border border-stone-200 bg-white overflow-hidden" data-testid={`tracking-table-${platform}`}>
      <table className="w-full text-xs">
        <thead>
          <tr className="bg-stone-50 border-b border-stone-200">
            <th className="text-left px-3 py-2 font-semibold text-stone-600 cursor-help" title="Navnet på tracking-eventet som sendes til plattformen">Event</th>
            <th className="text-center px-2 py-2 font-semibold text-stone-600 w-14 cursor-help" title="Grønn = fyrt siste 24 timer. Gul = fyrt siste 7 dager men ikke siste 24t. Rød = aldri fyrt. Blå = klient-side event (logges ikke server-side)">Status</th>
            <th className="text-right px-2 py-2 font-semibold text-stone-600 w-12 cursor-help" title="Antall vellykkede events sendt de siste 24 timene">24t</th>
            <th className="text-right px-2 py-2 font-semibold text-stone-600 w-12 cursor-help" title="Antall vellykkede events sendt de siste 7 dagene">7d</th>
            <th className="text-right px-2 py-2 font-semibold text-stone-600 w-12 cursor-help" title="Antall feilede eller blokkerte events siste 24 timer (inkl. svindelblokkering)">Feil</th>
            <th className="text-right px-3 py-2 font-semibold text-stone-600 w-24 cursor-help" title="Tidspunkt for sist vellykkede sending av dette eventet">Sist</th>
          </tr>
        </thead>
        <tbody>
          {events.map((ev, i) => (
            <tr
              key={ev.event}
              className={`border-b border-stone-100 ${i % 2 === 1 ? "bg-stone-50/50" : ""}`}
              data-testid={`tracking-row-${platform}-${ev.event.replace(/[\s()]/g, "-").toLowerCase()}`}
            >
              <td className="px-3 py-2 cursor-help" title={tooltips[ev.event] || ev.description || ""}>
                <div className="flex items-center gap-1.5">
                  {ev.type === "server" ? (
                    <Server className="w-3 h-3 text-stone-400 flex-shrink-0" aria-label="Server-side" />
                  ) : (
                    <Monitor className="w-3 h-3 text-stone-400 flex-shrink-0" aria-label="Klient-side" />
                  )}
                  <span className="font-medium text-stone-900">{ev.event}</span>
                </div>
                {ev.description && (
                  <p className="text-[10px] text-stone-400 mt-0.5 ml-4.5">{ev.description}</p>
                )}
              </td>
              <td className="text-center px-2 py-2">
                <div className="flex items-center justify-center gap-1" title={`${statusLabel(ev.status)}: ${ev.status === "active" ? "Fyrt minst én gang siste 24 timer" : ev.status === "idle" ? "Fyrt siste 7 dager, men ikke siste 24 timer" : ev.status === "inactive" ? "Aldri fyrt eller kun feilet" : "Klient-side event — logges ikke server-side"}`}>
                  <StatusDot status={ev.status} />
                  <span className="text-[10px] text-stone-500 hidden md:inline">{statusLabel(ev.status)}</span>
                </div>
              </td>
              <td className="text-right px-2 py-2 font-mono text-stone-700" title={ev.last24h !== null ? `${ev.last24h} vellykkede events siste 24 timer` : "Klient-side event — telles ikke server-side"}>
                {ev.last24h !== null ? ev.last24h : "—"}
              </td>
              <td className="text-right px-2 py-2 font-mono text-stone-700" title={ev.last7d !== null ? `${ev.last7d} vellykkede events siste 7 dager` : "Klient-side event — telles ikke server-side"}>
                {ev.last7d !== null ? ev.last7d : "—"}
              </td>
              <td className="text-right px-2 py-2" title={`${ev.errors24h} feil/blokkerte events siste 24 timer`}>
                <span className={`font-mono ${ev.errors24h > 0 ? "text-red-600 font-semibold" : "text-stone-400"}`}>
                  {ev.errors24h}
                </span>
              </td>
              <td className="text-right px-3 py-2 text-stone-500">
                {ev.status === "configured" ? (
                  <span className="text-[10px] bg-blue-50 text-blue-700 px-1.5 py-0.5 border border-blue-200" title="Fyres fra brukerens nettleser — ingen server-side logging tilgjengelig">Klient-side</span>
                ) : (
                  <span title={ev.lastFired ? `Sist vellykket: ${ev.lastFired}` : "Ingen vellykkede events registrert"}>{formatEventTime(ev.lastFired)}</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const healthScoreTooltips: Record<string, string> = {
  "Meta Helse": "Prosentandel vellykkede Facebook CAPI-events av totalt sendte (ekskl. feil). 100% = ingen feil siste 7 dager",
  "Google Helse": "Prosentandel godkjente konverteringer vs. svindelblokkerte. 100% = ingen konverteringer blokkert siste 7 dager",
};

function HealthScore({ score, label }: { score: number; label: string }) {
  const color = score >= 90 ? "text-green-700" : score >= 70 ? "text-amber-600" : "text-red-600";
  const bg = score >= 90 ? "bg-green-50 border-green-200" : score >= 70 ? "bg-amber-50 border-amber-200" : "bg-red-50 border-red-200";
  return (
    <div className={`border px-3 py-2 cursor-help ${bg}`} data-testid={`health-score-${label.toLowerCase().replace(/\s/g, "-")}`} title={healthScoreTooltips[label] || ""}>
      <p className="text-[10px] uppercase tracking-wider text-stone-500">{label}</p>
      <p className={`text-lg font-bold ${color}`}>{score}%</p>
    </div>
  );
}

export function TrackingHealthSection() {
  const { data, isLoading } = useQuery<TrackingHealthData>({
    queryKey: ["/api/marketing/tracking-health"],
    refetchInterval: 60000,
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-8">
        <Loader2 className="w-5 h-5 animate-spin text-stone-400" />
      </div>
    );
  }

  if (!data) return null;

  const config = data.config;
  const summary = data.summary;

  return (
    <div className="space-y-4" data-testid="tracking-health-section">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-stone-900 flex items-center gap-2">
          <Activity className="w-4 h-4 text-[#D4AF37]" />
          Tracking Health
        </h3>
        <div className="flex items-center gap-3 text-[10px] text-stone-500">
          <span className="flex items-center gap-1 cursor-help" title="Eventet har fyrt minst én gang de siste 24 timene"><span className="w-2 h-2 rounded-full bg-green-500 inline-block" /> Aktiv (24t)</span>
          <span className="flex items-center gap-1 cursor-help" title="Eventet har fyrt siste 7 dager, men ikke siste 24 timer"><span className="w-2 h-2 rounded-full bg-amber-500 inline-block" /> Inaktiv 24t</span>
          <span className="flex items-center gap-1 cursor-help" title="Eventet har aldri fyrt, eller har kun feilet"><span className="w-2 h-2 rounded-full bg-red-500 inline-block" /> Ikke fyrt</span>
          <span className="flex items-center gap-1 cursor-help" title="Eventet fyres fra brukerens nettleser via JavaScript — logges ikke server-side"><span className="w-2 h-2 rounded-full bg-blue-500 inline-block" /> Klient-side</span>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-px bg-stone-200 border border-stone-200">
        <div className="bg-white p-3 cursor-help" title="Google Analytics 4 måle-ID. Brukes for GA4 page_view, scroll og engagement-events fra nettleseren">
          <p className="text-[10px] uppercase tracking-wider text-stone-500">Google Tag</p>
          <div className="flex items-center gap-1 mt-1">
            {config.googleTagId ? <CheckCircle className="w-3 h-3 text-green-600" /> : <AlertCircle className="w-3 h-3 text-stone-400" />}
            <span className="text-xs font-medium text-stone-900">{config.googleTagId || "Ikke satt"}</span>
          </div>
        </div>
        <div className="bg-white p-3 cursor-help" title="Google Ads konto-ID. Brukes for Enhanced Conversions og konverteringssporing med server-side brukerdata">
          <p className="text-[10px] uppercase tracking-wider text-stone-500">Google Ads</p>
          <div className="flex items-center gap-1 mt-1">
            {config.googleAdsConnected ? <CheckCircle className="w-3 h-3 text-green-600" /> : <AlertCircle className="w-3 h-3 text-amber-500" />}
            <span className="text-xs font-medium text-stone-900">{config.googleAdsId || "Ikke konfigurert"}</span>
          </div>
        </div>
        <div className="bg-white p-3 cursor-help" title="Facebook Pixel ID. Brukes for server-side Conversions API (CAPI) events som PageView, Purchase, Lead m.fl.">
          <p className="text-[10px] uppercase tracking-wider text-stone-500">FB Pixel</p>
          <div className="flex items-center gap-1 mt-1">
            {config.fbPixelId ? <CheckCircle className="w-3 h-3 text-green-600" /> : <AlertCircle className="w-3 h-3 text-amber-500" />}
            <span className="text-xs font-medium text-stone-900">{config.fbPixelId || "Ikke satt"}</span>
          </div>
        </div>
        <div className="bg-white p-3 cursor-help" title="Server-side Enhanced Conversions sender hashed brukerdata (e-post, telefon, navn) direkte til Google for bedre matching av konverteringer">
          <p className="text-[10px] uppercase tracking-wider text-stone-500">Enhanced Conv.</p>
          <div className="flex items-center gap-1 mt-1">
            <CheckCircle className="w-3 h-3 text-green-600" />
            <span className="text-xs font-medium text-stone-900">Aktiv (server)</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-semibold text-stone-700 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-blue-600 inline-block" />
              Meta / Facebook CAPI
            </h4>
            <span className="text-[10px] text-stone-400">{summary.fbTotalSent7d} events (7d)</span>
          </div>
          <EventTable events={data.facebook} platform="facebook" />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-semibold text-stone-700 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-red-600 inline-block" />
              Google Ads / GA4
            </h4>
            <span className="text-[10px] text-stone-400">{summary.gTotalFired7d} konverteringer (7d)</span>
          </div>
          <EventTable events={data.google} platform="google" />
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <HealthScore score={summary.fbHealthScore} label="Meta Helse" />
        <HealthScore score={summary.gHealthScore} label="Google Helse" />
        <div className="border border-stone-200 bg-white px-3 py-2 cursor-help" title="Totalt antall vellykkede Facebook CAPI-events de siste 7 dagene (alle event-typer sammenlagt)">
          <p className="text-[10px] uppercase tracking-wider text-stone-500">FB sendt 7d</p>
          <p className="text-lg font-bold text-stone-900">{summary.fbTotalSent7d}</p>
        </div>
        <div className="border border-stone-200 bg-white px-3 py-2 cursor-help" title="Totalt antall godkjente Google-konverteringer (Purchase) de siste 7 dagene — ekskluderer svindelblokkerte">
          <p className="text-[10px] uppercase tracking-wider text-stone-500">Google fyrt 7d</p>
          <p className="text-lg font-bold text-stone-900">{summary.gTotalFired7d}</p>
        </div>
      </div>

      <div className="p-3 bg-stone-50 border border-stone-200">
        <p className="text-xs text-stone-600">
          <strong>Server-side events</strong> (ikon: <Server className="w-3 h-3 inline text-stone-500" />) sendes via CAPI og Enhanced Conversions med brukerdata. 
          <strong> Klient-side events</strong> (ikon: <Monitor className="w-3 h-3 inline text-stone-500" />) fyres fra brukerens nettleser via gtag.js — disse logges ikke server-side og vises som "Konfigurert".
          Konverteringer blokkert av svindelfilter telles som feil.
        </p>
      </div>
    </div>
  );
}
