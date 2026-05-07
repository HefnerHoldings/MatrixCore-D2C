// Task #1672 — Sync the admin's preferred timezone and date format from
// `/api/admin/me` into the module-level state used by admin formatters.
// Mirrors `AdminLocaleSync` for the locale field. We always push the
// values (or null = default) so logging out / switching account resets
// formatters to defaults.
import { useEffect } from "react";
import { useAdminMe } from "@/hooks/useAdminMe";
import { setAdminDisplayPreferences } from "./admin-display-preferences";

export function DisplayPreferencesSync() {
  const { user } = useAdminMe();
  const tz = user?.preferredTimezone ?? null;
  const fmt = user?.preferredDateFormat ?? null;

  useEffect(() => {
    setAdminDisplayPreferences({ timezone: tz, dateFormat: fmt });
  }, [tz, fmt]);

  return null;
}
