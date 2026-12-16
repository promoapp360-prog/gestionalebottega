// Striscia in alto: avvisa quando manca la rete e mostra le modifiche che aspettano di partire.
import { useEffect, useState } from "react";
import { CloudOff, CloudUpload, AlertTriangle } from "lucide-react";
import { descrivi } from "@/lib/coda-regole";
import { riprova, scarta, sincronizza, useRete } from "@/lib/fuoriLinea";
import { Finestra, Pulsante, useConferma, useToast } from "./ui";

export function StatoRete() {
  const { inRete, inAttesa, fallite, invio } = useRete();
  const [aperta, setAperta] = useState(false);
  const toast = useToast();
  const conferma = useConferma();

  useEffect(() => {
    const f = (e: Event) => {
      const { inviate, rifiutate } = (e as CustomEvent<{ inviate: number; rifiutate: number }>).detail;
      if (inviate) toast.ok(inviate === 1 ? "Modifica in attesa inviata" : `${inviate} modifiche in attesa inviate`);
      if (rifiutate) toast.errore(rifiutate === 1 ? "Una modifica in attesa non è stata accettata: controllala." : `${rifiutate} modifiche in attesa non sono state accettate: controllale.`);
    };
    window.addEventListener("coda-inviata", f);
    return () => window.removeEventListener("coda-inviata", f);
  }, []);

  useEffect(() => {
    if (!fallite.length) setAperta(false);
  }, [fallite.length]);

  if (inRete && !inAttesa && !fallite.length) return null;
  const attesa = inAttesa === 1 ? "1 modifica da inviare" : `${inAttesa} modifiche da inviare`;

  return (
    <div className="no-print mb-4 space-y-2" aria-live="polite">
      {!inRete && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100">
          <CloudOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <p>
            <strong>Sei senza connessione.</strong> Vedi gli ultimi dati aperti su questo dispositivo; le modifiche partono da sole appena torna la rete.
            {inAttesa > 0 && <> <strong>{attesa}.</strong></>}
          </p>
        </div>
      )}
      {inRete && inAttesa > 0 && (
        <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900">
          <CloudUpload className="h-4 w-4 shrink-0 text-brand-600" aria-hidden />
          <p className="flex-1">{invio ? `Invio in corso: ${attesa}…` : `${attesa[0].toUpperCase()}${attesa.slice(1)}.`}</p>
          {!invio && <Pulsante variante="secondario" onClick={() => sincronizza()}>Invia ora</Pulsante>}
        </div>
      )}
      {fallite.length > 0 && (
        <div className="flex items-center gap-2 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-100">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
          <p className="flex-1">{fallite.length === 1 ? "Una modifica fatta senza rete non è stata accettata." : `${fallite.length} modifiche fatte senza rete non sono state accettate.`}</p>
          <Pulsante variante="secondario" onClick={() => setAperta(true)}>Vedi</Pulsante>
        </div>
      )}
      <Finestra aperta={aperta} onChiudi={() => setAperta(false)} titolo="Modifiche non accettate">
        <p className="mb-3 text-sm text-slate-500">Sono state fatte senza connessione e il server le ha rifiutate. Puoi riprovare oppure scartarle e rifarle a mano.</p>
        <ul className="space-y-3">
          {fallite.map((v) => (
            <li key={v.id} className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
              <p className="text-sm font-medium">{descrivi(v)}</p>
              <p className="text-xs text-slate-500">{new Date(v.creata).toLocaleString("it-IT", { timeZone: "Europe/Rome", dateStyle: "short", timeStyle: "short" })}</p>
              <p className="mt-1 text-sm text-red-700 dark:text-red-300">{v.errore}</p>
              <div className="mt-2 flex gap-2">
                <Pulsante variante="secondario" onClick={() => riprova(v)}>Riprova</Pulsante>
                <Pulsante variante="secondario" onClick={async () => {
                  if (await conferma({ titolo: "Scartare questa modifica?", testo: "Non verrà inviata: dovrai rifarla a mano.", conferma: "Scarta", pericolo: true })) scarta(v);
                }}>Scarta</Pulsante>
              </div>
            </li>
          ))}
        </ul>
      </Finestra>
    </div>
  );
}
