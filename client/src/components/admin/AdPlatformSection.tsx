import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import {
  Loader2,
  RefreshCw,
  AlertCircle,
  CheckCircle,
  Clock,
  AlertTriangle,
  Target,
  Link2,
  Unlink,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { format } from "date-fns";
import { nb } from "date-fns/locale";
import type { SyncStatus, ConversionStats, GoogleAdsAccount, GoogleAdsConfigStatus } from "./AdPlatformSection-types";

export { SearchTermsSection, AdPerformanceSection } from "./AdPlatformSection-performance";
export { TrackingHealthSection } from "./AdPlatformSection-tracking";

export function ConversionTrackingSection() {
  const { t } = useTranslation();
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
      <h3 className="text-sm font-semibold text-stone-900">{t("adsManager.platform.conversion.title", "Konverteringssporing")}</h3>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-px bg-stone-200 border border-stone-200">
        <div className="bg-white p-3">
          <p className="text-[10px] uppercase tracking-wider text-stone-500">{t("adsManager.platform.conversion.googleTag", "Google Tag")}</p>
          <div className="flex items-center gap-1 mt-1">
            {config?.googleTagId ? (
              <CheckCircle className="w-3 h-3 text-[#D4AF37]" />
            ) : (
              <AlertCircle className="w-3 h-3 text-stone-400" />
            )}
            <span className="text-xs font-medium text-stone-900">{config?.googleTagId || t("adsManager.platform.conversion.notSet", "Ikke satt")}</span>
          </div>
        </div>
        <div className="bg-white p-3">
          <p className="text-[10px] uppercase tracking-wider text-stone-500">{t("adsManager.platform.conversion.googleAds", "Google Ads")}</p>
          <div className="flex items-center gap-1 mt-1">
            {config?.googleAdsConnected ? (
              <CheckCircle className="w-3 h-3 text-[#D4AF37]" />
            ) : (
              <AlertCircle className="w-3 h-3 text-stone-400" />
            )}
            <span className="text-xs font-medium text-stone-900">{config?.googleAdsId || t("adsManager.platform.conversion.notConfigured", "Ikke konfigurert")}</span>
          </div>
        </div>
        <div className="bg-white p-3">
          <p className="text-[10px] uppercase tracking-wider text-stone-500">{t("adsManager.platform.conversion.enhancedConv", "Enhanced Conv.")}</p>
          <div className="flex items-center gap-1 mt-1">
            <CheckCircle className="w-3 h-3 text-[#D4AF37]" />
            <span className="text-xs font-medium text-stone-900">{t("adsManager.platform.conversion.active", "Aktiv (server-side)")}</span>
          </div>
        </div>
        <div className="bg-white p-3">
          <p className="text-[10px] uppercase tracking-wider text-stone-500">{t("adsManager.platform.conversion.convLabel", "Conv. Label")}</p>
          <div className="flex items-center gap-1 mt-1">
            {config?.conversionLabel === '(konfigurert)' ? (
              <CheckCircle className="w-3 h-3 text-[#D4AF37]" />
            ) : (
              <AlertTriangle className="w-3 h-3 text-stone-400" />
            )}
            <span className="text-xs font-medium text-stone-900">{config?.conversionLabel || t("adsManager.platform.conversion.notSet", "Ikke satt")}</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="border border-stone-200 p-4 bg-white">
          <p className="text-xs font-semibold text-stone-700 mb-3">{t("adsManager.platform.conversion.last7d", "Siste 7 dager")}</p>
          <div className="space-y-2">
            <div className="flex justify-between items-center">
              <span className="text-xs text-stone-500">{t("adsManager.platform.conversion.sent", "Sendt til Google/Meta")}</span>
              <span className="text-sm font-semibold text-stone-700" data-testid="text-conversions-fired-7d">{stats?.last7d.fired || 0}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-xs text-stone-500">{t("adsManager.platform.conversion.blocked", "Blokkert (svindel)")}</span>
              <span className="text-sm font-semibold text-stone-500" data-testid="text-conversions-blocked-7d">{stats?.last7d.fraudBlocked || 0}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-xs text-stone-500">{t("adsManager.platform.conversion.pending", "Venter")}</span>
              <span className="text-sm font-medium text-stone-500" data-testid="text-conversions-pending-7d">{stats?.last7d.pending || 0}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-xs text-stone-500">{t("adsManager.platform.conversion.cancelled", "Kansellert")}</span>
              <span className="text-sm font-medium text-stone-400" data-testid="text-conversions-cancelled-7d">{stats?.last7d.cancelled || 0}</span>
            </div>
            <div className="pt-2 border-t border-stone-100 flex justify-between items-center">
              <span className="text-xs font-medium text-stone-700">{t("adsManager.platform.conversion.quality", "Kvalitet")}</span>
              <span className={`text-sm font-bold ${(quality?.last7d ?? 100) >= 80 ? 'text-stone-700' : (quality?.last7d ?? 100) >= 50 ? 'text-stone-500' : 'text-stone-500'}`} data-testid="text-quality-7d">
                {quality?.last7d ?? 100}%
              </span>
            </div>
          </div>
        </div>

        <div className="border border-stone-200 p-4 bg-white">
          <p className="text-xs font-semibold text-stone-700 mb-3">{t("adsManager.platform.conversion.last30d", "Siste 30 dager")}</p>
          <div className="space-y-2">
            <div className="flex justify-between items-center">
              <span className="text-xs text-stone-500">{t("adsManager.platform.conversion.sent", "Sendt til Google/Meta")}</span>
              <span className="text-sm font-semibold text-stone-700" data-testid="text-conversions-fired-30d">{stats?.last30d.fired || 0}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-xs text-stone-500">{t("adsManager.platform.conversion.blocked", "Blokkert (svindel)")}</span>
              <span className="text-sm font-semibold text-stone-500" data-testid="text-conversions-blocked-30d">{stats?.last30d.fraudBlocked || 0}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-xs text-stone-500">{t("adsManager.platform.conversion.pending", "Venter")}</span>
              <span className="text-sm font-medium text-stone-500" data-testid="text-conversions-pending-30d">{stats?.last30d.pending || 0}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-xs text-stone-500">{t("adsManager.platform.conversion.cancelled", "Kansellert")}</span>
              <span className="text-sm font-medium text-stone-400" data-testid="text-conversions-cancelled-30d">{stats?.last30d.cancelled || 0}</span>
            </div>
            <div className="pt-2 border-t border-stone-100 flex justify-between items-center">
              <span className="text-xs font-medium text-stone-700">{t("adsManager.platform.conversion.quality", "Kvalitet")}</span>
              <span className={`text-sm font-bold ${(quality?.last30d ?? 100) >= 80 ? 'text-stone-700' : (quality?.last30d ?? 100) >= 50 ? 'text-stone-500' : 'text-stone-500'}`} data-testid="text-quality-30d">
                {quality?.last30d ?? 100}%
              </span>
            </div>
          </div>
        </div>
      </div>

      <div className="p-3 bg-stone-50 border border-stone-200">
        <p className="text-xs text-stone-600">
          {t("adsManager.platform.conversion.explanation", "Slik fungerer det: Konverteringer sendes til Google Ads og Meta først etter at ordren er bekreftet i WooCommerce (processing/completed). Ordrer som flagges av svindelsystemet blokkeres automatisk fra å sende konverteringssignaler, slik at annonseplattformene kun optimerer mot ekte kunder.")}
        </p>
      </div>
    </div>
  );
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

  const googleConn = syncStatus?.connections.find((c) => c.platform === "google");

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

  const metaConn = syncStatus?.connections.find((c) => c.platform === "meta");
  const isGooglePendingAccount = googleConn?.status === "pending_account";
  const isGoogleConnected = googleConn?.status === "connected";
  const missingDevToken = configStatus && !configStatus.config.hasDeveloperToken;

  return (
    <div className="space-y-4" data-testid="platform-connections-section">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-stone-900">{t("adsManager.platform.title", "Plattformtilkoblinger")}</h3>
        <div className="flex items-center gap-2 text-xs text-stone-500">
          <Clock className="w-3 h-3" />
          <span>{t("adsManager.platform.nextSync", "Neste sync")}: {syncStatus?.nextSync || "---"}</span>
        </div>
      </div>

      {missingDevToken && (
        <div className="p-3 rounded-none border border-stone-200 bg-stone-50" data-testid="developer-token-guide">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-stone-500 mt-0.5 flex-shrink-0" />
            <div>
              <p className="text-xs font-semibold text-stone-700">{t("adsManager.platform.developerTokenMissing", "Developer Token mangler")}</p>
              <p className="text-xs text-stone-600 mt-1">
                {t("adsManager.platform.developerTokenHelp", "Google Ads API krever en Developer Token fra din MCC-konto. Slik henter du den:")}
              </p>
              <ol className="text-xs text-stone-600 mt-1 list-decimal list-inside space-y-0.5">
                <li>{t("adsManager.platform.step1", "Logg inn på Google Ads med MCC-kontoen")}</li>
                <li>{t("adsManager.platform.step2", "Klikk Verktøy og innstillinger > API-senter")}</li>
                <li>{t("adsManager.platform.step3", "Kopier Developer Token (Test eller Production)")}</li>
                <li>{t("adsManager.platform.step4", "Legg den til som hemmelighet: GOOGLE_ADS_DEVELOPER_TOKEN")}</li>
              </ol>
            </div>
          </div>
        </div>
      )}

      {(showAccountSelector || isGooglePendingAccount) && (
        <div className="p-4 rounded-none border border-stone-200 bg-stone-50" data-testid="account-selector">
          <div className="flex items-center gap-2 mb-3">
            <Target className="w-4 h-4 text-stone-600" />
            <p className="text-sm font-semibold text-stone-900">{t("adsManager.platform.selectGoogleAccount", "Velg Google Ads-konto")}</p>
          </div>
          <p className="text-xs text-stone-700 mb-3">
            {t("adsManager.platform.oauthDone", "OAuth er fullført. Velg hvilken Google Ads-konto du vil synkronisere data fra:")}
          </p>

          {accountsLoading ? (
            <div className="flex items-center gap-2 py-4 justify-center">
              <Loader2 className="w-4 h-4 animate-spin text-stone-500" />
              <span className="text-xs text-stone-600">{t("adsManager.platform.fetchingAccounts", "Henter kontoer...")}</span>
            </div>
          ) : accountsError ? (
            <div className="p-3 rounded bg-stone-50 border border-stone-200">
              <p className="text-xs text-stone-600 font-medium">{t("adsManager.platform.fetchAccountsFailed", "Kunne ikke hente kontoer")}</p>
              <p className="text-xs text-stone-500 mt-1">{accountsError instanceof Error ? accountsError.message : t("adsManager.platform.unknownError", "Ukjent feil. Sjekk at Developer Token er satt korrekt.")}</p>
              <Button
                size="sm"
                variant="outline"
                onClick={() => queryClient.invalidateQueries({ queryKey: ["/api/auth/google-ads/accounts"] })}
                className="text-xs mt-2"
                data-testid="button-retry-accounts"
              >
                <RefreshCw className="w-3 h-3 mr-1" /> {t("adsManager.platform.tryAgain", "Prøv igjen")}
              </Button>
            </div>
          ) : accountsData?.accounts && accountsData.accounts.length > 0 ? (
            <div className="space-y-2">
              {accountsData.accounts.map(account => (
                <label
                  key={account.customerId}
                  className={`flex items-center gap-3 p-3 rounded border cursor-pointer transition-colors ${
                    selectedAccountId === account.customerId
                      ? "border-stone-400 bg-stone-100"
                      : "border-stone-200 bg-white hover:border-stone-300"
                  }`}
                  data-testid={`account-option-${account.customerId}`}
                >
                  <input
                    type="radio"
                    name="google-ads-account"
                    value={account.customerId}
                    checked={selectedAccountId === account.customerId}
                    onChange={() => setSelectedAccountId(account.customerId)}
                    className="accent-stone-600"
                  />
                  <div className="flex-1">
                    <p className="text-sm font-medium text-stone-900">
                      {account.descriptiveName}
                      {account.isManager && <span className="ml-1 text-xs text-stone-600">(MCC)</span>}
                    </p>
                    <p className="text-xs text-stone-500">
                      ID: {account.customerId} &middot; {account.currencyCode} &middot; {account.timeZone}
                    </p>
                  </div>
                </label>
              ))}
              {selectAccount.isError && (
                <div className="p-2 rounded bg-stone-50 border border-stone-200 mt-2">
                  <p className="text-xs text-stone-600">{selectAccount.error instanceof Error ? selectAccount.error.message : "Kunne ikke velge konto"}</p>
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
                  className="text-xs bg-stone-700 hover:bg-stone-800 text-white"
                  data-testid="button-select-account"
                >
                  {selectAccount.isPending ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <CheckCircle className="w-3 h-3 mr-1" />}
                  {t("adsManager.platform.selectAccountBtn", "Velg konto")}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setShowAccountSelector(false)}
                  className="text-xs"
                  data-testid="button-cancel-account-select"
                >
                  {t("adsManager.platform.cancel", "Avbryt")}
                </Button>
              </div>
            </div>
          ) : (
            <div className="text-center py-4">
              <p className="text-xs text-stone-700">{t("adsManager.platform.noAccounts", "Ingen kontoer funnet. Sjekk at Developer Token er satt og at kontoen har API-tilgang.")}</p>
              <Button
                size="sm"
                variant="outline"
                onClick={() => queryClient.invalidateQueries({ queryKey: ["/api/auth/google-ads/accounts"] })}
                className="text-xs mt-2"
                data-testid="button-retry-accounts"
              >
                <RefreshCw className="w-3 h-3 mr-1" /> {t("adsManager.platform.tryAgain", "Prøv igjen")}
              </Button>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-none border border-stone-200 p-4 bg-white" data-testid="connection-google">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-full bg-stone-50 flex items-center justify-center">
                <span className="text-sm font-bold text-stone-600">G</span>
              </div>
              <div>
                <p className="font-medium text-sm text-stone-900">{t("adsManager.platform.google", "Google Ads")}</p>
                <p className="text-xs text-stone-500">
                  {isGoogleConnected && googleConn?.accountId
                    ? (googleConn.accountName || googleConn.accountId)
                    : isGooglePendingAccount
                    ? t("adsManager.platform.selectAccount", "Velg konto…")
                    : t("adsManager.platform.notConnected", "Ikke tilkoblet")}
                </p>
              </div>
            </div>
            {isGoogleConnected ? (
              <span className="flex items-center gap-1 text-xs font-medium text-[#D4AF37]">
                <CheckCircle className="w-3 h-3" /> {t("adsManager.platform.connected", "Tilkoblet")}
              </span>
            ) : isGooglePendingAccount ? (
              <span className="flex items-center gap-1 text-xs font-medium text-stone-500">
                <Clock className="w-3 h-3" /> {t("adsManager.platform.waitingAccount", "Venter på konto")}
              </span>
            ) : (
              <span className="flex items-center gap-1 text-xs font-medium text-stone-400">
                <AlertCircle className="w-3 h-3" /> {t("adsManager.platform.disconnected", "Frakoblet")}
              </span>
            )}
          </div>

          {googleConn?.syncError && (
            <div className="mb-3 p-2 rounded bg-stone-50 border border-stone-100">
              <p className="text-xs text-stone-500">{googleConn.syncError}</p>
              <p className="text-xs text-stone-400 mt-1">{t("adsManager.platform.errorCount", "Feil #{{n}}", { n: googleConn.consecutiveErrors })}</p>
            </div>
          )}

          {googleConn?.lastSuccessfulSync && (
            <p className="text-xs text-stone-500 mb-3">
              {t("adsManager.platform.lastSync", "Siste sync")}: {format(new Date(googleConn.lastSuccessfulSync), "d. MMM HH:mm", { locale: nb })}
            </p>
          )}

          <div className="flex gap-2 flex-wrap">
            {isGoogleConnected ? (
              <>
                <Button size="sm" variant="outline" onClick={() => disconnect.mutate("google")} className="text-xs" data-testid="button-disconnect-google">
                  <Unlink className="w-3 h-3 mr-1" /> {t("adsManager.platform.disconnect", "Koble fra")}
                </Button>
                <Button size="sm" variant="outline" onClick={() => setShowAccountSelector(true)} className="text-xs" data-testid="button-change-account">
                  <Target className="w-3 h-3 mr-1" /> {t("adsManager.platform.changeAccount", "Bytt konto")}
                </Button>
              </>
            ) : isGooglePendingAccount ? (
              <Button size="sm" onClick={() => setShowAccountSelector(true)} className="text-xs bg-stone-700 hover:bg-stone-800 text-white" data-testid="button-select-google-account">
                <Target className="w-3 h-3 mr-1" /> {t("adsManager.platform.selectAccountBtn", "Velg konto")}
              </Button>
            ) : (
              <Button size="sm" onClick={() => connectGoogle.mutate()} disabled={connectGoogle.isPending} className="text-xs bg-stone-700 hover:bg-stone-800 text-white" data-testid="button-connect-google">
                {connectGoogle.isPending ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Link2 className="w-3 h-3 mr-1" />}
                {t("adsManager.platform.connectGoogle", "Koble Google Ads")}
              </Button>
            )}
          </div>
        </div>

        <div className="rounded-none border border-stone-200 p-4 bg-white" data-testid="connection-meta">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-full bg-stone-50 flex items-center justify-center">
                <span className="text-sm font-bold text-stone-600">M</span>
              </div>
              <div>
                <p className="font-medium text-sm text-stone-900">{t("adsManager.platform.meta", "Meta Ads")}</p>
                <p className="text-xs text-stone-500">{metaConn?.accountId || t("adsManager.platform.notConnected", "Ikke tilkoblet")}</p>
              </div>
            </div>
            {metaConn?.status === "connected" ? (
              <span className="flex items-center gap-1 text-xs font-medium text-[#D4AF37]">
                <CheckCircle className="w-3 h-3" /> {t("adsManager.platform.connected", "Tilkoblet")}
              </span>
            ) : (
              <span className="flex items-center gap-1 text-xs font-medium text-stone-400">
                <AlertCircle className="w-3 h-3" /> {t("adsManager.platform.disconnected", "Frakoblet")}
              </span>
            )}
          </div>

          {metaConn?.syncError && (
            <div className="mb-3 p-2 rounded bg-stone-50 border border-stone-100">
              <p className="text-xs text-stone-500">{metaConn.syncError}</p>
              <p className="text-xs text-stone-400 mt-1">{t("adsManager.platform.errorCount", "Feil #{{n}}", { n: metaConn.consecutiveErrors })}</p>
            </div>
          )}

          {metaConn?.lastSuccessfulSync && (
            <p className="text-xs text-stone-500 mb-3">
              {t("adsManager.platform.lastSync", "Siste sync")}: {format(new Date(metaConn.lastSuccessfulSync), "d. MMM HH:mm", { locale: nb })}
            </p>
          )}

          {metaConn?.status === "connected" ? (
            <Button size="sm" variant="outline" onClick={() => disconnect.mutate("meta")} className="text-xs" data-testid="button-disconnect-meta">
              <Unlink className="w-3 h-3 mr-1" /> {t("adsManager.platform.disconnect", "Koble fra")}
            </Button>
          ) : (
            <div className="space-y-2">
              <input
                type="text"
                placeholder={t("adsManager.platform.metaAccessToken", "Access Token")}
                value={metaToken}
                onChange={e => setMetaToken(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-stone-200 rounded-sm bg-white"
                data-testid="input-meta-token"
              />
              <input
                type="text"
                placeholder={t("adsManager.platform.metaAccountId", "Account ID (act_XXXXXXXX)")}
                value={metaAccountId}
                onChange={e => setMetaAccountId(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-stone-200 rounded-sm bg-white"
                data-testid="input-meta-account-id"
              />
              <Button
                size="sm"
                onClick={() => connectMeta.mutate()}
                disabled={connectMeta.isPending || !metaToken || !metaAccountId}
                className="text-xs bg-stone-700 hover:bg-stone-800 text-white w-full"
                data-testid="button-connect-meta"
              >
                {connectMeta.isPending ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Link2 className="w-3 h-3 mr-1" />}
                {t("adsManager.platform.connectMeta", "Koble til")}
              </Button>
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between pt-2 border-t border-stone-100">
        <p className="text-xs text-stone-500">
          {t("adsManager.platform.syncSchedule", "Synkroniseringsplan")}: {syncStatus?.syncSchedule || "07:00, 12:00, 19:00"}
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
          {t("adsManager.actions.syncNow", "Synkroniser nå")}
        </Button>
      </div>
    </div>
  );
}
