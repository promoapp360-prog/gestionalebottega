# Prompt per l'Agent di Replit

Incolla questo testo all'Agent di Replit quando importi il repo da GitHub.

---

Questo progetto è un gestionale completo e già funzionante (Node 20 + TypeScript, Express, React + Vite, PostgreSQL con Drizzle).
**Non riscrivere, non modificare e non "migliorare" il codice.** Non cambiare dipendenze, porte, script, struttura delle cartelle o file di configurazione. Il tuo compito è solo prepararlo e pubblicarlo, con questi passi:

1. Installa le dipendenze con `npm install`.
2. Attiva il database **PostgreSQL** di Replit (crea da solo il Secret `DATABASE_URL`).
3. Attiva **Object Storage** dal pannello di Replit, con il bucket predefinito. Serve per foto e documenti caricati.
4. Chiedimi i valori di questi **Secrets** e salvali in Tools > Secrets:
   - `SESSION_SECRET` (obbligatorio)
   - `BACKUP_TOKEN` (obbligatorio)
   - `ADMIN_PASSWORD` (facoltativo: se lo lascio vuoto la password iniziale è `promoapp`)
   - `ANTHROPIC_API_KEY` (facoltativo: attiva l'assistente AI)
   - `META_APP_SECRET`, `META_VERIFY_TOKEN`, `META_PAGE_TOKEN` (facoltativi: ricevono i contatti delle campagne Facebook e Instagram; si possono aggiungere dopo)
   Non inventare valori e non creare un file `.env`.
5. Esegui `npm run db:push` per creare le tabelle.
6. Esegui `npm run seed` per creare il Titolare, i dati aziendali e gli elenchi iniziali.
7. Avvia con `npm run dev` e controlla che `GET /api/health` risponda `{"ok":true}` e che la pagina di accesso si apra.
8. Pubblica con un deployment **Autoscale**. Build e avvio sono già scritti nel file `.replit` (`npm run build`, poi `npm run start`); usa gli stessi Secrets anche per la pubblicazione.

Se un passo non riesce, mostrami l'errore esatto e fermati: non correggere il codice da solo.
