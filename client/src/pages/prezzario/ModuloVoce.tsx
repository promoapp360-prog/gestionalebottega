// Finestra per creare o modificare una voce del prezzario.
// Per chi vede i prezzi interni: prezzo del subappaltatore, ricarico % e margine,
// con ricalcolo immediato (ricarico → prezzo e prezzo → ricarico), come fa anche il server.
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { InputNumero } from "@/components/Campi";
import { AreaTesto, Campo, Finestra, Input, Pulsante, Scelta, useToast } from "@/components/ui";
import { UNITA_MISURA } from "@shared/costanti";
import { marginePrezzario, prezzoDaRicarico, ricaricoDaPrezzi } from "@shared/calcoli";
import { euro } from "@shared/formati";
import type { Categoria, Voce } from "./tipi";

interface Stato {
  categoriaId: number | null; codice: string; descrizione: string; um: string;
  prezzo: number | null; prezzoSub: number | null; ricarico: number | null;
}

export function ModuloVoce({
  aperta, onChiudi, voce, categorie, categoriaIniziale, interni, ordineNuova, onSalvata,
}: {
  aperta: boolean; onChiudi: () => void; voce: Voce | null; categorie: Categoria[]; categoriaIniziale: number | null;
  interni: boolean; ordineNuova: (categoriaId: number) => number; onSalvata: () => void;
}) {
  const toast = useToast();
  const [s, setS] = useState<Stato>(vuoto(null));
  const [attesa, setAttesa] = useState(false);

  useEffect(() => {
    if (!aperta) return;
    setS(voce ? {
      categoriaId: voce.categoriaId, codice: voce.codice ?? "", descrizione: voce.descrizione, um: voce.um,
      prezzo: voce.prezzo, prezzoSub: voce.prezzoSub ?? null, ricarico: voce.ricarico ?? null,
    } : vuoto(categoriaIniziale));
  }, [aperta, voce, categoriaIniziale]);

  const setPrezzo = (prezzo: number | null) =>
    setS((x) => ({ ...x, prezzo, ricarico: x.prezzoSub ? ricaricoDaPrezzi(prezzo, x.prezzoSub) : x.ricarico }));
  const setRicarico = (ricarico: number | null) =>
    setS((x) => ({ ...x, ricarico, prezzo: x.prezzoSub && ricarico !== null ? prezzoDaRicarico(x.prezzoSub, ricarico) : x.prezzo }));
  const setSub = (prezzoSub: number | null) =>
    setS((x) => {
      if (!prezzoSub) return { ...x, prezzoSub, ricarico: null };
      // con un prezzo già indicato si ricalcola il ricarico; altrimenti si usa il ricarico per proporre il prezzo
      if (x.prezzo) return { ...x, prezzoSub, ricarico: ricaricoDaPrezzi(x.prezzo, prezzoSub) };
      if (x.ricarico !== null) return { ...x, prezzoSub, prezzo: prezzoDaRicarico(prezzoSub, x.ricarico) };
      return { ...x, prezzoSub };
    });

  const salva = async () => {
    if (!s.categoriaId) return toast.errore("Scegli la categoria.");
    if (!s.descrizione.trim()) return toast.errore("Scrivi la descrizione della voce.");
    const dati: Record<string, unknown> = {
      categoriaId: s.categoriaId, codice: s.codice.trim() || null, descrizione: s.descrizione.trim(), um: s.um, prezzo: s.prezzo ?? 0,
    };
    if (interni) {
      dati.prezzoSub = s.prezzoSub;
      dati.ricarico = s.prezzoSub ? s.ricarico : null;
    }
    setAttesa(true);
    try {
      if (voce) {
        if (voce.categoriaId !== s.categoriaId) dati.ordine = ordineNuova(s.categoriaId);
        await api.patch(`/api/prezzario_voci/${voce.id}`, dati);
      } else {
        await api.post("/api/prezzario_voci", { ...dati, ordine: ordineNuova(s.categoriaId) });
      }
      toast.ok(voce ? "Voce salvata" : "Voce aggiunta");
      onSalvata();
      onChiudi();
    } catch (e) {
      toast.errore(e);
    } finally {
      setAttesa(false);
    }
  };

  const unita = UNITA_MISURA.includes(s.um) ? UNITA_MISURA : [...UNITA_MISURA, s.um];
  const margine = interni && s.prezzoSub ? marginePrezzario(s.prezzo, s.prezzoSub) : null;

  return (
    <Finestra
      aperta={aperta}
      onChiudi={onChiudi}
      titolo={voce ? "Modifica voce" : "Nuova voce"}
      larga
      piedi={<><Pulsante variante="secondario" onClick={onChiudi}>Annulla</Pulsante><Pulsante onClick={salva} attesa={attesa}>Salva</Pulsante></>}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Scelta etichetta="Categoria *" vuota="Scegli…" opzioni={categorie.map((c) => ({ valore: c.id, etichetta: c.nome }))}
          value={s.categoriaId ?? ""} onChange={(e) => setS({ ...s, categoriaId: e.target.value ? Number(e.target.value) : null })} />
        <Input etichetta="Codice" value={s.codice} onChange={(e) => setS({ ...s, codice: e.target.value })} placeholder="Es. PAV.01" maxLength={100} />
        <AreaTesto className="sm:col-span-2" etichetta="Descrizione *" rows={4} value={s.descrizione} onChange={(e) => setS({ ...s, descrizione: e.target.value })} />
        <Scelta etichetta="Unità di misura" vuota={false} opzioni={unita.map((u) => ({ valore: u, etichetta: u }))} value={s.um} onChange={(e) => setS({ ...s, um: e.target.value })} />
        <Campo etichetta="Prezzo unitario *">
          <InputNumero valore={s.prezzo} onCambia={setPrezzo} suffisso="€" aria-label="Prezzo unitario" />
        </Campo>
      </div>
      {interni && (
        <div className="mt-5 rounded-lg border border-amber-200 bg-amber-50/60 p-3 dark:border-amber-900 dark:bg-amber-950/20">
          <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-amber-800 dark:text-amber-300">Solo uso interno (non compare mai al cliente)</p>
          <div className="grid gap-4 sm:grid-cols-3">
            <Campo etichetta="Prezzo del subappaltatore">
              <InputNumero valore={s.prezzoSub} onCambia={setSub} suffisso="€" aria-label="Prezzo del subappaltatore" />
            </Campo>
            <Campo etichetta="Ricarico" aiuto={s.prezzoSub ? "Cambiandolo si ricalcola il prezzo." : "Indica prima il prezzo del subappaltatore."}>
              <InputNumero valore={s.ricarico} onCambia={setRicarico} suffisso="%" disabled={!s.prezzoSub} aria-label="Ricarico percentuale" />
            </Campo>
            <Campo etichetta="Margine">
              <div className={"campo flex items-center justify-end tabular-nums " + (margine !== null && margine < 0 ? "text-red-600" : "")}>
                {margine === null ? "—" : euro(margine)}
              </div>
            </Campo>
          </div>
        </div>
      )}
    </Finestra>
  );
}

function vuoto(categoriaId: number | null): Stato {
  return { categoriaId, codice: "", descrizione: "", um: "mq", prezzo: null, prezzoSub: null, ricarico: null };
}
