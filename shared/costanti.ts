// Stati, etichette ed elenchi predefiniti (quelli modificabili finiscono nella tabella "elenchi" col seed).

export type Opzione = { valore: string; etichetta: string };
const op = (o: Record<string, string>): Opzione[] => Object.entries(o).map(([valore, etichetta]) => ({ valore, etichetta }));

export const STATI_PRATICA = op({
  bozza: "Bozza",
  ufficio_tecnico: "Da inviare all'ufficio tecnico",
  preventivo: "In preventivo",
  revisione: "Revisione e firma",
  cantiere: "Cantiere",
  archiviata: "Archiviata",
});

// Contatti: richieste in arrivo (Meta, sito, telefono) prima che diventino clienti.
export const STATI_CONTATTO = op({
  nuovo: "Nuovo",
  contattato: "Contattato",
  appuntamento: "Sopralluogo fissato",
  cliente: "Diventato cliente",
  perso: "Perso",
});
/** Stati ancora da lavorare: sono le colonne della lavagna. */
export const STATI_CONTATTO_APERTI = ["nuovo", "contattato", "appuntamento"];
export const FONTI_CONTATTO = op({
  meta: "Facebook / Instagram",
  sito: "Sito web",
  telefono: "Telefonata",
  passaparola: "Passaparola",
  altro: "Altro",
});
export const TIPI_ATTIVITA_CONTATTO = op({ nota: "Nota", telefonata: "Telefonata", whatsapp: "WhatsApp", email: "Email", incontro: "Incontro" });
export const MOTIVI_PERSO = [
  "Non risponde", "Prezzo troppo alto", "Ha scelto un'altra impresa", "Fuori zona",
  "Lavoro non adatto a noi", "Non più interessato", "Contatto non valido", "Altro",
];

export const STATI_PREVENTIVO = op({
  da_fare: "Da fare",
  in_esecuzione: "In esecuzione",
  da_mandare: "Da mandare al cliente",
  consegnati: "Consegnati",
  revisione_firma: "Revisione e firma",
  accettato: "Accettato",
  rifiutato: "Rifiutato",
});
export const COLONNE_PREVENTIVI = ["da_fare", "in_esecuzione", "da_mandare", "consegnati", "revisione_firma"];

export const STATI_CANTIERE = op({ preparazione: "In preparazione", attivo: "Attivi", chiuso: "Chiusi" });
export const STATI_DOCUMENTO = op({ da_completare: "Da completare", in_lavorazione: "In lavorazione", completato: "Completato" });

export const TIPI_COSTO = op({
  subappalto: "Subappalto",
  artigiani: "Artigiani",
  operai: "Operai",
  extra: "Extra",
  commerciale: "Commerciale",
  tecnici: "Tecnici",
  ordini: "Ordini materiali",
  minuti: "Materiali minuti e bolle",
  imprevisti: "Imprevisti",
});
export const GRUPPO_COSTO_PREDEFINITO: Record<string, "opere" | "materiali"> = {
  subappalto: "opere", artigiani: "opere", operai: "opere", extra: "opere", commerciale: "opere",
  tecnici: "opere", ordini: "materiali", minuti: "materiali", imprevisti: "opere",
};

export const STATI_MAGAZZINO = op({
  attesa: "In attesa di consegna",
  ricevuti: "Ricevuti e da stoccare",
  magazzino: "In magazzino",
  in_consegna: "In consegna al cliente",
  consegnati: "Consegnati",
});

export const STATI_PRATICA_AMM = op({
  documenti: "Richiedere documenti",
  contratto_preparazione: "Contratto in preparazione",
  contratto_inviato: "Contratto inviato",
  preparare_fattura: "Preparare fattura",
  fattura_inviata: "Fattura inviata",
});

export const STATI_ORDINE = op({ bozza: "Bozza", inviato: "Inviato", consegnato: "Consegnato" });
export const GRUPPI_MATERIALI = op({
  piastrelle: "Piastrelle", sanitari: "Sanitari", docce: "Docce", mobile_bagno: "Mobile bagno",
  rubinetteria: "Rubinetteria", specchi: "Specchi", altro: "Altro",
});

export const STATI_MEZZO = op({ disponibile: "Disponibile", in_uso: "In uso", officina: "In officina", fermo: "Fermo" });
export const PROPRIETA_MEZZO = op({ proprieta: "Proprietà", leasing: "Leasing", noleggio: "Noleggio" });
export const POSIZIONE_MEZZO = op({ sede: "Sede", cantiere: "Cantiere" });
export const STATI_ATTREZZATURA = op({ disponibile: "Disponibile", in_uso: "In uso", riparazione: "In riparazione", rotta: "Rotta" });
export const PROPRIETA_ATTREZZATURA = op({ proprieta: "Proprietà", noleggio: "Noleggio" });
export const POSIZIONE_ATTREZZATURA = op({ magazzino: "Magazzino", cantiere: "Cantiere", furgone: "Furgone" });

export const TIPI_SCADENZA = op({
  assicurazione: "Assicurazione", bollo: "Bollo", revisione: "Revisione", tagliando: "Tagliando",
  verifica: "Verifica periodica", durc: "DURC", visita_medica: "Visita medica", corso: "Corso", altro: "Altro",
});

// array (non oggetto): con le chiavi numeriche JavaScript metterebbe "104" per primo
export const CODICI_PRESENZA: Opzione[] = [
  { valore: "A", etichetta: "Assenza non retribuita" }, { valore: "P", etichetta: "Permesso retribuito" }, { valore: "104", etichetta: "Legge 104" },
  { valore: "Fe", etichetta: "Ferie" }, { valore: "M", etichetta: "Malattia" }, { valore: "F", etichetta: "Festività goduta" },
];

export const UNITA_MISURA = ["a corpo", "mq", "ml", "mc", "n.", "ora", "mese", "a punto", "%", "kg"];

export const ALIQUOTE_IVA = [10, 22, 4, 0];

export const TIPI_LAVORO = op({ interna: "Ristrutturazione interna", tetti: "Tetti" });

export const STANZE_PREDEFINITE = [
  "Ingresso", "Cucina", "Sala", "Camera 1", "Camera 2", "Camera 3", "Studio", "Bagno 1", "Bagno 2", "Corridoio", "Terrazzo",
];

/** Lavorazioni del sopralluogo. "da" indica il totale delle misure che precompila la quantità. */
export interface Lavorazione { codice: string; etichetta: string; gruppo: string; um: string; da?: "mqPavimento" | "mqPareti" | "mqPavSoffitto" | "mlBattiscopa" | "infissi" }
export const LAVORAZIONI: Lavorazione[] = [
  { codice: "pareti_demolizione", gruppo: "Pareti", etichetta: "Demolizione pareti", um: "mq" },
  { codice: "pareti_costruzione", gruppo: "Pareti", etichetta: "Costruzione pareti", um: "mq" },
  { codice: "battiscopa", gruppo: "Pareti", etichetta: "Battiscopa", um: "ml", da: "mlBattiscopa" },
  { codice: "porte_interne", gruppo: "Porte", etichetta: "Porte interne", um: "n." },
  { codice: "porta_blindata", gruppo: "Porte", etichetta: "Porta blindata", um: "n." },
  { codice: "rivestimenti_cucina", gruppo: "Rivestimenti", etichetta: "Rivestimento cucina", um: "mq" },
  { codice: "rivestimenti_bagno", gruppo: "Rivestimenti", etichetta: "Rivestimento bagno", um: "mq" },
  { codice: "massetto", gruppo: "Pavimento", etichetta: "Massetto", um: "mq", da: "mqPavimento" },
  { codice: "piastrelle", gruppo: "Pavimento", etichetta: "Posa piastrelle pavimento", um: "mq", da: "mqPavimento" },
  { codice: "infissi", gruppo: "Infissi", etichetta: "Infissi e zanzariere", um: "n.", da: "infissi" },
  { codice: "tinteggiature", gruppo: "Finiture", etichetta: "Tinteggiature", um: "mq", da: "mqPareti" },
  { codice: "bagno_demolizione", gruppo: "Bagno", etichetta: "Demolizione bagno", um: "a corpo" },
  { codice: "sanitari", gruppo: "Bagno", etichetta: "Sanitari", um: "n." },
  { codice: "intonaco", gruppo: "Finiture", etichetta: "Intonaco", um: "mq", da: "mqPareti" },
  { codice: "elettrico_quadro", gruppo: "Impianto elettrico", etichetta: "Quadro elettrico", um: "a corpo" },
  { codice: "elettrico_punti_luce", gruppo: "Impianto elettrico", etichetta: "Punti luce", um: "n." },
  { codice: "elettrico_induzione", gruppo: "Impianto elettrico", etichetta: "Linea induzione", um: "a corpo" },
  { codice: "rasatura", gruppo: "Finiture", etichetta: "Rasatura", um: "mq", da: "mqPareti" },
  { codice: "cartongesso", gruppo: "Finiture", etichetta: "Cartongesso", um: "mq" },
  { codice: "condizionamento", gruppo: "Impianti", etichetta: "Condizionamento (split)", um: "n." },
  { codice: "caloriferi", gruppo: "Impianti", etichetta: "Caloriferi", um: "n." },
  { codice: "caldaia", gruppo: "Impianti", etichetta: "Caldaia", um: "a corpo" },
  { codice: "camino", gruppo: "Lavorazioni speciali", etichetta: "Camino", um: "a corpo" },
  { codice: "tetto", gruppo: "Lavorazioni speciali", etichetta: "Tetto", um: "mq" },
  { codice: "vespaio", gruppo: "Lavorazioni speciali", etichetta: "Vespaio", um: "mq" },
  { codice: "scale", gruppo: "Lavorazioni speciali", etichetta: "Scale", um: "a corpo" },
  { codice: "scavo", gruppo: "Lavorazioni speciali", etichetta: "Scavo", um: "mc" },
  { codice: "gas", gruppo: "Impianti", etichetta: "Impianto gas", um: "a corpo" },
  { codice: "riscaldamento_pavimento", gruppo: "Impianti", etichetta: "Riscaldamento a pavimento", um: "mq", da: "mqPavimento" },
  { codice: "punti_acqua", gruppo: "Impianti", etichetta: "Punti acqua", um: "n." },
];

export const CHECKLIST_CANTIERE = [
  "Carta d'identità", "Codice fiscale", "Contratto d'appalto firmato", "Computo metrico (opere, materiale, subappalto)",
  "Inventario materiale", "Pratica CILA", "Progetti preliminari", "Progetti esecutivi", "Cronoprogramma",
  "Video riepilogativo", "Contratto di subappalto", "Documenti del subappaltatore", "POS", "PSC",
  "Notifica preliminare", "EdilConnect", "Checklist pre-cantiere", "Cartello di cantiere", "QR code del cantiere",
];

export const CATEGORIE_PREZZARIO = [
  "Approntamenti", "Demolizioni e rimozioni", "Pavimenti", "Pareti e tinteggiature", "Rifiniture bagno",
  "Impianto elettrico", "Impianto idraulico", "Gas", "Condizionamento", "Fotovoltaico", "Montaggi e pose",
  "Materiali", "Trasporti", "Ponteggi", "Isolamento a cappotto", "Direzione lavori e pratiche", "Balconi",
  "Gronde", "Tetto", "Vespaio",
];

export const CATEGORIE_FORNITORI = ["Piastrelle", "Sanitari", "Infissi", "Materiale edile", "Elettrico", "Idraulica", "Noleggi", "Altro"];
export const CATEGORIE_MOVIMENTI = ["Incasso cliente", "Fornitori", "Subappalti", "Stipendi", "Tasse e contributi", "Banca", "Mezzi", "Utenze", "Altro"];
export const DOCUMENTI_AZIENDA = [
  "Documento del legale rappresentante", "Codice fiscale", "Visura camerale", "DURC", "Assicurazione",
  "Corsi sicurezza", "Primo soccorso", "Antincendio", "Cassa edile", "Nomina medico competente", "Dipendenti",
];

export const SCHEMA_RATE_PREDEFINITO = [
  { descrizione: "Alla firma", percentuale: 20 },
  { descrizione: "A inizio lavori", percentuale: 30 },
  { descrizione: "A metà lavori", percentuale: 40 },
  { descrizione: "A fine lavori", percentuale: 10 },
];

export const TIPI_STAMPA = op({
  preventivo: "Preventivo",
  sopralluogo: "Scheda sopralluogo",
  ordine: "Ordine al fornitore",
  cronoprogramma: "Cronoprogramma",
  rapportini: "Rapportini",
  materiali: "Scelta materiali",
  cartello: "Cartello di cantiere",
  generico: "Altri documenti (presenze, prima nota, rendiconto)",
});

export const TESTI_EMAIL_PREDEFINITI: Record<string, { etichetta: string; oggetto: string; testo: string }> = {
  preventivo: {
    etichetta: "Invio preventivo al cliente",
    oggetto: "Preventivo {numero} - {azienda}",
    testo: "Gentile {cliente},\n\nin allegato trova il preventivo {numero} relativo a: {oggetto}.\nRestiamo a disposizione per qualsiasi chiarimento.\n\nCordiali saluti\n{azienda}",
  },
  ordine: {
    etichetta: "Invio ordine al fornitore",
    oggetto: "Ordine {numero} - {azienda}",
    testo: "Buongiorno,\n\nin allegato l'ordine {numero}. Vi chiediamo conferma della data di consegna.\n\nGrazie\n{azienda}",
  },
  documenti: {
    etichetta: "Invio documenti",
    oggetto: "Documenti - {azienda}",
    testo: "Buongiorno,\n\nin allegato i documenti richiesti.\n\nCordiali saluti\n{azienda}",
  },
  prima_nota: {
    etichetta: "Prima nota al commercialista",
    oggetto: "Prima nota {periodo} - {azienda}",
    testo: "Buongiorno,\n\nin allegato la prima nota del periodo {periodo}.\n\nCordiali saluti\n{azienda}",
  },
  presenze: {
    etichetta: "Presenze al commercialista",
    oggetto: "Presenze {periodo} - {azienda}",
    testo: "Buongiorno,\n\nin allegato il foglio presenze del periodo {periodo}.\n\nCordiali saluti\n{azienda}",
  },
};

export const ELENCHI_MODIFICABILI = op({
  stanze: "Stanze del sopralluogo",
  lavorazioni: "Lavorazioni del sopralluogo",
  checklist_cantiere: "Checklist documenti di cantiere",
  categorie_fornitori: "Categorie fornitori",
  categorie_costo: "Categorie di costo",
  categorie_movimenti: "Categorie dei movimenti di cassa",
  documenti_azienda: "Riquadri documenti aziendali",
});

export function etichetta(opzioni: Opzione[], valore: string | null | undefined): string {
  return opzioni.find((o) => o.valore === valore)?.etichetta ?? valore ?? "";
}

export const FREQUENZE_OPZIONI = op({
  settimanale: "Settimanale", mensile: "Mensile", bimestrale: "Bimestrale", trimestrale: "Trimestrale", semestrale: "Semestrale", annuale: "Annuale",
});
