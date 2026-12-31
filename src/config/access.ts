/** Route and permission catalogue. UI gating is convenience only: RLS and Edge Functions are authoritative. */
export type Role = "admin" | "owner" | "manager" | "staff" | "finance" | "hr" | "contractor" | "viewer";
export const VALID_ROLES: Role[] = ["admin", "owner", "manager", "staff", "finance", "hr", "contractor", "viewer"];

export const PERMISSIONS = [
  ["page:jd-chat", "Chat with JD and the AI workforce"],
  ["page:jd-operations", "Operations workspace, task queue and runs"],
  ["page:jd-skills", "Import, review and publish skill packages"],
  ["page:review-centre", "Review and decide workspace approval requests"],
  ["page:hiring", "Job posts and applicants"],
  ["page:mail-logs", "Outbound email history"],
  ["page:notifications", "Workspace notification settings"],
  ["page:audit-log", "Workspace activity log"],
  ["action:configure_settings", "Change organisation-wide settings"],
  ["action:manage_permissions", "Change role permissions"],
] as const;

export const ROLE_DEFAULTS: Record<string, string[]> = {
  owner: ["page:jd-chat", "page:jd-operations", "page:review-centre"],
  manager: ["page:jd-chat", "page:jd-operations", "page:review-centre"],
};

export type Grants = {
  userOverrides: Record<string, boolean>;
  rolePermissions: Record<string, boolean>;
};

/** Owner and admin have full workspace control implicitly. */
export const isFullAccess = (role: string): boolean => role === "owner" || role === "admin";

/** Precedence: owner/admin implicit access → user override → role database permission → role default. */
export function canAccess(role: Role, grants: Grants, key: string): boolean {
  if (isFullAccess(role)) return true;
  if (key in grants.userOverrides) return grants.userOverrides[key];
  if (key in grants.rolePermissions) return grants.rolePermissions[key];
  return (ROLE_DEFAULTS[role] ?? []).includes(key);
}

export type RouteId =
  | "jd-chat" | "jd-operations" | "jd-skills" | "billing" | "hiring" | "mail-logs"
  | "notifications" | "permissions" | "settings" | "admin-tools" | "audit-log"
  | "admin-dashboard" | "org-create" | "org-create-details" | "businesses"
  | "specialists" | "organization" | "projects" | "chats" | "team"
  | "review-centre";

type Can = (key: string) => boolean;

export function routeAllowed(id: RouteId, role: Role, can: Can): boolean {
  const full = isFullAccess(role);
  const core = role === "owner" || role === "manager" || full;
  switch (id) {
    case "jd-chat": return core && (full || can("page:jd-chat"));
    case "jd-operations": return core && (full || can("page:jd-operations"));
    case "billing":
    case "settings": return full;
    case "hiring": return full;
    case "mail-logs": return full;
    case "notifications": return full;
    case "audit-log": return full || can("page:audit-log");
    case "jd-skills":
    case "permissions":
    case "admin-tools":
    case "admin-dashboard":
    case "org-create":
    case "org-create-details": return full;
    case "specialists":
    case "organization": return full || can("page:jd-chat");
    case "review-centre": return full || can("page:review-centre");
    case "team": return true;
    case "businesses":
    case "projects":
    case "chats": return core && (full || can("page:jd-chat") || can("page:jd-operations"));
  }
}
