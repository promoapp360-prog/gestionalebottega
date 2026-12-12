// Colori e etichette degli stati delle pratiche (usati da elenco, lavagna, schede).
import { STATI_PRATICA, etichetta } from "@shared/costanti";

export const COLORE_STATO: Record<string, string> = {
  bozza: "grigio",
  ufficio_tecnico: "viola",
  preventivo: "giallo",
  revisione: "blu",
  cantiere: "verde",
  archiviata: "grigio",
};
export const PALLINO_STATO: Record<string, string> = {
  bozza: "bg-slate-400",
  ufficio_tecnico: "bg-violet-500",
  preventivo: "bg-amber-500",
  revisione: "bg-brand-500",
  cantiere: "bg-emerald-500",
  archiviata: "bg-slate-300",
};
export const nomeStato = (s: string) => etichetta(STATI_PRATICA, s);
export { STATI_PRATICA };
