// Tipi e funzioni di supporto dell'editor preventivi.
import { STATI_PREVENTIVO } from "@shared/costanti";

export interface Misura { descrizione: string | null; simili: number | null; lunghezza: number | null; larghezza: number | null; altezza: number | null }
export interface Voce {
  id: number; // negativo = nuova (non ancora salvata)
  tipo: "voce" | "testo";
  voceId: number | null;
  codice: string | null;
  descrizione: string;
  um: string | null;
  prezzo: number;
  prezzoSub?: number | null;
  quantita: number;
  usaMisure: boolean;
  evidenziata: boolean;
  misure: Misura[];
}
export interface Sezione { id: number; titolo: string; categoriaId: number | null; voci: Voce[] }
export interface Infisso { id: number; tipo: string | null; larghezza: number | null; altezza: number | null; quantita: number | null; note: string | null }
export interface Rata { descrizione: string; percentuale: number }

export interface Testa {
  clienteId: number;
  indirizzoCantiere: string | null;
  oggetto: string | null;
  data: string | null;
  validitaGiorni: number | null;
  tempiEsecuzione: string | null;
  rate: Rata[];
  condizioniPagamento: string | null;
  noteCliente: string | null;
  noteInterne?: string | null;
  maggiorazione?: number;
  sconto: number;
  iva: number;
  minimoInfissi?: number | null;
}

export interface ConfigEditor {
  misureParziali: boolean; infissi: boolean; prezziSub: boolean; ivaPredefinita: number; validita: number; minimoInfissi: number; schemaRate: Rata[];
}

export interface RispostaCompleta {
  preventivo: Testa & {
    id: number; numero: string; stato: string; revisione: number; definitivo: boolean; definitivoIl: string | null;
    cantiereId: number | null; praticaId: number | null; modificatoIl: string;
  };
  cliente: { id: number; tipo: string; nome: string | null; cognome: string | null; ragioneSociale: string | null; cellulare: string | null; email: string | null } | null;
  pratica: { id: number; titolo: string | null } | null;
  sezioni: Sezione[];
  infissi: Infisso[];
  riepilogo: { imponibile: number; sconto: number; imponibileScontato: number; iva: number; totale: number; costoSubappalto?: number; margine?: number; marginePerc?: number };
  versioni: number;
  config: ConfigEditor;
  permessi: { scrivi: boolean; interni: boolean; margini: boolean };
  nuovaRevisione?: boolean;
}

let contatore = -1;
/** Identificativo provvisorio per righe nuove (negativo). */
export const nuovoId = () => contatore--;

export const voceVuota = (tipo: "voce" | "testo" = "voce"): Voce => ({
  id: nuovoId(), tipo, voceId: null, codice: null, descrizione: "", um: tipo === "voce" ? "mq" : null, prezzo: 0, prezzoSub: null,
  quantita: tipo === "voce" ? 1 : 0, usaMisure: false, evidenziata: false, misure: [],
});

export const COLORI_STATO: Record<string, string> = {
  da_fare: "bg-slate-400",
  in_esecuzione: "bg-sky-500",
  da_mandare: "bg-amber-500",
  consegnati: "bg-violet-500",
  revisione_firma: "bg-brand-500",
  accettato: "bg-emerald-500",
  rifiutato: "bg-red-500",
};
export const COLORE_ETICHETTA_STATO: Record<string, string> = {
  da_fare: "grigio", in_esecuzione: "blu", da_mandare: "giallo", consegnati: "viola", revisione_firma: "blu", accettato: "verde", rifiutato: "rosso",
};
export const nomeStato = (s: string) => STATI_PREVENTIVO.find((x) => x.valore === s)?.etichetta ?? s;

/** Numerazione delle voci: "1.1", "1.2"… (le righe di solo testo non hanno numero). */
export function numeriVoci(sezioni: Sezione[]): Map<number, string> {
  const m = new Map<number, string>();
  sezioni.forEach((s, i) => {
    let n = 0;
    for (const v of s.voci) if (v.tipo === "voce") m.set(v.id, `${i + 1}.${++n}`);
  });
  return m;
}
