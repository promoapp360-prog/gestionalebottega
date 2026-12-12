// Scheda "Operativa": collegamenti, gruppo WhatsApp, persone assegnate, cronoprogramma con barre,
// presenze del cantiere, rapportini giornalieri con foto e PDF del periodo.
import { useMemo, useState, type ReactNode } from "react";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle, CalendarClock, ClipboardList, ExternalLink, FileText, HardHat, MessageCircle, Pencil, Phone, Plus, Trash2, UserPlus,
} from "lucide-react";
import { api, qs, useDato, useElenco } from "@/lib/api";
import { useSessione } from "@/lib/sessione";
import { Allegati } from "@/components/Allegati";
import { ElencoOrdinabile } from "@/components/Kanban";
import { LinkPdf, linkWhatsapp } from "@/components/Comuni";
import { Barra, Caricamento, Etichetta, Finestra, Input, Pulsante, PulsanteIcona, Scelta, Scheda, cx, useConferma, useToast } from "@/components/ui";
import { STATI_PRATICA, STATI_PREVENTIVO, etichetta } from "@shared/costanti";
import { NOMI_RUOLI, type Ruolo } from "@shared/permessi";
import { aggiungiGiorni, differenzaGiorni, oggiRoma } from "@shared/calcoli";
import { data, numero, perc } from "@shared/formati";
import { Dato, FinestraRisorsa, useAggiorna, type Completo, type Fase } from "./comuni";

// ---------- cronoprogramma a barre (scorrevole sul telefono) ----------
function Gantt({ fasi }: { fasi: Fase[] }) {
  const oggi = oggiRoma();
  const date = fasi.flatMap((f) => [f.inizioPrevisto, f.finePrevista, f.inizioEffettivo, f.fineEffettiva]).filter(Boolean) as string[];
  if (!date.length) return <p className="rounded-lg border border-dashed border-slate-300 p-4 text-center text-sm text-slate-500 dark:border-slate-700">Inserisci le date previste delle fasi per vedere le barre.</p>;
  const min = date.reduce((m, x) => (x < m ? x : m));
  const max = date.reduce((m, x) => (x > m ? x : m), oggi > min ? oggi : min);
  const giorni = differenzaGiorni(min, max) + 1;
  const pxGiorno = Math.max(8, Math.min(28, Math.round(900 / giorni)));
  const largo = giorni * pxGiorno;
  const x = (g: string) => differenzaGiorni(min, g) * pxGiorno;
  const passo = giorni > 120 ? 30 : giorni > 30 ? 7 : 1;
  const tacche: string[] = [];
  for (let i = 0; i < giorni; i += passo) tacche.push(aggiungiGiorni(min, i));
  return (
    <div className="scorri-x overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
      <div className="relative" style={{ width: largo + 160 }}>
        <div className="flex border-b border-slate-200 bg-slate-50 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-800/50">
          <div className="sticky left-0 z-10 w-40 shrink-0 bg-slate-50 px-2 py-1.5 font-semibold dark:bg-slate-800">Fase</div>
          <div className="relative h-7" style={{ width: largo }}>
            {tacche.map((t) => <span key={t} className="absolute top-1.5 whitespace-nowrap border-l border-slate-300 pl-1 dark:border-slate-600" style={{ left: x(t) }}>{data(t).slice(0, 5)}</span>)}
          </div>
        </div>
        {oggi >= min && oggi <= max && <div className="pointer-events-none absolute bottom-0 top-7 z-0 w-px bg-red-400" style={{ left: 160 + x(oggi) + pxGiorno / 2 }} title="Oggi" />}
        {fasi.map((f) => {
          const inRitardo = f.ritardo > 0;
          const durata = f.inizioPrevisto && f.finePrevista ? differenzaGiorni(f.inizioPrevisto, f.finePrevista) + 1 : 0;
          const fineEff = f.fineEffettiva || (f.inizioEffettivo ? (oggi > f.inizioEffettivo ? oggi : f.inizioEffettivo) : null);
          return (
            <div key={f.id} className="flex border-b border-slate-100 last:border-0 dark:border-slate-800">
              <div className="sticky left-0 z-10 w-40 shrink-0 truncate bg-white px-2 py-2 text-sm dark:bg-slate-900" title={f.nome}>{f.nome}</div>
              <div className="relative h-10" style={{ width: largo }}>
                {f.inizioPrevisto && f.finePrevista && durata > 0 && (
                  <div className="absolute top-2 h-3.5 overflow-hidden rounded bg-slate-200 dark:bg-slate-700" style={{ left: x(f.inizioPrevisto), width: Math.max(durata * pxGiorno, 4) }} title={`Previsto: ${data(f.inizioPrevisto)} - ${data(f.finePrevista)} · ${perc(f.percentuale)}`}>
                    <div className="h-full bg-brand-500" style={{ width: `${Math.min(100, Math.max(0, f.percentuale))}%` }} />
                  </div>
                )}
                {f.inizioEffettivo && fineEff && (
                  <div className={cx("absolute top-6 h-1.5 rounded", inRitardo ? "bg-red-500" : "bg-emerald-500")} style={{ left: x(f.inizioEffettivo), width: Math.max((differenzaGiorni(f.inizioEffettivo, fineEff) + 1) * pxGiorno, 4) }} title={`Effettivo: ${data(f.inizioEffettivo)} - ${data(f.fineEffettiva) || "in corso"}`} />
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Cronoprogramma({ dati }: { dati: Completo }) {
  const toast = useToast();
  const conferma = useConferma();
  const aggiorna = useAggiorna(dati.cantiere.id);
  const [modulo, setModulo] = useState<Record<string, any> | null>(null);
  const fasi = dati.fasi;
  const ordina = async (ids: number[]) => {
    try {
      await api.post("/api/cantiere_fasi/riordina", { ids });
      aggiorna();
    } catch (e) {
      toast.errore(e);
    }
  };
  const elimina = async (f: Fase) => {
    if (!(await conferma({ titolo: "Eliminare la fase?", testo: `"${f.nome}" finirà nel cestino.`, conferma: "Elimina", pericolo: true }))) return;
    try {
      await api.del(`/api/cantiere_fasi/${f.id}`);
      aggiorna();
    } catch (e) {
      toast.errore(e);
    }
  };
  const percentuale = async (f: Fase, p: number) => {
    try {
      const extra: Record<string, unknown> = { percentuale: p };
      if (p > 0 && !f.inizioEffettivo) extra.inizioEffettivo = oggiRoma();
      if (p >= 100 && !f.fineEffettiva) extra.fineEffettiva = oggiRoma();
      await api.patch(`/api/cantiere_fasi/${f.id}`, extra);
      aggiorna();
    } catch (e) {
      toast.errore(e);
    }
  };
  return (
    <Scheda
      titolo={<span className="flex items-center gap-2"><CalendarClock className="h-4 w-4" /> Cronoprogramma</span>}
      azioni={
        <>
          <LinkPdf href={`/api/cantieri/${dati.cantiere.id}/cronoprogramma.pdf`}><FileText className="h-4 w-4" /> PDF</LinkPdf>
          <Pulsante icona={<Plus className="h-4 w-4" />} onClick={() => setModulo({ cantiereId: dati.cantiere.id, percentuale: 0, ordine: fasi.length })}>Aggiungi fase</Pulsante>
        </>
      }
    >
      {fasi.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 p-4 text-center text-sm text-slate-500 dark:border-slate-700">Nessuna fase. Aggiungi le fasi dei lavori con le date previste: l'avanzamento del cantiere si calcola da qui.</p>
      ) : (
        <div className="space-y-4">
          <Gantt fasi={fasi} />
          <p className="text-xs text-slate-500">Barra grigia: periodo previsto, la parte blu è la percentuale svolta. Linea sottile: periodo effettivo (rossa se in ritardo). Linea rossa verticale: oggi.</p>
          <ElencoOrdinabile
            elementi={fasi}
            onOrdina={ordina}
            riga={(f, maniglia) => (
              <div className="mb-2 flex items-stretch rounded-lg border border-slate-200 dark:border-slate-800">
                <div className="flex items-center">{maniglia}</div>
                <div className="min-w-0 flex-1 py-2 pr-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-medium">{f.nome}</p>
                    <div className="flex items-center gap-1">
                      {f.ritardo > 0 && <Etichetta colore="rosso"><AlertTriangle className="mr-1 h-3 w-3" />{f.ritardo} gg di ritardo</Etichetta>}
                      <PulsanteIcona etichetta="Modifica fase" onClick={() => setModulo({ ...f })}><Pencil className="h-4 w-4" /></PulsanteIcona>
                      <PulsanteIcona etichetta="Elimina fase" onClick={() => elimina(f)}><Trash2 className="h-4 w-4 text-red-600" /></PulsanteIcona>
                    </div>
                  </div>
                  <div className="grid gap-x-4 text-xs text-slate-600 dark:text-slate-300 sm:grid-cols-2">
                    <span>Previsto: {data(f.inizioPrevisto) || "—"} → {data(f.finePrevista) || "—"}</span>
                    <span>Effettivo: {data(f.inizioEffettivo) || "—"} → {data(f.fineEffettiva) || (f.inizioEffettivo ? "in corso" : "—")}</span>
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <div className="flex-1"><Barra valore={f.percentuale} colore={f.percentuale >= 100 ? "bg-emerald-500" : undefined} /></div>
                    <select aria-label={`Avanzamento di ${f.nome}`} className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2 text-sm tabular-nums dark:border-slate-700 dark:bg-slate-900"
                      value={String(f.percentuale)} onChange={(e) => percentuale(f, Number(e.target.value))}>
                      {[...new Set([...[0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100], f.percentuale])].sort((a, b) => a - b).map((p) => <option key={p} value={String(p)}>{numero(p, 2)}%</option>)}
                    </select>
                  </div>
                </div>
              </div>
            )}
          />
        </div>
      )}
      {modulo && (
        <FinestraRisorsa aperta onChiudi={() => setModulo(null)} nome="cantiere_fasi" titolo={modulo.id ? "Modifica fase" : "Nuova fase"}
          iniziale={modulo.id ? { id: modulo.id, nome: modulo.nome, inizioPrevisto: modulo.inizioPrevisto, finePrevista: modulo.finePrevista, inizioEffettivo: modulo.inizioEffettivo, fineEffettiva: modulo.fineEffettiva, percentuale: modulo.percentuale } : modulo}
          onSalvato={aggiorna} />
      )}
    </Scheda>
  );
}

// ---------- persone assegnate ----------
const TIPI_ASSEGNAZIONE = [
  { valore: "utente", etichetta: "Tecnici e utenti", singolare: "Tecnico / utente" },
  { valore: "subappaltatore", etichetta: "Subappaltatori", singolare: "Subappaltatore" },
  { valore: "artigiano", etichetta: "Artigiani", singolare: "Artigiano" },
  { valore: "operaio", etichetta: "Operai", singolare: "Operaio" },
];

function FinestraAssegna({ dati, onChiudi }: { dati: Completo; onChiudi: () => void }) {
  const toast = useToast();
  const aggiorna = useAggiorna(dati.cantiere.id);
  const persone = useDato<Record<string, { id: number; nome: string; extra?: string | null }[]>>("/api/cantieri/persone", ["cantieri", "persone"]);
  const [tipo, setTipo] = useState("utente");
  const [refId, setRefId] = useState("");
  const [ruolo, setRuolo] = useState("");
  const [attesa, setAttesa] = useState(false);
  const gia = new Set(dati.assegnazioni.filter((a) => a.tipo === tipo).map((a) => a.refId));
  const opzioni = (persone.data?.[tipo] ?? []).filter((p) => !gia.has(p.id)).map((p) => ({
    valore: p.id, etichetta: tipo === "utente" && p.extra ? `${p.nome} (${NOMI_RUOLI[p.extra as Ruolo] ?? p.extra})` : p.nome,
  }));
  const salva = async () => {
    if (!refId) return toast.errore("Scegli la persona.");
    setAttesa(true);
    try {
      await api.post("/api/cantiere_assegnazioni", { cantiereId: dati.cantiere.id, tipo, refId: Number(refId), ruolo: ruolo || null });
      toast.ok("Assegnazione salvata");
      aggiorna();
      onChiudi();
    } catch (e) {
      toast.errore(e);
    } finally {
      setAttesa(false);
    }
  };
  return (
    <Finestra aperta onChiudi={onChiudi} titolo="Assegna al cantiere"
      piedi={<><Pulsante variante="secondario" onClick={onChiudi}>Annulla</Pulsante><Pulsante onClick={salva} attesa={attesa}>Assegna</Pulsante></>}>
      <div className="space-y-4">
        <Scelta etichetta="Chi" vuota={false} opzioni={TIPI_ASSEGNAZIONE.map((t) => ({ valore: t.valore, etichetta: t.singolare }))} value={tipo} onChange={(e) => { setTipo(e.target.value); setRefId(""); }} />
        {persone.isLoading ? <Caricamento /> : (
          <Scelta etichetta="Persona" vuota="Scegli…" opzioni={opzioni} value={refId} onChange={(e) => setRefId(e.target.value)}
            aiuto={opzioni.length ? undefined : "Nessuna persona disponibile: aggiungila prima nelle anagrafiche."} />
        )}
        <Input etichetta="Ruolo nel cantiere (facoltativo)" placeholder="Es. direttore di cantiere, elettricista…" value={ruolo} onChange={(e) => setRuolo(e.target.value)} />
        {tipo === "utente" && <p className="text-xs text-slate-500">I tecnici di cantiere vedono solo i cantieri a cui sono assegnati.</p>}
      </div>
    </Finestra>
  );
}

function Assegnazioni({ dati }: { dati: Completo }) {
  const toast = useToast();
  const conferma = useConferma();
  const aggiorna = useAggiorna(dati.cantiere.id);
  const [aperta, setAperta] = useState(false);
  const scrivi = dati.permessi.scrivi;
  const togli = async (id: number, nome: string) => {
    if (!(await conferma({ titolo: "Togliere l'assegnazione?", testo: `${nome} non sarà più assegnato a questo cantiere.`, conferma: "Togli", pericolo: true }))) return;
    try {
      await api.del(`/api/cantiere_assegnazioni/${id}`);
      aggiorna();
    } catch (e) {
      toast.errore(e);
    }
  };
  return (
    <Scheda titolo={<span className="flex items-center gap-2"><HardHat className="h-4 w-4" /> Persone assegnate</span>}
      azioni={scrivi ? <Pulsante variante="secondario" piccolo icona={<UserPlus className="h-4 w-4" />} onClick={() => setAperta(true)}>Assegna</Pulsante> : undefined}>
      {dati.assegnazioni.length === 0 ? (
        <p className="text-sm text-slate-500">Nessuno assegnato. {scrivi ? "Assegna tecnici, subappaltatori, artigiani e operai." : ""}</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {TIPI_ASSEGNAZIONE.map((t) => {
            const lista = dati.assegnazioni.filter((a) => a.tipo === t.valore);
            if (!lista.length) return null;
            return (
              <div key={t.valore}>
                <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{t.etichetta}</p>
                <ul className="space-y-1.5">
                  {lista.map((a) => (
                    <li key={a.id} className="flex items-center gap-2 rounded-lg bg-slate-50 py-1 pl-3 pr-1 dark:bg-slate-800/50">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{a.nome}</p>
                        {a.ruolo && <p className="truncate text-xs text-slate-500">{a.ruolo}</p>}
                      </div>
                      {a.contatto && (
                        <>
                          <a href={`tel:${a.contatto}`} className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label={`Chiama ${a.nome}`}><Phone className="h-4 w-4" /></a>
                          <a href={linkWhatsapp(a.contatto)} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40" aria-label={`WhatsApp a ${a.nome}`}><MessageCircle className="h-4 w-4" /></a>
                        </>
                      )}
                      {scrivi && <PulsanteIcona etichetta="Togli" onClick={() => togli(a.id, a.nome)}><Trash2 className="h-4 w-4 text-red-600" /></PulsanteIcona>}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      )}
      {aperta && <FinestraAssegna dati={dati} onChiudi={() => setAperta(false)} />}
    </Scheda>
  );
}

// ---------- collegamenti e WhatsApp ----------
function Collegamenti({ dati }: { dati: Completo }) {
  const { puo } = useSessione();
  const toast = useToast();
  const aggiorna = useAggiorna(dati.cantiere.id);
  const c = dati.cantiere;
  const [link, setLink] = useState<string | null>(null);
  const salvaLink = async () => {
    try {
      await api.patch(`/api/cantieri/${c.id}`, { whatsappLink: link });
      toast.ok("Link salvato");
      setLink(null);
      aggiorna();
    } catch (e) {
      toast.errore(e);
    }
  };
  return (
    <Scheda titolo="Collegamenti">
      <dl className="grid gap-4 sm:grid-cols-2">
        <Dato etichetta="Pratica">
          {dati.pratica ? (
            puo("pratiche") ? <Link href={`/pratiche/${dati.pratica.id}`} className="text-brand-600 hover:underline">{dati.pratica.titolo || `Pratica ${dati.pratica.id}`}</Link> : <span>{dati.pratica.titolo || `Pratica ${dati.pratica.id}`}</span>
          ) : <span className="font-normal text-slate-500">Nessuna</span>}
          {dati.pratica && <span className="ml-2 text-xs font-normal text-slate-500">{etichetta(STATI_PRATICA, dati.pratica.stato)}</span>}
        </Dato>
        <Dato etichetta="Preventivo">
          {dati.preventivo ? (
            puo("preventiviLeggi") ? <Link href={`/preventivi/${dati.preventivo.id}`} className="text-brand-600 hover:underline">{dati.preventivo.numero}{dati.preventivo.oggetto ? ` · ${dati.preventivo.oggetto}` : ""}</Link> : <span>{dati.preventivo.numero}</span>
          ) : <span className="font-normal text-slate-500">Nessuno</span>}
          {dati.preventivo && <span className="ml-2 text-xs font-normal text-slate-500">{etichetta(STATI_PREVENTIVO, dati.preventivo.stato)}</span>}
        </Dato>
      </dl>
      <div className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-800">
        <p className="mb-2 text-sm font-medium">Gruppo WhatsApp del cantiere</p>
        {link === null ? (
          <div className="flex flex-wrap items-center gap-2">
            {c.whatsappLink ? (
              <a href={c.whatsappLink} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 font-medium text-white hover:bg-emerald-700 sm:flex-none">
                <MessageCircle className="h-5 w-5" /> Apri il gruppo WhatsApp
              </a>
            ) : <p className="text-sm text-slate-500">Nessun gruppo collegato.</p>}
            {dati.permessi.scrivi && <Pulsante variante="secondario" piccolo onClick={() => setLink(c.whatsappLink ?? "")}>{c.whatsappLink ? "Cambia link" : "Aggiungi link"}</Pulsante>}
          </div>
        ) : (
          <div className="flex flex-wrap items-end gap-2">
            <Input className="min-w-[220px] flex-1" type="url" etichetta="Link d'invito del gruppo" placeholder="https://chat.whatsapp.com/…" value={link} onChange={(e) => setLink(e.target.value)} aiuto="In WhatsApp: informazioni del gruppo → Invita tramite link → Copia link." />
            <Pulsante variante="secondario" onClick={() => setLink(null)}>Annulla</Pulsante>
            <Pulsante onClick={salvaLink}>Salva</Pulsante>
          </div>
        )}
      </div>
    </Scheda>
  );
}

// ---------- presenze ----------
function Presenze({ dati }: { dati: Completo }) {
  const { puo } = useSessione();
  const [dal, setDal] = useState("");
  const [al, setAl] = useState("");
  const q = useQuery<{ elenco: { id: number; data: string; nome: string; ore: number | null; codice: string | null; tipoPersona: string }[]; totaleOre: number; perPersona: { nome: string; tipoPersona: string; ore: number; giorni: number }[]; totaleRighe: number }>({
    queryKey: ["cantiere", dati.cantiere.id, "presenze", dal, al],
    queryFn: () => api.get(`/api/cantieri/${dati.cantiere.id}/presenze${qs({ dal, al })}`),
  });
  const [tutte, setTutte] = useState(false);
  const elenco = q.data?.elenco ?? [];
  return (
    <Scheda titolo={<span className="flex items-center gap-2"><ClipboardList className="h-4 w-4" /> Presenze del cantiere</span>}
      azioni={puo("presenze") ? <Link href="/presenze" className="inline-flex items-center gap-1 text-sm font-medium text-brand-600 hover:underline">Vai alle presenze <ExternalLink className="h-3.5 w-3.5" /></Link> : undefined}>
      <div className="mb-3 grid grid-cols-2 gap-3 sm:max-w-md">
        <Input etichetta="Dal" type="date" value={dal} onChange={(e) => setDal(e.target.value)} />
        <Input etichetta="Al" type="date" value={al} onChange={(e) => setAl(e.target.value)} />
      </div>
      {q.isLoading ? <Caricamento /> : elenco.length === 0 ? (
        <p className="text-sm text-slate-500">Nessuna presenza registrata su questo cantiere{dal || al ? " nel periodo" : ""}. Le presenze si segnano nella pagina Presenze indicando il cantiere.</p>
      ) : (
        <div className="space-y-3">
          <p className="text-sm">Totale ore: <strong className="tabular-nums">{numero(q.data!.totaleOre, 2)}</strong></p>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {q.data!.perPersona.map((p) => (
              <li key={p.nome + p.tipoPersona} className="flex justify-between rounded-lg bg-slate-50 px-3 py-2 text-sm dark:bg-slate-800/50">
                <span className="truncate">{p.nome} <span className="text-xs text-slate-500">({p.tipoPersona === "operaio" ? "operaio" : "artigiano"})</span></span>
                <span className="shrink-0 tabular-nums">{numero(p.ore, 2)} h · {p.giorni} gg</span>
              </li>
            ))}
          </ul>
          <div className="scorri-x overflow-x-auto">
            <table className="tabella w-full min-w-[420px]">
              <thead><tr><th>Data</th><th>Persona</th><th className="num">Ore</th><th>Codice</th></tr></thead>
              <tbody>
                {(tutte ? elenco : elenco.slice(0, 15)).map((p) => (
                  <tr key={p.id}><td>{data(p.data)}</td><td>{p.nome}</td><td className="num">{p.ore === null ? "—" : numero(p.ore, 2)}</td><td>{p.codice ?? ""}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          {elenco.length > 15 && !tutte && <Pulsante variante="fantasma" piccolo onClick={() => setTutte(true)}>Mostra tutte ({q.data!.totaleRighe})</Pulsante>}
        </div>
      )}
    </Scheda>
  );
}

// ---------- rapportini ----------
function Rapportini({ dati }: { dati: Completo }) {
  const toast = useToast();
  const conferma = useConferma();
  const aggiorna = useAggiorna(dati.cantiere.id);
  const { utente } = useSessione();
  const id = dati.cantiere.id;
  const [quanti, setQuanti] = useState(20);
  const q = useElenco<{ id: number; data: string; autoreId: number | null; testo: string | null; ore: number | null; meteo: string | null }>("rapportini", { f_cantiereId: id, perPagina: quanti });
  const [modulo, setModulo] = useState<Record<string, any> | null>(null);
  const oggi = oggiRoma();
  const inizioMese = `${oggi.slice(0, 8)}01`;
  const [dal, setDal] = useState(inizioMese);
  const [al, setAl] = useState(oggi);
  const elimina = async (r: { id: number; data: string }) => {
    if (!(await conferma({ titolo: "Eliminare il rapportino?", testo: `Il rapportino del ${data(r.data)} finirà nel cestino.`, conferma: "Elimina", pericolo: true }))) return;
    try {
      await api.del(`/api/rapportini/${r.id}`);
      q.refetch();
    } catch (e) {
      toast.errore(e);
    }
  };
  const righe = q.data?.righe ?? [];
  const autore = (aid: number | null) => (aid ? dati.utenti[aid] ?? "" : "");
  return (
    <Scheda titolo={<span className="flex items-center gap-2"><FileText className="h-4 w-4" /> Rapportini giornalieri</span>}
      azioni={<Pulsante icona={<Plus className="h-4 w-4" />} onClick={() => setModulo({ cantiereId: id, data: oggi })}>Nuovo rapportino</Pulsante>}>
      <div className="mb-4 flex flex-wrap items-end gap-2 rounded-lg bg-slate-50 p-3 dark:bg-slate-800/50">
        <Input etichetta="PDF dal" type="date" value={dal} onChange={(e) => setDal(e.target.value)} />
        <Input etichetta="al" type="date" value={al} onChange={(e) => setAl(e.target.value)} />
        <LinkPdf href={`/api/cantieri/${id}/rapportini.pdf${qs({ dal, al })}`}><FileText className="h-4 w-4" /> PDF del periodo</LinkPdf>
      </div>
      {q.isLoading ? <Caricamento /> : righe.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 p-4 text-center text-sm text-slate-500 dark:border-slate-700">Nessun rapportino. Scrivi cosa è stato fatto oggi e aggiungi le foto dal telefono.</p>
      ) : (
        <ul className="space-y-3">
          {righe.map((r) => (
            <li key={r.id} className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-semibold">{data(r.data)}</p>
                  <p className="text-xs text-slate-500">
                    {[autore(r.autoreId) && `di ${autore(r.autoreId)}`, r.ore !== null && `${numero(r.ore, 2)} ore`, r.meteo].filter(Boolean).join(" · ")}
                  </p>
                </div>
                <div className="flex">
                  <PulsanteIcona etichetta="Modifica rapportino" onClick={() => setModulo({ id: r.id, data: r.data, ore: r.ore, meteo: r.meteo, testo: r.testo })}><Pencil className="h-4 w-4" /></PulsanteIcona>
                  {(dati.permessi.scrivi || r.autoreId === utente?.id) && <PulsanteIcona etichetta="Elimina rapportino" onClick={() => elimina(r)}><Trash2 className="h-4 w-4 text-red-600" /></PulsanteIcona>}
                </div>
              </div>
              {r.testo && <p className="mt-2 whitespace-pre-line text-sm">{r.testo}</p>}
              <div className="mt-3"><Allegati tipoEntita="rapportini" idEntita={r.id} titolo="Foto" compatto /></div>
            </li>
          ))}
        </ul>
      )}
      {q.data && q.data.totale > righe.length && <Pulsante className="mt-3" variante="fantasma" onClick={() => setQuanti(quanti + 20)}>Mostra altri</Pulsante>}
      {modulo && (
        <FinestraRisorsa aperta onChiudi={() => setModulo(null)} nome="rapportini" titolo={modulo.id ? "Modifica rapportino" : "Nuovo rapportino"} iniziale={modulo}
          onSalvato={() => { q.refetch(); aggiorna(); }}
          extra={!modulo.id ? <p className="text-xs text-slate-500">Dopo il salvataggio puoi aggiungere le foto dal rapportino.</p> : undefined} />
      )}
    </Scheda>
  );
}

function Avanzamento({ dati }: { dati: Completo }) {
  const ritardoFasi = useMemo(() => dati.fasi.filter((f) => f.ritardo > 0).length, [dati.fasi]);
  const c = dati.cantiere;
  return (
    <Scheda titolo="Stato di avanzamento">
      <div className="flex items-center gap-3">
        <div className="flex-1"><Barra valore={dati.avanzamento} /></div>
        <strong className="text-lg tabular-nums">{dati.avanzamento}%</strong>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Dato etichetta="Fase attuale">{c.fase || "—"}</Dato>
        <Dato etichetta="Fasi">{`${dati.fasi.filter((f) => f.percentuale >= 100).length}/${dati.fasi.length} completate`}</Dato>
        <Dato etichetta="Consegna prevista">{data(c.dataFinePrevista) || "—"}</Dato>
        <Dato etichetta="Ritardo">{dati.giorniRitardo > 0 ? `${dati.giorniRitardo} giorni` : "Nessuno"}{ritardoFasi ? ` · ${ritardoFasi} fasi in ritardo` : ""}</Dato>
      </dl>
    </Scheda>
  );
}

export default function TabOperativa({ dati }: { dati: Completo }): ReactNode {
  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <Collegamenti dati={dati} />
        <Avanzamento dati={dati} />
      </div>
      <Assegnazioni dati={dati} />
      <Cronoprogramma dati={dati} />
      <Rapportini dati={dati} />
      <Presenze dati={dati} />
    </div>
  );
}
