// Configuratore materiali del cliente: scelta per gruppi dagli articoli dei cataloghi (con foto) o voci libere,
// quantità, ambiente e note; PDF da far firmare; trasformazione in ordini (uno per fornitore).
import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useParams } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, FileText, Library, PackagePlus, PenLine, ShoppingCart, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import { InputNumero, SceltaRisorsa, useElenchi } from "@/components/Campi";
import { Indietro, LinkPdf } from "@/components/Comuni";
import {
  AreaTesto, Avviso, Caricamento, Errore, Finestra, Input, Intestazione, Pulsante, PulsanteIcona, Scelta, Scheda, Schede, Vuoto, useConferma, useToast,
} from "@/components/ui";
import { useParametro } from "@/lib/url";
import { GRUPPI_MATERIALI, STANZE_PREDEFINITE, UNITA_MISURA, etichetta } from "@shared/costanti";
import { totaleVoce } from "@shared/calcoli";
import * as F from "@shared/formati";
import { CercaArticoli, Foto, SceltaCantiere, StatoOrdine, type Articolo } from "./comuni";

interface RigaSel {
  id: number; gruppo: string | null; articoloId: number | null; codice: string | null; descrizione: string; um: string | null;
  quantita: number | null; prezzo: number | null; ambiente: string | null; note: string | null;
  foto: string | null; catalogo: string | null; fornitoreId: number | null; fornitore: string | null; prezzoListino: number | null;
}
interface Selezione {
  id: number; titolo: string; note: string | null; clienteId: number; cantiereId: number | null; cliente: string | null; cantiere: string | null;
  righe: RigaSel[]; totale: number; ordini: { id: number; numero: string; fornitore: string | null; stato: string }[];
}

const OPZIONI_UM = UNITA_MISURA.map((u) => ({ valore: u, etichetta: u }));

function RigaScelta({ r, onSalva, onElimina, idLista }: { r: RigaSel; onSalva: (id: number, d: Partial<RigaSel>) => void; onElimina: (r: RigaSel) => void; idLista: string }) {
  const [v, setV] = useState(r);
  useEffect(() => setV(r), [r]);
  const salva = (d: Partial<RigaSel>) => {
    const diversi = Object.fromEntries(Object.entries(d).filter(([k, x]) => ((r as any)[k] ?? null) !== (x ?? null)));
    if (Object.keys(diversi).length) onSalva(r.id, diversi);
  };
  const umOpz = v.um && !UNITA_MISURA.includes(v.um) ? [...OPZIONI_UM, { valore: v.um, etichetta: v.um }] : OPZIONI_UM;
  return (
    <li className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
      <div className="flex gap-3">
        <Foto src={r.foto} alt={r.descrizione} grande />
        <div className="min-w-0 flex-1 space-y-2">
          <input className="campo font-medium" aria-label="Descrizione" value={v.descrizione} onChange={(e) => setV({ ...v, descrizione: e.target.value })}
            onBlur={() => v.descrizione.trim() && salva({ descrizione: v.descrizione.trim() })} />
          <p className="text-xs text-slate-500">
            {[r.codice && `Cod. ${r.codice}`, r.catalogo, r.fornitore].filter(Boolean).join(" · ") || "Voce libera"}
            {r.prezzoListino !== null && ` · listino ${F.euro(r.prezzoListino)}`}
          </p>
        </div>
        <PulsanteIcona etichetta="Togli dalla scelta" onClick={() => onElimina(r)}><Trash2 className="h-4 w-4 text-red-600" /></PulsanteIcona>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-6">
        <div>
          <label className="text-xs text-slate-500">Quantità</label>
          <InputNumero aria-label="Quantità" decimali={3} valore={v.quantita} onCambia={(x) => setV({ ...v, quantita: x })} onBlur={() => salva({ quantita: v.quantita ?? 1 })} />
        </div>
        <div>
          <label className="text-xs text-slate-500" htmlFor={`um${r.id}`}>Unità</label>
          <select id={`um${r.id}`} className="campo" value={v.um ?? ""} onChange={(e) => { const um = e.target.value || null; setV({ ...v, um }); salva({ um }); }}>
            <option value="">—</option>
            {umOpz.map((o) => <option key={o.valore} value={o.valore}>{o.etichetta}</option>)}
          </select>
        </div>
        <div className="col-span-2">
          <label className="text-xs text-slate-500" htmlFor={`amb${r.id}`}>Ambiente</label>
          <input id={`amb${r.id}`} className="campo" list={idLista} placeholder="Es. Bagno 1" value={v.ambiente ?? ""} onChange={(e) => setV({ ...v, ambiente: e.target.value })} onBlur={() => salva({ ambiente: v.ambiente?.trim() || null })} />
        </div>
        <div>
          <label className="text-xs text-slate-500">Prezzo al cliente</label>
          <InputNumero aria-label="Prezzo al cliente" suffisso="€" valore={v.prezzo} onCambia={(x) => setV({ ...v, prezzo: x })} onBlur={() => salva({ prezzo: v.prezzo })} />
        </div>
        <div>
          <label className="text-xs text-slate-500" htmlFor={`gr${r.id}`}>Gruppo</label>
          <select id={`gr${r.id}`} className="campo" value={v.gruppo ?? "altro"} onChange={(e) => { setV({ ...v, gruppo: e.target.value }); salva({ gruppo: e.target.value }); }}>
            {GRUPPI_MATERIALI.map((g) => <option key={g.valore} value={g.valore}>{g.etichetta}</option>)}
          </select>
        </div>
        <div className="col-span-2 sm:col-span-6">
          <label className="text-xs text-slate-500" htmlFor={`no${r.id}`}>Note (colore, finitura, posa…)</label>
          <input id={`no${r.id}`} className="campo" value={v.note ?? ""} onChange={(e) => setV({ ...v, note: e.target.value })} onBlur={() => salva({ note: v.note?.trim() || null })} />
        </div>
      </div>
      {v.prezzo ? <p className="mt-1 text-right text-sm tabular-nums text-slate-600 dark:text-slate-300">Totale {F.euro(totaleVoce(v.prezzo, v.quantita ?? 1))}</p> : null}
    </li>
  );
}

function VoceLibera({ gruppo, onChiudi, onAggiungi, idLista }: { gruppo: string; onChiudi: () => void; onAggiungi: (d: Partial<RigaSel>) => Promise<void>; idLista: string }) {
  const [d, setD] = useState<Partial<RigaSel>>({ gruppo, descrizione: "", um: "n.", quantita: 1, prezzo: null, ambiente: "", note: "" });
  const [attesa, setAttesa] = useState(false);
  const aggiungi = async () => {
    setAttesa(true);
    try {
      await onAggiungi({ ...d, ambiente: d.ambiente || null, note: d.note || null });
      onChiudi();
    } catch {
      /* errore già mostrato */
    } finally {
      setAttesa(false);
    }
  };
  return (
    <Finestra aperta onChiudi={onChiudi} titolo="Voce libera"
      piedi={<><Pulsante variante="secondario" onClick={onChiudi}>Annulla</Pulsante><Pulsante onClick={aggiungi} attesa={attesa} disabled={!d.descrizione?.trim()}>Aggiungi</Pulsante></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2"><Input etichetta="Descrizione *" placeholder="Es. Specchio contenitore 80x70 con luce" value={d.descrizione ?? ""} onChange={(e) => setD({ ...d, descrizione: e.target.value })} /></div>
        <Scelta etichetta="Gruppo" vuota={false} opzioni={GRUPPI_MATERIALI} value={d.gruppo ?? "altro"} onChange={(e) => setD({ ...d, gruppo: e.target.value })} />
        <Scelta etichetta="Unità di misura" vuota={false} opzioni={OPZIONI_UM} value={d.um ?? "n."} onChange={(e) => setD({ ...d, um: e.target.value })} />
        <div><label className="mb-1 block text-sm font-medium">Quantità</label><InputNumero decimali={3} valore={d.quantita} onCambia={(x) => setD({ ...d, quantita: x })} /></div>
        <div><label className="mb-1 block text-sm font-medium">Prezzo al cliente</label><InputNumero suffisso="€" valore={d.prezzo} onCambia={(x) => setD({ ...d, prezzo: x })} /></div>
        <Input etichetta="Ambiente" list={idLista} value={d.ambiente ?? ""} onChange={(e) => setD({ ...d, ambiente: e.target.value })} />
        <Input etichetta="Note" value={d.note ?? ""} onChange={(e) => setD({ ...d, note: e.target.value })} />
      </div>
    </Finestra>
  );
}

function Trasforma({ s, onChiudi, onFatto }: { s: Selezione; onChiudi: () => void; onFatto: () => void }) {
  const toast = useToast();
  const [fornitoreLibere, setFornitoreLibere] = useState<number | null>(null);
  const [attesa, setAttesa] = useState(false);
  const [creati, setCreati] = useState<{ id: number; numero: string }[] | null>(null);
  const gruppi = useMemo(() => {
    const m = new Map<string, { nome: string; righe: number }>();
    for (const r of s.righe) {
      const k = r.fornitoreId ? String(r.fornitoreId) : "libere";
      const g = m.get(k) ?? { nome: r.fornitore ?? "", righe: 0 };
      g.righe++;
      m.set(k, g);
    }
    return m;
  }, [s.righe]);
  const libere = gruppi.get("libere")?.righe ?? 0;
  const conferma = async () => {
    setAttesa(true);
    try {
      const r = await api.post(`/api/selezioni/${s.id}/ordina`, { fornitoreLibere });
      setCreati(r.ordini);
      toast.ok(r.ordini.length === 1 ? "Creato 1 ordine" : `Creati ${r.ordini.length} ordini`);
      onFatto();
    } catch (e) {
      toast.errore(e);
    } finally {
      setAttesa(false);
    }
  };
  return (
    <Finestra aperta onChiudi={onChiudi} titolo="Trasforma in ordine"
      piedi={creati ? <Pulsante onClick={onChiudi}>Chiudi</Pulsante> : <><Pulsante variante="secondario" onClick={onChiudi}>Annulla</Pulsante><Pulsante icona={<ShoppingCart className="h-4 w-4" />} onClick={conferma} attesa={attesa}>Crea gli ordini</Pulsante></>}>
      {creati ? (
        <div className="space-y-3">
          <p className="text-sm">Ordini creati in bozza. Aprili per controllare prezzi e date, poi inviali ai fornitori.</p>
          <ul className="space-y-2">
            {creati.map((o) => <li key={o.id}><Link href={`/ordini/${o.id}`} className="font-medium text-brand-600 hover:underline">Ordine {o.numero}</Link></li>)}
          </ul>
        </div>
      ) : (
        <div className="space-y-4">
          {s.ordini.length > 0 && (
            <Avviso tipo="attenzione">Da questa scelta sono già stati creati {s.ordini.length === 1 ? "1 ordine" : `${s.ordini.length} ordini`} ({s.ordini.map((o) => o.numero).join(", ")}). Continuando ne crei di nuovi.</Avviso>
          )}
          <p className="text-sm text-slate-600 dark:text-slate-300">Verrà creato un ordine per ogni fornitore, con i prezzi di listino come prezzi d'acquisto e i prezzi della scelta come prezzi al cliente{s.cantiereId ? "; il costo andrà nella parte economica del cantiere" : ""}.</p>
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
            {[...gruppi.entries()].map(([k, g]) => (
              <li key={k} className="flex items-center justify-between px-3 py-2 text-sm">
                <span>{k === "libere" ? "Voci libere e articoli senza fornitore" : g.nome}</span>
                <span className="text-slate-500">{g.righe === 1 ? "1 articolo" : `${g.righe} articoli`}</span>
              </li>
            ))}
          </ul>
          {libere > 0 && (
            <SceltaRisorsa risorsa="fornitori" etichetta="Fornitore per le voci libere (facoltativo)" valore={fornitoreLibere} onCambia={setFornitoreLibere}
              segnaposto="Lascia vuoto: lo sceglierai nell'ordine" />
          )}
        </div>
      )}
    </Finestra>
  );
}

export default function SchedaMateriali() {
  const { id } = useParams<{ id: string }>();
  const [, vai] = useLocation();
  const qc = useQueryClient();
  const toast = useToast();
  const conferma = useConferma();
  const elenchi = useElenchi();
  const url = `/api/selezioni/${id}`;
  const r = useQuery<Selezione>({ queryKey: ["selezioni", "scheda", id], queryFn: () => api.get(url) });
  const [gruppo, setGruppo] = useParametro("gruppo", "tutti");
  const [catalogo, setCatalogo] = useState(false);
  const [libera, setLibera] = useState(false);
  const [trasforma, setTrasforma] = useState(false);
  const [testata, setTestata] = useState<{ titolo: string; clienteId: number; cantiereId: number | null; note: string | null } | null>(null);
  const [salvando, setSalvando] = useState(false);
  useEffect(() => {
    if (r.data) setTestata({ titolo: r.data.titolo, clienteId: r.data.clienteId, cantiereId: r.data.cantiereId, note: r.data.note });
  }, [r.data]);
  const idLista = `ambienti-${id}`;
  const ambienti = [...new Set([...(elenchi.data?.stanze ?? []).map((x) => x.etichetta), ...STANZE_PREDEFINITE, ...(r.data?.righe.map((x) => x.ambiente).filter(Boolean) as string[] ?? [])])];

  const aggiorna = () => qc.invalidateQueries({ queryKey: ["selezioni"] });
  if (r.isLoading || (r.data && !testata)) return <Caricamento />;
  if (r.error || !r.data || !testata) return <div><Indietro href="/materiali" testo="Scelta materiali" /><Errore errore={r.error ?? new Error("Scelta non trovata.")} /></div>;
  const s = r.data;
  const modificata = testata.titolo !== s.titolo || testata.clienteId !== s.clienteId || (testata.cantiereId ?? null) !== (s.cantiereId ?? null) || (testata.note ?? "") !== (s.note ?? "");
  const gruppoNuovo = gruppo === "tutti" ? "altro" : gruppo;
  const visibili = gruppo === "tutti" ? s.righe : s.righe.filter((x) => (x.gruppo ?? "altro") === gruppo);
  const conteggio = (g: string) => s.righe.filter((x) => (x.gruppo ?? "altro") === g).length;

  const salvaTestata = async () => {
    setSalvando(true);
    try {
      await api.patch(url, { ...testata, titolo: testata.titolo.trim() || s.titolo });
      toast.ok("Salvato");
      aggiorna();
    } catch (e) {
      toast.errore(e);
    } finally {
      setSalvando(false);
    }
  };
  const aggiungi = async (d: Partial<RigaSel>) => {
    try {
      await api.post(`${url}/righe`, d);
      aggiorna();
    } catch (e) {
      toast.errore(e);
      throw e;
    }
  };
  const daCatalogo = (a: Articolo) =>
    aggiungi({ gruppo: gruppo !== "tutti" ? gruppo : a.gruppo ?? "altro", articoloId: a.id, codice: a.codice, descrizione: a.descrizione, um: a.um, quantita: 1, prezzo: a.prezzo })
      .then(() => toast.ok("Aggiunto alla scelta"));
  const salvaRiga = async (rid: number, d: Partial<RigaSel>) => {
    try {
      await api.patch(`${url}/righe/${rid}`, d);
      aggiorna();
    } catch (e) {
      toast.errore(e);
    }
  };
  const eliminaRiga = async (x: RigaSel) => {
    if (!(await conferma({ titolo: "Togliere il materiale?", testo: `"${x.descrizione}" sarà tolto dalla scelta.`, conferma: "Togli", pericolo: true }))) return;
    try {
      await api.del(`${url}/righe/${x.id}`);
      aggiorna();
    } catch (e) {
      toast.errore(e);
    }
  };
  const duplica = async () => {
    try {
      const n = await api.post(`${url}/duplica`);
      toast.ok("Copia creata");
      aggiorna();
      vai(`/materiali/${n.id}`);
    } catch (e) {
      toast.errore(e);
    }
  };
  const elimina = async () => {
    if (!(await conferma({ titolo: "Eliminare la scelta materiali?", testo: "Finirà nel cestino. Gli ordini già creati restano.", conferma: "Elimina", pericolo: true }))) return;
    try {
      await api.del(url);
      aggiorna();
      vai("/materiali");
    } catch (e) {
      toast.errore(e);
    }
  };

  return (
    <div className="space-y-4">
      <datalist id={idLista}>{ambienti.map((a) => <option key={a} value={a} />)}</datalist>
      <Intestazione
        indietro={<Indietro href="/materiali" testo="Scelta materiali" />}
        titolo={s.titolo}
        sottotitolo={[s.cliente, s.cantiere].filter(Boolean).join(" · ")}
        azioni={
          <>
            <LinkPdf href={`${url}/pdf`}><FileText className="h-4 w-4" /> PDF da firmare</LinkPdf>
            <LinkPdf href={`${url}/pdf?prezzi=1`}><FileText className="h-4 w-4" /> PDF con prezzi</LinkPdf>
            <Pulsante icona={<ShoppingCart className="h-4 w-4" />} disabled={!s.righe.length} onClick={() => setTrasforma(true)}>Trasforma in ordine</Pulsante>
            <PulsanteIcona etichetta="Duplica" onClick={duplica}><Copy className="h-5 w-5" /></PulsanteIcona>
            <PulsanteIcona etichetta="Elimina scelta" onClick={elimina}><Trash2 className="h-5 w-5 text-red-600" /></PulsanteIcona>
          </>
        }
      />

      {s.ordini.length > 0 && (
        <Scheda titolo="Ordini creati da questa scelta">
          <ul className="flex flex-wrap gap-2">
            {s.ordini.map((o) => (
              <li key={o.id}>
                <Link href={`/ordini/${o.id}`} className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-200 px-3 text-sm hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800">
                  <span className="font-medium">{o.numero}</span> {o.fornitore ?? "senza fornitore"} <StatoOrdine stato={o.stato} />
                </Link>
              </li>
            ))}
          </ul>
        </Scheda>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-2">
          <Schede
            voci={[{ valore: "tutti", etichetta: "Tutti", conteggio: s.righe.length }, ...GRUPPI_MATERIALI.map((g) => ({ valore: g.valore, etichetta: g.etichetta, conteggio: conteggio(g.valore) }))]}
            attiva={gruppo} onCambia={setGruppo} />
          <div className="flex flex-wrap gap-2">
            <Pulsante icona={<Library className="h-4 w-4" />} onClick={() => setCatalogo(true)}>Scegli dal catalogo</Pulsante>
            <Pulsante variante="secondario" icona={<PenLine className="h-4 w-4" />} onClick={() => setLibera(true)}>Voce libera</Pulsante>
          </div>
          {visibili.length === 0 ? (
            <div className="scheda">
              <Vuoto icona={<PackagePlus className="h-6 w-6" />}
                titolo={gruppo === "tutti" ? "Nessun materiale scelto" : `Nessun materiale in ${etichetta(GRUPPI_MATERIALI, gruppo).toLowerCase()}`}
                testo="Cerca gli articoli nei cataloghi (con le foto) oppure scrivi una voce libera." />
            </div>
          ) : gruppo === "tutti" ? (
            GRUPPI_MATERIALI.filter((g) => conteggio(g.valore)).map((g) => (
              <section key={g.valore}>
                <h2 className="mb-2 mt-2 text-sm font-semibold uppercase tracking-wide text-slate-500">{g.etichetta}</h2>
                <ul className="space-y-2">
                  {s.righe.filter((x) => (x.gruppo ?? "altro") === g.valore).map((x) => <RigaScelta key={x.id} r={x} onSalva={salvaRiga} onElimina={eliminaRiga} idLista={idLista} />)}
                </ul>
              </section>
            ))
          ) : (
            <ul className="space-y-2">
              {visibili.map((x) => <RigaScelta key={x.id} r={x} onSalva={salvaRiga} onElimina={eliminaRiga} idLista={idLista} />)}
            </ul>
          )}
        </div>

        <div className="space-y-4">
          <Scheda titolo="Dati della scelta">
            <div className="space-y-3">
              <Input etichetta="Titolo" value={testata.titolo} onChange={(e) => setTestata({ ...testata, titolo: e.target.value })} />
              <SceltaRisorsa risorsa="clienti" etichetta="Cliente" obbligatorio valore={testata.clienteId} titoloIniziale={s.cliente ?? undefined}
                onCambia={(x) => x && setTestata({ ...testata, clienteId: x })} />
              <SceltaCantiere valore={testata.cantiereId} clienteId={testata.clienteId} titoloIniziale={s.cantiere ?? undefined} onCambia={(x) => setTestata({ ...testata, cantiereId: x })} />
              <AreaTesto etichetta="Note (compaiono nel PDF)" rows={3} value={testata.note ?? ""} onChange={(e) => setTestata({ ...testata, note: e.target.value })} />
              {modificata && <Pulsante onClick={salvaTestata} attesa={salvando} className="w-full">Salva</Pulsante>}
            </div>
          </Scheda>
          <Scheda titolo="Riepilogo">
            {GRUPPI_MATERIALI.filter((g) => conteggio(g.valore)).map((g) => (
              <div key={g.valore} className="flex justify-between py-1 text-sm"><span>{g.etichetta}</span><span className="text-slate-500">{conteggio(g.valore)}</span></div>
            ))}
            {!s.righe.length && <p className="text-sm text-slate-500">Ancora nessun materiale.</p>}
            {s.totale > 0 && <div className="mt-2 flex justify-between border-t border-slate-100 pt-2 font-semibold dark:border-slate-800"><span>Totale al cliente</span><span className="tabular-nums">{F.euro(s.totale)}</span></div>}
            <p className="mt-3 text-xs text-slate-500">Stampa il PDF e fallo firmare al cliente: puoi scegliere se mostrare o no i prezzi.</p>
          </Scheda>
        </div>
      </div>

      {catalogo && <CercaArticoli aperta onChiudi={() => setCatalogo(false)} onScegli={daCatalogo} gruppo={gruppo === "tutti" ? undefined : gruppo} titolo={`Aggiungi a «${s.titolo}»`} />}
      {libera && <VoceLibera gruppo={gruppoNuovo} onChiudi={() => setLibera(false)} onAggiungi={aggiungi} idLista={idLista} />}
      {trasforma && <Trasforma s={s} onChiudi={() => setTrasforma(false)} onFatto={() => { aggiorna(); qc.invalidateQueries({ queryKey: ["ordini"] }); }} />}
    </div>
  );
}
