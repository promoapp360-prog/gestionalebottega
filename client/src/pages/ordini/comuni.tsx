// Componenti condivisi dalle pagine di ordini, materiali, cataloghi e magazzino.
import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ImageOff, Plus, Search } from "lucide-react";
import { api, qs } from "@/lib/api";
import { SceltaRisorsa } from "@/components/Campi";
import { Caricamento, Errore, Etichetta, Finestra, Pulsante, Scelta, Vuoto, cx, useRitardato } from "@/components/ui";
import { GRUPPI_MATERIALI, STATI_MAGAZZINO, STATI_ORDINE, etichetta } from "@shared/costanti";
import * as F from "@shared/formati";

export interface Articolo {
  id: number; catalogoId: number; gruppo: string | null; codice: string | null; descrizione: string; um: string | null;
  prezzo: number | null; immagine: string | null; catalogo: string; fornitoreId: number | null; fornitore: string | null; foto: string | null;
}

export const COLORI_ORDINE: Record<string, string> = { bozza: "grigio", inviato: "blu", consegnato: "verde" };
export function StatoOrdine({ stato }: { stato: string }) {
  return <Etichetta colore={COLORI_ORDINE[stato] ?? "grigio"}>{etichetta(STATI_ORDINE, stato)}</Etichetta>;
}

export const COLORI_MAGAZZINO: Record<string, { etichetta: string; punto: string }> = {
  attesa: { etichetta: "giallo", punto: "bg-amber-400" },
  ricevuti: { etichetta: "viola", punto: "bg-violet-500" },
  magazzino: { etichetta: "blu", punto: "bg-brand-500" },
  in_consegna: { etichetta: "rosso", punto: "bg-orange-500" },
  consegnati: { etichetta: "verde", punto: "bg-emerald-500" },
};
export function StatoMagazzino({ stato }: { stato: string }) {
  return <Etichetta colore={COLORI_MAGAZZINO[stato]?.etichetta ?? "grigio"}>{etichetta(STATI_MAGAZZINO, stato)}</Etichetta>;
}

/** Quantità senza zeri inutili: 2 · 22,5 · 1,25 */
export const qta = (v: number | null | undefined) => F.numero(v ?? 0, 3) || "0";

/** Scelta del cantiere (eventualmente solo quelli del cliente indicato). */
export function SceltaCantiere({ valore, onCambia, clienteId, etichetta = "Cantiere", titoloIniziale, disabled }: {
  valore: number | null | undefined; onCambia: (id: number | null, riga?: any) => void; clienteId?: number | null; etichetta?: string; titoloIniziale?: string; disabled?: boolean;
}) {
  return (
    <SceltaRisorsa risorsa="magazzino/cantieri" etichetta={etichetta} valore={valore} onCambia={onCambia} titoloIniziale={titoloIniziale}
      filtri={clienteId ? { f_clienteId: clienteId } : undefined} disabled={disabled} segnaposto="Cerca per nome, indirizzo o cliente…" />
  );
}

/** Miniatura della foto di un articolo (o segnaposto). */
export function Foto({ src, alt, grande }: { src: string | null | undefined; alt: string; grande?: boolean }) {
  const [errore, setErrore] = useState(false);
  const dim = grande ? "h-24 w-24" : "h-14 w-14";
  if (!src || errore) {
    return <div className={cx(dim, "flex shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-400 dark:bg-slate-800")} aria-hidden><ImageOff className="h-5 w-5" /></div>;
  }
  return (
    <a href={src} target="_blank" rel="noopener noreferrer" className="shrink-0" onClick={(e) => e.stopPropagation()}>
      <img src={src} alt={alt} loading="lazy" onError={() => setErrore(true)} className={cx(dim, "rounded-lg border border-slate-200 object-cover dark:border-slate-700")} />
    </a>
  );
}

/** Finestra di ricerca negli articoli dei cataloghi, con foto. */
export function CercaArticoli({ aperta, onChiudi, onScegli, gruppo: gruppoIniziale, fornitoreId: fornitoreIniziale, titolo = "Scegli dal catalogo", testoPulsante = "Aggiungi" }: {
  aperta: boolean; onChiudi: () => void; onScegli: (a: Articolo) => Promise<unknown> | void; gruppo?: string; fornitoreId?: number | null; titolo?: string; testoPulsante?: string;
}) {
  const [testo, setTesto] = useState("");
  const q = useRitardato(testo);
  const [gruppo, setGruppo] = useState(gruppoIniziale ?? "");
  const [fornitore, setFornitore] = useState<number | null>(fornitoreIniziale ?? null);
  const [catalogo, setCatalogo] = useState<number | null>(null);
  const [pagina, setPagina] = useState(1);
  const [inCorso, setInCorso] = useState<number | null>(null);
  const [aggiunti, setAggiunti] = useState<number[]>([]);
  const parametri = { q, gruppo, fornitoreId: fornitore, catalogoId: catalogo, pagina, perPagina: 30 };
  const r = useQuery<{ righe: Articolo[]; totale: number }>({
    queryKey: ["magazzino-articoli", parametri],
    queryFn: () => api.get(`/api/magazzino/articoli${qs(parametri)}`),
    enabled: aperta,
  });
  const scegli = async (a: Articolo) => {
    setInCorso(a.id);
    try {
      await onScegli(a);
      setAggiunti((x) => [...x, a.id]);
    } finally {
      setInCorso(null);
    }
  };
  const pagine = r.data ? Math.max(1, Math.ceil(r.data.totale / 30)) : 1;
  return (
    <Finestra aperta={aperta} onChiudi={() => { setAggiunti([]); onChiudi(); }} titolo={titolo} schermoIntero
      piedi={<Pulsante onClick={() => { setAggiunti([]); onChiudi(); }}>Fatto{aggiunti.length ? ` (${aggiunti.length} aggiunti)` : ""}</Pulsante>}>
      <div className="space-y-3">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative sm:col-span-2 lg:col-span-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input className="campo pl-9" placeholder="Cerca per codice o descrizione…" value={testo} autoFocus onChange={(e) => { setTesto(e.target.value); setPagina(1); }} aria-label="Cerca articoli" />
          </div>
          <Scelta aria-label="Gruppo" vuota="Tutti i gruppi" opzioni={GRUPPI_MATERIALI} value={gruppo} onChange={(e) => { setGruppo(e.target.value); setPagina(1); }} />
          <SceltaRisorsa risorsa="fornitori" valore={fornitore} onCambia={(id) => { setFornitore(id); setPagina(1); }} segnaposto="Tutti i fornitori" />
          <SceltaRisorsa risorsa="cataloghi" valore={catalogo} onCambia={(id) => { setCatalogo(id); setPagina(1); }} segnaposto="Tutti i cataloghi" filtri={fornitore ? { f_fornitoreId: fornitore } : undefined} />
        </div>
        {r.isLoading && <Caricamento />}
        {r.error && <Errore errore={r.error} />}
        {r.data?.righe.length === 0 && (
          <Vuoto titolo="Nessun articolo trovato" testo="Cambia la ricerca o i filtri. Gli articoli si caricano nei cataloghi, anche importandoli da Excel o CSV." />
        )}
        <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {r.data?.righe.map((a) => (
            <li key={a.id} className="flex gap-3 rounded-xl border border-slate-200 p-2 dark:border-slate-800">
              <Foto src={a.foto} alt={a.descrizione} grande />
              <div className="flex min-w-0 flex-1 flex-col">
                <p className="line-clamp-2 text-sm font-medium">{a.descrizione}</p>
                <p className="truncate text-xs text-slate-500">{[a.codice, a.catalogo, a.fornitore].filter(Boolean).join(" · ")}</p>
                <div className="mt-auto flex items-center justify-between gap-2 pt-1">
                  <span className="text-sm tabular-nums">{a.prezzo !== null ? `${F.euro(a.prezzo)}${a.um ? ` / ${a.um}` : ""}` : ""}</span>
                  <Pulsante piccolo variante={aggiunti.includes(a.id) ? "successo" : "secondario"} icona={<Plus className="h-4 w-4" />} attesa={inCorso === a.id} onClick={() => scegli(a)}>
                    {aggiunti.includes(a.id) ? "Ancora" : testoPulsante}
                  </Pulsante>
                </div>
              </div>
            </li>
          ))}
        </ul>
        {pagine > 1 && (
          <div className="flex items-center justify-center gap-2 text-sm">
            <Pulsante piccolo variante="secondario" disabled={pagina <= 1} onClick={() => setPagina(pagina - 1)}>Precedenti</Pulsante>
            <span>Pagina {pagina} di {pagine}</span>
            <Pulsante piccolo variante="secondario" disabled={pagina >= pagine} onClick={() => setPagina(pagina + 1)}>Successivi</Pulsante>
          </div>
        )}
      </div>
    </Finestra>
  );
}

export interface Movimento {
  id: number; rigaId: number; da: string | null; a: string; nota: string | null; il: string; utente: string | null;
  descrizione: string; quantita: number; um: string | null; ordineId: number; numero: string | null; cantiere: string | null; fornitore: string | null;
}

/** Storico dei movimenti di magazzino (di una riga, di un ordine o generale). */
export function StoricoMovimenti({ filtri, conRiga = true, perPagina = 30 }: { filtri: Record<string, unknown>; conRiga?: boolean; perPagina?: number }) {
  const [pagina, setPagina] = useState(1);
  const p = { ...filtri, pagina, perPagina };
  const r = useQuery<{ righe: Movimento[]; totale: number }>({ queryKey: ["magazzino-movimenti", p], queryFn: () => api.get(`/api/magazzino/movimenti${qs(p)}`) });
  if (r.isLoading) return <Caricamento />;
  if (r.error) return <Errore errore={r.error} />;
  if (!r.data?.righe.length) return <p className="py-6 text-center text-sm text-slate-500">Nessun movimento registrato.</p>;
  const pagine = Math.max(1, Math.ceil(r.data.totale / perPagina));
  return (
    <div>
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {r.data.righe.map((m) => (
          <li key={m.id} className="py-2.5">
            <div className="flex flex-wrap items-center gap-1.5 text-sm">
              {m.da ? <StatoMagazzino stato={m.da} /> : <Etichetta>Nuovo</Etichetta>}
              <span className="text-slate-400">→</span>
              <StatoMagazzino stato={m.a} />
            </div>
            {conRiga && (
              <p className="mt-1 text-sm">
                <span className="font-medium">{m.descrizione}</span> <span className="text-slate-500">· {qta(m.quantita)} {m.um ?? ""} · ordine {m.numero}{m.fornitore ? ` · ${m.fornitore}` : ""}{m.cantiere ? ` · ${m.cantiere}` : ""}</span>
              </p>
            )}
            {m.nota && <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-300">“{m.nota}”</p>}
            <p className="mt-0.5 text-xs text-slate-500">{F.dataOra(m.il)}{m.utente ? ` · ${m.utente}` : ""}</p>
          </li>
        ))}
      </ul>
      {pagine > 1 && (
        <div className="mt-2 flex items-center justify-center gap-2 text-sm">
          <Pulsante piccolo variante="secondario" disabled={pagina <= 1} onClick={() => setPagina(pagina - 1)}>Più recenti</Pulsante>
          <span>{pagina} / {pagine}</span>
          <Pulsante piccolo variante="secondario" disabled={pagina >= pagine} onClick={() => setPagina(pagina + 1)}>Meno recenti</Pulsante>
        </div>
      )}
    </div>
  );
}

/** Riga etichetta/valore per i riepiloghi. */
export function Voce({ etichetta: e, children, forte }: { etichetta: string; children: ReactNode; forte?: boolean }) {
  return (
    <div className={cx("flex items-center justify-between gap-3 py-1 text-sm", forte && "text-base font-semibold")}>
      <span className="text-slate-500 dark:text-slate-400">{e}</span>
      <span className="tabular-nums">{children}</span>
    </div>
  );
}

/** Paginazione semplice. */
export function Paginazione({ pagina, totale, perPagina, onCambia }: { pagina: number; totale: number; perPagina: number; onCambia: (p: number) => void }) {
  const pagine = Math.max(1, Math.ceil(totale / perPagina));
  if (pagine <= 1) return null;
  return (
    <div className="mt-3 flex items-center justify-center gap-2 text-sm">
      <Pulsante variante="secondario" piccolo disabled={pagina <= 1} onClick={() => onCambia(pagina - 1)}>Indietro</Pulsante>
      <span>Pagina {pagina} di {pagine}</span>
      <Pulsante variante="secondario" piccolo disabled={pagina >= pagine} onClick={() => onCambia(pagina + 1)}>Avanti</Pulsante>
    </div>
  );
}
