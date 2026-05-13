import { useAdminMe } from "./useAdminMe";

const ADMIN_ROLLER = new Set(["admin", "superadmin"]);

export type AdminRolle = string | null;

export function useAdminRole(): {
  rolle: AdminRolle;
  erAdmin: boolean;
  kanRefundere: boolean;
  kanSlette: boolean;
  isLoading: boolean;
} {
  const { user, isLoading } = useAdminMe();
  const rolle = user?.role ?? null;
  const erAdmin = rolle ? ADMIN_ROLLER.has(rolle) : false;
  return {
    rolle,
    erAdmin,
    kanRefundere: erAdmin,
    kanSlette: erAdmin,
    isLoading,
  };
}
