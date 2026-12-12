import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root mount point");
const path = location.pathname.replace(/\/$/, "");
// The URL selects the entry at runtime. Review pages must never initialize the game store or audio.
const Entry = path === "/card-review" || path === "/role-review"
  ? (await import("./card-review.tsx"))[path === "/card-review" ? "CardReviewApp" : "RoleReviewApp"]
  : (await import("./App.tsx")).App;
createRoot(root).render(<StrictMode><Entry /></StrictMode>);

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  void navigator.serviceWorker.register("/sw.js").catch((error: unknown) => {
    console.error("Service worker registration failed", error);
  });
}
