// Contrattualistica: modelli Word (.docx) con segnaposto {nome}, modelli d'esempio,
// generazione del contratto compilato a partire da un cantiere (e dal subappaltatore).
import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Download, FilePlus2, FileSignature, Pencil, Trash2, Upload, Eye } from "lucide-react";
import { api, qs } from "@/lib/api";
import { useSessione } from "@/lib/sessione";
import { SceltaRisorsa } from "@/components/Campi";
import { Avviso, Caricamento, Etichetta, Finestra, Input, Intestazione, Pulsante, PulsanteIcona, Scelta, Scheda, Schede, Spunta, Vuoto, useConferma, useToast } from "@/components/ui";
import { useParametro } from "@/lib/url";
import * as F from "@shared/formati";
import { SceltaCantiere, scaricaDaPost } from "./comuni";

interface Modello { id: number; nome: string; tipo: string; nomeFile: string | null; creatoIl: string }
interface Gruppo { gruppo: string; voci: { nome: string; descrizione: string }[]; ciclo?: string; nota?: string }

const TIPI = [{ valore: "appalto", etichetta: "Contratto d'appalto" }, { valore: "subappalto", etichetta: "Contratto di subappalto" }];

function Genera({ modelli }: { modelli: Modello[] }) {
  const toast = useToast();
  const [templateId, setTemplateId] = useState<string>("");
  const [cantiereId, setCantiereId] = useState<number | null>(null);
  const [subId, setSubId] = useState<number | null>(null);
  const [salvaCantiere, setSalvaCantiere] = useState(true);
  const [attesa, setAttesa] = useState(false);
  const [anteprima, setAnteprima] = useState(false);
  const modello = modelli.find((m) => String(m.id) === templateId);
  const dati = useQuery<{ dati: Record<string, string>; rate: Record<string, string>[] }>({
    queryKey: ["contratti", "dati", cantiereId, subId],
    queryFn: () => api.get(`/api/contratti/dati${qs({ cantiereId, subappaltatoreId: subId })}`),
    enabled: anteprima && !!cantiereId,
  });
  const vuoti = dati.data ? Object.entries(dati.data.dati).filter(([, v]) => !v).map(([k]) => k) : [];

  const genera = async () => {
    if (!modello) return toast.errore("Scegli il modello di contratto.");
    if (!cantiereId) return toast.errore("Scegli il cantiere.");
    setAttesa(true);
    try {
      await scaricaDaPost("/api/contratti/genera", { templateId: modello.id, cantiereId, subappaltatoreId: subId, salvaNelCantiere: salvaCantiere }, "contratto.docx");
      toast.ok(salvaCantiere ? "Contratto generato e salvato nei file del cantiere" : "Contratto generato");
    } catch (e) {
      toast.errore(e);
    } finally {
      setAttesa(false);
    }
  };

  if (!modelli.length) {
    return <Avviso>Per generare un contratto serve almeno un modello: caricane uno nella scheda "Modelli" oppure aggiungi un modello d'esempio.</Avviso>;
  }
  return (
    <Scheda titolo="Genera un contratto">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Scelta etichetta="Modello *" vuota="Scegli il modello…" value={templateId} onChange={(e) => setTemplateId(e.target.value)}
          opzioni={modelli.map((m) => ({ valore: String(m.id), etichetta: `${m.nome} (${m.tipo === "subappalto" ? "subappalto" : "appalto"})` }))} />
        <SceltaCantiere obbligatorio valore={cantiereId} onCambia={(id, riga) => { setCantiereId(id); if (riga?.subappaltatoreId && !subId) setSubId(riga.subappaltatoreId); }} />
        <SceltaRisorsa risorsa="subappaltatori" etichetta={modello?.tipo === "subappalto" ? "Subappaltatore *" : "Subappaltatore (facoltativo)"} valore={subId} onCambia={(id) => setSubId(id)} />
        <div className="flex items-end"><Spunta etichetta="Salva una copia nei file del cantiere" checked={salvaCantiere} onChange={setSalvaCantiere} /></div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Pulsante icona={<FileSignature className="h-4 w-4" />} onClick={genera} attesa={attesa}>Genera contratto (.docx)</Pulsante>
        <Pulsante variante="secondario" icona={<Eye className="h-4 w-4" />} disabled={!cantiereId} onClick={() => setAnteprima(true)}>Vedi i dati che verranno inseriti</Pulsante>
      </div>
      <Finestra aperta={anteprima} onChiudi={() => setAnteprima(false)} titolo="Dati del contratto" larga>
        {dati.isLoading && <Caricamento />}
        {dati.data && (
          <div className="space-y-3">
            {vuoti.length > 0 && <Avviso tipo="attenzione">Alcuni dati sono vuoti e nel contratto resteranno in bianco: {vuoti.map((v) => `{${v}}`).join(", ")}. Completali nelle impostazioni dell'azienda, nella scheda cliente o nel cantiere.</Avviso>}
            <div className="overflow-x-auto">
              <table className="tabella w-full">
                <thead><tr><th>Segnaposto</th><th>Valore</th></tr></thead>
                <tbody>
                  {Object.entries(dati.data.dati).map(([k, v]) => (
                    <tr key={k}><td className="font-mono text-xs">{`{${k}}`}</td><td className="whitespace-pre-line">{v || <span className="text-slate-400">—</span>}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-sm font-semibold">Rate ({dati.data.rate.length})</p>
            {dati.data.rate.length === 0 && <p className="text-sm text-slate-500">Nessuna rata: aggiungile nella scheda economica del cantiere.</p>}
            <ul className="text-sm">{dati.data.rate.map((r) => <li key={r.numero}>{r.numero}. {r.descrizione}: {r.percentuale} {r.importo} {r.data_prevista && `entro il ${r.data_prevista}`}</li>)}</ul>
          </div>
        )}
      </Finestra>
    </Scheda>
  );
}

function Modelli({ modelli, caricando }: { modelli: Modello[]; caricando: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const conferma = useConferma();
  const file = useRef<HTMLInputElement>(null);
  const [nome, setNome] = useState("");
  const [tipo, setTipo] = useState("appalto");
  const [attesa, setAttesa] = useState(false);
  const [errore, setErrore] = useState<string | null>(null);
  const [modifica, setModifica] = useState<Modello | null>(null);
  const aggiorna = () => qc.invalidateQueries({ queryKey: ["contratti"] });

  const carica = async (f: File) => {
    setErrore(null);
    setAttesa(true);
    const fd = new FormData();
    fd.set("tipo", tipo);
    if (nome.trim()) fd.set("nome", nome.trim());
    fd.set("file", f);
    try {
      await api.post("/api/contratti/template", fd);
      toast.ok("Modello caricato e controllato");
      setNome("");
      aggiorna();
    } catch (e: any) {
      setErrore(e?.message ?? "Caricamento non riuscito.");
    } finally {
      setAttesa(false);
    }
  };
  const aggiungiEsempio = async (t: string) => {
    try {
      await api.post("/api/contratti/esempio", { tipo: t });
      toast.ok("Modello d'esempio aggiunto");
      aggiorna();
    } catch (e) {
      toast.errore(e);
    }
  };
  const salvaModifica = async () => {
    if (!modifica) return;
    try {
      await api.patch(`/api/contratti/template/${modifica.id}`, { nome: modifica.nome, tipo: modifica.tipo });
      setModifica(null);
      aggiorna();
    } catch (e) {
      toast.errore(e);
    }
  };
  const elimina = async (m: Modello) => {
    if (!(await conferma({ titolo: `Eliminare il modello "${m.nome}"?`, testo: "Finirà nel cestino. I contratti già generati non cambiano.", conferma: "Elimina", pericolo: true }))) return;
    await api.del(`/api/contratti/template/${m.id}`).catch(toast.errore);
    aggiorna();
  };

  return (
    <div className="space-y-4">
      <Scheda titolo="Carica un modello Word">
        <div className="space-y-3">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Prepara il contratto in Word scrivendo i segnaposto tra parentesi graffe, ad esempio <code className="rounded bg-slate-100 px-1 dark:bg-slate-800">{"{cliente_nome}"}</code>, e salvalo come .docx.
            Al caricamento il modello viene controllato: se un segnaposto è scritto male te lo indichiamo.
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input etichetta="Nome del modello (facoltativo)" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Es. Appalto ristrutturazione" />
            <Scelta etichetta="Tipo" vuota={false} opzioni={TIPI} value={tipo} onChange={(e) => setTipo(e.target.value)} />
          </div>
          <input ref={file} type="file" hidden accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={(e) => { const f = e.target.files?.[0]; if (f) carica(f); e.target.value = ""; }} />
          <Pulsante icona={<Upload className="h-4 w-4" />} onClick={() => file.current?.click()} attesa={attesa}>Scegli il file .docx</Pulsante>
          {errore && <Avviso tipo="attenzione">{errore}</Avviso>}
        </div>
      </Scheda>

      <Scheda titolo="Modelli d'esempio" azioni={null}>
        <p className="mb-3 text-sm text-slate-600 dark:text-slate-300">Due contratti neutri già pronti con i segnaposto: scaricali per modificarli in Word, oppure aggiungili direttamente ai tuoi modelli.</p>
        <div className="flex flex-wrap gap-2">
          {TIPI.map((t) => (
            <span key={t.valore} className="flex flex-wrap gap-2">
              <a href={`/api/contratti/esempio?tipo=${t.valore}`} className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 px-4 text-sm font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800">
                <Download className="h-4 w-4" /> {t.etichetta}
              </a>
              <Pulsante variante="fantasma" icona={<FilePlus2 className="h-4 w-4" />} onClick={() => aggiungiEsempio(t.valore)}>Aggiungi ai modelli</Pulsante>
            </span>
          ))}
        </div>
      </Scheda>

      <Scheda titolo="I tuoi modelli" corpo={false}>
        {caricando && <Caricamento />}
        {!caricando && modelli.length === 0 && <Vuoto titolo="Nessun modello" testo="Carica un modello Word o aggiungi un modello d'esempio." />}
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {modelli.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-2 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{m.nome}</p>
                <p className="text-xs text-slate-500">{m.nomeFile} · caricato il {F.data(m.creatoIl)}</p>
              </div>
              <Etichetta colore={m.tipo === "subappalto" ? "viola" : "blu"}>{m.tipo === "subappalto" ? "Subappalto" : "Appalto"}</Etichetta>
              <a href={`/api/contratti/template/${m.id}/file`} className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Scarica il modello" title="Scarica il modello"><Download className="h-4 w-4" /></a>
              <PulsanteIcona etichetta="Rinomina" onClick={() => setModifica({ ...m })}><Pencil className="h-4 w-4" /></PulsanteIcona>
              <PulsanteIcona etichetta="Elimina" onClick={() => elimina(m)}><Trash2 className="h-4 w-4 text-red-600" /></PulsanteIcona>
            </li>
          ))}
        </ul>
      </Scheda>

      <Finestra aperta={!!modifica} onChiudi={() => setModifica(null)} titolo="Modifica modello"
        piedi={<><Pulsante variante="secondario" onClick={() => setModifica(null)}>Annulla</Pulsante><Pulsante onClick={salvaModifica}>Salva</Pulsante></>}>
        {modifica && (
          <div className="space-y-3">
            <Input etichetta="Nome" value={modifica.nome} onChange={(e) => setModifica({ ...modifica, nome: e.target.value })} />
            <Scelta etichetta="Tipo" vuota={false} opzioni={TIPI} value={modifica.tipo} onChange={(e) => setModifica({ ...modifica, tipo: e.target.value })} />
          </div>
        )}
      </Finestra>
    </div>
  );
}

function ElencoSegnaposto() {
  const toast = useToast();
  const q = useQuery<Gruppo[]>({ queryKey: ["contratti", "segnaposto"], queryFn: () => api.get("/api/contratti/segnaposto"), staleTime: Infinity });
  const copia = async (nome: string) => {
    const t = `{${nome}}`;
    try {
      await navigator.clipboard.writeText(t);
      toast.ok(`Copiato ${t}: incollalo nel documento Word`);
    } catch {
      toast.info(t);
    }
  };
  if (q.isLoading) return <Caricamento />;
  return (
    <div className="space-y-4">
      <Avviso>Tocca un segnaposto per copiarlo, poi incollalo nel modello Word. Scrivili esattamente così: lettere minuscole, trattino basso, nessuno spazio.</Avviso>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {q.data?.map((g) => (
          <Scheda key={g.gruppo} titolo={g.gruppo}>
            {g.nota && <p className="mb-2 text-sm text-slate-600 dark:text-slate-300">{g.nota}</p>}
            {g.ciclo && (
              <pre className="mb-3 overflow-x-auto rounded-lg bg-slate-50 p-3 text-xs dark:bg-slate-800">{`{#${g.ciclo}}\n{numero}. {descrizione}: {percentuale} pari a {importo}, entro il {data_prevista}\n{/${g.ciclo}}`}</pre>
            )}
            <ul className="space-y-1">
              {g.voci.map((v) => (
                <li key={v.nome}>
                  <button className="flex min-h-[40px] w-full items-center gap-3 rounded-lg px-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800" onClick={() => copia(v.nome)}>
                    <code className="shrink-0 rounded bg-brand-50 px-1.5 py-0.5 text-xs text-brand-700 dark:bg-brand-900/40 dark:text-brand-200">{`{${v.nome}}`}</code>
                    <span className="min-w-0 flex-1 text-sm text-slate-600 dark:text-slate-300">{v.descrizione}</span>
                    <Copy className="h-4 w-4 shrink-0 text-slate-400" />
                  </button>
                </li>
              ))}
            </ul>
          </Scheda>
        ))}
      </div>
    </div>
  );
}

export default function Contratti() {
  const { puo } = useSessione();
  const [scheda, setScheda] = useParametro("scheda", "genera");
  const q = useQuery<Modello[]>({ queryKey: ["contratti", "modelli"], queryFn: () => api.get("/api/contratti/template"), enabled: puo("amministrazione") });
  return (
    <div>
      <Intestazione titolo="Contratti" sottotitolo="Crea il contratto d'appalto o di subappalto in Word partendo dai dati del cantiere." />
      <Schede
        voci={[
          { valore: "genera", etichetta: "Genera" },
          { valore: "modelli", etichetta: "Modelli", conteggio: q.data?.length },
          { valore: "segnaposto", etichetta: "Segnaposto disponibili" },
        ]}
        attiva={scheda}
        onCambia={setScheda}
      />
      {scheda === "genera" && (q.isLoading ? <Caricamento /> : <Genera modelli={q.data ?? []} />)}
      {scheda === "modelli" && <Modelli modelli={q.data ?? []} caricando={q.isLoading} />}
      {scheda === "segnaposto" && <ElencoSegnaposto />}
    </div>
  );
}
