// Editor del preventivo: testa, sezioni numerate con voci, misure parziali, infissi, riepilogo,
// salvataggio (bozza / definitivo con revisioni), PDF, email, Excel interno, esito e cantiere.
import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft, Building2, CheckCircle2, Copy, FileDown, FileText, History, Lock, Mail, MoreVertical, Plus, Save, Trash2, XCircle,
} from "lucide-react";
import { api, apriPdf, scarica } from "@/lib/api";
import { FinestraEmail } from "@/components/Comuni";
import {
  Avviso, Caricamento, Errore, Etichetta, Finestra, Input, Menu, Pulsante, PulsanteIcona, Scelta, VoceMenu, cx, useConferma, useToast,
} from "@/components/ui";
import { STATI_PREVENTIVO } from "@shared/costanti";
import { riepilogoPreventivo } from "@shared/calcoli";
import { dataOra, euro, nomeCliente } from "@shared/formati";
import { VociSezioni } from "./VociSezioni";
import { FinestraVoce } from "./FinestraVoce";
import { FinestraPrezzario } from "./FinestraPrezzario";
import { FinestraVersioni, RiquadroInfissi, RiquadroPagamento, RiquadroRiepilogo, RiquadroTesta } from "./Riquadri";
import { COLORE_ETICHETTA_STATO, nomeStato, nuovoId, numeriVoci, type Infisso, type RispostaCompleta, type Sezione, type Testa, type Voce } from "./tipi";

const CAMPI_TESTA: (keyof Testa)[] = [
  "clienteId", "indirizzoCantiere", "oggetto", "data", "validitaGiorni", "tempiEsecuzione", "rate", "condizioniPagamento",
  "noteCliente", "noteInterne", "maggiorazione", "sconto", "iva", "minimoInfissi",
];

function testaDa(p: RispostaCompleta["preventivo"]): Testa {
  const t: any = {};
  for (const k of CAMPI_TESTA) t[k] = (p as any)[k] ?? null;
  t.rate = p.rate ?? [];
  t.sconto = p.sconto ?? 0;
  t.iva = p.iva ?? 10;
  if (p.maggiorazione !== undefined) t.maggiorazione = p.maggiorazione ?? 0;
  return t;
}

export default function EditorPreventivo({ params }: { params: { id: string } }) {
  const id = Number(params.id);
  const qc = useQueryClient();
  const toast = useToast();
  const conferma = useConferma();
  const [, vai] = useLocation();
  const q = useQuery<RispostaCompleta>({ queryKey: ["preventivi", id, "completo"], queryFn: () => api.get(`/api/preventivi/${id}/completo`), staleTime: 0 });

  const [dati, setDati] = useState<RispostaCompleta | null>(null);
  const [testa, setTesta] = useState<Testa | null>(null);
  const [sezioni, setSezioni] = useState<Sezione[]>([]);
  const [infissi, setInfissi] = useState<Infisso[]>([]);
  const [salvato, setSalvato] = useState("");
  const [attesa, setAttesa] = useState<string | null>(null);
  const [voceAperta, setVoceAperta] = useState<{ sezioneId: number; voce: Voce; nuova?: boolean } | null>(null);
  const [prezzarioSez, setPrezzarioSez] = useState<number | null>(null);
  const [nuovaSez, setNuovaSez] = useState<string | null>(null);
  const [email, setEmail] = useState(false);
  const [versioni, setVersioni] = useState(false);

  const carica = (d: RispostaCompleta) => {
    const t = testaDa(d.preventivo);
    setDati(d);
    setTesta(t);
    setSezioni(d.sezioni);
    setInfissi(d.infissi);
    setSalvato(JSON.stringify({ testa: t, sezioni: d.sezioni, infissi: d.infissi }));
  };
  useEffect(() => { if (q.data) carica(q.data); }, [q.data]);

  const statoAttuale = useMemo(() => (testa ? JSON.stringify({ testa, sezioni, infissi }) : ""), [testa, sezioni, infissi]);
  const modificato = !!testa && statoAttuale !== salvato;

  useEffect(() => {
    if (!modificato) return;
    const f = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", f);
    return () => window.removeEventListener("beforeunload", f);
  }, [modificato]);

  const riepilogo = useMemo(() => riepilogoPreventivo(sezioni.flatMap((s) => s.voci), { maggiorazione: testa?.maggiorazione ?? 0, sconto: testa?.sconto, iva: testa?.iva }), [sezioni, testa]);

  if (q.isLoading || (!dati && !q.error)) return <Caricamento />;
  if (q.error || !dati || !testa) return <div className="space-y-3"><Link href="/preventivi" className="text-sm text-brand-600">← Preventivi</Link><Errore errore={q.error} /></div>;

  const p = dati.preventivo;
  const { scrivi, interni, margini } = dati.permessi;
  const cfg = dati.config;
  const magg = interni ? testa.maggiorazione ?? 0 : 0;
  const cambiaTesta = (x: Partial<Testa>) => setTesta({ ...testa, ...x });

  // ---------- salvataggi ----------
  /** Salva l'albero; se il preventivo è definitivo chiede conferma per aprire la revisione successiva. */
  const salva = async (silenzioso = false): Promise<boolean> => {
    if (!scrivi) return true;
    if (!modificato) return true;
    if (p.definitivo && !(await conferma({
      titolo: `Creare la revisione ${p.revisione + 1}?`,
      testo: `La revisione ${p.revisione} è definitiva e resta conservata nello storico. Salvando le modifiche si apre la revisione ${p.revisione + 1}, in bozza.`,
      conferma: `Crea revisione ${p.revisione + 1}`,
    }))) return false;
    setAttesa("salva");
    try {
      const r = await api.put<RispostaCompleta>(`/api/preventivi/${id}/completo`, { modificatoIl: p.modificatoIl, testa, sezioni, infissi });
      carica(r);
      qc.setQueryData(["preventivi", id, "completo"], r);
      qc.invalidateQueries({ queryKey: ["preventivi"], predicate: (x) => x.queryKey[1] !== id });
      if (!silenzioso) toast.ok(r.nuovaRevisione ? `Salvato: aperta la revisione ${r.preventivo.revisione}` : "Bozza salvata");
      return true;
    } catch (e) {
      toast.errore(e);
      return false;
    } finally {
      setAttesa(null);
    }
  };

  const salvaDefinitivo = async () => {
    if (!(await salva(true))) return;
    const rev = modificato && p.definitivo ? p.revisione + 1 : p.revisione;
    if (!(await conferma({ titolo: `Rendere definitiva la revisione ${rev}?`, testo: "La versione viene bloccata e salvata nello storico con i prezzi attuali. Una modifica successiva creerà una nuova revisione.", conferma: "Salva definitivo" }))) return;
    setAttesa("definitivo");
    try {
      const r = await api.post<RispostaCompleta>(`/api/preventivi/${id}/definitivo`);
      carica(r);
      qc.setQueryData(["preventivi", id, "completo"], r);
      qc.invalidateQueries({ queryKey: ["preventivi"], predicate: (x) => x.queryKey[1] !== id });
      toast.ok(`Revisione ${r.preventivo.revisione} salvata come definitiva`);
    } catch (e) {
      toast.errore(e);
    } finally {
      setAttesa(null);
    }
  };

  const pdf = async () => {
    const url = `/api/preventivi/${id}/pdf`;
    if (!modificato || !scrivi) return apriPdf(url);
    const w = window.open("", "_blank");
    if (await salva(true)) {
      if (w) w.location.href = url;
      else apriPdf(url);
    } else w?.close();
  };
  const excel = async () => {
    if (await salva(true)) scarica(`/api/preventivi/${id}/excel`);
  };
  const apriEmail = async () => {
    if (await salva(true)) setEmail(true);
  };

  const cambiaStato = async (stato: string) => {
    if (stato === p.stato) return;
    try {
      await api.post(`/api/preventivi/${id}/stato`, { stato });
      const agg = { ...dati, preventivo: { ...p, stato } };
      setDati(agg);
      qc.invalidateQueries({ queryKey: ["preventivi"] });
      toast.ok(`Stato: ${nomeStato(stato)}`);
    } catch (e) {
      toast.errore(e);
    }
  };

  const duplica = async () => {
    if (modificato && !(await conferma({ titolo: "Duplicare senza salvare?", testo: "Le modifiche non salvate non saranno copiate. Salvale prima se vuoi includerle.", conferma: "Duplica comunque" }))) return;
    try {
      const n = await api.post<{ id: number; numero: string }>(`/api/preventivi/${id}/duplica`);
      qc.invalidateQueries({ queryKey: ["preventivi"] });
      toast.ok(`Creato ${n.numero}`);
      vai(`/preventivi/${n.id}`);
    } catch (e) {
      toast.errore(e);
    }
  };

  const creaCantiere = async () => {
    if (!(await conferma({ titolo: "Creare il cantiere?", testo: "Il cantiere viene creato dai dati di questo preventivo accettato.", conferma: "Crea cantiere" }))) return;
    setAttesa("cantiere");
    try {
      if (!(await salva(true))) return;
      const r = await api.post<{ id: number }>(`/api/cantieri/da-preventivo/${id}`);
      qc.invalidateQueries({ queryKey: ["preventivi"] });
      toast.ok("Cantiere creato");
      vai(`/cantieri/${r.id}`);
    } catch (e: any) {
      toast.errore(e?.stato === 404 ? `Creazione del cantiere non riuscita: ${e.message}` : e);
    } finally {
      setAttesa(null);
    }
  };

  const elimina = async () => {
    if (!(await conferma({ titolo: `Eliminare il preventivo ${p.numero}?`, testo: "Finisce nel cestino: da lì si può ripristinare.", conferma: "Elimina", pericolo: true }))) return;
    try {
      await api.del(`/api/preventivi/${id}`);
      qc.invalidateQueries({ queryKey: ["preventivi"] });
      setSalvato(statoAttuale);
      toast.ok("Preventivo spostato nel cestino");
      vai("/preventivi");
    } catch (e) {
      toast.errore(e);
    }
  };

  const indietro = async () => {
    if (modificato && !(await conferma({ titolo: "Uscire senza salvare?", testo: "Le modifiche non salvate andranno perse.", conferma: "Esci senza salvare", pericolo: true }))) return;
    vai("/preventivi");
  };

  // ---------- voci ----------
  const applicaVoce = (v: Voce) => {
    if (!voceAperta) return;
    const { sezioneId, nuova } = voceAperta;
    setSezioni(sezioni.map((s) => s.id !== sezioneId ? s : { ...s, voci: nuova ? [...s.voci, v] : s.voci.map((x) => (x.id === v.id ? v : x)) }));
  };
  const aggiungiDaPrezzario = (v: Voce) => {
    setSezioni((tutte) => tutte.map((s) => (s.id === prezzarioSez ? { ...s, voci: [...s.voci, v] } : s)));
  };
  const aggiungiSezione = () => {
    const titolo = (nuovaSez ?? "").trim() || `Sezione ${sezioni.length + 1}`;
    setSezioni([...sezioni, { id: nuovoId(), titolo, categoriaId: null, voci: [] }]);
    setNuovaSez(null);
  };
  const numeri = numeriVoci(sezioni);
  const vociPerInfissi = sezioni.flatMap((s) => s.voci.filter((v) => v.tipo === "voce").map((v) => ({ id: v.id, etichetta: `${numeri.get(v.id)} ${v.descrizione.slice(0, 60)}` })));
  const usaMqInVoce = (voceId: number, mq: number) => {
    setSezioni(sezioni.map((s) => ({ ...s, voci: s.voci.map((v) => (v.id === voceId ? { ...v, quantita: Math.round(mq * 1000) / 1000, usaMisure: false } : v)) })));
    toast.ok("Quantità aggiornata: ricordati di salvare");
  };

  const accettato = p.stato === "accettato";
  const titoloCliente = nomeCliente(dati.cliente);

  return (
    <div className="pb-6">
      {/* barra delle azioni sempre visibile */}
      <div className="sticky top-[49px] z-20 -mx-3 mb-4 border-b border-slate-200 bg-slate-50/95 px-3 py-2 backdrop-blur sm:-mx-6 sm:px-6 lg:top-0 lg:-mx-8 lg:px-8 dark:border-slate-800 dark:bg-slate-950/95">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-2">
          <PulsanteIcona etichetta="Torna ai preventivi" onClick={indietro}><ArrowLeft className="h-5 w-5" /></PulsanteIcona>
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-x-2 text-base font-bold leading-tight">
              {p.numero}
              <span className="text-sm font-normal text-slate-500">rev. {p.revisione}</span>
              {p.definitivo && !modificato && <Etichetta colore="verde"><Lock className="mr-1 h-3 w-3" />Definitivo</Etichetta>}
              {modificato && <Etichetta colore="giallo">Modifiche non salvate</Etichetta>}
            </p>
            <p className="truncate text-xs text-slate-500"><strong className="tabular-nums text-slate-700 dark:text-slate-200">{euro(riepilogo.totale)}</strong> · {titoloCliente}{testa.oggetto ? ` · ${testa.oggetto}` : ""}</p>
          </div>
          {scrivi && (
            <>
              <Pulsante icona={<Save className="h-4 w-4" />} onClick={() => salva()} attesa={attesa === "salva"} disabled={!modificato}>
                <span className="hidden sm:inline">Salva bozza</span><span className="sm:hidden">Salva</span>
              </Pulsante>
              <Pulsante variante="successo" className="hidden sm:inline-flex" icona={<Lock className="h-4 w-4" />} onClick={salvaDefinitivo} attesa={attesa === "definitivo"} disabled={p.definitivo && !modificato}>
                Salva definitivo
              </Pulsante>
            </>
          )}
          <Pulsante variante="secondario" className="hidden md:inline-flex" icona={<FileText className="h-4 w-4" />} onClick={pdf}>PDF</Pulsante>
          <Menu pulsante={(apri) => <Pulsante variante="secondario" icona={<MoreVertical className="h-4 w-4" />} onClick={apri} aria-label="Altre azioni"><span className="hidden sm:inline">Altro</span></Pulsante>}>
            {(chiudi) => (
              <>
                {scrivi && <div className="sm:hidden"><VoceMenu icona={<Lock className="h-4 w-4" />} onClick={() => { chiudi(); salvaDefinitivo(); }}>Salva definitivo</VoceMenu></div>}
                <VoceMenu icona={<FileText className="h-4 w-4" />} onClick={() => { chiudi(); pdf(); }}>PDF per il cliente</VoceMenu>
                <VoceMenu icona={<Mail className="h-4 w-4" />} onClick={() => { chiudi(); apriEmail(); }}>Invia al cliente per email</VoceMenu>
                {interni && <VoceMenu icona={<FileDown className="h-4 w-4" />} onClick={() => { chiudi(); excel(); }}>Esporta in Excel (uso interno)</VoceMenu>}
                <VoceMenu icona={<History className="h-4 w-4" />} onClick={() => { chiudi(); setVersioni(true); }}>Revisioni definitive ({dati.versioni})</VoceMenu>
                {scrivi && (
                  <>
                    <VoceMenu icona={<Copy className="h-4 w-4" />} onClick={() => { chiudi(); duplica(); }}>Duplica</VoceMenu>
                    {!accettato && <VoceMenu icona={<CheckCircle2 className="h-4 w-4 text-emerald-600" />} onClick={() => { chiudi(); cambiaStato("accettato"); }}>Segna Accettato</VoceMenu>}
                    {p.stato !== "rifiutato" && <VoceMenu icona={<XCircle className="h-4 w-4 text-red-600" />} onClick={() => { chiudi(); cambiaStato("rifiutato"); }}>Segna Rifiutato</VoceMenu>}
                    <VoceMenu pericolo icona={<Trash2 className="h-4 w-4" />} onClick={() => { chiudi(); elimina(); }}>Elimina</VoceMenu>
                  </>
                )}
              </>
            )}
          </Menu>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        {scrivi ? (
          <div className="w-full max-w-xs">
            <Scelta etichetta="Stato" vuota={false} opzioni={STATI_PREVENTIVO} value={p.stato} onChange={(e) => cambiaStato(e.target.value)} />
          </div>
        ) : <Etichetta colore={COLORE_ETICHETTA_STATO[p.stato]}>{nomeStato(p.stato)}</Etichetta>}
        {dati.pratica && <Link href={`/pratiche/${dati.pratica.id}`} className="text-sm text-brand-600 hover:underline dark:text-brand-300">Pratica: {dati.pratica.titolo || `n. ${dati.pratica.id}`}</Link>}
        {p.definitivoIl && p.definitivo && <span className="text-xs text-slate-500">Definitivo dal {dataOra(p.definitivoIl)}</span>}
        <div className="flex-1" />
        {p.cantiereId ? (
          <Link href={`/cantieri/${p.cantiereId}`}><Pulsante variante="secondario" icona={<Building2 className="h-4 w-4" />}>Apri il cantiere</Pulsante></Link>
        ) : accettato && scrivi ? (
          <Pulsante variante="successo" icona={<Building2 className="h-4 w-4" />} onClick={creaCantiere} attesa={attesa === "cantiere"}>Crea cantiere</Pulsante>
        ) : null}
      </div>

      {!scrivi && <div className="mb-4"><Avviso>Puoi consultare il preventivo, scaricare il PDF e inviarlo al cliente; le modifiche spettano all'ufficio tecnico.</Avviso></div>}
      {scrivi && p.definitivo && modificato && <div className="mb-4"><Avviso tipo="attenzione">La revisione {p.revisione} è definitiva: salvando queste modifiche si crea la revisione {p.revisione + 1}.</Avviso></div>}

      <div className="grid gap-4 2xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-4">
          <RiquadroTesta testa={testa} onCambia={cambiaTesta} scrivi={scrivi} interni={interni} titoloCliente={titoloCliente} />
          <VociSezioni sezioni={sezioni} onCambia={setSezioni} scrivi={scrivi} maggiorazione={magg}
            onApriVoce={(sezioneId, voce, nuova) => setVoceAperta({ sezioneId, voce, nuova })} onApriPrezzario={setPrezzarioSez} />
          {!sezioni.length && <p className="text-sm text-slate-500">Nessuna sezione: aggiungine una per inserire le voci.</p>}
          {scrivi && <Pulsante variante="secondario" icona={<Plus className="h-4 w-4" />} onClick={() => setNuovaSez("")}>Aggiungi sezione</Pulsante>}
          {interni && cfg.infissi && (
            <RiquadroInfissi infissi={infissi} onCambia={setInfissi} minimo={testa.minimoInfissi ?? null} onMinimo={(n) => cambiaTesta({ minimoInfissi: n })}
              scrivi={scrivi} voci={vociPerInfissi} onUsaInVoce={usaMqInVoce} />
          )}
          <RiquadroPagamento testa={testa} onCambia={cambiaTesta} scrivi={scrivi} totale={riepilogo.totale} schemaRate={cfg.schemaRate} />
        </div>
        <div className="space-y-4 2xl:sticky 2xl:top-20 2xl:self-start">
          <RiquadroRiepilogo testa={testa} onCambia={cambiaTesta} scrivi={scrivi} interni={interni} margini={margini} r={riepilogo} />
        </div>
      </div>

      <FinestraVoce aperta={!!voceAperta} voce={voceAperta?.voce ?? null} nuova={voceAperta?.nuova} onChiudi={() => setVoceAperta(null)} onApplica={applicaVoce}
        scrivi={scrivi} interni={interni} config={cfg} maggiorazione={magg} />
      <FinestraPrezzario aperta={prezzarioSez !== null} onChiudi={() => setPrezzarioSez(null)} onAggiungi={aggiungiDaPrezzario}
        titoloSezione={sezioni.find((s) => s.id === prezzarioSez)?.titolo} />
      <Finestra aperta={nuovaSez !== null} onChiudi={() => setNuovaSez(null)} titolo="Nuova sezione"
        piedi={<><Pulsante variante="secondario" onClick={() => setNuovaSez(null)}>Annulla</Pulsante><Pulsante onClick={aggiungiSezione}>Aggiungi</Pulsante></>}>
        <form onSubmit={(e) => { e.preventDefault(); aggiungiSezione(); }}>
          <Input etichetta="Titolo della sezione" autoFocus placeholder="Es. Impianto elettrico" value={nuovaSez ?? ""} onChange={(e) => setNuovaSez(e.target.value)} />
        </form>
      </Finestra>
      <FinestraEmail aperta={email} onChiudi={() => setEmail(false)} titolo={`Invia il preventivo ${p.numero}`} tipoTesto="preventivo"
        destinatario={dati.cliente?.email} valori={{ cliente: titoloCliente, numero: p.numero, oggetto: testa.oggetto ?? "" }}
        nota={<Avviso>Il PDF del preventivo viene allegato automaticamente.</Avviso>}
        onInvia={(d) => api.post(`/api/preventivi/${id}/email`, d)} />
      <FinestraVersioni aperta={versioni} onChiudi={() => setVersioni(false)} preventivoId={id} interni={interni} />
    </div>
  );
}
