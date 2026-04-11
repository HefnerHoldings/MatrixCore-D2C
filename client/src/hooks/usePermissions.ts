import { useMemo } from "react";
import { type UserRole, type Section, ROLE_SECTIONS, ROLE_LABELS, ROLE_CAN_EDIT, ROLE_CAN_DELETE } from "@shared/permissions";

export function usePermissions(role: string | null) {
  return useMemo(() => {
    const userRole = (role || "viewer") as UserRole;

    const allowedSections = ROLE_SECTIONS[userRole] || ROLE_SECTIONS.viewer;
    const label = ROLE_LABELS[userRole] || userRole;
    const canEditContent = ROLE_CAN_EDIT[userRole] ?? false;
    const canDeleteContent = ROLE_CAN_DELETE[userRole] ?? false;
    const isSuperAdmin = userRole === "superadmin";
    const isAdmin = userRole === "admin" || userRole === "superadmin";

    function hasAccess(section: Section): boolean {
      return allowedSections.includes(section);
    }

    return {
      role: userRole,
      roleLabel: label,
      allowedSections,
      canEdit: canEditContent,
      canDelete: canDeleteContent,
      isSuperAdmin,
      isAdmin,
      hasAccess,
    };
  }, [role]);
}
