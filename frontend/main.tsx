import { t, format } from "./i18n";
import React from "react";
import { createRoot } from "react-dom/client";
import Workbench from "./Workbench";
import "./style.css";
createRoot(document.getElementById("datascope-root")!).render(
  <React.StrictMode>
    <Workbench />
  </React.StrictMode>,
);
