// Manuale d'uso in PDF. Ogni utente riceve solo le sezioni delle aree che il suo ruolo può aprire.
import { Pdf } from "./base";
import { puo, NOMI_RUOLI, type Permesso, type Ruolo } from "../../shared/permessi";
import * as F from "../../shared/formati";

interface Sezione {
  titolo: string;
  permesso?: Permesso;
  /** Paragrafi: una riga che inizia con "- " diventa un punto elenco. */
  testo: string[];
}

const SEZIONI: Sezione[] = [
  {
    titolo: "Accesso e primi passi",
    testo: [
      "Si entra con la sola password, senza nome utente. Ogni persona ha la sua password, diversa da quella degli altri.",
      "- Al primo accesso il gestionale propone di cambiare la password: si fa anche in seguito da Impostazioni > Profilo.",
      "- Dopo 10 tentativi sbagliati in 15 minuti l'accesso si blocca: si riprova dopo 15 minuti.",
      "- Per uscire si usa l'icona in basso nel menu, accanto al proprio nome. Lì c'è anche il pulsante per il tema chiaro o scuro.",
      "Sul computer il menu è sulla sinistra. Sul telefono c'è una barra in basso con le pagine più usate e il pulsante Menu per tutte le altre.",
      "Il gestionale si può installare sul telefono come un'app: dal browser si sceglie \"Aggiungi a schermata Home\" (iPhone: pulsante Condividi; Android: menu del browser).",
      "Questa guida si scarica in ogni momento dal pulsante con il punto interrogativo, in basso nel menu accanto al proprio nome.",
      "La campanella in alto mostra avvisi e scadenze. Tutto ciò che si elimina finisce nel Cestino e si può ripristinare entro 30 giorni.",
    ],
  },
  {
    titolo: "Lavorare senza connessione",
    testo: [
      "Il gestionale si apre e si consulta anche senza rete, per esempio in cantiere o in un seminterrato.",
      "- Cosa si vede: le pagine e le schede già aperte almeno una volta su quel telefono o computer, con gli ultimi dati scaricati. Quello che non è mai stato aperto lì compare appena torna la rete.",
      "- In alto compare l'avviso \"Sei senza connessione\" con il numero di modifiche da inviare.",
      "- Cosa si può fare: inserire e modificare contatti, clienti, pratiche, promemoria, righe e schede in genere; caricare foto e file; compilare il sopralluogo. Le modifiche restano salvate sul dispositivo e partono da sole al ritorno della rete, nell'ordine in cui sono state fatte.",
      "- Dopo aver salvato senza rete compare un avviso azzurro: la finestra si può chiudere, non serve salvare di nuovo.",
      "- Cosa ha bisogno della rete: accesso con la password, PDF, invio di email, importazioni, assistente, salvataggio del preventivo, conferma del sopralluogo, impostazioni.",
      "- Se il server rifiuta una modifica fatta senza rete (per esempio perché nel frattempo la scheda è stata eliminata) compare un avviso rosso con il pulsante Vedi: si può riprovare o scartare.",
      "- Se due persone modificano lo stesso campo, vale l'ultima modifica arrivata al server.",
      "Uscendo con il pulsante Esci i dati salvati sul dispositivo vengono cancellati. Per lavorare senza rete bisogna quindi restare collegati.",
    ],
  },
  {
    titolo: "Bacheca",
    permesso: "bacheca",
    testo: [
      "È la pagina iniziale: riassume il lavoro del giorno.",
      "- Promemoria di oggi e scadenze in arrivo.",
      "- Pratiche e preventivi da seguire, cantieri attivi.",
      "Da ogni riquadro si apre direttamente la scheda collegata.",
    ],
  },
  {
    titolo: "Contatti",
    permesso: "contatti",
    testo: [
      "Le richieste in arrivo, prima che diventino clienti: chi compila un modulo su Facebook o Instagram, chi telefona, chi scrive dal sito.",
      "- I contatti delle campagne Facebook e Instagram arrivano da soli, con la campagna di provenienza. Gli altri si aggiungono con \"Nuovo contatto\".",
      "- Un contatto nuovo compare anche nella campanella. Conviene richiamarlo in fretta: la scheda mostra da quanto tempo aspetta.",
      "- Dalla scheda: pulsanti Chiama, WhatsApp ed Email. Dopo ogni telefonata o messaggio usa \"Aggiungi allo storico\": resta scritto chi ha fatto cosa e quando.",
      "- \"Ricordami di richiamare\" crea un promemoria per chi non ha risposto.",
      "Stati",
      "- Nuovo, Contattato, Sopralluogo fissato: sono i contatti da seguire. Si cambiano dalla scheda o trascinandoli nella Lavagna.",
      "- \"Trasforma in cliente\" crea il cliente e apre la sua pratica con la richiesta già scritta: non si riscrive niente.",
      "- \"Segna come perso\" chiede il motivo.",
      "Il Commerciale vede i contatti assegnati a lui e quelli non ancora assegnati; lavorandone uno libero lo prende in carico.",
      "Resoconto",
      "La vista Resoconto mostra, per ogni provenienza e campagna, quanti contatti sono arrivati, quanti sono diventati clienti e lavori, e i motivi di quelli persi.",
    ],
  },
  {
    titolo: "Clienti",
    permesso: "clienti",
    testo: [
      "Anagrafica dei clienti, con più contatti per cliente.",
      "- Nuovo cliente: pulsante \"Nuovo cliente\" in alto nella pagina Clienti.",
      "- I filtri mostrano i clienti con preventivi aperti o con cantieri attivi; \"Esporta\" scarica l'elenco.",
      "- Dalla scheda cliente si vedono pratiche, preventivi e cantieri collegati.",
      "Eliminare un cliente non cancella pratiche, preventivi e cantieri collegati.",
    ],
  },
  {
    titolo: "Pratiche e sopralluogo",
    permesso: "pratiche",
    testo: [
      "La pratica raccoglie la richiesta di un cliente dall'inizio fino al cantiere.",
      "- Nuova pratica: pulsante \"Nuova pratica\". Si sceglie il cliente e si descrive il lavoro richiesto.",
      "- La pagina Pratiche mostra le pratiche per stato; il pulsante Vista cambia tra lavagna ed elenco.",
      "- Nella scheda pratica si caricano planimetrie, foto, video, note vocali e altri documenti.",
      "Il sopralluogo si apre dalla pratica con \"Fai il sopralluogo\".",
      "- Si aggiungono i piani e, per ogni piano, le stanze con le misure (pareti, pavimento, battiscopa). I totali si calcolano da soli e si possono correggere a mano.",
      "- Nella parte Infissi si registrano finestre, porte, persiane, tapparelle e simili con le misure.",
      "- Nella parte Lavorazioni si indicano i lavori da fare.",
      "- Tutto si salva da solo mentre si scrive (\"Bozza salvata\").",
      "- \"Conferma sopralluogo\" chiude il sopralluogo e crea la bozza del preventivo. Le modifiche fatte dopo la conferma non aggiornano il preventivo già creato.",
      "Il sopralluogo si stampa in PDF da far firmare al cliente.",
    ],
  },
  {
    titolo: "Prezzario",
    permesso: "prezzario",
    testo: [
      "Elenco delle lavorazioni con i prezzi, diviso per categorie.",
      "- Ogni voce ha il prezzo di subappalto e il ricarico: il prezzo al cliente si calcola di conseguenza.",
      "- Il prezzario si può importare ed esportare in formato CSV (si apre con Excel).",
      "Le voci del prezzario si usano per comporre i preventivi.",
    ],
  },
  {
    titolo: "Preventivi",
    permesso: "preventiviLeggi",
    testo: [
      "I preventivi nascono dalla conferma del sopralluogo oppure con \"Nuovo preventivo\" nella pagina Preventivi.",
      "- Il preventivo è diviso in sezioni (\"Aggiungi sezione\"); voci e sezioni si spostano trascinandole.",
      "- Le voci si prendono dal prezzario oppure si scrivono a mano; le quantità si possono comporre con misure parziali.",
      "- Si possono applicare una maggiorazione e uno sconto, e definire le rate di pagamento.",
      "- \"Salva bozza\" salva senza chiudere; \"Salva definitivo\" fissa la versione. Le revisioni successive restano nello storico.",
      "- Dal menu \"Altre azioni\": PDF per il cliente, Excel interno, invio al cliente per email, duplicazione.",
      "- Quando il cliente risponde si usa \"Segna Accettato\" o \"Segna Rifiutato\".",
      "Da un preventivo accettato il pulsante \"Crea cantiere\" apre il cantiere con importi e rate già compilati.",
      "Il Commerciale vede solo i preventivi dei propri clienti, in sola lettura e senza prezzi interni.",
    ],
  },
  {
    titolo: "Cantieri",
    permesso: "cantieri",
    testo: [
      "La scheda cantiere ha tre parti: Operativa, Documenti ed Economica.",
      "Operativa",
      "- Fasi del cronoprogramma con date e stato di avanzamento; il ritardo si calcola da solo.",
      "- Assegnazione di tecnici, operai, artigiani e subappaltatori.",
      "- Rapportini di giornata con ore e foto (\"Nuovo rapportino\").",
      "- Link al gruppo WhatsApp del cantiere.",
      "Documenti",
      "- Checklist dei documenti con scadenze e voci mancanti; cartelle e file caricati.",
      "- Cartello di cantiere con QR code che apre una pagina pubblica del cantiere.",
      "- \"Scarica tutto\" crea un file zip con i documenti.",
      "Economica (non visibile a Ufficio tecnico e Tecnico di cantiere)",
      "- Importo dell'appalto, varianti in corso d'opera, rate del contratto incassate o da incassare.",
      "- Costi previsti e pagati, margine sulle opere e sui materiali, utile previsto e realizzato.",
      "Il Tecnico di cantiere vede solo i cantieri a cui è assegnato, senza importi.",
    ],
  },
  {
    titolo: "Scelta materiali, ordini e magazzino",
    permesso: "ordini",
    testo: [
      "Scelta materiali",
      "- \"Nuova scelta\" per un cliente: si scelgono gli articoli dai cataloghi dei fornitori o si aggiungono voci libere, divisi per ambiente.",
      "- La scelta si stampa in PDF da far firmare al cliente.",
      "- \"Crea gli ordini\" prepara automaticamente un ordine per ogni fornitore.",
      "Ordini",
      "- Ogni ordine ha fornitore, righe con prezzo d'acquisto e prezzo al cliente, consegna prevista e indirizzo.",
      "- \"Invia al fornitore\" spedisce l'ordine in PDF per email.",
      "- Il costo dell'ordine entra nell'Economica del cantiere collegato.",
      "Fornitori e Cataloghi contengono le anagrafiche dei fornitori e i loro listini.",
    ],
  },
  {
    titolo: "Magazzino",
    permesso: "magazzino",
    testo: [
      "Il magazzino è una lavagna: ogni articolo ordinato si sposta trascinandolo tra le colonne In attesa di consegna, Ricevuti e da stoccare, In magazzino, In consegna al cliente e Consegnati, anche con una nota.",
      "- Lo \"Storico movimenti\" registra ogni spostamento con data e autore.",
    ],
  },
  {
    titolo: "Mezzi e attrezzature",
    permesso: "mezzi",
    testo: [
      "Elenco di mezzi e attrezzature con le scadenze (revisioni, assicurazioni, manutenzioni). Le scadenze vicine compaiono in bacheca e nella campanella.",
    ],
  },
  {
    titolo: "Amministrazione",
    permesso: "amministrazione",
    testo: [
      "- Documenti aziendali e pratiche amministrative, con scadenze.",
      "- Documenti cantiere: i documenti richiesti per i cantieri in un unico elenco.",
      "- Contratti: si carica un modello Word con i segnaposto (l'elenco è nella pagina) oppure si parte da un modello d'esempio; \"Genera\" crea il contratto compilato con i dati del cantiere.",
    ],
  },
  {
    titolo: "Personale: subappaltatori, artigiani, operai",
    permesso: "personale",
    testo: [
      "Anagrafiche del personale e delle ditte esterne, con documenti e scadenze. Per gli operai si registrano anche le buste paga.",
    ],
  },
  {
    titolo: "Presenze",
    permesso: "presenze",
    testo: [
      "Foglio presenze del mese: per ogni persona e giorno si indicano ore lavorate, cantiere, straordinari o assenze.",
      "- Codici: A assenza non retribuita, P permesso retribuito, 104 permesso legge 104, Fe ferie, M malattia, F festività goduta.",
      "- \"Inserimento rapido\" compila più giorni in una volta; si possono includere i sabati e mostrare anche gli artigiani.",
      "- \"Invia il foglio presenze\" spedisce il mese per email in PDF o Excel.",
    ],
  },
  {
    titolo: "Fatture",
    permesso: "fatture",
    testo: [
      "Registro delle fatture emesse e ricevute, con scadenze e stato di pagamento.",
      "- \"Registra una fattura\" e allega il file; le fatture si possono anche importare da file.",
      "- \"Segna come trasmessa\" registra l'invio allo SDI con il suo identificativo.",
      "- Il Riepilogo IVA mostra imponibile e IVA per mese e anno.",
    ],
  },
  {
    titolo: "Cassa",
    permesso: "cassa",
    testo: [
      "La Cassa ha più schede: Panoramica, Movimenti, Conti, Costi, Riconciliazione, Proiezione, Prima nota e Rendiconto.",
      "- Movimenti: entrate e uscite per conto; gli estratti conto della banca si importano da CSV o Excel e i doppioni vengono saltati.",
      "- Riconciliazione: abbina i movimenti alle rate dei cantieri e alle fatture.",
      "- Proiezione: previsione della liquidità nei prossimi 12 mesi.",
      "- Prima nota e Rendiconto si stampano in PDF per il commercialista.",
    ],
  },
  {
    titolo: "Promemoria",
    permesso: "promemoria",
    testo: [
      "Promemoria con data, collegabili a un cliente o a un cantiere. \"Segna come fatto\" li sposta tra i fatti; si possono riaprire.",
    ],
  },
  {
    titolo: "Assistente",
    permesso: "assistente",
    testo: [
      "Compare solo se è stato attivato. Risponde a domande sui dati del gestionale, propone nuove voci di prezzario e legge fatture in PDF o foto.",
      "Ogni proposta dell'assistente va confermata prima di essere salvata.",
    ],
  },
  {
    titolo: "Cronologia e Cestino",
    permesso: "cronologia",
    testo: [
      "- La Cronologia registra ogni modifica: chi, quando e cosa.",
      "- Il Cestino conserva per 30 giorni tutto ciò che è stato eliminato. \"Ripristina\" lo rimette al suo posto. Solo il Titolare può eliminare per sempre o svuotare il cestino.",
    ],
  },
  {
    titolo: "Impostazioni",
    permesso: "impostazioni",
    testo: [
      "- Dati aziendali: ragione sociale, indirizzi, partita IVA, logo. Compaiono su tutte le stampe.",
      "- Stampe e documenti: per ogni tipo di stampa si sceglie posizione del logo, colori, colonne, piè di pagina.",
      "- Elenchi: le voci dei menu a tendina (stati, categorie, tipi).",
      "- Utenti: creazione degli utenti, scelta del ruolo e della password.",
      "- Email: server di posta per inviare preventivi, ordini e presenze.",
      "- Copie di sicurezza: scaricare una copia di tutti i dati e, solo il Titolare, ripristinarla.",
    ],
  },
];

const RUOLI_SPIEGATI: [Ruolo, string][] = [
  ["titolare", "Tutto, compresi svuotare il cestino e ripristinare una copia di sicurezza."],
  ["amministratore", "Tutto tranne svuotare il cestino e ripristinare le copie."],
  ["ufficio_tecnico", "Clienti, pratiche, sopralluoghi, prezzario, preventivi, cantieri, ordini, magazzino, mezzi, presenze. Non vede economica, cassa, fatture e margini."],
  ["commerciale", "Solo i propri clienti e le proprie pratiche, sopralluoghi e preventivi, senza prezzi interni."],
  ["tecnico_cantiere", "Solo i cantieri a cui è assegnato: documenti, rapportini, presenze. Nessun importo interno."],
];

/** Sezioni visibili per un ruolo (esportato per i test). */
export function sezioniPer(ruolo: string): Sezione[] {
  return SEZIONI.filter((s) => !s.permesso || puo(ruolo, s.permesso));
}

export async function pdfGuida(utente: { nome: string; ruolo: string }): Promise<Buffer> {
  const pdf = await Pdf.crea("generico", "Guida al gestionale");
  const nomeRuolo = NOMI_RUOLI[utente.ruolo as Ruolo] ?? utente.ruolo;
  pdf.titolo("Guida al gestionale", `Versione per ${utente.nome} (${nomeRuolo}) · ${F.data(new Date().toISOString().slice(0, 10))}`);
  pdf.paragrafo("Questa guida descrive le parti del gestionale che puoi usare con il tuo ruolo. Il gestionale segue tutto il percorso di un lavoro: cliente, pratica, sopralluogo, preventivo, cantiere, ordini e magazzino, costi e margini, fatture e cassa.");

  const sezioni = sezioniPer(utente.ruolo);
  pdf.sottotitolo("Indice");
  sezioni.forEach((s, i) => pdf.paragrafo(`${i + 1}. ${s.titolo}`));

  sezioni.forEach((s, i) => {
    pdf.spazio(6);
    pdf.sottotitolo(`${i + 1}. ${s.titolo}`);
    for (const riga of s.testo) {
      if (riga.startsWith("- ")) pdf.paragrafo(`•  ${riga.slice(2)}`);
      else if (riga.length < 60 && !riga.endsWith(".")) pdf.paragrafo(riga, { grassetto: true });
      else pdf.paragrafo(riga);
    }
  });

  if (puo(utente.ruolo, "utenti")) {
    pdf.spazio(6);
    pdf.sottotitolo(`${sezioni.length + 1}. Ruoli degli utenti`);
    pdf.tabella(
      [{ titolo: "Ruolo", larghezza: 0.25 }, { titolo: "Cosa vede e fa", larghezza: 0.75 }],
      RUOLI_SPIEGATI.map(([r, t]) => ({ celle: [{ testo: NOMI_RUOLI[r], grassetto: true }, t] })),
      { zebra: true },
    );
  }
  return pdf.fine();
}
