// Valori predefiniti delle impostazioni (si fondono con quelli salvati).
import { SCHEMA_RATE_PREDEFINITO } from "./costanti";

export interface ConfigPreventivi {
  prefisso: string;
  cifre: number;
  partenza: number;
  conAnno: boolean;
  ivaPredefinita: number;
  validita: number;
  prezziSub: boolean; // prezzi dei subappaltatori e ricarico attivi
  infissi: boolean; // riquadro infissi
  minimoInfissi: number; // mq
  misureParziali: boolean;
  schemaRate: { descrizione: string; percentuale: number }[];
  mappaLavorazioni: Record<string, number | null>; // codice lavorazione → id voce di prezzario
  giorniFermo: number; // preventivo "fermo" dopo N giorni senza modifiche
  prefissoOrdini: string;
}

export const CONFIG_PREVENTIVI: ConfigPreventivi = {
  prefisso: "PRV-",
  cifre: 4,
  partenza: 1,
  conAnno: false,
  ivaPredefinita: 10,
  validita: 30,
  prezziSub: true,
  infissi: false,
  minimoInfissi: 1.5,
  misureParziali: false,
  schemaRate: SCHEMA_RATE_PREDEFINITO,
  mappaLavorazioni: {},
  giorniFermo: 15,
  prefissoOrdini: "ORD-",
};

export interface ConfigStampa {
  logo: boolean;
  posizioneLogo: "sinistra" | "centro" | "destra";
  colore: string;
  intestazione: string; // testo libero sotto i dati aziendali
  piePagina: string;
  introduzione: string;
  condizioni: string;
  noteLegali: string;
  firma: boolean; // spazi per le firme
  firmaAzienda: boolean; // immagine della firma aziendale
  colonne: { codice: boolean; um: boolean; quantita: boolean; prezzo: boolean; totale: boolean };
  soloTotaliSezione: boolean;
  mostraSconto: boolean;
}

export const CONFIG_STAMPA: ConfigStampa = {
  logo: true,
  posizioneLogo: "sinistra",
  colore: "#3d52a0",
  intestazione: "",
  piePagina: "",
  introduzione: "",
  condizioni: "",
  noteLegali: "",
  firma: true,
  firmaAzienda: false,
  colonne: { codice: false, um: true, quantita: true, prezzo: true, totale: true },
  soloTotaliSezione: false,
  mostraSconto: true,
};

export const STAMPE_PREDEFINITE: Record<string, Partial<ConfigStampa>> = {
  preventivo: {
    introduzione: "Con la presente sottoponiamo alla Vostra attenzione la nostra migliore offerta per i lavori descritti di seguito.",
    condizioni: "I prezzi si intendono IVA esclusa salvo diversa indicazione. Eventuali lavori non compresi nel presente preventivo saranno quantificati a parte.",
  },
};

export function configStampa(tipo: string, salvata?: Partial<ConfigStampa> | null): ConfigStampa {
  return {
    ...CONFIG_STAMPA,
    ...(STAMPE_PREDEFINITE[tipo] ?? {}),
    ...(salvata ?? {}),
    colonne: { ...CONFIG_STAMPA.colonne, ...(salvata?.colonne ?? {}) },
  };
}

export function configPreventivi(salvata?: Partial<ConfigPreventivi> | null): ConfigPreventivi {
  return { ...CONFIG_PREVENTIVI, ...(salvata ?? {}) };
}

// ---------- contatti ----------
export interface ConfigContatti {
  /** a chi vanno i contatti che arrivano da soli (Meta): a nessuno, sempre alla stessa persona, a turno tra i commerciali */
  assegnazione: "nessuno" | "fisso" | "rotazione";
  utenteId: number | null;
  /** email di avviso a ogni nuovo contatto (all'indirizzo "Email avvisi" dei dati aziendali) */
  avvisoEmail: boolean;
}
export const CONFIG_CONTATTI: ConfigContatti = { assegnazione: "nessuno", utenteId: null, avvisoEmail: true };
export function configContatti(salvata?: Partial<ConfigContatti> | null): ConfigContatti {
  const c = { ...CONFIG_CONTATTI, ...(salvata ?? {}) };
  return { assegnazione: c.assegnazione, utenteId: c.utenteId ?? null, avvisoEmail: c.avvisoEmail !== false };
}
