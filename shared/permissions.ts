// Task #2294 — Multi-tenant fundament. To paralelle rolle-systemer:
//
//   1. UI-rollene (legacy): styrer hva en bruker ser i NerveShell-menyene
//      (`hasSection`, `canEdit`, `canDelete`). Beholdes uendret for ikke
//      å bryte eksisterende seksjon-gates.
//
//   2. Tenant-rollene: styrer scope (tenant/org/brand/front) og cross-org
//      tilgang. Disse evalueres av `tenant-scope`-middleware og brukes
//      for permission-sjekker som "kan se kunder på tvers av selskap".
//
// En bruker kan ha begge: f.eks. UI-rolle "admin" + tenant-rolle "org_admin"
// scopet til Ditt Selskap AS.

export type UserRole = "superadmin" | "admin" | "editor" | "marketer" | "viewer";

export type Section = "dashboard" | "salg" | "innhold" | "markedsforing" | "innsikt" | "system";

export const ROLE_LABELS: Record<UserRole, string> = {
  superadmin: "Super Admin",
  admin: "Admin",
  editor: "Redaktør",
  marketer: "Markedsfører",
  viewer: "Leser",
};

export const ROLE_SECTIONS: Record<UserRole, Section[]> = {
  superadmin: ["dashboard", "salg", "innhold", "markedsforing", "innsikt", "system"],
  admin: ["dashboard", "salg", "innhold", "markedsforing", "innsikt", "system"],
  editor: ["dashboard", "innhold"],
  marketer: ["dashboard", "markedsforing", "innsikt"],
  viewer: ["dashboard", "salg", "innhold", "markedsforing", "innsikt"],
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

// =====================================================================
// Tenant-rolle-modell (Task #2294).
//
// Hierarki (snevrest → bredest scope):
//   front_admin     — admin for én front
//   brand_admin     — admin for ett brand (alle fronter som bruker brandet)
//   org_admin       — admin for én organization (alle brands + fronter)
//   tenant_owner    — eier av hele tenant-en (alle orgs)
//   platform_super_admin — Replit/Hefner Holdings-staff, ser ALT
//
// Operative bi-roller (uavhengig av scope):
//   operator        — daglig drift (ordre, returer, kundeservice)
//   read_only       — kun lesing
// =====================================================================
export type TenantRole =
  | "platform_super_admin"
  | "tenant_owner"
  | "org_admin"
  | "brand_admin"
  | "front_admin"
  | "operator"
  | "read_only";

export const TENANT_ROLE_LABELS: Record<TenantRole, string> = {
  platform_super_admin: "Plattform-superadmin",
  tenant_owner: "Tenant-eier",
  org_admin: "Selskap-admin",
  brand_admin: "Brand-admin",
  front_admin: "Front-admin",
  operator: "Operator",
  read_only: "Kun lesing",
};

// Roller som implisitt har cross-org-lesetilgang i sin tenant.
// Andre roller MÅ ha en eksplisitt `userCrossOrgGrants`-rad.
// Per Task #2294: tenant_owner OG org_admin har implisitt cross-org —
// org_admin trenger å se andre orgs i samme tenant for koordinering
// (f.eks. sortiment/wholesale-avtaler).
export const TENANT_ROLES_WITH_CROSS_ORG: ReadonlySet<TenantRole> = new Set([
  "platform_super_admin",
  "tenant_owner",
  "org_admin",
]);

// Roller som kan endre tenant-konfigurasjon (sharing-policy, brands,
// orgs, cross-org-grants).
export const TENANT_ROLES_CAN_ADMIN_TENANT: ReadonlySet<TenantRole> = new Set([
  "platform_super_admin",
  "tenant_owner",
]);

export const TENANT_ROLES_CAN_ADMIN_ORG: ReadonlySet<TenantRole> = new Set([
  "platform_super_admin",
  "tenant_owner",
  "org_admin",
]);

export function hasTenantRole(roles: TenantRole[] | undefined, candidates: ReadonlySet<TenantRole>): boolean {
  if (!roles || roles.length === 0) return false;
  return roles.some((r) => candidates.has(r));
}

export function canAdminTenant(roles: TenantRole[] | undefined): boolean {
  return hasTenantRole(roles, TENANT_ROLES_CAN_ADMIN_TENANT);
}

export function canAdminOrg(roles: TenantRole[] | undefined): boolean {
  return hasTenantRole(roles, TENANT_ROLES_CAN_ADMIN_ORG);
}

export function hasImplicitCrossOrgAccess(roles: TenantRole[] | undefined): boolean {
  return hasTenantRole(roles, TENANT_ROLES_WITH_CROSS_ORG);
}
