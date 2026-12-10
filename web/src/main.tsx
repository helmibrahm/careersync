import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/geist";
import "./styles.css";
import { CareerSync } from "./applications/CareerSync";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <CareerSync />
  </StrictMode>,
);
