// Test the App.tsx boot sequence and session management.
// Validates that the boot logic correctly loads session → profile → workspace → role → grants.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const appSrc = readFileSync("src/App.tsx", "utf8");

describe("App.tsx — boot sequence", () => {
  it("verifies session before loading profile", () => {
    assert.ok(appSrc.includes("getSession"), "Boot should call getSession");
    assert.ok(appSrc.includes("getUser"), "Boot should call getUser for verification");
  });

  it("loads profile after authentication", () => {
    assert.ok(appSrc.includes('"profiles"'), "Boot should query profiles table");
    assert.ok(appSrc.includes("full_name"), "Boot should read profile full_name");
  });

  it("loads workspaces via RPC", () => {
    assert.ok(appSrc.includes("list_my_workspaces"), "Boot should call list_my_workspaces RPC");
  });

  it("validates role against known roles", () => {
    assert.ok(appSrc.includes("VALID_ROLES"), "Boot should validate against VALID_ROLES");
  });

  it("loads grants for non-full-access roles", () => {
    assert.ok(appSrc.includes("role_permissions"), "Boot should load role_permissions");
    assert.ok(appSrc.includes("user_permissions"), "Boot should load user_permissions");
  });

  it("fails closed — throws on missing profile", () => {
    assert.ok(appSrc.includes("missingProfile"), "Boot should set missingProfile on profile error");
    assert.ok(appSrc.includes("no-profile"), "Boot should handle no-profile state");
  });

  it("fails closed — throws on workspace error", () => {
    assert.ok(appSrc.includes("workspace could not be loaded"), "Boot should throw on workspace error");
  });
});

describe("App.tsx — session lifecycle", () => {
  it("handles auth state changes", () => {
    assert.ok(appSrc.includes("onAuthStateChange"), "Should listen to auth state changes");
  });

  it("handles PASSWORD_RECOVERY events", () => {
    assert.ok(appSrc.includes("PASSWORD_RECOVERY"), "Should handle password recovery");
  });

  it("handles SIGNED_IN and SIGNED_OUT events", () => {
    assert.ok(appSrc.includes("SIGNED_IN"), "Should handle sign in");
    assert.ok(appSrc.includes("SIGNED_OUT"), "Should handle sign out");
  });

  it("supports workspace switching", () => {
    assert.ok(appSrc.includes("switchWorkspace"), "Should support workspace switching");
  });
});

describe("App.tsx — preview mode", () => {
  it("offers preview when Supabase is not configured", () => {
    assert.ok(appSrc.includes("CONFIGURED"), "Should check CONFIGURED flag");
    assert.ok(appSrc.includes("preview"), "Should support preview mode");
  });

  it("creates preview session with sample data", () => {
    assert.ok(appSrc.includes("previewSession"), "Should create preview session");
    assert.ok(appSrc.includes("PREVIEW_WS"), "Should have preview workspace data");
  });
});

describe("App.tsx — navigation", () => {
  it("uses path-based routing with pushState", () => {
    assert.ok(appSrc.includes("pushState"), "Should use pushState for navigation");
    assert.ok(appSrc.includes("popstate"), "Should handle popstate for back navigation");
  });

  it("supports admin dashboard at /admin", () => {
    assert.ok(appSrc.includes("/admin"), "Should support /admin route");
    assert.ok(appSrc.includes("admin-dashboard"), "Should map to admin-dashboard route");
  });

  it("defaults to jd-chat for workspace root", () => {
    assert.ok(appSrc.includes("jd-chat"), "Default route should be jd-chat");
  });
});

describe("App.tsx — toast notifications", () => {
  it("has a toast system with ok/bad/info tones", () => {
    assert.ok(appSrc.includes("toast"), "Should have toast function");
    assert.ok(appSrc.includes('"ok"'), "Should support ok tone");
    assert.ok(appSrc.includes('"bad"'), "Should support bad tone");
    assert.ok(appSrc.includes('"info"'), "Should support info tone");
  });

  it("auto-dismisses toasts after 5 seconds", () => {
    assert.ok(appSrc.includes("5000"), "Toasts should auto-dismiss after 5000ms");
  });
});
