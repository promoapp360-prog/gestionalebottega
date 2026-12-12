// Magazzino a cinque colonne: ogni riga d'ordine si trascina tra gli stati; storico dei movimenti.
import { useMemo, useState } from "react";
import { Link } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { History, Search, Warehouse } from "lucide-react";
import { api, qs } from "@/lib/api";
import { useParametro } from "@/lib/url";
import { SceltaRisorsa } from "@/components/Campi";
import { Kanban } from "@/components/Kanban";
import { Caricamento, Errore, Finestra, Input, Intestazione, Pulsante, PulsanteIcona, Scheda, Schede, Spunta, Vuoto, useRitardato, useToast } from "@/components/ui";
import { STATI_MAGAZZINO, etichetta } from "@shared/costanti";
import * as F from "@shared/formati";
import { oggiRoma } from "@shared/calcoli";
import { COLORI_MAGAZZINO, SceltaCantiere, StatoMagazzino, StoricoMovimenti, qta } from "./comuni";

interface RigaMag {
  id: number; ordineId: number; codice: string | null; descrizione: string; um: string | null; quantita: number; statoMagazzino: string;
  numero: string | null; cantiere: string | null; cliente: string | null; fornitore: string | null; consegnaPrevista: string | null; statoOrdine: string;
}

export default function Magazzino() {
  const qc = useQueryClient();
  const toast = useToast();
  const [vista, setVista] = useParametro("vista", "lavagna");
  const [testo, setTesto] = useState("");
  const q = useRitardato(testo);
  const [cantiere, setCantiere] = useState<number | null>(null);
  const [fornitore, setFornitore] = useState<number | null>(null);
  const [tutti, setTutti] = useState(false);
  const [storico, setStorico] = useState<RigaMag | null>(null);
  const [nota, setNota] = useState<{ riga: RigaMag; stato: string; testo: string } | null>(null);
  const p = { q, cantiereId: cantiere, fornitoreId: fornitore, tutti: tutti ? 1 : "" };
  const r = useQuery<RigaMag[]>({ queryKey: ["magazzino-righe", p], queryFn: () => api.get(`/api/magazzino/righe${qs(p)}`), placeholderData: (x) => x });
  const elementi = useMemo(() => (r.data ?? []).map((x) => ({ ...x, colonna: x.statoMagazzino })), [r.data]);
  const colonne = STATI_MAGAZZINO.map((s) => ({ id: s.valore, titolo: s.etichetta, colore: COLORI_MAGAZZINO[s.valore]?.punto }));
  const oggi = oggiRoma();

  const sposta = async (id: number, stato: string, testoNota?: string) => {
    const riga = r.data?.find((x) => x.id === id);
    if (!riga || riga.statoMagazzino === stato) return;
    // aggiornamento immediato della lavagna, poi conferma dal server
    qc.setQueryData<RigaMag[]>(["magazzino-righe", p], (vecchi) => vecchi?.map((x) => (x.id === id ? { ...x, statoMagazzino: stato } : x)));
    try {
      await api.post(`/api/magazzino/righe/${id}/sposta`, { stato, nota: testoNota || null });
      toast.ok(`${riga.descrizione}: ${etichetta(STATI_MAGAZZINO, stato)}`);
    } catch (e) {
      toast.errore(e);
    } finally {
      qc.invalidateQueries({ queryKey: ["magazzino-righe"] });
      qc.invalidateQueries({ queryKey: ["magazzino-movimenti"] });
      qc.invalidateQueries({ queryKey: ["ordini"] });
    }
  };

  const filtri = (
    <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input className="campo pl-9" placeholder="Articolo, codice, n. ordine…" value={testo} onChange={(e) => setTesto(e.target.value)} aria-label="Cerca" />
      </div>
      <SceltaCantiere etichetta="" valore={cantiere} onCambia={setCantiere} />
      <SceltaRisorsa risorsa="fornitori" valore={fornitore} onCambia={setFornitore} segnaposto="Tutti i fornitori" />
      {vista === "lavagna" && <Spunta etichetta="Mostra anche i consegnati da più di 60 giorni" checked={tutti} onChange={setTutti} />}
    </div>
  );

  return (
    <div>
      <Intestazione titolo="Magazzino" sottotitolo="Trascina ogni articolo nella colonna giusta: lo spostamento resta nello storico." />
      <Schede voci={[{ valore: "lavagna", etichetta: "Lavagna" }, { valore: "storico", etichetta: "Storico movimenti" }]} attiva={vista} onCambia={setVista} />
      {filtri}
      {vista === "storico" ? (
        <Scheda>
          <StoricoMovimenti filtri={{ cantiereId: cantiere, fornitoreId: fornitore }} perPagina={40} />
        </Scheda>
      ) : (
        <>
          {r.isLoading && <Caricamento />}
          {r.error && <Errore errore={r.error} />}
          {r.data && r.data.length === 0 && (
            <div className="scheda">
              <Vuoto icona={<Warehouse className="h-6 w-6" />} titolo={q || cantiere || fornitore ? "Nessun articolo trovato" : "Il magazzino è vuoto"}
                testo="Qui compaiono gli articoli degli ordini ai fornitori. Crea un ordine per vederli arrivare."
                azione={<Link href="/ordini"><Pulsante variante="secondario">Vai agli ordini</Pulsante></Link>} />
            </div>
          )}
          {!!r.data?.length && (
            <Kanban
              colonne={colonne}
              elementi={elementi}
              onSposta={(id, col) => sposta(id, col)}
              scheda={(x) => {
                const ritardo = x.statoMagazzino === "attesa" && x.consegnaPrevista && x.consegnaPrevista < oggi;
                return (
                  <div className="pr-6 text-sm">
                    <p className="font-medium leading-snug">{x.descrizione}</p>
                    <p className="text-slate-500">{qta(x.quantita)} {x.um ?? ""}{x.codice ? ` · ${x.codice}` : ""}</p>
                    <p className="mt-1 text-xs text-slate-500">
                      <Link href={`/ordini/${x.ordineId}`} className="font-medium text-brand-600 hover:underline">{x.numero}</Link>
                      {x.fornitore ? ` · ${x.fornitore}` : ""}
                    </p>
                    {(x.cantiere || x.cliente) && <p className="truncate text-xs text-slate-500">{x.cantiere ?? x.cliente}</p>}
                    <div className="mt-1 flex items-center justify-between gap-1">
                      <span className={ritardo ? "text-xs font-medium text-red-600" : "text-xs text-slate-500"}>
                        {x.consegnaPrevista ? `${ritardo ? "In ritardo: " : "Consegna "}${F.data(x.consegnaPrevista)}` : ""}
                      </span>
                      <span className="flex">
                        <PulsanteIcona etichetta="Sposta con una nota" className="h-8 w-8" onClick={() => setNota({ riga: x, stato: x.statoMagazzino, testo: "" })}>
                          <span className="text-base leading-none">⋯</span>
                        </PulsanteIcona>
                        <PulsanteIcona etichetta="Storico movimenti" className="h-8 w-8" onClick={() => setStorico(x)}><History className="h-4 w-4" /></PulsanteIcona>
                      </span>
                    </div>
                  </div>
                );
              }}
            />
          )}
        </>
      )}

      <Finestra aperta={!!storico} onChiudi={() => setStorico(null)} titolo={`Storico: ${storico?.descrizione ?? ""}`}>
        {storico && (
          <div className="space-y-3">
            <p className="text-sm">Ordine {storico.numero}{storico.fornitore ? ` · ${storico.fornitore}` : ""} · ora <StatoMagazzino stato={storico.statoMagazzino} /></p>
            <StoricoMovimenti filtri={{ rigaId: storico.id }} conRiga={false} />
          </div>
        )}
      </Finestra>

      <Finestra aperta={!!nota} onChiudi={() => setNota(null)} titolo="Sposta l'articolo"
        piedi={<><Pulsante variante="secondario" onClick={() => setNota(null)}>Annulla</Pulsante>
          <Pulsante disabled={!nota || nota.stato === nota.riga.statoMagazzino} onClick={async () => { const n = nota!; setNota(null); await sposta(n.riga.id, n.stato, n.testo); }}>Sposta</Pulsante></>}>
        {nota && (
          <div className="space-y-4">
            <p className="text-sm"><span className="font-medium">{nota.riga.descrizione}</span> · ora <StatoMagazzino stato={nota.riga.statoMagazzino} /></p>
            <div className="grid gap-2">
              {STATI_MAGAZZINO.map((s) => (
                <label key={s.valore} className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg border border-slate-200 px-3 dark:border-slate-700">
                  <input type="radio" name="stato" className="h-5 w-5" checked={nota.stato === s.valore} onChange={() => setNota({ ...nota, stato: s.valore })} />
                  <span className={`h-2.5 w-2.5 rounded-full ${COLORI_MAGAZZINO[s.valore]?.punto}`} /> {s.etichetta}
                </label>
              ))}
            </div>
            <Input etichetta="Nota (facoltativa)" placeholder="Es. scaffale B, consegnato a Mario, DDT n. 123" value={nota.testo} onChange={(e) => setNota({ ...nota, testo: e.target.value })} />
          </div>
        )}
      </Finestra>
    </div>
  );
}
