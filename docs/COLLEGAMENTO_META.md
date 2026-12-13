# Collegare Meta (Facebook e Instagram) al gestionale

Con questo collegamento, chi compila il modulo di una campagna compare da solo nella sezione **Contatti**, con campagna e inserzione di provenienza. Il collegamento è diretto: nessun servizio esterno in mezzo, nessun costo fisso.

Serve farlo una volta sola. Tempo: circa 30 minuti, più l'attesa dell'approvazione di Meta al passo 6.

## Cosa serve prima di iniziare

- Il gestionale già **pubblicato** su Replit (serve l'indirizzo definitivo, non quello dell'anteprima).
- Un account Facebook che sia amministratore della pagina e dell'account pubblicitario.
- Il portfolio business (Business Manager) dell'azienda, con l'azienda verificata.

## 1. Crea l'app su Meta for Developers

1. Vai su <https://developers.facebook.com/apps> e premi **Crea un'app**.
2. Tipo di app: **Business**. Collegala al portfolio business dell'azienda.
3. Dai un nome riconoscibile, per esempio "Gestionale Bottega".

## 2. Scegli la parola di verifica e salva i primi due Secrets

Su Replit, in **Tools > Secrets**, aggiungi:

| Nome | Valore |
|---|---|
| `META_APP_SECRET` | La **chiave segreta dell'app**: su Meta, in *Impostazioni dell'app > Di base*, premi "Mostra". |
| `META_VERIFY_TOKEN` | Una parola lunga e casuale scelta da te (per esempio 40 lettere e numeri). |

Poi **ripubblica** il gestionale, altrimenti i nuovi Secrets non vengono letti.

## 3. Registra l'indirizzo del gestionale su Meta

1. Nel gestionale apri **Impostazioni > Contatti e Meta** e copia l'indirizzo mostrato (finisce con `/api/meta/webhook`).
2. Su Meta, nell'app, aggiungi il prodotto **Webhooks**.
3. Scegli l'oggetto **Page** e premi **Subscribe to this object**.
4. In *Callback URL* incolla l'indirizzo. In *Verify token* scrivi la stessa parola di `META_VERIFY_TOKEN`.
5. Conferma. Meta chiama subito il gestionale: se la parola coincide, l'indirizzo viene accettato.
6. Nell'elenco dei campi cerca **leadgen** e premi **Subscribe**.

## 4. Crea il token della pagina

Il token permette al gestionale di leggere i dati del contatto.

1. Apri <https://developers.facebook.com/tools/explorer> e scegli la tua app.
2. In *Permessi* aggiungi: `leads_retrieval`, `pages_show_list`, `pages_read_engagement`, `pages_manage_metadata`, `pages_manage_ads`, `ads_management`.
3. Premi **Generate Access Token** e accetta, scegliendo la pagina dell'azienda.
4. Trasformalo in un token di lunga durata: apri <https://developers.facebook.com/tools/debug/accesstoken>, incolla il token, premi **Estendi token di accesso**.
5. Torna nell'Explorer, incolla il token esteso, poi nel menu *Utente o pagina* scegli la **pagina**: il token che compare ora è il token della pagina, e non scade.
6. Su Replit aggiungi il Secret `META_PAGE_TOKEN` con questo valore e ripubblica.

Il token è una chiave: va incollato solo nei Secrets di Replit, mai in chat, email o documenti.

## 5. Collega la pagina dal gestionale

In **Impostazioni > Contatti e Meta**:

1. Premi **Verifica il collegamento**: deve comparire il nome della pagina.
2. Premi **Collega la pagina**: da questo momento Meta invia i contatti.
3. Facoltativo: **Scarica i contatti recenti** porta dentro quelli degli ultimi 30 giorni.

## 6. Chiedi a Meta l'accesso completo

Finché l'app è in modalità sviluppo arrivano solo i contatti di prova. Per ricevere quelli veri:

1. Nell'app, in *Analisi dell'app > Autorizzazioni e funzioni*, chiedi l'**accesso avanzato** per `leads_retrieval` e per gli altri permessi del passo 4.
2. Meta chiede un indirizzo della normativa sulla privacy e una breve descrizione dell'uso: "I contatti dei moduli delle nostre campagne vengono letti dal nostro gestionale interno per essere richiamati".
3. Porta l'app in modalità **Live**.

L'approvazione richiede di solito qualche giorno.

## 7. Prova

1. Apri <https://developers.facebook.com/tools/lead-ads-testing>.
2. Scegli pagina e modulo, premi **Create lead**.
3. Entro un minuto il contatto compare nella sezione Contatti e, in *Impostazioni > Contatti e Meta*, si aggiorna "Ultimo avviso ricevuto da Meta".

## Se qualcosa non va

| Cosa vedi | Cosa fare |
|---|---|
| Meta rifiuta l'indirizzo al passo 3 | `META_VERIFY_TOKEN` non coincide, oppure il gestionale non è stato ripubblicato dopo aver aggiunto i Secrets. |
| Il contatto arriva con scritto "dati ancora da leggere" | Il token della pagina manca, è scaduto o non ha i permessi. Sistemalo e premi "Scarica i contatti recenti". |
| Il contatto arriva senza campagna | Al token manca `ads_management` o chi l'ha creato non può fare pubblicità su quell'account. I dati del contatto arrivano comunque. |
| La prova funziona, i contatti veri no | L'app è ancora in modalità sviluppo: completa il passo 6. |
| "Il token della pagina è scaduto" | È stata cambiata la password di Facebook o tolto un permesso: rifai il passo 4. |
| Chi ha accesso ai contatti su Meta è limitato | In Meta Business Suite, *Impostazioni > Integrazioni > Accesso ai contatti*, assegna l'app al CRM della pagina. |

## Cosa fa il gestionale, in breve

- Controlla la firma di ogni avviso con la chiave segreta dell'app: un avviso non firmato da Meta viene rifiutato.
- Lo stesso modulo compilato non viene mai registrato due volte.
- Se la lettura dei dati non riesce, il contatto viene comunque salvato e si completa dopo.
- Le chiavi stanno solo nei Secrets: la pagina delle Impostazioni mostra se ci sono, mai il loro valore.
