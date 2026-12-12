// Layout fixture: the Billing page as the workspace shows it, with the
// production component, the app styles and the page's own chunk CSS, inside
// the same <main class="jd-workspace-page"> the shell renders (12px padding on
// phones, 20px otherwise). ?theme=light|dark plus the client's ?state= and
// ?checkout= parameters.
import React from "react";
import { createRoot } from "react-dom/client";
import "../../src/styles/app.css";
import { BillingPage } from "../../src/pages/billing.jsx";

const params = new URLSearchParams(location.search);
const theme = params.get("theme") === "dark" ? "dark" : "light";
document.documentElement.dataset.theme = theme;
document.body.dataset.theme = theme;
const phone = innerWidth < 768;

createRoot(document.getElementById("root")).render(
  <main className="jd-workspace-page" style={{ flex: 1, padding: phone ? 12 : 20, overflowY: "auto", background: "var(--jd-paper)" }}>
    <BillingPage ctx={{ selectedSchool: { id: "00000000-0000-4000-8000-0000000000a1", name: "Kaine Ventures" }, user: { role: "owner", id: "owner" } }} />
  </main>,
);
