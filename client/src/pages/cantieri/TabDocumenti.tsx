// Scheda "Documenti": committente, importi, date, checklist, cartelle, pagamenti, documentazione della pratica,
// cartello e QR, "Scarica tutto" e invio per email dei file selezionati.
import { useRef, useState, type ReactNode } from "react";
import { Link } from "wouter";
import {
  Camera, Copy, Download, ExternalLink, FileText, Folder, FolderPlus, Image as Img, ListRestart, Mail, Pencil, Plus, QrCode, Trash2, Upload,
} from "lucide-react";
import { api, scarica } from "@/lib/api";
import { useSessione } from "@/lib/sessione";
import { FinestraEmail, LinkPdf } from "@/components/Comuni";
import { caricaAllegati, type Allegato } from "@/components/Allegati";
import { Barra, Etichetta, Finestra as FinestraBase, Pulsante, PulsanteIcona, Scheda, cx, useConferma, useToast } from "@/components/ui";
import { STATI_DOCUMENTO } from "@shared/costanti";
import { data, dataOra, euro, nomeCliente, indirizzo as fmtIndirizzo, perc } from "@shared/formati";
import { oggiRoma, statoScadenza } from "@shared/calcoli";
import { Dato, FinestraRisorsa, useAggiorna, type Completo, type Documento } from "./comuni";

const urlFile = (cantiereId: number, a: Allegato, scaricaFile = false) => `/api/cantieri/${cantiereId}/file/${a.id}${scaricaFile ? "?scarica=1" : ""}`;

/** Elenco di file con casella di selezione (per zip ed email), apertura, scaricamento ed eliminazione. */
function ElencoFile({
  cantiereId, file, scelti, onScegli, eliminabili,
}: { cantiereId: number; file: Allegato[]; scelti: Set<number>; onScegli: (id: number) => void; eliminabili?: boolean }) {
  const toast = useToast();
  const conferma = useConferma();
  const aggiorna = useAggiorna(cantiereId);
  if (!file.length) return null;
  const elimina = async (a: Allegato) => {
    if (!(await conferma({ titolo: "Eliminare il file?", testo: `"${a.nome}" finirà nel cestino.`, conferma: "Elimina", pericolo: true }))) return;
    try {
      await api.del(`/api/allegati/${a.id}`);
      aggiorna();
    } catch (e) {
      toast.errore(e);
    }
  };
  return (
    <ul className="mt-2 space-y-1.5">
      {file.map((a) => (
        <li key={a.id} className="flex items-center gap-2 rounded-lg bg-slate-50 py-1 pl-2 pr-1 dark:bg-slate-800/50">
          <input type="checkbox" className="h-5 w-5 shrink-0 rounded" checked={scelti.has(a.id)} onChange={() => onScegli(a.id)} aria-label={`Seleziona ${a.nome}`} />
          {a.tipo?.startsWith("image/") ? (
            <a href={urlFile(cantiereId, a)} target="_blank" rel="noreferrer" className="shrink-0">
              <img src={urlFile(cantiereId, a)} alt="" loading="lazy" className="h-9 w-9 rounded object-cover" />
            </a>
          ) : (
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded bg-white text-slate-500 dark:bg-slate-900"><FileText className="h-4 w-4" /></span>
          )}
          <a href={urlFile(cantiereId, a)} target="_blank" rel="noreferrer" className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium hover:underline">{a.nome}</span>
            <span className="block text-xs text-slate-500">{dataOra(a.creatoIl)}</span>
          </a>
          <a href={urlFile(cantiereId, a, true)} className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Scarica"><Download className="h-4 w-4" /></a>
          {eliminabili && <PulsanteIcona etichetta="Elimina file" onClick={() => elimina(a)}><Trash2 className="h-4 w-4 text-red-600" /></PulsanteIcona>}
        </li>
      ))}
    </ul>
  );
}

/** Pulsanti per caricare file (anche dalla fotocamera) su un'entità. */
function CaricaFile({ tipoEntita, idEntita, cantiereId, piccolo = true }: { tipoEntita: string; idEntita: number; cantiereId: number; piccolo?: boolean }) {
  const toast = useToast();
  const aggiorna = useAggiorna(cantiereId);
  const file = useRef<HTMLInputElement>(null);
  const foto = useRef<HTMLInputElement>(null);
  const [attesa, setAttesa] = useState(false);
  const carica = async (lista: File[]) => {
    if (!lista.length) return;
    setAttesa(true);
    try {
      await caricaAllegati(tipoEntita, idEntita, lista);
      toast.ok(lista.length > 1 ? `${lista.length} file caricati` : "File caricato");
      aggiorna();
    } catch (e) {
      toast.errore(e);
    } finally {
      setAttesa(false);
    }
  };
  return (
    <>
      <input ref={file} type="file" multiple hidden onChange={(e) => { carica([...(e.target.files ?? [])]); e.target.value = ""; }} />
      <input ref={foto} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { carica([...(e.target.files ?? [])]); e.target.value = ""; }} />
      <Pulsante variante="secondario" piccolo={piccolo} icona={<Camera className="h-4 w-4" />} onClick={() => foto.current?.click()} attesa={attesa}>Foto</Pulsante>
      <Pulsante variante="secondario" piccolo={piccolo} icona={<Upload className="h-4 w-4" />} onClick={() => file.current?.click()} attesa={attesa}>Carica file</Pulsante>
    </>
  );
}

/** Una riga documento (checklist, cartella o pagamento). */
function RigaDocumento({
  doc, cantiereId, scelti, onScegli, conStato, onModifica,
}: { doc: Documento; cantiereId: number; scelti: Set<number>; onScegli: (id: number) => void; conStato?: boolean; onModifica: (d: Documento) => void }) {
  const toast = useToast();
  const conferma = useConferma();
  const aggiorna = useAggiorna(cantiereId);
  const scad = doc.scadenza && doc.stato !== "completato" ? statoScadenza(doc.scadenza, oggiRoma()) : "ok";
  const cambiaStato = async (stato: string) => {
    try {
      await api.patch(`/api/cantiere_documenti/${doc.id}`, { stato });
      aggiorna();
    } catch (e) {
      toast.errore(e);
    }
  };
  const elimina = async () => {
    if (!(await conferma({ titolo: "Eliminare il documento?", testo: `"${doc.nome}" e i suoi file finiranno nel cestino.`, conferma: "Elimina", pericolo: true }))) return;
    try {
      await api.del(`/api/cantiere_documenti/${doc.id}`);
      aggiorna();
    } catch (e) {
      toast.errore(e);
    }
  };
  return (
    <li className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="font-medium">{doc.nome}</p>
          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
            {doc.scadenza && (
              <Etichetta colore={scad === "scaduto" ? "rosso" : scad === "entro30" ? "giallo" : "grigio"}>
                {scad === "scaduto" ? "Scaduto il" : "Scadenza"} {data(doc.scadenza)}
              </Etichetta>
            )}
            {doc.allegati.length > 0 && <span>{doc.allegati.length} {doc.allegati.length === 1 ? "file" : "file"}</span>}
          </div>
          {doc.nota && <p className="mt-1 whitespace-pre-line text-sm text-slate-600 dark:text-slate-300">{doc.nota}</p>}
        </div>
        <div className="flex items-center gap-1">
          {conStato && (
            <select aria-label={`Stato di ${doc.nome}`} value={doc.stato} onChange={(e) => cambiaStato(e.target.value)}
              className={cx("min-h-[40px] rounded-lg border px-2 text-sm font-medium",
                doc.stato === "completato" ? "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
                  : doc.stato === "in_lavorazione" ? "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
                    : "border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-900")}>
              {STATI_DOCUMENTO.map((s) => <option key={s.valore} value={s.valore}>{s.etichetta}</option>)}
            </select>
          )}
          <PulsanteIcona etichetta="Modifica" onClick={() => onModifica(doc)}><Pencil className="h-4 w-4" /></PulsanteIcona>
          <PulsanteIcona etichetta="Elimina" onClick={elimina}><Trash2 className="h-4 w-4 text-red-600" /></PulsanteIcona>
        </div>
      </div>
      <ElencoFile cantiereId={cantiereId} file={doc.allegati} scelti={scelti} onScegli={onScegli} eliminabili />
      <div className="mt-2 flex flex-wrap gap-2">
        <CaricaFile tipoEntita="cantiere_documenti" idEntita={doc.id} cantiereId={cantiereId} />
      </div>
    </li>
  );
}

function Riquadro({ titolo, azioni, children }: { titolo: ReactNode; azioni?: ReactNode; children: ReactNode }) {
  return <Scheda titolo={titolo} azioni={azioni}>{children}</Scheda>;
}

export default function TabDocumenti({ dati, onModifica }: { dati: Completo; onModifica: () => void }) {
  const { puo } = useSessione();
  const toast = useToast();
  const conferma = useConferma();
  const aggiorna = useAggiorna(dati.cantiere.id);
  const c = dati.cantiere;
  const scrivi = dati.permessi.scrivi;
  const [scelti, setScelti] = useState<Set<number>>(new Set());
  const [email, setEmail] = useState(false);
  const [modulo, setModulo] = useState<{ titolo: string; iniziale: Record<string, any>; campi: string[] } | null>(null);
  const [cartella, setCartella] = useState<{ id?: number; nome: string } | null>(null);

  const scegli = (id: number) => setScelti((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });

  const checklist = dati.documenti.filter((d) => d.tipo === "checklist");
  const pagamenti = dati.documenti.filter((d) => d.tipo === "pagamento");
  const aggiuntivi = dati.documenti.filter((d) => d.tipo === "aggiuntivo");
  const completati = checklist.filter((d) => d.stato === "completato").length;
  const tuttiIFile = [...dati.documenti.flatMap((d) => d.allegati), ...dati.generali, ...dati.ereditati];
  const totale = (c.importoOpere || 0) + (c.importoMateriali || 0);

  const modificaDoc = (d: Documento) =>
    setModulo({ titolo: "Modifica documento", iniziale: { id: d.id, nome: d.nome, stato: d.stato, scadenza: d.scadenza, nota: d.nota }, campi: d.tipo === "checklist" ? ["nome", "stato", "scadenza", "nota"] : ["nome", "scadenza", "nota"] });
  const nuovoDoc = (tipo: string, cartellaId: number | null, titolo: string) =>
    setModulo({ titolo, iniziale: { cantiereId: c.id, tipo, cartellaId, stato: tipo === "checklist" ? "da_completare" : "completato", ordine: tipo === "checklist" ? checklist.length : 0 }, campi: tipo === "checklist" ? ["nome", "stato", "scadenza", "nota"] : ["nome", "scadenza", "nota"] });

  const ripristina = async () => {
    try {
      const r = await api.post<{ aggiunte: number }>(`/api/cantieri/${c.id}/checklist`);
      toast.ok(r.aggiunte ? `Aggiunte ${r.aggiunte} voci` : "La checklist ha già tutte le voci dell'elenco");
      aggiorna();
    } catch (e) {
      toast.errore(e);
    }
  };
  const salvaCartella = async () => {
    if (!cartella?.nome.trim()) return;
    try {
      if (cartella.id) await api.patch(`/api/cantiere_cartelle/${cartella.id}`, { nome: cartella.nome });
      else await api.post(`/api/cantiere_cartelle`, { cantiereId: c.id, nome: cartella.nome });
      setCartella(null);
      aggiorna();
    } catch (e) {
      toast.errore(e);
    }
  };
  const eliminaCartella = async (id: number, nome: string) => {
    const dentro = aggiuntivi.filter((d) => d.cartellaId === id).length;
    if (!(await conferma({ titolo: "Eliminare la cartella?", testo: dentro ? `"${nome}" contiene ${dentro} documenti: finiranno in "Altri documenti".` : `"${nome}" è vuota.`, conferma: "Elimina", pericolo: true }))) return;
    try {
      for (const d of aggiuntivi.filter((x) => x.cartellaId === id)) await api.patch(`/api/cantiere_documenti/${d.id}`, { cartellaId: null });
      await api.del(`/api/cantiere_cartelle/${id}`);
      aggiorna();
    } catch (e) {
      toast.errore(e);
    }
  };
  const copia = async () => {
    try {
      await navigator.clipboard.writeText(dati.urlPubblico ?? "");
      toast.ok("Indirizzo copiato");
    } catch {
      toast.errore("Non è stato possibile copiare: seleziona il testo a mano.");
    }
  };

  const gruppiCartelle = [
    ...dati.cartelle.map((x) => ({ id: x.id as number | null, nome: x.nome, docs: aggiuntivi.filter((d) => d.cartellaId === x.id) })),
    ...(aggiuntivi.some((d) => !d.cartellaId || !dati.cartelle.some((x) => x.id === d.cartellaId))
      ? [{ id: null, nome: "Altri documenti", docs: aggiuntivi.filter((d) => !d.cartellaId || !dati.cartelle.some((x) => x.id === d.cartellaId)) }]
      : []),
  ];

  return (
    <div className="space-y-4">
      {/* barra delle azioni sui file */}
      <div className="scheda sticky top-0 z-20 flex flex-wrap items-center justify-between gap-2 p-3">
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {scelti.size ? <><strong>{scelti.size}</strong> file selezionati</> : <>{tuttiIFile.length} file in tutto · spunta i file da inviare</>}
        </p>
        <div className="flex flex-wrap gap-2">
          {scelti.size > 0 && (
            <>
              <Pulsante variante="fantasma" piccolo onClick={() => setScelti(new Set())}>Deseleziona</Pulsante>
              <Pulsante variante="secondario" piccolo icona={<Download className="h-4 w-4" />} onClick={() => scarica(`/api/cantieri/${c.id}/zip?allegati=${[...scelti].join(",")}`)}>Scarica selezionati</Pulsante>
              <Pulsante piccolo icona={<Mail className="h-4 w-4" />} onClick={() => setEmail(true)}>Invia per email</Pulsante>
            </>
          )}
          {scelti.size === 0 && tuttiIFile.length > 0 && (
            <Pulsante variante="fantasma" piccolo onClick={() => setScelti(new Set(tuttiIFile.map((a) => a.id)))}>Seleziona tutti</Pulsante>
          )}
          <Pulsante variante="secondario" piccolo icona={<Download className="h-4 w-4" />} onClick={() => scarica(`/api/cantieri/${c.id}/zip`)}>Scarica tutto (zip)</Pulsante>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Riquadro titolo="Committente" azioni={dati.cliente && puo("clienti") ? <Link href={`/clienti/${dati.cliente.id}`} className="text-sm font-medium text-brand-600 hover:underline">Scheda cliente</Link> : undefined}>
          {dati.cliente ? (
            <dl className="grid grid-cols-1 gap-3">
              <Dato etichetta="Nome">{nomeCliente(dati.cliente)}</Dato>
              <Dato etichetta="Codice fiscale">{dati.cliente.codiceFiscale}</Dato>
              <Dato etichetta="Partita IVA">{dati.cliente.piva}</Dato>
              <Dato etichetta="Cellulare">{dati.cliente.cellulare && <a className="text-brand-600 hover:underline" href={`tel:${dati.cliente.cellulare}`}>{dati.cliente.cellulare}</a>}</Dato>
              <Dato etichetta="Email">{dati.cliente.email && <a className="text-brand-600 hover:underline" href={`mailto:${dati.cliente.email}`}>{dati.cliente.email}</a>}</Dato>
              <Dato etichetta="Residenza / sede">{fmtIndirizzo(dati.cliente)}</Dato>
            </dl>
          ) : <p className="text-sm text-slate-500">Cliente non trovato.</p>}
        </Riquadro>
        <Riquadro titolo="Importi (IVA esclusa)" azioni={scrivi ? <Pulsante variante="fantasma" piccolo icona={<Pencil className="h-4 w-4" />} onClick={onModifica}>Modifica</Pulsante> : undefined}>
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between"><dt className="text-slate-500">Opere</dt><dd className="num">{euro(c.importoOpere)}</dd></div>
            <div className="flex justify-between"><dt className="text-slate-500">Materiali</dt><dd className="num">{euro(c.importoMateriali)}</dd></div>
            <div className="flex justify-between border-t border-slate-100 pt-2 font-semibold dark:border-slate-800"><dt>Totale</dt><dd className="num">{euro(totale)}</dd></div>
            <div className="flex justify-between text-xs text-slate-500"><dt>Aliquota IVA</dt><dd>{perc(c.iva)}</dd></div>
          </dl>
        </Riquadro>
        <Riquadro titolo="Date" azioni={scrivi ? <Pulsante variante="fantasma" piccolo icona={<Pencil className="h-4 w-4" />} onClick={onModifica}>Modifica</Pulsante> : undefined}>
          <dl className="grid grid-cols-2 gap-3">
            <Dato etichetta="Inizio lavori">{data(c.dataInizio) || "—"}</Dato>
            <Dato etichetta="Consegna prevista">{data(c.dataFinePrevista) || "—"}</Dato>
            <Dato etichetta="Fine effettiva">{data(c.dataFineEffettiva) || "—"}</Dato>
            <Dato etichetta="Giorni di ritardo">{String(dati.giorniRitardo)}</Dato>
          </dl>
        </Riquadro>
      </div>

      <Riquadro
        titolo={`Checklist documenti (${completati}/${checklist.length})`}
        azioni={
          <>
            {scrivi && <Pulsante variante="fantasma" piccolo icona={<ListRestart className="h-4 w-4" />} onClick={ripristina}>Voci mancanti</Pulsante>}
            <Pulsante variante="secondario" piccolo icona={<Plus className="h-4 w-4" />} onClick={() => nuovoDoc("checklist", null, "Nuova voce della checklist")}>Aggiungi voce</Pulsante>
          </>
        }
      >
        <div className="mb-3"><Barra valore={checklist.length ? (completati / checklist.length) * 100 : 0} colore="bg-emerald-500" /></div>
        {checklist.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-300 p-4 text-center text-sm text-slate-500 dark:border-slate-700">La checklist è vuota. {scrivi ? "Usa \"Voci mancanti\" per aggiungere l'elenco base." : ""}</p>
        ) : (
          <ul className="grid gap-2 xl:grid-cols-2">
            {checklist.map((d) => <RigaDocumento key={d.id} doc={d} cantiereId={c.id} scelti={scelti} onScegli={scegli} conStato onModifica={modificaDoc} />)}
          </ul>
        )}
      </Riquadro>

      <Riquadro
        titolo="Altri documenti"
        azioni={
          <>
            <Pulsante variante="fantasma" piccolo icona={<FolderPlus className="h-4 w-4" />} onClick={() => setCartella({ nome: "" })}>Nuova cartella</Pulsante>
            <Pulsante variante="secondario" piccolo icona={<Plus className="h-4 w-4" />} onClick={() => nuovoDoc("aggiuntivo", null, "Nuovo documento")}>Aggiungi documento</Pulsante>
          </>
        }
      >
        {gruppiCartelle.length === 0 && <p className="rounded-lg border border-dashed border-slate-300 p-4 text-center text-sm text-slate-500 dark:border-slate-700">Crea delle cartelle (es. "Foto prima dei lavori", "Certificazioni") e mettici i documenti.</p>}
        <div className="space-y-4">
          {gruppiCartelle.map((g) => (
            <div key={g.id ?? "altri"}>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-2 font-semibold"><Folder className="h-4 w-4 text-brand-500" /> {g.nome} <span className="text-xs font-normal text-slate-500">({g.docs.length})</span></p>
                <div className="flex gap-1">
                  {g.id && <Pulsante variante="fantasma" piccolo icona={<Plus className="h-4 w-4" />} onClick={() => nuovoDoc("aggiuntivo", g.id, `Nuovo documento in "${g.nome}"`)}>Documento</Pulsante>}
                  {g.id && <PulsanteIcona etichetta="Rinomina cartella" onClick={() => setCartella({ id: g.id!, nome: g.nome })}><Pencil className="h-4 w-4" /></PulsanteIcona>}
                  {g.id && <PulsanteIcona etichetta="Elimina cartella" onClick={() => eliminaCartella(g.id!, g.nome)}><Trash2 className="h-4 w-4 text-red-600" /></PulsanteIcona>}
                </div>
              </div>
              {g.docs.length === 0 ? <p className="text-sm text-slate-500">Cartella vuota.</p> : (
                <ul className="grid gap-2 xl:grid-cols-2">
                  {g.docs.map((d) => <RigaDocumento key={d.id} doc={d} cantiereId={c.id} scelti={scelti} onScegli={scegli} onModifica={modificaDoc} />)}
                </ul>
              )}
            </div>
          ))}
        </div>
        <div className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-800">
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-2 font-semibold"><Img className="h-4 w-4 text-brand-500" /> Foto e file del cantiere</p>
            <div className="flex flex-wrap gap-2"><CaricaFile tipoEntita="cantieri" idEntita={c.id} cantiereId={c.id} /></div>
          </div>
          {dati.generali.length === 0 && <p className="text-sm text-slate-500">Nessun file.</p>}
          <ElencoFile cantiereId={c.id} file={dati.generali} scelti={scelti} onScegli={scegli} eliminabili />
        </div>
      </Riquadro>

      <Riquadro titolo="Documenti di pagamento" azioni={<Pulsante variante="secondario" piccolo icona={<Plus className="h-4 w-4" />} onClick={() => nuovoDoc("pagamento", null, "Nuovo documento di pagamento")}>Aggiungi</Pulsante>}>
        {pagamenti.length === 0 ? <p className="text-sm text-slate-500">Bonifici, fatture, ricevute: aggiungili qui con il file allegato.</p> : (
          <ul className="grid gap-2 xl:grid-cols-2">
            {pagamenti.map((d) => <RigaDocumento key={d.id} doc={d} cantiereId={c.id} scelti={scelti} onScegli={scegli} onModifica={modificaDoc} />)}
          </ul>
        )}
      </Riquadro>

      <Riquadro titolo="Documentazione ereditata dalla pratica" azioni={dati.pratica && puo("pratiche") ? <Link href={`/pratiche/${dati.pratica.id}`} className="text-sm font-medium text-brand-600 hover:underline">Apri la pratica</Link> : undefined}>
        {!dati.pratica ? <p className="text-sm text-slate-500">Il cantiere non è collegato a una pratica.</p>
          : dati.ereditati.length === 0 ? <p className="text-sm text-slate-500">La pratica non ha file allegati.</p>
            : <ElencoFile cantiereId={c.id} file={dati.ereditati} scelti={scelti} onScegli={scegli} />}
      </Riquadro>

      <Riquadro titolo="Cartello di cantiere e QR code">
        <p className="mb-3 text-sm text-slate-600 dark:text-slate-300">Il QR porta a una pagina pubblica con i soli dati non riservati: impresa, indirizzo, date e contatti dell'impresa.</p>
        <div className="flex flex-wrap gap-2">
          <LinkPdf href={`/api/cantieri/${c.id}/cartello.pdf`} variante="primario"><FileText className="h-4 w-4" /> Cartello di cantiere (PDF)</LinkPdf>
          <LinkPdf href={`/api/cantieri/${c.id}/qr.pdf`}><QrCode className="h-4 w-4" /> QR code (PDF)</LinkPdf>
        </div>
        {dati.urlPubblico && (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 p-2 text-sm dark:bg-slate-800/50">
            <span className="min-w-0 flex-1 truncate font-mono text-xs">{dati.urlPubblico}</span>
            <PulsanteIcona etichetta="Copia indirizzo" onClick={copia}><Copy className="h-4 w-4" /></PulsanteIcona>
            <a href={dati.urlPubblico} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Apri la pagina pubblica"><ExternalLink className="h-4 w-4" /></a>
          </div>
        )}
      </Riquadro>

      {modulo && (
        <FinestraRisorsa aperta onChiudi={() => setModulo(null)} nome="cantiere_documenti" titolo={modulo.titolo} iniziale={modulo.iniziale} soloCampi={modulo.campi} onSalvato={aggiorna}
          extra={!modulo.iniziale.id ? <p className="text-xs text-slate-500">Dopo il salvataggio puoi allegare il file dalla riga del documento.</p> : undefined} />
      )}
      {cartella && (
        <FinestraNome titolo={cartella.id ? "Rinomina cartella" : "Nuova cartella"} valore={cartella.nome} onCambia={(nome) => setCartella({ ...cartella, nome })} onSalva={salvaCartella} onChiudi={() => setCartella(null)} />
      )}
      <FinestraEmail aperta={email} onChiudi={() => setEmail(false)} tipoTesto="documenti" destinatario={dati.cliente?.email}
        valori={{ cliente: nomeCliente(dati.cliente), cantiere: c.nome || c.indirizzo || "" }}
        nota={<p className="text-sm text-slate-600 dark:text-slate-300">Allegati: {tuttiIFile.filter((a) => scelti.has(a.id)).map((a) => a.nome).join(", ")}</p>}
        onInvia={(d) => api.post(`/api/cantieri/${c.id}/email`, { ...d, allegati: [...scelti] }).then(() => setScelti(new Set()))} />
    </div>
  );
}

function FinestraNome({ titolo, valore, onCambia, onSalva, onChiudi }: { titolo: string; valore: string; onCambia: (v: string) => void; onSalva: () => void; onChiudi: () => void }) {
  return (
    <FinestraSemplice titolo={titolo} onChiudi={onChiudi} onSalva={onSalva}>
      <label className="etichetta" htmlFor="nome-cartella">Nome della cartella</label>
      <input id="nome-cartella" className="campo" autoFocus value={valore} onChange={(e) => onCambia(e.target.value)} onKeyDown={(e) => e.key === "Enter" && onSalva()} />
    </FinestraSemplice>
  );
}

function FinestraSemplice({ titolo, children, onChiudi, onSalva }: { titolo: string; children: ReactNode; onChiudi: () => void; onSalva: () => void }) {
  return (
    <FinestraBase aperta titolo={titolo} onChiudi={onChiudi} piedi={<><Pulsante variante="secondario" onClick={onChiudi}>Annulla</Pulsante><Pulsante onClick={onSalva}>Salva</Pulsante></>}>
      {children}
    </FinestraBase>
  );
}
