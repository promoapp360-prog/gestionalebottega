// Schema del database (Drizzle). Nomi delle colonne in camelCase nel codice,
// snake_case nel database (opzione casing: "snake_case").
import {
  pgTable, serial, integer, text, boolean, timestamp, date, numeric, jsonb, varchar, index, uniqueIndex, customType,
} from "drizzle-orm/pg-core";

// ---------- colonne comuni ----------
const base = () => ({
  id: serial().primaryKey(),
  creatoIl: timestamp({ withTimezone: true }).defaultNow().notNull(),
  modificatoIl: timestamp({ withTimezone: true }).defaultNow().notNull(),
  eliminatoIl: timestamp({ withTimezone: true }),
  creatoDa: integer(),
});
const euro = () => numeric({ precision: 12, scale: 2, mode: "number" });
const qta = () => numeric({ precision: 12, scale: 3, mode: "number" });
const perc = () => numeric({ precision: 6, scale: 2, mode: "number" });
const giorno = () => date({ mode: "string" });

const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });

// ---------- utenti e sessioni ----------
export const utenti = pgTable("utenti", {
  ...base(),
  nome: text().notNull(),
  telefono: text(),
  ruolo: text().notNull(), // titolare | amministratore | ufficio_tecnico | commerciale | tecnico_cantiere
  passwordHash: text().notNull(),
  attivo: boolean().default(true).notNull(),
  primoAccesso: boolean().default(true).notNull(),
  tema: text().default("chiaro"),
  ultimoAccesso: timestamp({ withTimezone: true }),
});

export const session = pgTable("session", {
  sid: varchar().primaryKey(),
  sess: jsonb().notNull(),
  expire: timestamp({ precision: 6 }).notNull(),
}, (t) => [index("IDX_session_expire").on(t.expire)]);

export const tentativiAccesso = pgTable("tentativi_accesso", {
  id: serial().primaryKey(),
  ip: text().notNull(),
  il: timestamp({ withTimezone: true }).defaultNow().notNull(),
}, (t) => [index().on(t.ip, t.il)]);

// Modifiche arrivate dalla coda "senza connessione": l'identificativo evita di registrarle due volte.
export const richiesteRicevute = pgTable("richieste_ricevute", {
  id: text().primaryKey(),
  il: timestamp({ withTimezone: true }).defaultNow().notNull(),
}, (t) => [index().on(t.il)]);

// Archivio file nel database: usato solo se Object Storage non è disponibile (prove in locale).
export const fileArchivio = pgTable("file_archivio", {
  chiave: text().primaryKey(),
  dati: bytea().notNull(),
  tipo: text(),
  creatoIl: timestamp({ withTimezone: true }).defaultNow().notNull(),
});

// ---------- clienti ----------
export const clienti = pgTable("clienti", {
  ...base(),
  tipo: text().default("privato").notNull(), // privato | societa
  nome: text(),
  cognome: text(),
  ragioneSociale: text(),
  piva: text(),
  codiceFiscale: text(),
  cellulare: text(),
  email: text(),
  via: text(),
  civico: text(),
  cap: text(),
  citta: text(),
  note: text(),
});

export const contattiCliente = pgTable("contatti_cliente", {
  ...base(),
  clienteId: integer().notNull().references(() => clienti.id),
  nome: text().notNull(),
  ruolo: text(),
  telefono: text(),
  email: text(),
}, (t) => [index().on(t.clienteId)]);

// ---------- contatti: richieste in arrivo, prima che diventino clienti ----------
export const contatti = pgTable("contatti", {
  ...base(),
  nome: text(),
  cognome: text(),
  telefono: text(),
  email: text(),
  citta: text(),
  richiesta: text(), // cosa chiede, con le sue parole
  stato: text().default("nuovo").notNull(), // nuovo | contattato | appuntamento | cliente | perso
  motivoPerso: text(),
  fonte: text().default("altro").notNull(), // meta | sito | telefono | passaparola | altro
  assegnatoA: integer().references(() => utenti.id),
  ordine: integer().default(0).notNull(),
  ricevutoIl: timestamp({ withTimezone: true }).defaultNow().notNull(),
  primoContattoIl: timestamp({ withTimezone: true }), // quando è uscito da "nuovo": misura i tempi di risposta
  chiusoIl: timestamp({ withTimezone: true }),
  clienteId: integer().references(() => clienti.id), // dopo "Trasforma in cliente"
  praticaId: integer(),
  // dati della campagna Meta (Facebook / Instagram)
  metaLeadId: text(),
  metaModulo: text(),
  metaCampagna: text(),
  metaGruppo: text(),
  metaAnnuncio: text(),
  metaPiattaforma: text(),
  metaRisposte: jsonb().$type<{ domanda: string; risposta: string }[]>(),
  metaDaLeggere: boolean().default(false).notNull(), // arrivato l'avviso ma non ancora i dati
}, (t) => [uniqueIndex().on(t.metaLeadId), index().on(t.stato), index().on(t.assegnatoA)]);

export const contattoAttivita = pgTable("contatto_attivita", {
  ...base(),
  contattoId: integer().notNull().references(() => contatti.id),
  tipo: text().notNull(), // nota | telefonata | whatsapp | email | incontro | sistema
  testo: text().notNull(),
  autore: text(),
}, (t) => [index().on(t.contattoId)]);

// ---------- pratiche e sopralluogo ----------
export const pratiche = pgTable("pratiche", {
  ...base(),
  clienteId: integer().notNull().references(() => clienti.id),
  commercialeId: integer().notNull().references(() => utenti.id),
  titolo: text(),
  descrizione: text(),
  stato: text().default("bozza").notNull(), // bozza | ufficio_tecnico | preventivo | revisione | cantiere | archiviata
  videoLink: text(),
  ordine: integer().default(0).notNull(),
}, (t) => [index().on(t.clienteId), index().on(t.commercialeId)]);

export const sopralluoghi = pgTable("sopralluoghi", {
  ...base(),
  praticaId: integer().notNull().references(() => pratiche.id),
  tipoLavoro: text().default("interna").notNull(), // interna | tetti
  data: giorno(),
  note: text(),
  confermato: boolean().default(false).notNull(),
  confermatoIl: timestamp({ withTimezone: true }),
}, (t) => [uniqueIndex().on(t.praticaId)]);

export const sopralluogoStanze = pgTable("sopralluogo_stanze", {
  ...base(),
  sopralluogoId: integer().notNull().references(() => sopralluoghi.id),
  piano: text().default("Piano terra").notNull(),
  nome: text().notNull(),
  latoA: qta(),
  latoB: qta(),
  altezza: qta(),
  // valori corretti a mano (se presenti prevalgono sul calcolo)
  mqPavimento: qta(),
  mqPareti: qta(),
  mqPavSoffitto: qta(),
  mlBattiscopa: qta(),
  ordine: integer().default(0).notNull(),
}, (t) => [index().on(t.sopralluogoId)]);

export const sopralluogoInfissi = pgTable("sopralluogo_infissi", {
  ...base(),
  sopralluogoId: integer().notNull().references(() => sopralluoghi.id),
  tipo: text(),
  larghezza: qta(),
  altezza: qta(),
  quantita: qta(),
  note: text(),
  ordine: integer().default(0).notNull(),
}, (t) => [index().on(t.sopralluogoId)]);

export const sopralluogoLavorazioni = pgTable("sopralluogo_lavorazioni", {
  ...base(),
  sopralluogoId: integer().notNull().references(() => sopralluoghi.id),
  codice: text().notNull(),
  quantita: qta(),
  note: text(),
}, (t) => [index().on(t.sopralluogoId)]);

// ---------- allegati (collegabili a qualunque entità) ----------
export const allegati = pgTable("allegati", {
  ...base(),
  tipoEntita: text().notNull(),
  idEntita: integer().notNull(),
  categoria: text(), // planimetria | video | nota_vocale | foto | documento | ...
  chiave: text().notNull(), // chiave del file nello storage
  nome: text().notNull(),
  tipo: text(),
  dimensione: integer(),
  descrizione: text(),
}, (t) => [index().on(t.tipoEntita, t.idEntita)]);

// ---------- prezzario ----------
export const prezzarioCategorie = pgTable("prezzario_categorie", {
  ...base(),
  nome: text().notNull(),
  ordine: integer().default(0).notNull(),
  esempio: boolean().default(false).notNull(),
});

export const prezzarioVoci = pgTable("prezzario_voci", {
  ...base(),
  categoriaId: integer().notNull().references(() => prezzarioCategorie.id),
  codice: text(),
  descrizione: text().notNull(),
  um: text().default("mq").notNull(),
  prezzo: euro().default(0).notNull(),
  prezzoSub: euro(), // interno
  ricarico: perc(), // interno
  ordine: integer().default(0).notNull(),
  esempio: boolean().default(false).notNull(),
}, (t) => [index().on(t.categoriaId)]);

// ---------- preventivi ----------
export const preventivi = pgTable("preventivi", {
  ...base(),
  numero: text().notNull(),
  clienteId: integer().notNull().references(() => clienti.id),
  praticaId: integer().references(() => pratiche.id),
  indirizzoCantiere: text(),
  oggetto: text(),
  data: giorno(),
  validitaGiorni: integer().default(30),
  tempiEsecuzione: text(),
  rate: jsonb().$type<{ descrizione: string; percentuale: number }[]>().default([]),
  condizioniPagamento: text(),
  noteCliente: text(),
  noteInterne: text(), // interno
  stato: text().default("da_fare").notNull(), // da_fare | in_esecuzione | da_mandare | consegnati | revisione_firma | accettato | rifiutato
  ordine: integer().default(0).notNull(),
  maggiorazione: perc().default(0).notNull(), // interno
  sconto: perc().default(0).notNull(),
  iva: perc().default(10).notNull(),
  revisione: integer().default(1).notNull(),
  definitivo: boolean().default(false).notNull(),
  definitivoIl: timestamp({ withTimezone: true }),
  minimoInfissi: qta(), // interno: minimo di fatturazione in mq
  cantiereId: integer(),
}, (t) => [index().on(t.clienteId), index().on(t.praticaId)]);

export const preventivoVersioni = pgTable("preventivo_versioni", {
  ...base(),
  preventivoId: integer().notNull().references(() => preventivi.id),
  revisione: integer().notNull(),
  dati: jsonb().notNull(),
}, (t) => [index().on(t.preventivoId)]);

export const preventivoSezioni = pgTable("preventivo_sezioni", {
  ...base(),
  preventivoId: integer().notNull().references(() => preventivi.id),
  titolo: text().notNull(),
  categoriaId: integer(),
  ordine: integer().default(0).notNull(),
}, (t) => [index().on(t.preventivoId)]);

export const preventivoVoci = pgTable("preventivo_voci", {
  ...base(),
  preventivoId: integer().notNull().references(() => preventivi.id),
  sezioneId: integer().notNull().references(() => preventivoSezioni.id),
  tipo: text().default("voce").notNull(), // voce | testo
  voceId: integer(), // voce di prezzario d'origine
  codice: text(),
  descrizione: text().notNull(),
  um: text(),
  prezzo: euro().default(0).notNull(), // copia del prezzo: non cambia se cambia il prezzario
  prezzoSub: euro(), // interno
  quantita: qta().default(0).notNull(),
  usaMisure: boolean().default(false).notNull(),
  evidenziata: boolean().default(false).notNull(),
  ordine: integer().default(0).notNull(),
}, (t) => [index().on(t.preventivoId), index().on(t.sezioneId)]);

export const preventivoMisure = pgTable("preventivo_misure", {
  ...base(),
  voceRigaId: integer().notNull().references(() => preventivoVoci.id),
  descrizione: text(),
  simili: qta(),
  lunghezza: qta(),
  larghezza: qta(),
  altezza: qta(),
  ordine: integer().default(0).notNull(),
}, (t) => [index().on(t.voceRigaId)]);

export const preventivoInfissi = pgTable("preventivo_infissi", {
  ...base(),
  preventivoId: integer().notNull().references(() => preventivi.id),
  tipo: text(),
  larghezza: qta(),
  altezza: qta(),
  quantita: qta(),
  note: text(),
  ordine: integer().default(0).notNull(),
}, (t) => [index().on(t.preventivoId)]);

// ---------- anagrafiche esterne ----------
export const subappaltatori = pgTable("subappaltatori", {
  ...base(),
  ragioneSociale: text().notNull(),
  piva: text(),
  iban: text(),
  sedeLegale: text(),
  rea: text(),
  registroImprese: text(),
  email: text(), // più indirizzi separati da virgola
  pec: text(),
  telefono: text(),
  legaleRappresentante: text(),
  cfLegaleRappresentante: text(),
  lavorazioni: text(),
  note: text(),
});

export const artigiani = pgTable("artigiani", {
  ...base(),
  nome: text().notNull(),
  ragioneSociale: text(),
  pivaCf: text(),
  email: text(),
  telefono: text(),
  iban: text(),
  tariffaOraria: euro(),
  tariffaGiornaliera: euro(),
  tariffaCorpo: euro(),
  note: text(),
});

export const operai = pgTable("operai", {
  ...base(),
  nome: text().notNull(),
  cognome: text(),
  email: text(),
  telefono: text(),
  codiceFiscale: text(),
  ruolo: text(),
  dataAssunzione: giorno(),
  dataCessazione: giorno(),
  stipendioLordo: euro(),
  tariffaOraria: euro(), // se vuota si calcola dallo stipendio
  tariffaGiornaliera: euro(),
  maggiorazioneStraordinari: perc().default(25),
  note: text(),
});

export const bustePaga = pgTable("buste_paga", {
  ...base(),
  operaioId: integer().notNull().references(() => operai.id),
  mese: text().notNull(), // AAAA-MM
  importo: euro(),
  note: text(),
}, (t) => [index().on(t.operaioId)]);

export const fornitori = pgTable("fornitori", {
  ...base(),
  azienda: text().notNull(),
  piva: text(),
  referente: text(),
  telefono: text(),
  email: text(),
  indirizzo: text(),
  categoria: text(),
  catalogoId: integer(),
  note: text(),
});

// ---------- cantieri ----------
export const cantieri = pgTable("cantieri", {
  ...base(),
  nome: text(),
  clienteId: integer().notNull().references(() => clienti.id),
  praticaId: integer().references(() => pratiche.id),
  preventivoId: integer().references(() => preventivi.id),
  indirizzo: text(),
  dataInizio: giorno(),
  dataFinePrevista: giorno(),
  dataFineEffettiva: giorno(),
  fase: text(),
  stato: text().default("preparazione").notNull(), // preparazione | attivo | chiuso
  ordine: integer().default(0).notNull(),
  importoOpere: euro().default(0).notNull(),
  importoMateriali: euro().default(0).notNull(),
  iva: perc().default(10).notNull(),
  subappaltatoreId: integer().references(() => subappaltatori.id),
  whatsappLink: text(),
  codicePubblico: text(),
  note: text(),
}, (t) => [index().on(t.clienteId), uniqueIndex().on(t.codicePubblico)]);

export const cantiereCartelle = pgTable("cantiere_cartelle", {
  ...base(),
  cantiereId: integer().notNull().references(() => cantieri.id),
  nome: text().notNull(),
}, (t) => [index().on(t.cantiereId)]);

export const cantiereDocumenti = pgTable("cantiere_documenti", {
  ...base(),
  cantiereId: integer().notNull().references(() => cantieri.id),
  tipo: text().default("checklist").notNull(), // checklist | aggiuntivo | pagamento
  cartellaId: integer(),
  nome: text().notNull(),
  stato: text().default("da_completare").notNull(), // da_completare | in_lavorazione | completato
  scadenza: giorno(),
  nota: text(),
  ordine: integer().default(0).notNull(),
}, (t) => [index().on(t.cantiereId)]);

export const cantiereFasi = pgTable("cantiere_fasi", {
  ...base(),
  cantiereId: integer().notNull().references(() => cantieri.id),
  nome: text().notNull(),
  inizioPrevisto: giorno(),
  finePrevista: giorno(),
  inizioEffettivo: giorno(),
  fineEffettiva: giorno(),
  percentuale: perc().default(0).notNull(),
  ordine: integer().default(0).notNull(),
}, (t) => [index().on(t.cantiereId)]);

export const cantiereRate = pgTable("cantiere_rate", {
  ...base(),
  cantiereId: integer().notNull().references(() => cantieri.id),
  descrizione: text().notNull(),
  percentuale: perc(),
  importo: euro().default(0).notNull(),
  dataPrevista: giorno(),
  pagata: boolean().default(false).notNull(),
  dataIncasso: giorno(),
  ordine: integer().default(0).notNull(),
}, (t) => [index().on(t.cantiereId)]);

export const cantiereCosti = pgTable("cantiere_costi", {
  ...base(),
  cantiereId: integer().notNull().references(() => cantieri.id),
  tipo: text().notNull(), // subappalto | artigiani | operai | extra | commerciale | tecnici | ordini | minuti | imprevisti
  gruppo: text().default("opere").notNull(), // opere | materiali
  descrizione: text(),
  previsto: euro().default(0).notNull(),
  effettivo: euro().default(0).notNull(),
  pagato: boolean().default(false).notNull(),
  data: giorno(),
  ordineId: integer(),
}, (t) => [index().on(t.cantiereId)]);

export const cantiereVarianti = pgTable("cantiere_varianti", {
  ...base(),
  cantiereId: integer().notNull().references(() => cantieri.id),
  descrizione: text().notNull(),
  importo: euro().default(0).notNull(),
  approvata: boolean().default(false).notNull(),
  data: giorno(),
}, (t) => [index().on(t.cantiereId)]);

export const cantiereAssegnazioni = pgTable("cantiere_assegnazioni", {
  ...base(),
  cantiereId: integer().notNull().references(() => cantieri.id),
  tipo: text().notNull(), // utente | subappaltatore | artigiano | operaio
  refId: integer().notNull(),
  ruolo: text(),
}, (t) => [index().on(t.cantiereId), index().on(t.tipo, t.refId)]);

export const rapportini = pgTable("rapportini", {
  ...base(),
  cantiereId: integer().notNull().references(() => cantieri.id),
  data: giorno().notNull(),
  autoreId: integer(),
  testo: text(),
  ore: qta(),
  meteo: text(),
}, (t) => [index().on(t.cantiereId)]);

// ---------- cataloghi, materiali, ordini, magazzino ----------
export const cataloghi = pgTable("cataloghi", {
  ...base(),
  nome: text().notNull(),
  fornitoreId: integer().references(() => fornitori.id),
  descrizione: text(),
});

export const catalogoArticoli = pgTable("catalogo_articoli", {
  ...base(),
  catalogoId: integer().notNull().references(() => cataloghi.id),
  gruppo: text(), // piastrelle | sanitari | docce | mobile_bagno | rubinetteria | specchi | altro
  codice: text(),
  descrizione: text().notNull(),
  um: text(),
  prezzo: euro(),
  immagine: text(), // link esterno o chiave storage
}, (t) => [index().on(t.catalogoId)]);

export const selezioniMateriali = pgTable("selezioni_materiali", {
  ...base(),
  clienteId: integer().notNull().references(() => clienti.id),
  cantiereId: integer().references(() => cantieri.id),
  titolo: text().notNull(),
  note: text(),
  ordineId: integer(),
}, (t) => [index().on(t.clienteId)]);

export const selezioneRighe = pgTable("selezione_righe", {
  ...base(),
  selezioneId: integer().notNull().references(() => selezioniMateriali.id),
  gruppo: text(),
  articoloId: integer(),
  codice: text(),
  descrizione: text().notNull(),
  um: text(),
  quantita: qta(),
  prezzo: euro(),
  ambiente: text(),
  note: text(),
  ordine: integer().default(0).notNull(),
}, (t) => [index().on(t.selezioneId)]);

export const ordini = pgTable("ordini", {
  ...base(),
  numero: text(),
  clienteId: integer().references(() => clienti.id),
  cantiereId: integer().references(() => cantieri.id),
  fornitoreId: integer().references(() => fornitori.id),
  dataOrdine: giorno(),
  consegnaPrevista: giorno(),
  indirizzoConsegna: text(),
  stato: text().default("bozza").notNull(), // bozza | inviato | consegnato
  note: text(),
  selezioneId: integer(), // scelta materiali da cui è stato generato
}, (t) => [index().on(t.cantiereId), index().on(t.fornitoreId)]);

export const ordineRighe = pgTable("ordine_righe", {
  ...base(),
  ordineId: integer().notNull().references(() => ordini.id),
  articoloId: integer(),
  codice: text(),
  descrizione: text().notNull(),
  um: text(),
  quantita: qta().default(1).notNull(),
  prezzoAcquisto: euro().default(0).notNull(),
  prezzoCliente: euro().default(0).notNull(),
  statoMagazzino: text().default("attesa").notNull(), // attesa | ricevuti | magazzino | in_consegna | consegnati
  ordine: integer().default(0).notNull(),
}, (t) => [index().on(t.ordineId)]);

export const movimentiMagazzino = pgTable("movimenti_magazzino", {
  ...base(),
  rigaId: integer().notNull().references(() => ordineRighe.id),
  da: text(),
  a: text().notNull(),
  nota: text(),
}, (t) => [index().on(t.rigaId)]);

export const mezzi = pgTable("mezzi", {
  ...base(),
  nome: text().notNull(),
  tipo: text(),
  targa: text(),
  marca: text(),
  modello: text(),
  telaio: text(),
  anno: integer(),
  alimentazione: text(),
  km: integer(),
  oreMotore: integer(),
  stato: text().default("disponibile"), // disponibile | in_uso | officina | fermo
  proprieta: text().default("proprieta"), // proprieta | leasing | noleggio
  posizione: text().default("sede"), // sede | cantiere
  cantiereId: integer(),
  autista: text(),
  note: text(),
});

export const attrezzature = pgTable("attrezzature", {
  ...base(),
  nome: text().notNull(),
  codice: text(),
  gruppo: text(),
  marca: text(),
  modello: text(),
  matricola: text(),
  stato: text().default("disponibile"), // disponibile | in_uso | riparazione | rotta
  proprieta: text().default("proprieta"), // proprieta | noleggio
  posizione: text().default("magazzino"), // magazzino | cantiere | furgone
  cantiereId: integer(),
  affidataA: text(),
  contaore: integer(),
  note: text(),
});

// Scadenze collegabili a mezzi, attrezzature, subappaltatori, artigiani, operai, documenti...
export const scadenze = pgTable("scadenze", {
  ...base(),
  tipoEntita: text().notNull(),
  idEntita: integer().notNull(),
  tipo: text().notNull(), // assicurazione | bollo | revisione | tagliando | verifica | durc | visita_medica | corso | altro
  descrizione: text(),
  dataEmissione: giorno(),
  data: giorno().notNull(),
  completata: boolean().default(false).notNull(),
}, (t) => [index().on(t.tipoEntita, t.idEntita), index().on(t.data)]);

// ---------- presenze ----------
export const presenze = pgTable("presenze", {
  ...base(),
  tipoPersona: text().default("operaio").notNull(), // operaio | artigiano
  personaId: integer().notNull(),
  data: giorno().notNull(),
  ore: qta(),
  codice: text(), // A | P | 104 | Fe | M | F
  cantiereId: integer(),
  nota: text(),
}, (t) => [uniqueIndex().on(t.tipoPersona, t.personaId, t.data), index().on(t.data), index().on(t.cantiereId)]);

// ---------- amministrazione ----------
export const documentiAzienda = pgTable("documenti_azienda", {
  ...base(),
  nome: text().notNull(),
  data: giorno(),
  scadenza: giorno(),
  note: text(),
  ordine: integer().default(0).notNull(),
});

export const contrattiTemplate = pgTable("contratti_template", {
  ...base(),
  nome: text().notNull(),
  tipo: text().default("appalto").notNull(), // appalto | subappalto
  chiave: text().notNull(),
  nomeFile: text(),
});

export const praticheAmministrative = pgTable("pratiche_amministrative", {
  ...base(),
  titolo: text().notNull(),
  clienteId: integer(),
  cantiereId: integer(),
  stato: text().default("documenti").notNull(), // documenti | contratto_preparazione | contratto_inviato | preparare_fattura | fattura_inviata
  note: text(),
  ordine: integer().default(0).notNull(),
});

export const fatture = pgTable("fatture", {
  ...base(),
  tipo: text().notNull(), // emessa | ricevuta
  numero: text().notNull(),
  data: giorno().notNull(),
  soggetto: text(),
  clienteId: integer(),
  fornitoreId: integer(),
  cantiereId: integer(),
  rataId: integer(),
  imponibile: euro().default(0).notNull(),
  iva: euro().default(0).notNull(),
  totale: euro().default(0).notNull(),
  scadenza: giorno(),
  pagata: boolean().default(false).notNull(),
  dataPagamento: giorno(),
  note: text(),
  idEsterno: text(), // aggancio futuro alla fatturazione elettronica
}, (t) => [index().on(t.data), index().on(t.cantiereId)]);

// ---------- cassa ----------
export const conti = pgTable("conti", {
  ...base(),
  nome: text().notNull(),
  banca: text(),
  iban: text(),
  saldoIniziale: euro().default(0).notNull(),
  dataSaldo: giorno(),
});

export const movimenti = pgTable("movimenti", {
  ...base(),
  contoId: integer().notNull().references(() => conti.id),
  data: giorno().notNull(),
  descrizione: text(),
  importo: euro().notNull(), // positivo = entrata, negativo = uscita
  categoria: text(),
  cantiereId: integer(),
  rataId: integer(),
  fatturaId: integer(),
  impronta: text(), // per evitare doppioni nelle importazioni
}, (t) => [index().on(t.contoId, t.data), index().on(t.impronta)]);

export const costiFissi = pgTable("costi_fissi", {
  ...base(),
  nome: text().notNull(),
  categoria: text(),
  tipo: text(),
  importo: euro().default(0).notNull(),
  iva: perc().default(0),
  frequenza: text().default("mensile").notNull(), // settimanale | mensile | bimestrale | trimestrale | semestrale | annuale
  dataInizio: giorno(),
  dataFine: giorno(),
  note: text(),
});

// ---------- promemoria, notifiche, cronologia ----------
export const promemoria = pgTable("promemoria", {
  ...base(),
  testo: text().notNull(),
  dataOra: timestamp({ withTimezone: true }).notNull(),
  clienteId: integer(),
  cantiereId: integer(),
  contattoId: integer(),
  utenteId: integer(),
  fatto: boolean().default(false).notNull(),
}, (t) => [index().on(t.dataOra)]);

export const notifiche = pgTable("notifiche", {
  ...base(),
  utenteId: integer().notNull(),
  chiave: text().notNull(), // evita doppioni: una notifica per evento
  tipo: text().notNull(),
  testo: text().notNull(),
  link: text(),
  letta: boolean().default(false).notNull(),
}, (t) => [uniqueIndex().on(t.utenteId, t.chiave)]);

export const logAttivita = pgTable("log_attivita", {
  ...base(),
  utenteId: integer(),
  utenteNome: text(),
  azione: text().notNull(), // crea | modifica | elimina | ripristina | accesso | ...
  entita: text().notNull(),
  idEntita: integer(),
  descrizione: text(),
}, (t) => [index().on(t.creatoIl), index().on(t.entita, t.idEntita)]);

// ---------- impostazioni ----------
export const impostazioniAzienda = pgTable("impostazioni_azienda", {
  ...base(),
  ragioneSociale: text(),
  piva: text(),
  codiceFiscale: text(),
  codiceUnivoco: text(),
  rea: text(),
  sedeLegale: text(),
  sedeOperativa: text(),
  telefono: text(),
  email: text(),
  emailAmministrazione: text(),
  emailOrdini: text(),
  emailAvvisi: text(),
  emailCommercialista: text(),
  pec: text(),
  referenteOrdini: text(),
  legaleRappresentante: text(),
  rspp: text(),
  iban: text(),
  magazzini: text(),
  sitoWeb: text(),
  logoChiave: text(), // logo caricato (se vuoto si usa /logo.png)
  firmaChiave: text(),
  firmaPosChiave: text(),
  firmaPscChiave: text(),
  preventivi: jsonb().$type<Record<string, unknown>>().default({}),
  configEmail: jsonb().$type<Record<string, unknown>>().default({}),
  testiEmail: jsonb().$type<Record<string, { oggetto: string; testo: string }>>().default({}),
  avvisi: jsonb().$type<Record<string, unknown>>().default({}),
  contatti: jsonb().$type<Record<string, unknown>>().default({}),
});

export const impostazioniStampe = pgTable("impostazioni_stampe", {
  ...base(),
  tipo: text().notNull(),
  config: jsonb().$type<Record<string, unknown>>().default({}).notNull(),
}, (t) => [uniqueIndex().on(t.tipo)]);

export const elenchi = pgTable("elenchi", {
  ...base(),
  elenco: text().notNull(), // stanze | lavorazioni | checklist_cantiere | categorie_fornitori | categorie_costo | categorie_movimenti
  valore: text().notNull(),
  etichetta: text().notNull(),
  extra: jsonb().$type<Record<string, unknown>>(),
  ordine: integer().default(0).notNull(),
}, (t) => [index().on(t.elenco)]);
