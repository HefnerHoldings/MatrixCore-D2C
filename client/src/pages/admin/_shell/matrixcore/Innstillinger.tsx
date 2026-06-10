import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { NerveShell, AiInsightRow, Card, StatusPill, ACCENTS, matrixcoreNav } from "../shared/_shell";
import { ErrorBanner, LoadingPanel, describeError, AdminEmptyState } from "../shared/_states";
import { apiRequest } from "@/lib/queryClient";
import { InviterMedlemModal } from "../shared/InviterMedlemModal";
import {
  formatDateNb,
  formatRelative,
  useAdminApiKeys,
  useAdminSites,
  useAdminUsers,
  useAudienceSyncCpm,
  useAuditLogs,
  useAutopilotDashboard,
  useContentAutoFillSettings,
  useContentAutoFillToday,
  useOrgSettings,
  useSiteSettings,
  useSystemStats,
  useUpdateAudienceSyncCpm,
  useUpdateSiteSettingsMutation,
  useUpdateSupportRecipientsMutation,
  type AdminApiKeyRow,
  type AdminUser,
  type AudienceSyncCpm,
  type ContentAutoFillSettingsDto,
  type SupportRecipient,
} from "@/hooks/useAdminApi";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { SiteSettings } from "@/hooks/useAdminApi";
import { useToast } from "@/hooks/use-toast";
import { useAdminMe } from "@/hooks/useAdminMe";
import {
  setAdminLocale,
  getCurrentAdminLocale,
  SUPPORTED_ADMIN_LOCALES,
  type AdminLocale,
} from "@/i18n";
// Task #1672 — Tidssone og datoformat på Mine preferanser-kortet.
import {
  ADMIN_DATE_FORMATS,
  ADMIN_TIMEZONE_OPTIONS,
  DEFAULT_ADMIN_DATE_FORMAT,
  DEFAULT_ADMIN_TIMEZONE,
  formatAdminDate,
  getAdminDateFormat,
  getAdminTimezone,
  setAdminDisplayPreferences,
  subscribeAdminDisplayPreferences,
  type AdminDateFormat,
} from "@/lib/admin-display-preferences";

const accent = ACCENTS.cyan;

const initials = (name: string | null | undefined) => {
  if (!name) return "?";
  return name.split(/\s+/).map((p) => p[0] ?? "").slice(0, 2).join("").toUpperCase();
};

const ROLE_TONE: Record<string, "info" | "warn" | "ok" | "neutral"> = {
  superadmin: "warn",
  admin: "warn",
  editor: "info",
  analyst: "ok",
  viewer: "neutral",
};

const ROLE_KEYS = ["superadmin", "admin", "editor", "analyst", "viewer"] as const;

const PALETTE = ["#0891B2", "#7C3AED", "#DB2777", "#059669", "#F59E0B", "#3B82F6"];
const colorFor = (s: string) => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
};

const PLATFORM_MODE_VALUES: Array<"woo_only" | "hybrid" | "standalone"> = ["woo_only", "hybrid", "standalone"];

// Task #1671 — Personlig språkvalg synlig i bruker-innstillinger.
// Speiler logikken i topbar-LanguageSwitcher: bytter i18n-locale
// instant via setAdminLocale (lokal lagring) og persisterer til
// admin-profilen via PATCH /api/admin/me/preferred-locale så valget
// følger brukeren på nye enheter.
function MinePreferanserCard() {
  const { t, i18n } = useTranslation();
  const { toast } = useToast();
  const qc = useQueryClient();
  const { user } = useAdminMe();
  // i18n.language inngår i komponentens render-trigger så knappene
  // re-rendres når språket endres uten full reload.
  void i18n.language;
  const current = getCurrentAdminLocale();
  const [savingLocale, setSavingLocale] = useState<AdminLocale | null>(null);
  // Task #1672 — Abonner på display-preferanser så forhåndsvisningen
  // og kontrollene gjenspeiler aktiv tidssone/format umiddelbart.
  useSyncExternalStore(
    subscribeAdminDisplayPreferences,
    () => `${getAdminTimezone()}|${getAdminDateFormat()}`,
    () => `${DEFAULT_ADMIN_TIMEZONE}|${DEFAULT_ADMIN_DATE_FORMAT}`,
  );
  const currentTimezone = getAdminTimezone();
  const currentDateFormat = getAdminDateFormat();
  const [savingPrefs, setSavingPrefs] = useState(false);

  const profileLocale = (user?.preferredLocale ?? null) as AdminLocale | null;
  const inSync = profileLocale === current;

  // Task #2929 — Profilbilde-opplasting. To-stegs flyt via signert PUT-URL
  // (POST /api/uploads/request-url → PUT direkte til GCS). Når PUT er
  // ferdig kaller vi PATCH /api/admin/me/avatar med den signerte URL-en;
  // serveren normaliserer til /objects/<id> og setter ACL=public slik at
  // den kunde-vendte chat-widgeten kan vise bildet uten innlogging.
  const avatarUrl = user?.avatarUrl ?? null;
  const [savingAvatar, setSavingAvatar] = useState(false);

  // Task #2935 — Tittel og team. Vises i den kunde-vendte chat-popoveren
  // under agentens navn (a la Intercom). Lagres på `users.title`/`users.team`
  // via PATCH /api/admin/me/profile-info; tom streng tolkes som NULL slik
  // at popoveren faller tilbake til generisk "Kundestøtte".
  const [titleDraft, setTitleDraft] = useState<string>(user?.title ?? "");
  const [teamDraft, setTeamDraft] = useState<string>(user?.team ?? "");
  const [savingProfileInfo, setSavingProfileInfo] = useState(false);
  useEffect(() => {
    setTitleDraft(user?.title ?? "");
    setTeamDraft(user?.team ?? "");
  }, [user?.id, user?.title, user?.team]);
  const profileInfoDirty =
    titleDraft.trim() !== (user?.title ?? "") ||
    teamDraft.trim() !== (user?.team ?? "");

  const saveProfileInfo = async () => {
    if (!user?.id) return;
    setSavingProfileInfo(true);
    try {
      await apiRequest("PATCH", "/api/admin/me/profile-info", {
        title: titleDraft,
        team: teamDraft,
      });
      void qc.invalidateQueries({ queryKey: ["/api/admin/me"] });
      toast({
        title: t("settings.myPreferences.profileInfoSaved", "Tittel og team lagret"),
        duration: 1800,
      });
    } catch (err) {
      toast({
        title: t("settings.myPreferences.profileInfoSaveError", "Kunne ikke lagre tittel og team"),
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
        duration: 2800,
      });
    } finally {
      setSavingProfileInfo(false);
    }
  };

  const persistAvatar = async (next: string | null) => {
    setSavingAvatar(true);
    try {
      const res = await apiRequest("PATCH", "/api/admin/me/avatar", { avatarUrl: next });
      await res.json().catch(() => null);
      void qc.invalidateQueries({ queryKey: ["/api/admin/me"] });
      toast({
        title: next
          ? t("settings.myPreferences.avatarSaved", "Profilbilde lagret")
          : t("settings.myPreferences.avatarRemoved", "Profilbilde fjernet"),
        duration: 1800,
      });
    } catch (err) {
      toast({
        title: t("settings.myPreferences.avatarSaveError", "Kunne ikke lagre profilbilde"),
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
        duration: 2800,
      });
    } finally {
      setSavingAvatar(false);
    }
  };

  const onAvatarFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Reset input value før vi awaiter slik at samme fil kan velges på nytt
    // etter en feilet opplasting.
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast({
        title: t("settings.myPreferences.avatarBadType", "Velg en bildefil"),
        variant: "destructive",
        duration: 2400,
      });
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast({
        title: t("settings.myPreferences.avatarTooLarge", "Bildet er for stort (maks 5 MB)"),
        variant: "destructive",
        duration: 2400,
      });
      return;
    }
    setSavingAvatar(true);
    try {
      // Steg 1: be om signert PUT-URL fra objektslager.
      const reqRes = await fetch("/api/uploads/request-url", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: file.name,
          size: file.size,
          contentType: file.type || "application/octet-stream",
        }),
      });
      if (!reqRes.ok) throw new Error(await reqRes.text());
      const { uploadURL } = (await reqRes.json()) as { uploadURL: string };
      // Steg 2: PUT bildet rett til GCS. Vi bruker IKKE `uploadFile`-helperen
      // fordi den i tillegg kaller /api/uploads/complete og oppretter en
      // media_assets-rad — vi vil ikke at profilbilder skal dukke opp i
      // mediebiblioteket.
      const putRes = await fetch(uploadURL, {
        method: "PUT",
        headers: { "Content-Type": file.type || "application/octet-stream" },
        body: file,
      });
      if (!putRes.ok) throw new Error("upload_failed");
      // Steg 3: persister på admin-profilen (serveren normaliserer og setter ACL).
      await persistAvatar(uploadURL);
    } catch (err) {
      toast({
        title: t("settings.myPreferences.avatarSaveError", "Kunne ikke lagre profilbilde"),
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
        duration: 2800,
      });
    } finally {
      setSavingAvatar(false);
    }
  };

  const onRemoveAvatar = () => {
    void persistAvatar(null);
  };

  const persistDisplayPreferences = async (patch: {
    timezone?: string;
    dateFormat?: AdminDateFormat;
  }) => {
    // Optimistisk: oppdater module-state først så UI-et reagerer umiddelbart.
    // Vi tar vare på forrige verdier slik at vi kan rulle tilbake hvis
    // PATCH feiler — ellers ville klient-state divergere fra profilen
    // helt til neste /api/admin/me-refresh.
    const prev = {
      timezone: patch.timezone !== undefined ? currentTimezone : undefined,
      dateFormat: patch.dateFormat !== undefined ? currentDateFormat : undefined,
    };
    setAdminDisplayPreferences({
      timezone: patch.timezone,
      dateFormat: patch.dateFormat,
    });
    if (!user?.id) {
      toast({ title: t("settings.myPreferences.localOnly"), duration: 1800 });
      return;
    }
    setSavingPrefs(true);
    try {
      const body: Record<string, string> = {};
      if (patch.timezone !== undefined) body.preferredTimezone = patch.timezone;
      if (patch.dateFormat !== undefined) body.preferredDateFormat = patch.dateFormat;
      const res = await apiRequest("PATCH", "/api/admin/me/display-preferences", body);
      await res.json().catch(() => null);
      void qc.invalidateQueries({ queryKey: ["/api/admin/me"] });
      toast({ title: t("settings.myPreferences.savedToProfile"), duration: 1800 });
    } catch {
      // Rull tilbake module-state og hent friske data fra serveren.
      setAdminDisplayPreferences(prev);
      void qc.invalidateQueries({ queryKey: ["/api/admin/me"] });
      toast({
        title: t("settings.myPreferences.saveError"),
        variant: "destructive",
        duration: 2400,
      });
    } finally {
      setSavingPrefs(false);
    }
  };

  const onTimezoneChange = (tz: string) => {
    if (tz === currentTimezone) return;
    void persistDisplayPreferences({ timezone: tz });
  };
  const onDateFormatChange = (fmt: AdminDateFormat) => {
    if (fmt === currentDateFormat) return;
    void persistDisplayPreferences({ dateFormat: fmt });
  };

  // Forhåndsvisning av et fast tidsstempel (lunsj-tid i Oslo, så
  // tidssone-bytte er synlig).
  const previewSample = formatAdminDate(new Date(), { withTime: true });

  // Sørg for at lagrede tidssoner som ikke er i den kuraterte listen
  // også vises som valg (ellers ville selecten "miste" valget).
  const timezoneOptions = ADMIN_TIMEZONE_OPTIONS.includes(currentTimezone)
    ? ADMIN_TIMEZONE_OPTIONS
    : [currentTimezone, ...ADMIN_TIMEZONE_OPTIONS];

  const dateFormatLabel = (f: AdminDateFormat) => {
    // Render hver kandidats faktiske mønster (ikke det aktivt valgte),
    // ellers viser alle knappene samme dato-formatering.
    const sample = formatAdminDate(new Date(2026, 2, 7), {
      format: f,
      timezone: currentTimezone,
    });
    return `${f}  ·  ${sample}`;
  };

  const labelFor = (l: AdminLocale) =>
    l === "nb" ? t("topbar.languageMenu.norwegian") : t("topbar.languageMenu.english");

  const pick = async (locale: AdminLocale) => {
    if (locale === current && inSync) return;
    setAdminLocale(locale);
    if (!user?.id) {
      toast({ title: t("topbar.languageMenu.savedLocal"), duration: 1800 });
      return;
    }
    setSavingLocale(locale);
    try {
      const res = await apiRequest("PATCH", "/api/admin/me/preferred-locale", {
        preferredLocale: locale,
      });
      await res.json().catch(() => null);
      void qc.invalidateQueries({ queryKey: ["/api/admin/me"] });
      toast({ title: t("topbar.languageMenu.savedToProfile"), duration: 1800 });
    } catch {
      toast({ title: t("topbar.languageMenu.savedLocal"), duration: 1800 });
    } finally {
      setSavingLocale(null);
    }
  };

  return (
    <Card
      title={t("settings.myPreferences.title")}
      subtitle={t("settings.myPreferences.subtitle")}
      className="col-span-12"
    >
      <div className="grid grid-cols-12 gap-3 items-start">
        {/* Task #2929 — Profilbilde: vises i admin-headeren og i den
            kunde-vendte chat-widgeten når agenten har overtatt samtalen. */}
        <div className="col-span-4">
          <div className="text-[11px] tracking-wider text-slate-500 uppercase">
            {t("settings.myPreferences.avatarLabel", "Profilbilde")}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {t(
              "settings.myPreferences.avatarHint",
              "Vises i admin-menyen og i chat-vinduet hos kunden når du tar over.",
            )}
          </div>
        </div>
        <div className="col-span-8">
          <div className="flex items-center gap-3">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt=""
                className="w-14 h-14 rounded-md object-cover border border-slate-200 bg-slate-50"
                data-testid="img-avatar-preview"
              />
            ) : (
              <div
                className="w-14 h-14 rounded-md grid place-items-center bg-slate-100 text-slate-500 text-sm font-mono"
                data-testid="placeholder-avatar-preview"
              >
                {initials(user?.name)}
              </div>
            )}
            <div className="flex flex-col gap-1.5">
              <label
                className={`inline-flex items-center justify-center text-xs font-medium px-3 py-1.5 rounded-md border cursor-pointer transition ${
                  savingAvatar || !user?.id
                    ? "border-slate-200 bg-slate-50 text-slate-400 cursor-not-allowed"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                }`}
                data-testid="label-upload-avatar"
              >
                {savingAvatar
                  ? t("common.saving")
                  : avatarUrl
                    ? t("settings.myPreferences.avatarReplace", "Bytt bilde")
                    : t("settings.myPreferences.avatarUpload", "Last opp bilde")}
                <input
                  type="file"
                  accept="image/*"
                  disabled={savingAvatar || !user?.id}
                  onChange={onAvatarFileChange}
                  className="hidden"
                  data-testid="input-avatar-file"
                />
              </label>
              {avatarUrl && (
                <button
                  type="button"
                  onClick={onRemoveAvatar}
                  disabled={savingAvatar}
                  className="inline-flex items-center justify-center text-xs px-3 py-1.5 rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-60"
                  data-testid="btn-remove-avatar"
                >
                  {t("settings.myPreferences.avatarRemove", "Fjern bilde")}
                </button>
              )}
              {!user?.id && (
                <div className="text-[11px] text-slate-500">
                  {t("settings.myPreferences.notSignedIn")}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Task #2935 — Tittel og team: vises i den kunde-vendte chat-
            popoveren under agentens navn (a la Intercom). Begge er valgfrie. */}
        <div className="col-span-4 mt-3 pt-3 border-t border-slate-100">
          <div className="text-[11px] tracking-wider text-slate-500 uppercase">
            {t("settings.myPreferences.profileInfoLabel", "Tittel og team")}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {t(
              "settings.myPreferences.profileInfoHint",
              "Vises i chat-vinduet hos kunden under navnet ditt når du tar over en samtale.",
            )}
          </div>
        </div>
        <div className="col-span-8 mt-3 pt-3 border-t border-slate-100">
          <div className="flex flex-col gap-2 max-w-md">
            <label className="flex flex-col gap-1 text-[12px] text-slate-700">
              <span className="text-[11px] text-slate-500">
                {t("settings.myPreferences.titleField", "Stilling / tittel")}
              </span>
              <input
                type="text"
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                disabled={savingProfileInfo || !user?.id}
                maxLength={120}
                placeholder={t("settings.myPreferences.titlePlaceholder", "F.eks. Kundebehandler")}
                className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700 focus:outline-none focus:ring-1 focus:ring-cyan-500 disabled:opacity-60"
                data-testid="input-profile-title"
              />
            </label>
            <label className="flex flex-col gap-1 text-[12px] text-slate-700">
              <span className="text-[11px] text-slate-500">
                {t("settings.myPreferences.teamField", "Team / avdeling")}
              </span>
              <input
                type="text"
                value={teamDraft}
                onChange={(e) => setTeamDraft(e.target.value)}
                disabled={savingProfileInfo || !user?.id}
                maxLength={120}
                placeholder={t("settings.myPreferences.teamPlaceholder", "F.eks. Support")}
                className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700 focus:outline-none focus:ring-1 focus:ring-cyan-500 disabled:opacity-60"
                data-testid="input-profile-team"
              />
            </label>
            <div>
              <button
                type="button"
                onClick={() => void saveProfileInfo()}
                disabled={savingProfileInfo || !user?.id || !profileInfoDirty}
                className="inline-flex items-center justify-center text-xs font-medium px-3 py-1.5 rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-60 disabled:cursor-not-allowed"
                data-testid="btn-save-profile-info"
              >
                {savingProfileInfo
                  ? t("common.saving")
                  : t("settings.myPreferences.profileInfoSave", "Lagre tittel og team")}
              </button>
            </div>
          </div>
        </div>

        <div className="col-span-4 mt-3 pt-3 border-t border-slate-100">
          <div className="text-[11px] tracking-wider text-slate-500 uppercase">
            {t("topbar.languageMenu.label")}
          </div>
          <div className="text-sm text-slate-800 mt-1" data-testid="text-current-locale">
            {labelFor(current)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {user?.id
              ? inSync
                ? t("settings.myPreferences.savedToProfile")
                : t("settings.myPreferences.localOnly")
              : t("settings.myPreferences.notSignedIn")}
          </div>
        </div>
        <div className="col-span-8">
          <div
            className="inline-flex items-center rounded-md border border-slate-200 overflow-hidden bg-white"
            role="group"
            aria-label={t("topbar.languageMenu.label")}
            data-testid="group-locale-preference"
          >
            {(SUPPORTED_ADMIN_LOCALES as readonly AdminLocale[]).map((loc, idx) => {
              const active = current === loc;
              return (
                <button
                  key={loc}
                  type="button"
                  onClick={() => pick(loc)}
                  aria-pressed={active}
                  disabled={savingLocale !== null}
                  data-testid={`btn-pref-locale-${loc}`}
                  className={`px-3 py-1.5 text-sm transition disabled:opacity-60 ${
                    idx > 0 ? "border-l border-slate-200" : ""
                  } ${
                    active
                      ? "bg-slate-800 text-white"
                      : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                  }`}
                >
                  {labelFor(loc)}
                </button>
              );
            })}
          </div>
          {savingLocale && (
            <div className="text-[11px] text-slate-500 mt-2">{t("common.saving")}</div>
          )}
        </div>

        {/* Task #1672 — Tidssone */}
        <div className="col-span-4 mt-3 pt-3 border-t border-slate-100">
          <div className="text-[11px] tracking-wider text-slate-500 uppercase">
            {t("settings.myPreferences.timezoneLabel")}
          </div>
          <div className="text-sm text-slate-800 mt-1" data-testid="text-current-timezone">
            {currentTimezone}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {t("settings.myPreferences.timezoneHint")}
          </div>
        </div>
        <div className="col-span-8 mt-3 pt-3 border-t border-slate-100">
          <select
            value={currentTimezone}
            onChange={(e) => onTimezoneChange(e.target.value)}
            disabled={savingPrefs}
            data-testid="select-pref-timezone"
            className="w-full max-w-xs rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700 focus:outline-none focus:ring-1 focus:ring-cyan-500 disabled:opacity-60"
          >
            {timezoneOptions.map((tz) => (
              <option key={tz} value={tz}>
                {tz}
              </option>
            ))}
          </select>
        </div>

        {/* Task #1672 — Datoformat */}
        <div className="col-span-4 mt-3 pt-3 border-t border-slate-100">
          <div className="text-[11px] tracking-wider text-slate-500 uppercase">
            {t("settings.myPreferences.dateFormatLabel")}
          </div>
          <div className="text-sm text-slate-800 mt-1" data-testid="text-current-date-format">
            {currentDateFormat}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {t("settings.myPreferences.dateFormatHint")}
          </div>
        </div>
        <div className="col-span-8 mt-3 pt-3 border-t border-slate-100">
          <div
            className="inline-flex flex-wrap items-center rounded-md border border-slate-200 overflow-hidden bg-white"
            role="group"
            aria-label={t("settings.myPreferences.dateFormatLabel")}
            data-testid="group-date-format-preference"
          >
            {ADMIN_DATE_FORMATS.map((fmt, idx) => {
              const active = currentDateFormat === fmt;
              return (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => onDateFormatChange(fmt)}
                  aria-pressed={active}
                  disabled={savingPrefs}
                  data-testid={`btn-pref-date-format-${fmt}`}
                  className={`px-3 py-1.5 text-xs font-mono transition disabled:opacity-60 ${
                    idx > 0 ? "border-l border-slate-200" : ""
                  } ${
                    active
                      ? "bg-slate-800 text-white"
                      : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                  }`}
                >
                  {dateFormatLabel(fmt)}
                </button>
              );
            })}
          </div>
          <div
            className="text-[11px] text-slate-500 mt-2"
            data-testid="text-display-preferences-preview"
          >
            {t("settings.myPreferences.preview")}: <span className="font-mono text-slate-700">{previewSample}</span>
          </div>
          {savingPrefs && (
            <div className="text-[11px] text-slate-500 mt-1">{t("common.saving")}</div>
          )}
        </div>
      </div>
    </Card>
  );
}

// Task #2034 — Drift kan justere CPM (NOK pr. 1000 medlemmer pushet) per
// kanal direkte fra admin-panelet. Endring lagres til
// `system_settings.audience_sync_cpm` via PUT /api/admin/audience-sync-cpm
// og reflekteres umiddelbart i sync-bekreftelses-modalen i Malgrupper
// fordi kostnadsestimatet (`/api/admin/segments/:id/sync-cost-estimate`)
// leser CPM på nytt ved hvert kall.
const AUDIENCE_SYNC_CHANNELS: Array<{ key: keyof Pick<AudienceSyncCpm, "meta" | "google" | "klaviyo" | "tiktok" | "snapchat" | "pinterest">; label: string; sub: string }> = [
  { key: "meta", label: "Meta", sub: "Facebook + Instagram custom audiences" },
  { key: "google", label: "Google", sub: "Google Ads customer match" },
  { key: "klaviyo", label: "Klaviyo", sub: "Lister + segmenter" },
  { key: "tiktok", label: "TikTok", sub: "Custom audiences" },
  { key: "snapchat", label: "Snapchat", sub: "Audience match" },
  { key: "pinterest", label: "Pinterest", sub: "Customer lists" },
];

function MalgruppeSyncCpmCard() {
  const { i18n } = useTranslation();
  const cpmQ = useAudienceSyncCpm();
  const updateMut = useUpdateAudienceSyncCpm();
  const { toast } = useToast();
  const [draft, setDraft] = useState<Partial<Record<typeof AUDIENCE_SYNC_CHANNELS[number]["key"], string>>>({});

  useEffect(() => {
    if (!cpmQ.data) return;
    setDraft({
      meta: String(cpmQ.data.meta),
      google: String(cpmQ.data.google),
      klaviyo: String(cpmQ.data.klaviyo),
      tiktok: String(cpmQ.data.tiktok),
      snapchat: String(cpmQ.data.snapchat),
      pinterest: String(cpmQ.data.pinterest),
    });
  }, [cpmQ.data]);

  const save = async (key: typeof AUDIENCE_SYNC_CHANNELS[number]["key"], raw: string) => {
    if (!cpmQ.data) return;
    const next = Number(raw);
    if (!Number.isFinite(next) || next < 0 || next > 10_000) {
      toast({ title: i18n.t("adminI18n.innstillinger.ugyldigCpm", "Ugyldig CPM"), description: i18n.t("adminI18n.innstillinger.verdiMellom0Og10000Nok", "Verdi må være mellom 0 og 10 000 NOK."), variant: "destructive", duration: 2400 });
      setDraft((d) => ({ ...d, [key]: String(cpmQ.data![key]) }));
      return;
    }
    if (next === cpmQ.data[key]) return;
    try {
      await updateMut.mutateAsync({ [key]: next } as Partial<AudienceSyncCpm>);
      toast({ title: "CPM oppdatert", description: `${key.toUpperCase()}: ${next.toLocaleString("nb-NO")} kr / 1000 medlemmer`, duration: 1800 });
    } catch (err) {
      toast({ title: "Kunne ikke lagre CPM", description: err instanceof Error ? err.message : String(err), variant: "destructive", duration: 2800 });
      setDraft((d) => ({ ...d, [key]: String(cpmQ.data![key]) }));
    }
  };

  return (
    <Card
      title={i18n.t("adminI18n.innstillinger.malgruppeSyncTitle", "Målgruppe-sync · kostnadsestimat")}
      subtitle={i18n.t("adminI18n.innstillinger.malgruppeSyncSubtitle", "NOK pr. 1000 medlemmer pushet til hver kanal — brukes i sync-bekreftelses-modalen på Målgrupper.")}
      className="col-span-12"
      action={
        cpmQ.data?.updatedAt && (
          <span className="text-[11px] text-slate-500" data-testid="text-cpm-updated">
            Sist endret {formatRelative(cpmQ.data.updatedAt)}
            {cpmQ.data.updatedBy ? ` · ${cpmQ.data.updatedBy}` : ""}
          </span>
        )
      }
    >
      {cpmQ.isLoading && <LoadingPanel label="Henter CPM …" />}
      {cpmQ.error && (
        <ErrorBanner title="Kunne ikke hente CPM" detail={describeError(cpmQ.error)} onRetry={() => cpmQ.refetch()} />
      )}
      {cpmQ.data && (
        <div className="grid grid-cols-3 gap-3" data-testid="grid-audience-cpm">
          {AUDIENCE_SYNC_CHANNELS.map((ch) => {
            const value = draft[ch.key] ?? String(cpmQ.data![ch.key]);
            return (
              <div key={ch.key} className="rounded-lg border border-slate-200 bg-white p-3" data-testid={`cell-cpm-${ch.key}`}>
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-sm font-semibold text-slate-800">{ch.label}</div>
                    <div className="text-[11px] text-slate-500">{ch.sub}</div>
                  </div>
                </div>
                <div className="mt-3 flex items-center gap-2">
                  <input
                    type="number"
                    min={0}
                    max={10_000}
                    step={1}
                    value={value}
                    disabled={updateMut.isPending}
                    onChange={(e) => setDraft((d) => ({ ...d, [ch.key]: e.target.value }))}
                    onBlur={(e) => save(ch.key, e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                    }}
                    className="w-24 text-sm border border-slate-200 rounded-md px-2 py-1.5 text-right tabular-nums focus:outline-none focus:ring-1 focus:ring-cyan-400"
                    data-testid={`input-cpm-${ch.key}`}
                  />
                  <span className="text-[11px] text-slate-500">kr / 1000</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
      <div className="text-[11px] text-slate-500 mt-3">
        {i18n.t("adminI18n.innstillinger.endringLagresNote", "Endring lagres når feltet mister fokus eller du trykker Enter. Kostnadsestimatet i sync-bekreftelsen henter alltid den siste verdien fra serveren.")}
      </div>
    </Card>
  );
}

// Task #3101 — Push-sertifikat-onboarding per tenant.
//
// Tre faner (FCM / APNS / Web Push). Hver fane viser status, lar admin
// lime inn credentials og sende test-push til sine egne pårede enheter.
// Lagring kalles via PUT /api/admin/connectors/push/:provider — secrets
// krypteres med AES-256-GCM i `connector_secrets`.
interface PushProviderStatus {
  provider: "fcm" | "apns" | "web_push";
  configured: boolean;
  envFallback: boolean;
  status: string;
  config: Record<string, unknown>;
  lastTestAt: string | null;
  lastTestOk: boolean | null;
  lastTestMessage: string | null;
  secretsPresent: string[];
}

interface PushPruneSettings {
  retentionDays: number;
  failedRetentionDays: number;
  updatedAt?: string;
  updatedBy?: string | null;
}
interface PushPruneLastRun {
  startedAt: string | null;
  finishedAt: string | null;
  status: "completed" | "failed" | "running" | null;
  errorMessage: string | null;
  retentionDays: number | null;
  failedRetentionDays: number | null;
  cutoffAt: string | null;
  failedCutoffAt: string | null;
  deleted: number | null;
  deletedOk: number | null;
  deletedFailed: number | null;
}

function PushVarslerCard() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [tab, setTab] = useState<"fcm" | "apns" | "web_push">("fcm");
  const statusQ = useQuery<{ providers: PushProviderStatus[] }>({
    queryKey: ["/api/admin/connectors/push"],
  });
  const providers = statusQ.data?.providers ?? [];
  const current = providers.find((p) => p.provider === tab);

  // FCM-felt.
  const [fcmJson, setFcmJson] = useState("");
  // APNS-felt.
  const [apnsKey, setApnsKey] = useState("");
  const [apnsKeyId, setApnsKeyId] = useState("");
  const [apnsTeamId, setApnsTeamId] = useState("");
  const [apnsBundleId, setApnsBundleId] = useState("");
  // Web-push-felt.
  const [vapidPub, setVapidPub] = useState("");
  const [vapidPriv, setVapidPriv] = useState("");
  const [vapidSubject, setVapidSubject] = useState("");

  const [busy, setBusy] = useState<"save" | "test" | "delete" | null>(null);

  useEffect(() => {
    // Tøm inputs ved fane-bytte slik at gamle verdier ikke "blør" mellom faner.
    setFcmJson("");
    setApnsKey("");
    setApnsKeyId("");
    setApnsTeamId("");
    setApnsBundleId(
      (current?.config?.default_bundle_id as string | undefined) ?? "",
    );
    setVapidPub("");
    setVapidPriv("");
    setVapidSubject((current?.config?.subject as string | undefined) ?? "");
  }, [tab, current?.config?.default_bundle_id, current?.config?.subject]);

  const refresh = () =>
    qc.invalidateQueries({ queryKey: ["/api/admin/connectors/push"] });

  const save = async () => {
    setBusy("save");
    try {
      let body: Record<string, unknown>;
      if (tab === "fcm") {
        if (fcmJson.trim().length < 20) {
          throw new Error("Lim inn service-account-JSON før du lagrer.");
        }
        body = { serviceAccountJson: fcmJson };
      } else if (tab === "apns") {
        if (!apnsKey.trim() || !apnsKeyId.trim() || !apnsTeamId.trim()) {
          throw new Error("Auth-key, Key ID og Team ID må fylles ut.");
        }
        body = {
          authKey: apnsKey,
          keyId: apnsKeyId.trim(),
          teamId: apnsTeamId.trim(),
          defaultBundleId: apnsBundleId.trim() || null,
        };
      } else {
        if (!vapidPub.trim() || !vapidPriv.trim()) {
          throw new Error("Både public og private VAPID-nøkkel må fylles ut.");
        }
        body = {
          publicKey: vapidPub.trim(),
          privateKey: vapidPriv.trim(),
          subject: vapidSubject.trim() || null,
        };
      }
      const res = await apiRequest("PUT", `/api/admin/connectors/push/${tab}`, body);
      const data = (await res.json().catch(() => ({}))) as { error?: string; reason?: string; message?: string };
      if (data.error) {
        throw new Error(data.reason || data.message || data.error);
      }
      toast({ title: "Push-credentials lagret", duration: 1800 });
      // Nullstill inputs etter vellykket lagring.
      setFcmJson("");
      setApnsKey("");
      setVapidPriv("");
      void refresh();
    } catch (err) {
      toast({
        title: "Kunne ikke lagre",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
        duration: 3200,
      });
    } finally {
      setBusy(null);
    }
  };

  const test = async () => {
    setBusy("test");
    try {
      const res = await apiRequest("POST", `/api/admin/connectors/push/${tab}/test`, {});
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        sent?: number;
        failed?: number;
        deviceResults?: Array<{ deviceId: string; sent: number; failed: number; error?: string }>;
        error?: string;
        message?: string;
      };
      if (data.error) {
        throw new Error(data.message || data.error);
      }
      if (data.ok) {
        toast({
          title: "Test-push levert",
          description: `Sendt til ${data.sent} enhet(er).`,
          duration: 2200,
        });
      } else {
        const reason = data.deviceResults?.find((r) => r.error)?.error ?? "ukjent feil";
        toast({
          title: "Test-push feilet",
          description: `Sent: ${data.sent ?? 0} · Feilet: ${data.failed ?? 0} · ${reason}`,
          variant: "destructive",
          duration: 3600,
        });
      }
      void refresh();
    } catch (err) {
      toast({
        title: "Kunne ikke teste",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
        duration: 3200,
      });
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!current?.configured) return;
    if (!confirm("Fjern tenant-credentials? Push-tjenesten faller tilbake til system-default (env-vars).")) return;
    setBusy("delete");
    try {
      const res = await apiRequest("DELETE", `/api/admin/connectors/push/${tab}`);
      await res.json().catch(() => ({}));
      toast({ title: "Tenant-override fjernet", duration: 1800 });
      void refresh();
    } catch (err) {
      toast({
        title: "Kunne ikke fjerne",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
        duration: 3200,
      });
    } finally {
      setBusy(null);
    }
  };

  const tabs: Array<{ key: typeof tab; label: string }> = [
    { key: "fcm", label: "FCM (Android)" },
    { key: "apns", label: "APNS (iOS)" },
    { key: "web_push", label: "Web Push" },
  ];

  // Task #3133 — Prune-info: retention-innstillinger + siste kjørings-splitt.
  const pruneQ = useQuery<{ settings: PushPruneSettings; lastRun: PushPruneLastRun | null }>({
    queryKey: ["/api/admin/connectors/push/prune-info"],
    staleTime: 60_000,
  });
  const pruneSettings = pruneQ.data?.settings;
  const pruneLastRun = pruneQ.data?.lastRun ?? null;

  const [retentionDaysInput, setRetentionDaysInput] = useState("");
  const [failedRetentionDaysInput, setFailedRetentionDaysInput] = useState("");
  const [savingPrune, setSavingPrune] = useState(false);

  useEffect(() => {
    if (pruneSettings) {
      setRetentionDaysInput(String(pruneSettings.retentionDays));
      setFailedRetentionDaysInput(String(pruneSettings.failedRetentionDays));
    }
  }, [pruneSettings]);

  const savePruneSettings = async () => {
    const retentionDays = parseInt(retentionDaysInput, 10);
    const failedRetentionDays = parseInt(failedRetentionDaysInput, 10);
    if (!Number.isFinite(retentionDays) || !Number.isFinite(failedRetentionDays)) {
      toast({ title: "Ugyldig verdi — skriv inn hele tall", variant: "destructive", duration: 2400 });
      return;
    }
    setSavingPrune(true);
    try {
      const res = await apiRequest("PUT", "/api/admin/connectors/push/prune-settings", {
        retentionDays,
        failedRetentionDays,
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
      if (data.error) throw new Error(data.message || data.error);
      toast({ title: "Retention-innstillinger lagret", duration: 1800 });
      void qc.invalidateQueries({ queryKey: ["/api/admin/connectors/push/prune-info"] });
    } catch (err) {
      toast({
        title: "Kunne ikke lagre",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
        duration: 3200,
      });
    } finally {
      setSavingPrune(false);
    }
  };

  // Task #3107 — Siste leveringer pr provider. Polles hvert 30s slik at
  // admin ser nye feil dukke opp uten å måtte reloade siden.
  const deliveriesQ = useQuery<{
    provider: string;
    failed24h: number;
    deliveries: Array<{
      id: string;
      status: "ok" | "failed" | "skipped";
      deviceId: string | null;
      userId: string | null;
      errorCode: string | null;
      errorMessage: string | null;
      createdAt: string;
    }>;
    total?: number;
  }>({
    queryKey: [`/api/admin/connectors/push/${tab}/deliveries`],
    refetchInterval: 30_000,
  });
  const failed24h = deliveriesQ.data?.failed24h ?? 0;
  const deliveries = deliveriesQ.data?.deliveries ?? [];

  // Task #3119 — full historikk-modal.
  const [historyOpen, setHistoryOpen] = useState(false);
  const deliveryStatusTone = (s: string): "ok" | "warn" | "neutral" => {
    if (s === "ok") return "ok";
    if (s === "failed") return "warn";
    return "neutral";
  };

  const statusTone = (p?: PushProviderStatus): "ok" | "warn" | "neutral" => {
    if (!p) return "neutral";
    if (p.configured) return "ok";
    if (p.envFallback) return "warn";
    return "neutral";
  };
  const statusLabel = (p?: PushProviderStatus) => {
    if (!p) return "—";
    if (p.configured) return "Konfigurert";
    if (p.envFallback) return "Systemdefault";
    return "Ikke konfigurert";
  };

  return (
    <Card
      title="Push-varsler"
      subtitle="Lim inn sertifikater så native app-er og web-push kan motta varsler fra denne tenanten."
      className="col-span-12"
    >
      {statusQ.isLoading && <LoadingPanel label="Henter push-status …" />}
      {statusQ.error && (
        <ErrorBanner
          title="Kunne ikke hente push-status"
          detail={describeError(statusQ.error)}
          onRetry={() => statusQ.refetch()}
        />
      )}
      {!statusQ.isLoading && (
        <>
          <div className="grid grid-cols-3 gap-3 mb-4" data-testid="grid-push-status">
            {providers.map((p) => (
              <div
                key={p.provider}
                className="rounded-lg border border-slate-200 bg-white p-3"
                data-testid={`row-push-status-${p.provider}`}
              >
                <div className="flex items-center justify-between">
                  <div className="text-sm font-semibold text-slate-800">
                    {p.provider === "fcm" ? "FCM" : p.provider === "apns" ? "APNS" : "Web Push"}
                  </div>
                  <StatusPill tone={statusTone(p)}>{statusLabel(p)}</StatusPill>
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  {p.lastTestAt ? (
                    <>
                      Sist test: {formatRelative(p.lastTestAt)} ·{" "}
                      <span className={p.lastTestOk ? "text-emerald-600" : "text-red-600"}>
                        {p.lastTestOk ? "OK" : "Feil"}
                      </span>
                    </>
                  ) : (
                    "Ingen test kjørt"
                  )}
                </div>
                {p.lastTestMessage && !p.lastTestOk && (
                  <div className="text-[11px] text-red-600 mt-1 truncate" title={p.lastTestMessage}>
                    {p.lastTestMessage}
                  </div>
                )}
                {p.provider === tab && failed24h > 0 && (
                  <div
                    className="text-[11px] text-red-600 mt-1 font-medium"
                    data-testid={`text-push-failed-24h-${p.provider}`}
                  >
                    {failed24h} feilet siste 24t
                  </div>
                )}
              </div>
            ))}
          </div>

          <div
            className="inline-flex items-center rounded-md border border-slate-200 overflow-hidden bg-white mb-3"
            role="tablist"
            data-testid="tabs-push-provider"
          >
            {tabs.map((tb, idx) => (
              <button
                key={tb.key}
                type="button"
                role="tab"
                aria-selected={tab === tb.key}
                onClick={() => setTab(tb.key)}
                className={`px-3 py-1.5 text-sm transition ${idx > 0 ? "border-l border-slate-200" : ""} ${
                  tab === tb.key ? "bg-slate-800 text-white" : "text-slate-600 hover:bg-slate-50"
                }`}
                data-testid={`tab-push-${tb.key}`}
              >
                {tb.label}
              </button>
            ))}
          </div>

          {tab === "fcm" && (
            <div className="space-y-2">
              <label className="block text-[11px] uppercase tracking-wider text-slate-500">
                Firebase service-account JSON
              </label>
              <textarea
                value={fcmJson}
                onChange={(e) => setFcmJson(e.target.value)}
                rows={8}
                disabled={busy !== null}
                placeholder='{ "type": "service_account", "project_id": "...", "private_key": "-----BEGIN PRIVATE KEY-----\n..." }'
                className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-mono text-slate-700 focus:outline-none focus:ring-1 focus:ring-cyan-500"
                data-testid="textarea-fcm-json"
              />
              <div className="text-[11px] text-slate-500">
                Hentes fra Firebase Console → Project settings → Service accounts → Generate new private key.
              </div>
            </div>
          )}

          {tab === "apns" && (
            <div className="grid grid-cols-2 gap-3">
              <label className="col-span-2 flex flex-col gap-1 text-[12px] text-slate-700">
                <span className="text-[11px] uppercase tracking-wider text-slate-500">APNS auth-key (.p8 PEM)</span>
                <textarea
                  value={apnsKey}
                  onChange={(e) => setApnsKey(e.target.value)}
                  rows={6}
                  disabled={busy !== null}
                  placeholder="-----BEGIN PRIVATE KEY-----&#10;...&#10;-----END PRIVATE KEY-----"
                  className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-mono text-slate-700 focus:outline-none focus:ring-1 focus:ring-cyan-500"
                  data-testid="textarea-apns-key"
                />
              </label>
              <label className="flex flex-col gap-1 text-[12px] text-slate-700">
                <span className="text-[11px] uppercase tracking-wider text-slate-500">Key ID</span>
                <input
                  type="text"
                  value={apnsKeyId}
                  onChange={(e) => setApnsKeyId(e.target.value)}
                  disabled={busy !== null}
                  placeholder="ABCDE12345"
                  className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-cyan-500"
                  data-testid="input-apns-key-id"
                />
              </label>
              <label className="flex flex-col gap-1 text-[12px] text-slate-700">
                <span className="text-[11px] uppercase tracking-wider text-slate-500">Team ID</span>
                <input
                  type="text"
                  value={apnsTeamId}
                  onChange={(e) => setApnsTeamId(e.target.value)}
                  disabled={busy !== null}
                  placeholder="A1B2C3D4E5"
                  className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-cyan-500"
                  data-testid="input-apns-team-id"
                />
              </label>
              <label className="col-span-2 flex flex-col gap-1 text-[12px] text-slate-700">
                <span className="text-[11px] uppercase tracking-wider text-slate-500">Default bundle ID (valgfritt)</span>
                <input
                  type="text"
                  value={apnsBundleId}
                  onChange={(e) => setApnsBundleId(e.target.value)}
                  disabled={busy !== null}
                  placeholder="no.matrixcore.app"
                  className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-cyan-500"
                  data-testid="input-apns-bundle"
                />
              </label>
              <div className="col-span-2 text-[11px] text-slate-500">
                Hentes fra Apple Developer → Keys → opprett en APNs-nøkkel og last ned .p8-filen.
              </div>
            </div>
          )}

          {tab === "web_push" && (
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1 text-[12px] text-slate-700">
                <span className="text-[11px] uppercase tracking-wider text-slate-500">VAPID public key</span>
                <input
                  type="text"
                  value={vapidPub}
                  onChange={(e) => setVapidPub(e.target.value)}
                  disabled={busy !== null}
                  className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-mono focus:outline-none focus:ring-1 focus:ring-cyan-500"
                  data-testid="input-vapid-public"
                />
              </label>
              <label className="flex flex-col gap-1 text-[12px] text-slate-700">
                <span className="text-[11px] uppercase tracking-wider text-slate-500">VAPID private key</span>
                <input
                  type="password"
                  value={vapidPriv}
                  onChange={(e) => setVapidPriv(e.target.value)}
                  disabled={busy !== null}
                  className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-mono focus:outline-none focus:ring-1 focus:ring-cyan-500"
                  data-testid="input-vapid-private"
                />
              </label>
              <label className="col-span-2 flex flex-col gap-1 text-[12px] text-slate-700">
                <span className="text-[11px] uppercase tracking-wider text-slate-500">Subject (mailto/URL)</span>
                <input
                  type="text"
                  value={vapidSubject}
                  onChange={(e) => setVapidSubject(e.target.value)}
                  disabled={busy !== null}
                  placeholder="mailto:noreply@matrixcore.app"
                  className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-cyan-500"
                  data-testid="input-vapid-subject"
                />
              </label>
              <div className="col-span-2 text-[11px] text-slate-500">
                Generer med <span className="font-mono">npx web-push generate-vapid-keys</span>. Privat-nøkkelen lagres aldri i klartekst.
              </div>
            </div>
          )}

          <div className="mt-4 flex items-center gap-2">
            <button
              type="button"
              onClick={() => void save()}
              disabled={busy !== null}
              className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5 disabled:opacity-60`}
              data-testid={`btn-save-push-${tab}`}
            >
              {busy === "save" ? "Lagrer …" : "Lagre"}
            </button>
            <button
              type="button"
              onClick={() => void test()}
              disabled={busy !== null}
              className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 disabled:opacity-60"
              data-testid={`btn-test-push-${tab}`}
            >
              {busy === "test" ? "Sender …" : "Send test-push"}
            </button>
            {current?.configured && (
              <button
                type="button"
                onClick={() => void remove()}
                disabled={busy !== null}
                className="text-sm border border-red-200 text-red-600 rounded-md px-3 py-1.5 hover:bg-red-50 disabled:opacity-60"
                data-testid={`btn-remove-push-${tab}`}
              >
                {busy === "delete" ? "Fjerner …" : "Fjern override"}
              </button>
            )}
            <div className="ml-auto text-[11px] text-slate-500">
              {current?.configured
                ? `Krypterte felt lagret: ${current.secretsPresent.join(", ")}`
                : current?.envFallback
                  ? "Faller tilbake til system-default (env-vars)"
                  : "Ingen credentials registrert"}
            </div>
          </div>

          {/* Task #3107 — Siste leveringer pr provider. */}
          <div className="mt-5 pt-4 border-t border-slate-100" data-testid={`section-push-deliveries-${tab}`}>
            <div className="flex items-center justify-between mb-2">
              <div>
                <div className="text-sm font-semibold text-slate-800">Siste leveringer</div>
                <div className="text-[11px] text-slate-500">
                  Siste 20 push-forsøk for {tab === "fcm" ? "FCM" : tab === "apns" ? "APNS" : "Web Push"}. Oppdateres hvert 30. sekund.
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setHistoryOpen(true)}
                  className="text-[11px] border border-slate-200 rounded-md px-2 py-1 hover:bg-slate-50"
                  data-testid={`btn-open-history-${tab}`}
                >
                  Se all historikk
                </button>
                <button
                  type="button"
                  onClick={() => void deliveriesQ.refetch()}
                  disabled={deliveriesQ.isFetching}
                  className="text-[11px] border border-slate-200 rounded-md px-2 py-1 hover:bg-slate-50 disabled:opacity-60"
                  data-testid={`btn-refresh-deliveries-${tab}`}
                >
                  {deliveriesQ.isFetching ? "Henter …" : "Oppdater"}
                </button>
              </div>
            </div>
            {deliveriesQ.isLoading ? (
              <div className="text-[12px] text-slate-500">Henter leveringer …</div>
            ) : deliveriesQ.error ? (
              <div className="text-[12px] text-red-600" data-testid={`text-deliveries-error-${tab}`}>
                Kunne ikke hente leveringer: {describeError(deliveriesQ.error)}
              </div>
            ) : deliveries.length === 0 ? (
              <div className="text-[12px] text-slate-500" data-testid={`text-deliveries-empty-${tab}`}>
                Ingen registrerte leveringer ennå.
              </div>
            ) : (
              <div className="overflow-hidden rounded-md border border-slate-200 bg-white">
                <table className="w-full text-[12px]" data-testid={`table-deliveries-${tab}`}>
                  <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="text-left px-3 py-1.5 font-medium">Tid</th>
                      <th className="text-left px-3 py-1.5 font-medium">Mottaker</th>
                      <th className="text-left px-3 py-1.5 font-medium">Status</th>
                      <th className="text-left px-3 py-1.5 font-medium">Feilkode</th>
                    </tr>
                  </thead>
                  <tbody>
                    {deliveries.map((d) => (
                      <tr
                        key={d.id}
                        className="border-t border-slate-100"
                        data-testid={`row-delivery-${d.id}`}
                      >
                        <td className="px-3 py-1.5 text-slate-600 whitespace-nowrap" title={d.createdAt}>
                          {formatRelative(d.createdAt)}
                        </td>
                        <td className="px-3 py-1.5 text-slate-700 font-mono truncate max-w-[200px]" title={d.deviceId ?? ""}>
                          {d.deviceId ? d.deviceId.slice(0, 12) + "…" : "—"}
                        </td>
                        <td className="px-3 py-1.5">
                          <StatusPill tone={deliveryStatusTone(d.status)}>
                            {d.status === "ok" ? "Levert" : d.status === "failed" ? "Feilet" : "Hoppet over"}
                          </StatusPill>
                        </td>
                        <td className="px-3 py-1.5 text-slate-600 font-mono">
                          {d.errorCode ? (
                            <span
                              className={d.status === "failed" ? "text-red-600" : "text-slate-500"}
                              title={d.errorMessage ?? d.errorCode}
                            >
                              {d.errorCode}
                            </span>
                          ) : (
                            "—"
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {historyOpen && (
            <PushDeliveriesHistoryModal
              provider={tab}
              onClose={() => setHistoryOpen(false)}
            />
          )}

          {/* Task #3133 — Logg-rensing: retention-innstillinger og siste kjørings-splitt. */}
          <div className="mt-5 pt-4 border-t border-slate-100" data-testid="section-push-prune">
            <div className="text-sm font-semibold text-slate-800 mb-1">Logg-rensing</div>
            <div className="text-[11px] text-slate-500 mb-3">
              Nattlig sletting av gamle push-leveringsrader. Vellykkede (ok/skipped) slettes etter standard-retention, feilede beholdes lenger.
            </div>

            {/* Siste kjøring-splitt */}
            {pruneLastRun && (
              <div
                className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2.5 mb-3 grid grid-cols-2 gap-x-4 gap-y-1 text-[12px]"
                data-testid="box-prune-last-run"
              >
                <div className="col-span-2 flex items-center justify-between mb-0.5">
                  <span className="font-medium text-slate-700">Siste kjøring</span>
                  <StatusPill
                    tone={
                      pruneLastRun.status === "completed"
                        ? "ok"
                        : pruneLastRun.status === "failed"
                          ? "warn"
                          : "neutral"
                    }
                  >
                    {pruneLastRun.status === "completed"
                      ? "Fullført"
                      : pruneLastRun.status === "failed"
                        ? "Feilet"
                        : pruneLastRun.status === "running"
                          ? "Kjører"
                          : "—"}
                  </StatusPill>
                </div>
                {pruneLastRun.finishedAt && (
                  <div className="col-span-2 text-slate-500 text-[11px] mb-1">
                    {formatRelative(pruneLastRun.finishedAt)}
                  </div>
                )}
                <div className="flex flex-col gap-0.5">
                  <span className="text-[11px] uppercase tracking-wider text-slate-400">Ok/hoppet over</span>
                  <span
                    className="font-semibold text-emerald-700"
                    data-testid="text-prune-deleted-ok"
                  >
                    {pruneLastRun.deletedOk ?? "—"} rader slettet
                  </span>
                  {pruneLastRun.retentionDays != null && (
                    <span className="text-[11px] text-slate-400">
                      Retention: {pruneLastRun.retentionDays} dager
                    </span>
                  )}
                </div>
                <div className="flex flex-col gap-0.5">
                  <span className="text-[11px] uppercase tracking-wider text-slate-400">Feilede</span>
                  <span
                    className="font-semibold text-red-600"
                    data-testid="text-prune-deleted-failed"
                  >
                    {pruneLastRun.deletedFailed ?? "—"} rader slettet
                  </span>
                  {pruneLastRun.failedRetentionDays != null && (
                    <span className="text-[11px] text-slate-400">
                      Retention: {pruneLastRun.failedRetentionDays} dager
                    </span>
                  )}
                </div>
                {pruneLastRun.status === "failed" && pruneLastRun.errorMessage && (
                  <div className="col-span-2 text-[11px] text-red-600 mt-1 truncate" title={pruneLastRun.errorMessage}>
                    {pruneLastRun.errorMessage}
                  </div>
                )}
              </div>
            )}
            {!pruneLastRun && !pruneQ.isLoading && (
              <div className="text-[12px] text-slate-500 mb-3" data-testid="text-prune-no-run">
                Ingen kjøring registrert ennå.
              </div>
            )}

            {/* Retention-konfig */}
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1 text-[12px] text-slate-700">
                <span className="text-[11px] uppercase tracking-wider text-slate-500">
                  Standard-retention (ok/skipped, dager)
                </span>
                <input
                  type="number"
                  min={7}
                  max={365}
                  value={retentionDaysInput}
                  onChange={(e) => setRetentionDaysInput(e.target.value)}
                  disabled={savingPrune}
                  className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-cyan-500 disabled:opacity-60"
                  data-testid="input-prune-retention-days"
                />
              </label>
              <label className="flex flex-col gap-1 text-[12px] text-slate-700">
                <span className="text-[11px] uppercase tracking-wider text-slate-500">
                  Feil-retention (failed, dager)
                </span>
                <input
                  type="number"
                  min={7}
                  max={365}
                  value={failedRetentionDaysInput}
                  onChange={(e) => setFailedRetentionDaysInput(e.target.value)}
                  disabled={savingPrune}
                  className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-cyan-500 disabled:opacity-60"
                  data-testid="input-prune-failed-retention-days"
                />
              </label>
              <div className="col-span-2 text-[11px] text-slate-500">
                Gyldige verdier: 7–365. Feil-retention klampes opp til minst standard-retention. Standard: 30 / 90 dager.
              </div>
              <div className="col-span-2">
                <button
                  type="button"
                  onClick={() => void savePruneSettings()}
                  disabled={savingPrune}
                  className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5 disabled:opacity-60`}
                  data-testid="btn-save-prune-settings"
                >
                  {savingPrune ? "Lagrer …" : "Lagre retention"}
                </button>
              </div>
            </div>
          </div>
        </>
      )}
    </Card>
  );
}

interface PushDeliveryRow {
  id: string;
  status: "ok" | "failed" | "skipped";
  deviceId: string | null;
  userId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
}

const PAGE_SIZE = 50;

function PushDeliveriesHistoryModal({
  provider,
  onClose,
}: {
  provider: "fcm" | "apns" | "web_push";
  onClose: () => void;
}) {
  const { toast } = useToast();
  const [deviceId, setDeviceId] = useState("");
  const [userId, setUserId] = useState("");
  const [status, setStatus] = useState<"" | "ok" | "failed" | "skipped">("");
  const [errorCode, setErrorCode] = useState("");
  const [since, setSince] = useState<"" | "24h" | "7d" | "30d" | "all">("7d");
  const [q, setQ] = useState("");
  const [offset, setOffset] = useState(0);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const sinceIso = useMemo(() => {
    if (since === "" || since === "all") return undefined;
    const ms =
      since === "24h" ? 24 * 3600_000 : since === "7d" ? 7 * 86400_000 : 30 * 86400_000;
    return new Date(Date.now() - ms).toISOString();
  }, [since]);

  const buildQuery = (extra?: Record<string, string>) => {
    const p = new URLSearchParams();
    if (deviceId.trim()) p.set("deviceId", deviceId.trim());
    if (userId.trim()) p.set("userId", userId.trim());
    if (status) p.set("status", status);
    if (errorCode.trim()) p.set("errorCode", errorCode.trim());
    if (sinceIso) p.set("since", sinceIso);
    if (q.trim()) p.set("q", q.trim());
    if (extra) for (const [k, v] of Object.entries(extra)) p.set(k, v);
    return p;
  };

  const params = buildQuery({
    limit: String(PAGE_SIZE),
    offset: String(offset),
  });

  const historyQ = useQuery<{
    deliveries: PushDeliveryRow[];
    total: number;
    limit: number;
    offset: number;
    hasMore: boolean;
  }>({
    queryKey: [
      `/api/admin/connectors/push/${provider}/deliveries`,
      params.toString(),
    ],
    queryFn: async () => {
      const res = await apiRequest(
        "GET",
        `/api/admin/connectors/push/${provider}/deliveries?${params.toString()}`,
      );
      return res.json();
    },
  });

  // Reset offset når filtre endrer seg.
  useEffect(() => {
    setOffset(0);
  }, [deviceId, userId, status, errorCode, since, q]);

  const exportCsv = async () => {
    setExporting(true);
    try {
      const csvParams = buildQuery({ format: "csv" });
      const res = await apiRequest(
        "GET",
        `/api/admin/connectors/push/${provider}/deliveries?${csvParams.toString()}`,
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `push-deliveries-${provider}-${new Date()
        .toISOString()
        .replace(/[:.]/g, "-")}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast({ title: "CSV-eksport startet", duration: 1800 });
    } catch (err) {
      toast({
        title: "Kunne ikke eksportere",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
        duration: 3200,
      });
    } finally {
      setExporting(false);
    }
  };

  const rows = historyQ.data?.deliveries ?? [];
  const total = historyQ.data?.total ?? 0;
  const hasMore = historyQ.data?.hasMore ?? false;
  const providerLabel =
    provider === "fcm" ? "FCM" : provider === "apns" ? "APNS" : "Web Push";

  return (
    <div
      className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
      onClick={onClose}
      data-testid={`modal-push-history-${provider}`}
    >
      <div
        className="bg-white rounded-lg shadow-xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3 border-b border-slate-200">
          <div>
            <div className="text-base font-semibold text-slate-800">
              Push-leveringshistorikk — {providerLabel}
            </div>
            <div className="text-[11px] text-slate-500">
              Filtrer og søk i hele historikken. CSV-eksport tar med inntil 10 000 rader for revisjon.
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-500 hover:text-slate-800 text-xl leading-none px-2"
            data-testid={`btn-close-history-${provider}`}
            aria-label="Lukk"
          >
            ×
          </button>
        </div>

        <div className="px-5 py-3 border-b border-slate-100 grid grid-cols-12 gap-2 text-[12px]">
          <label className="col-span-3 flex flex-col gap-1">
            <span className="text-[10px] uppercase tracking-wider text-slate-500">Device-ID</span>
            <input
              type="text"
              value={deviceId}
              onChange={(e) => setDeviceId(e.target.value)}
              placeholder="device_…"
              className="rounded-md border border-slate-200 px-2 py-1 font-mono text-xs"
              data-testid={`input-history-device-${provider}`}
            />
          </label>
          <label className="col-span-3 flex flex-col gap-1">
            <span className="text-[10px] uppercase tracking-wider text-slate-500">Bruker-ID</span>
            <input
              type="text"
              value={userId}
              onChange={(e) => setUserId(e.target.value)}
              placeholder="user_…"
              className="rounded-md border border-slate-200 px-2 py-1 font-mono text-xs"
              data-testid={`input-history-user-${provider}`}
            />
          </label>
          <label className="col-span-2 flex flex-col gap-1">
            <span className="text-[10px] uppercase tracking-wider text-slate-500">Status</span>
            <select
              value={status}
              onChange={(e) =>
                setStatus(e.target.value as "" | "ok" | "failed" | "skipped")
              }
              className="rounded-md border border-slate-200 px-2 py-1 text-xs bg-white"
              data-testid={`select-history-status-${provider}`}
            >
              <option value="">Alle</option>
              <option value="ok">Levert</option>
              <option value="failed">Feilet</option>
              <option value="skipped">Hoppet over</option>
            </select>
          </label>
          <label className="col-span-2 flex flex-col gap-1">
            <span className="text-[10px] uppercase tracking-wider text-slate-500">Feilkode</span>
            <input
              type="text"
              value={errorCode}
              onChange={(e) => setErrorCode(e.target.value)}
              placeholder="fcm_404"
              className="rounded-md border border-slate-200 px-2 py-1 font-mono text-xs"
              data-testid={`input-history-error-${provider}`}
            />
          </label>
          <label className="col-span-2 flex flex-col gap-1">
            <span className="text-[10px] uppercase tracking-wider text-slate-500">Periode</span>
            <select
              value={since}
              onChange={(e) =>
                setSince(e.target.value as "" | "24h" | "7d" | "30d" | "all")
              }
              className="rounded-md border border-slate-200 px-2 py-1 text-xs bg-white"
              data-testid={`select-history-since-${provider}`}
            >
              <option value="24h">Siste 24t</option>
              <option value="7d">Siste 7 dager</option>
              <option value="30d">Siste 30 dager</option>
              <option value="all">All historikk</option>
            </select>
          </label>
          <label className="col-span-9 flex flex-col gap-1">
            <span className="text-[10px] uppercase tracking-wider text-slate-500">
              Fritekst-søk (device, bruker, feilkode, melding)
            </span>
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Søk …"
              className="rounded-md border border-slate-200 px-2 py-1 text-sm"
              data-testid={`input-history-search-${provider}`}
            />
          </label>
          <div className="col-span-3 flex items-end justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setDeviceId("");
                setUserId("");
                setStatus("");
                setErrorCode("");
                setSince("7d");
                setQ("");
              }}
              className="text-[12px] border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50"
              data-testid={`btn-history-reset-${provider}`}
            >
              Nullstill
            </button>
            <button
              type="button"
              onClick={() => void exportCsv()}
              disabled={exporting}
              className="text-[12px] bg-slate-800 text-white rounded-md px-3 py-1.5 hover:bg-slate-700 disabled:opacity-60"
              data-testid={`btn-history-export-${provider}`}
            >
              {exporting ? "Eksporterer …" : "Eksporter CSV"}
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto px-5 py-3">
          {historyQ.isLoading ? (
            <div className="text-[12px] text-slate-500">Henter historikk …</div>
          ) : historyQ.error ? (
            <div className="text-[12px] text-red-600" data-testid={`text-history-error-${provider}`}>
              Kunne ikke hente historikk: {describeError(historyQ.error)}
            </div>
          ) : rows.length === 0 ? (
            <div className="text-[12px] text-slate-500" data-testid={`text-history-empty-${provider}`}>
              Ingen treff for valgte filtre.
            </div>
          ) : (
            <div className="overflow-hidden rounded-md border border-slate-200">
              <table className="w-full text-[12px]" data-testid={`table-history-${provider}`}>
                <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500 sticky top-0">
                  <tr>
                    <th className="text-left px-3 py-1.5 font-medium">Tid</th>
                    <th className="text-left px-3 py-1.5 font-medium">Device-ID</th>
                    <th className="text-left px-3 py-1.5 font-medium">Bruker</th>
                    <th className="text-left px-3 py-1.5 font-medium">Status</th>
                    <th className="text-left px-3 py-1.5 font-medium">Feilkode</th>
                    <th className="text-left px-3 py-1.5 font-medium">Feilmelding</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((d) => (
                    <tr
                      key={d.id}
                      className="border-t border-slate-100"
                      data-testid={`row-history-${d.id}`}
                    >
                      <td className="px-3 py-1.5 text-slate-600 whitespace-nowrap" title={d.createdAt}>
                        {formatRelative(d.createdAt)}
                      </td>
                      <td className="px-3 py-1.5 font-mono text-slate-700 truncate max-w-[180px]" title={d.deviceId ?? ""}>
                        {d.deviceId ?? "—"}
                      </td>
                      <td className="px-3 py-1.5 font-mono text-slate-700 truncate max-w-[160px]" title={d.userId ?? ""}>
                        {d.userId ?? "—"}
                      </td>
                      <td className="px-3 py-1.5">
                        <StatusPill
                          tone={
                            d.status === "ok" ? "ok" : d.status === "failed" ? "warn" : "neutral"
                          }
                        >
                          {d.status === "ok"
                            ? "Levert"
                            : d.status === "failed"
                              ? "Feilet"
                              : "Hoppet over"}
                        </StatusPill>
                      </td>
                      <td className="px-3 py-1.5 font-mono text-slate-600">
                        {d.errorCode ?? "—"}
                      </td>
                      <td
                        className="px-3 py-1.5 text-slate-600 truncate max-w-[280px]"
                        title={d.errorMessage ?? ""}
                      >
                        {d.errorMessage ?? "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between px-5 py-3 border-t border-slate-200 text-[12px] text-slate-600">
          <div data-testid={`text-history-count-${provider}`}>
            Viser {rows.length === 0 ? 0 : offset + 1}–{offset + rows.length} av {total}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
              disabled={offset === 0 || historyQ.isFetching}
              className="border border-slate-200 rounded-md px-3 py-1 hover:bg-slate-50 disabled:opacity-50"
              data-testid={`btn-history-prev-${provider}`}
            >
              Forrige
            </button>
            <button
              type="button"
              onClick={() => setOffset(offset + PAGE_SIZE)}
              disabled={!hasMore || historyQ.isFetching}
              className="border border-slate-200 rounded-md px-3 py-1 hover:bg-slate-50 disabled:opacity-50"
              data-testid={`btn-history-next-${provider}`}
            >
              Neste
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function PlatformModeBryter() {
  const { t } = useTranslation();
  const platformLabel = (v: "woo_only" | "hybrid" | "standalone"): { label: string; desc: string } => {
    if (v === "woo_only") return { label: t("settings.platformMode.wooLabel"), desc: t("settings.platformMode.wooDesc") };
    if (v === "hybrid") return { label: t("settings.platformMode.hybridLabel"), desc: t("settings.platformMode.hybridDesc") };
    return { label: t("settings.platformMode.standaloneLabel"), desc: t("settings.platformMode.standaloneDesc") };
  };
  const [mode, setMode] = useState<"woo_only" | "hybrid" | "standalone" | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/setup/health", { credentials: "include" });
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled && data?.platformMode) setMode(data.platformMode);
        else if (!cancelled) setMode("hybrid");
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const save = async (next: "woo_only" | "hybrid" | "standalone") => {
    setSaving(true); setError(null);
    try {
      await apiRequest("PATCH", "/api/admin/system-settings", { platform_mode: { mode: next } });
      setMode(next);
      setSavedAt(Date.now());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card title={t("settings.platformMode.title")} subtitle={t("settings.platformMode.subtitle")} className="col-span-12"
      action={savedAt && <span className="text-[11px] text-emerald-600">{t("settings.saved")}</span>}
    >
      <div className="grid grid-cols-3 gap-3">
        {PLATFORM_MODE_VALUES.map((value) => {
          const opt = platformLabel(value);
          return (
            <button
              key={value}
              type="button"
              disabled={saving}
              onClick={() => save(value)}
              className={`text-left rounded-lg border p-4 transition disabled:opacity-50 ${
                mode === value
                  ? "border-cyan-400 bg-cyan-50"
                  : "border-slate-200 hover:border-cyan-300 bg-white"
              }`}
              data-testid={`btn-platform-mode-${value}`}
            >
              <div className="flex items-center gap-2">
                <div className="text-sm font-semibold text-slate-800">{opt.label}</div>
                {mode === value && <StatusPill tone="ok">{t("settings.platformMode.active")}</StatusPill>}
              </div>
              <div className="text-[12px] text-slate-500 mt-1">{opt.desc}</div>
              <div className="text-[11px] text-slate-400 mt-2 font-mono">{value}</div>
            </button>
          );
        })}
      </div>
      {error && <div className="text-[12px] text-red-600 mt-2" data-testid="text-platform-error">{error}</div>}
      {mode === null && <div className="text-[12px] text-slate-500 mt-2">{t("settings.loading")}</div>}
    </Card>
  );
}

function AutoFyllAiKoCard() {
  const { t } = useTranslation();
  const settingsQ = useContentAutoFillSettings();
  const todayQ = useContentAutoFillToday();
  const qc = useQueryClient();
  const [draft, setDraft] = useState<ContentAutoFillSettingsDto | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  useEffect(() => {
    if (settingsQ.data && draft === null) setDraft(settingsQ.data);
  }, [settingsQ.data, draft]);

  const save = async (patch: Partial<ContentAutoFillSettingsDto>) => {
    setSaving(true); setError(null);
    try {
      const updated = await apiRequest("PATCH", "/api/admin/content/autofill/settings", patch);
      const json = (await updated.json()) as ContentAutoFillSettingsDto;
      setDraft(json);
      setSavedAt(Date.now());
      void qc.invalidateQueries({ queryKey: ["/api/admin/content/autofill/settings"] });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  if (settingsQ.isLoading || !draft) {
    return (
      <Card title={t("settings.autofill.title")} subtitle={t("settings.autofill.subtitleShort")} className="col-span-12">
        <div className="text-[12px] text-slate-500">{t("settings.loading")}</div>
      </Card>
    );
  }
  if (settingsQ.error) {
    return (
      <Card title={t("settings.autofill.title")} subtitle={t("settings.autofill.subtitleShort")} className="col-span-12">
        <div className="text-[12px] text-red-600">{t("settings.autofill.loadError")}</div>
      </Card>
    );
  }

  const sources = draft.sourcesEnabled || {};
  const sourceLabels: Array<{ key: "seoGap" | "clusterGap" | "seasonal"; label: string; desc: string }> = [
    { key: "seoGap", label: t("settings.autofill.sourceSeoLabel"), desc: t("settings.autofill.sourceSeoDesc") },
    { key: "clusterGap", label: t("settings.autofill.sourceClusterLabel"), desc: t("settings.autofill.sourceClusterDesc") },
    { key: "seasonal", label: t("settings.autofill.sourceSeasonalLabel"), desc: t("settings.autofill.sourceSeasonalDesc") },
  ];

  return (
    <Card
      title={t("settings.autofill.title")}
      subtitle={t("settings.autofill.subtitle")}
      className="col-span-12"
      action={
        <div className="flex items-center gap-2">
          {todayQ.data && (
            <span className="text-[11px] text-slate-500" data-testid="text-autofill-today-count">
              {t("settings.autofill.today")} <span className="font-semibold text-slate-700">{todayQ.data.count}</span>
            </span>
          )}
          {savedAt && <span className="text-[11px] text-emerald-600">{t("settings.saved")}</span>}
        </div>
      }
    >
      <div className="grid grid-cols-12 gap-4">
        {draft.budget && !draft.budget.ok && (
          <div
            className="col-span-12 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[12px] text-amber-800"
            data-testid="warn-autofill-budget-exhausted"
          >
            <strong>{t("settings.autofill.budgetExhaustedTitle")}</strong> {t("settings.autofill.budgetExhaustedBody", { spent: draft.budget.spentNok.toLocaleString("nb-NO"), cap: draft.budget.capNok.toLocaleString("nb-NO") })}
          </div>
        )}
        {draft.budget && draft.budget.ok && draft.budget.remainingNok < draft.budget.capNok * 0.1 && (
          <div
            className="col-span-12 rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2 text-[12px] text-amber-700"
            data-testid="warn-autofill-budget-low"
          >
            {t("settings.autofill.budgetLow", { remaining: draft.budget.remainingNok.toLocaleString("nb-NO"), cap: draft.budget.capNok.toLocaleString("nb-NO") })}
          </div>
        )}
        {/* Master-bryter */}
        <div className="col-span-12 flex items-center justify-between rounded-lg border border-slate-200 p-3">
          <div>
            <div className="text-sm font-semibold text-slate-800">{t("settings.autofill.masterTitle")}</div>
            <div className="text-[12px] text-slate-500">{t("settings.autofill.masterDesc")}</div>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={() => save({ enabled: !draft.enabled })}
            className={`text-[11px] px-3 py-1.5 rounded-md border ${draft.enabled ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-slate-100 text-slate-600 border-slate-200"}`}
            data-testid="btn-autofill-toggle"
          >
            {draft.enabled ? t("settings.autofill.on") : t("settings.autofill.off")}
          </button>
        </div>

        {/* Tall-konfig */}
        <div className="col-span-4">
          <label className="text-[11px] tracking-wider text-slate-500 uppercase" htmlFor="autofill-threshold">{t("settings.autofill.thresholdLabel")}</label>
          <input
            id="autofill-threshold"
            type="number" min={1} max={50}
            value={draft.threshold}
            onChange={(e) => setDraft({ ...draft, threshold: Math.max(1, Math.min(50, Number(e.target.value) || 1)) })}
            onBlur={() => settingsQ.data && draft.threshold !== settingsQ.data.threshold && save({ threshold: draft.threshold })}
            className="mt-1 w-full text-sm border border-slate-200 rounded-md px-2 py-1.5"
            data-testid="input-autofill-threshold"
          />
          <div className="text-[11px] text-slate-400 mt-1">{t("settings.autofill.thresholdHelp")}</div>
        </div>
        <div className="col-span-4">
          <label className="text-[11px] tracking-wider text-slate-500 uppercase" htmlFor="autofill-daily-cap">{t("settings.autofill.dailyCapLabel")}</label>
          <input
            id="autofill-daily-cap"
            type="number" min={1} max={50}
            value={draft.dailyCap}
            onChange={(e) => setDraft({ ...draft, dailyCap: Math.max(1, Math.min(50, Number(e.target.value) || 1)) })}
            onBlur={() => settingsQ.data && draft.dailyCap !== settingsQ.data.dailyCap && save({ dailyCap: draft.dailyCap })}
            className="mt-1 w-full text-sm border border-slate-200 rounded-md px-2 py-1.5"
            data-testid="input-autofill-daily-cap"
          />
          <div className="text-[11px] text-slate-400 mt-1">{t("settings.autofill.dailyCapHelp")}</div>
        </div>
        <div className="col-span-4">
          <label className="text-[11px] tracking-wider text-slate-500 uppercase" htmlFor="autofill-budget">{t("settings.autofill.budgetLabel")}</label>
          <input
            id="autofill-budget"
            type="number" min={0} max={1_000_000} step={100}
            value={draft.monthlyBudgetNok}
            onChange={(e) => setDraft({ ...draft, monthlyBudgetNok: Math.max(0, Math.min(1_000_000, Number(e.target.value) || 0)) })}
            onBlur={() => settingsQ.data && draft.monthlyBudgetNok !== settingsQ.data.monthlyBudgetNok && save({ monthlyBudgetNok: draft.monthlyBudgetNok })}
            className="mt-1 w-full text-sm border border-slate-200 rounded-md px-2 py-1.5"
            data-testid="input-autofill-budget"
          />
          <div className="text-[11px] text-slate-400 mt-1">{t("settings.autofill.budgetHelp")}</div>
        </div>

        {/* Kilder */}
        <div className="col-span-12">
          <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">{t("settings.autofill.sourcesTitle")}</div>
          <div className="grid grid-cols-3 gap-2">
            {sourceLabels.map((opt) => {
              const on = (sources as Record<string, boolean | undefined>)[opt.key] !== false;
              return (
                <button
                  key={opt.key}
                  type="button"
                  disabled={saving}
                  onClick={() => save({ sourcesEnabled: { ...sources, [opt.key]: !on } })}
                  className={`text-left rounded-lg border p-3 transition disabled:opacity-50 ${on ? "border-cyan-400 bg-cyan-50" : "border-slate-200 bg-white"}`}
                  data-testid={`btn-autofill-source-${opt.key}`}
                >
                  <div className="flex items-center justify-between">
                    <div className="text-sm font-semibold text-slate-800">{opt.label}</div>
                    <StatusPill tone={on ? "ok" : "neutral"}>{on ? t("settings.autofill.sourceOn") : t("settings.autofill.sourceOff")}</StatusPill>
                  </div>
                  <div className="text-[12px] text-slate-500 mt-1">{opt.desc}</div>
                </button>
              );
            })}
          </div>
        </div>

        {error && <div className="col-span-12 text-[12px] text-red-600" data-testid="text-autofill-error">{error}</div>}
      </div>
    </Card>
  );
}

type EnvironmentsResponse = { environments: { key: "prod" | "staging" | "dev"; host: string | null }[] };

function MiljoerCard() {
  const { t } = useTranslation();
  const settingsQ = useSiteSettings();
  const envQ = useQuery<EnvironmentsResponse>({
    queryKey: ["/api/admin/environments"],
    queryFn: async () => {
      const res = await fetch("/api/admin/environments", { credentials: "include" });
      if (!res.ok) throw new Error(`environments: ${res.status}`);
      return (await res.json()) as EnvironmentsResponse;
    },
  });
  const updateMut = useUpdateSiteSettingsMutation();
  const [draft, setDraft] = useState<{ envProdHost: string; envStagingHost: string; envDevHost: string } | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (settingsQ.data && draft === null) {
      setDraft({
        envProdHost: settingsQ.data.envProdHost ?? "",
        envStagingHost: settingsQ.data.envStagingHost ?? "",
        envDevHost: settingsQ.data.envDevHost ?? "",
      });
    }
  }, [settingsQ.data, draft]);

  const effectiveByKey = useMemo(() => {
    const map = new Map<"prod" | "staging" | "dev", string | null>();
    for (const e of envQ.data?.environments ?? []) map.set(e.key, e.host);
    return map;
  }, [envQ.data]);

  const fields: Array<{ key: "envProdHost" | "envStagingHost" | "envDevHost"; envKey: "prod" | "staging" | "dev"; label: string; placeholder: string; tone: string }> = [
    { key: "envProdHost",    envKey: "prod",    label: t("settings.envs.prodLabel"),    placeholder: t("settings.envs.prodPlaceholder"),    tone: "emerald" },
    { key: "envStagingHost", envKey: "staging", label: t("settings.envs.stagingLabel"), placeholder: t("settings.envs.stagingPlaceholder"), tone: "amber" },
    { key: "envDevHost",     envKey: "dev",     label: t("settings.envs.devLabel"),     placeholder: t("settings.envs.devPlaceholder"),     tone: "cyan" },
  ];

  const dirty = !!(settingsQ.data && draft && (
    (settingsQ.data.envProdHost ?? "") !== draft.envProdHost ||
    (settingsQ.data.envStagingHost ?? "") !== draft.envStagingHost ||
    (settingsQ.data.envDevHost ?? "") !== draft.envDevHost
  ));

  const save = async () => {
    if (!draft) return;
    setError(null);
    try {
      await updateMut.mutateAsync({
        envProdHost: draft.envProdHost.trim() || null,
        envStagingHost: draft.envStagingHost.trim() || null,
        envDevHost: draft.envDevHost.trim() || null,
      } as Partial<SiteSettings>);
      setSavedAt(Date.now());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <Card
      title={t("settings.envs.title")}
      subtitle={t("settings.envs.subtitle")}
      className="col-span-12"
      action={
        <div className="flex items-center gap-2">
          {savedAt && !dirty && <span className="text-[11px] text-emerald-600" data-testid="text-envs-saved">{t("settings.saved")}</span>}
          <button
            type="button"
            disabled={!dirty || updateMut.isPending}
            onClick={save}
            className={`text-[11px] px-3 py-1.5 rounded-md border ${dirty ? "bg-cyan-600 text-white border-cyan-600 hover:bg-cyan-700" : "bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed"}`}
            data-testid="btn-save-environments"
          >
            {updateMut.isPending ? t("settings.saving") : t("settings.envs.save")}
          </button>
        </div>
      }
    >
      {settingsQ.isLoading || !draft ? (
        <div className="text-[12px] text-slate-500">{t("settings.loading")}</div>
      ) : (
        <div className="grid grid-cols-3 gap-3">
          {fields.map((f) => {
            const effective = effectiveByKey.get(f.envKey);
            const overrideSet = (draft[f.key] ?? "").trim().length > 0;
            return (
              <div key={f.key} className="rounded-lg border border-slate-200 p-3 bg-white">
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-[11px] tracking-wider text-slate-500 uppercase" htmlFor={`input-${f.key}`}>{f.label}</label>
                  <StatusPill tone={overrideSet ? "info" : "neutral"}>
                    {overrideSet ? t("settings.envs.overridden") : t("settings.envs.runtime")}
                  </StatusPill>
                </div>
                <input
                  id={`input-${f.key}`}
                  type="text"
                  value={draft[f.key]}
                  onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}
                  placeholder={f.placeholder}
                  className="w-full text-sm border border-slate-200 rounded-md px-2 py-1.5 font-mono"
                  data-testid={`input-${f.key}`}
                />
                <div className="text-[11px] text-slate-500 mt-1.5" data-testid={`text-effective-${f.envKey}`}>
                  {t("settings.envs.active")} <span className="font-mono text-slate-700">{effective ?? t("settings.envs.notConfigured")}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
      <div className="text-[11px] text-slate-500 mt-3">
        {t("settings.envs.footer")}
      </div>
      {error && <div className="text-[12px] text-red-600 mt-2" data-testid="text-envs-error">{error}</div>}
    </Card>
  );
}

// Task #1387 — Vedlikehold av support-mottakere fra Innstillinger.
// Speilet av "Faktura-mottakere"-mønsteret i FakturaAbo, men forenklet:
// support-listen har bare navn / e-post / på-bryter (ingen type-skille).
// Lagres i `site_settings.supportRecipients` og leses av
// support-followup-SLA-varsleren med env som fallback.
function SupportMottakereCard() {
  const { t } = useTranslation();
  const orgQ = useOrgSettings();
  const updateMut = useUpdateSupportRecipientsMutation();
  const [draft, setDraft] = useState<SupportRecipient[] | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (orgQ.data && draft === null) {
      setDraft(orgQ.data.supportRecipients ?? []);
    }
  }, [orgQ.data, draft]);

  const dirty = useMemo(() => {
    if (!orgQ.data || !draft) return false;
    const a = JSON.stringify(orgQ.data.supportRecipients ?? []);
    const b = JSON.stringify(draft);
    return a !== b;
  }, [orgQ.data, draft]);

  const validationError = useMemo(() => {
    if (!draft) return null;
    if (draft.length > 20) return t("settings.support.errMaxRecipients");
    for (const r of draft) {
      if (!r.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email)) {
        return t("settings.support.errInvalidEmail", { email: r.email || t("settings.support.errEmptyEmail") });
      }
    }
    const lower = draft.map((r) => r.email.trim().toLowerCase());
    const dupe = lower.find((e, i) => lower.indexOf(e) !== i);
    if (dupe) return t("settings.support.errDuplicate", { email: dupe });
    return null;
  }, [draft, t]);

  const save = async () => {
    if (!draft || validationError) return;
    setError(null);
    try {
      await updateMut.mutateAsync(
        draft.map((r) => ({ name: r.name.trim(), email: r.email.trim(), enabled: r.enabled })),
      );
      setSavedAt(Date.now());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const updateRow = (idx: number, patch: Partial<SupportRecipient>) => {
    if (!draft) return;
    setDraft(draft.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };

  const removeRow = (idx: number) => {
    if (!draft) return;
    setDraft(draft.filter((_, i) => i !== idx));
  };

  const addRow = () => {
    setDraft([...(draft ?? []), { name: "", email: "", enabled: true }]);
  };

  return (
    <Card
      title={t("settings.support.title")}
      subtitle={t("settings.support.subtitle")}
      className="col-span-12"
      action={
        <div className="flex items-center gap-2">
          {savedAt && !dirty && <span className="text-[11px] text-emerald-600" data-testid="text-support-recipients-saved">{t("settings.saved")}</span>}
          <button
            type="button"
            onClick={addRow}
            className="text-[11px] px-3 py-1.5 rounded-md border border-slate-200 hover:bg-slate-50"
            data-testid="btn-add-support-recipient"
            disabled={(draft?.length ?? 0) >= 20}
          >
            {t("settings.support.addRecipient")}
          </button>
          <button
            type="button"
            disabled={!dirty || !!validationError || updateMut.isPending}
            onClick={save}
            className={`text-[11px] px-3 py-1.5 rounded-md border ${dirty && !validationError ? "bg-cyan-600 text-white border-cyan-600 hover:bg-cyan-700" : "bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed"}`}
            data-testid="btn-save-support-recipients"
          >
            {updateMut.isPending ? t("settings.saving") : t("settings.support.save")}
          </button>
        </div>
      }
    >
      {orgQ.isLoading || !draft ? (
        <div className="text-[12px] text-slate-500">{t("settings.loading")}</div>
      ) : draft.length === 0 ? (
        <div className="text-[12px] text-slate-500" data-testid="text-no-support-recipients">
          {t("settings.support.empty")}
        </div>
      ) : (
        <div className="divide-y divide-slate-100">
          {draft.map((r, i) => (
            <div key={i} className="py-2 grid grid-cols-12 gap-3 items-center" data-testid={`row-support-recipient-${i}`}>
              <div className="col-span-3">
                <input
                  type="text"
                  value={r.name}
                  onChange={(e) => updateRow(i, { name: e.target.value })}
                  placeholder={t("settings.support.namePlaceholder")}
                  className="w-full text-sm border border-slate-200 rounded-md px-2 py-1.5"
                  data-testid={`input-support-recipient-name-${i}`}
                />
              </div>
              <div className="col-span-6">
                <input
                  type="email"
                  value={r.email}
                  onChange={(e) => updateRow(i, { email: e.target.value })}
                  placeholder={t("settings.support.emailPlaceholder")}
                  className="w-full text-sm border border-slate-200 rounded-md px-2 py-1.5 font-mono"
                  data-testid={`input-support-recipient-email-${i}`}
                />
              </div>
              <div className="col-span-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => updateRow(i, { enabled: !r.enabled })}
                  className={`text-[11px] px-2.5 py-1 rounded-md border ${r.enabled ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-slate-100 text-slate-500 border-slate-200"}`}
                  data-testid={`btn-toggle-support-recipient-${i}`}
                >
                  {r.enabled ? t("settings.support.active") : t("settings.support.off")}
                </button>
              </div>
              <div className="col-span-1 flex justify-end">
                <button
                  type="button"
                  onClick={() => removeRow(i)}
                  className="text-[11px] px-2.5 py-1 rounded-md border border-slate-200 text-slate-600 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200"
                  data-testid={`btn-remove-support-recipient-${i}`}
                >
                  {t("settings.support.delete")}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      {validationError && <div className="text-[12px] text-amber-700 mt-2" data-testid="text-support-recipients-validation">{validationError}</div>}
      {error && <div className="text-[12px] text-red-600 mt-2" data-testid="text-support-recipients-error">{error}</div>}
    </Card>
  );
}

export default function Innstillinger() {
  const { t } = useTranslation();
  const settings = useSiteSettings();
  const sites = useAdminSites();
  const users = useAdminUsers();
  const apiKeys = useAdminApiKeys();
  const audit = useAuditLogs({ limit: 1 });
  const sysStats = useSystemStats();
  const autopilot = useAutopilotDashboard();
  const [visInviter, setVisInviter] = useState(false);

  const errorList = [
    settings.error,
    sites.error,
    users.error,
    apiKeys.error,
    audit.error,
    sysStats.error,
    autopilot.error,
  ].filter(Boolean) as Error[];

  const refetchAll = () => {
    settings.refetch();
    sites.refetch();
    users.refetch();
    apiKeys.refetch();
    audit.refetch();
    sysStats.refetch();
    autopilot.refetch();
  };

  const visibleUsers = (users.data ?? []).slice(0, 6);
  const adminCount = (users.data ?? []).filter((u) => u.role === "admin" || u.role === "superadmin").length;

  const quickNav = useMemo(() => [
    {
      slug: "org-profil",
      icon: "⌂",
      label: t("settings.quicknav.orgProfile"),
      status: settings.data
        ? `${settings.data.companyName ?? settings.data.siteName ?? "—"}`
        : settings.isLoading ? t("settings.loading") : "—",
    },
    {
      slug: "domener",
      icon: "◎",
      label: t("settings.quicknav.domains"),
      status: sites.data
        ? t("settings.quicknav.domainsStatus", { total: sites.data.length, active: sites.data.filter((s) => s.isActive).length })
        : sites.isLoading ? t("settings.loading") : "—",
    },
    {
      slug: "audit-logg",
      icon: "≡",
      label: t("settings.quicknav.audit"),
      status: audit.data
        ? t("settings.quicknav.auditStatus", { count: audit.data.total })
        : audit.isLoading ? t("settings.loading") : "—",
    },
    {
      slug: "ai-policies",
      icon: "◔",
      label: t("settings.quicknav.aiPolicies"),
      status: autopilot.data
        ? t("settings.quicknav.aiPoliciesStatus", { state: autopilot.data.config.enabled ? t("settings.quicknav.stateOn") : t("settings.quicknav.stateOff"), count: autopilot.data.totalRunsCount })
        : autopilot.isLoading ? t("settings.loading") : "—",
    },
    {
      slug: "team-roller",
      icon: "◉",
      label: t("settings.quicknav.team"),
      status: users.data
        ? t("settings.quicknav.teamStatus", { users: users.data.length, admins: adminCount })
        : users.isLoading ? t("settings.loading") : "—",
    },
    {
      slug: "sikkerhet",
      icon: "⚙",
      label: t("settings.quicknav.security"),
      status: apiKeys.data
        ? t("settings.quicknav.securityStatus", { count: apiKeys.data.filter((k) => k.isActive).length })
        : apiKeys.isLoading ? t("settings.loading") : "—",
    },
  ], [t, settings.data, settings.isLoading, sites.data, sites.isLoading, audit.data, audit.isLoading, autopilot.data, autopilot.isLoading, users.data, users.isLoading, adminCount, apiKeys.data, apiKeys.isLoading]);

  const orgFields = settings.data ? [
    { label: t("settings.org.fields.name"), value: settings.data.companyName ?? settings.data.siteName ?? "—" },
    { label: t("settings.org.fields.siteName"), value: settings.data.siteName ?? "—" },
    { label: t("settings.org.fields.tagline"), value: settings.data.tagline ?? "—" },
    { label: t("settings.org.fields.contact"), value: settings.data.contactEmail ?? "—" },
    { label: t("settings.org.fields.phone"), value: settings.data.contactPhone ?? "—" },
    { label: t("settings.org.fields.address"), value: [settings.data.contactAddress, settings.data.contactZipCode, settings.data.contactCity].filter(Boolean).join(", ") || "—" },
  ] : [];

  const aiInsights: { tone: "kritisk" | "advarsel" | "mulighet"; label: string; text: string; sub: string }[] = [];
  const inactiveUsers = (users.data ?? []).filter((u) => !u.active);
  if (inactiveUsers.length > 0) {
    aiInsights.push({
      tone: "advarsel",
      label: t("settings.insights.inactiveLabel"),
      text: t("settings.insights.inactiveText", { count: inactiveUsers.length }),
      sub: t("settings.insights.inactiveSub"),
    });
  }
  const oldKeys = (apiKeys.data ?? []).filter((k) => {
    if (!k.createdAt) return false;
    const ageDays = (Date.now() - new Date(k.createdAt).getTime()) / 86_400_000;
    return ageDays > 180 && k.isActive;
  });
  if (oldKeys.length > 0) {
    aiInsights.push({
      tone: "advarsel",
      label: t("settings.insights.rotationLabel"),
      text: t("settings.insights.rotationText", { count: oldKeys.length }),
      sub: t("settings.insights.rotationSub"),
    });
  }
  if (sysStats.data && sysStats.data.unreadNotifications > 0) {
    aiInsights.push({
      tone: "mulighet",
      label: t("settings.insights.unreadLabel"),
      text: t("settings.insights.unreadText", { count: sysStats.data.unreadNotifications }),
      sub: t("settings.insights.unreadSub"),
    });
  }

  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Ditt Produkt"
      productName="MATRIXCORE"
      pageCrumbs={[t("settings.crumbCore"), t("settings.crumbSettings")]}
      pageTitle={t("settings.pageTitle")}
      pageSubtitle={t("settings.pageSubtitle")}
      nav={matrixcoreNav("innst")}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-cancel">{t("settings.cancel")}</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-save-settings">{t("settings.saveChanges")}</button>
        </>
      }
    >
      {errorList.length > 0 && (
        <ErrorBanner
          title={t("settings.errorBannerTitle")}
          detail={errorList.map((e) => describeError(e)).join(" · ")}
          onRetry={refetchAll}
        />
      )}

      <div>
        <div className="text-[22px] font-semibold text-slate-900">{t("settings.orgTitle")}</div>
        <div className="text-sm text-slate-500 mt-0.5">{t("settings.orgSubtitle")}</div>
      </div>

      <div className="grid grid-cols-3 gap-3">
        {quickNav.map((q) => (
          <button
            key={q.slug}
            type="button"
            className="text-left rounded-lg border border-slate-200 hover:border-cyan-300 cursor-pointer p-4 bg-white transition focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
            data-testid={`card-quicknav-${q.slug}`}
          >
            <div className={`w-8 h-8 rounded-full ${accent.soft} ${accent.text} grid place-items-center text-base mb-2`}>{q.icon}</div>
            <div className="text-sm font-semibold text-slate-800">{q.label}</div>
            <div className="text-xs text-slate-500 mt-0.5">{q.status}</div>
          </button>
        ))}
      </div>

      {aiInsights.length > 0 && <AiInsightRow items={aiInsights} />}

      <div className="grid grid-cols-12 gap-4">
        <MinePreferanserCard />
      </div>

      <div className="grid grid-cols-12 gap-4">
        <PlatformModeBryter />
      </div>

      <div className="grid grid-cols-12 gap-4">
        <AutoFyllAiKoCard />
      </div>

      <div className="grid grid-cols-12 gap-4">
        <MiljoerCard />
      </div>

      <div className="grid grid-cols-12 gap-4">
        <SupportMottakereCard />
      </div>

      <div className="grid grid-cols-12 gap-4">
        <MalgruppeSyncCpmCard />
      </div>

      <div className="grid grid-cols-12 gap-4">
        <PushVarslerCard />
      </div>

      <div className="grid grid-cols-12 gap-4">
        <Card title={t("settings.org.title")} subtitle={t("settings.org.subtitle")} className="col-span-6"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-edit-org">{t("settings.org.edit")}</button>}
        >
          {settings.isLoading && <LoadingPanel label={t("settings.org.loading")} />}
          {settings.error && (
            <ErrorBanner title={t("settings.org.error")} detail={describeError(settings.error)} onRetry={() => settings.refetch()} />
          )}
          {settings.data && (
            <div className="divide-y divide-slate-100">
              {orgFields.map((f, i) => (
                <div key={i} className="py-3 grid grid-cols-12 gap-3 items-center" data-testid={`field-${i}`}>
                  <div className="col-span-4 text-[11px] tracking-wider text-slate-500 uppercase">{f.label}</div>
                  <div className="col-span-8 text-sm text-slate-800">{f.value}</div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card title={t("settings.team.title")} subtitle={users.data ? t("settings.team.subtitle", { users: users.data.length, visible: visibleUsers.length }) : "—"} className="col-span-6"
          action={<button onClick={() => setVisInviter(true)} className={`text-[11px] ${accent.text}`} data-testid="btn-invite-member">{t("settings.team.invite")}</button>}
        >
          {users.isLoading && <LoadingPanel label={t("settings.team.loading")} />}
          {users.error && (
            <ErrorBanner title={t("settings.team.error")} detail={describeError(users.error)} onRetry={() => users.refetch()} />
          )}
          {users.data && visibleUsers.length === 0 && (
            <AdminEmptyState />
          )}
          {users.data && visibleUsers.length > 0 && (
            <ul className="divide-y divide-slate-100">
              {visibleUsers.map((m: AdminUser) => {
                const display = m.displayName ?? m.username;
                return (
                  <li key={m.id} className="py-3 flex items-center gap-3" data-testid={`member-row-${m.id}`}>
                    <div
                      className="w-9 h-9 rounded-full grid place-items-center text-white text-[12px] font-semibold shrink-0"
                      style={{ background: colorFor(m.username) }}
                      aria-label={display}
                    >
                      {initials(display)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium text-slate-800 truncate">{display}</div>
                      <div className="text-[11px] text-slate-500 truncate">{m.email}</div>
                    </div>
                    <StatusPill tone={ROLE_TONE[m.role] ?? "neutral"}>{(ROLE_KEYS as readonly string[]).includes(m.role) ? t(`settings.roles.${m.role}`) : m.role}</StatusPill>
                    <div className="text-[11px] text-slate-400 font-mono whitespace-nowrap w-24 text-right">
                      {m.lastLoginAt ? formatRelative(m.lastLoginAt) : t("settings.team.never")}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card title={t("settings.apiKeys.title")} subtitle={t("settings.apiKeys.subtitle")} className="col-span-12"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-add-ai-key">{t("settings.apiKeys.add")}</button>}
        >
          {apiKeys.isLoading && <LoadingPanel label={t("settings.apiKeys.loading")} />}
          {apiKeys.error && (
            <ErrorBanner title={t("settings.apiKeys.error")} detail={describeError(apiKeys.error)} onRetry={() => apiKeys.refetch()} />
          )}
          {apiKeys.data && apiKeys.data.length === 0 && (
            <AdminEmptyState />
          )}
          {apiKeys.data && apiKeys.data.length > 0 && (
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">{t("settings.apiKeys.col.name")}</th>
                  <th className="text-left">{t("settings.apiKeys.col.key")}</th>
                  <th className="text-left">{t("settings.apiKeys.col.scope")}</th>
                  <th className="text-left">{t("settings.apiKeys.col.added")}</th>
                  <th className="text-left">{t("settings.apiKeys.col.lastUsed")}</th>
                  <th className="text-left">{t("settings.apiKeys.col.status")}</th>
                  <th className="text-right">{t("settings.apiKeys.col.actions")}</th>
                </tr>
              </thead>
              <tbody>
                {apiKeys.data.map((k: AdminApiKeyRow) => (
                  <tr key={k.id} className="border-b border-slate-50 last:border-0" data-testid={`ai-key-row-${k.id}`}>
                    <td className="py-3 font-medium text-slate-800">{k.name}</td>
                    <td className="font-mono text-[11px] text-slate-500">{k.keyPrefix} ••••</td>
                    <td className="text-[12px] text-slate-600">{(k.permissions ?? []).join(", ") || "—"}</td>
                    <td className="text-[11px] text-slate-500">{formatDateNb(k.createdAt)}</td>
                    <td className="text-[11px] text-slate-500">{k.lastUsedAt ? formatRelative(k.lastUsedAt) : t("settings.apiKeys.never")}</td>
                    <td>
                      {k.isActive
                        ? <StatusPill tone="ok">{t("settings.apiKeys.active")}</StatusPill>
                        : <StatusPill tone="neutral">{t("settings.apiKeys.inactive")}</StatusPill>}
                    </td>
                    <td className="text-right">
                      <button className="text-[11px] border border-slate-200 rounded px-2 py-1 hover:bg-slate-50" data-testid={`btn-rotate-key-${k.id}`}>{t("settings.apiKeys.rotate")}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
      {visInviter && <InviterMedlemModal onClose={() => setVisInviter(false)} />}
      <div data-testid="container-hub-innstillinger" className="hidden" aria-hidden="true" />
    </NerveShell>
  );
}
