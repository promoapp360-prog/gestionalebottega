import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "@/lib/api";
import { SessioneProvider } from "@/lib/sessione";
import { ConfermaProvider, ToastProvider } from "@/components/ui";
import { avviaFuoriLinea } from "@/lib/fuoriLinea";
import App from "./App";
import "./index.css";

// prima si riprendono gli ultimi dati salvati sul dispositivo, poi si mostra l'app
avviaFuoriLinea(queryClient).catch(() => {}).finally(() => createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <ConfermaProvider>
          <SessioneProvider>
            <App />
          </SessioneProvider>
        </ConfermaProvider>
      </ToastProvider>
    </QueryClientProvider>
  </StrictMode>,
));

// app installabile sul telefono
if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
}
