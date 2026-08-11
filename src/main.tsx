import React from "react";
import { createRoot } from "react-dom/client";
import OtamatoneStudio from "./OtamatoneStudio";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <React.StrictMode><OtamatoneStudio /></React.StrictMode>,
);
