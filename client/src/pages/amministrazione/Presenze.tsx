// Presenze: foglio mensile (righe = persone, colonne = giorni) con ore e cantiere o codici di assenza,
// totali di ore ordinarie e straordinarie (oltre 8 al giorno), inserimento rapido "oggi" dal telefono,
// esportazione Excel e PDF e invio per email al commercialista.
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Download, FileText, Mail, Save, Trash2, Users, Wand2 } from "lucide-react";
import { api, apriPdf, qs, scarica, useDato } from "@/lib/api";
import { useParametro } from "@/lib/url";
import { InputNumero } from "@/components/Campi";
import { FinestraEmail } from "@/components/Comuni";
import { Avviso, Caricamento, Errore, Finestra, Input, Interruttore, Intestazione, Pulsante, Scelta, Scheda, Schede, Spunta, Vuoto, cx, useConferma, useToast } from "@/components/ui";
import { CODICI_PRESENZA, etichetta } from "@shared/costanti";
import { oggiRoma, oreGiorno } from "@shared/calcoli";
import * as F from "@shared/formati";

type TipoPersona = "operaio" | "artigiano";
interface Persona { tipo: TipoPersona; id: number; nome: string; ruolo: string | null; chiave: string }
interface Giorno { data: string; giorno: number; settimana: string; festivo: boolean; festa: string | null }
interface Presenza { id: number; tipoPersona: TipoPersona; personaId: number; data: string; ore: number | null; codice: string | null; cantiereId: number | null; nota: string | null }
interface Totale { ore: number; ordinarie: number; straordinarie: number; giorniLavorati: number; codici: Record<string, number>; perCantiere: Record<string, number> }
interface DatiMese { mese: string; titolo: string; giorni: Giorno[]; persone: Persona[]; presenze: Presenza[]; cantieri: { id: number; titolo: string }[]; totali: Record<string, Totale>; totaleGenerale: Totale; limitato: boolean }
interface Riga { tipoPersona: TipoPersona; personaId: number; data: string; ore: number | null; codice: string | null; cantiereId: number | null; nota?: string | null }

// ordine di lettura dei codici (A · P · 104 · Fe · M · F)
const ORDINE_CODICI = ["A", "P", "104", "Fe", "M", "F"];
const CODICI = ORDINE_CODICI.map((v) => CODICI_PRESENZA.find((c) => c.valore === v)!).filter(Boolean);
const COLORE_CODICE: Record<string, string> = {
  A: "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-200",
  P: "bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-200",
  "104": "bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-200",
  Fe: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-200",
  M: "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-200",
  F: "bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200",
};

function spostaMese(mese: string, delta: number) {
  const [y, m] = mese.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
const chiave = (tipo: string, id: number) => `${tipo}-${id}`;

/** Finestra per modificare una casella del foglio (una persona in un giorno). */
function EditorCella({ persona, giorno, presenza, cantieri, onChiudi, onSalva }: {
  persona: Persona; giorno: Giorno; presenza: Presenza | undefined; cantieri: DatiMese["cantieri"]; onChiudi: () => void; onSalva: (r: Riga) => Promise<void>;
}) {
  const [ore, setOre] = useState<number | null>(presenza?.ore ?? null);
  const [codice, setCodice] = useState<string | null>(presenza?.codice ?? null);
  const [cantiereId, setCantiereId] = useState<number | null>(presenza?.cantiereId ?? (cantieri.length === 1 ? cantieri[0].id : null));
  const [nota, setNota] = useState(presenza?.nota ?? "");
  const [attesa, setAttesa] = useState(false);
  const g = oreGiorno(ore ?? 0);
  const salva = async (vuota = false) => {
    setAttesa(true);
    try {
      await onSalva({ tipoPersona: persona.tipo, personaId: persona.id, data: giorno.data, ore: vuota ? null : ore || null, codice: vuota ? null : codice, cantiereId: vuota ? null : cantiereId, nota: vuota ? null : nota || null });
      onChiudi();
    } catch {
      // errore già mostrato
    } finally {
      setAttesa(false);
    }
  };
  return (
    <Finestra aperta onChiudi={onChiudi} titolo={`${persona.nome} · ${giorno.settimana} ${F.data(giorno.data)}`}
      piedi={
        <>
          {presenza && <Pulsante variante="fantasma" className="mr-auto text-red-600" icona={<Trash2 className="h-4 w-4" />} onClick={() => salva(true)}>Svuota</Pulsante>}
          <Pulsante variante="secondario" onClick={onChiudi}>Annulla</Pulsante>
          <Pulsante onClick={() => salva()} attesa={attesa}>Salva</Pulsante>
        </>
      }>
      <div className="space-y-4">
        {giorno.festa && <Avviso>{giorno.festa}: giorno festivo.</Avviso>}
        <div>
          <label className="etichetta">Ore lavorate</label>
          <InputNumero valore={ore} onCambia={setOre} decimali={2} suffisso="ore" />
          <div className="mt-2 flex flex-wrap gap-2">
            {[4, 8, 9, 10].map((o) => <Pulsante key={o} piccolo variante={ore === o ? "primario" : "secondario"} onClick={() => setOre(o)}>{o}</Pulsante>)}
          </div>
          {(ore ?? 0) > 0 && <p className="mt-2 text-sm text-slate-500">{F.numero(g.ordinarie, 2)} ordinarie{g.straordinarie > 0 && <> + <strong className="text-amber-600">{F.numero(g.straordinarie, 2)} di straordinario</strong></>}</p>}
        </div>
        <Scelta etichetta={(ore ?? 0) > 0 ? "Cantiere *" : "Cantiere"} vuota="Nessun cantiere" value={cantiereId ? String(cantiereId) : ""} onChange={(e) => setCantiereId(e.target.value ? Number(e.target.value) : null)}
          opzioni={cantieri.map((c) => ({ valore: String(c.id), etichetta: c.titolo }))} />
        <div>
          <label className="etichetta">Assenza o permesso</label>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {CODICI.map((c) => (
              <button key={c.valore} onClick={() => setCodice(codice === c.valore ? null : c.valore)}
                className={cx("min-h-[44px] rounded-lg border px-2 text-left text-sm", codice === c.valore ? "border-brand-500 ring-2 ring-brand-500" : "border-slate-200 dark:border-slate-700")}>
                <span className={cx("mr-2 inline-block min-w-[2.2rem] rounded px-1 text-center text-xs font-bold", COLORE_CODICE[c.valore])}>{c.valore}</span>{c.etichetta}
              </button>
            ))}
          </div>
          <p className="mt-1 text-xs text-slate-500">Puoi indicare sia ore sia un codice (es. 4 ore e permesso per il resto).</p>
        </div>
        <Input etichetta="Nota" value={nota} onChange={(e) => setNota(e.target.value)} />
      </div>
    </Finestra>
  );
}

/** Compila in un colpo i giorni feriali vuoti del mese per una persona. */
function CompilaRiga({ dati, onChiudi, onSalva }: { dati: DatiMese; onChiudi: () => void; onSalva: (righe: Riga[]) => Promise<void> }) {
  const [persone, setPersone] = useState<string[]>([]);
  const [ore, setOre] = useState<number | null>(8);
  const [cantiereId, setCantiereId] = useState<number | null>(dati.cantieri.length === 1 ? dati.cantieri[0].id : null);
  const [dal, setDal] = useState(dati.giorni[0].data);
  const [al, setAl] = useState(dati.giorni[dati.giorni.length - 1].data);
  const [sabato, setSabato] = useState(false);
  const [attesa, setAttesa] = useState(false);
  const occupate = new Set(dati.presenze.map((p) => `${chiave(p.tipoPersona, p.personaId)}|${p.data}`));
  const giorni = dati.giorni.filter((g) => g.data >= dal && g.data <= al && !g.festivo && (sabato || g.settimana !== "sab"));
  const righe: Riga[] = dati.persone.filter((p) => persone.includes(p.chiave)).flatMap((p) =>
    giorni.filter((g) => !occupate.has(`${p.chiave}|${g.data}`)).map((g) => ({ tipoPersona: p.tipo, personaId: p.id, data: g.data, ore, codice: null, cantiereId })));
  const conferma = async () => {
    setAttesa(true);
    try {
      await onSalva(righe);
      onChiudi();
    } catch {
      // errore già mostrato
    } finally {
      setAttesa(false);
    }
  };
  return (
    <Finestra aperta onChiudi={onChiudi} titolo="Compila più giorni" larga
      piedi={<><Pulsante variante="secondario" onClick={onChiudi}>Annulla</Pulsante><Pulsante onClick={conferma} attesa={attesa} disabled={!righe.length || !ore || !cantiereId}>Compila {righe.length} caselle</Pulsante></>}>
      <div className="space-y-4">
        <p className="text-sm text-slate-600 dark:text-slate-300">Riempie i giorni feriali ancora vuoti con le stesse ore e lo stesso cantiere. Le caselle già compilate non vengono toccate.</p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div><label className="etichetta">Ore al giorno</label><InputNumero valore={ore} onCambia={setOre} decimali={2} suffisso="ore" /></div>
          <Scelta etichetta="Cantiere *" vuota="Scegli il cantiere…" value={cantiereId ? String(cantiereId) : ""} onChange={(e) => setCantiereId(e.target.value ? Number(e.target.value) : null)} opzioni={dati.cantieri.map((c) => ({ valore: String(c.id), etichetta: c.titolo }))} />
          <Input etichetta="Dal" type="date" value={dal} min={dati.giorni[0].data} max={al} onChange={(e) => setDal(e.target.value)} />
          <Input etichetta="Al" type="date" value={al} min={dal} max={dati.giorni[dati.giorni.length - 1].data} onChange={(e) => setAl(e.target.value)} />
        </div>
        <Spunta etichetta="Includi i sabati" checked={sabato} onChange={setSabato} />
        <div>
          <div className="mb-1 flex items-center justify-between"><span className="etichetta mb-0">Persone</span>
            <button className="text-sm text-brand-600" onClick={() => setPersone(persone.length === dati.persone.length ? [] : dati.persone.map((p) => p.chiave))}>{persone.length === dati.persone.length ? "Nessuna" : "Tutte"}</button>
          </div>
          <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
            {dati.persone.map((p) => <Spunta key={p.chiave} etichetta={p.nome} checked={persone.includes(p.chiave)} onChange={(v) => setPersone(v ? [...persone, p.chiave] : persone.filter((x) => x !== p.chiave))} />)}
          </div>
        </div>
      </div>
    </Finestra>
  );
}

function Foglio({ dati, onSalva }: { dati: DatiMese; onSalva: (righe: Riga[]) => Promise<void> }) {
  const [cella, setCella] = useState<{ p: Persona; g: Giorno } | null>(null);
  const [compila, setCompila] = useState(false);
  const oggi = oggiRoma();
  const perCella = useMemo(() => new Map(dati.presenze.map((p) => [`${chiave(p.tipoPersona, p.personaId)}|${p.data}`, p])), [dati]);
  const cantieri = useMemo(() => new Map(dati.cantieri.map((c) => [c.id, c.titolo])), [dati]);

  if (!dati.persone.length) {
    return (
      <div className="scheda">
        <Vuoto icona={<Users className="h-6 w-6" />} titolo="Nessuna persona nel foglio"
          testo={dati.limitato ? "Nessun operaio è assegnato ai tuoi cantieri. Chiedi all'ufficio di assegnarli." : "Aggiungi gli operai nella pagina Operai (o attiva gli artigiani qui sopra)."} />
      </div>
    );
  }
  return (
    <>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-500">Tocca una casella per inserire ore, cantiere o assenza.</p>
        <Pulsante piccolo variante="secondario" icona={<Wand2 className="h-4 w-4" />} onClick={() => setCompila(true)} disabled={!dati.cantieri.length}>Compila più giorni</Pulsante>
      </div>
      <div className="scheda scorri-x">
        <table className="w-max min-w-full border-collapse text-xs">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 min-w-[140px] border-b border-r border-slate-200 bg-white px-2 py-1 text-left dark:border-slate-700 dark:bg-slate-900">Persona</th>
              {dati.giorni.map((g) => (
                <th key={g.data} title={g.festa ?? undefined} className={cx("w-10 border-b border-slate-200 px-0.5 py-1 text-center font-medium dark:border-slate-700", g.festivo && "bg-slate-100 text-red-600 dark:bg-slate-800", g.data === oggi && "bg-brand-50 dark:bg-brand-900/30")}>
                  <div className="text-[10px] uppercase text-slate-400">{g.settimana.slice(0, 2)}</div>{g.giorno}
                </th>
              ))}
              <th className="border-b border-l border-slate-200 px-2 text-center dark:border-slate-700">Ord.</th>
              <th className="border-b border-slate-200 px-2 text-center dark:border-slate-700">Str.</th>
              <th className="border-b border-slate-200 px-2 text-left dark:border-slate-700">Assenze</th>
            </tr>
          </thead>
          <tbody>
            {dati.persone.map((p) => {
              const t = dati.totali[p.chiave];
              return (
                <tr key={p.chiave}>
                  <td className="sticky left-0 z-10 border-b border-r border-slate-200 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-900">
                    <div className="max-w-[160px] truncate font-medium">{p.nome}</div>
                    {p.tipo === "artigiano" && <div className="text-[10px] text-slate-400">artigiano</div>}
                  </td>
                  {dati.giorni.map((g) => {
                    const x = perCella.get(`${p.chiave}|${g.data}`);
                    const str = x?.ore ? oreGiorno(x.ore).straordinarie : 0;
                    return (
                      <td key={g.data} className={cx("border-b border-slate-100 p-0 text-center dark:border-slate-800", g.festivo && "bg-slate-50 dark:bg-slate-800/50")}>
                        <button onClick={() => setCella({ p, g })} title={x ? [x.ore ? `${F.numero(x.ore, 2)} ore` : "", x.cantiereId ? cantieri.get(x.cantiereId) : "", x.codice ? etichetta(CODICI_PRESENZA, x.codice) : "", x.nota ?? ""].filter(Boolean).join(" · ") : "Inserisci"}
                          className="flex h-11 w-10 flex-col items-center justify-center hover:bg-brand-50 dark:hover:bg-brand-900/30">
                          {x?.ore ? <span className={cx("font-semibold tabular-nums", str > 0 && "text-amber-600")}>{F.numero(x.ore, 2)}</span> : null}
                          {x?.codice && <span className={cx("rounded px-0.5 text-[10px] font-bold", COLORE_CODICE[x.codice])}>{x.codice}</span>}
                        </button>
                      </td>
                    );
                  })}
                  <td className="border-b border-l border-slate-200 px-2 text-center font-semibold tabular-nums dark:border-slate-700">{F.numero(t?.ordinarie ?? 0, 2)}</td>
                  <td className={cx("border-b border-slate-200 px-2 text-center font-semibold tabular-nums dark:border-slate-700", (t?.straordinarie ?? 0) > 0 && "text-amber-600")}>{F.numero(t?.straordinarie ?? 0, 2)}</td>
                  <td className="border-b border-slate-200 px-2 dark:border-slate-700">
                    <div className="flex gap-1">{CODICI.filter((c) => t?.codici[c.valore]).map((c) => <span key={c.valore} className={cx("whitespace-nowrap rounded px-1 font-bold", COLORE_CODICE[c.valore])}>{c.valore} {t!.codici[c.valore]}</span>)}</div>
                  </td>
                </tr>
              );
            })}
            <tr className="font-bold">
              <td className="sticky left-0 z-10 bg-white px-2 py-2 dark:bg-slate-900">Totale</td>
              <td colSpan={dati.giorni.length} />
              <td className="border-l border-slate-200 px-2 text-center tabular-nums dark:border-slate-700">{F.numero(dati.totaleGenerale.ordinarie, 2)}</td>
              <td className="px-2 text-center tabular-nums text-amber-600">{F.numero(dati.totaleGenerale.straordinarie, 2)}</td>
              <td className="px-2"><div className="flex gap-1">{CODICI.filter((c) => dati.totaleGenerale.codici[c.valore]).map((c) => <span key={c.valore} className={cx("whitespace-nowrap rounded px-1", COLORE_CODICE[c.valore])}>{c.valore} {dati.totaleGenerale.codici[c.valore]}</span>)}</div></td>
            </tr>
          </tbody>
        </table>
      </div>
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-500">
        {CODICI.map((c) => <span key={c.valore}><span className={cx("rounded px-1 font-bold", COLORE_CODICE[c.valore])}>{c.valore}</span> {c.etichetta}</span>)}
        <span><span className="font-semibold text-amber-600">10</span> = giornata con straordinario (oltre 8 ore)</span>
      </div>

      {cella && <EditorCella persona={cella.p} giorno={cella.g} presenza={perCella.get(`${cella.p.chiave}|${cella.g.data}`)} cantieri={dati.cantieri} onChiudi={() => setCella(null)} onSalva={(r) => onSalva([r])} />}
      {compila && <CompilaRiga dati={dati} onChiudi={() => setCompila(false)} onSalva={onSalva} />}
    </>
  );
}

/** Inserimento veloce dal telefono: un giorno, un cantiere, le persone presenti. */
function Oggi() {
  const qc = useQueryClient();
  const toast = useToast();
  const [data, setData] = useState(oggiRoma());
  const q = useQuery<{ data: string; persone: Persona[]; presenze: Presenza[]; cantieri: { id: number; titolo: string }[]; limitato: boolean }>({
    queryKey: ["presenze", "giorno", data],
    queryFn: () => api.get(`/api/presenze/giorno?data=${data}`),
  });
  const [cantiereId, setCantiereId] = useState<number | null>(null);
  const [ore, setOre] = useState<number | null>(8);
  const [codice, setCodice] = useState<string | null>(null);
  const [scelte, setScelte] = useState<string[]>([]);
  const [attesa, setAttesa] = useState(false);
  useEffect(() => {
    if (q.data?.cantieri.length === 1 && !cantiereId) setCantiereId(q.data.cantieri[0].id);
  }, [q.data]);
  const gia = new Map((q.data?.presenze ?? []).map((p) => [chiave(p.tipoPersona, p.personaId), p]));
  const nomiCantieri = new Map((q.data?.cantieri ?? []).map((c) => [c.id, c.titolo]));

  const registra = async () => {
    if (!scelte.length) return toast.errore("Spunta almeno una persona.");
    setAttesa(true);
    try {
      const persone = (q.data?.persone ?? []).filter((p) => scelte.includes(p.chiave)).map((p) => ({ tipoPersona: p.tipo, personaId: p.id }));
      await api.post("/api/presenze/rapide", { data, cantiereId: codice ? null : cantiereId, ore: codice ? null : ore, codice, persone });
      toast.ok(`Presenze registrate per ${persone.length} ${persone.length === 1 ? "persona" : "persone"}`);
      setScelte([]);
      qc.invalidateQueries({ queryKey: ["presenze"] });
    } catch (e) {
      toast.errore(e);
    } finally {
      setAttesa(false);
    }
  };

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <Scheda>
        <div className="space-y-4">
          <Input etichetta="Giorno" type="date" value={data} onChange={(e) => setData(e.target.value || oggiRoma())} />
          <div>
            <label className="etichetta">Cosa registri</label>
            <div className="grid grid-cols-2 gap-2">
              <Pulsante variante={!codice ? "primario" : "secondario"} onClick={() => setCodice(null)}>Ore lavorate</Pulsante>
              <Pulsante variante={codice ? "primario" : "secondario"} onClick={() => setCodice(codice ?? "Fe")}>Assenza</Pulsante>
            </div>
          </div>
          {!codice ? (
            <>
              <Scelta etichetta="Cantiere *" vuota="Scegli il cantiere…" value={cantiereId ? String(cantiereId) : ""} onChange={(e) => setCantiereId(e.target.value ? Number(e.target.value) : null)}
                opzioni={(q.data?.cantieri ?? []).map((c) => ({ valore: String(c.id), etichetta: c.titolo }))} />
              <div>
                <label className="etichetta">Ore</label>
                <div className="grid grid-cols-4 gap-2">
                  {[4, 8, 9, 10].map((o) => <Pulsante key={o} variante={ore === o ? "primario" : "secondario"} onClick={() => setOre(o)}>{o}</Pulsante>)}
                </div>
                <div className="mt-2"><InputNumero valore={ore} onCambia={setOre} decimali={2} suffisso="ore" /></div>
              </div>
            </>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              {CODICI.map((c) => (
                <button key={c.valore} onClick={() => setCodice(c.valore)} className={cx("min-h-[44px] rounded-lg border px-2 text-left text-sm", codice === c.valore ? "border-brand-500 ring-2 ring-brand-500" : "border-slate-200 dark:border-slate-700")}>
                  <span className={cx("mr-2 rounded px-1 text-xs font-bold", COLORE_CODICE[c.valore])}>{c.valore}</span>{c.etichetta}
                </button>
              ))}
            </div>
          )}
        </div>
      </Scheda>

      <Scheda titolo="Chi c'era" azioni={q.data && q.data.persone.length > 0 && (
        <button className="min-h-[40px] text-sm text-brand-600" onClick={() => setScelte(scelte.length === q.data!.persone.length ? [] : q.data!.persone.map((p) => p.chiave))}>
          {scelte.length === q.data.persone.length ? "Nessuno" : "Tutti"}
        </button>
      )}>
        {q.isLoading && <Caricamento />}
        {q.error && <Errore errore={q.error} />}
        {q.data && q.data.persone.length === 0 && <p className="text-sm text-slate-500">{q.data.limitato ? "Nessun operaio assegnato ai tuoi cantieri." : "Nessun operaio in forza: aggiungili nella pagina Operai."}</p>}
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {q.data?.persone.map((p) => {
            const x = gia.get(p.chiave);
            const sel = scelte.includes(p.chiave);
            return (
              <li key={p.chiave}>
                <label className="flex min-h-[52px] cursor-pointer items-center gap-3 py-2">
                  <input type="checkbox" className="h-6 w-6 shrink-0" checked={sel} onChange={() => setScelte(sel ? scelte.filter((s) => s !== p.chiave) : [...scelte, p.chiave])} />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{p.nome}{p.tipo === "artigiano" && <span className="text-xs text-slate-400"> · artigiano</span>}</span>
                    {x && (
                      <span className="block truncate text-xs text-slate-500">
                        Già registrato: {x.ore ? `${F.numero(x.ore, 2)} ore` : ""}{x.cantiereId ? ` · ${nomiCantieri.get(x.cantiereId) ?? ""}` : ""}{x.codice ? ` · ${etichetta(CODICI_PRESENZA, x.codice)}` : ""}
                      </span>
                    )}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      </Scheda>

      <div className="sticky bottom-20 z-10 md:bottom-4">
        <Pulsante className="w-full shadow-lg" icona={<Save className="h-4 w-4" />} onClick={registra} attesa={attesa} disabled={!scelte.length}>
          Registra {scelte.length ? `(${scelte.length})` : ""}
        </Pulsante>
      </div>
    </div>
  );
}

export default function Presenze() {
  const qc = useQueryClient();
  const toast = useToast();
  const conferma = useConferma();
  const [scheda, setScheda] = useParametro("scheda", "foglio");
  const [mese, setMese] = useParametro("mese", oggiRoma().slice(0, 7));
  const [artigiani, setArtigiani] = useState(false);
  const [email, setEmail] = useState(false);
  const [formati, setFormati] = useState<("xlsx" | "pdf")[]>(["xlsx", "pdf"]);
  const azienda = useDato<any>("/api/azienda", ["azienda"]);
  const q = useQuery<DatiMese>({
    queryKey: ["presenze", "mese", mese, artigiani],
    queryFn: () => api.get(`/api/presenze/mese${qs({ mese, artigiani: artigiani ? 1 : undefined })}`),
    enabled: scheda === "foglio",
  });

  const salva = async (righe: Riga[]) => {
    try {
      // svuotare una casella con ore/assenze già inserite chiede conferma
      if (righe.length === 1 && !righe[0].ore && !righe[0].codice) {
        if (!(await conferma({ titolo: "Svuotare la casella?", testo: "Le ore o l'assenza di questo giorno verranno tolte.", conferma: "Svuota", pericolo: true }))) throw new Error("annullato");
      }
      const r = await api.put("/api/presenze/mese", { righe });
      if (righe.length > 1) toast.ok(`${r.salvate ?? righe.length} caselle compilate`);
      qc.invalidateQueries({ queryKey: ["presenze"] });
    } catch (e: any) {
      if (e?.message !== "annullato") toast.errore(e);
      throw e;
    }
  };
  const esporta = (formato: "xlsx" | "pdf") => {
    const url = `/api/presenze/esporta${qs({ mese, formato, artigiani: artigiani ? 1 : undefined })}`;
    formato === "pdf" ? apriPdf(url) : scarica(url);
  };

  return (
    <div>
      <Intestazione
        titolo="Presenze"
        sottotitolo="Ore e assenze di operai e artigiani, mese per mese."
        azioni={scheda === "foglio" && (
          <>
            <Pulsante variante="secondario" icona={<Download className="h-4 w-4" />} onClick={() => esporta("xlsx")}>Excel</Pulsante>
            <Pulsante variante="secondario" icona={<FileText className="h-4 w-4" />} onClick={() => esporta("pdf")}>PDF</Pulsante>
            <Pulsante variante="secondario" icona={<Mail className="h-4 w-4" />} onClick={() => setEmail(true)}>Invia</Pulsante>
          </>
        )}
      />
      <Schede voci={[{ valore: "foglio", etichetta: "Foglio del mese" }, { valore: "oggi", etichetta: "Inserimento rapido" }]} attiva={scheda} onCambia={setScheda} />

      {scheda === "oggi" && <Oggi />}
      {scheda === "foglio" && (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1">
              <button className="flex h-11 w-11 items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800" onClick={() => setMese(spostaMese(mese, -1))} aria-label="Mese precedente"><ChevronLeft className="h-5 w-5" /></button>
              <input type="month" className="campo w-44" value={mese} onChange={(e) => e.target.value && setMese(e.target.value)} aria-label="Mese" />
              <button className="flex h-11 w-11 items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800" onClick={() => setMese(spostaMese(mese, 1))} aria-label="Mese successivo"><ChevronRight className="h-5 w-5" /></button>
            </div>
            <Interruttore etichetta="Mostra anche gli artigiani" checked={artigiani} onChange={setArtigiani} />
          </div>
          {q.data?.limitato && <div className="mb-3"><Avviso>Vedi solo le presenze dei cantieri a te assegnati.</Avviso></div>}
          {q.data && (
            <div className="mb-3 grid grid-cols-3 gap-2 sm:max-w-lg">
              <div className="scheda p-3"><p className="text-xs text-slate-500">Ore ordinarie</p><p className="text-lg font-bold tabular-nums">{F.numero(q.data.totaleGenerale.ordinarie, 2)}</p></div>
              <div className="scheda p-3"><p className="text-xs text-slate-500">Straordinari</p><p className="text-lg font-bold tabular-nums text-amber-600">{F.numero(q.data.totaleGenerale.straordinarie, 2)}</p></div>
              <div className="scheda p-3"><p className="text-xs text-slate-500">Giornate</p><p className="text-lg font-bold tabular-nums">{q.data.totaleGenerale.giorniLavorati}</p></div>
            </div>
          )}
          {q.isLoading && <Caricamento />}
          {q.error && <Errore errore={q.error} />}
          {q.data && <Foglio dati={q.data} onSalva={salva} />}
        </>
      )}

      <FinestraEmail
        aperta={email}
        onChiudi={() => setEmail(false)}
        titolo="Invia il foglio presenze"
        tipoTesto="presenze"
        valori={{ periodo: q.data?.titolo ?? F.mese(mese) }}
        destinatario={azienda.data?.emailCommercialista ?? ""}
        extra={
          <div className="flex flex-wrap gap-4">
            <Spunta etichetta="Allega Excel" checked={formati.includes("xlsx")} onChange={(v) => setFormati(v ? [...formati, "xlsx"] : formati.filter((f) => f !== "xlsx"))} />
            <Spunta etichetta="Allega PDF" checked={formati.includes("pdf")} onChange={(v) => setFormati(v ? [...formati, "pdf"] : formati.filter((f) => f !== "pdf"))} />
          </div>
        }
        onInvia={(d) => api.post("/api/presenze/email", { ...d, mese, artigiani, formati })}
      />
    </div>
  );
}
