// Modifica di una riga del preventivo: voce (descrizione, UM, prezzo, quantità o misure parziali) o riga di solo testo.
import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { InputNumero } from "@/components/Campi";
import { AreaTesto, Avviso, Campo, Finestra, Input, Interruttore, Pulsante, PulsanteIcona, Scelta } from "@/components/ui";
import { UNITA_MISURA } from "@shared/costanti";
import { prezzoCliente, quantitaDaMisure, totaleVoce } from "@shared/calcoli";
import { euro, numero } from "@shared/formati";
import type { ConfigEditor, Misura, Voce } from "./tipi";

const misuraVuota = (): Misura => ({ descrizione: null, simili: null, lunghezza: null, larghezza: null, altezza: null });

export function FinestraVoce({
  voce, nuova, aperta, onChiudi, onApplica, scrivi, interni, config, maggiorazione,
}: {
  voce: Voce | null; nuova?: boolean; aperta: boolean; onChiudi: () => void; onApplica: (v: Voce) => void;
  scrivi: boolean; interni: boolean; config: ConfigEditor; maggiorazione: number;
}) {
  const [v, setV] = useState<Voce | null>(voce);
  useEffect(() => { if (aperta) setV(voce ? { ...voce, misure: voce.misure.map((m) => ({ ...m })) } : null); }, [aperta, voce]);
  if (!v) return null;
  const imposta = (p: Partial<Voce>) => setV({ ...v, ...p });
  const conMisure = config.misureParziali && v.usaMisure;
  const quantita = conMisure ? quantitaDaMisure(v.misure) : v.quantita;
  const misura = (i: number, p: Partial<Misura>) => imposta({ misure: v.misure.map((m, k) => (k === i ? { ...m, ...p } : m)) });
  const applica = () => {
    onApplica({ ...v, quantita });
    onChiudi();
  };
  const testo = v.tipo === "testo";
  const opzioniUm = [...new Set([...UNITA_MISURA, ...(v.um ? [v.um] : [])])].map((u) => ({ valore: u, etichetta: u }));

  return (
    <Finestra aperta={aperta} onChiudi={onChiudi} larga={!testo}
      titolo={testo ? (nuova ? "Nuova riga di testo" : "Riga di testo") : nuova ? "Nuova voce" : scrivi ? "Modifica voce" : "Dettaglio voce"}
      piedi={scrivi ? <><Pulsante variante="secondario" onClick={onChiudi}>Annulla</Pulsante><Pulsante onClick={applica}>{nuova ? "Aggiungi" : "Applica"}</Pulsante></> : <Pulsante variante="secondario" onClick={onChiudi}>Chiudi</Pulsante>}>
      <fieldset disabled={!scrivi} className="space-y-3">
        <AreaTesto etichetta={testo ? "Testo" : "Descrizione"} rows={testo ? 4 : 3} value={v.descrizione} onChange={(e) => imposta({ descrizione: e.target.value })} autoFocus={nuova} />
        {!testo && (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Input etichetta="Codice" value={v.codice ?? ""} onChange={(e) => imposta({ codice: e.target.value || null })} />
              <Scelta etichetta="Unità di misura" vuota={false} opzioni={opzioniUm} value={v.um ?? ""} onChange={(e) => imposta({ um: e.target.value })} />
              <Campo etichetta="Prezzo unitario">
                <InputNumero valore={v.prezzo} onCambia={(n) => imposta({ prezzo: n ?? 0 })} suffisso="€" disabled={!scrivi} />
              </Campo>
              <Campo etichetta="Quantità">
                <InputNumero valore={quantita} decimali={3} onCambia={(n) => imposta({ quantita: n ?? 0 })} disabled={!scrivi || conMisure} />
              </Campo>
            </div>
            {interni && config.prezziSub && (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Campo etichetta="Prezzo subappalto" aiuto="Interno, non va al cliente">
                  <InputNumero valore={v.prezzoSub ?? null} onCambia={(n) => imposta({ prezzoSub: n })} suffisso="€" disabled={!scrivi} />
                </Campo>
              </div>
            )}
            <div className="rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-800/50">
              <span className="text-slate-500">Totale: </span>
              <strong className="tabular-nums">{euro(totaleVoce(prezzoCliente(v.prezzo, maggiorazione), quantita))}</strong>
              {maggiorazione > 0 && <span className="ml-2 text-xs text-slate-500">(prezzo al cliente {euro(prezzoCliente(v.prezzo, maggiorazione))}, già maggiorato)</span>}
            </div>
            {config.misureParziali && (
              <div className="space-y-2">
                <Interruttore etichetta="Calcola la quantità dalle misure" aiuto="Quantità = somma di simili × lunghezza × larghezza × altezza (i campi vuoti valgono 1)."
                  checked={v.usaMisure} disabled={!scrivi} onChange={(c) => imposta({ usaMisure: c, misure: c && !v.misure.length ? [misuraVuota()] : v.misure })} />
                {v.usaMisure && (
                  <div className="space-y-2">
                    <div className="hidden grid-cols-[minmax(0,1fr)_5rem_5.5rem_5.5rem_5.5rem_2.5rem] gap-2 text-xs font-semibold uppercase text-slate-500 sm:grid">
                      <span>Descrizione</span><span className="text-right">Simili</span><span className="text-right">Lungh.</span><span className="text-right">Largh.</span><span className="text-right">Altezza</span><span />
                    </div>
                    {v.misure.map((m, i) => (
                      <div key={i} className="grid grid-cols-4 gap-2 rounded-lg border border-slate-200 p-2 sm:grid-cols-[minmax(0,1fr)_5rem_5.5rem_5.5rem_5.5rem_2.5rem] sm:border-0 sm:p-0 dark:border-slate-700">
                        <input className="campo col-span-3 sm:col-span-1" placeholder="Es. parete cucina" aria-label="Descrizione misura" value={m.descrizione ?? ""} onChange={(e) => misura(i, { descrizione: e.target.value || null })} />
                        <div className="flex justify-end sm:hidden">
                          <PulsanteIcona etichetta="Togli la riga" onClick={() => imposta({ misure: v.misure.filter((_, k) => k !== i) })}><Trash2 className="h-4 w-4" /></PulsanteIcona>
                        </div>
                        <InputNumero aria-label="Simili" placeholder="Sim." decimali={3} valore={m.simili} onCambia={(n) => misura(i, { simili: n })} disabled={!scrivi} />
                        <InputNumero aria-label="Lunghezza" placeholder="Lung." decimali={3} valore={m.lunghezza} onCambia={(n) => misura(i, { lunghezza: n })} disabled={!scrivi} />
                        <InputNumero aria-label="Larghezza" placeholder="Larg." decimali={3} valore={m.larghezza} onCambia={(n) => misura(i, { larghezza: n })} disabled={!scrivi} />
                        <InputNumero aria-label="Altezza" placeholder="Alt." decimali={3} valore={m.altezza} onCambia={(n) => misura(i, { altezza: n })} disabled={!scrivi} />
                        <div className="hidden sm:block">
                          <PulsanteIcona etichetta="Togli la riga" onClick={() => imposta({ misure: v.misure.filter((_, k) => k !== i) })}><Trash2 className="h-4 w-4" /></PulsanteIcona>
                        </div>
                      </div>
                    ))}
                    {scrivi && <Pulsante piccolo variante="secondario" icona={<Plus className="h-4 w-4" />} onClick={() => imposta({ misure: [...v.misure, misuraVuota()] })}>Aggiungi misura</Pulsante>}
                    <p className="text-sm">Quantità calcolata: <strong className="tabular-nums">{numero(quantita, 3)} {v.um}</strong></p>
                  </div>
                )}
              </div>
            )}
            {!config.misureParziali && v.usaMisure && <Avviso tipo="attenzione">Le misure parziali sono disattivate nelle Impostazioni: la quantità resta quella salvata.</Avviso>}
          </>
        )}
      </fieldset>
    </Finestra>
  );
}
