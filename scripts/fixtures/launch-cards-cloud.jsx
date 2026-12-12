// Layout fixture: a business's JD Cloud panel with its plan and a quote, with
// the production components and only the CSS that is loaded when JD Cloud
// opens from a business: the app styles, ChatHome's (the business workspace
// always renders its chat) and the CloudPanel chunk's. Not the LaunchCards
// chunk's: a quote here must not depend on it. ?theme=light|dark.
import React from "react";
import { createRoot } from "react-dom/client";
import "../../src/styles/app.css";
import "../../src/chat/chat-home.css";
import "../../src/chat/structured-response.css";
import { CloudPanel } from "../../src/cloud/CloudPanel.jsx";

const params = new URLSearchParams(location.search);
const theme = params.get("theme") === "dark" ? "dark" : "light";
document.documentElement.dataset.theme = theme;
document.body.dataset.theme = theme;

createRoot(document.getElementById("root")).render(
  <div className="jd-hub business-workspace">
    <div className="jd-hub-inner">
      <CloudPanel business={{ id: "00000000-0000-4000-8000-0000000000b1", name: "Lekki Laundry Co" }} role="owner" onClose={() => {}} />
    </div>
  </div>,
);
