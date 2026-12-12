import { useState } from "react";
import { Link } from "wouter";
import { Pencil, Plus, Receipt, Trash2 } from "lucide-react";
import { api, useDato } from "@/lib/api";
import { ModuloRisorsa, valoriPredefiniti } from "@/components/Campi";
import { Caricamento, Errore, Etichetta, Finestra, Pulsante, PulsanteIcona, Scelta, Scheda, Vuoto, useConferma, useToast } from "@/components/ui";
import { FREQUENZE_OPZIONI, TIPI_COSTO, etichetta } from "@shared/costanti";
import { equivalenteMensile } from "@shared/calcoli";
import { data as fData, euro, perc } from "@shared/formati";
import { Cifra, TabellaScorrevole, useAggiornaCassa } from "./comuni";

function CostiFissi() {
  const q = useDato<any>("/api/cassa/costi-fissi", ["cassa", "costi-fissi"]);
  const toast = useToast();
  const conferma = useConferma();
  const aggiorna = useAggiornaCassa();
  const [modulo, setModulo] = useState<Record<string, any> | null>(null);
  const [attesa, setAttesa] = useState(false);

  const salva = async () => {
    if (!modulo) return;
    setAttesa(true);
    try {
      const { id, nome, categoria, tipo, importo, iva, frequenza, dataInizio, dataFine, note } = modulo;
      const dati = { nome, categoria, tipo, importo, iva, frequenza, dataInizio, dataFine, note };
      if (id) await api.patch(`/api/costi_fissi/${id}`, dati);
      else await api.post("/api/costi_fissi", dati);
      toast.ok("Costo fisso salvato");
      setModulo(null);
      aggiorna();
    } catch (e) {
      toast.errore(e);
    } finally {
      setAttesa(false);
    }
  };
  const elimina = async (r: any) => {
    if (!(await conferma({ titolo: `Eliminare "${r.nome}"?`, testo: "Non verrà più conteggiato nelle uscite previste e nella proiezione. Potrai ripristinarlo dal cestino.", conferma: "Elimina", pericolo: true }))) return;
    try {
      await api.del(`/api/costi_fissi/${r.id}`);
      toast.ok("Costo fisso eliminato");
      aggiorna();
    } catch (e) {
      toast.errore(e);
    }
  };

  if (q.isLoading) return <Caricamento />;
  if (q.error) return <Errore errore={q.error} />;
  const righe: any[] = q.data.righe;
  const anteprima = modulo?.importo ? equivalenteMensile(modulo.importo, modulo.frequenza ?? "mensile") : null;

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Cifra titolo="Costi fissi al mese" valore={euro(q.data.totali.mensile)} colore="rosso" nota={`${euro(q.data.totali.mensileIvato)} IVA compresa`} />
        <Cifra titolo="Costi fissi all'anno" valore={euro(q.data.totali.annuale)} colore="rosso" nota={`${euro(q.data.totali.annualeIvato)} IVA compresa`} />
        <div className="scheda p-4 text-sm">
          <p className="mb-1 text-slate-500">Per categoria (al mese)</p>
          {Object.entries(q.data.perCategoria as Record<string, number>).length === 0 ? <p className="text-slate-500">—</p> :
            Object.entries(q.data.perCategoria as Record<string, number>).sort((a, b) => b[1] - a[1]).map(([k, v]) => (
              <div key={k} className="flex justify-between gap-2"><span className="truncate">{k}</span><span className="tabular-nums">{euro(v)}</span></div>
            ))}
        </div>
      </div>
      <Scheda titolo="Costi aziendali fissi" corpo={false} azioni={<Pulsante piccolo icona={<Plus className="h-4 w-4" />} onClick={() => setModulo(valoriPredefiniti("costi_fissi"))}>Nuovo costo fisso</Pulsante>}>
        {!righe.length ? (
          <Vuoto icona={<Receipt className="h-6 w-6" />} titolo="Nessun costo fisso" testo="Affitto, assicurazioni, leasing, commercialista, utenze, software: inseriscili qui per vederli nelle uscite previste e nella proiezione."
            azione={<Pulsante icona={<Plus className="h-4 w-4" />} onClick={() => setModulo(valoriPredefiniti("costi_fissi"))}>Nuovo costo fisso</Pulsante>} />
        ) : (
          <>
            <ul className="divide-y divide-slate-100 dark:divide-slate-800 md:hidden">
              {righe.map((r) => (
                <li key={r.id} className="flex items-start gap-2 px-4 py-3">
                  <button className="min-w-0 flex-1 text-left" onClick={() => setModulo({ ...r })}>
                    <div className="flex justify-between gap-2"><span className="font-medium">{r.nome}</span><span className="tabular-nums">{euro(r.importo)}</span></div>
                    <p className="text-xs text-slate-500">{etichetta(FREQUENZE_OPZIONI, r.frequenza)} · {euro(r.equivalenteMensile)}/mese{r.categoria ? ` · ${r.categoria}` : ""}</p>
                    <p className="text-xs text-slate-500">{r.prossima ? `Prossimo pagamento ${fData(r.prossima)}` : "Nessun pagamento futuro"}</p>
                    {!r.attivo && <Etichetta className="mt-1">Non attivo oggi</Etichetta>}
                  </button>
                  <PulsanteIcona etichetta="Elimina" onClick={() => elimina(r)} className="text-red-600"><Trash2 className="h-4 w-4" /></PulsanteIcona>
                </li>
              ))}
            </ul>
            <div className="hidden overflow-x-auto md:block">
              <table className="tabella w-full">
                <thead><tr><th>Nome</th><th>Categoria</th><th>Tipo</th><th className="num">Importo</th><th className="num">IVA</th><th>Frequenza</th><th className="num">Al mese</th><th>Periodo</th><th>Prossimo</th><th></th></tr></thead>
                <tbody>
                  {righe.map((r) => (
                    <tr key={r.id} className={r.attivo ? "" : "opacity-60"}>
                      <td className="font-medium">{r.nome}{!r.attivo && <Etichetta className="ml-2">Non attivo</Etichetta>}</td>
                      <td>{r.categoria ?? "—"}</td>
                      <td>{r.tipo ?? "—"}</td>
                      <td className="num">{euro(r.importo)}</td>
                      <td className="num">{r.iva ? perc(r.iva) : "—"}</td>
                      <td>{etichetta(FREQUENZE_OPZIONI, r.frequenza)}</td>
                      <td className="num font-semibold">{euro(r.equivalenteMensile)}</td>
                      <td className="whitespace-nowrap text-xs">{r.dataInizio ? fData(r.dataInizio) : "—"} → {r.dataFine ? fData(r.dataFine) : "senza fine"}</td>
                      <td className="whitespace-nowrap">{r.prossima ? fData(r.prossima) : "—"}</td>
                      <td className="whitespace-nowrap text-right">
                        <PulsanteIcona etichetta="Modifica" onClick={() => setModulo({ ...r })}><Pencil className="h-4 w-4" /></PulsanteIcona>
                        <PulsanteIcona etichetta="Elimina" onClick={() => elimina(r)} className="text-red-600"><Trash2 className="h-4 w-4" /></PulsanteIcona>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Scheda>
      <Finestra aperta={!!modulo} onChiudi={() => setModulo(null)} titolo={modulo?.id ? "Modifica costo fisso" : "Nuovo costo fisso"} larga
        piedi={<><Pulsante variante="secondario" onClick={() => setModulo(null)}>Annulla</Pulsante><Pulsante onClick={salva} attesa={attesa} disabled={!modulo?.nome || modulo?.importo === null || modulo?.importo === undefined}>Salva</Pulsante></>}>
        {modulo && (
          <div className="space-y-3">
            <ModuloRisorsa nome="costi_fissi" valori={modulo} onCambia={setModulo} />
            {anteprima !== null && <p className="text-sm text-slate-600 dark:text-slate-300">Equivalente mensile: <strong>{euro(anteprima)}</strong> (IVA esclusa)</p>}
          </div>
        )}
      </Finestra>
    </div>
  );
}

function CostiVariabili() {
  const annoCorrente = new Date().getFullYear();
  const [anno, setAnno] = useState("");
  const q = useDato<any>(`/api/cassa/costi-variabili${anno ? `?anno=${anno}` : ""}`, ["cassa", "costi-variabili", anno]);
  const anni = Array.from({ length: 6 }, (_, i) => String(annoCorrente + 1 - i)).map((a) => ({ valore: a, etichetta: a }));
  return (
    <Scheda titolo="Costi variabili dai cantieri" azioni={<Scelta vuota="Tutti gli anni" opzioni={anni} value={anno} onChange={(e) => setAnno(e.target.value)} aria-label="Anno" />}>
      {q.isLoading ? <Caricamento /> : q.error ? <Errore errore={q.error} /> : !q.data.totale.voci ? (
        <p className="text-sm text-slate-500">Nessun costo registrato nella scheda Economica dei cantieri.</p>
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            <div><p className="text-slate-500">Previsti</p><p className="text-lg font-semibold tabular-nums">{euro(q.data.totale.previsto)}</p></div>
            <div><p className="text-slate-500">Effettivi</p><p className="text-lg font-semibold tabular-nums">{euro(q.data.totale.effettivo)}</p></div>
            <div><p className="text-slate-500">Pagati</p><p className="text-lg font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">{euro(q.data.totale.pagato)}</p></div>
            <div><p className="text-slate-500">Da pagare</p><p className="text-lg font-semibold tabular-nums text-red-600 dark:text-red-400">{euro(q.data.totale.daPagare)}</p></div>
          </div>
          <div>
            <h3 className="mb-2 text-sm font-semibold">Per tipo di costo</h3>
            <TabellaScorrevole>
              <thead><tr><th>Tipo</th><th className="num">Previsto</th><th className="num">Effettivo</th><th className="num">Pagato</th><th className="num">Da pagare</th></tr></thead>
              <tbody>
                {q.data.perTipo.map((t: any) => (
                  <tr key={t.tipo}><td>{etichetta(TIPI_COSTO, t.tipo)}</td><td className="num">{euro(t.previsto)}</td><td className="num">{euro(t.effettivo)}</td><td className="num">{euro(t.pagato)}</td><td className="num">{euro(t.daPagare)}</td></tr>
                ))}
              </tbody>
            </TabellaScorrevole>
          </div>
          <div>
            <h3 className="mb-2 text-sm font-semibold">Per cantiere</h3>
            <TabellaScorrevole>
              <thead><tr><th>Cantiere</th><th className="num">Previsto</th><th className="num">Effettivo</th><th className="num">Pagato</th><th className="num">Da pagare</th></tr></thead>
              <tbody>
                {q.data.perCantiere.map((c: any) => (
                  <tr key={c.id}><td><Link href={`/cantieri/${c.id}`} className="text-brand-600 hover:underline">{c.nome}</Link></td><td className="num">{euro(c.previsto)}</td><td className="num">{euro(c.effettivo)}</td><td className="num">{euro(c.pagato)}</td><td className="num">{euro(c.daPagare)}</td></tr>
                ))}
              </tbody>
            </TabellaScorrevole>
          </div>
        </div>
      )}
    </Scheda>
  );
}

export function Costi() {
  return (
    <div className="space-y-6">
      <CostiFissi />
      <CostiVariabili />
    </div>
  );
}
