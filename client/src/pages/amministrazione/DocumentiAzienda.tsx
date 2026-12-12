// Documenti aziendali: un riquadro per documento (file, data, scadenza). Si possono aggiungere riquadri
// e inviare per email i documenti selezionati in un unico messaggio.
import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, CheckSquare, FileText, Mail, Pencil, Plus, Square, Trash2, Upload } from "lucide-react";
import { api, useDato } from "@/lib/api";
import { useSessione } from "@/lib/sessione";
import { Allegati, caricaAllegati } from "@/components/Allegati";
import { EtichettaScadenza } from "@/components/Scadenze";
import { FinestraEmail } from "@/components/Comuni";
import { AreaTesto, Caricamento, Errore, Finestra, Input, Intestazione, Pulsante, PulsanteIcona, Vuoto, cx, useConferma, useToast } from "@/components/ui";
import * as F from "@shared/formati";

interface FileDoc { id: number; nome: string; tipo: string | null; dimensione: number | null; creatoIl: string }
interface Documento { id: number; nome: string; data: string | null; scadenza: string | null; note: string | null; ordine: number; stato: string | null; allegati: FileDoc[] }

const CHIAVE = ["documenti_azienda", "riquadri"];

function Riquadro({ d, scelto, onScegli, onModifica, onSposta, primo, ultimo, scrive }: {
  d: Documento; scelto: boolean; onScegli: () => void; onModifica: () => void; onSposta: (verso: -1 | 1) => void; primo: boolean; ultimo: boolean; scrive: boolean;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const file = useRef<HTMLInputElement>(null);
  const [carico, setCarico] = useState(false);
  const carica = async (lista: File[]) => {
    if (!lista.length) return;
    setCarico(true);
    try {
      await caricaAllegati("documenti_azienda", d.id, lista);
      qc.invalidateQueries({ queryKey: CHIAVE });
      qc.invalidateQueries({ queryKey: ["allegati", "documenti_azienda", d.id] });
      toast.ok("File caricato");
    } catch (e) {
      toast.errore(e);
    } finally {
      setCarico(false);
    }
  };
  const bordo = d.stato === "scaduto" || d.stato === "entro30" ? "border-red-300 dark:border-red-900" : d.stato === "entro60" ? "border-amber-300 dark:border-amber-900" : "";
  return (
    <div className={cx("scheda flex flex-col p-3", bordo, scelto && "ring-2 ring-brand-500")}>
      <div className="flex items-start gap-2">
        <button className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded text-slate-500 hover:text-brand-600 disabled:opacity-30" onClick={onScegli} disabled={!d.allegati.length}
          aria-label={scelto ? "Togli dalla selezione" : "Seleziona per l'invio"} title={d.allegati.length ? "Seleziona per l'invio" : "Nessun file da inviare"}>
          {scelto ? <CheckSquare className="h-5 w-5 text-brand-600" /> : <Square className="h-5 w-5" />}
        </button>
        <div className="min-w-0 flex-1">
          <p className="font-semibold leading-tight">{d.nome}</p>
          <p className="mt-0.5 text-xs text-slate-500">
            {d.data ? `Data ${F.data(d.data)}` : "Data non indicata"}
            {d.scadenza ? ` · Scade il ${F.data(d.scadenza)}` : " · Senza scadenza"}
          </p>
        </div>
        {d.scadenza && <EtichettaScadenza data={d.scadenza} />}
      </div>
      {d.note && <p className="mt-2 line-clamp-2 text-xs text-slate-500">{d.note}</p>}
      <ul className="mt-2 flex-1 space-y-1">
        {d.allegati.length === 0 && <li className="rounded border border-dashed border-slate-300 p-2 text-center text-xs text-slate-500 dark:border-slate-700">Nessun file caricato</li>}
        {d.allegati.map((a) => (
          <li key={a.id}>
            <a href={`/api/file/${a.id}`} target="_blank" rel="noreferrer" className="flex min-h-[32px] items-center gap-2 rounded px-1 text-sm hover:bg-slate-50 dark:hover:bg-slate-800">
              <FileText className="h-4 w-4 shrink-0 text-slate-400" /><span className="truncate">{a.nome}</span>
            </a>
          </li>
        ))}
      </ul>
      {scrive && (
        <div className="mt-2 flex flex-wrap items-center gap-1 border-t border-slate-100 pt-2 dark:border-slate-800">
          <input ref={file} type="file" multiple hidden onChange={(e) => { carica([...(e.target.files ?? [])]); e.target.value = ""; }} />
          <Pulsante piccolo variante="secondario" icona={<Upload className="h-4 w-4" />} onClick={() => file.current?.click()} attesa={carico}>Carica</Pulsante>
          <Pulsante piccolo variante="fantasma" icona={<Pencil className="h-4 w-4" />} onClick={onModifica}>Modifica</Pulsante>
          <span className="ml-auto flex">
            <PulsanteIcona etichetta="Sposta prima" disabled={primo} onClick={() => onSposta(-1)} className="disabled:opacity-30"><ArrowUp className="h-4 w-4" /></PulsanteIcona>
            <PulsanteIcona etichetta="Sposta dopo" disabled={ultimo} onClick={() => onSposta(1)} className="disabled:opacity-30"><ArrowDown className="h-4 w-4" /></PulsanteIcona>
          </span>
        </div>
      )}
    </div>
  );
}

export default function DocumentiAzienda() {
  const { puo } = useSessione();
  const qc = useQueryClient();
  const toast = useToast();
  const conferma = useConferma();
  const q = useQuery<Documento[]>({ queryKey: CHIAVE, queryFn: () => api.get("/api/amministrazione/documenti-azienda") });
  const azienda = useDato<any>("/api/azienda", ["azienda"]);
  const [scelti, setScelti] = useState<number[]>([]);
  const [modifica, setModifica] = useState<Partial<Documento> | null>(null);
  const [email, setEmail] = useState(false);
  const [attesa, setAttesa] = useState(false);
  const scrive = puo("amministrazione");
  const docs = q.data ?? [];

  const fileScelti = docs.filter((d) => scelti.includes(d.id)).flatMap((d) => d.allegati);
  const problemi = docs.filter((d) => d.stato === "scaduto" || d.stato === "entro30").length;

  const chiudi = () => {
    setModifica(null);
    qc.invalidateQueries({ queryKey: CHIAVE });
  };
  const salva = async () => {
    if (!modifica?.nome?.trim()) return toast.errore("Scrivi il nome del documento.");
    setAttesa(true);
    try {
      const dati = { nome: modifica.nome, data: modifica.data || null, scadenza: modifica.scadenza || null, note: modifica.note || null };
      if (modifica.id) await api.patch(`/api/documenti_azienda/${modifica.id}`, dati);
      else {
        const r = await api.post("/api/documenti_azienda", { ...dati, ordine: docs.length });
        setModifica({ ...modifica, id: r.id });
      }
      qc.invalidateQueries({ queryKey: CHIAVE });
      toast.ok("Documento salvato");
      if (modifica.id) setModifica(null);
    } catch (e) {
      toast.errore(e);
    } finally {
      setAttesa(false);
    }
  };
  const elimina = async () => {
    if (!modifica?.id) return;
    if (!(await conferma({ titolo: `Eliminare il riquadro "${modifica.nome}"?`, testo: "Il riquadro e i suoi file finiranno nel cestino: potrai ripristinarli entro 30 giorni.", conferma: "Elimina", pericolo: true }))) return;
    try {
      await api.del(`/api/documenti_azienda/${modifica.id}`);
      qc.invalidateQueries({ queryKey: CHIAVE });
      setScelti((s) => s.filter((x) => x !== modifica.id));
      setModifica(null);
      toast.ok("Riquadro spostato nel cestino");
    } catch (e) {
      toast.errore(e);
    }
  };
  const sposta = async (i: number, verso: -1 | 1) => {
    const ids = docs.map((d) => d.id);
    const j = i + verso;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    try {
      await api.post("/api/documenti_azienda/riordina", { ids });
      qc.invalidateQueries({ queryKey: CHIAVE });
    } catch (e) {
      toast.errore(e);
    }
  };

  return (
    <div>
      <Intestazione
        titolo="Documenti aziendali"
        sottotitolo={problemi ? <span className="text-red-600">{problemi} documenti scaduti o in scadenza entro 30 giorni</span> : "Visura, DURC, assicurazione, corsi… sempre pronti da inviare."}
        azioni={
          <>
            <Pulsante variante="secondario" icona={<Mail className="h-4 w-4" />} disabled={!fileScelti.length} onClick={() => setEmail(true)}>
              Invia per email{scelti.length ? ` (${scelti.length})` : ""}
            </Pulsante>
            {scrive && <Pulsante icona={<Plus className="h-4 w-4" />} onClick={() => setModifica({ nome: "" })}>Nuovo riquadro</Pulsante>}
          </>
        }
      />
      {docs.length > 0 && (
        <p className="mb-3 text-sm text-slate-500">
          Seleziona i riquadri con il quadratino per inviarne i file in un'unica email.
          {scelti.length > 0 && <> {fileScelti.length} file selezionati · <button className="text-brand-600 hover:underline" onClick={() => setScelti([])}>togli selezione</button></>}
        </p>
      )}
      {q.isLoading && <Caricamento />}
      {q.error && <Errore errore={q.error} />}
      {q.data && docs.length === 0 && (
        <div className="scheda"><Vuoto titolo="Nessun documento aziendale" testo="Aggiungi un riquadro per ogni documento (visura, DURC, assicurazione…) e carica il file." azione={scrive && <Pulsante icona={<Plus className="h-4 w-4" />} onClick={() => setModifica({ nome: "" })}>Nuovo riquadro</Pulsante>} /></div>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {docs.map((d, i) => (
          <Riquadro key={d.id} d={d} scrive={scrive} scelto={scelti.includes(d.id)} primo={i === 0} ultimo={i === docs.length - 1}
            onScegli={() => setScelti((s) => (s.includes(d.id) ? s.filter((x) => x !== d.id) : [...s, d.id]))}
            onModifica={() => setModifica({ ...d })} onSposta={(v) => sposta(i, v)} />
        ))}
      </div>

      <Finestra aperta={!!modifica} onChiudi={chiudi} titolo={modifica?.id ? `Modifica: ${modifica.nome}` : "Nuovo riquadro"} larga
        piedi={
          <>
            {modifica?.id && <Pulsante variante="fantasma" className="mr-auto text-red-600" icona={<Trash2 className="h-4 w-4" />} onClick={elimina}>Elimina</Pulsante>}
            <Pulsante variante="secondario" onClick={chiudi}>Chiudi</Pulsante>
            <Pulsante onClick={salva} attesa={attesa}>Salva</Pulsante>
          </>
        }>
        {modifica && (
          <div className="space-y-4">
            <Input etichetta="Nome del documento *" value={modifica.nome ?? ""} onChange={(e) => setModifica({ ...modifica, nome: e.target.value })} placeholder="Es. Visura camerale" />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Input etichetta="Data del documento" type="date" value={modifica.data ?? ""} onChange={(e) => setModifica({ ...modifica, data: e.target.value || null })} />
              <Input etichetta="Scadenza" type="date" value={modifica.scadenza ?? ""} onChange={(e) => setModifica({ ...modifica, scadenza: e.target.value || null })} aiuto="Avviso a 60 e 30 giorni dalla scadenza." />
            </div>
            <AreaTesto etichetta="Note" value={modifica.note ?? ""} onChange={(e) => setModifica({ ...modifica, note: e.target.value })} />
            {modifica.id ? (
              <div className="border-t border-slate-100 pt-4 dark:border-slate-800"><Allegati tipoEntita="documenti_azienda" idEntita={modifica.id} /></div>
            ) : (
              <p className="text-xs text-slate-500">Dopo il salvataggio potrai caricare i file.</p>
            )}
          </div>
        )}
      </Finestra>

      <FinestraEmail
        aperta={email}
        onChiudi={() => setEmail(false)}
        titolo="Invia documenti per email"
        tipoTesto="documenti"
        destinatario={azienda.data?.emailCommercialista ?? ""}
        nota={
          <div className="rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-800/50">
            <p className="font-medium">In allegato ({fileScelti.length} file):</p>
            <ul className="mt-1 list-inside list-disc text-slate-600 dark:text-slate-300">{fileScelti.map((f) => <li key={f.id} className="truncate">{f.nome}</li>)}</ul>
          </div>
        }
        onInvia={(d) => api.post("/api/email/documenti", { ...d, allegati: fileScelti.map((f) => f.id) })}
      />
    </div>
  );
}
