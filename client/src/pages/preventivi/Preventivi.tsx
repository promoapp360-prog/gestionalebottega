// Preventivi: lavagna a colonne con trascinamento (o elenco paginato), ricerca, nuovo preventivo, duplica.
import { useMemo, useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { Copy, FileText, LayoutGrid, List, Plus, Search, ChevronLeft, ChevronRight, Lock } from "lucide-react";
import { api, qs } from "@/lib/api";
import { useSessione } from "@/lib/sessione";
import { useParametro } from "@/lib/url";
import { Kanban, type ColonnaKanban } from "@/components/Kanban";
import { SceltaRisorsa } from "@/components/Campi";
import { Caricamento, Errore, Etichetta, Finestra, Input, Intestazione, Pulsante, PulsanteIcona, Scelta, Schede, Vuoto, cx, useRitardato, useToast } from "@/components/ui";
import { COLONNE_PREVENTIVI, STATI_PREVENTIVO } from "@shared/costanti";
import { data, euro } from "@shared/formati";
import { COLORE_ETICHETTA_STATO, COLORI_STATO, nomeStato } from "./tipi";

interface Riga {
  id: number; numero: string; oggetto: string | null; stato: string; ordine: number; data: string | null; revisione: number; definitivo: boolean;
  cantiereId: number | null; clienteId: number; cliente: string; telefono: string | null; email: string | null; imponibile: number; totale: number;
}

const COLONNE: ColonnaKanban[] = [...COLONNE_PREVENTIVI, "accettato", "rifiutato"].map((id) => ({ id, titolo: nomeStato(id), colore: COLORI_STATO[id] }));

function SchedaPreventivo({ r, onDuplica }: { r: Riga; onDuplica?: (r: Riga) => void }) {
  return (
    <div className="flex items-start gap-1">
      <Link href={`/preventivi/${r.id}`} className="block min-w-0 flex-1 pr-6 md:pr-0">
        <p className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
          <span className="font-semibold text-slate-700 dark:text-slate-200">{r.numero}</span>
          {r.revisione > 1 && <span>rev. {r.revisione}</span>}
          {r.definitivo && <Lock className="h-3 w-3" aria-label="Definitivo" />}
          {r.data && <span>· {data(r.data)}</span>}
        </p>
        <p className="truncate text-sm font-semibold">{r.cliente || "Cliente"}</p>
        {r.oggetto && <p className="line-clamp-2 text-xs text-slate-600 dark:text-slate-400">{r.oggetto}</p>}
        <p className="mt-1 text-sm font-medium tabular-nums">{euro(r.totale)}</p>
      </Link>
      {onDuplica && (
        <PulsanteIcona etichetta="Duplica" className="hidden h-8 w-8 md:inline-flex" onClick={() => onDuplica(r)}>
          <Copy className="h-4 w-4" />
        </PulsanteIcona>
      )}
    </div>
  );
}

/** Lavagna di sola lettura (chi non può modificare non trascina). */
function LavagnaLettura({ righe }: { righe: Riga[] }) {
  return (
    <div className="scorri-x -mx-3 flex snap-x gap-3 overflow-x-auto px-3 pb-4 sm:mx-0 sm:px-0">
      {COLONNE.map((c) => {
        const el = righe.filter((r) => r.stato === c.id);
        return (
          <div key={c.id} className="flex w-[85vw] max-w-[320px] shrink-0 snap-start flex-col rounded-xl bg-slate-100 sm:w-72 dark:bg-slate-900/60">
            <div className="flex items-center justify-between px-3 py-2">
              <p className="flex items-center gap-2 text-sm font-semibold"><span className={cx("h-2.5 w-2.5 rounded-full", c.colore)} />{c.titolo}</p>
              <span className="rounded-full bg-white px-2 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">{el.length}</span>
            </div>
            <div className="flex min-h-[80px] flex-col gap-2 px-2 pb-2">
              {el.map((r) => <div key={r.id} className="rounded-lg border border-slate-200 bg-white p-2 shadow-sm dark:border-slate-700 dark:bg-slate-900"><SchedaPreventivo r={r} /></div>)}
              {!el.length && <p className="py-6 text-center text-xs text-slate-400">Nessun preventivo</p>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Elenco({ q, scrivi, onDuplica }: { q: string; scrivi: boolean; onDuplica: (r: Riga) => void }) {
  const [pagina, setPagina] = useState(1);
  const [stato, setStato] = useParametro("stato", "");
  const r = useQuery<{ righe: Riga[]; totale: number; perPagina: number }>({
    queryKey: ["preventivi", "elenco", q, stato, pagina],
    queryFn: () => api.get(`/api/preventivi${qs({ q, stato, pagina, perPagina: 25 })}`),
    placeholderData: keepPreviousData,
  });
  const pagine = r.data ? Math.max(1, Math.ceil(r.data.totale / r.data.perPagina)) : 1;
  return (
    <div className="space-y-3">
      <div className="max-w-xs">
        <Scelta etichetta="Stato" vuota="Tutti gli stati" opzioni={STATI_PREVENTIVO} value={stato} onChange={(e) => { setStato(e.target.value); setPagina(1); }} />
      </div>
      {r.isLoading ? <Caricamento /> : r.error ? <Errore errore={r.error} /> : !r.data?.righe.length ? (
        <Vuoto titolo="Nessun preventivo trovato" testo={q || stato ? "Prova a cambiare la ricerca o lo stato." : "Crea il primo preventivo con il pulsante in alto."} />
      ) : (
        <>
          {/* telefono: schede */}
          <div className="space-y-2 md:hidden">
            {r.data.righe.map((x) => (
              <div key={x.id} className="scheda p-3">
                <SchedaPreventivo r={x} />
                <div className="mt-2 flex items-center justify-between">
                  <Etichetta colore={COLORE_ETICHETTA_STATO[x.stato]}>{nomeStato(x.stato)}</Etichetta>
                  {scrivi && <Pulsante piccolo variante="fantasma" icona={<Copy className="h-4 w-4" />} onClick={() => onDuplica(x)}>Duplica</Pulsante>}
                </div>
              </div>
            ))}
          </div>
          {/* computer: tabella */}
          <div className="scheda hidden overflow-x-auto md:block">
            <table className="tabella w-full">
              <thead>
                <tr><th>Numero</th><th>Data</th><th>Cliente</th><th>Oggetto</th><th>Stato</th><th className="num">Totale</th><th /></tr>
              </thead>
              <tbody>
                {r.data.righe.map((x) => (
                  <tr key={x.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="whitespace-nowrap font-medium"><Link href={`/preventivi/${x.id}`} className="text-brand-600 hover:underline dark:text-brand-300">{x.numero}</Link>{x.revisione > 1 && <span className="ml-1 text-xs text-slate-500">rev. {x.revisione}</span>}</td>
                    <td className="whitespace-nowrap">{data(x.data)}</td>
                    <td>
                      <div>{x.cliente}</div>
                      <div className="text-xs text-slate-500">{[x.telefono, x.email].filter(Boolean).join(" · ")}</div>
                    </td>
                    <td className="max-w-xs truncate">{x.oggetto}</td>
                    <td><Etichetta colore={COLORE_ETICHETTA_STATO[x.stato]}>{nomeStato(x.stato)}</Etichetta></td>
                    <td className="num whitespace-nowrap">{euro(x.totale)}</td>
                    <td className="w-10">{scrivi && <PulsanteIcona etichetta="Duplica" onClick={() => onDuplica(x)}><Copy className="h-4 w-4" /></PulsanteIcona>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="text-slate-500">{r.data.totale} preventivi</span>
            <div className="flex items-center gap-1">
              <PulsanteIcona etichetta="Pagina precedente" disabled={pagina <= 1} onClick={() => setPagina(pagina - 1)}><ChevronLeft className="h-5 w-5" /></PulsanteIcona>
              <span>Pagina {pagina} di {pagine}</span>
              <PulsanteIcona etichetta="Pagina successiva" disabled={pagina >= pagine} onClick={() => setPagina(pagina + 1)}><ChevronRight className="h-5 w-5" /></PulsanteIcona>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function FinestraNuovo({ aperta, onChiudi }: { aperta: boolean; onChiudi: () => void }) {
  const [, vai] = useLocation();
  const toast = useToast();
  const [clienteId, setClienteId] = useState<number | null>(null);
  const [oggetto, setOggetto] = useState("");
  const [attesa, setAttesa] = useState(false);
  const crea = async () => {
    if (!clienteId) return toast.errore("Scegli il cliente");
    setAttesa(true);
    try {
      const r = await api.post<{ id: number }>("/api/preventivi", { clienteId, oggetto });
      toast.ok("Preventivo creato");
      vai(`/preventivi/${r.id}`);
    } catch (e) {
      toast.errore(e);
    } finally {
      setAttesa(false);
    }
  };
  return (
    <Finestra aperta={aperta} onChiudi={onChiudi} titolo="Nuovo preventivo"
      piedi={<><Pulsante variante="secondario" onClick={onChiudi}>Annulla</Pulsante><Pulsante onClick={crea} attesa={attesa} disabled={!clienteId}>Crea preventivo</Pulsante></>}>
      <div className="space-y-3">
        <SceltaRisorsa risorsa="clienti" etichetta="Cliente" obbligatorio valore={clienteId} onCambia={(id) => setClienteId(id)} segnaposto="Cerca per nome, telefono, email…" />
        <p className="text-xs text-slate-500">Se il cliente non c'è ancora, crealo prima nella sezione Clienti.</p>
        <Input etichetta="Oggetto (facoltativo)" value={oggetto} onChange={(e) => setOggetto(e.target.value)} placeholder="Es. Ristrutturazione bagno" />
        <p className="text-sm text-slate-600 dark:text-slate-400">Il preventivo nasce vuoto, con una sezione "Lavorazioni". Lo trovi nella colonna "Da fare".</p>
      </div>
    </Finestra>
  );
}

export default function Preventivi() {
  const { puo } = useSessione();
  const scrivi = puo("preventiviScrivi");
  const qc = useQueryClient();
  const toast = useToast();
  const [, vai] = useLocation();
  const [vista, setVista] = useParametro("vista", "lavagna");
  const [cerca, setCerca] = useState("");
  const q = useRitardato(cerca.trim(), 300);
  const [nuovo, setNuovo] = useState(false);

  const lavagna = useQuery<{ righe: Riga[] }>({
    queryKey: ["preventivi", "lavagna", q],
    queryFn: () => api.get(`/api/preventivi/lavagna${qs({ q })}`),
    enabled: vista === "lavagna",
    placeholderData: keepPreviousData,
  });

  const elementi = useMemo(() => (lavagna.data?.righe ?? []).map((r) => ({ ...r, colonna: r.stato })), [lavagna.data]);

  const sposta = async (id: number, stato: string, ordine: number[]) => {
    try {
      await api.post(`/api/preventivi/${id}/stato`, { stato, ordine });
      if (stato === "accettato") toast.ok("Preventivo accettato: dalla sua pagina puoi creare il cantiere");
    } catch (e) {
      toast.errore(e);
    } finally {
      qc.invalidateQueries({ queryKey: ["preventivi"] });
    }
  };

  const duplicaRiga = async (r: Riga) => {
    try {
      const n = await api.post<{ id: number; numero: string }>(`/api/preventivi/${r.id}/duplica`);
      toast.ok(`Creato ${n.numero}, copia di ${r.numero}`);
      qc.invalidateQueries({ queryKey: ["preventivi"] });
      vai(`/preventivi/${n.id}`);
    } catch (e) {
      toast.errore(e);
    }
  };

  let contenuto: ReactNode;
  if (vista === "elenco") contenuto = <Elenco q={q} scrivi={scrivi} onDuplica={duplicaRiga} />;
  else if (lavagna.isLoading) contenuto = <Caricamento />;
  else if (lavagna.error) contenuto = <Errore errore={lavagna.error} />;
  else if (!lavagna.data?.righe.length) {
    contenuto = q ? <Vuoto titolo="Nessun preventivo trovato" testo="Nessun preventivo corrisponde alla ricerca: controlla nome, telefono o email." /> : (
      <Vuoto icona={<FileText className="h-6 w-6" />} titolo="Ancora nessun preventivo"
        testo="I preventivi nascono dalla scheda sopralluogo confermata oppure si creano qui, vuoti, scegliendo il cliente."
        azione={scrivi ? <Pulsante icona={<Plus className="h-4 w-4" />} onClick={() => setNuovo(true)}>Nuovo preventivo</Pulsante> : undefined} />
    );
  } else if (scrivi) {
    contenuto = (
      <Kanban colonne={COLONNE} elementi={elementi}
        scheda={(r) => <SchedaPreventivo r={r} onDuplica={duplicaRiga} />} onSposta={sposta} />
    );
  } else contenuto = <LavagnaLettura righe={lavagna.data.righe} />;

  return (
    <div>
      <Intestazione titolo="Preventivi" sottotitolo={vista === "lavagna" && scrivi ? "Trascina le schede per cambiare stato." : undefined}
        azioni={scrivi && <Pulsante icona={<Plus className="h-4 w-4" />} onClick={() => setNuovo(true)}>Nuovo preventivo</Pulsante>} />
      <div className="mb-2 flex flex-wrap items-end gap-3">
        <div className="relative w-full max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="campo pl-9" type="search" placeholder="Cerca per nome, telefono, email, numero…" value={cerca} onChange={(e) => setCerca(e.target.value)} aria-label="Cerca preventivi" />
        </div>
      </div>
      <Schede voci={[
        { valore: "lavagna", etichetta: <span className="flex items-center gap-1.5"><LayoutGrid className="h-4 w-4" />Lavagna</span> },
        { valore: "elenco", etichetta: <span className="flex items-center gap-1.5"><List className="h-4 w-4" />Elenco</span> },
      ]} attiva={vista} onCambia={setVista} />
      {contenuto}
      <FinestraNuovo aperta={nuovo} onChiudi={() => setNuovo(false)} />
    </div>
  );
}
