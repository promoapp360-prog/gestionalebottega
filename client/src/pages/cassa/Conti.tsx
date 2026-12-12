import { useState } from "react";
import { Landmark, Pencil, Plus, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import { ModuloRisorsa, valoriPredefiniti } from "@/components/Campi";
import { Caricamento, Errore, Finestra, Pulsante, PulsanteIcona, Scheda, Vuoto, useConferma, useToast } from "@/components/ui";
import { data as fData, euro } from "@shared/formati";
import { Importo, useAggiornaCassa, usePanoramica, type Conto } from "./comuni";

export function Conti() {
  const q = usePanoramica();
  const toast = useToast();
  const conferma = useConferma();
  const aggiorna = useAggiornaCassa();
  const [modulo, setModulo] = useState<Record<string, any> | null>(null);
  const [attesa, setAttesa] = useState(false);

  const salva = async () => {
    if (!modulo) return;
    setAttesa(true);
    try {
      const { id, nome, banca, iban, saldoIniziale, dataSaldo } = modulo;
      const dati = { nome, banca, iban, saldoIniziale: saldoIniziale ?? 0, dataSaldo };
      if (id) await api.patch(`/api/conti/${id}`, dati);
      else await api.post("/api/conti", dati);
      toast.ok("Conto salvato");
      setModulo(null);
      aggiorna();
    } catch (e) {
      toast.errore(e);
    } finally {
      setAttesa(false);
    }
  };

  const elimina = async (c: Conto) => {
    const ok = await conferma({
      titolo: `Eliminare il conto "${c.nome}"?`,
      testo: c.numeroMovimenti ? `Il conto ha ${c.numeroMovimenti} movimenti: non verranno più conteggiati nel saldo. Potrai ripristinarlo dal cestino entro 30 giorni.` : "Potrai ripristinarlo dal cestino entro 30 giorni.",
      conferma: "Elimina", pericolo: true,
    });
    if (!ok) return;
    try {
      await api.del(`/api/conti/${c.id}`);
      toast.ok("Conto eliminato");
      aggiorna();
    } catch (e) {
      toast.errore(e);
    }
  };

  if (q.isLoading) return <Caricamento />;
  if (q.error) return <Errore errore={q.error} />;
  const conti: Conto[] = q.data.conti;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-500">Saldo di ogni conto = saldo iniziale + movimenti registrati. Totale: <strong className="text-slate-800 dark:text-slate-100">{euro(q.data.saldo)}</strong></p>
        <Pulsante icona={<Plus className="h-4 w-4" />} onClick={() => setModulo(valoriPredefiniti("conti"))}>Nuovo conto</Pulsante>
      </div>
      {!conti.length ? (
        <Scheda>
          <Vuoto icona={<Landmark className="h-6 w-6" />} titolo="Nessun conto" testo="Aggiungi i conti correnti dell'azienda e la cassa contanti, con il saldo di partenza."
            azione={<Pulsante icona={<Plus className="h-4 w-4" />} onClick={() => setModulo(valoriPredefiniti("conti"))}>Nuovo conto</Pulsante>} />
        </Scheda>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {conti.map((c) => (
            <div key={c.id} className="scheda flex flex-col p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate font-semibold">{c.nome}</p>
                  {c.banca && <p className="truncate text-sm text-slate-500">{c.banca}</p>}
                  {c.iban && <p className="truncate font-mono text-xs text-slate-500">{c.iban}</p>}
                </div>
                <div className="flex shrink-0">
                  <PulsanteIcona etichetta="Modifica" onClick={() => setModulo({ ...c })}><Pencil className="h-4 w-4" /></PulsanteIcona>
                  <PulsanteIcona etichetta="Elimina" onClick={() => elimina(c)} className="text-red-600"><Trash2 className="h-4 w-4" /></PulsanteIcona>
                </div>
              </div>
              <div className="mt-3 text-2xl font-bold"><Importo valore={c.saldo} /></div>
              <dl className="mt-2 grid grid-cols-2 gap-1 text-xs text-slate-500">
                <dt>Saldo iniziale{c.dataSaldo ? ` (${fData(c.dataSaldo)})` : ""}</dt><dd className="text-right tabular-nums">{euro(c.saldoIniziale)}</dd>
                <dt>Movimenti ({c.numeroMovimenti})</dt><dd className="text-right"><Importo valore={c.totaleMovimenti} segno /></dd>
                <dt>Ultimo movimento</dt><dd className="text-right">{c.ultimoMovimento ? fData(c.ultimoMovimento) : "—"}</dd>
              </dl>
            </div>
          ))}
        </div>
      )}

      <Finestra aperta={!!modulo} onChiudi={() => setModulo(null)} titolo={modulo?.id ? "Modifica conto" : "Nuovo conto"}
        piedi={<><Pulsante variante="secondario" onClick={() => setModulo(null)}>Annulla</Pulsante><Pulsante onClick={salva} attesa={attesa} disabled={!modulo?.nome}>Salva</Pulsante></>}>
        {modulo && <ModuloRisorsa nome="conti" valori={modulo} onCambia={setModulo} />}
      </Finestra>
    </div>
  );
}
