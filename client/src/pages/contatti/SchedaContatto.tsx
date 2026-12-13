// Scheda di un contatto: dati, da dove arriva, storico di telefonate e note, promemoria, "Trasforma in cliente".
import { useState } from "react";
import { Link, useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlarmClock, Check, ClipboardList, Mail, MapPin, Megaphone, MessageCircle, MoreVertical, NotebookPen, Pencil, Phone, RefreshCw, Trash2, UserCheck, UserRound, Users, XCircle,
} from "lucide-react";
import { api, useDato } from "@/lib/api";
import { useSessione } from "@/lib/sessione";
import { Indietro, linkWhatsapp } from "@/components/Comuni";
import { toLocalInput } from "@/components/Campi";
import { MOTIVI_PERSO, STATI_CONTATTO, STATI_CONTATTO_APERTI, TIPI_ATTIVITA_CONTATTO, etichetta } from "@shared/costanti";
import { dataOra } from "@shared/formati";
import {
  AreaTesto, Avviso, Caricamento, Errore, Etichetta, Finestra, Input, Intestazione, Menu, Pulsante, PulsanteIcona, Scelta, Scheda, VoceMenu, cx, useConferma, useToast,
} from "@/components/ui";
import { SceltaCommerciale } from "../pratiche/SceltaCommerciale";
import { COLORE_STATO, FinestraContatto, SceltaAssegnatario, daQuanto, nomeFonte, nomeStato, type Contatto } from "./comuni";

interface Attivita { id: number; tipo: string; testo: string; autore: string | null; creatoIl: string }
interface Prom { id: number; testo: string; dataOra: string; fatto: boolean; utenteId: number | null }
interface Dati extends Contatto {
  assegnato: { id: number; nome: string } | null;
  metaRisposte: { domanda: string; risposta: string }[] | null;
  attivita: Attivita[]; promemoria: Prom[];
  cliente: { id: number; nome: string; eliminato: boolean } | null;
  possibiliClienti: { id: number; nome: string }[];
  doppioni: { id: number; nome: string; stato: string }[];
}

const ICONA_ATTIVITA: Record<string, typeof Phone> = { telefonata: Phone, whatsapp: MessageCircle, email: Mail, incontro: Users, nota: NotebookPen };
const collegamento = "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800";

function domaniAlle9(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(9, 0, 0, 0);
  return toLocalInput(d);
}

export default function SchedaContatto({ params }: { params: { id: string } }) {
  const id = Number(params.id);
  const [, vai] = useLocation();
  const { utente, puo } = useSessione();
  const toast = useToast();
  const conferma = useConferma();
  const qc = useQueryClient();
  const q = useDato<Dati>(`/api/contatti/${id}`, ["contatto", id]);

  const [modifica, setModifica] = useState(false);
  const [tipo, setTipo] = useState("telefonata");
  const [nota, setNota] = useState("");
  const [finestra, setFinestra] = useState<null | "perso" | "cliente" | "promemoria">(null);
  const [motivo, setMotivo] = useState(MOTIVI_PERSO[0]);
  const [altroMotivo, setAltroMotivo] = useState("");
  const [commercialeId, setCommercialeId] = useState<number | null>(null);
  const [clienteScelto, setClienteScelto] = useState<number | null>(null);
  const [titolo, setTitolo] = useState("");
  const [quando, setQuando] = useState(domaniAlle9());
  const [testoProm, setTestoProm] = useState("");
  const [attesa, setAttesa] = useState(false);

  if (q.isLoading) return <Caricamento />;
  if (q.error || !q.data) return <div><Indietro href="/contatti" testo="Contatti" /><Errore errore={q.error ?? new Error("Contatto non trovato.")} /></div>;
  const c = q.data;
  const aperto = STATI_CONTATTO_APERTI.includes(c.stato);

  const aggiorna = () => {
    qc.invalidateQueries({ queryKey: ["contatto", id] });
    qc.invalidateQueries({ queryKey: ["contatti"] });
    qc.invalidateQueries({ queryKey: ["notifiche"] });
  };
  /** Esegue una chiamata mostrando l'attesa, l'esito e ricaricando la scheda. */
  const esegui = async (fn: () => Promise<unknown>, fatto?: string) => {
    setAttesa(true);
    try {
      await fn();
      if (fatto) toast.ok(fatto);
      aggiorna();
      return true;
    } catch (e) {
      toast.errore(e);
      return false;
    } finally {
      setAttesa(false);
    }
  };

  const cambiaStato = (stato: string) => esegui(() => api.patch(`/api/contatti/${id}`, { stato }), `Stato: ${nomeStato(stato)}`);
  const registraAttivita = async () => {
    if (tipo === "nota" && !nota.trim()) return toast.errore("Scrivi la nota.");
    if (await esegui(() => api.post(`/api/contatti/${id}/attivita`, { tipo, testo: nota }), "Aggiunto allo storico")) setNota("");
  };
  const segnaPerso = async () => {
    const m = motivo === "Altro" ? altroMotivo.trim() || "Altro" : motivo;
    if (await esegui(() => api.patch(`/api/contatti/${id}`, { stato: "perso", motivoPerso: m }), "Contatto segnato come perso")) setFinestra(null);
  };
  const apriCliente = () => {
    setCommercialeId(c.assegnatoA ?? (utente?.ruolo === "commerciale" ? utente.id : null));
    setClienteScelto(c.possibiliClienti[0]?.id ?? null);
    setTitolo("");
    setFinestra("cliente");
  };
  const trasforma = async () => {
    if (!commercialeId) return toast.errore("Scegli il commerciale che seguirà la pratica.");
    setAttesa(true);
    try {
      const r = await api.post<{ praticaId: number }>(`/api/contatti/${id}/converti`, { commercialeId, clienteId: clienteScelto, titolo });
      aggiorna();
      qc.invalidateQueries({ queryKey: ["clienti"] });
      qc.invalidateQueries({ queryKey: ["pratiche"] });
      toast.ok("È diventato cliente: pratica aperta");
      vai(`/pratiche/${r.praticaId}`);
    } catch (e) {
      toast.errore(e);
    } finally {
      setAttesa(false);
    }
  };
  const salvaPromemoria = async () => {
    const d = new Date(quando);
    if (!quando || Number.isNaN(d.getTime())) return toast.errore("Indica data e ora.");
    if (await esegui(() => api.post(`/api/contatti/${id}/promemoria`, { testo: testoProm, dataOra: d.toISOString() }), "Promemoria salvato")) {
      setFinestra(null);
      setTestoProm("");
      qc.invalidateQueries({ queryKey: ["promemoria"] });
    }
  };
  const elimina = async () => {
    const ok = await conferma({ titolo: "Eliminare il contatto?", testo: `"${c.nomeCompleto}" finirà nel cestino: potrà essere ripristinato entro 30 giorni.`, conferma: "Elimina", pericolo: true });
    if (!ok) return;
    if (await esegui(() => api.del(`/api/contatti/${id}`), "Contatto spostato nel cestino")) vai("/contatti");
  };

  return (
    <div>
      <Intestazione
        indietro={<Indietro href="/contatti" testo="Contatti" />}
        titolo={c.nomeCompleto}
        sottotitolo={
          <span className="flex flex-wrap items-center gap-2">
            <Etichetta colore={COLORE_STATO[c.stato]}>{nomeStato(c.stato)}</Etichetta>
            <span>Arrivato {daQuanto(c.ricevutoIl)} · {dataOra(c.ricevutoIl)}</span>
          </span>
        }
        azioni={
          <>
            {c.stato !== "cliente" && puo("clienti") && <Pulsante variante="successo" icona={<UserCheck className="h-4 w-4" />} onClick={apriCliente}>Trasforma in cliente</Pulsante>}
            <Pulsante variante="secondario" icona={<Pencil className="h-4 w-4" />} onClick={() => setModifica(true)}>Modifica</Pulsante>
            <Menu pulsante={(apri) => <PulsanteIcona etichetta="Altre azioni" onClick={apri} className="border border-slate-300 dark:border-slate-700"><MoreVertical className="h-5 w-5" /></PulsanteIcona>}>
              {(chiudi) => (
                <>
                  {aperto && <VoceMenu icona={<XCircle className="h-4 w-4" />} onClick={() => { chiudi(); setFinestra("perso"); }}>Segna come perso</VoceMenu>}
                  {c.stato === "perso" && <VoceMenu icona={<RefreshCw className="h-4 w-4" />} onClick={() => { chiudi(); cambiaStato("contattato"); }}>Riapri il contatto</VoceMenu>}
                  <VoceMenu icona={<Trash2 className="h-4 w-4" />} pericolo onClick={() => { chiudi(); elimina(); }}>Elimina</VoceMenu>
                </>
              )}
            </Menu>
          </>
        }
      />

      <div className="mb-4 space-y-2">
        {c.metaDaLeggere && (
          <Avviso tipo="attenzione">
            Meta ha avvisato che è arrivato questo contatto, ma non è stato possibile leggerne i dati (token della pagina mancante o scaduto).{" "}
            <button type="button" className="font-medium underline" onClick={() => esegui(() => api.post(`/api/contatti/${id}/rileggi`), "Dati letti da Meta")}>Riprova a leggerli</button>
          </Avviso>
        )}
        {c.cliente && (
          <Avviso>
            È diventato cliente: <Link href={`/clienti/${c.cliente.id}`} className="font-medium underline">{c.cliente.nome}</Link>
            {c.praticaId && <> · <Link href={`/pratiche/${c.praticaId}`} className="font-medium underline">Pratica n. {c.praticaId}</Link></>}
          </Avviso>
        )}
        {c.possibiliClienti.length > 0 && (
          <Avviso>
            Stesso telefono o email di un cliente già in anagrafica:{" "}
            {c.possibiliClienti.map((x, i) => <span key={x.id}>{i > 0 && ", "}<Link href={`/clienti/${x.id}`} className="font-medium underline">{x.nome}</Link></span>)}
          </Avviso>
        )}
        {c.doppioni.length > 0 && (
          <Avviso tipo="attenzione">
            Ha già scritto altre volte:{" "}
            {c.doppioni.map((x, i) => <span key={x.id}>{i > 0 && ", "}<Link href={`/contatti/${x.id}`} className="font-medium underline">{x.nome} ({nomeStato(x.stato).toLowerCase()})</Link></span>)}
          </Avviso>
        )}
        {c.stato === "perso" && c.motivoPerso && <Avviso tipo="attenzione">Perso: {c.motivoPerso}</Avviso>}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <div className="space-y-4">
          <Scheda titolo="Contatto">
            <div className="flex flex-wrap gap-2">
              {c.telefono && <a href={`tel:${c.telefono.replace(/[^\d+]/g, "")}`} className={collegamento}><Phone className="h-4 w-4" /> Chiama</a>}
              {c.telefono && (
                <a href={linkWhatsapp(c.telefono, `Buongiorno${c.nome ? ` ${c.nome}` : ""}, sono ${utente?.nome ?? ""} de La Bottega degli Artigiani. La contatto per la sua richiesta.`)} target="_blank" rel="noopener noreferrer"
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 text-sm font-medium text-white hover:bg-emerald-700">
                  <MessageCircle className="h-4 w-4" /> WhatsApp
                </a>
              )}
              {c.email && <a href={`mailto:${c.email}`} className={collegamento}><Mail className="h-4 w-4" /> Email</a>}
            </div>
            <dl className="mt-4 space-y-2 text-sm">
              {c.telefono && <div className="flex items-center gap-2"><Phone className="h-4 w-4 shrink-0 text-slate-400" /><dd>{c.telefono}</dd></div>}
              {c.email && <div className="flex items-center gap-2"><Mail className="h-4 w-4 shrink-0 text-slate-400" /><dd className="min-w-0 break-all">{c.email}</dd></div>}
              {c.citta && <div className="flex items-center gap-2"><MapPin className="h-4 w-4 shrink-0 text-slate-400" /><dd>{c.citta}</dd></div>}
              {!c.telefono && !c.email && <p className="text-slate-500">Nessun recapito.</p>}
            </dl>
            {c.richiesta && (
              <div className="mt-4">
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Cosa chiede</p>
                <p className="mt-1 whitespace-pre-line text-sm">{c.richiesta}</p>
              </div>
            )}
          </Scheda>

          <Scheda titolo="Stato e assegnazione">
            <div className="space-y-3">
              {c.stato === "cliente" ? (
                <p className="text-sm text-slate-600 dark:text-slate-300">Il lavoro prosegue nella pratica del cliente.</p>
              ) : (
                <Scelta
                  etichetta="Stato"
                  vuota={false}
                  opzioni={STATI_CONTATTO.filter((s) => STATI_CONTATTO_APERTI.includes(s.valore) || s.valore === c.stato)}
                  value={c.stato}
                  disabled={attesa}
                  onChange={(e) => cambiaStato(e.target.value)}
                />
              )}
              <SceltaAssegnatario valore={c.assegnatoA} onCambia={(a) => esegui(() => api.patch(`/api/contatti/${id}`, { assegnatoA: a }), a ? "Contatto assegnato" : "Assegnazione tolta")} />
              {c.assegnato && !puo("contattiTutti") && c.assegnatoA !== utente?.id && <p className="flex items-center gap-1 text-xs text-slate-500"><UserRound className="h-3.5 w-3.5" />Seguito da {c.assegnato.nome}</p>}
            </div>
          </Scheda>

          <Scheda titolo="Da dove arriva">
            <dl className="space-y-1.5 text-sm">
              <div className="flex items-center gap-2"><Megaphone className="h-4 w-4 shrink-0 text-slate-400" /><dd className="font-medium">{nomeFonte(c)}</dd></div>
              {c.metaCampagna && <div><dt className="inline text-slate-500">Campagna: </dt><dd className="inline">{c.metaCampagna}</dd></div>}
              {c.metaGruppo && <div><dt className="inline text-slate-500">Gruppo di inserzioni: </dt><dd className="inline">{c.metaGruppo}</dd></div>}
              {c.metaAnnuncio && <div><dt className="inline text-slate-500">Inserzione: </dt><dd className="inline">{c.metaAnnuncio}</dd></div>}
              {c.metaModulo && <div><dt className="inline text-slate-500">Modulo: </dt><dd className="inline">{c.metaModulo}</dd></div>}
            </dl>
            {c.metaRisposte && c.metaRisposte.length > 0 && (
              <details className="mt-3">
                <summary className="cursor-pointer text-sm font-medium text-brand-600 dark:text-brand-300">Tutte le risposte del modulo</summary>
                <dl className="mt-2 space-y-2 text-sm">
                  {c.metaRisposte.map((r, i) => <div key={i}><dt className="text-xs text-slate-500">{r.domanda}</dt><dd className="break-words">{r.risposta}</dd></div>)}
                </dl>
              </details>
            )}
          </Scheda>
        </div>

        <div className="space-y-4">
          <Scheda titolo="Promemoria" azioni={<Pulsante variante="secondario" piccolo icona={<AlarmClock className="h-4 w-4" />} onClick={() => { setQuando(domaniAlle9()); setFinestra("promemoria"); }}>Ricordami di richiamare</Pulsante>}>
            {c.promemoria.length === 0 ? <p className="text-sm text-slate-500">Nessun promemoria. Se non risponde, fissane uno per riprovare.</p> : (
              <ul className="space-y-2">
                {c.promemoria.map((p) => {
                  const scaduto = !p.fatto && new Date(p.dataOra).getTime() < Date.now();
                  return (
                    <li key={p.id} className="flex items-center gap-2 text-sm">
                      {p.utenteId === utente?.id && !p.fatto
                        ? <PulsanteIcona etichetta="Segna come fatto" className="border border-slate-300 dark:border-slate-700" onClick={() => esegui(async () => { await api.patch(`/api/promemoria/${p.id}`, { fatto: true }); qc.invalidateQueries({ queryKey: ["promemoria"] }); }, "Promemoria fatto")}><Check className="h-4 w-4" /></PulsanteIcona>
                        : <span className="flex h-10 w-10 shrink-0 items-center justify-center text-slate-300">{p.fatto ? <Check className="h-4 w-4 text-emerald-500" /> : <AlarmClock className="h-4 w-4" />}</span>}
                      <div className="min-w-0">
                        <p className={cx(p.fatto && "text-slate-400 line-through")}>{p.testo}</p>
                        <p className={cx("text-xs", scaduto ? "font-medium text-red-600" : "text-slate-500")}>{dataOra(p.dataOra)}{scaduto ? " · scaduto" : ""}</p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Scheda>

          <Scheda titolo="Storico">
            <div className="mb-4 space-y-2">
              <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Cosa registrare">
                {TIPI_ATTIVITA_CONTATTO.map((t) => {
                  const Icona = ICONA_ATTIVITA[t.valore] ?? NotebookPen;
                  return (
                    <button key={t.valore} type="button" role="radio" aria-checked={tipo === t.valore} onClick={() => setTipo(t.valore)}
                      className={cx("inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border px-3 text-sm font-medium", tipo === t.valore ? "border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-900/30 dark:text-brand-200" : "border-slate-300 text-slate-600 dark:border-slate-700 dark:text-slate-300")}>
                      <Icona className="h-4 w-4" /> {t.etichetta}
                    </button>
                  );
                })}
              </div>
              <AreaTesto rows={2} placeholder={tipo === "nota" ? "Scrivi una nota…" : "Com'è andata? (facoltativo)"} value={nota} onChange={(e) => setNota(e.target.value)} aria-label="Testo" />
              <div className="flex justify-end"><Pulsante attesa={attesa} onClick={registraAttivita}>Aggiungi allo storico</Pulsante></div>
            </div>
            <ol className="space-y-3">
              {c.attivita.map((a) => {
                const sistema = a.tipo === "sistema";
                const Icona = ICONA_ATTIVITA[a.tipo] ?? ClipboardList;
                return (
                  <li key={a.id} className="flex gap-3">
                    <span className={cx("mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full", sistema ? "bg-slate-100 text-slate-400 dark:bg-slate-800" : "bg-brand-50 text-brand-600 dark:bg-brand-900/40 dark:text-brand-200")}><Icona className="h-4 w-4" /></span>
                    <div className="min-w-0 text-sm">
                      <p className={cx("whitespace-pre-line break-words", sistema && "text-slate-500")}>
                        {!sistema && a.testo !== etichetta(TIPI_ATTIVITA_CONTATTO, a.tipo) && <span className="font-medium">{etichetta(TIPI_ATTIVITA_CONTATTO, a.tipo)}: </span>}
                        {a.testo}
                      </p>
                      <p className="text-xs text-slate-500">{dataOra(a.creatoIl)}{a.autore ? ` · ${a.autore}` : ""}</p>
                    </div>
                  </li>
                );
              })}
            </ol>
          </Scheda>
        </div>
      </div>

      <FinestraContatto aperta={modifica} onChiudi={() => setModifica(false)} iniziale={c} />

      <Finestra aperta={finestra === "perso"} onChiudi={() => setFinestra(null)} titolo="Segna come perso"
        piedi={<><Pulsante variante="secondario" onClick={() => setFinestra(null)}>Annulla</Pulsante><Pulsante variante="pericolo" attesa={attesa} onClick={segnaPerso}>Segna come perso</Pulsante></>}>
        <div className="space-y-3">
          <p className="text-sm text-slate-600 dark:text-slate-300">Il motivo serve al resoconto: aiuta a capire quali campagne portano contatti buoni.</p>
          <Scelta etichetta="Motivo" vuota={false} opzioni={MOTIVI_PERSO.map((m) => ({ valore: m, etichetta: m }))} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
          {motivo === "Altro" && <Input etichetta="Quale?" value={altroMotivo} onChange={(e) => setAltroMotivo(e.target.value)} />}
        </div>
      </Finestra>

      <Finestra aperta={finestra === "cliente"} onChiudi={() => setFinestra(null)} titolo="Trasforma in cliente"
        piedi={<><Pulsante variante="secondario" onClick={() => setFinestra(null)}>Annulla</Pulsante><Pulsante variante="successo" attesa={attesa} onClick={trasforma}>Crea cliente e pratica</Pulsante></>}>
        <div className="space-y-3">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Viene aperta una pratica con la richiesta già scritta: da lì fissi il sopralluogo e prepari il preventivo. Non devi riscrivere niente.
          </p>
          {c.possibiliClienti.length > 0 ? (
            <Scelta
              etichetta="Cliente"
              vuota={false}
              opzioni={[...c.possibiliClienti.map((x) => ({ valore: x.id, etichetta: `Già in anagrafica: ${x.nome}` })), { valore: 0, etichetta: `Crea un nuovo cliente: ${c.nomeCompleto}` }]}
              value={clienteScelto ?? 0}
              onChange={(e) => setClienteScelto(Number(e.target.value) || null)}
            />
          ) : (
            <p className="text-sm">Nuovo cliente: <strong>{c.nomeCompleto}</strong></p>
          )}
          <SceltaCommerciale valore={commercialeId} onCambia={setCommercialeId} />
          <Input etichetta="Titolo della pratica (facoltativo)" placeholder="Es. Ristrutturazione bagno" value={titolo} onChange={(e) => setTitolo(e.target.value)} />
        </div>
      </Finestra>

      <Finestra aperta={finestra === "promemoria"} onChiudi={() => setFinestra(null)} titolo="Ricordami di richiamare"
        piedi={<><Pulsante variante="secondario" onClick={() => setFinestra(null)}>Annulla</Pulsante><Pulsante attesa={attesa} onClick={salvaPromemoria}>Salva promemoria</Pulsante></>}>
        <div className="space-y-3">
          <Input etichetta="Quando" type="datetime-local" value={quando} onChange={(e) => setQuando(e.target.value)} />
          <Input etichetta="Testo (facoltativo)" placeholder={`Richiamare ${c.nomeCompleto}`} value={testoProm} onChange={(e) => setTestoProm(e.target.value)} />
        </div>
      </Finestra>
    </div>
  );
}
