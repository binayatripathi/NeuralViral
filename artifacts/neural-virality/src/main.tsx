import { createRoot } from "react-dom/client";
import App from "./App";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { installCsrfFetch } from "./lib/csrfFetch";
import "./index.css";

// Wrap window.fetch to attach the double-submit CSRF token on same-origin
// state-changing requests. Must run before any code that calls fetch.
installCsrfFetch();

createRoot(document.getElementById("root")!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
