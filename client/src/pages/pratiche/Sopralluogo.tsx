// Scheda sopralluogo digitale, pensata per il telefono: misure per piano e stanza, infissi, lavorazioni, note.
// Salvataggio automatico in bozza (1,5 s dopo l'ultima modifica); la conferma crea la bozza del preventivo.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Calculator, Check, CheckCircle2, CloudOff, FileText, Loader2, Plus, Printer, RotateCcw, Save, Trash2 } from "lucide-react";
import { api, useDato } from "@/lib/api";
import { useSessione } from "@/lib/sessione";
import { bozze } from "@/lib/fuoriLinea";
import { useParametro } from "@/lib/url";
import { Indietro } from "@/components/Comuni";
import { InputNumero, useElenchi } from "@/components/Campi";
import { calcolaStanza, mqInfisso, totaliStanze, type StanzaCalcolata } from "@shared/calcoli";
import { STANZE_PREDEFINITE, TIPI_LAVORO, type Lavorazione } from "@shared/costanti";
import { dataOra, numero } from "@shared/formati";
import {
  AreaTesto, Avviso, Caricamento, Errore, Input, Intestazione, Pulsante, PulsanteIcona, Scheda, Schede, Spunta, cx, useConferma, useToast,
} from "@/components/ui";

// ---------- tipi ----------
type N = number | null;
interface Stanza { k: string; id?: number | null; piano: string; nome: string; latoA: N; latoB: N; altezza: N; mqPavimento: N; mqPareti: N; mqPavSoffitto: N; mlBattiscopa: N }
interface Infisso { k: string; id?: number | null; tipo: string | null; larghezza: N; altezza: N; quantita: N; note: string | null }
interface Lav { k: string; id?: number | null; codice: string; quantita: N; note: string | null }
interface Dati { tipoLavoro: string; data: string | null; note: string | null; stanze: Stanza[]; infissi: Infisso[]; lavorazioni: Lav[] }
type Sezione = "generale" | "misure" | "infissi" | "lavorazioni" | "note";
type StatoSalvataggio = "salvato" | "modificato" | "salvataggio" | "errore";

const chiave = () => Math.random().toString(36).slice(2, 10);
const PIANI_PROPOSTI = ["Piano terra", "Primo piano", "Secondo piano", "Terzo piano", "Seminterrato", "Sottotetto"];
const TIPI_INFISSO = ["Finestra", "Porta finestra", "Scorrevole", "Portoncino", "Lucernario", "Persiana", "Tapparella", "Zanzariera"];
const CAMPI_CALCOLATI: { k: keyof StanzaCalcolata; et: string; um: string }[] = [
  { k: "mqPavimento", et: "Pavimento", um: "mq" },
  { k: "mqPareti", et: "Pareti", um: "mq" },
  { k: "mqPavSoffitto", et: "Pav. + soffitto", um: "mq" },
  { k: "mlBattiscopa", et: "Battiscopa", um: "ml" },
];
const nuovaStanza = (piano: string, nome: string): Stanza => ({
  k: chiave(), piano, nome, latoA: null, latoB: null, altezza: null, mqPavimento: null, mqPareti: null, mqPavSoffitto: null, mlBattiscopa: null,
});
const n2 = (v: number) => numero(v, 2);

function perPiano(stanze: Stanza[]): [string, Stanza[]][] {
  const m = new Map<string, Stanza[]>();
  for (const s of stanze) {
    const p = s.piano || "Piano terra";
    if (!m.has(p)) m.set(p, []);
    m.get(p)!.push(s);
  }
  return [...m.entries()];
}

// ---------- totali ----------
function Totali({ t, titolo, forte }: { t: StanzaCalcolata; titolo: string; forte?: boolean }) {
  return (
    <div className={cx("rounded-lg p-3", forte ? "bg-brand-50 dark:bg-brand-900/30" : "bg-slate-50 dark:bg-slate-800/60")}>
      <p className={cx("mb-1 text-xs font-semibold uppercase tracking-wide", forte ? "text-brand-700 dark:text-brand-200" : "text-slate-500")}>{titolo}</p>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
        {CAMPI_CALCOLATI.map((c) => (
          <div key={c.k} className="flex items-baseline justify-between gap-2 sm:block">
            <dt className="text-xs text-slate-500">{c.et}</dt>
            <dd className="font-semibold tabular-nums">{n2(t[c.k])} {c.um}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

// ---------- una stanza ----------
function SchedaStanza({ s, nomi, onCambia, onTogli }: { s: Stanza; nomi: string[]; onCambia: (s: Stanza) => void; onTogli: () => void }) {
  const calcolata = calcolaStanza({ latoA: s.latoA, latoB: s.latoB, altezza: s.altezza });
  const lista = `stanze-${s.k}`;
  return (
    <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
      <div className="flex items-end gap-2">
        <Input className="flex-1" etichetta="Stanza" value={s.nome} list={lista} onChange={(e) => onCambia({ ...s, nome: e.target.value })} />
        <datalist id={lista}>{nomi.map((n) => <option key={n} value={n} />)}</datalist>
        <PulsanteIcona etichetta={`Togli ${s.nome}`} onClick={onTogli} className="mb-0.5"><Trash2 className="h-4 w-4 text-red-600" /></PulsanteIcona>
      </div>
      <div className="mt-2 grid grid-cols-3 gap-2">
        {(["latoA", "latoB", "altezza"] as const).map((k) => (
          <label key={k} className="block">
            <span className="etichetta">{k === "latoA" ? "Lato A" : k === "latoB" ? "Lato B" : "Altezza"}</span>
            <InputNumero valore={s[k]} onCambia={(v) => onCambia({ ...s, [k]: v })} suffisso="m" aria-label={`${k === "latoA" ? "Lato A" : k === "latoB" ? "Lato B" : "Altezza"} ${s.nome}`} />
          </label>
        ))}
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {CAMPI_CALCOLATI.map((c) => {
          const manuale = s[c.k] !== null;
          return (
            <label key={c.k} className="block">
              <span className="etichetta flex items-center justify-between gap-1">
                <span className="truncate">{c.et}</span>
                {manuale && (
                  <button type="button" className="inline-flex items-center gap-0.5 text-xs font-normal text-amber-600 hover:underline" onClick={() => onCambia({ ...s, [c.k]: null })} title="Torna al valore calcolato">
                    <RotateCcw className="h-3 w-3" /> a mano
                  </button>
                )}
              </span>
              <InputNumero
                valore={manuale ? s[c.k] : calcolata[c.k]}
                onCambia={(v) => onCambia({ ...s, [c.k]: v })}
                suffisso={c.um}
                className={manuale ? "border-amber-400 bg-amber-50 dark:bg-amber-950/30" : "bg-slate-50 dark:bg-slate-800/60"}
                aria-label={`${c.et} ${s.nome}`}
              />
            </label>
          );
        })}
      </div>
    </div>
  );
}

// ---------- pagina ----------
export default function Sopralluogo({ params }: { params: { id: string } }) {
  const praticaId = Number(params.id);
  const [, vai] = useLocation();
  const { puo } = useSessione();
  const toast = useToast();
  const conferma = useConferma();
  const qc = useQueryClient();
  const elenchi = useElenchi();
  const [sezione, setSezione] = useParametro("sezione", "generale");
  const q = useDato<any>(`/api/pratiche/${praticaId}/sopralluogo`, ["sopralluogo", praticaId]);

  const [dati, setDati] = useState<Dati | null>(null);
  const [stato, setStato] = useState<StatoSalvataggio>("salvato");
  const [salvatoIl, setSalvatoIl] = useState<string | null>(null);
  const [confermando, setConfermando] = useState(false);
  const [nuovoPiano, setNuovoPiano] = useState("");
  const datiRef = useRef<Dati | null>(null);
  const versione = useRef(0);
  const catena = useRef<Promise<void>>(Promise.resolve());

  // bozza rimasta su questo dispositivo (modifiche fatte senza rete e non ancora arrivate al server)
  const [bozza, setBozza] = useState<Dati | null | undefined>(undefined);
  useEffect(() => {
    bozze.apri(praticaId);
    bozze.leggi(praticaId).then((b) => setBozza(b ?? null));
  }, [praticaId]);

  // caricamento iniziale (una volta sola: poi comanda lo stato locale)
  useEffect(() => {
    if (!q.data || dati || bozza === undefined) return;
    if (bozza) {
      datiRef.current = bozza;
      setDati(bozza);
      versione.current++;
      setStato("modificato"); // parte subito il salvataggio di ciò che era rimasto in sospeso
      return;
    }
    const d: Dati = {
      tipoLavoro: q.data.tipoLavoro ?? "interna",
      data: q.data.data ?? null,
      note: q.data.note ?? null,
      stanze: q.data.stanze.map((s: any) => ({ k: chiave(), id: s.id, piano: s.piano, nome: s.nome, latoA: s.latoA, latoB: s.latoB, altezza: s.altezza, mqPavimento: s.mqPavimento, mqPareti: s.mqPareti, mqPavSoffitto: s.mqPavSoffitto, mlBattiscopa: s.mlBattiscopa })),
      infissi: q.data.infissi.map((i: any) => ({ k: chiave(), id: i.id, tipo: i.tipo, larghezza: i.larghezza, altezza: i.altezza, quantita: i.quantita, note: i.note })),
      lavorazioni: q.data.lavorazioni.map((l: any) => ({ k: chiave(), id: l.id, codice: l.codice, quantita: l.quantita, note: l.note })),
    };
    datiRef.current = d;
    setDati(d);
    setSalvatoIl(q.data.modificatoIl ?? null);
  }, [q.data, bozza]);

  const cambia = useCallback((f: (d: Dati) => Dati) => {
    setDati((d) => {
      if (!d) return d;
      const n = f(d);
      datiRef.current = n;
      return n;
    });
    versione.current++;
    setStato("modificato");
  }, []);

  /** Salva lo stato attuale; i salvataggi vanno in fila così le righe nuove non vengono create due volte. */
  const salva = useCallback(() => {
    const giro = catena.current.then(async () => {
      const d = datiRef.current;
      if (!d) return;
      const v = versione.current;
      setStato("salvataggio");
      await bozze.salva(praticaId, d, true);
      try {
        const r = await api.put<{ modificatoIl: string; stanze: { k: string; id: number }[]; infissi: { k: string; id: number }[]; lavorazioni: { k: string; id: number }[] }>(
          `/api/pratiche/${praticaId}/sopralluogo`, d,
        );
        const ids = (m: { k: string; id: number }[]) => new Map(m.map((x) => [x.k, x.id]));
        const [ms, mi, ml] = [ids(r.stanze), ids(r.infissi), ids(r.lavorazioni)];
        setDati((x) => {
          if (!x) return x;
          const n = {
            ...x,
            stanze: x.stanze.map((s) => (ms.has(s.k) ? { ...s, id: ms.get(s.k) } : s)),
            infissi: x.infissi.map((s) => (mi.has(s.k) ? { ...s, id: mi.get(s.k) } : s)),
            lavorazioni: x.lavorazioni.map((s) => (ml.has(s.k) ? { ...s, id: ml.get(s.k) } : s)),
          };
          datiRef.current = n;
          return n;
        });
        setSalvatoIl(r.modificatoIl);
        if (versione.current === v) await bozze.togli(praticaId);
        setStato(versione.current === v ? "salvato" : "modificato");
      } catch (e) {
        // senza rete le misure restano su questo dispositivo: partono appena torna la connessione
        await bozze.salva(praticaId, datiRef.current);
        setStato("errore");
        throw e;
      }
    });
    catena.current = giro.catch(() => {});
    return giro;
  }, [praticaId]);

  // salvataggio automatico 1,5 s dopo l'ultima modifica
  useEffect(() => {
    if (stato !== "modificato") return;
    const t = setTimeout(() => salva().catch(() => {}), 1500);
    return () => clearTimeout(t);
  }, [stato, dati, salva]);

  // nuovo tentativo se il salvataggio non è riuscito (es. rete assente in cantiere)
  useEffect(() => {
    if (stato !== "errore") return;
    const t = setTimeout(() => salva().catch(() => {}), 10_000);
    return () => clearTimeout(t);
  }, [stato, salva]);

  // avvisa prima di chiudere la pagina con modifiche non salvate; salva uscendo dalla pagina
  const statoRef = useRef(stato);
  statoRef.current = stato;
  useEffect(() => {
    const prima = (e: BeforeUnloadEvent) => {
      if (statoRef.current !== "salvato") e.preventDefault();
    };
    window.addEventListener("beforeunload", prima);
    return () => {
      window.removeEventListener("beforeunload", prima);
      const ultimo = statoRef.current === "modificato" || statoRef.current === "errore" ? salva() : catena.current;
      bozze.chiudi(praticaId, ultimo);
      qc.invalidateQueries({ queryKey: ["pratiche"] });
    };
  }, [salva]);

  const catalogo: Lavorazione[] = q.data?.catalogoLavorazioni ?? [];
  const nomiStanze = useMemo(() => {
    const voci = elenchi.data?.stanze?.map((s) => s.etichetta) ?? [];
    return [...(voci.length ? voci : STANZE_PREDEFINITE), "Altro"];
  }, [elenchi.data]);
  const totali = useMemo(() => totaliStanze(dati?.stanze ?? []), [dati?.stanze]);
  const pezziInfissi = useMemo(() => (dati?.infissi ?? []).reduce((t, i) => t + (i.quantita ?? 1), 0), [dati?.infissi]);
  const valoreDa = (da?: Lavorazione["da"]): number | null => (!da ? null : da === "infissi" ? pezziInfissi : totali[da]);

  if (q.isLoading) return <Caricamento />;
  if (q.error) return <div><Indietro href={`/pratiche/${praticaId}`} testo="Pratica" /><Errore errore={q.error} /></div>;
  if (!dati) return <Caricamento />;

  const pratica = q.data.pratica;
  const preventivo = q.data.preventivo as { id: number; numero: string } | null;
  const confermato = !!q.data.confermato;

  // ---------- azioni ----------
  const salvaOra = async () => {
    try {
      await salva();
      toast.ok("Bozza salvata");
    } catch (e) {
      toast.errore(e);
    }
  };
  const apriPdf = async () => {
    const w = window.open("", "_blank");
    try {
      await salva();
      const url = `/api/pratiche/${praticaId}/sopralluogo/pdf`;
      if (w) w.location.href = url;
      else window.location.href = url;
    } catch (e) {
      w?.close();
      toast.errore(e);
    }
  };
  const confermaSopralluogo = async () => {
    const ok = await conferma({
      titolo: "Confermare il sopralluogo?",
      testo: preventivo
        ? `Il preventivo ${preventivo.numero} esiste già: la conferma non lo modifica.`
        : "La pratica passa \"In preventivo\" e viene creata la bozza del preventivo con le lavorazioni spuntate e le quantità rilevate.",
      conferma: "Conferma sopralluogo",
    });
    if (!ok) return;
    setConfermando(true);
    try {
      await salva();
      const r = await api.post<{ preventivoId: number }>(`/api/pratiche/${praticaId}/sopralluogo/conferma`, {});
      qc.invalidateQueries({ queryKey: ["pratiche"] });
      qc.invalidateQueries({ queryKey: ["preventivi"] });
      qc.invalidateQueries({ queryKey: ["sopralluogo", praticaId] });
      toast.ok("Sopralluogo confermato: bozza del preventivo creata");
      vai(puo("preventiviLeggi") ? `/preventivi/${r.preventivoId}` : `/pratiche/${praticaId}`);
    } catch (e) {
      toast.errore(e);
    } finally {
      setConfermando(false);
    }
  };

  // ---------- modifiche ----------
  const cambiaStanza = (s: Stanza) => cambia((d) => ({ ...d, stanze: d.stanze.map((x) => (x.k === s.k ? s : x)) }));
  const togliStanza = async (s: Stanza) => {
    if ((s.latoA || s.latoB || s.altezza) && !(await conferma({ titolo: `Togliere "${s.nome}"?`, testo: "Le misure di questa stanza verranno perse.", conferma: "Togli", pericolo: true }))) return;
    cambia((d) => ({ ...d, stanze: d.stanze.filter((x) => x.k !== s.k) }));
  };
  const aggiungiStanza = (piano: string, nome: string) =>
    cambia((d) => {
      const ultimo = d.stanze.map((s) => s.piano).lastIndexOf(piano);
      const stanze = [...d.stanze];
      stanze.splice(ultimo < 0 ? stanze.length : ultimo + 1, 0, nuovaStanza(piano, nome === "Altro" ? "" : nome));
      return { ...d, stanze };
    });
  const rinominaPiano = (da: string, a: string) => cambia((d) => ({ ...d, stanze: d.stanze.map((s) => (s.piano === da ? { ...s, piano: a } : s)) }));
  const togliPiano = async (piano: string) => {
    if (!(await conferma({ titolo: `Togliere "${piano}"?`, testo: "Verranno tolte tutte le stanze di questo piano con le loro misure.", conferma: "Togli piano", pericolo: true }))) return;
    cambia((d) => ({ ...d, stanze: d.stanze.filter((s) => s.piano !== piano) }));
  };
  const lav = (codice: string) => dati.lavorazioni.find((l) => l.codice === codice);
  const spunta = (l: Lavorazione, si: boolean) =>
    cambia((d) => ({
      ...d,
      lavorazioni: si
        ? [...d.lavorazioni.filter((x) => x.codice !== l.codice), { k: chiave(), codice: l.codice, quantita: valoreDa(l.da) ?? (l.um === "a corpo" ? 1 : null), note: null }]
        : d.lavorazioni.filter((x) => x.codice !== l.codice),
    }));
  const cambiaLav = (codice: string, c: Partial<Lav>) => cambia((d) => ({ ...d, lavorazioni: d.lavorazioni.map((x) => (x.codice === codice ? { ...x, ...c } : x)) }));

  const gruppi = (() => {
    const m = new Map<string, Lavorazione[]>();
    for (const l of catalogo) {
      if (!m.has(l.gruppo)) m.set(l.gruppo, []);
      m.get(l.gruppo)!.push(l);
    }
    // lavorazioni salvate che non sono più nell'elenco (rinominate o tolte dalle Impostazioni)
    const orfane = dati.lavorazioni.filter((x) => !catalogo.some((l) => l.codice === x.codice));
    if (orfane.length) m.set("Altre", orfane.map((x) => ({ codice: x.codice, etichetta: x.codice, gruppo: "Altre", um: "n." })));
    return [...m.entries()];
  })();

  const indicatore = (
    <span className={cx("inline-flex items-center gap-1.5 text-sm", stato === "errore" ? "text-amber-600" : stato === "salvato" ? "text-emerald-600" : "text-slate-500")} aria-live="polite">
      {stato === "salvataggio" && <><Loader2 className="h-4 w-4 animate-spin" /> Salvataggio…</>}
      {stato === "modificato" && <><Save className="h-4 w-4" /> Modifiche in corso…</>}
      {stato === "salvato" && <><Check className="h-4 w-4" /> {salvatoIl ? `Salvato alle ${new Date(salvatoIl).toLocaleTimeString("it-IT", { timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit" })}` : "Salvato"}</>}
      {stato === "errore" && <><CloudOff className="h-4 w-4" /> Salvato solo su questo dispositivo: lo invio appena torna la rete</>}
    </span>
  );

  const voci: { valore: Sezione; etichetta: string; conteggio?: number }[] = [
    { valore: "generale", etichetta: "Generale" },
    { valore: "misure", etichetta: "Misure", conteggio: dati.stanze.length },
    { valore: "infissi", etichetta: "Infissi", conteggio: dati.infissi.length },
    { valore: "lavorazioni", etichetta: "Lavorazioni", conteggio: dati.lavorazioni.length },
    { valore: "note", etichetta: "Note" },
  ];
  const ordineSezioni = voci.map((v) => v.valore);
  const sez = (ordineSezioni.includes(sezione as Sezione) ? sezione : "generale") as Sezione;
  const prossima = ordineSezioni[ordineSezioni.indexOf(sez) + 1];

  return (
    <div className="pb-24 lg:pb-20">
      <Intestazione
        indietro={<Indietro href={`/pratiche/${praticaId}`} testo="Pratica" />}
        titolo="Sopralluogo"
        sottotitolo={<span className="flex flex-wrap items-center gap-x-3 gap-y-1"><span>{pratica.nomeCliente}{pratica.titolo ? ` · ${pratica.titolo}` : ""}</span>{indicatore}</span>}
        azioni={<Pulsante variante="secondario" icona={<Printer className="h-4 w-4" />} onClick={apriPdf}>PDF</Pulsante>}
      />

      {confermato && (
        <div className="mb-4">
          <Avviso>
            Sopralluogo confermato il {dataOra(q.data.confermatoIl)}.{" "}
            {preventivo ? <>Il preventivo <Link href={`/preventivi/${preventivo.id}`} className="font-medium underline">{preventivo.numero}</Link> è già stato creato: le modifiche fatte qui restano nella scheda ma non aggiornano il preventivo.</> : "Puoi ancora correggere la scheda."}
          </Avviso>
        </div>
      )}

      <Schede<Sezione> voci={voci} attiva={sez} onCambia={setSezione} />

      {sez === "generale" && (
        <Scheda titolo="Dati del sopralluogo">
          <div className="space-y-4">
            <div>
              <span className="etichetta">Tipo di lavoro</span>
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Tipo di lavoro">
                {TIPI_LAVORO.map((t) => (
                  <button key={t.valore} type="button" role="radio" aria-checked={dati.tipoLavoro === t.valore} onClick={() => cambia((d) => ({ ...d, tipoLavoro: t.valore }))}
                    className={cx("min-h-[48px] rounded-lg border px-3 text-sm font-medium", dati.tipoLavoro === t.valore ? "border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-900/30 dark:text-brand-200" : "border-slate-300 dark:border-slate-700")}>
                    {t.etichetta}
                  </button>
                ))}
              </div>
            </div>
            <Input etichetta="Data del sopralluogo" type="date" value={dati.data ?? ""} onChange={(e) => cambia((d) => ({ ...d, data: e.target.value || null }))} />
            {pratica.descrizione && (
              <div>
                <span className="etichetta">Richiesta del cliente</span>
                <p className="whitespace-pre-line rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-800/60">{pratica.descrizione}</p>
              </div>
            )}
            <Totali t={totali} titolo="Totali delle misure" forte />
          </div>
        </Scheda>
      )}

      {sez === "misure" && (
        <div className="space-y-4">
          {dati.stanze.length === 0 && (
            <Scheda>
              <p className="mb-3 text-sm text-slate-500">Nessuna stanza ancora. Scegli il piano e aggiungi le stanze: per ognuna inserisci lato A, lato B e altezza, i metri quadri si calcolano da soli.</p>
              <div className="flex flex-wrap gap-2">
                <Pulsante icona={<Plus className="h-4 w-4" />} onClick={() => cambia((d) => ({ ...d, stanze: nomiStanze.filter((n) => n !== "Altro").slice(0, 6).map((n) => nuovaStanza("Piano terra", n)) }))}>
                  Proponi le stanze principali
                </Pulsante>
                <Pulsante variante="secondario" icona={<Plus className="h-4 w-4" />} onClick={() => aggiungiStanza("Piano terra", nomiStanze[0])}>Una stanza alla volta</Pulsante>
              </div>
            </Scheda>
          )}

          {perPiano(dati.stanze).map(([piano, stanze]) => (
            <Scheda
              key={piano}
              titolo={
                <input
                  className="w-full min-w-0 rounded-md border border-transparent bg-transparent px-1 py-1 font-semibold hover:border-slate-300 focus:border-brand-500 focus:outline-none dark:hover:border-slate-700"
                  defaultValue={piano}
                  aria-label="Nome del piano"
                  onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== piano) rinominaPiano(piano, v); else e.target.value = piano; }}
                  onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                />
              }
              azioni={<PulsanteIcona etichetta={`Togli ${piano}`} onClick={() => togliPiano(piano)}><Trash2 className="h-4 w-4 text-slate-400" /></PulsanteIcona>}
            >
              <div className="space-y-3">
                {stanze.map((s) => (
                  <SchedaStanza key={s.k} s={s} nomi={nomiStanze.filter((n) => n !== "Altro")} onCambia={cambiaStanza} onTogli={() => togliStanza(s)} />
                ))}
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    className="campo w-auto min-w-[200px] flex-1 sm:flex-none"
                    value=""
                    aria-label={`Aggiungi una stanza a ${piano}`}
                    onChange={(e) => { if (e.target.value) aggiungiStanza(piano, e.target.value); }}
                  >
                    <option value="">+ Aggiungi stanza…</option>
                    {nomiStanze.map((n) => <option key={n} value={n}>{n === "Altro" ? "Altro (nome libero)" : n}</option>)}
                  </select>
                </div>
                <Totali t={totaliStanze(stanze)} titolo={`Totale ${piano}`} />
              </div>
            </Scheda>
          ))}

          {dati.stanze.length > 0 && (
            <Scheda>
              <div className="flex flex-wrap items-end gap-2">
                <Input className="min-w-[180px] flex-1" etichetta="Aggiungi un piano" placeholder="es. Primo piano" list="piani-proposti" value={nuovoPiano} onChange={(e) => setNuovoPiano(e.target.value)} />
                <datalist id="piani-proposti">{PIANI_PROPOSTI.map((p) => <option key={p} value={p} />)}</datalist>
                <Pulsante variante="secondario" icona={<Plus className="h-4 w-4" />} disabled={!nuovoPiano.trim()} onClick={() => { aggiungiStanza(nuovoPiano.trim(), nomiStanze[0]); setNuovoPiano(""); }}>
                  Aggiungi piano
                </Pulsante>
              </div>
              {perPiano(dati.stanze).length > 1 && <div className="mt-4"><Totali t={totali} titolo="Totale generale" forte /></div>}
            </Scheda>
          )}
        </div>
      )}

      {sez === "infissi" && (
        <Scheda titolo="Infissi" azioni={<Pulsante piccolo icona={<Plus className="h-4 w-4" />} onClick={() => cambia((d) => ({ ...d, infissi: [...d.infissi, { k: chiave(), tipo: "Finestra", larghezza: null, altezza: null, quantita: 1, note: null }] }))}>Aggiungi infisso</Pulsante>}>
          {dati.infissi.length === 0 ? (
            <p className="text-sm text-slate-500">Nessun infisso. Aggiungi una riga per ogni pezzo (tipo, larghezza, altezza, quantità).</p>
          ) : (
            <div className="space-y-3">
              <datalist id="tipi-infisso">{TIPI_INFISSO.map((t) => <option key={t} value={t} />)}</datalist>
              {dati.infissi.map((i, n) => {
                const set = (c: Partial<Infisso>) => cambia((d) => ({ ...d, infissi: d.infissi.map((x) => (x.k === i.k ? { ...x, ...c } : x)) }));
                const mq = mqInfisso(i.larghezza, i.altezza);
                return (
                  <div key={i.k} className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                    <div className="flex items-end gap-2">
                      <span className="mb-3 w-6 shrink-0 text-sm font-semibold text-slate-400">{n + 1}</span>
                      <Input className="flex-1" etichetta="Tipo" list="tipi-infisso" value={i.tipo ?? ""} onChange={(e) => set({ tipo: e.target.value })} />
                      <PulsanteIcona etichetta="Togli infisso" onClick={() => cambia((d) => ({ ...d, infissi: d.infissi.filter((x) => x.k !== i.k) }))} className="mb-0.5"><Trash2 className="h-4 w-4 text-red-600" /></PulsanteIcona>
                    </div>
                    <div className="mt-2 grid grid-cols-3 gap-2">
                      <label><span className="etichetta">Larghezza</span><InputNumero valore={i.larghezza} onCambia={(v) => set({ larghezza: v })} suffisso="m" /></label>
                      <label><span className="etichetta">Altezza</span><InputNumero valore={i.altezza} onCambia={(v) => set({ altezza: v })} suffisso="m" /></label>
                      <label><span className="etichetta">Quantità</span><InputNumero valore={i.quantita} onCambia={(v) => set({ quantita: v })} decimali={0} /></label>
                    </div>
                    <Input className="mt-2" etichetta="Note" value={i.note ?? ""} onChange={(e) => set({ note: e.target.value })} placeholder="es. apertura a vasistas, colore" />
                    {mq > 0 && <p className="mt-1 text-xs text-slate-500">{n2(mq)} mq a pezzo</p>}
                  </div>
                );
              })}
              <p className="text-sm text-slate-500">Totale: <strong>{n2(pezziInfissi)}</strong> pezzi</p>
            </div>
          )}
        </Scheda>
      )}

      {sez === "lavorazioni" && (
        <div className="space-y-4">
          <p className="text-sm text-slate-500">Spunta le lavorazioni richieste. Dove ha senso la quantità si riempie dai totali delle misure: puoi sempre correggerla.</p>
          {gruppi.map(([gruppo, voci]) => (
            <Scheda key={gruppo} titolo={gruppo}>
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {voci.map((l) => {
                  const x = lav(l.codice);
                  const suggerito = valoreDa(l.da);
                  return (
                    <li key={l.codice} className="py-1.5">
                      <Spunta etichetta={<span className={cx(x && "font-medium")}>{l.etichetta}{l.um && l.um !== "a corpo" ? <span className="text-slate-400"> ({l.um})</span> : null}</span>} checked={!!x} onChange={(v) => spunta(l, v)} />
                      {x && (
                        <div className="mb-2 ml-8 grid grid-cols-1 gap-2 sm:grid-cols-[180px_1fr]">
                          <div className="flex items-center gap-1">
                            <InputNumero valore={x.quantita} onCambia={(v) => cambiaLav(l.codice, { quantita: v })} suffisso={l.um === "a corpo" ? undefined : l.um} placeholder="Quantità" aria-label={`Quantità ${l.etichetta}`} />
                            {l.da && suggerito !== null && suggerito !== x.quantita && (
                              <PulsanteIcona etichetta={`Usa il totale delle misure (${n2(suggerito)})`} onClick={() => cambiaLav(l.codice, { quantita: suggerito })}><Calculator className="h-4 w-4 text-brand-600" /></PulsanteIcona>
                            )}
                          </div>
                          <input className="campo" placeholder="Note (facoltative)" value={x.note ?? ""} onChange={(e) => cambiaLav(l.codice, { note: e.target.value })} aria-label={`Note ${l.etichetta}`} />
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </Scheda>
          ))}
        </div>
      )}

      {sez === "note" && (
        <Scheda titolo="Note finali">
          <AreaTesto rows={8} value={dati.note ?? ""} onChange={(e) => cambia((d) => ({ ...d, note: e.target.value }))} placeholder="Accessi, vincoli, richieste particolari del cliente, cose da verificare…" aria-label="Note finali" />
        </Scheda>
      )}

      {prossima && (
        <div className="mt-4 flex justify-end">
          <Pulsante variante="fantasma" onClick={() => { setSezione(prossima); window.scrollTo({ top: 0 }); }}>Avanti: {voci.find((v) => v.valore === prossima)?.etichetta} →</Pulsante>
        </div>
      )}

      {/* barra delle azioni sempre a portata di pollice */}
      <div className="no-print sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-20 mt-4 lg:bottom-4">
        <div className="scheda flex flex-wrap items-center justify-between gap-2 p-2 shadow-lg">
          <div className="hidden pl-2 sm:block">{indicatore}</div>
          <div className="flex flex-1 gap-2 sm:flex-none">
            <Pulsante variante="secondario" className="flex-1 sm:flex-none" icona={stato === "errore" ? <AlertTriangle className="h-4 w-4" /> : <Save className="h-4 w-4" />} onClick={salvaOra} attesa={stato === "salvataggio"}>
              Salva bozza
            </Pulsante>
            {preventivo && confermato && puo("preventiviLeggi") ? (
              <Link href={`/preventivi/${preventivo.id}`} className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg bg-brand-500 px-4 text-sm font-medium text-white hover:bg-brand-600 sm:flex-none">
                <FileText className="h-4 w-4" /> Vai al preventivo
              </Link>
            ) : (
              <Pulsante variante="successo" className="flex-1 sm:flex-none" icona={<CheckCircle2 className="h-4 w-4" />} onClick={confermaSopralluogo} attesa={confermando}>
                Conferma sopralluogo
              </Pulsante>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
