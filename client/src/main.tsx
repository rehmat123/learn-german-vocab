import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import App from "./App";
import { isUnauthorized } from "./api";
// Latin subset covers German (ä ö ü ß) and keeps the bundle small.
import "@fontsource/fira-sans/latin-400.css";
import "@fontsource/fira-sans/latin-400-italic.css";
import "@fontsource/fira-sans/latin-500.css";
import "@fontsource/fira-sans/latin-600.css";
import "@fontsource/fira-sans/latin-700.css";
import "./index.css";

const queryClient = new QueryClient({
  defaultOptions: {
    // Retry once, but never a 401: the session is gone and retrying only delays the login screen.
    queries: { refetchOnWindowFocus: false, retry: (failures, error) => failures < 1 && !isUnauthorized(error) },
  },
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
