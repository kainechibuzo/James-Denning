/** Route and permission catalogue. UI gating is convenience only: RLS and Edge Functions are authoritative. */
export type Role = "admin" | "owner" | "manager" | "staff" | "finance" | "hr" | "contractor" | "viewer";
export const VALID_ROLES: Role[] = ["admin", "owner", "manager", "staff", "finance", "hr", "contractor", "viewer"];

export const PERMISSIONS = [
  ["page:jd-chat", "Chat with JD and the AI workforce"],
  ["page:jd-operations", "Operations workspace, task queue and runs"],
  ["page:jd-skills", "Import, review and publish skill packages"],
  ["page:hiring", "Job posts and applicants"],
  ["page:mail-logs", "Outbound email history"],
  ["page:notifications", "Workspace notification settings"],
  ["page:audit-log", "Workspace activity log"],
  ["action:configure_settings", "Change organisation-wide settings"],
  ["action:manage_permissions", "Change role permissions"],
] as const;

export const ROLE_DEFAULTS: Record<string, string[]> = {
  owner: ["page:jd-chat", "page:jd-operations"],
  manager: ["page:jd-chat", "page:jd-operations"],
};

export type Grants = {
  userOverrides: Record<string, boolean>;
  rolePermissions: Record<string, boolean>;
};

/** Precedence: user override → role database permission → role default. Admin always allowed. */
export function canAccess(role: Role, grants: Grants, key: string): boolean {
  if (role === "admin") return true;
  if (key in grants.userOverrides) return grants.userOverrides[key];
  if (key in grants.rolePermissions) return grants.rolePermissions[key];
  return (ROLE_DEFAULTS[role] ?? []).includes(key);
}

export type RouteId =
  | "jd-chat" | "jd-operations" | "jd-skills" | "billing" | "hiring" | "mail-logs"
  | "notifications" | "permissions" | "settings" | "admin-tools" | "audit-log"
  | "admin-dashboard" | "org-create" | "org-create-details" | "businesses"
  | "specialists" | "projects" | "chats";

type Can = (key: string) => boolean;

export function routeAllowed(id: RouteId, role: Role, can: Can): boolean {
  const admin = role === "admin";
  const core = role === "owner" || role === "manager" || admin;
  switch (id) {
    case "jd-chat": return core && (role !== "owner" || can("page:jd-chat"));
    case "jd-operations": return core && can("page:jd-operations");
    case "billing":
    case "settings": return role === "owner" || admin;
    case "hiring": return admin && can("page:hiring");
    case "mail-logs": return admin && can("page:mail-logs");
    case "notifications": return admin && can("page:notifications");
    case "audit-log": return can("page:audit-log");
    case "jd-skills":
    case "permissions":
    case "admin-tools":
    case "admin-dashboard":
    case "org-create":
    case "org-create-details": return admin;
    case "specialists": return admin || can("page:jd-chat");
    case "businesses":
    case "projects":
    case "chats": return core && (role !== "owner" || can("page:jd-chat") || can("page:jd-operations"));
  }
}
