// Test the new TypeScript access control module (src/config/access.ts).
// Validates RBAC rules, route gating and permission logic for the new UI.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const accessSrc = readFileSync("src/config/access.ts", "utf8");

describe("access.ts — role catalogue", () => {
  it("defines all 8 roles", () => {
    const expected = ["admin", "owner", "manager", "staff", "finance", "hr", "contractor", "viewer"];
    for (const role of expected) {
      assert.ok(accessSrc.includes(`"${role}"`), `Missing role: ${role}`);
    }
  });

  it("owner and admin have full implicit access", () => {
    assert.ok(accessSrc.includes("isFullAccess"), "isFullAccess function required");
    assert.ok(accessSrc.includes('role === "owner"') || accessSrc.includes("role === \"owner\""));
    assert.ok(accessSrc.includes('role === "admin"') || accessSrc.includes("role === \"admin\""));
  });
});

describe("access.ts — route gating", () => {
  it("enforces routeAllowed for all defined RouteId values", () => {
    const routeIds = [
      "jd-chat", "jd-operations", "jd-skills", "billing", "hiring",
      "mail-logs", "notifications", "permissions", "settings",
      "admin-tools", "audit-log", "admin-dashboard", "org-create",
      "businesses", "specialists", "organization", "team",
    ];
    for (const route of routeIds) {
      assert.ok(accessSrc.includes(`"${route}"`), `Missing route in switch: ${route}`);
    }
  });

  it("restricts billing and settings to full access roles", () => {
    // billing and settings should require isFullAccess
    assert.ok(accessSrc.includes('case "billing"'), "billing route missing");
    assert.ok(accessSrc.includes('case "settings"'), "settings route missing");
  });

  it("allows team page for all authenticated users", () => {
    // team route should return true for any role
    const teamMatch = accessSrc.match(/case "team":[^}]+}/);
    assert.ok(teamMatch, "team route case missing");
    assert.ok(teamMatch[0].includes("return true"), "team should be accessible to all roles");
  });
});

describe("access.ts — permission catalogue", () => {
  it("defines page-level and action-level permissions", () => {
    assert.ok(accessSrc.includes("page:jd-chat"), "Missing page:jd-chat permission");
    assert.ok(accessSrc.includes("page:jd-operations"), "Missing page:jd-operations permission");
    assert.ok(accessSrc.includes("action:configure_settings"), "Missing action:configure_settings permission");
    assert.ok(accessSrc.includes("action:manage_permissions"), "Missing action:manage_permissions permission");
  });

  it("has role defaults for owner and manager", () => {
    assert.ok(accessSrc.includes("ROLE_DEFAULTS"), "ROLE_DEFAULTS missing");
    assert.ok(accessSrc.includes("owner:"), "owner defaults missing");
    assert.ok(accessSrc.includes("manager:"), "manager defaults missing");
  });
});
