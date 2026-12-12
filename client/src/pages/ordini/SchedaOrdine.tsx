// Scheda dell'ordine: dati di testata, righe (dal catalogo o libere), totali, PDF, invio al fornitore, storico magazzino.
import { useEffect, useState } from "react";
import { Link, useLocation, useParams } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, History, Library, Mail, MapPin, Plus, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import { useSessione } from "@/lib/sessione";
import { InputNumero, SceltaRisorsa } from "@/components/Campi";
import { Allegati } from "@/components/Allegati";
import { FinestraEmail, Indietro, LinkPdf } from "@/components/Comuni";
import {
  AreaTesto, Avviso, Caricamento, Errore, Finestra, Input, Intestazione, Pulsante, PulsanteIcona, Scelta, Scheda, Vuoto, cx, useConferma, useToast,
} from "@/components/ui";
import { STATI_ORDINE, UNITA_MISURA } from "@shared/costanti";
import { totaleVoce } from "@shared/calcoli";
import * as F from "@shared/formati";
import { CercaArticoli, SceltaCantiere, StatoMagazzino, StatoOrdine, StoricoMovimenti, Voce, type Articolo } from "./comuni";

interface Riga {
  id: number; ordineId: number; articoloId: number | null; codice: string | null; descrizione: string; um: string | null;
  quantita: number; prezzoAcquisto: number; prezzoCliente: number; statoMagazzino: string;
}
interface Ordine {
  id: number; numero: string; stato: string; clienteId: number | null; cantiereId: number | null; fornitoreId: number | null;
  dataOrdine: string | null; consegnaPrevista: string | null; indirizzoConsegna: string | null; note: string | null;
  righe: Riga[]; totali: { acquisto: number; cliente: number; margine: number };
  fornitore: { id: number; azienda: string; email: string | null; telefono: string | null } | null;
  cliente: string | null; cantiere: string | null; selezione: { id: number; titolo: string } | null;
}
type Testata = Pick<Ordine, "clienteId" | "cantiereId" | "fornitoreId" | "dataOrdine" | "consegnaPrevista" | "indirizzoConsegna" | "stato" | "note">;
const CAMPI_TESTATA: (keyof Testata)[] = ["clienteId", "cantiereId", "fornitoreId", "dataOrdine", "consegnaPrevista", "indirizzoConsegna", "stato", "note"];

const OPZIONI_UM = UNITA_MISURA.map((u) => ({ valore: u, etichetta: u }));

/** Una riga d'ordine modificabile: salva da sola quando si esce da un campo. */
function RigaModificabile({ r, onSalva, onElimina, onStorico, conMargini }: {
  r: Riga; onSalva: (id: number, d: Partial<Riga>) => Promise<void>; onElimina: (r: Riga) => void; onStorico: (r: Riga) => void; conMargini: boolean;
}) {
  const [v, setV] = useState(r);
  useEffect(() => setV(r), [r]);
  const salva = (campi: Partial<Riga>) => {
    const diversi = Object.fromEntries(Object.entries(campi).filter(([k, x]) => (r as any)[k] !== x));
    if (Object.keys(diversi).length) onSalva(r.id, diversi);
  };
  const umOpz = v.um && !UNITA_MISURA.includes(v.um) ? [...OPZIONI_UM, { valore: v.um, etichetta: v.um }] : OPZIONI_UM;
  return (
    <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-12">
        <div className="col-span-2 sm:col-span-6">
          <label className="text-xs text-slate-500" htmlFor={`d${r.id}`}>Articolo</label>
          <input id={`d${r.id}`} className="campo" value={v.descrizione} onChange={(e) => setV({ ...v, descrizione: e.target.value })} onBlur={() => v.descrizione.trim() && salva({ descrizione: v.descrizione.trim() })} />
        </div>
        <div className="sm:col-span-3">
          <label className="text-xs text-slate-500" htmlFor={`c${r.id}`}>Codice</label>
          <input id={`c${r.id}`} className="campo" value={v.codice ?? ""} onChange={(e) => setV({ ...v, codice: e.target.value })} onBlur={() => salva({ codice: v.codice || null })} />
        </div>
        <div className="sm:col-span-3">
          <label className="text-xs text-slate-500" htmlFor={`u${r.id}`}>Unità</label>
          <select id={`u${r.id}`} className="campo" value={v.um ?? ""} onChange={(e) => { const um = e.target.value || null; setV({ ...v, um }); salva({ um }); }}>
            <option value="">—</option>
            {umOpz.map((o) => <option key={o.valore} value={o.valore}>{o.etichetta}</option>)}
          </select>
        </div>
        <div className="sm:col-span-3">
          <label className="text-xs text-slate-500">Quantità</label>
          <InputNumero aria-label="Quantità" decimali={3} valore={v.quantita} onCambia={(x) => setV({ ...v, quantita: x ?? 0 })} onBlur={() => salva({ quantita: v.quantita })} />
        </div>
        <div className="sm:col-span-3">
          <label className="text-xs text-slate-500">Prezzo d'acquisto</label>
          <InputNumero aria-label="Prezzo d'acquisto" suffisso="€" valore={v.prezzoAcquisto} onCambia={(x) => setV({ ...v, prezzoAcquisto: x ?? 0 })} onBlur={() => salva({ prezzoAcquisto: v.prezzoAcquisto })} />
        </div>
        <div className="sm:col-span-3">
          <label className="text-xs text-slate-500">Prezzo al cliente</label>
          <InputNumero aria-label="Prezzo al cliente" suffisso="€" valore={v.prezzoCliente} onCambia={(x) => setV({ ...v, prezzoCliente: x ?? 0 })} onBlur={() => salva({ prezzoCliente: v.prezzoCliente })} />
        </div>
        <div className="flex flex-col justify-end sm:col-span-3">
          <p className="text-xs text-slate-500">Totale acquisto</p>
          <p className="min-h-[44px] py-2.5 text-right font-medium tabular-nums">{F.euro(totaleVoce(v.prezzoAcquisto, v.quantita))}</p>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <StatoMagazzino stato={r.statoMagazzino} />
          <span>Al cliente: {F.euro(totaleVoce(v.prezzoCliente, v.quantita))}</span>
          {conMargini && <span>· margine {F.euro(totaleVoce(v.prezzoCliente, v.quantita) - totaleVoce(v.prezzoAcquisto, v.quantita))}</span>}
        </div>
        <div className="flex gap-1">
          <PulsanteIcona etichetta="Storico magazzino" onClick={() => onStorico(r)}><History className="h-4 w-4" /></PulsanteIcona>
          <PulsanteIcona etichetta="Elimina riga" onClick={() => onElimina(r)}><Trash2 className="h-4 w-4 text-red-600" /></PulsanteIcona>
        </div>
      </div>
    </div>
  );
}

function NuovaRiga({ onAggiungi }: { onAggiungi: (d: Partial<Riga>) => Promise<void> }) {
  const vuota = { descrizione: "", codice: "", um: "n.", quantita: 1 as number | null, prezzoAcquisto: null as number | null, prezzoCliente: null as number | null };
  const [d, setD] = useState(vuota);
  const [attesa, setAttesa] = useState(false);
  const aggiungi = async () => {
    setAttesa(true);
    try {
      await onAggiungi({ ...d, codice: d.codice || null, quantita: d.quantita ?? 1, prezzoAcquisto: d.prezzoAcquisto ?? 0, prezzoCliente: d.prezzoCliente ?? 0 });
      setD(vuota);
    } finally {
      setAttesa(false);
    }
  };
  return (
    <div className="rounded-xl border border-dashed border-slate-300 p-3 dark:border-slate-700">
      <p className="mb-2 text-sm font-medium">Riga libera</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-12">
        <div className="col-span-2 sm:col-span-5"><Input aria-label="Descrizione" placeholder="Descrizione dell'articolo" value={d.descrizione} onChange={(e) => setD({ ...d, descrizione: e.target.value })} /></div>
        <div className="sm:col-span-2"><Input aria-label="Codice" placeholder="Codice" value={d.codice} onChange={(e) => setD({ ...d, codice: e.target.value })} /></div>
        <div className="sm:col-span-2"><Scelta aria-label="Unità" vuota={false} opzioni={OPZIONI_UM} value={d.um} onChange={(e) => setD({ ...d, um: e.target.value })} /></div>
        <div className="sm:col-span-1"><InputNumero aria-label="Quantità" placeholder="Q.tà" decimali={3} valore={d.quantita} onCambia={(x) => setD({ ...d, quantita: x })} /></div>
        <div className="sm:col-span-2"><InputNumero aria-label="Prezzo d'acquisto" placeholder="Acquisto" suffisso="€" valore={d.prezzoAcquisto} onCambia={(x) => setD({ ...d, prezzoAcquisto: x })} /></div>
        <div className="col-span-2 sm:col-span-3"><InputNumero aria-label="Prezzo al cliente" placeholder="Prezzo al cliente" suffisso="€" valore={d.prezzoCliente} onCambia={(x) => setD({ ...d, prezzoCliente: x })} /></div>
        <div className="col-span-2 sm:col-span-9 sm:flex sm:justify-end">
          <Pulsante icona={<Plus className="h-4 w-4" />} disabled={!d.descrizione.trim()} attesa={attesa} onClick={aggiungi} className="w-full sm:w-auto">Aggiungi riga</Pulsante>
        </div>
      </div>
    </div>
  );
}

export default function SchedaOrdine() {
  const { id } = useParams<{ id: string }>();
  const [, vai] = useLocation();
  const qc = useQueryClient();
  const toast = useToast();
  const conferma = useConferma();
  const { puo } = useSessione();
  const url = `/api/ordini/${id}`;
  const r = useQuery<Ordine>({ queryKey: ["ordini", "scheda", id], queryFn: () => api.get(url) });
  const [t, setT] = useState<Testata | null>(null);
  const [catalogo, setCatalogo] = useState(false);
  const [email, setEmail] = useState(false);
  const [storico, setStorico] = useState<Riga | null>(null);
  const [salvando, setSalvando] = useState(false);
  useEffect(() => {
    if (r.data) setT(Object.fromEntries(CAMPI_TESTATA.map((k) => [k, r.data[k]])) as Testata);
  }, [r.data]);

  const aggiorna = () => {
    qc.invalidateQueries({ queryKey: ["ordini"] });
    qc.invalidateQueries({ queryKey: ["magazzino-righe"] });
  };
  if (r.isLoading || (r.data && !t)) return <Caricamento />;
  if (r.error || !r.data || !t) return <div><Indietro href="/ordini" testo="Ordini" /><Errore errore={r.error ?? new Error("Ordine non trovato.")} /></div>;
  const o = r.data;
  const modificata = CAMPI_TESTATA.some((k) => (t[k] ?? null) !== (o[k] ?? null));

  const salvaTestata = async () => {
    setSalvando(true);
    try {
      await api.patch(url, t);
      toast.ok("Ordine salvato");
      aggiorna();
    } catch (e) {
      toast.errore(e);
    } finally {
      setSalvando(false);
    }
  };
  const proponiIndirizzo = async () => {
    try {
      const x = await api.get(`/api/ordini-indirizzo?clienteId=${t.clienteId ?? ""}&cantiereId=${t.cantiereId ?? ""}`);
      if (x.indirizzo) setT({ ...t, indirizzoConsegna: x.indirizzo });
      else toast.info("Nessun indirizzo trovato per il cliente o il cantiere.");
    } catch (e) {
      toast.errore(e);
    }
  };
  const salvaRiga = async (rid: number, d: Partial<Riga>) => {
    try {
      await api.patch(`${url}/righe/${rid}`, d);
      aggiorna();
    } catch (e) {
      toast.errore(e);
    }
  };
  const aggiungiRiga = async (d: Partial<Riga>) => {
    try {
      await api.post(`${url}/righe`, d);
      aggiorna();
    } catch (e) {
      toast.errore(e);
      throw e;
    }
  };
  const daCatalogo = (a: Articolo) =>
    aggiungiRiga({ articoloId: a.id, codice: a.codice, descrizione: a.descrizione, um: a.um, quantita: 1, prezzoAcquisto: a.prezzo ?? 0, prezzoCliente: a.prezzo ?? 0 })
      .then(() => toast.ok("Articolo aggiunto"));
  const eliminaRiga = async (x: Riga) => {
    if (!(await conferma({ titolo: "Eliminare la riga?", testo: `"${x.descrizione}" sarà tolta dall'ordine.`, conferma: "Elimina", pericolo: true }))) return;
    try {
      await api.del(`${url}/righe/${x.id}`);
      aggiorna();
    } catch (e) {
      toast.errore(e);
    }
  };
  const eliminaOrdine = async () => {
    if (!(await conferma({ titolo: `Eliminare l'ordine ${o.numero}?`, testo: "Finirà nel cestino e il suo costo sarà tolto dal cantiere.", conferma: "Elimina", pericolo: true }))) return;
    try {
      await api.del(url);
      toast.ok("Ordine spostato nel cestino");
      aggiorna();
      vai("/ordini");
    } catch (e) {
      toast.errore(e);
    }
  };

  return (
    <div className="space-y-4">
      <Intestazione
        indietro={<Indietro href="/ordini" testo="Ordini" />}
        titolo={<span className="flex flex-wrap items-center gap-2">Ordine {o.numero} <StatoOrdine stato={o.stato} /></span>}
        sottotitolo={[o.fornitore?.azienda ?? "Fornitore da scegliere", o.cliente, o.cantiere].filter(Boolean).join(" · ")}
        azioni={
          <>
            <LinkPdf href={`${url}/pdf`}><FileText className="h-4 w-4" /> PDF</LinkPdf>
            <Pulsante icona={<Mail className="h-4 w-4" />} onClick={() => (o.righe.length ? setEmail(true) : toast.info("Aggiungi almeno un articolo prima di inviare l'ordine."))}>Invia al fornitore</Pulsante>
            <PulsanteIcona etichetta="Elimina ordine" onClick={eliminaOrdine}><Trash2 className="h-5 w-5 text-red-600" /></PulsanteIcona>
          </>
        }
      />
      {o.selezione && (
        <Avviso>Ordine creato dalla scelta materiali <Link href={`/materiali/${o.selezione.id}`} className="font-medium underline">{o.selezione.titolo}</Link>.</Avviso>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <Scheda titolo="Dati dell'ordine" className="lg:col-span-2"
          azioni={modificata ? <Pulsante piccolo onClick={salvaTestata} attesa={salvando}>Salva modifiche</Pulsante> : undefined}>
          <div className="grid gap-4 sm:grid-cols-2">
            <SceltaRisorsa risorsa="fornitori" etichetta="Fornitore" valore={t.fornitoreId} titoloIniziale={o.fornitore?.azienda} onCambia={(x) => setT({ ...t, fornitoreId: x })} />
            <Scelta etichetta="Stato" vuota={false} opzioni={STATI_ORDINE} value={t.stato} onChange={(e) => setT({ ...t, stato: e.target.value })} />
            <SceltaRisorsa risorsa="clienti" etichetta="Cliente" valore={t.clienteId} titoloIniziale={o.cliente ?? undefined} onCambia={(x) => setT({ ...t, clienteId: x })} />
            <SceltaCantiere valore={t.cantiereId} clienteId={t.clienteId} titoloIniziale={o.cantiere ?? undefined}
              onCambia={(x, riga) => setT({ ...t, cantiereId: x, clienteId: riga?.clienteId ?? t.clienteId })} />
            <Input etichetta="Data ordine" type="date" value={t.dataOrdine ?? ""} onChange={(e) => setT({ ...t, dataOrdine: e.target.value || null })} />
            <Input etichetta="Consegna prevista" type="date" value={t.consegnaPrevista ?? ""} onChange={(e) => setT({ ...t, consegnaPrevista: e.target.value || null })} />
            <div className="sm:col-span-2">
              <Input etichetta="Indirizzo di consegna" value={t.indirizzoConsegna ?? ""} onChange={(e) => setT({ ...t, indirizzoConsegna: e.target.value })} />
              <button type="button" className="mt-1 inline-flex min-h-[36px] items-center gap-1 text-sm text-brand-600 hover:underline" onClick={proponiIndirizzo}>
                <MapPin className="h-4 w-4" /> Usa l'indirizzo del cantiere o del cliente
              </button>
            </div>
            <div className="sm:col-span-2"><AreaTesto etichetta="Note per il fornitore" rows={3} value={t.note ?? ""} onChange={(e) => setT({ ...t, note: e.target.value })} /></div>
          </div>
          {modificata && <div className="mt-4 flex justify-end"><Pulsante onClick={salvaTestata} attesa={salvando}>Salva modifiche</Pulsante></div>}
        </Scheda>

        <Scheda titolo="Totali">
          <Voce etichetta="Articoli">{o.righe.length}</Voce>
          <Voce etichetta="Totale acquisto (al fornitore)" forte>{F.euro(o.totali.acquisto)}</Voce>
          <Voce etichetta="Totale prezzi al cliente">{F.euro(o.totali.cliente)}</Voce>
          {puo("margini") && <Voce etichetta="Margine sui materiali">{F.euro(o.totali.margine)}</Voce>}
          <p className="mt-3 text-xs text-slate-500">
            Il PDF per il fornitore riporta solo i prezzi d'acquisto, mai quelli al cliente.
            {o.cantiereId ? " Il totale d'acquisto è registrato come costo previsto «Ordini materiali» del cantiere." : " Collega un cantiere per riportare il costo nella sua parte economica."}
          </p>
          {o.cantiereId && puo("cantieri") && <Link href={`/cantieri/${o.cantiereId}`} className="mt-2 inline-block text-sm font-medium text-brand-600 hover:underline">Apri il cantiere</Link>}
        </Scheda>
      </div>

      <Scheda titolo={`Articoli (${o.righe.length})`}
        azioni={<Pulsante piccolo variante="secondario" icona={<Library className="h-4 w-4" />} onClick={() => setCatalogo(true)}>Aggiungi dal catalogo</Pulsante>}>
        <div className="space-y-3">
          {o.righe.length === 0 && <Vuoto titolo="Nessun articolo" testo="Aggiungi gli articoli dal catalogo del fornitore oppure scrivi una riga libera qui sotto." />}
          {o.righe.map((x) => (
            <RigaModificabile key={x.id} r={x} onSalva={salvaRiga} onElimina={eliminaRiga} onStorico={setStorico} conMargini={puo("margini")} />
          ))}
          <NuovaRiga onAggiungi={aggiungiRiga} />
        </div>
      </Scheda>

      <div className="grid gap-4 lg:grid-cols-2">
        <Scheda titolo="Documenti dell'ordine">
          <p className="mb-2 text-xs text-slate-500">Conferme d'ordine, bolle di consegna (DDT), fatture del fornitore. Puoi allegarli anche all'email.</p>
          <Allegati tipoEntita="ordini" idEntita={o.id} titolo="" />
        </Scheda>
        <Scheda titolo="Movimenti di magazzino">
          <StoricoMovimenti filtri={{ ordineId: o.id }} perPagina={10} />
        </Scheda>
      </div>

      {catalogo && (
        <CercaArticoli aperta onChiudi={() => setCatalogo(false)} onScegli={daCatalogo} fornitoreId={o.fornitoreId}
          titolo={`Aggiungi articoli all'ordine ${o.numero}`} />
      )}
      <FinestraEmail aperta={email} onChiudi={() => setEmail(false)} titolo={`Invia l'ordine ${o.numero} al fornitore`} tipoTesto="ordine"
        destinatario={o.fornitore?.email} valori={{ numero: o.numero, fornitore: o.fornitore?.azienda }}
        nota={<p className="text-sm text-slate-600 dark:text-slate-300">Il PDF dell'ordine viene allegato da solo. {o.stato === "bozza" && "Dopo l'invio l'ordine passa a «Inviato»."}</p>}
        onInvia={async (d) => { await api.post(`${url}/email`, d); aggiorna(); }} />
      <Finestra aperta={!!storico} onChiudi={() => setStorico(null)} titolo={`Storico: ${storico?.descrizione ?? ""}`}>
        {storico && (
          <div className={cx("space-y-3")}>
            <p className="text-sm">Ora: <StatoMagazzino stato={storico.statoMagazzino} /></p>
            <StoricoMovimenti filtri={{ rigaId: storico.id }} conRiga={false} />
            <p className="text-xs text-slate-500">Gli spostamenti si fanno dalla pagina <Link href="/magazzino" className="text-brand-600 hover:underline">Magazzino</Link>.</p>
          </div>
        )}
      </Finestra>
    </div>
  );
}
