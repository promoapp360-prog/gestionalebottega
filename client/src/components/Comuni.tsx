// Componenti condivisi tra i moduli: invio email, importazione file con abbinamento colonne,
// link "indietro", pulsante WhatsApp.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "wouter";
import { ArrowLeft, Mail, MessageCircle, Upload } from "lucide-react";
import { api, qs } from "@/lib/api";
import { num } from "@shared/calcoli";
import { AreaTesto, Avviso, Finestra, Input, Pulsante, Scelta, cx, useToast } from "./ui";

export function Indietro({ href, testo = "Indietro" }: { href: string; testo?: string }) {
  return (
    <Link href={href} className="mb-1 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-brand-600">
      <ArrowLeft className="h-4 w-4" /> {testo}
    </Link>
  );
}

// ---------- WhatsApp (versione manuale: apre l'app con il testo già scritto) ----------
export function linkWhatsapp(telefono: string | null | undefined, testo = ""): string {
  let n = (telefono ?? "").replace(/[^\d+]/g, "");
  if (n.startsWith("+")) n = n.slice(1);
  else if (n.startsWith("00")) n = n.slice(2);
  else if (n && !n.startsWith("39") && n.length <= 10) n = "39" + n;
  return `https://wa.me/${n}${testo ? `?text=${encodeURIComponent(testo)}` : ""}`;
}

export function PulsanteWhatsapp({ telefono, testo, etichetta = "WhatsApp", piccolo = true }: { telefono?: string | null; testo?: string; etichetta?: string; piccolo?: boolean }) {
  if (!telefono && !testo) return null;
  return (
    <a href={linkWhatsapp(telefono, testo)} target="_blank" rel="noopener noreferrer"
      className={cx("inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 font-medium text-white hover:bg-emerald-700", piccolo ? "min-h-[36px] px-3 text-sm" : "min-h-[44px] px-4 text-sm")}>
      <MessageCircle className="h-4 w-4" /> {etichetta}
    </a>
  );
}

// ---------- invio email ----------
export interface DatiEmail { a: string; cc?: string; oggetto: string; testo: string }

/**
 * Finestra di invio email con testo preimpostato (Impostazioni > Email) modificabile.
 * tipoTesto: chiave del testo preimpostato; valori: segnaposto ({cliente}, {numero}...).
 */
export function FinestraEmail({
  aperta, onChiudi, titolo = "Invia per email", destinatario, tipoTesto, valori, onInvia, nota, extra,
}: {
  aperta: boolean; onChiudi: () => void; titolo?: string; destinatario?: string | null; tipoTesto: string;
  valori?: Record<string, string | number | null | undefined>; onInvia: (d: DatiEmail) => Promise<unknown>; nota?: ReactNode; extra?: ReactNode;
}) {
  const toast = useToast();
  const [d, setD] = useState<DatiEmail>({ a: "", oggetto: "", testo: "" });
  const [attesa, setAttesa] = useState(false);
  useEffect(() => {
    if (!aperta) return;
    setD((x) => ({ ...x, a: destinatario ?? "" }));
    api.get(`/api/email/testo/${tipoTesto}${qs(valori ?? {})}`).then((t) => setD((x) => ({ ...x, oggetto: t.oggetto, testo: t.testo }))).catch(() => {});
  }, [aperta]);
  const invia = async () => {
    setAttesa(true);
    try {
      await onInvia(d);
      toast.ok("Email inviata");
      onChiudi();
    } catch (e) {
      toast.errore(e);
    } finally {
      setAttesa(false);
    }
  };
  return (
    <Finestra aperta={aperta} onChiudi={onChiudi} titolo={titolo} larga
      piedi={<><Pulsante variante="secondario" onClick={onChiudi}>Annulla</Pulsante><Pulsante icona={<Mail className="h-4 w-4" />} onClick={invia} attesa={attesa} disabled={!d.a}>Invia</Pulsante></>}>
      <div className="space-y-3">
        {nota}
        <Input etichetta="A" type="email" multiple aiuto="Più indirizzi separati da virgola." value={d.a} onChange={(e) => setD({ ...d, a: e.target.value })} />
        <Input etichetta="Copia (facoltativo)" value={d.cc ?? ""} onChange={(e) => setD({ ...d, cc: e.target.value })} />
        <Input etichetta="Oggetto" value={d.oggetto} onChange={(e) => setD({ ...d, oggetto: e.target.value })} />
        <AreaTesto etichetta="Testo" rows={8} value={d.testo} onChange={(e) => setD({ ...d, testo: e.target.value })} />
        {extra}
      </div>
    </Finestra>
  );
}

// ---------- importazione da Excel/CSV ----------
export interface CampoImport { chiave: string; etichetta: string; obbligatorio?: boolean; tipo?: "testo" | "numero" | "data"; sinonimi?: string[] }

const normalizza = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]/g, "");

/** Converte una data scritta in vari modi (gg/mm/aaaa, aaaa-mm-gg) in "aaaa-mm-gg". */
export function dataDaTesto(s: string): string | null {
  const t = s.trim();
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = t.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})/);
  if (m) {
    const y = m[3].length === 2 ? `20${m[3]}` : m[3];
    return `${y}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  }
  return null;
}

/**
 * Importazione guidata: carica il file → abbina le colonne → anteprima → conferma.
 * onConferma riceve le righe già convertite (numeri e date) con le chiavi dei campi.
 */
export function ImportaFile({
  aperta, onChiudi, titolo, campi, onConferma, modello, nota,
}: {
  aperta: boolean; onChiudi: () => void; titolo: string; campi: CampoImport[];
  onConferma: (righe: Record<string, any>[]) => Promise<unknown>; modello?: string; nota?: ReactNode;
}) {
  const toast = useToast();
  const file = useRef<HTMLInputElement>(null);
  const [letto, setLetto] = useState<{ intestazioni: string[]; righe: string[][] } | null>(null);
  const [abbina, setAbbina] = useState<Record<string, string>>({});
  const [attesa, setAttesa] = useState(false);
  useEffect(() => { if (!aperta) { setLetto(null); setAbbina({}); } }, [aperta]);

  const leggi = async (f: File) => {
    const fd = new FormData();
    fd.set("file", f);
    setAttesa(true);
    try {
      const r = await api.post<{ intestazioni: string[]; righe: string[][] }>("/api/importa/leggi", fd);
      setLetto(r);
      // abbinamento automatico per nome di colonna
      const auto: Record<string, string> = {};
      for (const c of campi) {
        const nomi = [c.chiave, c.etichetta, ...(c.sinonimi ?? [])].map(normalizza);
        const i = r.intestazioni.findIndex((h) => nomi.includes(normalizza(h)) || nomi.some((n) => normalizza(h).includes(n) && n.length > 3));
        if (i >= 0) auto[c.chiave] = String(i);
      }
      setAbbina(auto);
    } catch (e) {
      toast.errore(e);
    } finally {
      setAttesa(false);
    }
  };

  const converti = (): Record<string, any>[] => {
    if (!letto) return [];
    return letto.righe.map((r) => {
      const o: Record<string, any> = {};
      for (const c of campi) {
        const i = abbina[c.chiave];
        if (i === undefined || i === "") continue;
        const v = (r[Number(i)] ?? "").trim();
        o[c.chiave] = c.tipo === "numero" ? num(v) : c.tipo === "data" ? dataDaTesto(v) : v || null;
      }
      return o;
    }).filter((o) => campi.filter((c) => c.obbligatorio).every((c) => o[c.chiave] !== null && o[c.chiave] !== undefined && o[c.chiave] !== ""));
  };
  const mancano = campi.filter((c) => c.obbligatorio && !abbina[c.chiave]);
  const anteprima = letto ? converti() : [];

  const conferma = async () => {
    setAttesa(true);
    try {
      await onConferma(anteprima);
      toast.ok(`Importate ${anteprima.length} righe`);
      onChiudi();
    } catch (e) {
      toast.errore(e);
    } finally {
      setAttesa(false);
    }
  };

  return (
    <Finestra aperta={aperta} onChiudi={onChiudi} titolo={titolo} schermoIntero={!!letto}
      piedi={letto ? <><Pulsante variante="secondario" onClick={() => setLetto(null)}>Cambia file</Pulsante><Pulsante onClick={conferma} attesa={attesa} disabled={!!mancano.length || !anteprima.length}>Importa {anteprima.length} righe</Pulsante></> : undefined}>
      {!letto ? (
        <div className="space-y-4">
          {nota}
          <p className="text-sm text-slate-600 dark:text-slate-300">Carica un file Excel (.xlsx) o CSV. La prima riga deve contenere i nomi delle colonne. Prima di importare vedrai un'anteprima.</p>
          {modello && <a href={modello} className="text-sm font-medium text-brand-600 hover:underline">Scarica il file modello</a>}
          <input ref={file} type="file" accept=".xlsx,.csv,.txt" hidden onChange={(e) => e.target.files?.[0] && leggi(e.target.files[0])} />
          <Pulsante icona={<Upload className="h-4 w-4" />} onClick={() => file.current?.click()} attesa={attesa}>Scegli il file</Pulsante>
        </div>
      ) : (
        <div className="space-y-4">
          <div>
            <p className="mb-2 text-sm font-semibold">1. Abbina le colonne del file</p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {campi.map((c) => (
                <Scelta key={c.chiave} etichetta={`${c.etichetta}${c.obbligatorio ? " *" : ""}`} vuota="(non importare)"
                  opzioni={letto.intestazioni.map((h, i) => ({ valore: String(i), etichetta: h }))}
                  value={abbina[c.chiave] ?? ""} onChange={(e) => setAbbina({ ...abbina, [c.chiave]: e.target.value })} />
              ))}
            </div>
            {mancano.length > 0 && <div className="mt-2"><Avviso tipo="attenzione">Abbina le colonne obbligatorie: {mancano.map((c) => c.etichetta).join(", ")}.</Avviso></div>}
          </div>
          <div>
            <p className="mb-2 text-sm font-semibold">2. Anteprima ({anteprima.length} righe valide su {letto.righe.length})</p>
            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="tabella w-full">
                <thead><tr>{campi.filter((c) => abbina[c.chiave]).map((c) => <th key={c.chiave}>{c.etichetta}</th>)}</tr></thead>
                <tbody>
                  {anteprima.slice(0, 20).map((r, i) => (
                    <tr key={i}>{campi.filter((c) => abbina[c.chiave]).map((c) => <td key={c.chiave}>{r[c.chiave] === null || r[c.chiave] === undefined ? "—" : String(r[c.chiave])}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
            {anteprima.length > 20 && <p className="mt-1 text-xs text-slate-500">…e altre {anteprima.length - 20} righe.</p>}
          </div>
        </div>
      )}
    </Finestra>
  );
}

/** Pulsante che apre un PDF del server; per le anteprime. */
export function LinkPdf({ href, children, variante = "secondario" }: { href: string; children: ReactNode; variante?: "primario" | "secondario" }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer"
      className={cx("inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium",
        variante === "primario" ? "bg-brand-500 text-white hover:bg-brand-600" : "border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800")}>
      {children}
    </a>
  );
}
