export type UserRole = "superadmin" | "admin" | "editor" | "marketer" | "viewer";

export type Section = "dashboard" | "salg" | "innhold" | "markedsforing" | "ads-partners" | "analyse" | "system";

export const ROLE_LABELS: Record<UserRole, string> = {
  superadmin: "Super Admin",
  admin: "Admin",
  editor: "Redaktør",
  marketer: "Markedsfører",
  viewer: "Leser",
};

export const ROLE_SECTIONS: Record<UserRole, Section[]> = {
  superadmin: ["dashboard", "salg", "innhold", "markedsforing", "ads-partners", "analyse", "system"],
  admin: ["dashboard", "salg", "innhold", "markedsforing", "ads-partners", "analyse", "system"],
  editor: ["dashboard", "innhold"],
  marketer: ["dashboard", "markedsforing", "ads-partners", "analyse"],
  viewer: ["dashboard", "salg", "innhold", "markedsforing", "ads-partners", "analyse"],
};

export const ROLE_CAN_EDIT: Record<UserRole, boolean> = {
  superadmin: true,
  admin: true,
  editor: true,
  marketer: true,
  viewer: false,
};

export const ROLE_CAN_DELETE: Record<UserRole, boolean> = {
  superadmin: true,
  admin: true,
  editor: false,
  marketer: false,
  viewer: false,
};

export function hasSection(role: UserRole, section: Section): boolean {
  return ROLE_SECTIONS[role]?.includes(section) ?? false;
}

export function canEdit(role: UserRole): boolean {
  return ROLE_CAN_EDIT[role] ?? false;
}

export function canDelete(role: UserRole): boolean {
  return ROLE_CAN_DELETE[role] ?? false;
}
