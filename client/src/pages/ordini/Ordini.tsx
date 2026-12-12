// Elenco degli ordini ai fornitori, con ricerca e filtri; creazione di un nuovo ordine.
import { useState } from "react";
import { Link, useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Plus, Search, ShoppingCart } from "lucide-react";
import { api, qs } from "@/lib/api";
import { useParametro } from "@/lib/url";
import { SceltaRisorsa } from "@/components/Campi";
import { Caricamento, Errore, Finestra, Intestazione, Pulsante, Schede, Vuoto, useRitardato, useToast } from "@/components/ui";
import { STATI_ORDINE } from "@shared/costanti";
import * as F from "@shared/formati";
import { Paginazione, SceltaCantiere, StatoOrdine } from "./comuni";

interface RigaOrdine {
  id: number; numero: string | null; stato: string; dataOrdine: string | null; consegnaPrevista: string | null;
  fornitore: string | null; cliente: string | null; cantiere: string | null; acquisto: number; nRighe: number; righeConsegnate: number;
}

export function NuovoOrdine({ aperta, onChiudi, iniziale = {} }: { aperta: boolean; onChiudi: () => void; iniziale?: { fornitoreId?: number; clienteId?: number; cantiereId?: number } }) {
  const [, vai] = useLocation();
  const toast = useToast();
  const [d, setD] = useState<{ fornitoreId: number | null; clienteId: number | null; cantiereId: number | null }>({
    fornitoreId: iniziale.fornitoreId ?? null, clienteId: iniziale.clienteId ?? null, cantiereId: iniziale.cantiereId ?? null,
  });
  const [attesa, setAttesa] = useState(false);
  const crea = async () => {
    setAttesa(true);
    try {
      const o = await api.post("/api/ordini", d);
      toast.ok(`Ordine ${o.numero} creato`);
      vai(`/ordini/${o.id}`);
    } catch (e) {
      toast.errore(e);
    } finally {
      setAttesa(false);
    }
  };
  return (
    <Finestra aperta={aperta} onChiudi={onChiudi} titolo="Nuovo ordine"
      piedi={<><Pulsante variante="secondario" onClick={onChiudi}>Annulla</Pulsante><Pulsante onClick={crea} attesa={attesa}>Crea ordine</Pulsante></>}>
      <div className="space-y-4">
        <p className="text-sm text-slate-600 dark:text-slate-300">Il numero si assegna da solo. Potrai aggiungere gli articoli subito dopo.</p>
        <SceltaRisorsa risorsa="fornitori" etichetta="Fornitore" valore={d.fornitoreId} onCambia={(id) => setD({ ...d, fornitoreId: id })} />
        <SceltaRisorsa risorsa="clienti" etichetta="Cliente (facoltativo)" valore={d.clienteId} onCambia={(id) => setD({ ...d, clienteId: id, cantiereId: id === d.clienteId ? d.cantiereId : null })} />
        <SceltaCantiere etichetta="Cantiere (facoltativo)" valore={d.cantiereId} clienteId={d.clienteId}
          onCambia={(id, r) => setD({ ...d, cantiereId: id, clienteId: r?.clienteId ?? d.clienteId })} />
        <p className="text-xs text-slate-500">Se scegli un cantiere, il costo dell'ordine comparirà da solo nella parte economica del cantiere.</p>
      </div>
    </Finestra>
  );
}

export default function Ordini() {
  const [stato, setStato] = useParametro("stato", "tutti");
  const [testo, setTesto] = useState("");
  const q = useRitardato(testo);
  const [fornitore, setFornitore] = useState<number | null>(null);
  const [cantiere, setCantiere] = useState<number | null>(null);
  const [pagina, setPagina] = useState(1);
  const [nuovo, setNuovo] = useState(false);
  const p = { q, stato: stato === "tutti" ? "" : stato, fornitoreId: fornitore, cantiereId: cantiere, pagina, perPagina: 30 };
  const r = useQuery<{ righe: RigaOrdine[]; totale: number }>({ queryKey: ["ordini", "elenco", p], queryFn: () => api.get(`/api/ordini${qs(p)}`), placeholderData: (x) => x });
  const filtri = !!(q || fornitore || cantiere || stato !== "tutti");

  return (
    <div>
      <Intestazione titolo="Ordini" sottotitolo={r.data ? `${r.data.totale} ordini` : undefined}
        azioni={<Pulsante icona={<Plus className="h-4 w-4" />} onClick={() => setNuovo(true)}>Nuovo ordine</Pulsante>} />
      <Schede voci={[{ valore: "tutti", etichetta: "Tutti" }, ...STATI_ORDINE.map((s) => ({ valore: s.valore, etichetta: s.etichetta }))]} attiva={stato} onCambia={(v) => { setStato(v); setPagina(1); }} />
      <div className="mb-3 grid gap-2 sm:grid-cols-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="campo pl-9" placeholder="Numero, articolo, fornitore, cliente…" value={testo} onChange={(e) => { setTesto(e.target.value); setPagina(1); }} aria-label="Cerca" />
        </div>
        <SceltaRisorsa risorsa="fornitori" valore={fornitore} onCambia={(id) => { setFornitore(id); setPagina(1); }} segnaposto="Tutti i fornitori" />
        <SceltaCantiere etichetta="" valore={cantiere} onCambia={(id) => { setCantiere(id); setPagina(1); }} />
      </div>

      <div className="scheda overflow-hidden">
        {r.isLoading && <Caricamento />}
        {r.error && <div className="p-4"><Errore errore={r.error} /></div>}
        {r.data?.righe.length === 0 && (
          <Vuoto icona={<ShoppingCart className="h-6 w-6" />} titolo={filtri ? "Nessun ordine trovato" : "Nessun ordine"}
            testo={filtri ? "Prova a cambiare la ricerca o i filtri." : "Crea un ordine al fornitore oppure trasforma in ordine una scelta materiali del cliente."}
            azione={!filtri ? <Pulsante icona={<Plus className="h-4 w-4" />} onClick={() => setNuovo(true)}>Nuovo ordine</Pulsante> : undefined} />
        )}
        {!!r.data?.righe.length && (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="tabella w-full">
                <thead>
                  <tr><th>Numero</th><th>Data</th><th>Fornitore</th><th>Cliente / cantiere</th><th>Consegna</th><th>Stato</th><th className="num">Righe</th><th className="num">Totale acquisto</th></tr>
                </thead>
                <tbody>
                  {r.data.righe.map((o) => (
                    <tr key={o.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                      <td><Link href={`/ordini/${o.id}`} className="font-medium text-brand-600 hover:underline">{o.numero}</Link></td>
                      <td>{F.data(o.dataOrdine)}</td>
                      <td>{o.fornitore ?? <span className="text-amber-600">Da scegliere</span>}</td>
                      <td><span className="block">{o.cliente ?? "—"}</span>{o.cantiere && <span className="block text-xs text-slate-500">{o.cantiere}</span>}</td>
                      <td>{F.data(o.consegnaPrevista) || "—"}</td>
                      <td><StatoOrdine stato={o.stato} /></td>
                      <td className="num">{o.nRighe}{o.righeConsegnate ? <span className="block text-xs text-slate-500">{o.righeConsegnate} consegnate</span> : null}</td>
                      <td className="num">{F.euro(o.acquisto)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="divide-y divide-slate-100 md:hidden dark:divide-slate-800">
              {r.data.righe.map((o) => (
                <li key={o.id}>
                  <Link href={`/ordini/${o.id}`} className="block px-4 py-3 active:bg-slate-50 dark:active:bg-slate-800">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-medium">{o.numero}</p>
                      <StatoOrdine stato={o.stato} />
                    </div>
                    <p className="text-sm">{o.fornitore ?? "Fornitore da scegliere"}</p>
                    <p className="text-sm text-slate-500">{[o.cliente, o.cantiere].filter(Boolean).join(" · ") || "Senza cliente"}</p>
                    <div className="mt-1 flex justify-between text-sm text-slate-500">
                      <span>{F.data(o.dataOrdine)}{o.consegnaPrevista ? ` · consegna ${F.data(o.consegnaPrevista)}` : ""}</span>
                      <span className="font-medium text-slate-800 dark:text-slate-100">{F.euro(o.acquisto)}</span>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      {r.data && <Paginazione pagina={pagina} totale={r.data.totale} perPagina={30} onCambia={setPagina} />}
      {nuovo && <NuovoOrdine aperta onChiudi={() => setNuovo(false)} />}
    </div>
  );
}
