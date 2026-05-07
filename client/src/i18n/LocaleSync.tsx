// Task #1668 — Sync the user's `preferredLocale` from the admin profile
// (returned by /api/admin/me) into the i18n instance whenever it changes.
// Local-storage takes precedence as the immediate source of truth, but
// when an admin signs in on a new device we want their saved preference
// to win over the browser default.
import { useEffect } from "react";
import { useAdminMe } from "@/hooks/useAdminMe";
import {
  ADMIN_LOCALE_STORAGE_KEY,
  SUPPORTED_ADMIN_LOCALES,
  setAdminLocale,
  type AdminLocale,
} from "./index";

export function AdminLocaleSync() {
  const { user } = useAdminMe();

  useEffect(() => {
    if (!user) return;
    const profileLocale = (user as { preferredLocale?: string | null })
      .preferredLocale;
    if (!profileLocale) return;
    const normalised = profileLocale.slice(0, 2) as AdminLocale;
    if (!(SUPPORTED_ADMIN_LOCALES as readonly string[]).includes(normalised)) return;

    let stored: string | null = null;
    try {
      stored = localStorage.getItem(ADMIN_LOCALE_STORAGE_KEY);
    } catch {
      stored = null;
    }
    // First-load on this browser → adopt profile choice.
    if (!stored) {
      setAdminLocale(normalised);
    }
  }, [user]);

  return null;
}
