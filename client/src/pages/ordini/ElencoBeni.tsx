// Elenco con foto e scadenze per mezzi e attrezzature: filtri rapidi, avvisi a 60 e 30 giorni,
// scheda con dati, scadenze (con documento allegato), foto e documenti.
import { useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, ImageOff, Plus, Search, Trash2 } from "lucide-react";
import { api, qs, scarica } from "@/lib/api";
import { useSessione } from "@/lib/sessione";
import { useParametro } from "@/lib/url";
import { ModuloRisorsa, valoriPredefiniti } from "@/components/Campi";
import { Allegati } from "@/components/Allegati";
import { EtichettaScadenza, Scadenze } from "@/components/Scadenze";
import { Avviso, Caricamento, Errore, Etichetta, Finestra, Intestazione, Menu, Pulsante, Scelta, VoceMenu, Vuoto, cx, useConferma, useRitardato, useToast } from "@/components/ui";
import { RISORSE } from "@shared/risorse";
import { TIPI_SCADENZA, etichetta, type Opzione } from "@shared/costanti";
import * as F from "@shared/formati";

export interface FiltroRapido { valore: string; etichetta: string }
interface Bene {
  id: number; nome: string; stato: string | null; posizione: string | null; proprieta: string | null; cantiere: string | null; fotoId: number | null;
  prossimaScadenza: { tipo: string; data: string } | null; scadenze: { id: number; tipo: string; data: string; descrizione: string | null }[];
  [k: string]: any;
}

const COLORI_STATO: Record<string, string> = { disponibile: "verde", in_uso: "blu", officina: "giallo", fermo: "rosso", riparazione: "giallo", rotta: "rosso" };

export function ElencoBeni({
  tipo, titolo, sottotitolo, filtriRapidi, filtriTendina, righeInfo, cartelleDocumenti, azioniExtra, testoVuoto,
}: {
  tipo: "mezzi" | "attrezzature";
  titolo: string;
  sottotitolo: string;
  filtriRapidi: FiltroRapido[];
  filtriTendina: { chiave: string; etichetta: string; opzioni: Opzione[] }[];
  righeInfo: (b: Bene) => ReactNode;
  cartelleDocumenti: { categoria: string; titolo: string }[];
  azioniExtra?: ReactNode;
  testoVuoto: string;
}) {
  const def = RISORSE[tipo];
  const qc = useQueryClient();
  const toast = useToast();
  const conferma = useConferma();
  const { puo } = useSessione();
  const puoScrivere = puo(def.scrivi);
  const [filtro, setFiltro] = useParametro("filtro", "");
  const [testo, setTesto] = useState("");
  const q = useRitardato(testo);
  const [tendine, setTendine] = useState<Record<string, string>>({});
  const [aperto, setAperto] = useState<Record<string, any> | null>(null);
  const [salvando, setSalvando] = useState(false);
  const p = { q, filtro, ...tendine };
  const r = useQuery<{ righe: Bene[]; totale: number; conteggi: Record<string, number>; avvisi: { scadute: number; entro30: number; entro60: number }; relazioni: any }>({
    queryKey: ["beni", tipo, p], queryFn: () => api.get(`/api/magazzino/beni/${tipo}${qs(p)}`), placeholderData: (x) => x,
  });
  const aggiorna = () => {
    qc.invalidateQueries({ queryKey: ["beni", tipo] });
    qc.invalidateQueries({ queryKey: [tipo] });
  };
  const chiudi = () => {
    setAperto(null);
    aggiorna();
  };
  const salva = async (chiudiDopo: boolean) => {
    if (!aperto) return;
    const { id, creatoIl, modificatoIl, eliminatoIl, creatoDa, _relazioni, fotoId, cantiere, scadenze, prossimaScadenza, ...dati } = aperto;
    setSalvando(true);
    try {
      const x = id ? await api.patch(`/api/${tipo}/${id}`, dati) : await api.post(`/api/${tipo}`, dati);
      toast.ok("Salvato");
      aggiorna();
      if (chiudiDopo) setAperto(null);
      else setAperto({ ...aperto, ...x });
    } catch (e) {
      toast.errore(e);
    } finally {
      setSalvando(false);
    }
  };
  const elimina = async () => {
    if (!aperto?.id) return;
    if (!(await conferma({ titolo: `Eliminare «${aperto.nome}»?`, testo: "Finirà nel cestino: potrai ripristinarlo entro 30 giorni.", conferma: "Elimina", pericolo: true }))) return;
    try {
      await api.del(`/api/${tipo}/${aperto.id}`);
      toast.ok("Spostato nel cestino");
      chiudi();
    } catch (e) {
      toast.errore(e);
    }
  };
  const esporta = (formato: string) => scarica(`/api/${tipo}/esporta${qs({ formato, q })}`);
  const av = r.data?.avvisi;

  return (
    <div>
      <Intestazione titolo={titolo} sottotitolo={r.data ? `${r.data.totale} in elenco · ${sottotitolo}` : sottotitolo}
        azioni={
          <>
            {azioniExtra}
            <Menu pulsante={(apri) => <Pulsante variante="secondario" icona={<Download className="h-4 w-4" />} onClick={apri}>Esporta</Pulsante>}>
              {(c) => (<><VoceMenu onClick={() => { esporta("xlsx"); c(); }}>Excel (.xlsx)</VoceMenu><VoceMenu onClick={() => { esporta("csv"); c(); }}>CSV</VoceMenu></>)}
            </Menu>
            {puoScrivere && <Pulsante icona={<Plus className="h-4 w-4" />} onClick={() => setAperto(valoriPredefiniti(tipo))}>Nuovo</Pulsante>}
          </>
        } />

      {av && av.scadute + av.entro30 + av.entro60 > 0 && (
        <div className="mb-3">
          <Avviso tipo="attenzione">
            Scadenze da controllare:{" "}
            {[av.scadute && `${av.scadute} scadut${av.scadute === 1 ? "a" : "e"}`, av.entro30 && `${av.entro30} entro 30 giorni`, av.entro60 && `${av.entro60} entro 60 giorni`].filter(Boolean).join(", ")}.{" "}
            {filtro !== "scadenze" && <button type="button" className="font-medium underline" onClick={() => setFiltro("scadenze")}>Mostrale</button>}
          </Avviso>
        </div>
      )}

      <div className="scorri-x -mx-1 mb-3 flex gap-2 overflow-x-auto px-1 pb-1">
        {[{ valore: "", etichetta: "Tutti" }, ...filtriRapidi].map((f) => (
          <button key={f.valore} type="button" onClick={() => setFiltro(f.valore)}
            className={cx("inline-flex min-h-[40px] shrink-0 items-center gap-2 rounded-full border px-3 text-sm font-medium",
              filtro === f.valore ? "border-brand-500 bg-brand-500 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200")}>
            {f.etichetta}
            {f.valore && r.data?.conteggi[f.valore] !== undefined && <span className={cx("rounded-full px-1.5 text-xs", filtro === f.valore ? "bg-white/20" : "bg-slate-100 dark:bg-slate-800")}>{r.data.conteggi[f.valore]}</span>}
          </button>
        ))}
      </div>

      <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <div className="relative sm:col-span-2 lg:col-span-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="campo pl-9" placeholder="Cerca…" value={testo} onChange={(e) => setTesto(e.target.value)} aria-label="Cerca" />
        </div>
        {filtriTendina.map((f) => (
          <Scelta key={f.chiave} aria-label={f.etichetta} vuota={`${f.etichetta}: tutti`} opzioni={f.opzioni} value={tendine[f.chiave] ?? ""}
            onChange={(e) => setTendine({ ...tendine, [f.chiave]: e.target.value })} />
        ))}
      </div>

      {r.isLoading && <Caricamento />}
      {r.error && <Errore errore={r.error} />}
      {r.data?.righe.length === 0 && (
        <div className="scheda">
          <Vuoto titolo={q || filtro || Object.values(tendine).some(Boolean) ? "Nessun risultato" : `Nessun elemento in ${titolo.toLowerCase()}`}
            testo={q || filtro ? "Prova a cambiare la ricerca o il filtro." : testoVuoto}
            azione={puoScrivere && !q && !filtro ? <Pulsante icona={<Plus className="h-4 w-4" />} onClick={() => setAperto(valoriPredefiniti(tipo))}>Aggiungi</Pulsante> : undefined} />
        </div>
      )}
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {r.data?.righe.map((b) => (
          <li key={b.id}>
            <button type="button" onClick={() => setAperto({ ...b })} className="scheda flex h-full w-full gap-3 p-3 text-left hover:border-brand-300">
              {b.fotoId ? (
                <img src={`/api/file/${b.fotoId}`} alt={b.nome} loading="lazy" className="h-20 w-20 shrink-0 rounded-lg object-cover" />
              ) : (
                <span className="flex h-20 w-20 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-400 dark:bg-slate-800"><ImageOff className="h-6 w-6" /></span>
              )}
              <span className="min-w-0 flex-1">
                <span className="flex items-start justify-between gap-2">
                  <span className="font-semibold">{b.nome}</span>
                  {b.stato && <Etichetta colore={COLORI_STATO[b.stato] ?? "grigio"}>{etichetta(def.campi.find((c) => c.chiave === "stato")?.opzioni ?? [], b.stato)}</Etichetta>}
                </span>
                <span className="block text-sm text-slate-500">{righeInfo(b)}</span>
                {b.prossimaScadenza ? (
                  <span className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
                    <EtichettaScadenza data={b.prossimaScadenza.data} />
                    <span className="text-slate-500">{etichetta(TIPI_SCADENZA, b.prossimaScadenza.tipo)} · {F.data(b.prossimaScadenza.data)}</span>
                  </span>
                ) : <span className="mt-1.5 block text-xs text-slate-400">Nessuna scadenza aperta</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>

      <Finestra aperta={!!aperto} onChiudi={chiudi} larga titolo={aperto?.id ? aperto.nome : `Nuovo: ${def.singolare.toLowerCase()}`}
        piedi={
          <>
            {aperto?.id && puoScrivere && <Pulsante variante="fantasma" className="mr-auto text-red-600" icona={<Trash2 className="h-4 w-4" />} onClick={elimina}>Elimina</Pulsante>}
            <Pulsante variante="secondario" onClick={chiudi}>Chiudi</Pulsante>
            {!aperto?.id && puoScrivere && <Pulsante variante="secondario" onClick={() => salva(false)} attesa={salvando}>Salva e continua</Pulsante>}
            {puoScrivere && <Pulsante onClick={() => salva(true)} attesa={salvando}>Salva</Pulsante>}
          </>
        }>
        {aperto && (
          <div className="space-y-6">
            <fieldset disabled={!puoScrivere} className="contents">
              <ModuloRisorsa nome={tipo} valori={aperto} onCambia={setAperto} relazioni={aperto._relazioni ?? r.data?.relazioni} />
            </fieldset>
            {aperto.id ? (
              <>
                <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
                  <Allegati tipoEntita={tipo} idEntita={aperto.id} categoria="foto" titolo="Foto" sola_lettura={!puoScrivere} />
                </div>
                <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
                  <Scadenze tipoEntita={tipo} idEntita={aperto.id} tipi={def.scadenze ?? []} />
                  <p className="mt-1 text-xs text-slate-500">Avviso automatico a 60 e 30 giorni. Apri una scadenza per allegare il documento (polizza, libretto, certificato…).</p>
                </div>
                {cartelleDocumenti.map((c) => (
                  <div key={c.categoria} className="border-t border-slate-100 pt-4 dark:border-slate-800">
                    <Allegati tipoEntita={tipo} idEntita={aperto.id} categoria={c.categoria} titolo={c.titolo} sola_lettura={!puoScrivere} compatto />
                  </div>
                ))}
              </>
            ) : <p className="text-xs text-slate-500">Dopo il primo salvataggio potrai aggiungere foto, scadenze e documenti.</p>}
          </div>
        )}
      </Finestra>
    </div>
  );
}
