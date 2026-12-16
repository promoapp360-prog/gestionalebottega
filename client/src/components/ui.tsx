// Componenti di base dell'interfaccia.
import {
  createContext, forwardRef, useCallback, useContext, useEffect, useId, useRef, useState,
  type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes,
} from "react";
import { createPortal } from "react-dom";
import { Loader2, X, AlertTriangle, CheckCircle2, Info, Inbox, WifiOff } from "lucide-react";
import { useRete } from "@/lib/fuoriLinea";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

// ---------- pulsanti ----------
type Variante = "primario" | "secondario" | "fantasma" | "pericolo" | "successo";
const VARIANTI: Record<Variante, string> = {
  primario: "bg-brand-500 text-white hover:bg-brand-600 active:bg-brand-700 shadow-sm",
  secondario: "border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800",
  fantasma: "text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800",
  pericolo: "bg-red-600 text-white hover:bg-red-700 shadow-sm",
  successo: "bg-emerald-600 text-white hover:bg-emerald-700 shadow-sm",
};

export interface PropsPulsante extends ButtonHTMLAttributes<HTMLButtonElement> {
  variante?: Variante;
  piccolo?: boolean;
  icona?: ReactNode;
  attesa?: boolean;
}
export const Pulsante = forwardRef<HTMLButtonElement, PropsPulsante>(function Pulsante(
  { variante = "primario", piccolo, icona, attesa, className, children, disabled, type = "button", ...p },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || attesa}
      className={cx(
        "inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60",
        piccolo ? "min-h-[36px] px-3 py-1.5 text-sm" : "min-h-[44px] px-4 py-2 text-sm",
        VARIANTI[variante],
        className,
      )}
      {...p}
    >
      {attesa ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : icona}
      {children}
    </button>
  );
});

export function PulsanteIcona({ etichetta, children, className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { etichetta: string }) {
  return (
    <button
      type="button"
      aria-label={etichetta}
      title={etichetta}
      className={cx("inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800", className)}
      {...p}
    >
      {children}
    </button>
  );
}

// ---------- campi ----------
export function Campo({ etichetta, aiuto, errore, children, className, id }: { etichetta?: ReactNode; aiuto?: ReactNode; errore?: string; children: ReactNode; className?: string; id?: string }) {
  return (
    <div className={className}>
      {etichetta && <label htmlFor={id} className="etichetta">{etichetta}</label>}
      {children}
      {aiuto && !errore && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{aiuto}</p>}
      {errore && <p className="mt-1 text-xs text-red-600" role="alert">{errore}</p>}
    </div>
  );
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { etichetta?: string; aiuto?: string; errore?: string }>(
  function Input({ etichetta, aiuto, errore, className, id, ...p }, ref) {
    const auto = useId();
    const i = id ?? auto;
    return (
      <Campo etichetta={etichetta} aiuto={aiuto} errore={errore} id={i} className={className}>
        <input ref={ref} id={i} className="campo" aria-invalid={!!errore} {...p} />
      </Campo>
    );
  },
);

export function AreaTesto({ etichetta, aiuto, className, id, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement> & { etichetta?: string; aiuto?: string }) {
  const auto = useId();
  const i = id ?? auto;
  return (
    <Campo etichetta={etichetta} aiuto={aiuto} id={i} className={className}>
      <textarea id={i} rows={3} className="campo" {...p} />
    </Campo>
  );
}

export function Scelta({ etichetta, aiuto, opzioni, vuota, className, id, ...p }: SelectHTMLAttributes<HTMLSelectElement> & {
  etichetta?: string; aiuto?: string; opzioni: { valore: string | number; etichetta: string }[]; vuota?: string | false;
}) {
  const auto = useId();
  const i = id ?? auto;
  return (
    <Campo etichetta={etichetta} aiuto={aiuto} id={i} className={className}>
      <select id={i} className="campo" {...p}>
        {vuota !== false && <option value="">{vuota ?? "—"}</option>}
        {opzioni.map((o) => (
          <option key={o.valore} value={o.valore}>{o.etichetta}</option>
        ))}
      </select>
    </Campo>
  );
}

export function Interruttore({ etichetta, checked, onChange, aiuto, disabled }: { etichetta: ReactNode; checked: boolean; onChange: (v: boolean) => void; aiuto?: string; disabled?: boolean }) {
  const id = useId();
  return (
    <div className="flex items-start gap-3 py-1">
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cx("relative mt-0.5 inline-flex h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50", checked ? "bg-brand-500" : "bg-slate-300 dark:bg-slate-700")}
      >
        <span className={cx("inline-block h-5 w-5 translate-y-0.5 rounded-full bg-white shadow transition-transform", checked ? "translate-x-[22px]" : "translate-x-0.5")} />
      </button>
      <label htmlFor={id} className="cursor-pointer text-sm">
        <span className="font-medium">{etichetta}</span>
        {aiuto && <span className="block text-xs text-slate-500">{aiuto}</span>}
      </label>
    </div>
  );
}

export function Spunta({ etichetta, checked, onChange, className }: { etichetta: ReactNode; checked: boolean; onChange: (v: boolean) => void; className?: string }) {
  return (
    <label className={cx("flex min-h-[40px] cursor-pointer items-center gap-3 text-sm", className)}>
      <input type="checkbox" className="h-5 w-5 rounded border-slate-300 text-brand-500 focus:ring-brand-500" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{etichetta}</span>
    </label>
  );
}

// ---------- contenitori ----------
export function Scheda({ titolo, azioni, children, className, corpo = true }: { titolo?: ReactNode; azioni?: ReactNode; children: ReactNode; className?: string; corpo?: boolean }) {
  return (
    <section className={cx("scheda", className)}>
      {(titolo || azioni) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
          {titolo && <h2 className="text-base font-semibold">{titolo}</h2>}
          {azioni && <div className="flex flex-wrap items-center gap-2">{azioni}</div>}
        </div>
      )}
      {corpo ? <div className="p-4">{children}</div> : children}
    </section>
  );
}

export function Intestazione({ titolo, sottotitolo, azioni, indietro }: { titolo: ReactNode; sottotitolo?: ReactNode; azioni?: ReactNode; indietro?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        {indietro}
        <h1 className="truncate text-xl font-bold tracking-tight sm:text-2xl">{titolo}</h1>
        {sottotitolo && <div className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">{sottotitolo}</div>}
      </div>
      {azioni && <div className="flex flex-wrap items-center gap-2">{azioni}</div>}
    </div>
  );
}

const COLORI_ETICHETTA: Record<string, string> = {
  grigio: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
  blu: "bg-brand-50 text-brand-700 dark:bg-brand-900/40 dark:text-brand-200",
  verde: "bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300",
  giallo: "bg-amber-50 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300",
  rosso: "bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-300",
  viola: "bg-violet-50 text-violet-700 dark:bg-violet-900/30 dark:text-violet-300",
};
export function Etichetta({ colore = "grigio", children, className }: { colore?: keyof typeof COLORI_ETICHETTA | string; children: ReactNode; className?: string }) {
  return <span className={cx("inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium", COLORI_ETICHETTA[colore] ?? COLORI_ETICHETTA.grigio, className)}>{children}</span>;
}

export function Caricamento({ testo = "Caricamento…" }: { testo?: string }) {
  const { inRete } = useRete();
  if (!inRete) {
    return (
      <div className="flex flex-col items-center gap-2 py-10 text-center text-sm text-slate-500" role="status">
        <WifiOff className="h-6 w-6" aria-hidden />
        <p className="font-medium text-slate-700 dark:text-slate-200">Non disponibile senza connessione</p>
        <p className="max-w-sm">Questi dati non sono ancora stati aperti su questo dispositivo. Compariranno da soli appena torna la rete.</p>
      </div>
    );
  }
  return (
    <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500" role="status">
      <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> {testo}
    </div>
  );
}

export function Vuoto({ titolo, testo, azione, icona }: { titolo: string; testo?: ReactNode; azione?: ReactNode; icona?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-4 py-12 text-center">
      <div className="mb-3 rounded-full bg-slate-100 p-3 text-slate-400 dark:bg-slate-800">{icona ?? <Inbox className="h-6 w-6" />}</div>
      <p className="font-semibold">{titolo}</p>
      {testo && <p className="mt-1 max-w-md text-sm text-slate-500 dark:text-slate-400">{testo}</p>}
      {azione && <div className="mt-4">{azione}</div>}
    </div>
  );
}

export function Errore({ errore }: { errore: unknown }) {
  if (!errore) return null;
  return (
    <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200" role="alert">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      <span>{(errore as any)?.message ?? "Si è verificato un errore."}</span>
    </div>
  );
}

export function Avviso({ children, tipo = "info" }: { children: ReactNode; tipo?: "info" | "attenzione" }) {
  return (
    <div className={cx("flex items-start gap-2 rounded-lg border p-3 text-sm", tipo === "info" ? "border-brand-100 bg-brand-50 text-brand-800 dark:border-brand-900 dark:bg-brand-950/40 dark:text-brand-200" : "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200")}>
      {tipo === "info" ? <Info className="mt-0.5 h-4 w-4 shrink-0" /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />}
      <div>{children}</div>
    </div>
  );
}

export function Barra({ valore, colore }: { valore: number; colore?: string }) {
  const v = Math.max(0, Math.min(100, valore || 0));
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800" role="progressbar" aria-valuenow={v} aria-valuemin={0} aria-valuemax={100}>
      <div className={cx("h-full rounded-full", colore ?? "bg-brand-500")} style={{ width: `${v}%` }} />
    </div>
  );
}

export function Schede<T extends string>({ voci, attiva, onCambia }: { voci: { valore: T; etichetta: ReactNode; conteggio?: number }[]; attiva: T; onCambia: (v: T) => void }) {
  return (
    <div className="scorri-x -mx-1 mb-4 flex gap-1 overflow-x-auto border-b border-slate-200 px-1 dark:border-slate-800" role="tablist">
      {voci.map((v) => (
        <button
          key={v.valore}
          role="tab"
          aria-selected={attiva === v.valore}
          onClick={() => onCambia(v.valore)}
          className={cx(
            "-mb-px flex min-h-[44px] shrink-0 items-center gap-2 border-b-2 px-3 text-sm font-medium",
            attiva === v.valore ? "border-brand-500 text-brand-600 dark:text-brand-300" : "border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200",
          )}
        >
          {v.etichetta}
          {v.conteggio !== undefined && <span className="rounded-full bg-slate-100 px-1.5 text-xs dark:bg-slate-800">{v.conteggio}</span>}
        </button>
      ))}
    </div>
  );
}

// ---------- finestre ----------
export function Finestra({
  aperta, onChiudi, titolo, children, piedi, larga, schermoIntero,
}: { aperta: boolean; onChiudi: () => void; titolo: ReactNode; children: ReactNode; piedi?: ReactNode; larga?: boolean; schermoIntero?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!aperta) return;
    const tasto = (e: KeyboardEvent) => e.key === "Escape" && onChiudi();
    document.addEventListener("keydown", tasto);
    const prec = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    ref.current?.focus();
    return () => {
      document.removeEventListener("keydown", tasto);
      document.body.style.overflow = prec;
    };
  }, [aperta]);
  if (!aperta) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <div className="absolute inset-0 bg-slate-900/50" onClick={onChiudi} aria-hidden />
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        className={cx(
          "relative flex max-h-[92vh] w-full flex-col rounded-t-2xl bg-white shadow-xl outline-none dark:bg-slate-900 sm:rounded-2xl",
          schermoIntero ? "h-[92vh] sm:max-w-6xl" : larga ? "sm:max-w-3xl" : "sm:max-w-lg",
        )}
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
          <h2 className="min-w-0 truncate text-base font-semibold">{titolo}</h2>
          <PulsanteIcona etichetta="Chiudi" onClick={onChiudi}><X className="h-5 w-5" /></PulsanteIcona>
        </div>
        <div className="flex-1 overflow-y-auto px-4 py-4">{children}</div>
        {piedi && <div className="pb-sicuro flex flex-wrap justify-end gap-2 border-t border-slate-100 px-4 py-3 dark:border-slate-800">{piedi}</div>}
      </div>
    </div>,
    document.body,
  );
}

// ---------- conferme ----------
interface RichiestaConferma { titolo: string; testo?: ReactNode; conferma?: string; pericolo?: boolean; parola?: string }
const CtxConferma = createContext<(r: RichiestaConferma) => Promise<boolean>>(async () => false);

export function ConfermaProvider({ children }: { children: ReactNode }) {
  const [stato, setStato] = useState<(RichiestaConferma & { risolvi: (v: boolean) => void }) | null>(null);
  const [scritto, setScritto] = useState("");
  const chiedi = useCallback((r: RichiestaConferma) => new Promise<boolean>((risolvi) => { setScritto(""); setStato({ ...r, risolvi }); }), []);
  const chiudi = (v: boolean) => {
    stato?.risolvi(v);
    setStato(null);
  };
  return (
    <CtxConferma.Provider value={chiedi}>
      {children}
      <Finestra
        aperta={!!stato}
        onChiudi={() => chiudi(false)}
        titolo={stato?.titolo}
        piedi={
          <>
            <Pulsante variante="secondario" onClick={() => chiudi(false)}>Annulla</Pulsante>
            <Pulsante variante={stato?.pericolo ? "pericolo" : "primario"} disabled={!!stato?.parola && scritto.trim().toUpperCase() !== stato.parola} onClick={() => chiudi(true)}>
              {stato?.conferma ?? "Conferma"}
            </Pulsante>
          </>
        }
      >
        <div className="space-y-3 text-sm text-slate-600 dark:text-slate-300">
          {stato?.testo}
          {stato?.parola && <Input etichetta={`Per confermare scrivi ${stato.parola}`} value={scritto} onChange={(e) => setScritto(e.target.value)} autoFocus />}
        </div>
      </Finestra>
    </CtxConferma.Provider>
  );
}
export const useConferma = () => useContext(CtxConferma);

// ---------- avvisi a comparsa ----------
interface Toast { id: number; testo: string; tipo: "ok" | "errore" | "info" }
const CtxToast = createContext<{ ok: (t: string) => void; errore: (t: unknown) => void; info: (t: string) => void }>(null as any);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [voci, setVoci] = useState<Toast[]>([]);
  const aggiungi = useCallback((testo: string, tipo: Toast["tipo"]) => {
    const id = Date.now() + Math.random();
    setVoci((v) => [...v, { id, testo, tipo }]);
    setTimeout(() => setVoci((v) => v.filter((x) => x.id !== id)), tipo === "ok" ? 3500 : 6000);
  }, []);
  const ctx = {
    ok: (t: string) => aggiungi(t, "ok"),
    info: (t: string) => aggiungi(t, "info"),
    // una modifica messa in coda senza rete non è un errore: è salvata e partirà da sola
    errore: (e: unknown) => aggiungi(typeof e === "string" ? e : (e as any)?.message ?? "Si è verificato un errore.", (e as any)?.inCoda ? "info" : "errore"),
  };
  return (
    <CtxToast.Provider value={ctx}>
      {children}
      {createPortal(
        <div className="pointer-events-none fixed inset-x-0 bottom-20 z-[60] flex flex-col items-center gap-2 px-4 lg:bottom-6" aria-live="polite">
          {voci.map((t) => (
            <div key={t.id} className={cx("pointer-events-auto flex max-w-md items-center gap-2 rounded-lg px-4 py-3 text-sm text-white shadow-lg", t.tipo === "errore" ? "bg-red-600" : t.tipo === "ok" ? "bg-slate-900 dark:bg-slate-700" : "bg-brand-600")}>
              {t.tipo === "ok" ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : t.tipo === "errore" ? <AlertTriangle className="h-4 w-4 shrink-0" /> : <Info className="h-4 w-4 shrink-0" />}
              {t.testo}
            </div>
          ))}
        </div>,
        document.body,
      )}
    </CtxToast.Provider>
  );
}
export const useToast = () => useContext(CtxToast);

// ---------- menu a tendina ----------
export function Menu({ pulsante, children, allineaDestra = true }: { pulsante: (apri: () => void) => ReactNode; children: (chiudi: () => void) => ReactNode; allineaDestra?: boolean }) {
  const [aperto, setAperto] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!aperto) return;
    const f = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setAperto(false);
    document.addEventListener("mousedown", f);
    return () => document.removeEventListener("mousedown", f);
  }, [aperto]);
  return (
    <div className="relative" ref={ref}>
      {pulsante(() => setAperto((a) => !a))}
      {aperto && (
        <div className={cx("absolute z-40 mt-1 min-w-[200px] overflow-hidden rounded-lg border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900", allineaDestra ? "right-0" : "left-0")} role="menu">
          {children(() => setAperto(false))}
        </div>
      )}
    </div>
  );
}
export function VoceMenu({ onClick, children, pericolo, icona }: { onClick: () => void; children: ReactNode; pericolo?: boolean; icona?: ReactNode }) {
  return (
    <button role="menuitem" onClick={onClick} className={cx("flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-800", pericolo && "text-red-600")}>
      {icona}
      {children}
    </button>
  );
}

/** Ritarda un valore (per la ricerca mentre si scrive). */
export function useRitardato<T>(valore: T, ms = 300): T {
  const [v, setV] = useState(valore);
  useEffect(() => {
    const t = setTimeout(() => setV(valore), ms);
    return () => clearTimeout(t);
  }, [valore, ms]);
  return v;
}
