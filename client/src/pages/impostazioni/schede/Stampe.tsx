// Impostazioni > Stampe e documenti: personalizzazione di ogni tipo di stampa con anteprima PDF immediata
// (generata dal server con la configurazione non ancora salvata, su un documento d'esempio).
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Eye, RefreshCw } from "lucide-react";
import { api, useDato } from "@/lib/api";
import {
  AreaTesto, Avviso, Caricamento, Campo, Errore, Etichetta, Input, Interruttore, Pulsante, Scelta, Scheda, Spunta, useConferma, useRitardato, useToast,
} from "@/components/ui";
import type { ConfigStampa } from "@shared/config";
import { TIPI_STAMPA } from "@shared/costanti";
import type { SchedaExtra } from "../extra";

const COLONNE: { k: keyof ConfigStampa["colonne"]; etichetta: string }[] = [
  { k: "codice", etichetta: "Codice" },
  { k: "um", etichetta: "Unità di misura" },
  { k: "quantita", etichetta: "Quantità" },
  { k: "prezzo", etichetta: "Prezzo unitario" },
  { k: "totale", etichetta: "Totale riga" },
];

async function creaAnteprima(tipo: string, cfg: ConfigStampa): Promise<string> {
  let r: Response;
  try {
    r = await fetch(`/api/impostazioni/stampe/${tipo}/anteprima`, {
      method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cfg),
    });
  } catch {
    throw new Error("Connessione assente. Controlla la rete e riprova.");
  }
  if (!r.ok) {
    const j = await r.json().catch(() => null);
    throw new Error(j?.errore || "Non è stato possibile creare l'anteprima.");
  }
  return URL.createObjectURL(await r.blob());
}

function SchedaStampe() {
  const qc = useQueryClient();
  const toast = useToast();
  const conferma = useConferma();
  const [tipo, setTipo] = useState<string>(TIPI_STAMPA[0].valore);
  const q = useDato<ConfigStampa>(`/api/impostazioni/stampe/${tipo}`, ["impostazioni", "stampe", tipo]);
  const [v, setV] = useState<ConfigStampa | null>(null);
  const [modificato, setModificato] = useState(false);
  const [attesa, setAttesa] = useState(false);
  // anteprima nel riquadro (computer)
  const [pannello, setPannello] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const [generando, setGenerando] = useState(false);
  const [erroreAnteprima, setErroreAnteprima] = useState<string | null>(null);
  const richiesta = useRef(0);

  useEffect(() => { if (q.data) { setV(q.data); setModificato(false); } }, [q.data]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  // ogni modifica rigenera l'anteprima nel riquadro (con un piccolo ritardo mentre si scrive)
  const chiave = useRitardato(v ? `${tipo}|${JSON.stringify(v)}` : "", 700);
  useEffect(() => {
    if (!pannello || !chiave) return;
    const [t, json] = [chiave.slice(0, chiave.indexOf("|")), chiave.slice(chiave.indexOf("|") + 1)];
    const n = ++richiesta.current;
    setGenerando(true);
    creaAnteprima(t, JSON.parse(json))
      .then((u) => {
        if (n !== richiesta.current) return URL.revokeObjectURL(u);
        setUrl(u);
        setErroreAnteprima(null);
      })
      .catch((e) => n === richiesta.current && setErroreAnteprima(e.message))
      .finally(() => n === richiesta.current && setGenerando(false));
  }, [pannello, chiave]);

  if (q.error) return <Errore errore={q.error} />;
  if (!v) return <Caricamento />;

  const cambia = (p: Partial<ConfigStampa>) => { setV({ ...v, ...p }); setModificato(true); };
  const cambiaTipo = async (t: string) => {
    if (t === tipo) return;
    if (modificato && !(await conferma({ titolo: "Modifiche non salvate", testo: "Hai modificato questa stampa senza salvare. Vuoi lasciare le modifiche?", conferma: "Lascia le modifiche" }))) return;
    setV(null);
    setModificato(false);
    setTipo(t);
  };

  const salva = async () => {
    setAttesa(true);
    try {
      const r = await api.put<ConfigStampa>(`/api/impostazioni/stampe/${tipo}`, v);
      qc.setQueryData(["impostazioni", "stampe", tipo], r);
      setV(r);
      setModificato(false);
      toast.ok("Impostazioni di stampa salvate");
    } catch (e) {
      toast.errore(e);
    } finally {
      setAttesa(false);
    }
  };

  const apriAnteprima = async () => {
    if (window.matchMedia("(min-width: 1024px)").matches) {
      setPannello(true);
      return;
    }
    // telefono e tablet: il PDF si apre in una nuova scheda (la finestra si apre subito per non essere bloccata)
    const w = window.open("", "_blank");
    try {
      const u = await creaAnteprima(tipo, v);
      if (w) w.location.href = u;
      else window.location.href = u;
    } catch (e) {
      w?.close();
      toast.errore(e);
    }
  };

  const colori = /^#[0-9a-fA-F]{6}$/.test(v.colore);
  const nomeTipo = TIPI_STAMPA.find((t) => t.valore === tipo)?.etichetta ?? tipo;

  const modulo = (
    <div className="space-y-4">
      <Scheda>
        <div className="flex flex-wrap items-end gap-3">
          <Scelta className="min-w-[220px] flex-1" etichetta="Tipo di stampa" vuota={false} value={tipo} onChange={(e) => cambiaTipo(e.target.value)}
            opzioni={TIPI_STAMPA.map((t) => ({ valore: t.valore, etichetta: t.etichetta }))} />
          <div className="flex flex-wrap items-center gap-2">
            {modificato && <Etichetta colore="giallo">Modifiche non salvate</Etichetta>}
            <Pulsante variante="secondario" icona={<Eye className="h-4 w-4" />} onClick={apriAnteprima}>Anteprima PDF</Pulsante>
            <Pulsante onClick={salva} attesa={attesa} disabled={!modificato || !colori}>Salva</Pulsante>
          </div>
        </div>
      </Scheda>

      <Scheda titolo="Aspetto">
        <div className="space-y-3">
          <Interruttore etichetta="Mostra il logo" aiuto="Il logo si carica in Impostazioni › Dati aziendali." checked={v.logo} onChange={(b) => cambia({ logo: b })} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Scelta etichetta="Posizione del logo e dei dati aziendali" vuota={false} value={v.posizioneLogo}
              onChange={(e) => cambia({ posizioneLogo: e.target.value as ConfigStampa["posizioneLogo"] })}
              opzioni={[{ valore: "sinistra", etichetta: "Logo a sinistra" }, { valore: "centro", etichetta: "Logo al centro" }, { valore: "destra", etichetta: "Logo a destra" }]} />
            <Campo etichetta="Colore principale" aiuto="Titoli, righe e intestazioni delle tabelle." errore={colori ? undefined : "Scrivi il colore nel formato #3d52a0"}>
              <div className="flex items-center gap-2">
                <input type="color" className="h-11 w-14 shrink-0 cursor-pointer rounded-lg border border-slate-300 bg-white p-1 dark:border-slate-700 dark:bg-slate-900"
                  value={colori ? v.colore : "#3d52a0"} onChange={(e) => cambia({ colore: e.target.value })} aria-label="Scegli il colore" />
                <input className="campo font-mono" value={v.colore} maxLength={7} onChange={(e) => cambia({ colore: e.target.value.trim() })} aria-label="Codice del colore" />
              </div>
            </Campo>
          </div>
          <AreaTesto etichetta="Intestazione" aiuto="Testo aggiuntivo sotto i dati aziendali, su ogni pagina." rows={2} value={v.intestazione} maxLength={2000} onChange={(e) => cambia({ intestazione: e.target.value })} />
          <Input etichetta="Piè di pagina" aiuto="Una riga in fondo a ogni pagina, accanto al numero di pagina." value={v.piePagina} maxLength={2000} onChange={(e) => cambia({ piePagina: e.target.value })} />
        </div>
      </Scheda>

      <Scheda titolo="Testi">
        <div className="space-y-3">
          <AreaTesto etichetta="Testo introduttivo" rows={3} value={v.introduzione} maxLength={5000} onChange={(e) => cambia({ introduzione: e.target.value })} />
          <AreaTesto etichetta="Condizioni generali" rows={6} value={v.condizioni} maxLength={20000} onChange={(e) => cambia({ condizioni: e.target.value })} />
          <AreaTesto etichetta="Note legali" aiuto="In piccolo alla fine del documento (es. informativa privacy, foro competente)." rows={3} value={v.noteLegali} maxLength={10000} onChange={(e) => cambia({ noteLegali: e.target.value })} />
        </div>
      </Scheda>

      <Scheda titolo="Firme">
        <div className="space-y-2">
          <Interruttore etichetta="Spazi per le firme" aiuto="Firma del cliente e firma dell'azienda in fondo al documento." checked={v.firma} onChange={(b) => cambia({ firma: b })} />
          <Interruttore etichetta="Inserisci l'immagine della firma aziendale" aiuto="La firma si carica in Impostazioni › Dati aziendali." checked={v.firmaAzienda} disabled={!v.firma} onChange={(b) => cambia({ firmaAzienda: b })} />
        </div>
      </Scheda>

      <Scheda titolo="Tabella delle voci">
        <p className="mb-2 text-sm text-slate-500">Colonne da mostrare (la descrizione c'è sempre):</p>
        <div className="grid gap-x-4 sm:grid-cols-2">
          {COLONNE.map((c) => (
            <Spunta key={c.k} etichetta={c.etichetta} checked={!!v.colonne[c.k]} onChange={(b) => cambia({ colonne: { ...v.colonne, [c.k]: b } })} />
          ))}
        </div>
        <div className="mt-3 space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          <Interruttore etichetta="Solo i totali di sezione" aiuto="Nasconde le singole voci con i prezzi e mostra un totale per ogni sezione." checked={v.soloTotaliSezione} onChange={(b) => cambia({ soloTotaliSezione: b })} />
          <Interruttore etichetta="Mostra lo sconto" aiuto="Se spento, nel riepilogo non compaiono la riga dello sconto e l'imponibile scontato." checked={v.mostraSconto} onChange={(b) => cambia({ mostraSconto: b })} />
        </div>
      </Scheda>

      <div className="flex justify-end gap-2 lg:hidden">
        <Pulsante variante="secondario" icona={<Eye className="h-4 w-4" />} onClick={apriAnteprima}>Anteprima PDF</Pulsante>
        <Pulsante onClick={salva} attesa={attesa} disabled={!modificato || !colori}>Salva</Pulsante>
      </div>
    </div>
  );

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      {modulo}
      <div className="hidden lg:block">
        <div className="sticky top-4">
          <Scheda titolo={`Anteprima: ${nomeTipo}`} corpo={false}
            azioni={pannello ? (
              <>
                {generando && <RefreshCw className="h-4 w-4 animate-spin text-slate-400" aria-label="Aggiornamento in corso" />}
                {url && <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2 text-sm font-medium text-brand-600 hover:bg-slate-50 dark:hover:bg-slate-800"><ExternalLink className="h-4 w-4" /> Apri in una nuova scheda</a>}
              </>
            ) : undefined}>
            {!pannello ? (
              <div className="flex h-[70vh] flex-col items-center justify-center gap-3 p-6 text-center">
                <p className="text-sm text-slate-500">L'anteprima mostra un documento d'esempio con le impostazioni che stai scegliendo, anche prima di salvarle.</p>
                <Pulsante icona={<Eye className="h-4 w-4" />} onClick={() => setPannello(true)}>Mostra l'anteprima</Pulsante>
              </div>
            ) : erroreAnteprima ? (
              <div className="p-4"><Avviso tipo="attenzione">{erroreAnteprima}</Avviso></div>
            ) : url ? (
              <iframe title={`Anteprima ${nomeTipo}`} src={url} className="h-[78vh] w-full rounded-b-xl" />
            ) : (
              <Caricamento testo="Preparo l'anteprima…" />
            )}
          </Scheda>
        </div>
      </div>
    </div>
  );
}

export const scheda: SchedaExtra = { valore: "stampe", etichetta: "Stampe e documenti", permesso: "impostazioni", ordine: 40, Componente: SchedaStampe };
