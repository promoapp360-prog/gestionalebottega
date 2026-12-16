import { createContext, useContext, useEffect, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ErroreApi } from "./api";
import { dimenticaDati } from "./fuoriLinea";
import type { Permesso } from "@shared/permessi";

export interface Utente {
  id: number;
  nome: string;
  ruolo: string;
  telefono: string | null;
  tema: string | null;
  primoAccesso: boolean;
  permessi: Permesso[];
  assistente: boolean;
}

interface Ctx {
  utente: Utente | null;
  caricamento: boolean;
  puo: (p: Permesso) => boolean;
  aggiorna: () => Promise<unknown>;
  esci: () => Promise<void>;
}

const Contesto = createContext<Ctx>(null as any);

export function applicaTema(tema: string | null | undefined) {
  const scuro = tema === "scuro";
  document.documentElement.classList.toggle("dark", scuro);
  try {
    localStorage.setItem("tema", scuro ? "scuro" : "chiaro");
  } catch {}
}

export function SessioneProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const q = useQuery<Utente | null>({
    queryKey: ["io"],
    queryFn: async () => {
      try {
        return await api.get<Utente>("/api/io");
      } catch (e) {
        if (e instanceof ErroreApi && e.stato === 401) return null;
        throw e;
      }
    },
    staleTime: 60_000,
  });

  useEffect(() => {
    const f = () => {
      qc.setQueryData(["io"], null);
      dimenticaDati();
    };
    window.addEventListener("sessione-scaduta", f);
    return () => window.removeEventListener("sessione-scaduta", f);
  }, [qc]);

  useEffect(() => {
    if (q.data) applicaTema(q.data.tema);
  }, [q.data?.tema]);

  const utente = q.data ?? null;
  const valore: Ctx = {
    utente,
    caricamento: q.isLoading,
    puo: (p) => !!utente?.permessi.includes(p),
    aggiorna: () => q.refetch(),
    esci: async () => {
      await api.post("/api/uscita").catch(() => {});
      qc.clear();
      qc.setQueryData(["io"], null);
      await dimenticaDati();
    },
  };
  return <Contesto.Provider value={valore}>{children}</Contesto.Provider>;
}

export const useSessione = () => useContext(Contesto);
