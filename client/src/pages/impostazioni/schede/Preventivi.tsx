// Impostazioni > Preventivi: numerazione, valori predefiniti, funzioni attive, schema rate,
// mappa lavorazioni del sopralluogo → voce di prezzario.
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { api, useDato } from "@/lib/api";
import { InputNumero, SceltaRisorsa, useElenchi } from "@/components/Campi";
import { Avviso, Caricamento, Campo, Errore, Input, Interruttore, Pulsante, PulsanteIcona, Scelta, Scheda, useRitardato, useToast } from "@/components/ui";
import type { ConfigPreventivi } from "@shared/config";
import { controllaPercentuali } from "@shared/calcoli";
import { perc } from "@shared/formati";
import type { SchedaExtra } from "../extra";

function SchedaPreventivi() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useDato<ConfigPreventivi>("/api/impostazioni/preventivi", ["impostazioni", "preventivi"]);
  const elenchi = useElenchi();
  const [v, setV] = useState<ConfigPreventivi | null>(null);
  const [attesa, setAttesa] = useState(false);
  const [modificato, setModificato] = useState(false);
  useEffect(() => { if (q.data) { setV(q.data); setModificato(false); } }, [q.data]);

  // testo (non oggetto) così il ritardo non cambia a ogni disegno
  const numerazione = useRitardato(v ? JSON.stringify({ prefisso: v.prefisso, cifre: Math.min(8, Math.max(1, Math.round(v.cifre || 1))), partenza: Math.max(1, Math.round(v.partenza || 1)), conAnno: v.conAnno }) : "", 300);
  const anteprima = useQuery<{ numero: string; ultimo: number | null }>({
    queryKey: ["impostazioni", "anteprima-numero", numerazione],
    queryFn: () => api.post("/api/impostazioni/preventivi/anteprima-numero", JSON.parse(numerazione)),
    enabled: !!numerazione,
    placeholderData: (x) => x,
  });

  const lavorazioni = elenchi.data?.lavorazioni ?? [];
  const gruppi = useMemo(() => {
    const m = new Map<string, typeof lavorazioni>();
    for (const l of lavorazioni) {
      const g = l.extra?.gruppo || "Altre";
      m.set(g, [...(m.get(g) ?? []), l]);
    }
    return [...m.entries()];
  }, [lavorazioni]);

  if (q.error) return <Errore errore={q.error} />;
  if (!v) return <Caricamento />;

  const cambia = (p: Partial<ConfigPreventivi>) => { setV({ ...v, ...p }); setModificato(true); };
  const rate = v.schemaRate;
  const cambiaRata = (i: number, p: Partial<(typeof rate)[number]>) => cambia({ schemaRate: rate.map((r, j) => (j === i ? { ...r, ...p } : r)) });
  const spostaRata = (i: number, d: number) => {
    const n = [...rate];
    [n[i], n[i + d]] = [n[i + d], n[i]];
    cambia({ schemaRate: n });
  };
  const somma = controllaPercentuali(rate.map((r) => r.percentuale));

  const salva = async () => {
    if (!v.prefisso.trim() && !v.conAnno) return toast.errore("Indica un prefisso per la numerazione (es. PRV-).");
    if (rate.some((r) => !r.descrizione.trim())) return toast.errore("Ogni rata dello schema deve avere una descrizione.");
    setAttesa(true);
    try {
      const dati = {
        ...v,
        cifre: Math.min(8, Math.max(1, Math.round(v.cifre || 4))),
        partenza: Math.max(1, Math.round(v.partenza || 1)),
        validita: Math.max(0, Math.round(v.validita || 0)),
        giorniFermo: Math.min(365, Math.max(1, Math.round(v.giorniFermo || 15))),
        minimoInfissi: Math.max(0, v.minimoInfissi || 0),
        schemaRate: rate.map((r) => ({ descrizione: r.descrizione.trim(), percentuale: r.percentuale || 0 })),
        mappaLavorazioni: Object.fromEntries(Object.entries(v.mappaLavorazioni).filter(([, id]) => id !== undefined)),
      };
      const r = await api.put<ConfigPreventivi>("/api/impostazioni/preventivi", dati);
      qc.setQueryData(["impostazioni", "preventivi"], r);
      qc.invalidateQueries({ queryKey: ["azienda"] });
      setV(r);
      setModificato(false);
      toast.ok(somma.ok ? "Impostazioni dei preventivi salvate" : `Salvato. Attenzione: le rate sommano ${perc(somma.somma)} invece di 100%.`);
    } catch (e) {
      toast.errore(e);
    } finally {
      setAttesa(false);
    }
  };

  const pulsanteSalva = <Pulsante onClick={salva} attesa={attesa} disabled={!modificato}>{modificato ? "Salva" : "Salvato"}</Pulsante>;

  return (
    <div className="space-y-4">
      <Scheda titolo="Numerazione" azioni={pulsanteSalva}>
        <div className="grid gap-4 sm:grid-cols-3">
          <Input etichetta="Prefisso" value={v.prefisso} maxLength={20} onChange={(e) => cambia({ prefisso: e.target.value })} aiuto="Es. PRV-" />
          <Campo etichetta="Cifre del numero" aiuto="4 → 0001">
            <InputNumero valore={v.cifre} decimali={0} onCambia={(n) => cambia({ cifre: n ?? 4 })} aria-label="Cifre del numero" />
          </Campo>
          <Campo etichetta="Parti dal numero" aiuto="Utile se arrivi da un altro programma.">
            <InputNumero valore={v.partenza} decimali={0} onCambia={(n) => cambia({ partenza: n ?? 1 })} aria-label="Numero di partenza" />
          </Campo>
        </div>
        <div className="mt-3">
          <Interruttore etichetta="Aggiungi l'anno al numero" aiuto="Es. PRV-2026-0001: la numerazione riparte ogni anno." checked={v.conAnno} onChange={(b) => cambia({ conAnno: b })} />
        </div>
        <div className="mt-3 rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-800/60">
          Prossimo preventivo: <strong className="font-mono">{anteprima.data?.numero ?? "…"}</strong>
          {anteprima.data?.ultimo ? <span className="text-slate-500"> (l'ultimo con questa numerazione è il n. {anteprima.data.ultimo})</span> : null}
        </div>
      </Scheda>

      <Scheda titolo="Valori proposti nei nuovi preventivi">
        <div className="grid gap-4 sm:grid-cols-3">
          <Scelta etichetta="IVA predefinita" vuota={false} value={String(v.ivaPredefinita)} onChange={(e) => cambia({ ivaPredefinita: Number(e.target.value) })}
            opzioni={[...new Set([10, 22, v.ivaPredefinita])].map((a) => ({ valore: String(a), etichetta: `${a}%` }))} aiuto="Si può cambiare in ogni preventivo." />
          <Campo etichetta="Validità (giorni)">
            <InputNumero valore={v.validita} decimali={0} onCambia={(n) => cambia({ validita: n ?? 0 })} aria-label="Validità in giorni" />
          </Campo>
          <Campo etichetta="Preventivo «fermo» dopo (giorni)" aiuto="Senza modifiche da questi giorni viene segnalato.">
            <InputNumero valore={v.giorniFermo} decimali={0} onCambia={(n) => cambia({ giorniFermo: n ?? 15 })} aria-label="Giorni oltre i quali un preventivo è fermo" />
          </Campo>
          <Input etichetta="Prefisso degli ordini ai fornitori" value={v.prefissoOrdini} maxLength={20} onChange={(e) => cambia({ prefissoOrdini: e.target.value })} aiuto="Es. ORD-" />
        </div>
      </Scheda>

      <Scheda titolo="Funzioni del preventivo">
        <div className="space-y-2">
          <Interruttore etichetta="Prezzi dei subappaltatori e ricarico" aiuto="Mostra prezzo del subappaltatore, ricarico e margine (solo a chi può vedere i prezzi interni)." checked={v.prezziSub} onChange={(b) => cambia({ prezziSub: b })} />
          <Interruttore etichetta="Misure parziali" aiuto="Per ogni voce un dettaglio a righe (parti simili, lunghezza, larghezza, altezza) da cui si calcola la quantità." checked={v.misureParziali} onChange={(b) => cambia({ misureParziali: b })} />
          <Interruttore etichetta="Riquadro infissi" aiuto="Elenco infissi con misure; il minimo di fatturazione è visibile solo all'interno." checked={v.infissi} onChange={(b) => cambia({ infissi: b })} />
          {v.infissi && (
            <Campo etichetta="Minimo di fatturazione per infisso" className="max-w-xs pl-14">
              <InputNumero valore={v.minimoInfissi} onCambia={(n) => cambia({ minimoInfissi: n ?? 0 })} suffisso="mq" aria-label="Minimo di fatturazione in mq" />
            </Campo>
          )}
        </div>
      </Scheda>

      <Scheda titolo="Schema rate predefinito" azioni={<Pulsante piccolo variante="secondario" icona={<Plus className="h-4 w-4" />} disabled={rate.length >= 20}
        onClick={() => cambia({ schemaRate: [...rate, { descrizione: "", percentuale: Math.max(0, 100 - somma.somma) }] })}>Aggiungi rata</Pulsante>}>
        <p className="mb-3 text-sm text-slate-500">Proposto nelle condizioni di pagamento dei nuovi preventivi.</p>
        <div className="space-y-2">
          {rate.map((r, i) => (
            <div key={i} className="flex items-center gap-2">
              <span className="w-6 shrink-0 text-center text-sm text-slate-500">{i + 1}</span>
              <input className="campo min-w-0 flex-1" value={r.descrizione} placeholder="Es. Alla firma" aria-label={`Descrizione rata ${i + 1}`} maxLength={200}
                onChange={(e) => cambiaRata(i, { descrizione: e.target.value })} />
              <div className="w-24 shrink-0 sm:w-28">
                <InputNumero valore={r.percentuale} onCambia={(n) => cambiaRata(i, { percentuale: n ?? 0 })} suffisso="%" aria-label={`Percentuale rata ${i + 1}`} />
              </div>
              <div className="hidden shrink-0 sm:flex">
                <PulsanteIcona etichetta="Sposta su" disabled={i === 0} onClick={() => spostaRata(i, -1)} className="disabled:opacity-30"><ArrowUp className="h-4 w-4" /></PulsanteIcona>
                <PulsanteIcona etichetta="Sposta giù" disabled={i === rate.length - 1} onClick={() => spostaRata(i, 1)} className="disabled:opacity-30"><ArrowDown className="h-4 w-4" /></PulsanteIcona>
              </div>
              <PulsanteIcona etichetta="Togli rata" onClick={() => cambia({ schemaRate: rate.filter((_, j) => j !== i) })}><Trash2 className="h-4 w-4" /></PulsanteIcona>
            </div>
          ))}
          {!rate.length && <p className="text-sm text-slate-500">Nessuna rata: aggiungine almeno una.</p>}
        </div>
        <div className="mt-3">
          {somma.ok ? (
            <p className="text-sm text-emerald-700 dark:text-emerald-400">Totale: {perc(somma.somma)} ✓</p>
          ) : (
            <Avviso tipo="attenzione">La somma delle percentuali è {perc(somma.somma)}: deve fare 100%.</Avviso>
          )}
        </div>
      </Scheda>

      <Scheda titolo="Lavorazioni del sopralluogo → voci del prezzario">
        <p className="mb-4 text-sm text-slate-500">
          Quando si crea un preventivo dalla scheda sopralluogo, per ogni lavorazione spuntata viene proposta la voce scelta qui, con la quantità rilevata.
          L'elenco delle lavorazioni si modifica in Impostazioni › Elenchi.
        </p>
        {elenchi.isLoading ? <Caricamento /> : !lavorazioni.length ? (
          <Avviso>Non ci sono lavorazioni: aggiungile in Impostazioni › Elenchi › Lavorazioni del sopralluogo.</Avviso>
        ) : (
          <div className="space-y-5">
            {gruppi.map(([g, voci]) => (
              <div key={g}>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{g}</p>
                <div className="grid gap-x-4 gap-y-3 md:grid-cols-2">
                  {voci.map((l) => (
                    <SceltaRisorsa key={l.valore} risorsa="prezzario_voci" etichetta={`${l.etichetta}${l.extra?.um ? ` (${l.extra.um})` : ""}`}
                      segnaposto="Cerca la voce di prezzario…" valore={v.mappaLavorazioni[l.valore] ?? null}
                      onCambia={(id) => cambia({ mappaLavorazioni: { ...v.mappaLavorazioni, [l.valore]: id } })} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </Scheda>

      <div className="flex justify-end">{pulsanteSalva}</div>
    </div>
  );
}

export const scheda: SchedaExtra = { valore: "preventivi", etichetta: "Preventivi", permesso: "impostazioni", ordine: 30, Componente: SchedaPreventivi };
