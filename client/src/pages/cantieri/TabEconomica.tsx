// Scheda "Economica" (solo Titolare e Amministratore): importo, rate, costi per tipo, varianti, riepilogo margini.
import { useState, type ReactNode } from "react";
import { Link } from "wouter";
import { CheckCircle2, Circle, ListPlus, Paperclip, Pencil, Plus, Trash2 } from "lucide-react";
import { api, useDato } from "@/lib/api";
import { Allegati } from "@/components/Allegati";
import { Avviso, Caricamento, Errore, Etichetta, Finestra, Pulsante, PulsanteIcona, Scheda, cx, useConferma, useToast } from "@/components/ui";
import { GRUPPO_COSTO_PREDEFINITO, TIPI_COSTO } from "@shared/costanti";
import { data, euro, numero, perc } from "@shared/formati";
import { FinestraRisorsa, useAggiorna, type Completo } from "./comuni";

interface Rata { id: number; descrizione: string; percentuale: number | null; importo: number; dataPrevista: string | null; pagata: boolean; dataIncasso: string | null }
interface Costo { id: number; tipo: string; gruppo: string; descrizione: string | null; previsto: number; effettivo: number; pagato: boolean; data: string | null; ordineId: number | null; allegati: number }
interface Variante { id: number; descrizione: string; importo: number; approvata: boolean; data: string | null }
interface Economia {
  cantiere: { id: number; importoOpere: number; importoMateriali: number; iva: number };
  rate: Rata[]; costi: Costo[]; varianti: Variante[];
  operai: { costo: number; ore: number; dettaglio: { nome: string; ore: number; tariffa: number; costo: number }[] };
  riepilogo: Record<string, number>;
  percentuali: { somma: number; ok: boolean };
  perTipo: Record<string, { previsto: number; effettivo: number; pagato: number }>;
}

function Numero({ etichetta, valore, sotto, evidenzia }: { etichetta: string; valore: string; sotto?: ReactNode; evidenzia?: "verde" | "rosso" }) {
  return (
    <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
      <p className="text-xs text-slate-500">{etichetta}</p>
      <p className={cx("text-lg font-bold tabular-nums", evidenzia === "verde" && "text-emerald-700 dark:text-emerald-400", evidenzia === "rosso" && "text-red-600")}>{valore}</p>
      {sotto && <p className="text-xs text-slate-500">{sotto}</p>}
    </div>
  );
}

const segno = (v: number) => (v > 0 ? "verde" : v < 0 ? "rosso" : undefined);

export default function TabEconomica({ dati, onModifica }: { dati: Completo; onModifica: () => void }) {
  const id = dati.cantiere.id;
  const toast = useToast();
  const conferma = useConferma();
  const aggiorna = useAggiorna(id);
  const q = useDato<Economia>(`/api/cantieri/${id}/economia`, ["cantiere", id, "economia"]);
  const [modulo, setModulo] = useState<{ nome: string; titolo: string; iniziale: Record<string, any>; campi?: string[] } | null>(null);
  const [file, setFile] = useState<Costo | null>(null);

  if (q.isLoading) return <Caricamento />;
  if (q.error || !q.data) return <Errore errore={q.error} />;
  const e = q.data;
  const r = e.riepilogo;

  const patch = async (risorsa: string, rid: number, dati: Record<string, unknown>) => {
    try {
      await api.patch(`/api/${risorsa}/${rid}`, dati);
      aggiorna();
    } catch (err) {
      toast.errore(err);
    }
  };
  const elimina = async (risorsa: string, rid: number, nome: string) => {
    if (!(await conferma({ titolo: "Eliminare?", testo: `"${nome}" finirà nel cestino.`, conferma: "Elimina", pericolo: true }))) return;
    try {
      await api.del(`/api/${risorsa}/${rid}`);
      aggiorna();
    } catch (err) {
      toast.errore(err);
    }
  };
  const schemaRate = async () => {
    try {
      const x = await api.post<{ create: number }>(`/api/cantieri/${id}/rate/schema`);
      toast.ok(`Create ${x.create} rate`);
      aggiorna();
    } catch (err) {
      toast.errore(err);
    }
  };

  return (
    <div className="space-y-4">
      {/* riepilogo */}
      <Scheda titolo="Riepilogo" azioni={<Pulsante variante="fantasma" piccolo icona={<Pencil className="h-4 w-4" />} onClick={onModifica}>Modifica importi</Pulsante>}>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Numero etichetta="Importo appalto" valore={euro(r.appalto)} sotto={`Opere ${euro(e.cantiere.importoOpere)} · Materiali ${euro(e.cantiere.importoMateriali)}`} />
          <Numero etichetta="Varianti approvate" valore={euro(r.totVarianti)} />
          <Numero etichetta="Importo aggiornato" valore={euro(r.importoAggiornato)} sotto="IVA esclusa" />
          <Numero etichetta="Incassato" valore={euro(r.incassato)} sotto={`da incassare ${euro(r.importoAggiornato - r.incassato)}`} />
          <Numero etichetta="Costi previsti" valore={euro(r.costiPrevisti)} />
          <Numero etichetta="Costi pagati" valore={euro(r.costiPagati)} />
          <Numero etichetta="Utile previsto" valore={euro(r.utilePrevisto)} sotto={perc(r.marginePrevistoPerc)} evidenzia={segno(r.utilePrevisto)} />
          <Numero etichetta="Utile realizzato" valore={euro(r.utileRealizzato)} sotto={`${perc(r.margineRealizzatoPerc)} sull'incassato`} evidenzia={segno(r.utileRealizzato)} />
          <Numero etichetta="Margine opere" valore={euro(r.margineOpere)} sotto={perc(r.margineOperePerc)} evidenzia={segno(r.margineOpere)} />
          <Numero etichetta="Margine materiali" valore={euro(r.margineMateriali)} sotto={perc(r.margineMaterialiPerc)} evidenzia={segno(r.margineMateriali)} />
          <Numero etichetta="Margine totale" valore={euro(r.margineTotale)} sotto={perc(r.margineTotalePerc)} evidenzia={segno(r.margineTotale)} />
        </div>
        <p className="mt-3 text-xs text-slate-500">Utile realizzato = rate incassate − costi pagati. I margini di opere e materiali confrontano importi e costi previsti di ciascun gruppo.</p>
      </Scheda>

      {/* rate */}
      <Scheda titolo="Rate del contratto"
        azioni={
          <>
            {e.rate.length === 0 && <Pulsante variante="fantasma" piccolo icona={<ListPlus className="h-4 w-4" />} onClick={schemaRate}>Usa lo schema predefinito</Pulsante>}
            <Pulsante variante="secondario" piccolo icona={<Plus className="h-4 w-4" />} onClick={() => setModulo({ nome: "cantiere_rate", titolo: "Nuova rata", iniziale: { cantiereId: id, ordine: e.rate.length } })}>Aggiungi rata</Pulsante>
          </>
        }>
        {e.rate.length > 0 && !e.percentuali.ok && (
          <div className="mb-3"><Avviso tipo="attenzione">La somma delle percentuali delle rate è {perc(e.percentuali.somma)}: dovrebbe essere 100%.</Avviso></div>
        )}
        {e.rate.length === 0 ? <p className="text-sm text-slate-500">Nessuna rata. Usa lo schema predefinito (20% firma, 30% inizio, 40% metà, 10% fine) o aggiungile a mano.</p> : (
          <ul className="space-y-2">
            {e.rate.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                <button type="button" onClick={() => patch("cantiere_rate", x.id, x.pagata ? { pagata: false, dataIncasso: null } : { pagata: true })}
                  className="flex min-h-[44px] items-center gap-2 text-left" aria-label={x.pagata ? "Segna come non pagata" : "Segna come pagata"}>
                  {x.pagata ? <CheckCircle2 className="h-6 w-6 text-emerald-600" /> : <Circle className="h-6 w-6 text-slate-300" />}
                </button>
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{x.descrizione} {x.percentuale !== null && <span className="text-sm font-normal text-slate-500">· {perc(x.percentuale)}</span>}</p>
                  <p className="text-xs text-slate-500">
                    {x.dataPrevista && `Prevista il ${data(x.dataPrevista)}`}{x.pagata && x.dataIncasso && ` · incassata il ${data(x.dataIncasso)}`}
                  </p>
                </div>
                <Etichetta colore={x.pagata ? "verde" : "giallo"}>{x.pagata ? "Pagata" : "Non pagata"}</Etichetta>
                <span className="w-28 text-right font-semibold tabular-nums">{euro(x.importo)}</span>
                <div className="flex">
                  <PulsanteIcona etichetta="Modifica rata" onClick={() => setModulo({ nome: "cantiere_rate", titolo: "Modifica rata", iniziale: { id: x.id, descrizione: x.descrizione, percentuale: x.percentuale, importo: x.importo, dataPrevista: x.dataPrevista, pagata: x.pagata, dataIncasso: x.dataIncasso } })}><Pencil className="h-4 w-4" /></PulsanteIcona>
                  <PulsanteIcona etichetta="Elimina rata" onClick={() => elimina("cantiere_rate", x.id, x.descrizione)}><Trash2 className="h-4 w-4 text-red-600" /></PulsanteIcona>
                </div>
              </li>
            ))}
            <li className="flex justify-between px-3 pt-1 text-sm font-semibold"><span>Totale rate ({perc(e.percentuali.somma)})</span><span className="tabular-nums">{euro(e.rate.reduce((t, x) => t + Number(x.importo), 0))}</span></li>
          </ul>
        )}
      </Scheda>

      {/* costi */}
      <Scheda titolo="Costi">
        <div className="space-y-5">
          {TIPI_COSTO.map((t) => {
            const righe = e.costi.filter((c) => c.tipo === t.valore);
            const tot = e.perTipo[t.valore];
            const operai = t.valore === "operai" && e.operai.costo > 0;
            return (
              <div key={t.valore}>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-1 dark:border-slate-800">
                  <p className="font-semibold">{t.etichetta}</p>
                  <div className="flex items-center gap-3">
                    {tot && <span className="text-xs text-slate-500 tabular-nums">previsto {euro(tot.previsto)} · effettivo {euro(tot.effettivo)} · pagato {euro(tot.pagato)}</span>}
                    <Pulsante variante="fantasma" piccolo icona={<Plus className="h-4 w-4" />}
                      onClick={() => setModulo({ nome: "cantiere_costi", titolo: `Nuovo costo: ${t.etichetta}`, iniziale: { cantiereId: id, tipo: t.valore, gruppo: GRUPPO_COSTO_PREDEFINITO[t.valore] ?? "opere", pagato: false } })}>Aggiungi</Pulsante>
                  </div>
                </div>
                {operai && (
                  <div className="mb-2 rounded-lg bg-brand-50 p-3 text-sm dark:bg-brand-950/30">
                    <div className="flex flex-wrap justify-between gap-2">
                      <span className="font-medium">Calcolato dalle presenze: {numero(e.operai.ore, 2)} ore</span>
                      <span className="font-semibold tabular-nums">{euro(e.operai.costo)}</span>
                    </div>
                    <ul className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                      {e.operai.dettaglio.filter((x) => x.ore > 0).map((x) => <li key={x.nome}>{x.nome}: {numero(x.ore, 2)} h × {euro(x.tariffa)} = {euro(x.costo)}</li>)}
                    </ul>
                    <p className="mt-1 text-xs text-slate-500">Voce calcolata (ore × tariffa oraria dell'operaio): conta come costo previsto e pagato con gli stipendi.</p>
                  </div>
                )}
                {righe.length === 0 && !operai && <p className="text-sm text-slate-400">Nessun costo.</p>}
                <ul className="space-y-2">
                  {righe.map((c) => (
                    <li key={c.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 p-2 pl-3 dark:border-slate-800">
                      <div className="min-w-0 flex-1 basis-48">
                        <p className="text-sm font-medium">{c.descrizione || t.etichetta}</p>
                        <p className="text-xs text-slate-500">
                          {[c.data && data(c.data), c.gruppo === "materiali" ? "materiali" : "opere"].filter(Boolean).join(" · ")}
                          {c.ordineId && <> · <Link href={`/ordini/${c.ordineId}`} className="text-brand-600 hover:underline">dall'ordine</Link></>}
                        </p>
                      </div>
                      <div className="text-right text-xs tabular-nums">
                        <p>previsto <strong>{euro(c.previsto)}</strong></p>
                        <p>effettivo <strong>{euro(c.effettivo)}</strong></p>
                      </div>
                      <button type="button" onClick={() => patch("cantiere_costi", c.id, { pagato: !c.pagato })} className="min-h-[40px]">
                        <Etichetta colore={c.pagato ? "verde" : "giallo"}>{c.pagato ? "Pagato" : "Da pagare"}</Etichetta>
                      </button>
                      <div className="flex">
                        <PulsanteIcona etichetta="File e foto" onClick={() => setFile(c)}>
                          <span className="relative"><Paperclip className="h-4 w-4" />{c.allegati > 0 && <span className="absolute -right-2 -top-2 rounded-full bg-brand-500 px-1 text-[10px] text-white">{c.allegati}</span>}</span>
                        </PulsanteIcona>
                        <PulsanteIcona etichetta="Modifica costo" onClick={() => setModulo({ nome: "cantiere_costi", titolo: "Modifica costo", iniziale: { id: c.id, tipo: c.tipo, gruppo: c.gruppo, descrizione: c.descrizione, previsto: c.previsto, effettivo: c.effettivo, pagato: c.pagato, data: c.data } })}><Pencil className="h-4 w-4" /></PulsanteIcona>
                        <PulsanteIcona etichetta="Elimina costo" onClick={() => elimina("cantiere_costi", c.id, c.descrizione || t.etichetta)}><Trash2 className="h-4 w-4 text-red-600" /></PulsanteIcona>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </Scheda>

      {/* varianti */}
      <Scheda titolo="Varianti in corso d'opera"
        azioni={<Pulsante variante="secondario" piccolo icona={<Plus className="h-4 w-4" />} onClick={() => setModulo({ nome: "cantiere_varianti", titolo: "Nuova variante", iniziale: { cantiereId: id, approvata: false } })}>Aggiungi variante</Pulsante>}>
        <p className="mb-3 text-xs text-slate-500">Le varianti approvate si aggiungono all'importo del contratto.</p>
        {e.varianti.length === 0 ? <p className="text-sm text-slate-500">Nessuna variante.</p> : (
          <ul className="space-y-2">
            {e.varianti.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{v.descrizione}</p>
                  {v.data && <p className="text-xs text-slate-500">{data(v.data)}</p>}
                </div>
                <button type="button" onClick={() => patch("cantiere_varianti", v.id, { approvata: !v.approvata })} className="min-h-[40px]">
                  <Etichetta colore={v.approvata ? "verde" : "grigio"}>{v.approvata ? "Approvata" : "Da approvare"}</Etichetta>
                </button>
                <span className="w-28 text-right font-semibold tabular-nums">{euro(v.importo)}</span>
                <div className="flex">
                  <PulsanteIcona etichetta="Modifica variante" onClick={() => setModulo({ nome: "cantiere_varianti", titolo: "Modifica variante", iniziale: { id: v.id, descrizione: v.descrizione, importo: v.importo, approvata: v.approvata, data: v.data } })}><Pencil className="h-4 w-4" /></PulsanteIcona>
                  <PulsanteIcona etichetta="Elimina variante" onClick={() => elimina("cantiere_varianti", v.id, v.descrizione)}><Trash2 className="h-4 w-4 text-red-600" /></PulsanteIcona>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Scheda>

      {modulo && (
        <FinestraRisorsa aperta onChiudi={() => setModulo(null)} nome={modulo.nome} titolo={modulo.titolo} iniziale={modulo.iniziale} escludi={modulo.nome === "cantiere_costi" && !modulo.iniziale.id ? ["tipo"] : undefined} onSalvato={aggiorna} />
      )}
      {file && (
        <Finestra aperta onChiudi={() => { setFile(null); aggiorna(); }} titolo={`File: ${file.descrizione || "costo"}`}>
          <Allegati tipoEntita="cantiere_costi" idEntita={file.id} titolo="Foto della bolla, fattura o ricevuta" compatto />
        </Finestra>
      )}
    </div>
  );
}
