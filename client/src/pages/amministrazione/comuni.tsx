// Componenti comuni delle pagine di amministrazione e personale.
import { useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { AlertTriangle, CalendarPlus, FileText, Mail, Trash2, Upload } from "lucide-react";
import { api, qs, useElenco } from "@/lib/api";
import { SceltaRisorsa, InputNumero } from "@/components/Campi";
import { EtichettaScadenza } from "@/components/Scadenze";
import { Allegati, caricaAllegati } from "@/components/Allegati";
import { Finestra, Input, Pulsante, PulsanteIcona, Scheda, Spunta, cx, useConferma, useToast } from "@/components/ui";
import { TIPI_SCADENZA, etichetta } from "@shared/costanti";
import { oggiRoma, scadenzaDurc, tariffeOperaio, num } from "@shared/calcoli";
import * as F from "@shared/formati";

/** Scelta del cantiere (rispetta i limiti del tecnico di cantiere). */
export function SceltaCantiere({ valore, onCambia, etichetta = "Cantiere", obbligatorio }: { valore: number | null | undefined; onCambia: (id: number | null, riga?: any) => void; etichetta?: string; obbligatorio?: boolean }) {
  return <SceltaRisorsa risorsa="amministrazione/cantieri" etichetta={etichetta} obbligatorio={obbligatorio} valore={valore ?? null} onCambia={onCambia} segnaposto="Cerca per nome, indirizzo o cliente…" />;
}

/** Scarica un file prodotto da una richiesta POST (es. contratto .docx). */
export async function scaricaDaPost(url: string, corpo: unknown, nomePredefinito: string) {
  const r = await fetch(url, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
  if (!r.ok) {
    const d = await r.json().catch(() => null);
    throw new Error(d?.errore || "Si è verificato un errore.");
  }
  const disp = r.headers.get("content-disposition") || "";
  const nome = /filename="([^"]+)"/.exec(disp)?.[1] || nomePredefinito;
  const blob = await r.blob();
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export function aggiungiAnni(data: string, anni: number): string {
  const [y, m, g] = data.split("-").map(Number);
  const ultimo = new Date(Date.UTC(y + anni, m, 0)).getUTCDate();
  return `${y + anni}-${String(m).padStart(2, "0")}-${String(Math.min(g, ultimo)).padStart(2, "0")}`;
}

/** Scadenza proposta in base al tipo di documento. */
export function scadenzaProposta(tipo: string, emissione: string | null): string | null {
  if (!emissione) return null;
  if (tipo === "durc") return scadenzaDurc(emissione);
  if (tipo === "assicurazione" || tipo === "visita_medica") return aggiungiAnni(emissione, 1);
  return null;
}

const AIUTI: Record<string, string> = {
  durc: "Il DURC vale 120 giorni dalla data di emissione: la scadenza si calcola da sola.",
  assicurazione: "L'assicurazione è annuale: scadenza proposta un anno dopo la decorrenza (puoi cambiarla).",
  visita_medica: "Scadenza proposta un anno dopo la visita (cambiala se il medico ha indicato un'altra data).",
  corso: "Indica la data del corso e la scadenza dell'attestato.",
  altro: "Indica la data e la scadenza del documento.",
};

/**
 * Registrazione rapida di un documento con scadenza (DURC, assicurazione, visita medica, corso…):
 * calcola la scadenza, salva, allega il file e chiude le scadenze precedenti dello stesso tipo.
 */
export function RinnovoRapido({ tipoEntita, idEntita, tipi }: { tipoEntita: string; idEntita: number; tipi: string[] }) {
  const qc = useQueryClient();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [tipo, setTipo] = useState<string | null>(null);
  const [emissione, setEmissione] = useState<string>(oggiRoma());
  const [scadenza, setScadenza] = useState<string>("");
  const [descrizione, setDescrizione] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [chiudiPrecedenti, setChiudiPrecedenti] = useState(true);
  const [attesa, setAttesa] = useState(false);

  const apri = (t: string) => {
    const oggi = oggiRoma();
    setTipo(t);
    setEmissione(oggi);
    setScadenza(scadenzaProposta(t, oggi) ?? "");
    setDescrizione("");
    setFile(null);
  };
  const cambiaEmissione = (v: string) => {
    setEmissione(v);
    const s = scadenzaProposta(tipo!, v || null);
    if (s) setScadenza(s);
  };
  const salva = async () => {
    if (!scadenza) return toast.errore("Indica la data di scadenza.");
    setAttesa(true);
    try {
      if (chiudiPrecedenti) {
        const prec = await api.get(`/api/scadenze${qs({ f_tipoEntita: tipoEntita, f_idEntita: idEntita, f_tipo: tipo, perPagina: 100 })}`);
        for (const s of prec.righe.filter((x: any) => !x.completata)) await api.patch(`/api/scadenze/${s.id}`, { completata: true });
      }
      const r = await api.post("/api/scadenze", { tipoEntita, idEntita, tipo, descrizione: descrizione || null, dataEmissione: emissione || null, data: scadenza });
      if (file) await caricaAllegati("scadenze", r.id, [file]);
      qc.invalidateQueries({ queryKey: ["scadenze"] });
      qc.invalidateQueries({ queryKey: ["scadenze-personale"] });
      toast.ok(`${etichetta(TIPI_SCADENZA, tipo)} registrato: scade il ${F.data(r.data)}`);
      setTipo(null);
    } catch (e) {
      toast.errore(e);
    } finally {
      setAttesa(false);
    }
  };

  return (
    <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
      <p className="mb-2 text-sm font-semibold">Registra un documento con scadenza</p>
      <div className="flex flex-wrap gap-2">
        {tipi.map((t) => (
          <Pulsante key={t} piccolo variante="secondario" icona={<CalendarPlus className="h-4 w-4" />} onClick={() => apri(t)}>{etichetta(TIPI_SCADENZA, t)}</Pulsante>
        ))}
      </div>
      <Finestra aperta={!!tipo} onChiudi={() => setTipo(null)} titolo={`Nuovo: ${etichetta(TIPI_SCADENZA, tipo)}`}
        piedi={<><Pulsante variante="secondario" onClick={() => setTipo(null)}>Annulla</Pulsante><Pulsante onClick={salva} attesa={attesa}>Salva</Pulsante></>}>
        {tipo && (
          <div className="space-y-3">
            <p className="text-sm text-slate-600 dark:text-slate-300">{AIUTI[tipo] ?? AIUTI.altro}</p>
            <Input etichetta={tipo === "assicurazione" ? "Decorrenza" : tipo === "visita_medica" || tipo === "corso" ? "Data" : "Data di emissione"} type="date" value={emissione} onChange={(e) => cambiaEmissione(e.target.value)} />
            <Input etichetta="Scadenza *" type="date" value={scadenza} onChange={(e) => setScadenza(e.target.value)} disabled={tipo === "durc"} aiuto={tipo === "durc" && emissione ? `Emissione + 120 giorni = ${F.data(scadenzaDurc(emissione))}` : undefined} />
            <Input etichetta="Descrizione (facoltativa)" placeholder={tipo === "corso" ? "Es. Corso sicurezza 16 ore" : ""} value={descrizione} onChange={(e) => setDescrizione(e.target.value)} />
            <div>
              <input ref={fileRef} type="file" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              <Pulsante piccolo variante="secondario" icona={<Upload className="h-4 w-4" />} onClick={() => fileRef.current?.click()}>{file ? file.name : "Allega il documento (facoltativo)"}</Pulsante>
            </div>
            <Spunta etichetta="Segna come rinnovati i documenti precedenti dello stesso tipo" checked={chiudiPrecedenti} onChange={setChiudiPrecedenti} />
          </div>
        )}
      </Finestra>
    </div>
  );
}

/** Riepilogo delle scadenze aperte (scadute e in scadenza) di subappaltatori, artigiani o operai. */
export function ScadenzePersonale({ tipoEntita }: { tipoEntita: "subappaltatori" | "artigiani" | "operai" }) {
  const q = useQuery<any[]>({ queryKey: ["scadenze-personale", tipoEntita], queryFn: () => api.get(`/api/amministrazione/scadenze-personale?tipoEntita=${tipoEntita}`) });
  const [tutte, setTutte] = useState(false);
  const righe = (q.data ?? []).filter((s) => tutte || s.stato !== "ok");
  const problemi = (q.data ?? []).filter((s) => s.stato !== "ok").length;
  return (
    <Scheda className="mt-4" titolo={<span className="flex items-center gap-2">{problemi > 0 && <AlertTriangle className="h-4 w-4 text-amber-500" />}Scadenze dei documenti</span>}
      azioni={<Pulsante piccolo variante="fantasma" onClick={() => setTutte(!tutte)}>{tutte ? "Solo da controllare" : "Mostra tutte"}</Pulsante>}>
      {q.data && righe.length === 0 && (
        <p className="text-sm text-slate-500">{tutte ? "Nessuna scadenza registrata." : "Nessun documento scaduto o in scadenza nei prossimi 60 giorni."}</p>
      )}
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {righe.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center gap-2 py-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{s.nome}</p>
              <p className="text-xs text-slate-500">{etichetta(TIPI_SCADENZA, s.tipo)}{s.descrizione ? ` · ${s.descrizione}` : ""} · scade il {F.data(s.data)}</p>
            </div>
            <EtichettaScadenza data={s.data} />
          </li>
        ))}
      </ul>
    </Scheda>
  );
}

/** Indirizzi email separati da virgola come link. */
export function ElencoEmail({ valore }: { valore: string | null | undefined }) {
  const lista = (valore ?? "").split(/[,;\s]+/).map((x) => x.trim()).filter((x) => x.includes("@"));
  if (!lista.length) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {lista.map((e) => (
        <a key={e} href={`mailto:${e}`} className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 px-3 text-sm text-brand-600 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800">
          <Mail className="h-4 w-4" /> {e}
        </a>
      ))}
    </div>
  );
}

/** Tariffe dell'operaio calcolate dallo stipendio (stipendio / 173), mostrate accanto al modulo. */
export function TariffeCalcolate({ operaio }: { operaio: Record<string, any> }) {
  const stip = num(operaio.stipendioLordo);
  const magg = num(operaio.maggiorazioneStraordinari) ?? 25;
  const calc = tariffeOperaio(stip, magg);
  const oraria = num(operaio.tariffaOraria) ?? calc.oraria;
  const straord = Math.round(oraria * (1 + magg / 100) * 100) / 100;
  return (
    <div className="rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-800/50">
      <p className="font-semibold">Tariffe</p>
      {stip ? (
        <p className="mt-1 text-slate-600 dark:text-slate-300">
          Calcolate dallo stipendio ({F.euro(stip)} / 173 ore): oraria <strong>{F.euro(calc.oraria)}</strong>, giornaliera <strong>{F.euro(calc.giornaliera)}</strong>.
          {" "}Se le hai cambiate a mano valgono quelle scritte nel modulo.
        </p>
      ) : (
        <p className="mt-1 text-slate-500">Inserisci lo stipendio lordo mensile per calcolare le tariffe.</p>
      )}
      <p className="mt-1 text-slate-600 dark:text-slate-300">Ora di straordinario (maggiorazione {F.perc(magg)}): <strong>{F.euro(straord)}</strong></p>
    </div>
  );
}

/** Buste paga dell'operaio: un file per mese. */
export function BustePaga({ operaioId, solaLettura }: { operaioId: number; solaLettura?: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const conferma = useConferma();
  const elenco = useElenco("buste_paga", { f_operaioId: operaioId, perPagina: 120 });
  const fileRef = useRef<HTMLInputElement>(null);
  const [mese, setMese] = useState(oggiRoma().slice(0, 7));
  const [importo, setImporto] = useState<number | null>(null);
  const [attesa, setAttesa] = useState(false);
  const [aperta, setAperta] = useState<number | null>(null);

  const aggiungi = async (files: File[]) => {
    if (!mese) return toast.errore("Scegli il mese.");
    setAttesa(true);
    try {
      const gia = elenco.data?.righe.find((b: any) => b.mese === mese);
      const b = gia ?? (await api.post("/api/buste_paga", { operaioId, mese, importo }));
      if (gia && importo !== null) await api.patch(`/api/buste_paga/${gia.id}`, { importo });
      if (files.length) await caricaAllegati("buste_paga", b.id, files);
      qc.invalidateQueries({ queryKey: ["buste_paga"] });
      qc.invalidateQueries({ queryKey: ["allegati", "buste_paga", b.id] });
      toast.ok(`Busta paga di ${F.mese(mese)} salvata`);
      setImporto(null);
    } catch (e) {
      toast.errore(e);
    } finally {
      setAttesa(false);
    }
  };
  const elimina = async (b: any) => {
    if (!(await conferma({ titolo: `Eliminare la busta paga di ${F.mese(b.mese)}?`, testo: "Finirà nel cestino insieme al riferimento al file.", conferma: "Elimina", pericolo: true }))) return;
    await api.del(`/api/buste_paga/${b.id}`).catch(toast.errore);
    qc.invalidateQueries({ queryKey: ["buste_paga"] });
  };

  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold">Buste paga</h3>
      {!solaLettura && (
        <div className="mb-3 grid grid-cols-1 items-end gap-2 sm:grid-cols-[1fr_1fr_auto]">
          <Input etichetta="Mese" type="month" value={mese} onChange={(e) => setMese(e.target.value)} />
          <div>
            <label className="etichetta">Netto (facoltativo)</label>
            <InputNumero valore={importo} onCambia={setImporto} suffisso="€" />
          </div>
          <div className="flex gap-2">
            <input ref={fileRef} type="file" hidden accept=".pdf,image/*" onChange={(e) => { aggiungi([...(e.target.files ?? [])]); e.target.value = ""; }} />
            <Pulsante icona={<Upload className="h-4 w-4" />} onClick={() => fileRef.current?.click()} attesa={attesa}>Carica busta paga</Pulsante>
          </div>
        </div>
      )}
      {elenco.data?.righe.length === 0 && <p className="text-sm text-slate-500">Nessuna busta paga caricata.</p>}
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {elenco.data?.righe.map((b: any) => (
          <li key={b.id} className="py-2">
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 shrink-0 text-slate-400" />
              <button className="min-w-0 flex-1 text-left text-sm" onClick={() => setAperta(aperta === b.id ? null : b.id)}>
                <span className="font-medium capitalize">{F.mese(b.mese)}</span>
                {b.importo !== null && <span className="text-slate-500"> · netto {F.euro(b.importo)}</span>}
                <span className="ml-1 text-xs text-brand-600">{aperta === b.id ? "chiudi" : "file"}</span>
              </button>
              {!solaLettura && <PulsanteIcona etichetta="Elimina busta paga" onClick={() => elimina(b)}><Trash2 className="h-4 w-4 text-red-600" /></PulsanteIcona>}
            </div>
            {aperta === b.id && <div className="mt-2 pl-6"><Allegati tipoEntita="buste_paga" idEntita={b.id} titolo="" compatto sola_lettura={solaLettura} /></div>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Piccolo riquadro numerico per i totali. */
export function Riquadro({ titolo, valore, nota, colore }: { titolo: string; valore: ReactNode; nota?: ReactNode; colore?: "verde" | "rosso" | "giallo" }) {
  return (
    <div className="scheda p-3">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{titolo}</p>
      <p className={cx("mt-1 text-lg font-bold tabular-nums", colore === "verde" && "text-emerald-600", colore === "rosso" && "text-red-600", colore === "giallo" && "text-amber-600")}>{valore}</p>
      {nota && <p className="text-xs text-slate-500">{nota}</p>}
    </div>
  );
}

export function LinkCantiere({ id, children }: { id: number; children: ReactNode }) {
  return <Link href={`/cantieri/${id}`} className="text-brand-600 hover:underline">{children}</Link>;
}

