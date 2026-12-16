// Regole della coda delle modifiche fatte senza connessione (solo logica, senza browser: è provata dai test).

export type ParteModulo = [nome: string, valore: string | Blob, nomeFile?: string];

export interface VoceCoda {
  id?: number;
  utenteId: number;
  metodo: "POST" | "PUT" | "PATCH" | "DELETE";
  url: string;
  corpo?: unknown;
  /** Presente al posto di "corpo" quando la richiesta porta dei file. */
  modulo?: ParteModulo[];
  /** Identificativo unico: il server lo usa per non registrare due volte la stessa modifica. */
  rid: string;
  creata: number;
  tentativi: number;
  errore?: string | null;
}

const ESCLUSI = /^\/api\/(accesso|uscita|io|utenti|impostazioni|azienda|cestino|meta|assistente|importa|email|notifiche|cassa|contratti|magazzino|presenze\/(mese|email))(\/|$)/;
const RISORSA = /^\/api\/[a-z_]+\/\d+$/;
const RIGA = /^\/api\/[a-z_]+\/\d+\/righe\/\d+$/;
const CREA = /^\/api\/[a-z_]+$/;
const ALTRI_POST = [
  /^\/api\/[a-z_]+\/\d+\/righe$/,
  /^\/api\/[a-z_]+\/riordina$/,
  /^\/api\/contatti\/\d+\/(attivita|promemoria)$/,
  /^\/api\/presenze\/rapide$/,
  /^\/api\/preventivi\/\d+\/stato$/,
  /^\/api\/clienti\/completo$/,
];

/** true se la modifica può aspettare la rete: salvataggi semplici, non operazioni che servono subito la risposta del server. */
export function accodabile(metodo: string, url: string): boolean {
  const p = url.split("?")[0];
  if (ESCLUSI.test(p)) return false;
  if (metodo === "PATCH" || metodo === "DELETE") return RISORSA.test(p) || RIGA.test(p);
  if (metodo === "POST") return CREA.test(p) || ALTRI_POST.some((r) => r.test(p));
  if (metodo === "PUT") return /^\/api\/clienti\/\d+\/completo$/.test(p);
  return false;
}

const oggetto = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

/**
 * Decide come una modifica nuova entra nella coda:
 * - due modifiche alla stessa scheda diventano una sola (vale l'ultimo valore di ogni campo);
 * - un'eliminazione annulla le modifiche in attesa sulla stessa scheda;
 * - lo stesso salvataggio premuto due volte non viene registrato due volte.
 * Restituisce le voci da togliere e quella da scrivere (null = è già in coda).
 */
export function unisci(coda: VoceCoda[], nuova: VoceCoda): { togli: number[]; scrivi: VoceCoda | null } {
  const stesse = coda.filter((v) => v.utenteId === nuova.utenteId && v.url === nuova.url && !v.errore && !v.modulo && !nuova.modulo);
  if (nuova.metodo === "PATCH") {
    const prec = stesse.filter((v) => v.metodo === "PATCH").pop();
    if (prec && oggetto(prec.corpo) && oggetto(nuova.corpo)) return { togli: [], scrivi: { ...prec, corpo: { ...prec.corpo, ...nuova.corpo } } };
  }
  if (nuova.metodo === "PUT") {
    const prec = stesse.filter((v) => v.metodo === "PUT").pop();
    if (prec) return { togli: [], scrivi: { ...prec, corpo: nuova.corpo } };
  }
  if (nuova.metodo === "DELETE") {
    if (stesse.some((v) => v.metodo === "DELETE")) return { togli: [], scrivi: null };
    return { togli: stesse.filter((v) => v.metodo === "PATCH" || v.metodo === "PUT").map((v) => v.id!), scrivi: nuova };
  }
  if (nuova.metodo === "POST") {
    const testo = JSON.stringify(nuova.corpo ?? null);
    if (stesse.some((v) => v.metodo === "POST" && JSON.stringify(v.corpo ?? null) === testo)) return { togli: [], scrivi: null };
  }
  return { togli: [], scrivi: nuova };
}

/** Risorsa e numero di scheda ricavati dall'indirizzo: "/api/clienti/12" -> { nome: "clienti", id: 12 }. */
export function bersaglio(url: string): { nome: string; id: number | null } {
  const m = url.split("?")[0].match(/^\/api\/([a-z_]+)(?:\/(\d+))?/);
  return { nome: m?.[1] ?? "", id: m?.[2] ? Number(m[2]) : null };
}

const AZIONI: Record<string, string> = { POST: "Nuovo inserimento", PUT: "Modifica", PATCH: "Modifica", DELETE: "Eliminazione" };

/** Descrizione leggibile di una voce in attesa, per l'elenco mostrato all'utente. */
export function descrivi(v: Pick<VoceCoda, "metodo" | "url" | "modulo">): string {
  const p = v.url.split("?")[0];
  const { nome, id } = bersaglio(p);
  const cosa = nome.replace(/_/g, " ");
  if (v.modulo) return `Caricamento file`;
  if (/\/riordina$/.test(p)) return `Nuovo ordine: ${cosa}`;
  if (/\/attivita$/.test(p)) return `Attività sul contatto n. ${id}`;
  if (/\/promemoria$/.test(p)) return `Promemoria sul contatto n. ${id}`;
  if (/\/stato$/.test(p)) return `Cambio di stato: preventivo n. ${id}`;
  if (/\/righe(\/\d+)?$/.test(p)) return `${v.metodo === "POST" ? "Nuova riga" : v.metodo === "DELETE" ? "Riga tolta" : "Riga modificata"}: ${cosa} n. ${id}`;
  return `${AZIONI[v.metodo] ?? "Modifica"}: ${cosa}${id ? ` n. ${id}` : ""}`;
}
