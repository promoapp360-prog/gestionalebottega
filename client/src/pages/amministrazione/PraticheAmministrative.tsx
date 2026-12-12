// Pratiche amministrative: lavagna Richiedere documenti → Contratto in preparazione → Contratto inviato →
// Preparare fattura → Fattura inviata. Ogni pratica si collega a un cliente e a un cantiere.
import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Building2, HardHat, Plus, Search, Trash2 } from "lucide-react";
import { api, useElenco, useElimina, useSalva } from "@/lib/api";
import { useSessione } from "@/lib/sessione";
import { Kanban, type ColonnaKanban } from "@/components/Kanban";
import { ModuloRisorsa, valoriPredefiniti } from "@/components/Campi";
import { Allegati } from "@/components/Allegati";
import { Caricamento, Errore, Finestra, Intestazione, Pulsante, useConferma, useToast } from "@/components/ui";
import { STATI_PRATICA_AMM } from "@shared/costanti";
import { LinkCantiere, SceltaCantiere } from "./comuni";

const COLORI = ["bg-amber-400", "bg-sky-400", "bg-brand-500", "bg-violet-500", "bg-emerald-500"];
const COLONNE: ColonnaKanban[] = STATI_PRATICA_AMM.map((s, i) => ({ id: s.valore, titolo: s.etichetta, colore: COLORI[i] }));

export default function PraticheAmministrative() {
  const { puo } = useSessione();
  const qc = useQueryClient();
  const toast = useToast();
  const conferma = useConferma();
  const elenco = useElenco("pratiche_amministrative", { perPagina: 200 });
  const salva = useSalva("pratiche_amministrative");
  const elimina = useElimina("pratiche_amministrative");
  const [aperta, setAperta] = useState<Record<string, any> | null>(null);
  const [testo, setTesto] = useState("");
  const scrive = puo("amministrazione");

  const relazioni = elenco.data?.relazioni ?? {};
  const elementi = useMemo(() => {
    const t = testo.trim().toLowerCase();
    return (elenco.data?.righe ?? [])
      .filter((r: any) => !t || `${r.titolo} ${r.note ?? ""} ${relazioni.clienteId?.[r.clienteId] ?? ""} ${relazioni.cantiereId?.[r.cantiereId] ?? ""}`.toLowerCase().includes(t))
      .map((r: any) => ({ ...r, colonna: r.stato }));
  }, [elenco.data, testo]);

  const sposta = async (_id: number, colonna: string, ordine: number[]) => {
    try {
      await api.post("/api/pratiche_amministrative/riordina", { ids: ordine, campo: "stato", valore: colonna });
    } catch (e) {
      toast.errore(e);
    }
    qc.invalidateQueries({ queryKey: ["pratiche_amministrative"] });
  };

  const registra = async () => {
    if (!aperta) return;
    const { id, creatoIl, modificatoIl, eliminatoIl, creatoDa, _relazioni, colonna, ...dati } = aperta;
    if (!dati.titolo?.trim()) return toast.errore("Scrivi il titolo della pratica.");
    try {
      const r: any = await salva.mutateAsync({ id, dati });
      toast.ok("Pratica salvata");
      if (id) setAperta(null);
      else setAperta({ ...aperta, ...r });
    } catch (e) {
      toast.errore(e);
    }
  };
  const cancella = async () => {
    if (!aperta?.id || !(await conferma({ titolo: "Eliminare la pratica?", testo: "Finirà nel cestino: potrai ripristinarla entro 30 giorni.", conferma: "Elimina", pericolo: true }))) return;
    try {
      await elimina.mutateAsync(aperta.id);
      toast.ok("Pratica spostata nel cestino");
      setAperta(null);
    } catch (e) {
      toast.errore(e);
    }
  };
  const nuova = (stato = "documenti") => setAperta(valoriPredefiniti("pratiche_amministrative", { stato }));

  return (
    <div>
      <Intestazione
        titolo="Pratiche amministrative"
        sottotitolo="Trascina le schede da una colonna all'altra man mano che la pratica avanza. Dal telefono usa il menu della scheda."
        azioni={scrive && <Pulsante icona={<Plus className="h-4 w-4" />} onClick={() => nuova()}>Nuova pratica</Pulsante>}
      />
      <div className="relative mb-3 max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input className="campo pl-9" placeholder="Cerca per titolo, cliente o cantiere…" value={testo} onChange={(e) => setTesto(e.target.value)} aria-label="Cerca" />
      </div>
      {elenco.isLoading && <Caricamento />}
      {elenco.error && <Errore errore={elenco.error} />}
      {elenco.data && (
        <Kanban
          colonne={COLONNE}
          elementi={elementi}
          onSposta={sposta}
          piedeColonna={(c) => scrive && (
            <button className="mx-2 mb-2 flex min-h-[40px] items-center justify-center gap-1 rounded-lg text-sm text-slate-500 hover:bg-white hover:text-brand-600 dark:hover:bg-slate-800" onClick={() => nuova(c.id)}>
              <Plus className="h-4 w-4" /> Aggiungi
            </button>
          )}
          scheda={(r: any) => (
            <button className="block w-full text-left" onClick={() => setAperta({ ...r })}>
              <p className="pr-6 text-sm font-medium">{r.titolo}</p>
              {r.clienteId && <p className="mt-1 flex items-center gap-1 text-xs text-slate-500"><Building2 className="h-3.5 w-3.5" /> {relazioni.clienteId?.[r.clienteId] ?? `Cliente ${r.clienteId}`}</p>}
              {r.cantiereId && <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-500"><HardHat className="h-3.5 w-3.5" /> {relazioni.cantiereId?.[r.cantiereId] ?? `Cantiere ${r.cantiereId}`}</p>}
              {r.note && <p className="mt-1 line-clamp-2 text-xs text-slate-500">{r.note}</p>}
            </button>
          )}
        />
      )}
      {elenco.data && elementi.length === 0 && !testo && (
        <p className="mt-2 text-center text-sm text-slate-500">Nessuna pratica. Crea la prima con "Nuova pratica": ad esempio "Raccolta documenti per il contratto".</p>
      )}

      <Finestra
        aperta={!!aperta}
        onChiudi={() => setAperta(null)}
        larga
        titolo={aperta?.id ? aperta.titolo || "Pratica" : "Nuova pratica amministrativa"}
        piedi={
          <>
            {aperta?.id && scrive && <Pulsante variante="fantasma" className="mr-auto text-red-600" icona={<Trash2 className="h-4 w-4" />} onClick={cancella}>Elimina</Pulsante>}
            <Pulsante variante="secondario" onClick={() => setAperta(null)}>Chiudi</Pulsante>
            {scrive && <Pulsante onClick={registra} attesa={salva.isPending}>Salva</Pulsante>}
          </>
        }
      >
        {aperta && (
          <div className="space-y-4">
            <fieldset disabled={!scrive} className="contents">
              <ModuloRisorsa nome="pratiche_amministrative" valori={aperta} onCambia={setAperta} relazioni={aperta._relazioni ?? relazioni} escludi={["cantiereId"]} />
            </fieldset>
            <SceltaCantiere valore={aperta.cantiereId} onCambia={(id, riga) => setAperta({ ...aperta, cantiereId: id, ...(riga?.clienteId && !aperta.clienteId ? { clienteId: riga.clienteId } : {}) })} />
            {aperta.cantiereId && <p className="text-sm"><LinkCantiere id={aperta.cantiereId}>Apri la scheda del cantiere</LinkCantiere></p>}
            {aperta.id ? (
              <div className="border-t border-slate-100 pt-4 dark:border-slate-800"><Allegati tipoEntita="pratiche_amministrative" idEntita={aperta.id} sola_lettura={!scrive} /></div>
            ) : (
              <p className="text-xs text-slate-500">Dopo il primo salvataggio potrai allegare i documenti.</p>
            )}
          </div>
        )}
      </Finestra>
    </div>
  );
}
