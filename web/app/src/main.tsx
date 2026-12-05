import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { App } from "./App.tsx";
import "./global.css";

const root = document.getElementById("root");
if (!root) throw new Error("#root missing");

// The basename keeps its trailing slash ("/grapplemap/"): React Router renders the root route as
// exactly the basename, so a slash-less basename would turn every query update on the search
// page into "/grapplemap?…". The one URL that then wouldn't match, "/grapplemap" itself, is
// normalised here (hosts normally redirect it already).
const base = import.meta.env.BASE_URL;
if (`${window.location.pathname}/` === base)
  window.history.replaceState(null, "", `${base}${window.location.search}${window.location.hash}`);

createRoot(root).render(
  <StrictMode>
    {/* Location updates are applied synchronously (not in a transition), so controls that read
        their value from the URL never show a stale value between two quick inputs. */}
    <BrowserRouter basename={base} useTransitions={false}>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
