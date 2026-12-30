// Test the new TypeScript shell navigation and feature module structure.
// Validates that the Shell correctly organises navigation, lazy-loads features,
// and that all feature modules exist.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

const shellSrc = readFileSync("src/shell/Shell.tsx", "utf8");

describe("Shell.tsx — navigation structure", () => {
  it("defines Work, Administration and Workspace nav groups", () => {
    assert.ok(shellSrc.includes('"Work"'), "Missing Work nav group");
    assert.ok(shellSrc.includes('"Administration"'), "Missing Administration nav group");
    assert.ok(shellSrc.includes('"Workspace"'), "Missing Workspace nav group");
  });

  it("includes JD Assistant as the primary nav item", () => {
    assert.ok(shellSrc.includes("JD Assistant"), "JD Assistant should be in navigation");
  });

  it("has a command palette (Cmd+K)", () => {
    assert.ok(shellSrc.includes("palette"), "Command palette state missing");
    assert.ok(shellSrc.includes('"k"'), "Cmd+K keyboard shortcut missing");
  });

  it("has dark/light theme toggle", () => {
    assert.ok(shellSrc.includes("dark"), "Dark mode toggle missing");
    assert.ok(shellSrc.includes("dataset.theme"), "Theme dataset property missing");
  });

  it("has workspace switcher", () => {
    assert.ok(shellSrc.includes("switchWorkspace"), "Workspace switcher missing");
  });

  it("has sign out button", () => {
    assert.ok(shellSrc.includes("signOut"), "Sign out handler missing");
  });

  it("has unread notification count", () => {
    assert.ok(shellSrc.includes("unread"), "Unread notification badge missing");
  });
});

describe("Shell.tsx — feature module coverage", () => {
  const featureRoutes = [
    "jd-chat", "jd-operations", "billing", "hiring",
    "settings", "businesses", "specialists", "team",
    "organization", "admin-dashboard",
  ];

  for (const route of featureRoutes) {
    it(`lazy-loads view for ${route}`, () => {
      assert.ok(shellSrc.includes(`"${route}"`), `Missing route ${route} in VIEWS map`);
    });
  }
});

describe("Feature modules — all exist", () => {
  const featureFiles = [
    "src/features/Admin.tsx",
    "src/features/Billing.tsx",
    "src/features/Businesses.tsx",
    "src/features/Connectors.tsx",
    "src/features/Hiring.tsx",
    "src/features/Operations.tsx",
    "src/features/Organization.tsx",
    "src/features/Settings.tsx",
    "src/features/Skills.tsx",
    "src/features/Specialists.tsx",
    "src/features/Team.tsx",
    "src/features/Work.tsx",
    "src/features/chat/ChatHome.tsx",
    "src/features/chat/ChatPanel.tsx",
    "src/features/cloud/Cloud.tsx",
  ];

  for (const file of featureFiles) {
    it(`${file} exists`, () => {
      assert.ok(existsSync(resolve(file)), `Missing feature file: ${file}`);
    });
  }
});
