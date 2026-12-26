import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { register } from "./offline/register";
import "./index.css";

const page = new URLSearchParams(location.search), warning = page.has("warning"), demo = page.has("demo"), ops = page.has("ops");
// one page per visit: the code of the others is never loaded
const Page = lazy(() => (warning ? import("./warning/Warning") : demo ? import("./futures/Futures") : ops ? import("./ops/Ops") : import("./App")));

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Suspense fallback={warning || demo ? <div className="p-6">Loading factory…</div> : null}><Page /></Suspense>
  </StrictMode>);
window.addEventListener("load", () => void register());
