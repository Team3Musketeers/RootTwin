import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { lazy, Suspense } from "react";

const warning = new URLSearchParams(location.search).has("warning");
const demo = new URLSearchParams(location.search).has("demo");
const Demo = warning ? lazy(() => import("./warning/Warning")) : lazy(() => import("./futures/Futures"));

createRoot(document.getElementById("root")!).render(<StrictMode>{demo || warning
  ? <Suspense fallback={<div className="p-6">Loading factory…</div>}><Demo /></Suspense>
  : <App />}</StrictMode>);
