// Ruoli e permessi. Il server controlla questi permessi a ogni rotta;
// il client li usa solo per mostrare o nascondere i pulsanti.

export const RUOLI = ["titolare", "amministratore", "ufficio_tecnico", "commerciale", "tecnico_cantiere"] as const;
export type Ruolo = (typeof RUOLI)[number];

export const NOMI_RUOLI: Record<Ruolo, string> = {
  titolare: "Titolare",
  amministratore: "Amministratore",
  ufficio_tecnico: "Ufficio tecnico",
  commerciale: "Commerciale",
  tecnico_cantiere: "Tecnico di cantiere",
};

const DIREZIONE: Ruolo[] = ["titolare", "amministratore"];

export const PERMESSI = {
  bacheca: [...RUOLI],
  // contatti in arrivo (Meta, sito, telefono): il Commerciale vede i suoi e quelli non ancora assegnati
  contatti: ["titolare", "amministratore", "commerciale"],
  // vedere i contatti di tutti e assegnarli ad altri
  contattiTutti: DIREZIONE,
  clienti: ["titolare", "amministratore", "ufficio_tecnico", "commerciale"],
  pratiche: ["titolare", "amministratore", "ufficio_tecnico", "commerciale"],
  sopralluoghi: ["titolare", "amministratore", "ufficio_tecnico", "commerciale"],
  preventiviLeggi: ["titolare", "amministratore", "ufficio_tecnico", "commerciale"],
  preventiviScrivi: ["titolare", "amministratore", "ufficio_tecnico"],
  prezzario: ["titolare", "amministratore", "ufficio_tecnico"],
  // prezzi del subappaltatore, ricarico, maggiorazione interna, minimo infissi, note interne
  prezziInterni: ["titolare", "amministratore", "ufficio_tecnico"],
  // margini, utile, scheda Economica del cantiere
  margini: DIREZIONE,
  cantieri: ["titolare", "amministratore", "ufficio_tecnico", "tecnico_cantiere"],
  cantieriScrivi: ["titolare", "amministratore", "ufficio_tecnico"],
  economica: DIREZIONE,
  ordini: ["titolare", "amministratore", "ufficio_tecnico"],
  magazzino: ["titolare", "amministratore", "ufficio_tecnico"],
  mezzi: ["titolare", "amministratore", "ufficio_tecnico"],
  amministrazione: DIREZIONE,
  personale: DIREZIONE,
  presenze: ["titolare", "amministratore", "ufficio_tecnico", "tecnico_cantiere"],
  fatture: DIREZIONE,
  cassa: DIREZIONE,
  impostazioni: DIREZIONE,
  utenti: DIREZIONE,
  cronologia: DIREZIONE,
  cestino: DIREZIONE,
  svuotaCestino: ["titolare"],
  backup: DIREZIONE,
  ripristinoBackup: ["titolare"],
  promemoria: [...RUOLI],
  assistente: ["titolare", "amministratore", "ufficio_tecnico"],
} satisfies Record<string, Ruolo[]>;

export type Permesso = keyof typeof PERMESSI;

export function puo(ruolo: string | undefined | null, permesso: Permesso): boolean {
  if (!ruolo) return false;
  return (PERMESSI[permesso] as string[]).includes(ruolo);
}

export function tuttiIPermessi(ruolo: string): Permesso[] {
  return (Object.keys(PERMESSI) as Permesso[]).filter((p) => puo(ruolo, p));
}
