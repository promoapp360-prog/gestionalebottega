// Riquadri dell'editor: dati di testa, condizioni di pagamento, riepilogo, infissi, storico revisioni.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FileDown, FileText, Plus, Trash2, ArrowLeft } from "lucide-react";
import { api } from "@/lib/api";
import { InputNumero, SceltaRisorsa } from "@/components/Campi";
import { AreaTesto, Avviso, Campo, Caricamento, Errore, Finestra, Input, Pulsante, PulsanteIcona, Scelta, Scheda, Vuoto } from "@/components/ui";
import { LinkPdf } from "@/components/Comuni";
import { controllaPercentuali, importoRata, mqFatturatiInfisso, mqInfisso, prezzoCliente, totaleVoce, aggiungiGiorni, type Riepilogo } from "@shared/calcoli";
import { data, dataOra, euro, numero, perc } from "@shared/formati";
import { nuovoId, numeriVoci, type ConfigEditor, type Infisso, type Rata, type RispostaCompleta, type Testa, type Voce } from "./tipi";

// ---------- testa ----------
export function RiquadroTesta({ testa, onCambia, scrivi, interni, titoloCliente }: {
  testa: Testa; onCambia: (p: Partial<Testa>) => void; scrivi: boolean; interni: boolean; titoloCliente?: string;
}) {
  return (
    <Scheda titolo="Dati del preventivo">
      <fieldset disabled={!scrivi} className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <SceltaRisorsa risorsa="clienti" etichetta="Cliente" obbligatorio valore={testa.clienteId} titoloIniziale={titoloCliente} disabled={!scrivi}
            onCambia={(id) => id && onCambia({ clienteId: id })} />
        </div>
        <Input className="sm:col-span-2" etichetta="Indirizzo del cantiere" value={testa.indirizzoCantiere ?? ""} onChange={(e) => onCambia({ indirizzoCantiere: e.target.value })} />
        <AreaTesto className="sm:col-span-2" etichetta="Oggetto" rows={2} value={testa.oggetto ?? ""} onChange={(e) => onCambia({ oggetto: e.target.value })} />
        <Input etichetta="Data" type="date" value={testa.data ?? ""} onChange={(e) => onCambia({ data: e.target.value || null })} />
        <Campo etichetta="Validità (giorni)" aiuto={testa.data && testa.validitaGiorni ? `Valido fino al ${data(aggiungiGiorni(testa.data, testa.validitaGiorni))}` : undefined}>
          <InputNumero valore={testa.validitaGiorni} decimali={0} onCambia={(n) => onCambia({ validitaGiorni: n === null ? null : Math.round(n) })} disabled={!scrivi} />
        </Campo>
        <Input className="sm:col-span-2" etichetta="Tempi di esecuzione" placeholder="Es. 30 giorni lavorativi dall'inizio dei lavori" value={testa.tempiEsecuzione ?? ""} onChange={(e) => onCambia({ tempiEsecuzione: e.target.value })} />
        <AreaTesto className="sm:col-span-2" etichetta="Note per il cliente" aiuto="Compaiono nel PDF." value={testa.noteCliente ?? ""} onChange={(e) => onCambia({ noteCliente: e.target.value })} />
        {interni && (
          <AreaTesto className="sm:col-span-2" etichetta="Note interne" aiuto="Solo per l'ufficio: non compaiono nel PDF." value={testa.noteInterne ?? ""} onChange={(e) => onCambia({ noteInterne: e.target.value })} />
        )}
      </fieldset>
    </Scheda>
  );
}

// ---------- condizioni di pagamento ----------
export function RiquadroPagamento({ testa, onCambia, scrivi, totale, schemaRate }: {
  testa: Testa; onCambia: (p: Partial<Testa>) => void; scrivi: boolean; totale: number; schemaRate: Rata[];
}) {
  const rate = testa.rate ?? [];
  const controllo = controllaPercentuali(rate.map((r) => r.percentuale));
  const rata = (i: number, p: Partial<Rata>) => onCambia({ rate: rate.map((r, k) => (k === i ? { ...r, ...p } : r)) });
  return (
    <Scheda titolo="Condizioni di pagamento" azioni={scrivi && <Pulsante piccolo variante="fantasma" onClick={() => onCambia({ rate: schemaRate.map((r) => ({ ...r })) })}>Usa lo schema predefinito</Pulsante>}>
      <fieldset disabled={!scrivi} className="space-y-3">
        {rate.map((r, i) => (
          <div key={i} className="grid grid-cols-[minmax(0,1fr)_6rem_2.5rem] items-center gap-2 sm:grid-cols-[minmax(0,1fr)_6rem_8rem_2.5rem]">
            <input className="campo" aria-label="Descrizione rata" placeholder="Es. Alla firma" value={r.descrizione} onChange={(e) => rata(i, { descrizione: e.target.value })} />
            <InputNumero aria-label="Percentuale" valore={r.percentuale} suffisso="%" onCambia={(n) => rata(i, { percentuale: n ?? 0 })} disabled={!scrivi} />
            <span className="hidden text-right text-sm tabular-nums sm:block">{euro(importoRata(totale, r.percentuale))}</span>
            {scrivi ? <PulsanteIcona etichetta="Togli la rata" onClick={() => onCambia({ rate: rate.filter((_, k) => k !== i) })}><Trash2 className="h-4 w-4" /></PulsanteIcona> : <span />}
          </div>
        ))}
        {!rate.length && <p className="text-sm text-slate-500">Nessuna rata indicata.</p>}
        {scrivi && <Pulsante piccolo variante="secondario" icona={<Plus className="h-4 w-4" />} onClick={() => onCambia({ rate: [...rate, { descrizione: "", percentuale: 0 }] })}>Aggiungi rata</Pulsante>}
        {rate.length > 0 && !controllo.ok && <Avviso tipo="attenzione">La somma delle percentuali è {perc(controllo.somma)}: deve fare 100%.</Avviso>}
        <p className="text-xs text-slate-500">Gli importi sono calcolati sul totale IVA inclusa.</p>
        <AreaTesto etichetta="Altre condizioni di pagamento" placeholder="Es. bonifico bancario entro 10 giorni dalla fattura" value={testa.condizioniPagamento ?? ""} onChange={(e) => onCambia({ condizioniPagamento: e.target.value })} />
      </fieldset>
    </Scheda>
  );
}

// ---------- riepilogo ----------
export function RiquadroRiepilogo({ testa, onCambia, scrivi, interni, margini, r }: {
  testa: Testa; onCambia: (p: Partial<Testa>) => void; scrivi: boolean; interni: boolean; margini: boolean; r: Riepilogo;
}) {
  const aliquote = [...new Set([10, 22, testa.iva])].map((a) => ({ valore: a, etichetta: perc(a) }));
  const riga = (e: string, v: string, forte?: boolean) => (
    <div className={forte ? "flex justify-between border-t border-slate-200 pt-2 text-base font-bold dark:border-slate-700" : "flex justify-between text-sm"}>
      <span>{e}</span><span className="tabular-nums">{v}</span>
    </div>
  );
  return (
    <Scheda titolo="Riepilogo">
      <fieldset disabled={!scrivi} className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {interni && (
          <Campo etichetta="Maggiorazione interna" aiuto="Mai mostrata al cliente">
            <InputNumero valore={testa.maggiorazione ?? 0} suffisso="%" onCambia={(n) => onCambia({ maggiorazione: n ?? 0 })} disabled={!scrivi} />
          </Campo>
        )}
        <Campo etichetta="Sconto">
          <InputNumero valore={testa.sconto} suffisso="%" onCambia={(n) => onCambia({ sconto: n ?? 0 })} disabled={!scrivi} />
        </Campo>
        <Scelta etichetta="IVA" vuota={false} opzioni={aliquote} value={testa.iva} onChange={(e) => onCambia({ iva: Number(e.target.value) })} />
      </fieldset>
      <div className="space-y-1.5">
        {riga("Imponibile", euro(r.imponibile))}
        {r.sconto > 0 && riga(`Sconto ${perc(testa.sconto)}`, `- ${euro(r.sconto)}`)}
        {r.sconto > 0 && riga("Imponibile scontato", euro(r.imponibileScontato))}
        {riga(`IVA ${perc(testa.iva)}`, euro(r.iva))}
        {riga("Totale", euro(r.totale), true)}
      </div>
      {interni && (
        <div className="mt-4 space-y-1.5 rounded-lg border border-dashed border-amber-300 bg-amber-50/60 p-3 dark:border-amber-800 dark:bg-amber-950/20">
          <p className="text-xs font-semibold uppercase text-amber-800 dark:text-amber-300">Solo uso interno</p>
          {riga("Costo di subappalto", euro(r.costoSubappalto))}
          {margini && riga("Margine previsto", `${euro(r.margine)} (${perc(r.marginePerc)})`)}
        </div>
      )}
    </Scheda>
  );
}

// ---------- infissi ----------
export function RiquadroInfissi({ infissi, onCambia, minimo, onMinimo, scrivi, voci, onUsaInVoce }: {
  infissi: Infisso[]; onCambia: (i: Infisso[]) => void; minimo: number | null; onMinimo: (n: number | null) => void; scrivi: boolean;
  voci: { id: number; etichetta: string }[]; onUsaInVoce: (voceId: number, mq: number) => void;
}) {
  const [voceDest, setVoceDest] = useState("");
  const riga = (i: number, p: Partial<Infisso>) => onCambia(infissi.map((x, k) => (k === i ? { ...x, ...p } : x)));
  const fatturati = (x: Infisso) => mqFatturatiInfisso(x.larghezza, x.altezza, minimo) * (x.quantita ?? 1);
  const totale = infissi.reduce((t, x) => t + fatturati(x), 0);
  return (
    <Scheda titolo="Infissi (solo uso interno)">
      <fieldset disabled={!scrivi} className="space-y-3">
        <div className="max-w-[14rem]">
          <Campo etichetta="Minimo di fatturazione" aiuto="Un infisso più piccolo si conta come questo minimo.">
            <InputNumero valore={minimo} decimali={3} suffisso="mq" onCambia={onMinimo} disabled={!scrivi} />
          </Campo>
        </div>
        <div className="hidden grid-cols-[minmax(0,1fr)_5.5rem_5.5rem_4.5rem_minmax(0,1fr)_6rem_2.5rem] gap-2 text-xs font-semibold uppercase text-slate-500 lg:grid">
          <span>Tipo</span><span className="text-right">Largh. (m)</span><span className="text-right">Alt. (m)</span><span className="text-right">Q.tà</span><span>Note</span><span className="text-right">mq fatturati</span><span />
        </div>
        {infissi.map((x, i) => (
          <div key={x.id} className="grid grid-cols-3 gap-2 rounded-lg border border-slate-200 p-2 lg:grid-cols-[minmax(0,1fr)_5.5rem_5.5rem_4.5rem_minmax(0,1fr)_6rem_2.5rem] lg:items-center lg:border-0 lg:p-0 dark:border-slate-700">
            <input className="campo col-span-3 lg:col-span-1" placeholder="Es. finestra 2 ante" aria-label="Tipo infisso" value={x.tipo ?? ""} onChange={(e) => riga(i, { tipo: e.target.value || null })} />
            <InputNumero aria-label="Larghezza" placeholder="Largh." decimali={3} valore={x.larghezza} onCambia={(n) => riga(i, { larghezza: n })} disabled={!scrivi} />
            <InputNumero aria-label="Altezza" placeholder="Alt." decimali={3} valore={x.altezza} onCambia={(n) => riga(i, { altezza: n })} disabled={!scrivi} />
            <InputNumero aria-label="Quantità" placeholder="Q.tà" decimali={0} valore={x.quantita} onCambia={(n) => riga(i, { quantita: n })} disabled={!scrivi} />
            <input className="campo col-span-3 lg:col-span-1" placeholder="Note" aria-label="Note infisso" value={x.note ?? ""} onChange={(e) => riga(i, { note: e.target.value || null })} />
            <span className="col-span-2 text-sm tabular-nums lg:col-span-1 lg:text-right">
              <span className="lg:hidden">mq: {numero(mqInfisso(x.larghezza, x.altezza), 3)} · fatturati: </span>{numero(fatturati(x), 3)}
            </span>
            <div className="flex justify-end">
              {scrivi && <PulsanteIcona etichetta="Togli l'infisso" onClick={() => onCambia(infissi.filter((_, k) => k !== i))}><Trash2 className="h-4 w-4" /></PulsanteIcona>}
            </div>
          </div>
        ))}
        {!infissi.length && <p className="text-sm text-slate-500">Nessun infisso.</p>}
        {scrivi && <Pulsante piccolo variante="secondario" icona={<Plus className="h-4 w-4" />} onClick={() => onCambia([...infissi, { id: nuovoId(), tipo: null, larghezza: null, altezza: null, quantita: 1, note: null }])}>Aggiungi infisso</Pulsante>}
        <p className="text-sm">Totale mq fatturati: <strong className="tabular-nums">{numero(totale, 3)} mq</strong></p>
        {scrivi && infissi.length > 0 && voci.length > 0 && (
          <div className="flex flex-wrap items-end gap-2">
            <Scelta className="min-w-[14rem] flex-1" etichetta="Usa il totale come quantità della voce" vuota="Scegli la voce…" opzioni={voci.map((v) => ({ valore: v.id, etichetta: v.etichetta }))} value={voceDest} onChange={(e) => setVoceDest(e.target.value)} />
            <Pulsante variante="secondario" disabled={!voceDest} onClick={() => { onUsaInVoce(Number(voceDest), totale); setVoceDest(""); }}>Applica</Pulsante>
          </div>
        )}
      </fieldset>
    </Scheda>
  );
}

// ---------- storico revisioni ----------
interface RigaVersione { id: number; revisione: number; creatoIl: string; autore: string | null; totale: number }

export function FinestraVersioni({ aperta, onChiudi, preventivoId, interni }: { aperta: boolean; onChiudi: () => void; preventivoId: number; interni: boolean }) {
  const [scelta, setScelta] = useState<number | null>(null);
  const elenco = useQuery<RigaVersione[]>({ queryKey: ["preventivi", preventivoId, "versioni"], queryFn: () => api.get(`/api/preventivi/${preventivoId}/versioni`), enabled: aperta });
  const dettaglio = useQuery<Omit<RispostaCompleta, "config" | "permessi" | "versioni" | "pratica">>({
    queryKey: ["preventivi", preventivoId, "versioni", scelta],
    queryFn: () => api.get(`/api/preventivi/${preventivoId}/versioni/${scelta}`),
    enabled: aperta && !!scelta,
  });
  const chiudi = () => { setScelta(null); onChiudi(); };
  const d = dettaglio.data;
  const magg = d?.preventivo.maggiorazione ?? 0;
  const numeri = d ? numeriVoci(d.sezioni) : new Map<number, string>();
  return (
    <Finestra aperta={aperta} onChiudi={chiudi} larga titolo={scelta && d ? `Revisione ${d.preventivo.revisione} (definitiva)` : "Revisioni definitive"}
      piedi={scelta ? (
        <>
          <Pulsante variante="secondario" icona={<ArrowLeft className="h-4 w-4" />} onClick={() => setScelta(null)}>Tutte le revisioni</Pulsante>
          {interni && <a className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 px-4 text-sm font-medium dark:border-slate-700" href={`/api/preventivi/${preventivoId}/excel?versione=${scelta}`}><FileDown className="h-4 w-4" />Excel</a>}
          <LinkPdf href={`/api/preventivi/${preventivoId}/pdf?versione=${scelta}`}><FileText className="h-4 w-4" />PDF di questa revisione</LinkPdf>
        </>
      ) : <Pulsante variante="secondario" onClick={chiudi}>Chiudi</Pulsante>}>
      {!scelta ? (
        elenco.isLoading ? <Caricamento /> : elenco.error ? <Errore errore={elenco.error} /> : !elenco.data?.length ? (
          <Vuoto titolo="Nessuna revisione definitiva" testo="Con &quot;Salva definitivo&quot; la revisione corrente viene bloccata e conservata qui. Una modifica successiva crea la revisione seguente." />
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {elenco.data.map((v) => (
              <li key={v.id}>
                <button type="button" onClick={() => setScelta(v.id)} className="flex min-h-[52px] w-full items-center justify-between gap-3 px-1 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50">
                  <span>
                    <span className="block font-medium">Revisione {v.revisione}</span>
                    <span className="block text-xs text-slate-500">{dataOra(v.creatoIl)}{v.autore ? ` · ${v.autore}` : ""}</span>
                  </span>
                  <span className="text-sm font-semibold tabular-nums">{euro(v.totale)}</span>
                </button>
              </li>
            ))}
          </ul>
        )
      ) : dettaglio.isLoading ? <Caricamento /> : dettaglio.error ? <Errore errore={dettaglio.error} /> : d ? (
        <div className="space-y-4 text-sm">
          <p className="text-slate-600 dark:text-slate-300">{d.preventivo.oggetto}</p>
          {d.sezioni.map((s, i) => (
            <div key={s.id}>
              <p className="mb-1 font-semibold">{i + 1}. {s.titolo}</p>
              <div className="overflow-x-auto">
                <table className="tabella w-full">
                  <tbody>
                    {s.voci.map((v: Voce) => v.tipo === "testo" ? (
                      <tr key={v.id}><td /><td colSpan={4} className="italic text-slate-500">{v.descrizione}</td></tr>
                    ) : (
                      <tr key={v.id}>
                        <td className="w-12 text-slate-500">{numeri.get(v.id)}</td>
                        <td>{v.descrizione}</td>
                        <td className="num whitespace-nowrap">{numero(v.quantita, 3)} {v.um}</td>
                        <td className="num whitespace-nowrap">{euro(prezzoCliente(v.prezzo, magg))}</td>
                        <td className="num whitespace-nowrap">{euro(totaleVoce(prezzoCliente(v.prezzo, magg), v.quantita))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
          <div className="ml-auto max-w-xs space-y-1">
            <div className="flex justify-between"><span>Imponibile</span><span className="tabular-nums">{euro(d.riepilogo.imponibile)}</span></div>
            {d.riepilogo.sconto > 0 && <div className="flex justify-between"><span>Sconto</span><span className="tabular-nums">- {euro(d.riepilogo.sconto)}</span></div>}
            <div className="flex justify-between"><span>IVA</span><span className="tabular-nums">{euro(d.riepilogo.iva)}</span></div>
            <div className="flex justify-between font-bold"><span>Totale</span><span className="tabular-nums">{euro(d.riepilogo.totale)}</span></div>
          </div>
        </div>
      ) : null}
    </Finestra>
  );
}
