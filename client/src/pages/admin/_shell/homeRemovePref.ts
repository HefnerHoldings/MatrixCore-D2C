import { useEffect, useState } from "react";

export const HOME_CONFIRM_TRASH_REMOVAL_KEY =
  "royal-tan/admin-home-confirm-trash-removal";

export function readHomeConfirmTrashRemoval(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const raw = window.localStorage.getItem(HOME_CONFIRM_TRASH_REMOVAL_KEY);
    if (raw === null) return true;
    return raw !== "false";
  } catch {
    return true;
  }
}

export function writeHomeConfirmTrashRemoval(value: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      HOME_CONFIRM_TRASH_REMOVAL_KEY,
      value ? "true" : "false",
    );
    window.dispatchEvent(
      new CustomEvent("royal-tan/admin-home-confirm-trash-removal-change", {
        detail: value,
      }),
    );
  } catch {
  }
}

export function useHomeConfirmTrashRemoval(): [boolean, (next: boolean) => void] {
  const [value, setValue] = useState<boolean>(() => readHomeConfirmTrashRemoval());
  useEffect(() => {
    const onCustom = (e: Event) => {
      const detail = (e as CustomEvent<boolean>).detail;
      if (typeof detail === "boolean") setValue(detail);
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === HOME_CONFIRM_TRASH_REMOVAL_KEY) {
        setValue(readHomeConfirmTrashRemoval());
      }
    };
    window.addEventListener(
      "royal-tan/admin-home-confirm-trash-removal-change",
      onCustom as EventListener,
    );
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(
        "royal-tan/admin-home-confirm-trash-removal-change",
        onCustom as EventListener,
      );
      window.removeEventListener("storage", onStorage);
    };
  }, []);
  const set = (next: boolean) => {
    writeHomeConfirmTrashRemoval(next);
    setValue(next);
  };
  return [value, set];
}
