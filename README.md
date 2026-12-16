# Gestionale La Bottega degli Artigiani

Gestionale web per ristrutturazioni chiavi in mano. Segue tutto il percorso di un lavoro:
cliente → pratica → sopralluogo → preventivo → cantiere → ordini e magazzino → costi e margini → fatture e cassa.

Si usa dal telefono in cantiere come dal computer in ufficio. Interfaccia in italiano, tema chiaro e scuro, installabile come app (PWA).

---

## Primo accesso

- Si entra con la **sola password**, senza nome utente né email.
- Password iniziale del Titolare: **`promoapp`** (oppure quella scritta nel Secret facoltativo `ADMIN_PASSWORD` prima del seed).
- Al primo accesso compare un invito, non obbligatorio, a cambiare la password.
- Gli altri utenti si creano da **Impostazioni > Utenti**. Ogni password deve essere unica (almeno 5 caratteri): se è già usata da qualcun altro il gestionale risponde "Scegli un'altra password".
- Dopo 10 tentativi sbagliati in 15 minuti dallo stesso indirizzo l'accesso si blocca: si riprova dopo 15 minuti.

## Ruoli

| Ruolo | Cosa vede e fa |
|---|---|
| **Titolare** | Tutto, compresi svuotare il cestino e ripristinare una copia di sicurezza. |
| **Amministratore** | Tutto tranne svuotare il cestino e ripristinare le copie. |
| **Ufficio tecnico** | Clienti, pratiche, sopralluoghi, prezzario, preventivi, cantieri, ordini, magazzino, mezzi, presenze. Non vede economica, cassa, fatture e margini. |
| **Commerciale** | I contatti assegnati a lui e quelli liberi; solo i propri clienti e le proprie pratiche, sopralluoghi e preventivi (in sola lettura, senza prezzi interni). |
| **Tecnico di cantiere** | Solo i cantieri a cui è assegnato: documenti, rapportini, presenze. Nessun importo interno. |

I permessi sono controllati sul server: i campi riservati (prezzi di acquisto e subappalto, margini, note interne) non escono mai dalle API verso chi non può vederli.

## Cosa c'è dentro

- **Bacheca**: promemoria del giorno, pratiche e preventivi da seguire, cantieri attivi, scadenze.
- **Contatti**: le richieste in arrivo prima che diventino clienti. I moduli delle campagne Facebook e Instagram arrivano da soli (collegamento diretto a Meta); stati, assegnazione, storico di telefonate e note, promemoria, "Trasforma in cliente" che apre la pratica, resoconto per campagna.
- **Clienti e pratiche**: anagrafiche con più contatti, lavagna delle pratiche per stato, allegati.
- **Sopralluogo**: misure per piano e stanza, infissi, lavorazioni; salvataggio automatico; PDF da firmare; alla conferma crea la bozza del preventivo.
- **Prezzario**: categorie e voci con prezzo di subappalto e ricarico; importazione ed esportazione CSV.
- **Preventivi**: sezioni e voci trascinabili, misure parziali, maggiorazione e sconto, rate, revisioni con storico, PDF per il cliente ed Excel interno, invio email.
- **Cantieri**: dal preventivo accettato; checklist documenti, cronoprogramma, rapportini con foto, cartello di cantiere con QR e pagina pubblica, economica (previsto/effettivo/margine), zip dei documenti.
- **Ordini e magazzino**: scelta materiali dai cataloghi dei fornitori con PDF da firmare, ordini per fornitore, magazzino a lavagna con storico dei movimenti, mezzi e attrezzature con scadenze.
- **Amministrazione**: documenti aziendali, pratiche amministrative, contratti Word da modello (segnaposto), subappaltatori, artigiani, operai con scadenze e buste paga, foglio presenze del mese, documenti di cantiere, registro fatture e riepilogo IVA.
- **Cassa**: conti, movimenti, importazione degli estratti conto, abbinamento con rate e fatture, previsione a 12 mesi, prima nota e rendiconto per il commercialista.
- **Sistema**: promemoria, cronologia delle modifiche, cestino con ripristino, copie di sicurezza, impostazioni (azienda, stampe, preventivi, email, utenti, elenchi).
- **Assistente AI** (facoltativo): domande sui dati, proposta di nuove voci di prezzario, lettura di fatture in PDF o foto. Ogni proposta va confermata prima di essere salvata.

---

## Secrets da impostare su Replit

Vanno in **Tools > Secrets**. Nel repo c'è solo `.env.example` con i nomi; non va mai creato un file `.env`.

| Nome | Obbligatorio | A cosa serve |
|---|---|---|
| `DATABASE_URL` | sì (lo crea Replit) | Si imposta da solo attivando PostgreSQL. |
| `SESSION_SECRET` | sì | Stringa casuale di 64 caratteri. Firma le sessioni e cifra la password SMTP salvata. Senza, in produzione il server non parte. |
| `BACKUP_TOKEN` | sì | Stringa casuale di 64 caratteri. Permette di scaricare la copia di sicurezza da `GET /api/backup?token=...` senza accedere. |
| `ADMIN_PASSWORD` | no | Password iniziale del Titolare usata da `npm run seed`. Se manca: `promoapp`. |
| `ANTHROPIC_API_KEY` | no | Attiva l'assistente AI. Senza, la voce "Assistente" non compare. |
| `META_APP_SECRET` | no | Chiave segreta dell'app Meta: controlla la firma degli avvisi in arrivo. |
| `META_VERIFY_TOKEN` | no | Parola scelta da te, da riscrivere uguale nella pagina Webhooks di Meta. |
| `META_PAGE_TOKEN` | no | Token di lunga durata della pagina Facebook: legge i dati dei contatti. |
| `STORAGE_BUCKET_ID` | no | Bucket preciso dell'Object Storage. Se manca si usa quello predefinito collegato all'app. |

**Object Storage**: va attivato dal pannello "Object Storage" di Replit. Lì finiscono foto, PDF e allegati. Fuori da Replit (prove in locale) i file vengono salvati nel database.

**Meta**: i tre Secrets `META_...` servono solo per ricevere i contatti delle campagne. I passaggi sono in [docs/COLLEGAMENTO_META.md](docs/COLLEGAMENTO_META.md). Senza, la sezione Contatti funziona lo stesso con l'inserimento a mano.

**Email**: il server SMTP non è un Secret. Si imposta dall'app in **Impostazioni > Email**; la password viene salvata cifrata.

## Comandi

```bash
npm install          # dipendenze
npm run db:push      # crea o aggiorna le tabelle (schema in shared/schema.ts)
npm run seed         # Titolare, dati aziendali, elenchi, prezzario d'esempio (si può rilanciare: non duplica)
npm run dev          # sviluppo: server Express + Vite sulla stessa porta (PORT o 5000)
npm run build        # client in dist/public + server in dist/index.js
npm run start        # produzione
npm run test         # test dei calcoli (Vitest)
npm run check        # controllo dei tipi TypeScript
```

## Pubblicazione

- Tipo consigliato: **Autoscale**. Il gestionale lavora solo quando qualcuno lo usa, quindi si spegne a riposo e costa poco. Non ci sono processi che devono restare sempre accesi.
- Il file `.replit` contiene già build (`npm run build`) e avvio (`npm run start`).
- Il server ascolta su `0.0.0.0` e sulla porta `PORT` (5000 se manca). `GET /api/health` risponde `{"ok":true}`.
- Dopo ogni modifica allo schema: `npm run db:push` sul database di produzione.

**Copie di sicurezza programmate**: non ci sono cron interni. Per una copia automatica si può creare uno *Scheduled Deployment* di Replit, o usare un servizio esterno, che chiama `GET https://<indirizzo-app>/api/backup?token=<BACKUP_TOKEN>` e salva il file. Dall'app la copia si scarica e si ripristina da **Impostazioni > Copie di sicurezza**.

---

## Struttura

```
client/                React + Vite + Tailwind
  public/              logo, icone, manifest e service worker della PWA
  src/pages/           una cartella per area (clienti, pratiche, preventivi, cantieri, ordini, amministrazione, cassa…)
  src/components/      componenti comuni (lavagna, campi, allegati, finestra email, importazione file)
  src/rotte.tsx        elenco delle pagine e permessi del menu
server/
  index.ts             avvio, sicurezza, sessioni, Vite in sviluppo
  auth.ts              accesso con password, ruoli, blocco dei tentativi
  crud.ts              rotte generiche per le risorse descritte in shared/risorse.ts
  moduli/              rotte specifiche di ogni area
  pdf/                 stampe con pdfkit (preventivo, sopralluogo, ordini, cantiere, presenze, cassa)
  integrazioni/        punti di aggancio per servizi esterni (assistente, banca, fatturazione elettronica, Meta)
  storage.ts           archivio file: Object Storage di Replit o database
shared/
  schema.ts            tabelle Drizzle
  risorse.ts           descrizione dei campi di ogni risorsa
  permessi.ts          ruoli e permessi
  calcoli.ts           calcoli di preventivi, rate e margini (con test)
scripts/seed.ts        dati iniziali
```

## Scelte tecniche

- **Stack**: Node 20, TypeScript, Express, React, Vite, Tailwind, PostgreSQL con Drizzle. Sessioni in PostgreSQL (`connect-pg-simple`), password con `bcrypt`, validazione con `zod`.
- **Una sola porta**: in sviluppo Vite gira come middleware dentro Express.
- **Leggero**: pensato per 1 vCPU e 0,5 GB di RAM. I PDF si fanno con `pdfkit`, senza browser. Le immagini vengono ridotte a 1600 px nel browser prima del caricamento. Gli elenchi sono paginati.
- **Sicurezza**: cookie `httpOnly`, `secure` in produzione, `sameSite=lax`, `trust proxy` = 1, intestazioni `helmet`.
- **Senza connessione**: il service worker (`client/public/sw.js`) tiene sul dispositivo la pagina e tutti i file del programma. Gli ultimi dati visti restano in IndexedDB e ricompaiono subito, anche senza rete. I salvataggi semplici fatti senza rete entrano in una coda (`client/src/lib/fuoriLinea.ts`, regole in `coda-regole.ts`) e partono da soli al ritorno della connessione; il sopralluogo tiene una bozza locale. Ogni modifica in coda porta un identificativo: il server lo registra nella tabella `richieste_ricevute` e non la applica due volte.
- **Velocità**: risposte compresse, codice delle pagine scaricato in sottofondo dopo l'accesso, profilo utente tenuto in memoria per 20 secondi, scadenza della sessione rinnovata al massimo una volta l'ora (non a ogni richiesta).
- **Date e importi**: fuso Europe/Rome, date gg/mm/aaaa, importi come 1.234,56 €.
- **Eliminazioni**: tutto va nel cestino e si può ripristinare. Ogni modifica è scritta in cronologia.
- **Scadenze**: senza cron. Avvisi e scadenze si calcolano quando si apre la pagina o la bacheca.
- **Rate**: gli importi delle rate si calcolano sul totale IVA inclusa.
- **Contratti**: modelli Word (.docx) con segnaposto compilati con `docxtemplater`. Nell'app ci sono un elenco dei segnaposto e modelli d'esempio neutri.
- **Assistente AI**: modello `claude-opus-5-5` tramite l'SDK ufficiale Anthropic, con modello di riserva automatico se una richiesta viene rifiutata. Si attiva solo con `ANTHROPIC_API_KEY`.

## Servizi esterni: versione manuale e punto di aggancio

| Servizio | Oggi | Dove collegarlo |
|---|---|---|
| WhatsApp | Pulsanti che aprono la chat con il testo già scritto (link `wa.me`). | `client/src/components/Comuni.tsx` |
| Banca | Importazione di estratti conto CSV o Excel, con i doppioni saltati. | `server/integrazioni/banca.ts` |
| Fatturazione elettronica | Registro manuale, "Segna come trasmessa" con identificativo esterno, importazione da file. | `server/integrazioni/fatturazione.ts` |
| Meta (Facebook e Instagram) | Collegamento diretto già attivo: avviso firmato su `/api/meta/webhook`, lettura dei contatti dalla Graph API. | `server/integrazioni/meta.ts` |
| Email | Invio con il server SMTP dell'ufficio (Impostazioni > Email). | `server/email.ts` |

## Limiti noti

- La copia di sicurezza contiene tutti i dati del database ma non i file dell'Object Storage, che Replit conserva a parte. Il ripristino legge il file intero in memoria: va bene per archivi di qualche decina di MB.
- Nei modelli di stampa la firma è un campo sì/no (spazio firma), senza testo personalizzato.
- Il costo del personale calcolato dalle presenze riguarda gli operai. Gli artigiani compaiono nelle presenze ma il loro costo si inserisce come costo di cantiere.
- Senza connessione si vedono solo le pagine già aperte su quel dispositivo e non si possono salvare i preventivi, creare PDF, inviare email o fare importazioni. Se due persone modificano lo stesso campo vale l'ultima modifica arrivata. Dopo un salvataggio senza rete la finestra resta aperta: si chiude a mano.
- Dopo la conferma del sopralluogo, le modifiche successive al sopralluogo non aggiornano il preventivo già creato (un avviso lo ricorda).

---

Realizzato da [PromoApp](https://promoapp.it) · Assistenza: promoapp360@gmail.com
