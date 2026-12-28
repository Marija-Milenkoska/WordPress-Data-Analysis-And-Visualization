import { t, format } from "./i18n";
import React from "react";
import { createRoot } from "react-dom/client";
import DashboardViewer from "./DashboardViewer";
import "./viewer.css";
document
  .querySelectorAll<HTMLElement>(".datascope-viewer[data-dashboard-id]")
  .forEach((element) => {
    const id = Number(element.dataset.dashboardId);
    if (Number.isSafeInteger(id) && id > 0)
      createRoot(element).render(<DashboardViewer id={id} />);
  });
