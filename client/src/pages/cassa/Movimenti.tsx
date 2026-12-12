import { useState } from "react";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { Link2, Pencil, Plus, Search, Trash2, Upload, X } from "lucide-react";
import { api, qs } from "@/lib/api";
import { InputNumero, ModuloRisorsa, SceltaRisorsa, useElenchi } from "@/components/Campi";
import { ImportaFile, type CampoImport } from "@/components/Comuni";
import {
  Avviso, Campo, Caricamento, Errore, Etichetta, Finestra, Pulsante, PulsanteIcona, Scelta, Scheda, Vuoto, cx, useConferma, useRitardato, useToast,
} from "@/components/ui";
import { data as fData, euro } from "@shared/formati";
import { Importo, oggiIso, useAggiornaCassa, usePanoramica, type Conto } from "./comuni";

const CAMPI_IMPORT: CampoImport[] = [
  { chiave: "data", etichetta: "Data", obbligatorio: true, tipo: "data", sinonimi: ["data contabile", "data operazione", "data valuta", "data registrazione"] },
  { chiave: "descrizione", etichetta: "Descrizione", sinonimi: ["causale", "descrizione operazione", "dettagli", "operazione"] },
  { chiave: "importo", etichetta: "Importo (con segno)", tipo: "numero", sinonimi: ["importo", "ammontare", "euro"] },
  { chiave: "dare", etichetta: "Dare / addebiti (uscite)", tipo: "numero", sinonimi: ["dare", "addebiti", "uscite", "addebito"] },
  { chiave: "avere", etichetta: "Avere / accrediti (entrate)", tipo: "numero", sinonimi: ["avere", "accrediti", "entrate", "accredito"] },
  { chiave: "categoria", etichetta: "Categoria", sinonimi: ["categoria"] },
];

interface FiltriMov { contoId: string; categoria: string; cantiereId: number | null; da: string; a: string; tipo: string; stato: string }
const FILTRI_VUOTI: FiltriMov = { contoId: "", categoria: "", cantiereId: null, da: "", a: "", tipo: "", stato: "" };

export function Movimenti() {
  const pan = usePanoramica();
  const elenchi = useElenchi();
  const toast = useToast();
  const conferma = useConferma();
  const aggiorna = useAggiornaCassa();
  const [filtri, setFiltri] = useState<FiltriMov>(FILTRI_VUOTI);
  const [testo, setTesto] = useState("");
  const q = useRitardato(testo);
  const [pagina, setPagina] = useState(1);
  const [modulo, setModulo] = useState<Record<string, any> | null>(null);
  const [segno, setSegno] = useState<1 | -1>(-1);
  const [attesa, setAttesa] = useState(false);
  const [importa, setImporta] = useState(false);
  const [contoImport, setContoImport] = useState("");

  const parametri = { ...filtri, cantiereId: filtri.cantiereId ?? "", q, pagina, perPagina: 50 };
  const elenco = useQuery<any>({
    queryKey: ["cassa", "movimenti", parametri],
    queryFn: () => api.get(`/api/cassa/movimenti${qs(parametri)}`),
    placeholderData: keepPreviousData,
  });
  const conti: Conto[] = pan.data?.conti ?? [];
  const opzioniConti = conti.map((c) => ({ valore: String(c.id), etichetta: c.nome }));
  const categorie = (elenchi.data?.categorie_movimenti ?? []).map((v) => ({ valore: v.etichetta, etichetta: v.etichetta }));
  const cambia = (k: keyof FiltriMov, v: any) => { setFiltri({ ...filtri, [k]: v }); setPagina(1); };
  const filtriAttivi = Object.entries(filtri).some(([, v]) => v) || !!testo;

  const nuovo = () => {
    setSegno(-1);
    setModulo({ contoId: conti.length === 1 ? conti[0].id : filtri.contoId ? Number(filtri.contoId) : null, data: oggiIso(), importoAssoluto: null });
  };
  const apri = (r: any) => {
    setSegno(Number(r.importo) < 0 ? -1 : 1);
    setModulo({ ...r, importoAssoluto: Math.abs(Number(r.importo)) });
  };

  const salva = async () => {
    if (!modulo) return;
    if (!modulo.importoAssoluto) return toast.errore("Scrivi l'importo.");
    setAttesa(true);
    try {
      const dati = {
        contoId: modulo.contoId, data: modulo.data, descrizione: modulo.descrizione ?? null, categoria: modulo.categoria ?? null,
        cantiereId: modulo.cantiereId ?? null, importo: segno * Math.abs(modulo.importoAssoluto),
      };
      if (modulo.id) await api.patch(`/api/movimenti/${modulo.id}`, dati);
      else await api.post("/api/movimenti", dati);
      toast.ok("Movimento salvato");
      setModulo(null);
      aggiorna();
    } catch (e) {
      toast.errore(e);
    } finally {
      setAttesa(false);
    }
  };

  const elimina = async (r: any) => {
    const ok = await conferma({
      titolo: "Eliminare il movimento?",
      testo: <>
        <p>{fData(r.data)} · {r.descrizione || "senza descrizione"} · <strong>{euro(r.importo)}</strong></p>
        {r.abbinamento && <p className="mt-2">È abbinato a <strong>{r.abbinamento}</strong>: l'abbinamento verrà annullato e tornerà da pagare.</p>}
        <p className="mt-2">Potrai ripristinarlo dal cestino entro 30 giorni.</p>
      </>,
      conferma: "Elimina", pericolo: true,
    });
    if (!ok) return;
    try {
      await api.del(`/api/movimenti/${r.id}`);
      toast.ok("Movimento eliminato");
      aggiorna();
    } catch (e) {
      toast.errore(e);
    }
  };

  const confermaImport = async (righe: Record<string, any>[]) => {
    if (!contoImport) throw new Error("Scegli il conto su cui importare i movimenti.");
    const r = await api.post<{ importati: number; doppioni: number; scartati: number }>("/api/cassa/importa", { contoId: Number(contoImport), righe });
    toast.info(`${r.importati} movimenti nuovi, ${r.doppioni} doppioni scartati${r.scartati ? `, ${r.scartati} righe non valide` : ""}`);
    aggiorna();
  };

  if (pan.isLoading) return <Caricamento />;
  if (pan.error) return <Errore errore={pan.error} />;
  if (!conti.length) {
    return <Scheda><Vuoto titolo="Prima crea un conto" testo="I movimenti appartengono a un conto (banca o cassa contanti). Aggiungilo dalla scheda Conti." /></Scheda>;
  }

  const righe: any[] = elenco.data?.righe ?? [];
  const totale = elenco.data?.totale ?? 0;
  const pagine = Math.max(1, Math.ceil(totale / 50));
  const nomeConto = (id: number) => conti.find((c) => c.id === id)?.nome ?? "";
  const nomeCantiere = (id: number | null) => (id ? elenco.data?.relazioni?.cantiereId?.[id] ?? "" : "");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="campo pl-9" placeholder="Cerca descrizione, categoria, importo" value={testo} onChange={(e) => { setTesto(e.target.value); setPagina(1); }} aria-label="Cerca" />
        </div>
        <div className="flex flex-wrap gap-2">
          <Pulsante variante="secondario" icona={<Upload className="h-4 w-4" />} onClick={() => { setContoImport(filtri.contoId || (conti.length === 1 ? String(conti[0].id) : "")); setImporta(true); }}>Importa dalla banca</Pulsante>
          <Pulsante icona={<Plus className="h-4 w-4" />} onClick={nuovo}>Nuovo movimento</Pulsante>
        </div>
      </div>

      <Scheda>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
          <Scelta etichetta="Conto" vuota="Tutti" opzioni={opzioniConti} value={filtri.contoId} onChange={(e) => cambia("contoId", e.target.value)} />
          <Scelta etichetta="Categoria" vuota="Tutte" opzioni={[...categorie, { valore: "__nessuna", etichetta: "Senza categoria" }]} value={filtri.categoria} onChange={(e) => cambia("categoria", e.target.value)} />
          <div className="col-span-2 md:col-span-2 xl:col-span-1"><SceltaRisorsa risorsa="cantieri" etichetta="Cantiere" valore={filtri.cantiereId} onCambia={(id) => cambia("cantiereId", id)} segnaposto="Tutti" /></div>
          <Campo etichetta="Dal"><input type="date" className="campo" value={filtri.da} onChange={(e) => cambia("da", e.target.value)} /></Campo>
          <Campo etichetta="Al"><input type="date" className="campo" value={filtri.a} onChange={(e) => cambia("a", e.target.value)} /></Campo>
          <Scelta etichetta="Tipo" vuota="Entrate e uscite" opzioni={[{ valore: "entrate", etichetta: "Solo entrate" }, { valore: "uscite", etichetta: "Solo uscite" }]} value={filtri.tipo} onChange={(e) => cambia("tipo", e.target.value)} />
          <Scelta etichetta="Abbinamento" vuota="Tutti" opzioni={[{ valore: "non_abbinati", etichetta: "Non abbinati" }, { valore: "abbinati", etichetta: "Abbinati a rata/fattura" }]} value={filtri.stato} onChange={(e) => cambia("stato", e.target.value)} />
        </div>
        {filtriAttivi && <button className="mt-3 inline-flex min-h-[36px] items-center gap-1 text-sm text-brand-600" onClick={() => { setFiltri(FILTRI_VUOTI); setTesto(""); setPagina(1); }}><X className="h-4 w-4" /> Togli i filtri</button>}
      </Scheda>

      {elenco.error ? <Errore errore={elenco.error} /> : elenco.isLoading ? <Caricamento /> : !righe.length ? (
        <Scheda>
          <Vuoto titolo={filtriAttivi ? "Nessun movimento con questi filtri" : "Nessun movimento"}
            testo={filtriAttivi ? "Prova a cambiare o togliere i filtri." : "Importa l'estratto conto dal file della banca (CSV o Excel) oppure inserisci i movimenti a mano."}
            azione={!filtriAttivi && <Pulsante icona={<Upload className="h-4 w-4" />} onClick={() => setImporta(true)}>Importa dalla banca</Pulsante>} />
        </Scheda>
      ) : (
        <Scheda corpo={false} titolo={`${totale} movimenti`} azioni={
          <div className="flex flex-wrap gap-3 text-sm">
            <span>Entrate <Importo valore={elenco.data.somme.entrate} /></span>
            <span>Uscite <Importo valore={-elenco.data.somme.uscite} /></span>
            <span className="font-semibold">Netto <Importo valore={elenco.data.somme.netto} segno /></span>
          </div>}>
          {/* telefono: card */}
          <ul className="divide-y divide-slate-100 dark:divide-slate-800 sm:hidden">
            {righe.map((r) => (
              <li key={r.id} className="flex items-start gap-2 px-4 py-3">
                <button className="min-w-0 flex-1 text-left" onClick={() => apri(r)}>
                  <div className="flex items-start justify-between gap-2">
                    <p className="min-w-0 break-words text-sm font-medium">{r.descrizione || "Senza descrizione"}</p>
                    <Importo valore={r.importo} segno grassetto />
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">{fData(r.data)} · {nomeConto(r.contoId)}{r.categoria ? ` · ${r.categoria}` : ""}{r.cantiereId ? ` · ${nomeCantiere(r.cantiereId)}` : ""}</p>
                  {r.abbinamento && <Etichetta colore="verde" className="mt-1"><Link2 className="mr-1 h-3 w-3" />{r.abbinamento}</Etichetta>}
                </button>
                <PulsanteIcona etichetta="Elimina" onClick={() => elimina(r)} className="text-red-600"><Trash2 className="h-4 w-4" /></PulsanteIcona>
              </li>
            ))}
          </ul>
          {/* schermi grandi: tabella */}
          <div className="hidden overflow-x-auto sm:block">
            <table className="tabella w-full">
              <thead><tr><th>Data</th><th>Descrizione</th><th>Conto</th><th>Categoria</th><th>Cantiere</th><th className="num">Importo</th><th></th></tr></thead>
              <tbody>
                {righe.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="whitespace-nowrap">{fData(r.data)}</td>
                    <td className="max-w-md">
                      <span className="break-words">{r.descrizione || "—"}</span>
                      {r.abbinamento && <div><Etichetta colore="verde" className="mt-1"><Link2 className="mr-1 h-3 w-3" />{r.abbinamento}</Etichetta></div>}
                    </td>
                    <td className="whitespace-nowrap">{nomeConto(r.contoId)}</td>
                    <td>{r.categoria ?? "—"}</td>
                    <td>{nomeCantiere(r.cantiereId) || "—"}</td>
                    <td className="num"><Importo valore={r.importo} segno grassetto /></td>
                    <td className="whitespace-nowrap text-right">
                      <PulsanteIcona etichetta="Modifica" onClick={() => apri(r)}><Pencil className="h-4 w-4" /></PulsanteIcona>
                      <PulsanteIcona etichetta="Elimina" onClick={() => elimina(r)} className="text-red-600"><Trash2 className="h-4 w-4" /></PulsanteIcona>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {pagine > 1 && (
            <div className="flex items-center justify-between gap-2 border-t border-slate-100 px-4 py-3 text-sm dark:border-slate-800">
              <Pulsante piccolo variante="secondario" disabled={pagina <= 1} onClick={() => setPagina(pagina - 1)}>Precedenti</Pulsante>
              <span>Pagina {pagina} di {pagine}</span>
              <Pulsante piccolo variante="secondario" disabled={pagina >= pagine} onClick={() => setPagina(pagina + 1)}>Successivi</Pulsante>
            </div>
          )}
        </Scheda>
      )}

      <Finestra aperta={!!modulo} onChiudi={() => setModulo(null)} titolo={modulo?.id ? "Modifica movimento" : "Nuovo movimento"}
        piedi={<><Pulsante variante="secondario" onClick={() => setModulo(null)}>Annulla</Pulsante><Pulsante onClick={salva} attesa={attesa} disabled={!modulo?.contoId || !modulo?.data}>Salva</Pulsante></>}>
        {modulo && (
          <div className="space-y-4">
            {modulo.abbinamento && <Avviso>Abbinato a <strong>{modulo.abbinamento}</strong>. Per cambiare l'importo annulla prima l'abbinamento dalla scheda Riconciliazione.</Avviso>}
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Tipo di movimento">
              {([[1, "Entrata"], [-1, "Uscita"]] as const).map(([s, et]) => (
                <button key={s} type="button" role="radio" aria-checked={segno === s} onClick={() => setSegno(s)}
                  className={cx("min-h-[44px] rounded-lg border text-sm font-medium",
                    segno === s ? (s === 1 ? "border-emerald-600 bg-emerald-50 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-200" : "border-red-600 bg-red-50 text-red-800 dark:bg-red-900/30 dark:text-red-200") : "border-slate-300 dark:border-slate-700")}>
                  {et}
                </button>
              ))}
            </div>
            <Campo etichetta="Importo *">
              <InputNumero valore={modulo.importoAssoluto} onCambia={(v) => setModulo({ ...modulo, importoAssoluto: v === null ? null : Math.abs(v) })} suffisso="€" />
            </Campo>
            <ModuloRisorsa nome="movimenti" valori={modulo} onCambia={setModulo} escludi={["importo"]} relazioni={elenco.data?.relazioni} />
          </div>
        )}
      </Finestra>

      <ImportaFile aperta={importa} onChiudi={() => setImporta(false)} titolo="Importa i movimenti dal file della banca" campi={CAMPI_IMPORT} onConferma={confermaImport}
        nota={
          <div className="space-y-3">
            <Scelta etichetta="Conto su cui importare *" vuota="Scegli il conto" opzioni={opzioniConti} value={contoImport} onChange={(e) => setContoImport(e.target.value)} />
            <Avviso>
              Scarica l'estratto conto dall'home banking in formato CSV o Excel. Nel passo successivo abbini le colonne: data, descrizione e
              <strong> importo con segno</strong> oppure <strong>dare e avere separati</strong>. I movimenti già presenti (stesso conto, data, importo e descrizione) vengono scartati da soli: puoi reimportare un periodo senza creare doppioni.
            </Avviso>
            {!contoImport && <p className="text-sm text-amber-700 dark:text-amber-400">Scegli prima il conto.</p>}
          </div>
        } />
    </div>
  );
}
