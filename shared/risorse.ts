// Definizione condivisa delle "risorse" (anagrafiche ed elenchi).
// Il server la usa per permessi, ricerca, filtri, campi interni ed esportazioni;
// il client per costruire elenchi e moduli. Le tabelle Drizzle sono collegate in server/risorse.ts.
import type { Permesso } from "./permessi";
import * as K from "./costanti";
import type { Opzione } from "./costanti";
import { nomeCliente } from "./formati";

export type TipoCampo =
  | "testo" | "testoLungo" | "numero" | "intero" | "euro" | "perc" | "data" | "dataOra" | "siNo"
  | "scelta" | "email" | "telefono" | "link" | "relazione" | "elenco" | "mese";

export interface Campo {
  chiave: string;
  etichetta: string;
  tipo: TipoCampo;
  opzioni?: Opzione[];
  elenco?: string; // nome dell'elenco modificabile (tabella elenchi)
  relazione?: string; // nome della risorsa collegata
  obbligatorio?: boolean;
  /** campo interno: esce dalle API solo per chi ha questo permesso */
  interno?: Permesso;
  inElenco?: boolean; // mostrato come colonna negli elenchi
  aiuto?: string;
  intera?: boolean; // occupa tutta la riga del modulo
  sezione?: string;
  predefinito?: unknown;
  nascosto?: boolean; // non mostrato nel modulo (impostato dal codice)
}

export interface DefRisorsa {
  nome: string; // usato nell'URL: /api/<nome>
  etichetta: string; // plurale
  singolare: string;
  leggi: Permesso;
  scrivi: Permesso;
  campi: Campo[];
  cerca: string[]; // campi su cui cercare
  filtri?: string[]; // campi filtrabili per uguaglianza
  ordina?: { campo: string; verso?: "asc" | "desc" }[];
  titolo: (r: any) => string;
  allegati?: boolean; // mostra il riquadro file
  scadenze?: string[]; // tipi di scadenza gestibili sulla scheda
  /** limitato ai cantieri assegnati per il tecnico di cantiere (tabelle con cantiereId) */
  perCantiere?: boolean;
}

const t = (chiave: string, etichetta: string, extra: Partial<Campo> = {}): Campo => ({ chiave, etichetta, tipo: "testo", ...extra });
const sel = (chiave: string, etichetta: string, opzioni: Opzione[], extra: Partial<Campo> = {}): Campo => ({ chiave, etichetta, tipo: "scelta", opzioni, ...extra });
const rel = (chiave: string, etichetta: string, relazione: string, extra: Partial<Campo> = {}): Campo => ({ chiave, etichetta, tipo: "relazione", relazione, ...extra });

export const RISORSE: Record<string, DefRisorsa> = {
  clienti: {
    nome: "clienti", etichetta: "Clienti", singolare: "Cliente", leggi: "clienti", scrivi: "clienti",
    campi: [
      sel("tipo", "Tipo", [{ valore: "privato", etichetta: "Persona fisica" }, { valore: "societa", etichetta: "Società" }], { predefinito: "privato" }),
      t("nome", "Nome", { inElenco: true }),
      t("cognome", "Cognome", { inElenco: true }),
      t("ragioneSociale", "Ragione sociale", { inElenco: true }),
      t("piva", "Partita IVA"),
      t("codiceFiscale", "Codice fiscale"),
      t("cellulare", "Cellulare", { tipo: "telefono", inElenco: true }),
      t("email", "Email", { tipo: "email", inElenco: true }),
      t("via", "Via"), t("civico", "Civico"), t("cap", "CAP"), t("citta", "Città", { inElenco: true }),
      t("note", "Note", { tipo: "testoLungo", intera: true }),
    ],
    cerca: ["nome", "cognome", "ragioneSociale", "cellulare", "email", "via", "citta", "codiceFiscale", "piva"],
    filtri: ["tipo"],
    ordina: [{ campo: "cognome" }, { campo: "ragioneSociale" }, { campo: "nome" }],
    titolo: (r) => nomeCliente(r) || `Cliente ${r.id}`,
    allegati: true,
  },
  contatti_cliente: {
    nome: "contatti_cliente", etichetta: "Contatti aggiuntivi", singolare: "Contatto", leggi: "clienti", scrivi: "clienti",
    campi: [
      rel("clienteId", "Cliente", "clienti", { obbligatorio: true, nascosto: true }),
      t("nome", "Nome", { obbligatorio: true, inElenco: true }), t("ruolo", "Ruolo", { inElenco: true }),
      t("telefono", "Telefono", { tipo: "telefono", inElenco: true }), t("email", "Email", { tipo: "email", inElenco: true }),
    ],
    cerca: ["nome", "telefono", "email"], filtri: ["clienteId"], titolo: (r) => r.nome,
  },
  prezzario_categorie: {
    nome: "prezzario_categorie", etichetta: "Categorie del prezzario", singolare: "Categoria", leggi: "prezzario", scrivi: "prezzario",
    campi: [t("nome", "Nome", { obbligatorio: true, inElenco: true }), { chiave: "ordine", etichetta: "Ordine", tipo: "intero", nascosto: true }],
    cerca: ["nome"], ordina: [{ campo: "ordine" }, { campo: "id" }], titolo: (r) => r.nome,
  },
  prezzario_voci: {
    nome: "prezzario_voci", etichetta: "Voci del prezzario", singolare: "Voce", leggi: "preventiviLeggi", scrivi: "prezzario",
    campi: [
      rel("categoriaId", "Categoria", "prezzario_categorie", { obbligatorio: true }),
      t("codice", "Codice", { inElenco: true }),
      t("descrizione", "Descrizione", { tipo: "testoLungo", obbligatorio: true, inElenco: true, intera: true }),
      sel("um", "Unità di misura", K.UNITA_MISURA.map((u) => ({ valore: u, etichetta: u })), { inElenco: true, predefinito: "mq" }),
      t("prezzo", "Prezzo unitario", { tipo: "euro", inElenco: true, obbligatorio: true }),
      t("prezzoSub", "Prezzo del subappaltatore", { tipo: "euro", interno: "prezziInterni", inElenco: true }),
      t("ricarico", "Ricarico %", { tipo: "perc", interno: "prezziInterni" }),
      { chiave: "ordine", etichetta: "Ordine", tipo: "intero", nascosto: true },
    ],
    cerca: ["codice", "descrizione"], filtri: ["categoriaId"], ordina: [{ campo: "ordine" }, { campo: "id" }],
    titolo: (r) => [r.codice, r.descrizione].filter(Boolean).join(" - "),
  },
  fornitori: {
    nome: "fornitori", etichetta: "Fornitori", singolare: "Fornitore", leggi: "ordini", scrivi: "ordini",
    campi: [
      t("azienda", "Azienda", { obbligatorio: true, inElenco: true }), t("piva", "Partita IVA"),
      t("referente", "Referente", { inElenco: true }), t("telefono", "Telefono", { tipo: "telefono", inElenco: true }),
      t("email", "Email", { tipo: "email", inElenco: true }), t("indirizzo", "Indirizzo", { intera: true }),
      t("categoria", "Categoria prodotti", { tipo: "elenco", elenco: "categorie_fornitori", inElenco: true }),
      rel("catalogoId", "Catalogo collegato", "cataloghi"),
      t("note", "Note", { tipo: "testoLungo", intera: true }),
    ],
    cerca: ["azienda", "referente", "telefono", "email", "piva"], filtri: ["categoria"], ordina: [{ campo: "azienda" }],
    titolo: (r) => r.azienda, allegati: true,
  },
  cataloghi: {
    nome: "cataloghi", etichetta: "Cataloghi", singolare: "Catalogo", leggi: "ordini", scrivi: "ordini",
    campi: [
      t("nome", "Nome", { obbligatorio: true, inElenco: true }), rel("fornitoreId", "Fornitore", "fornitori", { inElenco: true }),
      t("descrizione", "Descrizione", { tipo: "testoLungo", intera: true }),
    ],
    cerca: ["nome", "descrizione"], filtri: ["fornitoreId"], ordina: [{ campo: "nome" }], titolo: (r) => r.nome, allegati: true,
  },
  catalogo_articoli: {
    nome: "catalogo_articoli", etichetta: "Articoli", singolare: "Articolo", leggi: "ordini", scrivi: "ordini",
    campi: [
      rel("catalogoId", "Catalogo", "cataloghi", { obbligatorio: true, inElenco: true }),
      sel("gruppo", "Gruppo", K.GRUPPI_MATERIALI, { inElenco: true }),
      t("codice", "Codice", { inElenco: true }), t("descrizione", "Descrizione", { obbligatorio: true, inElenco: true, intera: true }),
      sel("um", "Unità di misura", K.UNITA_MISURA.map((u) => ({ valore: u, etichetta: u }))),
      t("prezzo", "Prezzo", { tipo: "euro", inElenco: true }), t("immagine", "Immagine (link)", { tipo: "link", intera: true }),
    ],
    cerca: ["codice", "descrizione"], filtri: ["catalogoId", "gruppo"], ordina: [{ campo: "descrizione" }],
    titolo: (r) => [r.codice, r.descrizione].filter(Boolean).join(" - "),
  },
  mezzi: {
    nome: "mezzi", etichetta: "Mezzi", singolare: "Mezzo", leggi: "mezzi", scrivi: "mezzi",
    campi: [
      t("nome", "Nome", { obbligatorio: true, inElenco: true }), t("tipo", "Tipo", { inElenco: true }), t("targa", "Targa", { inElenco: true }),
      t("marca", "Marca"), t("modello", "Modello"), t("telaio", "Telaio"), t("anno", "Anno", { tipo: "intero" }),
      sel("alimentazione", "Alimentazione", ["Gasolio", "Benzina", "Metano", "GPL", "Elettrico", "Ibrido"].map((v) => ({ valore: v, etichetta: v }))),
      t("km", "Km", { tipo: "intero" }), t("oreMotore", "Ore motore", { tipo: "intero" }),
      sel("stato", "Stato", K.STATI_MEZZO, { inElenco: true, predefinito: "disponibile" }),
      sel("proprieta", "Proprietà", K.PROPRIETA_MEZZO, { predefinito: "proprieta" }),
      sel("posizione", "Posizione", K.POSIZIONE_MEZZO, { inElenco: true, predefinito: "sede" }),
      rel("cantiereId", "Cantiere", "cantieri"), t("autista", "Autista", { inElenco: true }),
      t("note", "Note", { tipo: "testoLungo", intera: true }),
    ],
    cerca: ["nome", "targa", "marca", "modello", "autista"], filtri: ["stato", "proprieta", "posizione"], ordina: [{ campo: "nome" }],
    titolo: (r) => [r.nome, r.targa].filter(Boolean).join(" - "), allegati: true,
    scadenze: ["assicurazione", "bollo", "revisione", "tagliando", "altro"],
  },
  attrezzature: {
    nome: "attrezzature", etichetta: "Attrezzature", singolare: "Attrezzatura", leggi: "mezzi", scrivi: "mezzi",
    campi: [
      t("nome", "Nome", { obbligatorio: true, inElenco: true }), t("codice", "Codice", { inElenco: true }), t("gruppo", "Gruppo", { inElenco: true }),
      t("marca", "Marca"), t("modello", "Modello"), t("matricola", "Matricola"),
      sel("stato", "Stato", K.STATI_ATTREZZATURA, { inElenco: true, predefinito: "disponibile" }),
      sel("proprieta", "Proprietà", K.PROPRIETA_ATTREZZATURA, { predefinito: "proprieta" }),
      sel("posizione", "Posizione", K.POSIZIONE_ATTREZZATURA, { inElenco: true, predefinito: "magazzino" }),
      rel("cantiereId", "Cantiere", "cantieri"), t("affidataA", "Affidata a", { inElenco: true }), t("contaore", "Contaore", { tipo: "intero" }),
      t("note", "Note", { tipo: "testoLungo", intera: true }),
    ],
    cerca: ["nome", "codice", "gruppo", "matricola", "affidataA"], filtri: ["stato", "posizione", "gruppo"], ordina: [{ campo: "nome" }],
    titolo: (r) => [r.codice, r.nome].filter(Boolean).join(" - "), allegati: true,
    scadenze: ["verifica", "altro"],
  },
  scadenze: {
    nome: "scadenze", etichetta: "Scadenze", singolare: "Scadenza", leggi: "bacheca", scrivi: "bacheca",
    campi: [
      t("tipoEntita", "Collegata a", { nascosto: true, obbligatorio: true }), { chiave: "idEntita", etichetta: "Id", tipo: "intero", nascosto: true, obbligatorio: true },
      sel("tipo", "Tipo", K.TIPI_SCADENZA, { obbligatorio: true, inElenco: true }),
      t("descrizione", "Descrizione", { inElenco: true }),
      t("dataEmissione", "Data di emissione", { tipo: "data", aiuto: "Per il DURC la scadenza si calcola da sola: emissione + 120 giorni." }),
      t("data", "Scadenza", { tipo: "data", obbligatorio: true, inElenco: true }),
      t("completata", "Rinnovata / chiusa", { tipo: "siNo" }),
    ],
    cerca: ["descrizione", "tipo"], filtri: ["tipoEntita", "idEntita", "tipo"], ordina: [{ campo: "data" }],
    titolo: (r) => `${K.etichetta(K.TIPI_SCADENZA, r.tipo)} ${r.descrizione ?? ""}`.trim(), allegati: true,
  },
  subappaltatori: {
    nome: "subappaltatori", etichetta: "Subappaltatori", singolare: "Subappaltatore", leggi: "personale", scrivi: "personale",
    campi: [
      t("ragioneSociale", "Ragione sociale", { obbligatorio: true, inElenco: true }), t("piva", "Partita IVA", { inElenco: true }),
      t("iban", "IBAN"), t("sedeLegale", "Sede legale", { intera: true }), t("rea", "REA"), t("registroImprese", "Iscrizione Registro Imprese"),
      t("email", "Email (più indirizzi separati da virgola)", { inElenco: true }), t("pec", "PEC", { tipo: "email" }),
      t("telefono", "Telefono", { tipo: "telefono", inElenco: true }), t("legaleRappresentante", "Legale rappresentante"),
      t("cfLegaleRappresentante", "Codice fiscale del legale rappresentante"), t("lavorazioni", "Lavorazioni eseguite", { tipo: "testoLungo", intera: true }),
      t("note", "Note", { tipo: "testoLungo", intera: true }),
    ],
    cerca: ["ragioneSociale", "piva", "email", "telefono", "lavorazioni"], ordina: [{ campo: "ragioneSociale" }],
    titolo: (r) => r.ragioneSociale, allegati: true, scadenze: ["durc", "assicurazione", "altro"],
  },
  artigiani: {
    nome: "artigiani", etichetta: "Artigiani", singolare: "Artigiano", leggi: "personale", scrivi: "personale",
    campi: [
      t("nome", "Nome", { obbligatorio: true, inElenco: true }), t("ragioneSociale", "Ragione sociale", { inElenco: true }),
      t("pivaCf", "Partita IVA o codice fiscale"), t("email", "Email", { tipo: "email", inElenco: true }),
      t("telefono", "Telefono", { tipo: "telefono", inElenco: true }), t("iban", "IBAN"),
      t("tariffaOraria", "Tariffa oraria", { tipo: "euro", inElenco: true }), t("tariffaGiornaliera", "Tariffa giornaliera", { tipo: "euro" }),
      t("tariffaCorpo", "Tariffa a corpo", { tipo: "euro" }), t("note", "Note", { tipo: "testoLungo", intera: true }),
    ],
    cerca: ["nome", "ragioneSociale", "email", "telefono"], ordina: [{ campo: "nome" }],
    titolo: (r) => r.nome, allegati: true, scadenze: ["durc", "assicurazione", "altro"],
  },
  operai: {
    nome: "operai", etichetta: "Operai", singolare: "Operaio", leggi: "personale", scrivi: "personale",
    campi: [
      t("nome", "Nome", { obbligatorio: true, inElenco: true }), t("cognome", "Cognome", { inElenco: true }),
      t("email", "Email", { tipo: "email" }), t("telefono", "Telefono", { tipo: "telefono", inElenco: true }),
      t("codiceFiscale", "Codice fiscale"), t("ruolo", "Ruolo", { inElenco: true }),
      t("dataAssunzione", "Data assunzione", { tipo: "data" }), t("dataCessazione", "Data cessazione", { tipo: "data" }),
      t("stipendioLordo", "Stipendio lordo mensile", { tipo: "euro" }),
      t("tariffaOraria", "Tariffa oraria", { tipo: "euro", inElenco: true, aiuto: "Se lasci vuoto: stipendio / 173." }),
      t("tariffaGiornaliera", "Tariffa giornaliera", { tipo: "euro", aiuto: "Se lasci vuoto: oraria × 8." }),
      t("maggiorazioneStraordinari", "Maggiorazione straordinari %", { tipo: "perc", predefinito: 25 }),
      t("note", "Note", { tipo: "testoLungo", intera: true }),
    ],
    cerca: ["nome", "cognome", "codiceFiscale", "telefono", "ruolo"], ordina: [{ campo: "cognome" }, { campo: "nome" }],
    titolo: (r) => [r.nome, r.cognome].filter(Boolean).join(" "), allegati: true, scadenze: ["visita_medica", "corso", "altro"],
  },
  buste_paga: {
    nome: "buste_paga", etichetta: "Buste paga", singolare: "Busta paga", leggi: "personale", scrivi: "personale",
    campi: [
      rel("operaioId", "Operaio", "operai", { obbligatorio: true, nascosto: true }),
      t("mese", "Mese", { tipo: "mese", obbligatorio: true, inElenco: true }), t("importo", "Netto", { tipo: "euro", inElenco: true }),
      t("note", "Note", { inElenco: true }),
    ],
    cerca: ["mese", "note"], filtri: ["operaioId"], ordina: [{ campo: "mese", verso: "desc" }], titolo: (r) => `Busta paga ${r.mese}`, allegati: true,
  },
  documenti_azienda: {
    nome: "documenti_azienda", etichetta: "Documenti aziendali", singolare: "Documento", leggi: "amministrazione", scrivi: "amministrazione",
    campi: [
      t("nome", "Nome", { obbligatorio: true, inElenco: true }), t("data", "Data", { tipo: "data", inElenco: true }),
      t("scadenza", "Scadenza", { tipo: "data", inElenco: true }), t("note", "Note", { tipo: "testoLungo", intera: true }),
      { chiave: "ordine", etichetta: "Ordine", tipo: "intero", nascosto: true },
    ],
    cerca: ["nome", "note"], ordina: [{ campo: "ordine" }, { campo: "id" }], titolo: (r) => r.nome, allegati: true,
  },
  pratiche_amministrative: {
    nome: "pratiche_amministrative", etichetta: "Pratiche amministrative", singolare: "Pratica amministrativa", leggi: "amministrazione", scrivi: "amministrazione",
    campi: [
      t("titolo", "Titolo", { obbligatorio: true, inElenco: true, intera: true }), rel("clienteId", "Cliente", "clienti", { inElenco: true }),
      rel("cantiereId", "Cantiere", "cantieri"), sel("stato", "Stato", K.STATI_PRATICA_AMM, { inElenco: true, predefinito: "documenti" }),
      t("note", "Note", { tipo: "testoLungo", intera: true }), { chiave: "ordine", etichetta: "Ordine", tipo: "intero", nascosto: true },
    ],
    cerca: ["titolo", "note"], filtri: ["stato", "clienteId", "cantiereId"], ordina: [{ campo: "ordine" }, { campo: "id", verso: "desc" }],
    titolo: (r) => r.titolo, allegati: true,
  },
  fatture: {
    nome: "fatture", etichetta: "Fatture", singolare: "Fattura", leggi: "fatture", scrivi: "fatture",
    campi: [
      sel("tipo", "Tipo", [{ valore: "emessa", etichetta: "Emessa" }, { valore: "ricevuta", etichetta: "Ricevuta" }], { obbligatorio: true, inElenco: true, predefinito: "emessa" }),
      t("numero", "Numero", { obbligatorio: true, inElenco: true }), t("data", "Data", { tipo: "data", obbligatorio: true, inElenco: true }),
      t("soggetto", "Cliente o fornitore", { inElenco: true }), rel("clienteId", "Cliente in anagrafica", "clienti"),
      rel("fornitoreId", "Fornitore in anagrafica", "fornitori"), rel("cantiereId", "Cantiere", "cantieri"),
      t("imponibile", "Imponibile", { tipo: "euro", inElenco: true }), t("iva", "IVA", { tipo: "euro" }),
      t("totale", "Totale", { tipo: "euro", inElenco: true, aiuto: "Se lasci vuoto: imponibile + IVA." }),
      t("scadenza", "Scadenza", { tipo: "data", inElenco: true }), t("pagata", "Pagata / incassata", { tipo: "siNo", inElenco: true }),
      t("dataPagamento", "Data pagamento", { tipo: "data" }), t("note", "Note", { tipo: "testoLungo", intera: true }),
    ],
    cerca: ["numero", "soggetto", "note"], filtri: ["tipo", "pagata", "cantiereId"], ordina: [{ campo: "data", verso: "desc" }],
    titolo: (r) => `Fattura ${r.numero}${r.soggetto ? ` - ${r.soggetto}` : ""}`, allegati: true,
  },
  conti: {
    nome: "conti", etichetta: "Conti", singolare: "Conto", leggi: "cassa", scrivi: "cassa",
    campi: [
      t("nome", "Nome", { obbligatorio: true, inElenco: true }), t("banca", "Banca", { inElenco: true }), t("iban", "IBAN", { inElenco: true }),
      t("saldoIniziale", "Saldo iniziale", { tipo: "euro", inElenco: true }), t("dataSaldo", "Data del saldo iniziale", { tipo: "data" }),
    ],
    cerca: ["nome", "banca", "iban"], ordina: [{ campo: "nome" }], titolo: (r) => r.nome,
  },
  movimenti: {
    nome: "movimenti", etichetta: "Movimenti", singolare: "Movimento", leggi: "cassa", scrivi: "cassa",
    campi: [
      rel("contoId", "Conto", "conti", { obbligatorio: true, inElenco: true }), t("data", "Data", { tipo: "data", obbligatorio: true, inElenco: true }),
      t("descrizione", "Descrizione", { inElenco: true, intera: true }),
      t("importo", "Importo (negativo per le uscite)", { tipo: "euro", obbligatorio: true, inElenco: true }),
      t("categoria", "Categoria", { tipo: "elenco", elenco: "categorie_movimenti", inElenco: true }),
      rel("cantiereId", "Cantiere", "cantieri", { inElenco: true }),
    ],
    cerca: ["descrizione", "categoria"], filtri: ["contoId", "categoria", "cantiereId"], ordina: [{ campo: "data", verso: "desc" }, { campo: "id", verso: "desc" }],
    titolo: (r) => r.descrizione ?? `Movimento ${r.id}`, allegati: true,
  },
  costi_fissi: {
    nome: "costi_fissi", etichetta: "Costi fissi", singolare: "Costo fisso", leggi: "cassa", scrivi: "cassa",
    campi: [
      t("nome", "Nome", { obbligatorio: true, inElenco: true }), t("categoria", "Categoria", { tipo: "elenco", elenco: "categorie_costo", inElenco: true }),
      t("tipo", "Tipo"), t("importo", "Importo", { tipo: "euro", obbligatorio: true, inElenco: true }), t("iva", "IVA %", { tipo: "perc" }),
      sel("frequenza", "Frequenza", K.FREQUENZE_OPZIONI, { inElenco: true, predefinito: "mensile" }),
      t("dataInizio", "Data inizio", { tipo: "data" }), t("dataFine", "Data fine", { tipo: "data" }), t("note", "Note", { tipo: "testoLungo", intera: true }),
    ],
    cerca: ["nome", "categoria", "tipo"], filtri: ["categoria", "frequenza"], ordina: [{ campo: "nome" }], titolo: (r) => r.nome,
  },
  promemoria: {
    nome: "promemoria", etichetta: "Promemoria", singolare: "Promemoria", leggi: "promemoria", scrivi: "promemoria",
    campi: [
      t("testo", "Testo", { tipo: "testoLungo", obbligatorio: true, inElenco: true, intera: true }),
      t("dataOra", "Data e ora", { tipo: "dataOra", obbligatorio: true, inElenco: true }),
      rel("clienteId", "Cliente", "clienti"), rel("cantiereId", "Cantiere", "cantieri"), t("fatto", "Fatto", { tipo: "siNo", inElenco: true }),
    ],
    cerca: ["testo"], filtri: ["fatto", "clienteId", "cantiereId"], ordina: [{ campo: "dataOra" }], titolo: (r) => r.testo,
  },
  cantiere_documenti: {
    nome: "cantiere_documenti", etichetta: "Documenti di cantiere", singolare: "Documento", leggi: "cantieri", scrivi: "cantieri", perCantiere: true,
    campi: [
      rel("cantiereId", "Cantiere", "cantieri", { obbligatorio: true, nascosto: true }), t("tipo", "Tipo", { nascosto: true, predefinito: "checklist" }),
      { chiave: "cartellaId", etichetta: "Cartella", tipo: "intero", nascosto: true },
      t("nome", "Documento", { obbligatorio: true, inElenco: true }), sel("stato", "Stato", K.STATI_DOCUMENTO, { inElenco: true, predefinito: "da_completare" }),
      t("scadenza", "Scadenza", { tipo: "data", inElenco: true }), t("nota", "Nota", { intera: true }),
      { chiave: "ordine", etichetta: "Ordine", tipo: "intero", nascosto: true },
    ],
    cerca: ["nome", "nota"], filtri: ["cantiereId", "tipo", "stato", "cartellaId"], ordina: [{ campo: "ordine" }, { campo: "id" }],
    titolo: (r) => r.nome, allegati: true,
  },
  cantiere_cartelle: {
    nome: "cantiere_cartelle", etichetta: "Cartelle", singolare: "Cartella", leggi: "cantieri", scrivi: "cantieri", perCantiere: true,
    campi: [rel("cantiereId", "Cantiere", "cantieri", { obbligatorio: true, nascosto: true }), t("nome", "Nome", { obbligatorio: true, inElenco: true })],
    cerca: ["nome"], filtri: ["cantiereId"], ordina: [{ campo: "nome" }], titolo: (r) => r.nome,
  },
  cantiere_fasi: {
    nome: "cantiere_fasi", etichetta: "Fasi", singolare: "Fase", leggi: "cantieri", scrivi: "cantieri", perCantiere: true,
    campi: [
      rel("cantiereId", "Cantiere", "cantieri", { obbligatorio: true, nascosto: true }), t("nome", "Fase", { obbligatorio: true, inElenco: true, intera: true }),
      t("inizioPrevisto", "Inizio previsto", { tipo: "data", inElenco: true }), t("finePrevista", "Fine prevista", { tipo: "data", inElenco: true }),
      t("inizioEffettivo", "Inizio effettivo", { tipo: "data" }), t("fineEffettiva", "Fine effettiva", { tipo: "data" }),
      t("percentuale", "Avanzamento %", { tipo: "perc", inElenco: true, predefinito: 0 }),
      { chiave: "ordine", etichetta: "Ordine", tipo: "intero", nascosto: true },
    ],
    cerca: ["nome"], filtri: ["cantiereId"], ordina: [{ campo: "ordine" }, { campo: "inizioPrevisto" }, { campo: "id" }], titolo: (r) => r.nome,
  },
  cantiere_rate: {
    nome: "cantiere_rate", etichetta: "Rate", singolare: "Rata", leggi: "economica", scrivi: "economica", perCantiere: true,
    campi: [
      rel("cantiereId", "Cantiere", "cantieri", { obbligatorio: true, nascosto: true }), t("descrizione", "Descrizione", { obbligatorio: true, inElenco: true }),
      t("percentuale", "%", { tipo: "perc", inElenco: true }), t("importo", "Importo", { tipo: "euro", inElenco: true, aiuto: "Se lasci vuoto si calcola dalla percentuale." }),
      t("dataPrevista", "Data prevista", { tipo: "data", inElenco: true }), t("pagata", "Pagata", { tipo: "siNo", inElenco: true }),
      t("dataIncasso", "Data incasso", { tipo: "data" }), { chiave: "ordine", etichetta: "Ordine", tipo: "intero", nascosto: true },
    ],
    cerca: ["descrizione"], filtri: ["cantiereId", "pagata"], ordina: [{ campo: "ordine" }, { campo: "id" }], titolo: (r) => r.descrizione,
  },
  cantiere_costi: {
    nome: "cantiere_costi", etichetta: "Costi", singolare: "Costo", leggi: "economica", scrivi: "economica", perCantiere: true,
    campi: [
      rel("cantiereId", "Cantiere", "cantieri", { obbligatorio: true, nascosto: true }),
      sel("tipo", "Tipo", K.TIPI_COSTO, { obbligatorio: true, inElenco: true }),
      sel("gruppo", "Gruppo", [{ valore: "opere", etichetta: "Opere" }, { valore: "materiali", etichetta: "Materiali" }], { predefinito: "opere" }),
      t("descrizione", "Descrizione", { inElenco: true, intera: true }), t("previsto", "Previsto", { tipo: "euro", inElenco: true }),
      t("effettivo", "Effettivo", { tipo: "euro", inElenco: true }), t("pagato", "Pagato", { tipo: "siNo", inElenco: true }),
      t("data", "Data", { tipo: "data", inElenco: true }),
    ],
    cerca: ["descrizione"], filtri: ["cantiereId", "tipo", "pagato"], ordina: [{ campo: "tipo" }, { campo: "id" }],
    titolo: (r) => r.descrizione || K.etichetta(K.TIPI_COSTO, r.tipo), allegati: true,
  },
  cantiere_varianti: {
    nome: "cantiere_varianti", etichetta: "Varianti", singolare: "Variante", leggi: "economica", scrivi: "economica", perCantiere: true,
    campi: [
      rel("cantiereId", "Cantiere", "cantieri", { obbligatorio: true, nascosto: true }), t("descrizione", "Descrizione", { obbligatorio: true, inElenco: true, intera: true }),
      t("importo", "Importo", { tipo: "euro", inElenco: true }), t("approvata", "Approvata", { tipo: "siNo", inElenco: true }), t("data", "Data", { tipo: "data", inElenco: true }),
    ],
    cerca: ["descrizione"], filtri: ["cantiereId"], ordina: [{ campo: "id" }], titolo: (r) => r.descrizione,
  },
  cantiere_assegnazioni: {
    nome: "cantiere_assegnazioni", etichetta: "Assegnazioni", singolare: "Assegnazione", leggi: "cantieri", scrivi: "cantieriScrivi", perCantiere: true,
    campi: [
      rel("cantiereId", "Cantiere", "cantieri", { obbligatorio: true, nascosto: true }),
      sel("tipo", "Tipo", [
        { valore: "utente", etichetta: "Tecnico / utente" }, { valore: "subappaltatore", etichetta: "Subappaltatore" },
        { valore: "artigiano", etichetta: "Artigiano" }, { valore: "operaio", etichetta: "Operaio" },
      ], { obbligatorio: true, inElenco: true }),
      { chiave: "refId", etichetta: "Persona", tipo: "intero", obbligatorio: true }, t("ruolo", "Ruolo", { inElenco: true }),
    ],
    cerca: ["ruolo"], filtri: ["cantiereId", "tipo"], ordina: [{ campo: "tipo" }, { campo: "id" }], titolo: (r) => `${r.tipo} ${r.refId}`,
  },
  rapportini: {
    nome: "rapportini", etichetta: "Rapportini", singolare: "Rapportino", leggi: "cantieri", scrivi: "cantieri", perCantiere: true,
    campi: [
      rel("cantiereId", "Cantiere", "cantieri", { obbligatorio: true, nascosto: true }), t("data", "Data", { tipo: "data", obbligatorio: true, inElenco: true }),
      t("ore", "Ore lavorate", { tipo: "numero", inElenco: true }),
      sel("meteo", "Meteo", ["Sereno", "Nuvoloso", "Pioggia", "Neve", "Vento"].map((v) => ({ valore: v, etichetta: v })), { inElenco: true }),
      t("testo", "Lavori eseguiti", { tipo: "testoLungo", intera: true, inElenco: true }),
      { chiave: "autoreId", etichetta: "Autore", tipo: "intero", nascosto: true },
    ],
    cerca: ["testo"], filtri: ["cantiereId"], ordina: [{ campo: "data", verso: "desc" }, { campo: "id", verso: "desc" }],
    titolo: (r) => `Rapportino del ${r.data}`, allegati: true,
  },
  ordine_righe: {
    nome: "ordine_righe", etichetta: "Righe d'ordine", singolare: "Riga", leggi: "ordini", scrivi: "ordini",
    campi: [
      { chiave: "ordineId", etichetta: "Ordine", tipo: "intero", nascosto: true, obbligatorio: true },
      t("codice", "Codice", { inElenco: true }), t("descrizione", "Articolo", { obbligatorio: true, inElenco: true }), t("um", "UM"),
      t("quantita", "Quantità", { tipo: "numero", inElenco: true }), t("prezzoAcquisto", "Prezzo d'acquisto", { tipo: "euro", inElenco: true }),
      t("prezzoCliente", "Prezzo al cliente", { tipo: "euro", inElenco: true }), sel("statoMagazzino", "Magazzino", K.STATI_MAGAZZINO, { predefinito: "attesa" }),
      { chiave: "articoloId", etichetta: "Articolo", tipo: "intero", nascosto: true }, { chiave: "ordine", etichetta: "Ordine", tipo: "intero", nascosto: true },
    ],
    cerca: ["codice", "descrizione"], filtri: ["ordineId", "statoMagazzino"], ordina: [{ campo: "ordine" }, { campo: "id" }], titolo: (r) => r.descrizione,
  },
  elenchi: {
    nome: "elenchi", etichetta: "Elenchi", singolare: "Voce", leggi: "bacheca", scrivi: "impostazioni",
    campi: [
      t("elenco", "Elenco", { nascosto: true, obbligatorio: true }), t("etichetta", "Voce", { obbligatorio: true, inElenco: true }),
      t("valore", "Codice", { nascosto: true }), { chiave: "ordine", etichetta: "Ordine", tipo: "intero", nascosto: true },
    ],
    cerca: ["etichetta"], filtri: ["elenco"], ordina: [{ campo: "ordine" }, { campo: "id" }], titolo: (r) => r.etichetta,
  },
};

export function campiVisibili(def: DefRisorsa, permessi: string[]): Campo[] {
  return def.campi.filter((c) => !c.interno || permessi.includes(c.interno));
}
