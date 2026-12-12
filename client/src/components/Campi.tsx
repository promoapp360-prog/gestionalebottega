// Campi dei moduli costruiti dalle definizioni condivise (shared/risorse.ts).
import { useEffect, useId, useRef, useState, type InputHTMLAttributes } from "react";
import { useQuery } from "@tanstack/react-query";
import { X, Search } from "lucide-react";
import { api, qs } from "@/lib/api";
import { useSessione } from "@/lib/sessione";
import { RISORSE, type Campo as DefCampo } from "@shared/risorse";
import { num } from "@shared/calcoli";
import { numero as fmtNumero } from "@shared/formati";
import { Campo, Interruttore, Scelta, cx, useRitardato } from "./ui";

// ---------- numeri all'italiana ----------
export function InputNumero({
  valore, onCambia, decimali = 2, suffisso, className, ...p
}: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & { valore: number | null | undefined; onCambia: (v: number | null) => void; decimali?: number; suffisso?: string }) {
  const [testo, setTesto] = useState(valore === null || valore === undefined ? "" : fmtNumero(valore, decimali).replace(/\./g, ""));
  const fuoco = useRef(false);
  useEffect(() => {
    if (!fuoco.current) setTesto(valore === null || valore === undefined ? "" : fmtNumero(valore, decimali).replace(/\./g, ""));
  }, [valore, decimali]);
  return (
    <div className="relative">
      <input
        {...p}
        type="text"
        inputMode="decimal"
        className={cx("campo text-right tabular-nums", suffisso && "pr-9", className)}
        value={testo}
        onFocus={(e) => { fuoco.current = true; p.onFocus?.(e); }}
        onChange={(e) => {
          const t = e.target.value.replace(/[^\d,.\-]/g, "");
          setTesto(t);
          onCambia(num(t));
        }}
        onBlur={(e) => {
          fuoco.current = false;
          const v = num(testo);
          setTesto(v === null ? "" : fmtNumero(v, decimali).replace(/\./g, ""));
          p.onBlur?.(e);
        }}
      />
      {suffisso && <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-slate-400">{suffisso}</span>}
    </div>
  );
}

// ---------- elenchi modificabili ----------
export type VoceElenco = { id: number; valore: string; etichetta: string; extra: any };
export function useElenchi() {
  return useQuery<Record<string, VoceElenco[]>>({ queryKey: ["elenchi", "tutti"], queryFn: () => api.get("/api/elenchi-tutti"), staleTime: 300_000 });
}

// ---------- titoli delle risorse collegate ----------
export function titoloRiga(risorsa: string, r: any): string {
  if (!r) return "";
  if (r.titolo && typeof r.titolo === "string" && !RISORSE[risorsa]) return r.titolo;
  if (RISORSE[risorsa]) return RISORSE[risorsa].titolo(r);
  if (risorsa === "cantieri") return r.nome || r.indirizzo || `Cantiere ${r.id}`;
  return r.nome ?? r.titolo ?? `#${r.id}`;
}

/** Scelta di un elemento di un'altra risorsa, con ricerca. */
export function SceltaRisorsa({
  risorsa, valore, onCambia, etichetta, titoloIniziale, obbligatorio, filtri, disabled, segnaposto,
}: {
  risorsa: string; valore: number | null | undefined; onCambia: (id: number | null, riga?: any) => void; etichetta?: string;
  titoloIniziale?: string; obbligatorio?: boolean; filtri?: Record<string, unknown>; disabled?: boolean; segnaposto?: string;
}) {
  const id = useId();
  const [aperto, setAperto] = useState(false);
  const [testo, setTesto] = useState("");
  const [titolo, setTitolo] = useState(titoloIniziale ?? "");
  const q = useRitardato(testo, 250);
  const contenitore = useRef<HTMLDivElement>(null);
  const r = useQuery<{ righe: any[] }>({
    queryKey: [risorsa, "scelta", q, filtri],
    queryFn: () => api.get(`/api/${risorsa}${qs({ q, perPagina: 20, ...filtri })}`),
    enabled: aperto,
  });
  // titolo dell'elemento scelto se non noto
  const dettaglio = useQuery({
    queryKey: [risorsa, "titolo", valore],
    queryFn: () => api.get(`/api/${risorsa}/${valore}`),
    enabled: !!valore && !titolo,
  });
  useEffect(() => {
    if (dettaglio.data) setTitolo(titoloRiga(risorsa, dettaglio.data));
  }, [dettaglio.data]);
  useEffect(() => {
    if (!valore) setTitolo("");
  }, [valore]);
  useEffect(() => {
    if (titoloIniziale) setTitolo(titoloIniziale);
  }, [titoloIniziale]);
  useEffect(() => {
    if (!aperto) return;
    const f = (e: MouseEvent) => !contenitore.current?.contains(e.target as Node) && setAperto(false);
    document.addEventListener("mousedown", f);
    return () => document.removeEventListener("mousedown", f);
  }, [aperto]);

  return (
    <Campo etichetta={etichetta ? `${etichetta}${obbligatorio ? " *" : ""}` : undefined} id={id}>
      <div className="relative" ref={contenitore}>
        {valore && !aperto ? (
          <div className="campo flex items-center justify-between gap-2">
            <button type="button" className="min-w-0 flex-1 truncate text-left" onClick={() => !disabled && setAperto(true)} id={id}>
              {titolo || "…"}
            </button>
            {!disabled && (
              <button type="button" aria-label="Togli" className="text-slate-400 hover:text-slate-700" onClick={() => { onCambia(null); setTitolo(""); }}>
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        ) : (
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              id={id}
              className="campo pl-9"
              placeholder={segnaposto ?? "Cerca…"}
              value={testo}
              disabled={disabled}
              onFocus={() => setAperto(true)}
              onChange={(e) => { setTesto(e.target.value); setAperto(true); }}
              autoComplete="off"
            />
          </div>
        )}
        {aperto && (
          <div className="absolute z-40 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-900">
            {valore ? (
              <div className="border-b border-slate-100 p-2 dark:border-slate-800">
                <input className="campo" autoFocus placeholder="Cerca…" value={testo} onChange={(e) => setTesto(e.target.value)} />
              </div>
            ) : null}
            {r.isLoading && <div className="p-3 text-sm text-slate-500">Ricerca…</div>}
            {r.data?.righe.length === 0 && <div className="p-3 text-sm text-slate-500">Nessun risultato</div>}
            {r.data?.righe.map((x) => (
              <button
                type="button"
                key={x.id}
                className="block w-full px-3 py-2.5 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-800"
                onClick={() => {
                  const t = titoloRiga(risorsa, x);
                  setTitolo(t);
                  setTesto("");
                  setAperto(false);
                  onCambia(x.id, x);
                }}
              >
                {titoloRiga(risorsa, x)}
              </button>
            ))}
          </div>
        )}
      </div>
    </Campo>
  );
}

// ---------- campo generico da definizione ----------
export function CampoDef({
  def, valore, onCambia, relazioni,
}: { def: DefCampo; valore: any; onCambia: (v: any) => void; relazioni?: Record<string, Record<number, string>> }) {
  const id = useId();
  const elenchi = useElenchi();
  const et = `${def.etichetta}${def.obbligatorio ? " *" : ""}`;
  switch (def.tipo) {
    case "testoLungo":
      return (
        <Campo etichetta={et} aiuto={def.aiuto} id={id}>
          <textarea id={id} rows={3} className="campo" value={valore ?? ""} onChange={(e) => onCambia(e.target.value)} />
        </Campo>
      );
    case "numero": case "euro": case "perc": case "intero":
      return (
        <Campo etichetta={et} aiuto={def.aiuto} id={id}>
          <InputNumero id={id} valore={valore} onCambia={onCambia} decimali={def.tipo === "intero" ? 0 : def.tipo === "numero" ? 3 : 2} suffisso={def.tipo === "euro" ? "€" : def.tipo === "perc" ? "%" : undefined} />
        </Campo>
      );
    case "data":
      return (
        <Campo etichetta={et} aiuto={def.aiuto} id={id}>
          <input id={id} type="date" className="campo" value={valore ?? ""} onChange={(e) => onCambia(e.target.value || null)} />
        </Campo>
      );
    case "mese":
      return (
        <Campo etichetta={et} aiuto={def.aiuto} id={id}>
          <input id={id} type="month" className="campo" value={valore ?? ""} onChange={(e) => onCambia(e.target.value || null)} />
        </Campo>
      );
    case "dataOra": {
      const locale = valore ? toLocalInput(valore) : "";
      return (
        <Campo etichetta={et} aiuto={def.aiuto} id={id}>
          <input id={id} type="datetime-local" className="campo" value={locale} onChange={(e) => onCambia(e.target.value ? new Date(e.target.value).toISOString() : null)} />
        </Campo>
      );
    }
    case "siNo":
      return <Interruttore etichetta={def.etichetta} checked={!!valore} onChange={onCambia} aiuto={def.aiuto} />;
    case "scelta":
      return <Scelta etichetta={et} aiuto={def.aiuto} opzioni={def.opzioni ?? []} value={valore ?? ""} onChange={(e) => onCambia(e.target.value || null)} />;
    case "elenco": {
      const voci = elenchi.data?.[def.elenco!] ?? [];
      const opzioni = voci.map((v) => ({ valore: v.etichetta, etichetta: v.etichetta }));
      if (valore && !opzioni.some((o) => o.valore === valore)) opzioni.push({ valore, etichetta: valore });
      return <Scelta etichetta={et} aiuto={def.aiuto} opzioni={opzioni} value={valore ?? ""} onChange={(e) => onCambia(e.target.value || null)} />;
    }
    case "relazione":
      return <SceltaRisorsa risorsa={def.relazione!} etichetta={def.etichetta} obbligatorio={def.obbligatorio} valore={valore} onCambia={onCambia} titoloIniziale={valore ? relazioni?.[def.chiave]?.[valore] : undefined} />;
    default:
      return (
        <Campo etichetta={et} aiuto={def.aiuto} id={id}>
          <input
            id={id}
            className="campo"
            type={def.tipo === "email" ? "email" : def.tipo === "telefono" ? "tel" : def.tipo === "link" ? "url" : "text"}
            inputMode={def.tipo === "telefono" ? "tel" : def.tipo === "email" ? "email" : undefined}
            value={valore ?? ""}
            onChange={(e) => onCambia(e.target.value)}
          />
        </Campo>
      );
  }
}

export function toLocalInput(v: string | Date): string {
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Modulo completo da una risorsa: mostra i campi visibili per il ruolo. */
export function ModuloRisorsa({
  nome, valori, onCambia, relazioni, escludi = [], soloCampi,
}: { nome: string; valori: Record<string, any>; onCambia: (v: Record<string, any>) => void; relazioni?: Record<string, Record<number, string>>; escludi?: string[]; soloCampi?: string[] }) {
  const { puo } = useSessione();
  const def = RISORSE[nome];
  const campi = def.campi.filter((c) => !c.nascosto && !escludi.includes(c.chiave) && (!soloCampi || soloCampi.includes(c.chiave)) && (!c.interno || puo(c.interno)));
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      {campi.map((c) => (
        <div key={c.chiave} className={cx((c.intera || c.tipo === "testoLungo") && "sm:col-span-2", c.tipo === "siNo" && "sm:col-span-2")}>
          <CampoDef def={c} valore={valori[c.chiave]} relazioni={relazioni} onCambia={(v) => onCambia({ ...valori, [c.chiave]: v })} />
        </div>
      ))}
    </div>
  );
}

export function valoriPredefiniti(nome: string, extra: Record<string, any> = {}) {
  const v: Record<string, any> = {};
  for (const c of RISORSE[nome].campi) if (c.predefinito !== undefined) v[c.chiave] = c.predefinito;
  return { ...v, ...extra };
}
