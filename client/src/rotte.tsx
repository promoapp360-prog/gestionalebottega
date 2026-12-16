// Elenco delle pagine. Ogni pagina si carica solo quando serve (bundle più leggero sul telefono).
// "file" è il percorso in src/pages senza estensione; il file deve esportare la pagina come default.
import { lazy, type ComponentType, type LazyExoticComponent } from "react";
import type { Permesso } from "@shared/permessi";

export interface Rotta { percorso: string; permesso: Permesso; Pagina: LazyExoticComponent<ComponentType<any>> }

const ELENCO: { percorso: string; file: string; permesso: Permesso }[] = [
  { percorso: "/", file: "Bacheca", permesso: "bacheca" },
  // fase 2
  { percorso: "/contatti", file: "contatti/Contatti", permesso: "contatti" },
  { percorso: "/contatti/:id", file: "contatti/SchedaContatto", permesso: "contatti" },
  { percorso: "/clienti", file: "clienti/Clienti", permesso: "clienti" },
  { percorso: "/clienti/:id", file: "clienti/SchedaCliente", permesso: "clienti" },
  { percorso: "/pratiche", file: "pratiche/Pratiche", permesso: "pratiche" },
  { percorso: "/pratiche/:id", file: "pratiche/SchedaPratica", permesso: "pratiche" },
  { percorso: "/pratiche/:id/sopralluogo", file: "pratiche/Sopralluogo", permesso: "pratiche" },
  // fase 3
  { percorso: "/prezzario", file: "prezzario/Prezzario", permesso: "prezzario" },
  { percorso: "/preventivi", file: "preventivi/Preventivi", permesso: "preventiviLeggi" },
  { percorso: "/preventivi/:id", file: "preventivi/EditorPreventivo", permesso: "preventiviLeggi" },
  // fase 4
  { percorso: "/cantieri", file: "cantieri/Cantieri", permesso: "cantieri" },
  { percorso: "/cantieri/:id", file: "cantieri/SchedaCantiere", permesso: "cantieri" },
  // fase 5
  { percorso: "/ordini", file: "ordini/Ordini", permesso: "ordini" },
  { percorso: "/ordini/:id", file: "ordini/SchedaOrdine", permesso: "ordini" },
  { percorso: "/materiali", file: "ordini/Materiali", permesso: "ordini" },
  { percorso: "/materiali/:id", file: "ordini/SchedaMateriali", permesso: "ordini" },
  { percorso: "/magazzino", file: "ordini/Magazzino", permesso: "magazzino" },
  { percorso: "/fornitori", file: "ordini/Fornitori", permesso: "ordini" },
  { percorso: "/cataloghi", file: "ordini/Cataloghi", permesso: "ordini" },
  { percorso: "/cataloghi/:id", file: "ordini/SchedaCatalogo", permesso: "ordini" },
  { percorso: "/mezzi", file: "ordini/Mezzi", permesso: "mezzi" },
  { percorso: "/attrezzature", file: "ordini/Attrezzature", permesso: "mezzi" },
  // fase 6
  { percorso: "/documenti-azienda", file: "amministrazione/DocumentiAzienda", permesso: "amministrazione" },
  { percorso: "/pratiche-amministrative", file: "amministrazione/PraticheAmministrative", permesso: "amministrazione" },
  { percorso: "/contratti", file: "amministrazione/Contratti", permesso: "amministrazione" },
  { percorso: "/subappaltatori", file: "amministrazione/Subappaltatori", permesso: "personale" },
  { percorso: "/artigiani", file: "amministrazione/Artigiani", permesso: "personale" },
  { percorso: "/operai", file: "amministrazione/Operai", permesso: "personale" },
  { percorso: "/presenze", file: "amministrazione/Presenze", permesso: "presenze" },
  { percorso: "/documenti-cantiere", file: "amministrazione/DocumentiCantiere", permesso: "amministrazione" },
  { percorso: "/fatture", file: "amministrazione/Fatture", permesso: "fatture" },
  // fase 7
  { percorso: "/cassa", file: "cassa/Cassa", permesso: "cassa" },
  // fase 8
  { percorso: "/promemoria", file: "Promemoria", permesso: "promemoria" },
  { percorso: "/assistente", file: "Assistente", permesso: "assistente" },
  { percorso: "/cronologia", file: "Cronologia", permesso: "cronologia" },
  { percorso: "/cestino", file: "Cestino", permesso: "cestino" },
  { percorso: "/impostazioni", file: "Impostazioni", permesso: "bacheca" },
];

const PAGINE = import.meta.glob<{ default: ComponentType<any> }>("./pages/**/*.tsx");

export const ROTTE: Rotta[] = ELENCO.filter((r) => PAGINE[`./pages/${r.file}.tsx`]).map((r) => ({
  percorso: r.percorso,
  permesso: r.permesso,
  Pagina: lazy(PAGINE[`./pages/${r.file}.tsx`]),
}));

/** Percorsi realmente disponibili (per nascondere dal menu le voci non ancora presenti). */
export const PERCORSI_ATTIVI = new Set(ROTTE.map((r) => r.percorso));

/**
 * Scarica in sottofondo il codice di tutte le pagine, una alla volta, quando il dispositivo è libero:
 * così il passaggio da una sezione all'altra è immediato e le pagine si aprono anche senza rete.
 */
let precaricate = false;
export function precaricaPagine() {
  if (precaricate || (navigator as any).connection?.saveData) return;
  precaricate = true;
  const fila = ELENCO.map((r) => PAGINE[`./pages/${r.file}.tsx`]).filter(Boolean);
  const libero: (f: () => void) => void = (window as any).requestIdleCallback ?? ((f) => setTimeout(f, 200));
  const prossima = () => {
    const carica = fila.shift();
    if (!carica) return;
    carica().catch(() => {}).finally(() => libero(prossima));
  };
  setTimeout(() => libero(prossima), 1500);
}
