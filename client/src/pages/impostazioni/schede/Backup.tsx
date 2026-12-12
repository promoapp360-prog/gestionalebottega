// Impostazioni → Copie di sicurezza: scarica copia completa, ripristino da file, indirizzo con token.
import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, Upload, ShieldCheck, Clock, Copy } from "lucide-react";
import { api, scarica } from "@/lib/api";
import { useSessione } from "@/lib/sessione";
import { Avviso, Caricamento, Etichetta, Pulsante, Scheda, useConferma, useToast } from "@/components/ui";
import { dataOra as fmtDataOra, numero } from "@shared/formati";

interface Info {
  tokenImpostato: boolean;
  versione: number;
  tabelle: { tabella: string; righe: number }[];
  ultime: { creatoIl: string; azione: string; utenteNome: string | null; descrizione: string | null }[];
}

function dimensione(byte: number) {
  if (byte < 1024 * 1024) return `${numero(byte / 1024, 0)} KB`;
  return `${numero(byte / 1024 / 1024, 1)} MB`;
}

function CopieDiSicurezza() {
  const { puo } = useSessione();
  const toast = useToast();
  const conferma = useConferma();
  const file = useRef<HTMLInputElement>(null);
  const [ripristino, setRipristino] = useState(false);
  const q = useQuery<Info>({ queryKey: ["backup", "info"], queryFn: () => api.get("/api/backup/info") });
  const totaleRighe = q.data?.tabelle.reduce((s, t) => s + t.righe, 0) ?? 0;
  const indirizzo = `${window.location.origin}/api/backup?token=IL_TUO_TOKEN`;

  const scaricaCopia = () => {
    scarica("/api/backup/scarica");
    toast.info("Il download della copia è iniziato. Conserva il file in un posto sicuro.");
    setTimeout(() => q.refetch(), 3000);
  };

  const scegliFile = async (f: File | undefined) => {
    if (file.current) file.current.value = "";
    if (!f) return;
    if (!/\.json(\.gz)?$/i.test(f.name)) return toast.errore("Scegli un file di copia di sicurezza (.json.gz).");
    const primo = await conferma({
      titolo: "Ripristinare questa copia?",
      testo: (
        <div className="space-y-2">
          <p>File scelto: <strong>{f.name}</strong> ({dimensione(f.size)}).</p>
          <p><strong>Tutti i dati attuali del gestionale verranno sostituiti</strong> con quelli della copia. Quello che è stato inserito dopo la data della copia andrà perso.</p>
          <p>Consiglio: prima di continuare scarica una copia dei dati di adesso.</p>
        </div>
      ),
      conferma: "Continua",
      pericolo: true,
    });
    if (!primo) return;
    const secondo = await conferma({
      titolo: "Conferma definitiva",
      testo: <p>Ultima conferma: i dati attuali verranno cancellati e sostituiti. Gli altri utenti collegati dovranno rientrare.</p>,
      conferma: "Ripristina adesso",
      pericolo: true,
      parola: "RIPRISTINA",
    });
    if (!secondo) return;
    setRipristino(true);
    try {
      const r = await fetch("/api/backup/ripristina", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/octet-stream" },
        body: f,
      });
      const dati = await r.json().catch(() => null);
      if (!r.ok) throw new Error(dati?.errore || "Ripristino non riuscito.");
      toast.ok(`Ripristino completato: ${numero(dati.righe, 0)} righe dalla copia del ${fmtDataOra(dati.creatoIl)}. La pagina si ricarica…`);
      setTimeout(() => window.location.assign("/"), 2500);
    } catch (e) {
      toast.errore(e);
      setRipristino(false);
    }
  };

  const copia = async (t: string) => {
    try {
      await navigator.clipboard.writeText(t);
      toast.ok("Copiato");
    } catch {
      toast.errore("Copia non riuscita: seleziona il testo e copialo a mano.");
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Scheda titolo="Scarica copia completa">
        <div className="space-y-3 text-sm">
          <p className="text-slate-600 dark:text-slate-300">
            Scarica in un unico file tutti i dati del gestionale: clienti, pratiche, preventivi, cantieri, ordini, amministrazione, cassa, impostazioni e file archiviati nel database.
            Il file è compresso (<code>.json.gz</code>) e porta la data e la versione.
          </p>
          {q.isLoading ? <Caricamento /> : q.data && (
            <p className="text-slate-500">Oggi la copia conterrebbe <strong>{numero(totaleRighe, 0)}</strong> righe in {q.data.tabelle.length} tabelle.</p>
          )}
          <Avviso>Le foto e i documenti caricati su Object Storage non sono nel file: restano al sicuro nell'archivio di Replit.</Avviso>
          <Pulsante icona={<Download className="h-4 w-4" />} onClick={scaricaCopia} className="w-full sm:w-auto">Scarica copia completa</Pulsante>
        </div>
      </Scheda>

      <Scheda titolo="Ripristina da file">
        <div className="space-y-3 text-sm">
          {puo("ripristinoBackup") ? (
            <>
              <p className="text-slate-600 dark:text-slate-300">Carica un file di copia scaricato in precedenza. Tutti i dati attuali verranno sostituiti. Ti verrà chiesto di confermare due volte.</p>
              <Avviso tipo="attenzione">Operazione delicata: scarica prima una copia dei dati di adesso.</Avviso>
              <input ref={file} type="file" accept=".gz,.json,application/gzip,application/json" className="hidden" onChange={(e) => scegliFile(e.target.files?.[0])} />
              <Pulsante variante="pericolo" icona={<Upload className="h-4 w-4" />} attesa={ripristino} onClick={() => file.current?.click()} className="w-full sm:w-auto">
                {ripristino ? "Ripristino in corso…" : "Scegli il file e ripristina"}
              </Pulsante>
            </>
          ) : (
            <p className="text-slate-500">Solo il Titolare può ripristinare una copia di sicurezza.</p>
          )}
        </div>
      </Scheda>

      <Scheda titolo={<span className="flex items-center gap-2"><ShieldCheck className="h-4 w-4" /> Copie programmate dall'esterno</span>} className="lg:col-span-2">
        <div className="space-y-3 text-sm text-slate-600 dark:text-slate-300">
          <p>
            Un servizio esterno (per esempio un'automazione che gira ogni notte) può scaricare la copia completa da questo indirizzo, senza accedere con la password:
          </p>
          <div className="flex items-center gap-2 rounded-lg bg-slate-100 p-2 dark:bg-slate-800">
            <code className="min-w-0 flex-1 break-all text-xs">{indirizzo}</code>
            <Pulsante piccolo variante="secondario" icona={<Copy className="h-4 w-4" />} onClick={() => copia(indirizzo)}>Copia</Pulsante>
          </div>
          <ol className="list-decimal space-y-1 pl-5">
            <li>Su Replit apri <strong>Secrets</strong> e crea il Secret <code>BACKUP_TOKEN</code> con una parola segreta lunga e difficile (almeno 32 caratteri).</li>
            <li>Nell'indirizzo sopra sostituisci <code>IL_TUO_TOKEN</code> con quella parola segreta.</li>
            <li>Il servizio esterno riceve lo stesso file di "Scarica copia completa". Esempio da terminale:<br />
              <code className="break-all text-xs">curl -fo copia.json.gz "{indirizzo}"</code></li>
            <li>Non condividere mai l'indirizzo completo: chi lo conosce può scaricare tutti i dati. Per bloccarlo, cambia o cancella il Secret.</li>
          </ol>
          <p>
            Stato: {q.data?.tokenImpostato
              ? <Etichetta colore="verde">Secret BACKUP_TOKEN impostato: l'indirizzo è attivo</Etichetta>
              : <Etichetta colore="giallo">Secret BACKUP_TOKEN non impostato: l'indirizzo è disattivato</Etichetta>}
          </p>
        </div>
      </Scheda>

      <Scheda titolo={<span className="flex items-center gap-2"><Clock className="h-4 w-4" /> Ultime copie e ripristini</span>} className="lg:col-span-2">
        {q.data && q.data.ultime.length === 0 ? (
          <p className="text-sm text-slate-500">Non è stata ancora scaricata nessuna copia. Ti consigliamo di scaricarne una ogni settimana.</p>
        ) : (
          <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
            {q.data?.ultime.map((u, i) => (
              <li key={i} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>{u.descrizione}</span>
                <span className="text-xs text-slate-500">{fmtDataOra(u.creatoIl)} · {u.utenteNome ?? "Automatico"}</span>
              </li>
            ))}
          </ul>
        )}
      </Scheda>
    </div>
  );
}

export const scheda = { valore: "backup", etichetta: "Copie di sicurezza", permesso: "backup" as const, ordine: 90, Componente: CopieDiSicurezza };
