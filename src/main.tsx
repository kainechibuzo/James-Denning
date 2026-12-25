import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Capacitor } from "@capacitor/core";
import { StatusBar, Style } from "@capacitor/status-bar";
import "./index.css";
import App from "./App";

// Native platform bootstrap — safe no-ops on the web; only activates inside
// the Android WebView.
if (Capacitor.isNativePlatform()) {
  StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
  StatusBar.setBackgroundColor({ color: "#101214" }).catch(() => {});
  StatusBar.setOverlaysWebView({ overlay: false }).catch(() => {});
}

// Service worker (PWA — web production only, never inside Capacitor).
if (import.meta.env.PROD && !Capacitor.isNativePlatform() && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js", { scope: "/" })
      .then((reg) => console.log("[SW] registered, scope:", reg.scope))
      .catch((err) => console.warn("[SW] registration failed:", err));

    let _reloading = false;
    navigator.serviceWorker.addEventListener("message", (e) => {
      if (e.data && e.data.type === "RELOAD_FOR_NEW_BUILD" && !_reloading) {
        _reloading = true;
        console.warn("[SW] new build detected, reloading…");
        location.reload();
      }
    });
  });
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
