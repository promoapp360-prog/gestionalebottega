// Promemoria personali: viste Oggi · Prossimi · Fatti.
import { useEffect, useState } from "react";
import { Link, useSearch } from "wouter";
import { useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { AlarmClock, Check, Pencil, Plus, RotateCcw, Trash2, User, HardHat } from "lucide-react";
import { api, qs } from "@/lib/api";
import { useSessione } from "@/lib/sessione";
import { useParametro } from "@/lib/url";
import { SceltaRisorsa, toLocalInput } from "@/components/Campi";
import {
  AreaTesto, Caricamento, Errore, Finestra, Input, Intestazione, Pulsante, PulsanteIcona, Schede, cx, useConferma, useToast,
} from "@/components/ui";
import { dataOra as fmtDataOra } from "@shared/formati";
import { oggiRoma } from "@shared/calcoli";

type Vista = "oggi" | "prossimi" | "fatti";
interface Prom { id: number; testo: string; dataOra: string; clienteId: number | null; cantiereId: number | null; fatto: boolean }
interface Risposta { righe: Prom[]; totale: number; pagina: number; perPagina: number; relazioni: Record<string, Record<number, string>>; conteggi: Record<Vista, number> }

const PER_PAGINA = 30;

function prossimaOra(): string {
  const d = new Date();
  d.setMinutes(0, 0, 0);
  d.setHours(d.getHours() + 1);
  return toLocalInput(d);
}

function ModuloPromemoria({ iniziale, onChiudi }: { iniziale: Partial<Prom> | null; onChiudi: () => void }) {
  const { puo } = useSessione();
  const toast = useToast();
  const qc = useQueryClient();
  const [testo, setTesto] = useState(iniziale?.testo ?? "");
  const [quando, setQuando] = useState(iniziale?.dataOra ? toLocalInput(iniziale.dataOra) : prossimaOra());
  const [clienteId, setClienteId] = useState<number | null>(iniziale?.clienteId ?? null);
  const [cantiereId, setCantiereId] = useState<number | null>(iniziale?.cantiereId ?? null);
  const [attesa, setAttesa] = useState(false);

  const salva = async () => {
    if (!testo.trim()) return toast.errore("Scrivi il testo del promemoria.");
    const d = new Date(quando);
    if (!quando || Number.isNaN(d.getTime())) return toast.errore("Indica data e ora.");
    setAttesa(true);
    try {
      const dati = { testo: testo.trim(), dataOra: d.toISOString(), clienteId, cantiereId };
      if (iniziale?.id) await api.patch(`/api/promemoria/${iniziale.id}`, dati);
      else await api.post("/api/promemoria", dati);
      toast.ok("Promemoria salvato");
      qc.invalidateQueries({ queryKey: ["promemoria"] });
      qc.invalidateQueries({ queryKey: ["bacheca"] });
      onChiudi();
    } catch (e) {
      toast.errore(e);
    } finally {
      setAttesa(false);
    }
  };

  return (
    <Finestra
      aperta
      onChiudi={onChiudi}
      titolo={iniziale?.id ? "Modifica promemoria" : "Nuovo promemoria"}
      piedi={<><Pulsante variante="secondario" onClick={onChiudi}>Annulla</Pulsante><Pulsante onClick={salva} attesa={attesa}>Salva</Pulsante></>}
    >
      <div className="space-y-3">
        <AreaTesto etichetta="Cosa devi ricordare? *" value={testo} onChange={(e) => setTesto(e.target.value)} autoFocus rows={3} placeholder="Es. Richiamare il cliente per la scelta delle piastrelle" />
        <Input etichetta="Data e ora *" type="datetime-local" value={quando} onChange={(e) => setQuando(e.target.value)} />
        {puo("clienti") && <SceltaRisorsa risorsa="clienti" etichetta="Cliente (facoltativo)" valore={clienteId} onCambia={(id) => setClienteId(id)} />}
        {puo("cantieri") && <SceltaRisorsa risorsa="cantieri" etichetta="Cantiere (facoltativo)" valore={cantiereId} onCambia={(id) => setCantiereId(id)} />}
      </div>
    </Finestra>
  );
}

export default function Promemoria() {
  const toast = useToast();
  const conferma = useConferma();
  const qc = useQueryClient();
  const ricerca = useSearch();
  const [vista, setVista] = useParametro("vista", "oggi") as [Vista, (v: string) => void];
  const [pagina, setPagina] = useState(1);
  const [modifica, setModifica] = useState<Partial<Prom> | null>(null);
  useEffect(() => setPagina(1), [vista]);
  useEffect(() => {
    if (new URLSearchParams(ricerca).get("nuovo")) setModifica({});
  }, []);

  const q = useQuery<Risposta>({
    queryKey: ["promemoria", "vista", vista, pagina],
    queryFn: () => api.get(`/api/promemoria${qs({ vista, pagina, perPagina: PER_PAGINA })}`),
    placeholderData: keepPreviousData,
  });

  const aggiorna = () => {
    qc.invalidateQueries({ queryKey: ["promemoria"] });
    qc.invalidateQueries({ queryKey: ["bacheca"] });
  };
  const cambiaFatto = async (p: Prom) => {
    try {
      await api.patch(`/api/promemoria/${p.id}`, { fatto: !p.fatto });
      toast.ok(p.fatto ? "Promemoria riaperto" : "Fatto!");
      aggiorna();
    } catch (e) {
      toast.errore(e);
    }
  };
  const elimina = async (p: Prom) => {
    if (!(await conferma({ titolo: "Eliminare il promemoria?", testo: `"${p.testo}" finirà nel cestino.`, conferma: "Elimina", pericolo: true }))) return;
    try {
      await api.del(`/api/promemoria/${p.id}`);
      toast.ok("Promemoria eliminato");
      aggiorna();
    } catch (e) {
      toast.errore(e);
    }
  };

  const c = q.data?.conteggi;
  const oggi = oggiRoma();
  const pagine = q.data ? Math.max(1, Math.ceil(q.data.totale / PER_PAGINA)) : 1;
  const vuoti: Record<Vista, { titolo: string; testo: string }> = {
    oggi: { titolo: "Niente da fare per oggi", testo: "Qui trovi i promemoria di oggi e quelli rimasti indietro." },
    prossimi: { titolo: "Nessun promemoria in programma", testo: "Aggiungi un promemoria per i prossimi giorni: lo ritrovi in bacheca il giorno giusto." },
    fatti: { titolo: "Nessun promemoria fatto", testo: "Quando segni un promemoria come fatto, lo ritrovi qui." },
  };

  return (
    <div>
      <Intestazione
        titolo="Promemoria"
        sottotitolo="Le tue cose da ricordare. Ognuno vede solo i propri."
        azioni={<Pulsante icona={<Plus className="h-4 w-4" />} onClick={() => setModifica({})}>Nuovo promemoria</Pulsante>}
      />
      <Schede
        voci={[
          { valore: "oggi", etichetta: "Oggi", conteggio: c?.oggi },
          { valore: "prossimi", etichetta: "Prossimi", conteggio: c?.prossimi },
          { valore: "fatti", etichetta: "Fatti", conteggio: c?.fatti },
        ]}
        attiva={vista}
        onCambia={setVista}
      />
      <Errore errore={q.error} />
      {q.isLoading ? <Caricamento /> : q.data && q.data.righe.length === 0 ? (
        <div className="scheda">
          <div className="flex flex-col items-center px-4 py-12 text-center">
            <div className="mb-3 rounded-full bg-slate-100 p-3 text-slate-400 dark:bg-slate-800"><AlarmClock className="h-6 w-6" /></div>
            <p className="font-semibold">{vuoti[vista].titolo}</p>
            <p className="mt-1 max-w-md text-sm text-slate-500">{vuoti[vista].testo}</p>
            {vista !== "fatti" && <Pulsante className="mt-4" icona={<Plus className="h-4 w-4" />} onClick={() => setModifica({})}>Nuovo promemoria</Pulsante>}
          </div>
        </div>
      ) : (
        <ul className="space-y-2">
          {q.data?.righe.map((p) => {
            const inRitardo = !p.fatto && new Date(p.dataOra) < new Date();
            const giorno = oggiRoma(new Date(p.dataOra));
            return (
              <li key={p.id} className="scheda flex items-start gap-2 p-3 sm:p-4">
                <button
                  type="button"
                  onClick={() => cambiaFatto(p)}
                  aria-label={p.fatto ? "Segna come da fare" : "Segna come fatto"}
                  title={p.fatto ? "Segna come da fare" : "Segna come fatto"}
                  className={cx(
                    "flex h-11 w-11 shrink-0 items-center justify-center rounded-full",
                    p.fatto ? "text-emerald-600" : "text-slate-400 hover:text-emerald-600",
                  )}
                >
                  <span className={cx("flex h-6 w-6 items-center justify-center rounded-full border-2", p.fatto ? "border-emerald-600 bg-emerald-600 text-white" : "border-current")}>
                    {p.fatto && <Check className="h-4 w-4" />}
                  </span>
                </button>
                <div className="min-w-0 flex-1 pt-1.5">
                  <p className={cx("whitespace-pre-line text-sm font-medium", p.fatto && "text-slate-500 line-through")}>{p.testo}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                    <span className={cx(inRitardo && giorno < oggi && "font-medium text-red-600")}>
                      {giorno === oggi ? `Oggi alle ${fmtDataOra(p.dataOra).slice(-5)}` : fmtDataOra(p.dataOra)}
                      {inRitardo && giorno < oggi && " · in ritardo"}
                    </span>
                    {p.clienteId && (
                      <Link href={`/clienti/${p.clienteId}`} className="inline-flex items-center gap-1 text-brand-600 hover:underline dark:text-brand-300">
                        <User className="h-3.5 w-3.5" />{q.data?.relazioni.clienteId?.[p.clienteId] ?? "Cliente"}
                      </Link>
                    )}
                    {p.cantiereId && (
                      <Link href={`/cantieri/${p.cantiereId}`} className="inline-flex items-center gap-1 text-brand-600 hover:underline dark:text-brand-300">
                        <HardHat className="h-3.5 w-3.5" />{q.data?.relazioni.cantiereId?.[p.cantiereId] ?? "Cantiere"}
                      </Link>
                    )}
                  </div>
                </div>
                <div className="flex shrink-0">
                  {p.fatto
                    ? <PulsanteIcona etichetta="Riapri" onClick={() => cambiaFatto(p)}><RotateCcw className="h-4 w-4" /></PulsanteIcona>
                    : <PulsanteIcona etichetta="Modifica" onClick={() => setModifica(p)}><Pencil className="h-4 w-4" /></PulsanteIcona>}
                  <PulsanteIcona etichetta="Elimina" onClick={() => elimina(p)} className="hover:text-red-600"><Trash2 className="h-4 w-4" /></PulsanteIcona>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {pagine > 1 && (
        <div className="mt-4 flex items-center justify-center gap-3">
          <Pulsante variante="secondario" disabled={pagina <= 1} onClick={() => setPagina((p) => p - 1)}>Precedenti</Pulsante>
          <span className="text-sm text-slate-500">Pagina {pagina} di {pagine}</span>
          <Pulsante variante="secondario" disabled={pagina >= pagine} onClick={() => setPagina((p) => p + 1)}>Successivi</Pulsante>
        </div>
      )}
      {modifica && <ModuloPromemoria iniziale={modifica} onChiudi={() => setModifica(null)} />}
    </div>
  );
}
