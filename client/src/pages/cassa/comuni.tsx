// Pezzi comuni delle schede della Cassa.
import type { ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { cx } from "@/components/ui";
import { euro } from "@shared/formati";

export interface Conto {
  id: number; nome: string; banca: string | null; iban: string | null; saldoIniziale: number; dataSaldo: string | null;
  saldo: number; totaleMovimenti: number; numeroMovimenti: number; ultimoMovimento: string | null;
}

export interface Voce {
  fonte: "rata" | "fattura_emessa" | "fattura_ricevuta" | "costo_cantiere" | "costo_fisso";
  id: number; descrizione: string; data: string | null; importo: number; cantiereId: number | null; cantiere: string | null; scaduta: boolean;
}

export const NOMI_FONTI: Record<Voce["fonte"], string> = {
  rata: "Rata di cantiere",
  fattura_emessa: "Fattura emessa",
  fattura_ricevuta: "Fattura ricevuta",
  costo_cantiere: "Costo di cantiere",
  costo_fisso: "Costo fisso",
};

/** Panoramica (saldi e conti): la usano più schede. */
export function usePanoramica() {
  return useQuery<any>({ queryKey: ["cassa", "panoramica"], queryFn: () => api.get("/api/cassa/panoramica") });
}

/** Dopo ogni modifica si ricaricano tutti i dati della cassa (e quelli collegati). */
export function useAggiornaCassa() {
  const qc = useQueryClient();
  return () => {
    for (const k of ["cassa", "movimenti", "conti", "costi_fissi", "cantiere_rate", "fatture"]) qc.invalidateQueries({ queryKey: [k] });
  };
}

/** Importo con colore: verde le entrate, rosso le uscite. */
export function Importo({ valore, segno, className, grassetto }: { valore: number | null | undefined; segno?: boolean; className?: string; grassetto?: boolean }) {
  const v = Number(valore ?? 0);
  return (
    <span className={cx("whitespace-nowrap tabular-nums", v < 0 ? "text-red-600 dark:text-red-400" : v > 0 && segno ? "text-emerald-700 dark:text-emerald-400" : "", grassetto && "font-semibold", className)}>
      {segno && v > 0 ? "+" : ""}{euro(v)}
    </span>
  );
}

/** Riquadro con un numero importante. */
export function Cifra({ titolo, valore, nota, colore, icona }: { titolo: string; valore: ReactNode; nota?: ReactNode; colore?: "verde" | "rosso" | "blu" | "giallo"; icona?: ReactNode }) {
  const c = {
    verde: "text-emerald-700 dark:text-emerald-400",
    rosso: "text-red-600 dark:text-red-400",
    blu: "text-brand-600 dark:text-brand-300",
    giallo: "text-amber-700 dark:text-amber-400",
  }[colore ?? "blu"];
  return (
    <div className="scheda p-4">
      <div className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">{icona}{titolo}</div>
      <div className={cx("mt-1 text-2xl font-bold tabular-nums tracking-tight", c)}>{valore}</div>
      {nota && <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">{nota}</div>}
    </div>
  );
}

/** Contenitore che diventa una tabella su schermi grandi e resta scorrevole sul telefono. */
export function TabellaScorrevole({ children }: { children: ReactNode }) {
  return <div className="scorri-x -mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0"><table className="tabella w-full">{children}</table></div>;
}

export function primoDelMese(oggi = new Date()) {
  return `${oggi.getFullYear()}-${String(oggi.getMonth() + 1).padStart(2, "0")}-01`;
}
export function oggiIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
