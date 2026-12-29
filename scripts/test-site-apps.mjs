import test from "node:test";
import assert from "node:assert/strict";
import {
  cleanAppConfig, appConfigFromFiles, appTableAccess, appAccessAllowed, appCanCreate,
  cleanAppRow, validateAppRow, compileSitePages, rejectPlaceholderContent,
} from "../supabase/functions/_shared/jd-sites.mjs";
import {
  hashAppPassword, verifyAppPassword, createAppSessionToken, hashAppSessionToken, normaliseAppEmail,
} from "../supabase/functions/_shared/jd-site-auth.mjs";

test("app.json validates tables, columns, statuses, unique groups and defaults access to public", () => {
  const result = cleanAppConfig({
    title: "Kola Store",
    tables: [{
      key: "products", name: "Products",
      columns: ["name", "price", "status"],
      required: ["name"],
      unique: [["name"]],
      statuses: ["active", "hidden"],
      defaultStatus: "active",
    }],
  });
  assert.equal(result.error, undefined);
  assert.equal(result.config.title, "Kola Store");
  assert.equal(result.config.auth.enabled, false);
  assert.equal(result.config.auth.minPasswordLength, 8);
  const table = result.config.tables[0];
  assert.deepEqual(table.access, { read: "public", create: "public", update: "public", delete: "public" });
  assert.deepEqual(table.required, ["name"]);
  assert.deepEqual(table.unique, [["name"]]);
  assert.equal(table.defaultStatus, "active");
  assert.equal(appTableAccess(table, "read"), "public");
});

test("app.json accepts string access scopes, access objects and auth settings", () => {
  const result = cleanAppConfig(JSON.stringify({
    title: "Shop",
    auth: { minPasswordLength: 3 },
    tables: [
      { key: "products", columns: ["name", "price", "status"], statuses: ["in stock", "sold out"], access: { read: "public", create: "admin", update: "admin", delete: "admin" } },
      { key: "orders", columns: ["items", "total", "status"], statuses: ["pending", "paid", "shipped", "cancelled"], access: { read: "owner", create: "auth", update: "admin", delete: "admin" } },
      { key: "notes", columns: ["body"], access: "none" },
    ],
  }));
  assert.equal(result.error, undefined);
  assert.equal(result.config.auth.enabled, true);
  assert.equal(result.config.auth.minPasswordLength, 8);
  assert.deepEqual(result.config.tables[0].access, { read: "public", create: "admin", update: "admin", delete: "admin" });
  assert.deepEqual(result.config.tables[1].access, { read: "owner", create: "auth", update: "admin", delete: "admin" });
  assert.deepEqual(result.config.tables[2].access, { read: "none", create: "none", update: "none", delete: "none" });
  assert.equal(result.config.tables[1].defaultStatus, "pending");
});

test("app.json rejects invalid manifests and odd access values", () => {
  assert.match(cleanAppConfig("not json").error, /valid JSON/);
  assert.match(cleanAppConfig({ tables: [] }).error, /at least one table/);
  assert.match(cleanAppConfig({ tables: Array.from({ length: 11 }, (_, i) => ({ key: "t" + i, columns: ["body"] })) }).error, /at most 10 tables/);
  assert.match(cleanAppConfig({ tables: [{ key: "orders", columns: ["body"], access: "friends" }] }).error, /access must be one of/);
  assert.match(cleanAppConfig({ tables: [{ key: "orders", columns: ["body"], access: { read: "public", edit: "admin" } }] }).error, /only supports read, create, update and delete/);
  assert.match(cleanAppConfig({ tables: [{ key: "Bad Key", columns: ["body"] }] }).error, /table key/);
  assert.match(cleanAppConfig({ tables: [{ key: "orders", columns: Array.from({ length: 31 }, (_, i) => "c" + i) }] }).error, /at most 30 columns/);
  const missingAccess = cleanAppConfig({ tables: [{ key: "orders", columns: ["body"], access: { read: "public" } }] });
  assert.equal(missingAccess.error, undefined);
  assert.deepEqual(missingAccess.config.tables[0].access, { read: "public", create: "none", update: "none", delete: "none" });
});

test("app.json auth is enabled automatically when any table uses auth, owner or admin", () => {
  const cfg = cleanAppConfig({ tables: [{ key: "orders", columns: ["total"], access: { read: "owner", create: "auth" } }] }).config;
  assert.equal(cfg.auth.enabled, true);
  const forced = cleanAppConfig({ auth: true, tables: [{ key: "notes", columns: ["body"] }] }).config;
  assert.equal(forced.auth.enabled, true);
  const clamped = cleanAppConfig({ auth: { minPasswordLength: 999 }, tables: [{ key: "notes", columns: ["body"] }] }).config;
  assert.equal(clamped.auth.minPasswordLength, 128);
});

test("access rules enforce public, auth, owner and admin scopes", () => {
  const customer = { id: "user-1", role: "customer" };
  const other = { id: "user-2", role: "customer" };
  const admin = { id: "admin-1", role: "admin" };
  assert.equal(appAccessAllowed("public", {}), true);
  assert.equal(appAccessAllowed("auth", {}), false);
  assert.equal(appAccessAllowed("auth", { user: customer }), true);
  assert.equal(appAccessAllowed("owner", { user: customer, ownerId: "user-1" }), true);
  assert.equal(appAccessAllowed("owner", { user: other, ownerId: "user-1" }), false);
  assert.equal(appAccessAllowed("owner", { user: customer, ownerId: null }), false);
  assert.equal(appAccessAllowed("owner", { user: admin, ownerId: "user-1" }), true);
  assert.equal(appAccessAllowed("owner", {}), false);
  assert.equal(appAccessAllowed("admin", { user: customer }), false);
  assert.equal(appAccessAllowed("admin", { user: admin }), true);
  assert.equal(appAccessAllowed("none", { user: admin }), false);
  assert.equal(appCanCreate("public"), true);
  assert.equal(appCanCreate("auth"), false);
  assert.equal(appCanCreate("auth", customer), true);
  assert.equal(appCanCreate("owner", customer), true);
  assert.equal(appCanCreate("admin", customer), false);
  assert.equal(appCanCreate("admin", admin), true);
  assert.equal(appCanCreate("none", admin), false);
});

test("rows are trimmed, truncated, required and unique checked", () => {
  const table = { key: "products", columns: ["name", "price", "status"], required: ["name"], unique: [["name", "price"]], statuses: ["active", "hidden"], defaultStatus: "active" };
  const row = cleanAppRow(table, { name: "  Kola  ", price: 5, status: "hidden", extra: "ignored" });
  assert.deepEqual(row, { name: "Kola", price: "5", status: "active" });
  assert.equal(cleanAppRow(table, { name: "x".repeat(1200) }).name.length, 1000);
  assert.equal(validateAppRow(table, { name: "", price: "5" }), "Missing required field: name");
  const existing = [{ id: "r1", data: { name: "Kola", price: "5" } }];
  assert.equal(validateAppRow(table, { name: "Kola", price: "5" }, existing), "That value already exists.");
  assert.equal(validateAppRow(table, { name: "Kola", price: "5" }, existing, "r1"), null);
  assert.equal(validateAppRow(table, { name: "Kola", price: "6" }, existing), null);
});

test("only app admins can set or change a row status", () => {
  const table = { key: "orders", columns: ["items", "status"], statuses: ["pending", "paid", "shipped"], defaultStatus: "pending" };
  const created = cleanAppRow(table, { items: "2 x Kola", status: "paid" });
  assert.deepEqual(created, { items: "2 x Kola", status: "pending" });
  const kept = cleanAppRow(table, { items: "2 x Kola", status: "shipped" }, { existing: { items: "2 x Kola", status: "pending" } });
  assert.equal(kept.status, "pending");
  const adminCreated = cleanAppRow(table, { items: "2 x Kola", status: "paid" }, { isAdmin: true });
  assert.equal(adminCreated.status, "paid");
  const adminUpdated = cleanAppRow(table, { status: "shipped" }, { existing: { items: "2 x Kola", status: "pending" }, isAdmin: true });
  assert.deepEqual(adminUpdated, { items: "2 x Kola", status: "shipped" });
  const adminInvalid = cleanAppRow(table, { status: "bogus" }, { existing: { items: "2 x Kola", status: "paid" }, isAdmin: true });
  assert.equal(adminInvalid.status, "paid");
});

test("compiled published pages inject the JDApp SDK with auth and storage bridge", () => {
  const files = [
    { path: "app.json", content: JSON.stringify({ title: "Kola Store", tables: [{ key: "products", columns: ["name", "price"], access: { read: "public", create: "admin", update: "admin", delete: "admin" } }, { key: "orders", columns: ["items", "status"], statuses: ["pending", "paid"], access: { read: "owner", create: "auth", update: "admin", delete: "admin" } }] }) },
    { path: "index.html", content: "<!doctype html><html><head><link rel=\"stylesheet\" href=\"styles.css\"></head><body><nav><a href=\"about.html\">About</a></nav><form data-jd-form><input name=\"email\"></form><script src=\"app.js\"></script></body></html>" },
    { path: "about.html", content: "<html><body><a href=\"index.html\">Home</a></body></html>" },
    { path: "app.js", content: "console.log('shop');" },
    { path: "styles.css", content: "body{font-family:sans-serif}" },
  ];
  const appCheck = appConfigFromFiles(files);
  assert.equal(appCheck.config.auth.enabled, true);
  const compiled = compileSitePages(files, { endpoint: "https://example.test/functions/v1/jd-site", slug: "kola-store" });
  assert.equal(compiled.app.auth.enabled, true);
  const html = compiled.pages["index.html"];
  assert.match(html, /window\.JDApp=/);
  assert.match(html, /jd-app-storage/);
  assert.match(html, /signUp:/);
  assert.match(html, /signIn:/);
  assert.match(html, /signInAdmin:/);
  assert.match(html, /signOut:/);
  assert.match(html, /currentUser:/);
  assert.match(html, /isAdmin:/);
  assert.match(html, /"slug":"kola-store"|\\"slug\\":\\"kola-store\\"/);
  assert.match(html, /href="\?page=about\.html" data-jd-page="about\.html"/);
  assert.match(html, /<style>\nbody\{font-family:sans-serif\}\n<\/style>/);
  assert.match(html, /console\.log\('shop'\);/);
  assert.match(html, /action:"lead"/);
  assert.match(compiled.pages["about.html"], /href="\?page=index\.html" data-jd-page="index\.html"/);
  assert.match(compiled.pages["about.html"], /window\.JDApp=/);
});

test("password hashes and session tokens are salted, verifiable and non-reversible", async () => {
  const hash1 = await hashAppPassword("correct horse battery");
  const hash2 = await hashAppPassword("correct horse battery");
  assert.match(hash1, /^pbkdf2_sha256\$120000\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
  assert.notEqual(hash1, hash2);
  assert.equal(await verifyAppPassword("correct horse battery", hash1), true);
  assert.equal(await verifyAppPassword("wrong password", hash1), false);
  assert.equal(await verifyAppPassword("correct horse battery", "plain"), false);
  assert.equal(await verifyAppPassword("correct horse battery", "pbkdf2_sha256$1000$zz$" + "0".repeat(64)), false);
  const token = createAppSessionToken();
  assert.match(token, /^[0-9a-f]{64}$/);
  assert.notEqual(token, createAppSessionToken());
  const hashed = await hashAppSessionToken(token);
  assert.match(hashed, /^[0-9a-f]{64}$/);
  assert.equal(hashed, await hashAppSessionToken(token));
  assert.notEqual(hashed, token);
});

test("customer emails are normalised and validated", () => {
  assert.equal(normaliseAppEmail("  Ada@Example.COM "), "ada@example.com");
  assert.equal(normaliseAppEmail("not-an-email"), "");
  assert.equal(normaliseAppEmail("a@b.c"), "");
  assert.equal(normaliseAppEmail("user@example.com"), "user@example.com");
});
test("rejectPlaceholderContent blocks placeholder and garbage project files", () => {
  const good = [{ path: "index.html", content: "<main><h1>Kola Store</h1><p>Fresh giant kola nuts, ₹2500 each.</p></main>" }];
  assert.equal(rejectPlaceholderContent(good), null);
  assert.equal(rejectPlaceholderContent([]), null);
  const cases = [
    [{ path: "index.html", content: "<p>Lorem ipsum dolor sit amet.</p>" }],
    [{ path: "app.js", content: "console.log('placeholder');" }],
    [{ path: "index.html", content: "<h1>Coming soon</h1>" }],
    [{ path: "styles.css", content: "body { /* TODO */ }" }],
    [{ path: "index.html", content: "<h1>Your Company</h1>" }],
    [{ path: "index.html", content: "<h1>Widget Co</h1><p>test 123</p>" }],
    [{ path: "readme.md", content: "# Sample brand" }],
  ];
  for (const files of cases) {
    const r = rejectPlaceholderContent(files);
    assert.ok(r && r.error, JSON.stringify(files));
    assert.match(r.error, /placeholder or garbage content/);
  }
});
