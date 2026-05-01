import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "./lib/queryClient";
import { installTenantFetchInterceptor } from "./lib/tenant";
import App from "./App";
import "./index.css";

installTenantFetchInterceptor();

const root = document.getElementById("root");
if (!root) throw new Error("Mangler #root i index.html");

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
