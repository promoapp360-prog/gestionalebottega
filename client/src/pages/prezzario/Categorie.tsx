// Categorie del prezzario: elenco riordinabile e finestre per nome e aumento percentuale dei prezzi.
import { useEffect, useState, type ReactNode } from "react";
import { ElencoOrdinabile } from "@/components/Kanban";
import { InputNumero } from "@/components/Campi";
import { Avviso, Campo, Finestra, Input, Pulsante, Spunta, cx, useConferma } from "@/components/ui";
import { arrotonda } from "@shared/calcoli";
import { euro, perc } from "@shared/formati";
import type { Categoria, Voce } from "./tipi";

export function ElencoCategorie({
  categorie, attiva, onScegli, onOrdina, azioni,
}: {
  categorie: Categoria[]; attiva: number | null; onScegli: (id: number) => void; onOrdina: (ids: number[]) => void;
  azioni: (c: Categoria) => ReactNode;
}) {
  return (
    <ElencoOrdinabile
      elementi={categorie}
      onOrdina={onOrdina}
      riga={(c, maniglia) => (
        <div className={cx("flex items-center gap-1 rounded-lg pr-1", c.id === attiva ? "bg-brand-50 dark:bg-brand-900/30" : "hover:bg-slate-50 dark:hover:bg-slate-800/60")}>
          {maniglia}
          <button type="button" onClick={() => onScegli(c.id)} className={cx("flex min-h-[44px] min-w-0 flex-1 items-center justify-between gap-2 text-left text-sm", c.id === attiva && "font-semibold text-brand-700 dark:text-brand-200")}>
            <span className="truncate">{c.nome}</span>
            <span className="shrink-0 rounded-full bg-slate-100 px-2 text-xs text-slate-500 dark:bg-slate-800">{c.voci}</span>
          </button>
          {azioni(c)}
        </div>
      )}
    />
  );
}

/** Finestra con un solo campo nome (nuova categoria, rinomina). */
export function FinestraNome({ aperta, titolo, iniziale, onChiudi, onSalva }: { aperta: boolean; titolo: string; iniziale: string; onChiudi: () => void; onSalva: (nome: string) => Promise<void> }) {
  const [nome, setNome] = useState(iniziale);
  const [attesa, setAttesa] = useState(false);
  useEffect(() => { if (aperta) setNome(iniziale); }, [aperta, iniziale]);
  const salva = async () => {
    if (!nome.trim()) return;
    setAttesa(true);
    try {
      await onSalva(nome.trim());
      onChiudi();
    } catch {
      /* errore già mostrato */
    } finally {
      setAttesa(false);
    }
  };
  return (
    <Finestra aperta={aperta} onChiudi={onChiudi} titolo={titolo}
      piedi={<><Pulsante variante="secondario" onClick={onChiudi}>Annulla</Pulsante><Pulsante onClick={salva} attesa={attesa} disabled={!nome.trim()}>Salva</Pulsante></>}>
      <form onSubmit={(e) => { e.preventDefault(); salva(); }}>
        <Input etichetta="Nome della categoria" value={nome} onChange={(e) => setNome(e.target.value)} autoFocus maxLength={200} />
      </form>
    </Finestra>
  );
}

/** Aumento (o riduzione) percentuale di tutti i prezzi di una categoria, con conferma. */
export function FinestraAumento({
  categoria, voci, interni, onChiudi, onApplica,
}: {
  categoria: Categoria | null; voci: Voce[]; interni: boolean; onChiudi: () => void;
  onApplica: (percentuale: number, anchePrezzoSub: boolean) => Promise<void>;
}) {
  const conferma = useConferma();
  const [p, setP] = useState<number | null>(null);
  const [sub, setSub] = useState(true);
  const [attesa, setAttesa] = useState(false);
  useEffect(() => { if (categoria) { setP(null); setSub(true); } }, [categoria]);
  if (!categoria) return null;
  const esempio = voci.find((v) => v.prezzo > 0) ?? voci[0];
  const valido = p !== null && p !== 0 && p >= -90 && p <= 1000;
  const fattore = 1 + (p ?? 0) / 100;

  const applica = async () => {
    if (!valido) return;
    const ok = await conferma({
      titolo: p! > 0 ? "Aumentare i prezzi?" : "Ridurre i prezzi?",
      testo: (
        <>
          I prezzi delle <strong>{voci.length} voci</strong> di <strong>{categoria.nome}</strong> verranno {p! > 0 ? "aumentati" : "ridotti"} del <strong>{perc(Math.abs(p!))}</strong>
          {interni && sub ? ", compreso il prezzo del subappaltatore" : ""}. I preventivi già fatti non cambiano.
        </>
      ),
      conferma: "Applica",
    });
    if (!ok) return;
    setAttesa(true);
    try {
      await onApplica(p!, interni && sub);
      onChiudi();
    } catch {
      /* errore già mostrato */
    } finally {
      setAttesa(false);
    }
  };

  return (
    <Finestra aperta onChiudi={onChiudi} titolo={`Aumenta i prezzi: ${categoria.nome}`}
      piedi={<><Pulsante variante="secondario" onClick={onChiudi}>Annulla</Pulsante><Pulsante onClick={applica} attesa={attesa} disabled={!valido || !voci.length}>Applica</Pulsante></>}>
      <div className="space-y-4">
        <Campo etichetta="Percentuale di aumento" aiuto="Per ridurre i prezzi scrivi un numero negativo (es. -5).">
          <InputNumero valore={p} onCambia={setP} suffisso="%" autoFocus aria-label="Percentuale di aumento" />
        </Campo>
        {interni && <Spunta etichetta="Aumenta anche il prezzo del subappaltatore (il ricarico resta uguale)" checked={sub} onChange={setSub} />}
        {!voci.length && <Avviso tipo="attenzione">Questa categoria non ha voci.</Avviso>}
        {valido && esempio && (
          <Avviso>
            Esempio: «{esempio.descrizione.slice(0, 60)}» passa da {euro(esempio.prezzo)} a <strong>{euro(arrotonda(esempio.prezzo * fattore))}</strong>
            {interni && sub && esempio.prezzoSub ? <> (subappaltatore da {euro(esempio.prezzoSub)} a {euro(arrotonda(esempio.prezzoSub * fattore))})</> : null}.
          </Avviso>
        )}
      </div>
    </Finestra>
  );
}
