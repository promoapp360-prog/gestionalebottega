// Scadenze collegate a un elemento (mezzi, attrezzature, subappaltatori, artigiani, operai).
import { useState } from "react";
import { Plus, Pencil, Trash2 } from "lucide-react";
import { useElenco, useSalva, useElimina } from "@/lib/api";
import { TIPI_SCADENZA, etichetta } from "@shared/costanti";
import { statoScadenza, oggiRoma } from "@shared/calcoli";
import { data as fmtData } from "@shared/formati";
import { ModuloRisorsa } from "./Campi";
import { Allegati } from "./Allegati";
import { Etichetta, Finestra, Pulsante, PulsanteIcona, useConferma, useToast } from "./ui";

export function EtichettaScadenza({ data, completata }: { data: string | null; completata?: boolean }) {
  if (completata) return <Etichetta colore="grigio">Chiusa</Etichetta>;
  const s = statoScadenza(data, oggiRoma());
  if (s === "scaduto") return <Etichetta colore="rosso">Scaduta</Etichetta>;
  if (s === "entro30") return <Etichetta colore="rosso">Entro 30 giorni</Etichetta>;
  if (s === "entro60") return <Etichetta colore="giallo">Entro 60 giorni</Etichetta>;
  return <Etichetta colore="verde">In regola</Etichetta>;
}

export function Scadenze({ tipoEntita, idEntita, tipi }: { tipoEntita: string; idEntita: number; tipi: string[] }) {
  const q = useElenco("scadenze", { f_tipoEntita: tipoEntita, f_idEntita: idEntita, perPagina: 100 });
  const salva = useSalva("scadenze");
  const elimina = useElimina("scadenze");
  const conferma = useConferma();
  const toast = useToast();
  const [modifica, setModifica] = useState<Record<string, any> | null>(null);
  const opzioni = TIPI_SCADENZA.filter((t) => tipi.includes(t.valore));

  const registra = async () => {
    try {
      const { id, ...dati } = modifica!;
      await salva.mutateAsync({ id, dati: { ...dati, tipoEntita, idEntita } });
      toast.ok("Scadenza salvata");
      setModifica(null);
    } catch (e) {
      toast.errore(e);
    }
  };

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-sm font-semibold">Scadenze</h3>
        <Pulsante piccolo variante="secondario" icona={<Plus className="h-4 w-4" />} onClick={() => setModifica({ tipo: opzioni[0]?.valore })}>Aggiungi</Pulsante>
      </div>
      {q.data?.righe.length === 0 && <p className="text-sm text-slate-500">Nessuna scadenza registrata.</p>}
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {q.data?.righe.map((s: any) => (
          <li key={s.id} className="flex items-center gap-2 py-2">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{etichetta(TIPI_SCADENZA, s.tipo)} {s.descrizione && <span className="font-normal text-slate-500">· {s.descrizione}</span>}</p>
              <p className="text-xs text-slate-500">Scade il {fmtData(s.data)}</p>
            </div>
            <EtichettaScadenza data={s.data} completata={s.completata} />
            <PulsanteIcona etichetta="Modifica" onClick={() => setModifica(s)}><Pencil className="h-4 w-4" /></PulsanteIcona>
            <PulsanteIcona
              etichetta="Elimina"
              onClick={async () => (await conferma({ titolo: "Eliminare la scadenza?", conferma: "Elimina", pericolo: true })) && elimina.mutate(s.id)}
            >
              <Trash2 className="h-4 w-4 text-red-600" />
            </PulsanteIcona>
          </li>
        ))}
      </ul>
      <Finestra
        aperta={!!modifica}
        onChiudi={() => setModifica(null)}
        titolo={modifica?.id ? "Modifica scadenza" : "Nuova scadenza"}
        piedi={<><Pulsante variante="secondario" onClick={() => setModifica(null)}>Annulla</Pulsante><Pulsante onClick={registra} attesa={salva.isPending}>Salva</Pulsante></>}
      >
        {modifica && (
          <div className="space-y-4">
            <ModuloRisorsa nome="scadenze" valori={modifica} onCambia={setModifica} />
            {modifica.id ? <Allegati tipoEntita="scadenze" idEntita={modifica.id} titolo="Documento allegato" compatto /> : <p className="text-xs text-slate-500">Salva la scadenza per allegare il documento.</p>}
          </div>
        )}
      </Finestra>
    </div>
  );
}
