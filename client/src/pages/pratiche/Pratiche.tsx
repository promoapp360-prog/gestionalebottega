// Pratiche: elenco a schede per stato (comodo da telefono) o lavagna a colonne con trascinamento.
import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ChevronRight, ClipboardList, Columns3, Download, FileText, List, Paperclip, Plus, Search } from "lucide-react";
import { api, qs, scarica } from "@/lib/api";
import { useParametro } from "@/lib/url";
import { Kanban } from "@/components/Kanban";
import { data } from "@shared/formati";
import { Caricamento, Errore, Etichetta, Intestazione, Menu, Pulsante, Schede, VoceMenu, Vuoto, cx, useRitardato, useToast } from "@/components/ui";
import { NuovaPratica } from "./NuovaPratica";
import { COLORE_STATO, PALLINO_STATO, STATI_PRATICA, nomeStato } from "./stati";

export interface RigaPratica {
  id: number; titolo: string | null; descrizione: string | null; stato: string; ordine: number; creatoIl: string;
  clienteId: number; commercialeId: number; nomeCliente: string; indirizzo: string; commerciale: string | null;
  cliente: { cellulare: string | null };
  sopralluogoConfermato: boolean | null; preventivoId: number | null; preventivoNumero: string | null; nFile: number;
}

function Contenuto({ p, compatto }: { p: RigaPratica; compatto?: boolean }) {
  return (
    <div className="min-w-0">
      <div className="flex items-start justify-between gap-2">
        <p className="truncate font-medium">{p.nomeCliente}</p>
        {!compatto && <Etichetta colore={COLORE_STATO[p.stato]} className="shrink-0">{nomeStato(p.stato)}</Etichetta>}
      </div>
      <p className="line-clamp-2 text-sm text-slate-600 dark:text-slate-300">{p.titolo || p.descrizione || "Senza descrizione"}</p>
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
        <span>N. {p.id} · {data(p.creatoIl)}</span>
        {p.commerciale && <span>{p.commerciale}</span>}
        {p.sopralluogoConfermato === true && <span className="inline-flex items-center gap-1 text-emerald-600"><CheckCircle2 className="h-3.5 w-3.5" />Sopralluogo</span>}
        {p.sopralluogoConfermato === false && <span className="inline-flex items-center gap-1"><ClipboardList className="h-3.5 w-3.5" />Sopralluogo in bozza</span>}
        {p.preventivoNumero && <span className="inline-flex items-center gap-1"><FileText className="h-3.5 w-3.5" />{p.preventivoNumero}</span>}
        {p.nFile > 0 && <span className="inline-flex items-center gap-1"><Paperclip className="h-3.5 w-3.5" />{p.nFile}</span>}
      </div>
    </div>
  );
}

export default function Pratiche() {
  const [, vai] = useLocation();
  const ricerca = useSearch();
  const toast = useToast();
  const qc = useQueryClient();
  const [vista, setVista] = useParametro("vista", "schede");
  const [stato, setStato] = useParametro("stato", "attive");
  const [testo, setTesto] = useState("");
  const q = useRitardato(testo);
  const [nuova, setNuova] = useState(false);
  const [clienteIniziale, setClienteIniziale] = useState<number | null>(null);

  // /pratiche?nuova=1&cliente=5 apre subito la nuova pratica (dalla scheda cliente)
  useEffect(() => {
    const p = new URLSearchParams(ricerca);
    if (p.get("nuova")) {
      setClienteIniziale(p.get("cliente") ? Number(p.get("cliente")) : null);
      setNuova(true);
      p.delete("nuova"); p.delete("cliente");
      const s = p.toString();
      vai(`/pratiche${s ? `?${s}` : ""}`, { replace: true });
    }
  }, [ricerca]);

  const elenco = useQuery<{ righe: RigaPratica[]; conteggi: Record<string, number> }>({
    queryKey: ["pratiche", "elenco", q],
    queryFn: () => api.get(`/api/pratiche${qs({ q })}`),
    placeholderData: (x) => x,
  });
  const righe = elenco.data?.righe ?? [];
  const conteggi = elenco.data?.conteggi ?? {};
  const totaleAttive = Object.entries(conteggi).filter(([k]) => k !== "archiviata").reduce((t, [, n]) => t + n, 0);
  const visibili = useMemo(() => righe.filter((r) => (stato === "attive" ? r.stato !== "archiviata" : r.stato === stato)), [righe, stato]);

  const colonne = STATI_PRATICA.filter((s) => s.valore !== "archiviata").map((s) => ({ id: s.valore, titolo: s.etichetta, colore: PALLINO_STATO[s.valore] }));
  const elementiLavagna = useMemo(() => righe.filter((r) => r.stato !== "archiviata").map((r) => ({ ...r, colonna: r.stato })), [righe]);

  const sposta = async (id: number, colonna: string, ordine: number[]) => {
    try {
      await api.post("/api/pratiche/riordina", { ids: ordine, stato: colonna });
      const r = righe.find((x) => x.id === id);
      if (r && r.stato !== colonna) toast.ok(`Pratica spostata in "${nomeStato(colonna)}"`);
    } catch (e) {
      toast.errore(e);
    } finally {
      qc.invalidateQueries({ queryKey: ["pratiche"] });
    }
  };

  return (
    <div>
      <Intestazione
        titolo="Pratiche"
        sottotitolo={elenco.data ? `${totaleAttive} in corso` : undefined}
        azioni={
          <>
            <div className="flex rounded-lg border border-slate-300 p-0.5 dark:border-slate-700" role="group" aria-label="Vista">
              <button type="button" onClick={() => setVista("schede")} aria-pressed={vista === "schede"} className={cx("inline-flex min-h-[40px] items-center gap-1.5 rounded-md px-3 text-sm", vista === "schede" ? "bg-brand-500 text-white" : "text-slate-600 dark:text-slate-300")}>
                <List className="h-4 w-4" /> Elenco
              </button>
              <button type="button" onClick={() => setVista("lavagna")} aria-pressed={vista === "lavagna"} className={cx("inline-flex min-h-[40px] items-center gap-1.5 rounded-md px-3 text-sm", vista === "lavagna" ? "bg-brand-500 text-white" : "text-slate-600 dark:text-slate-300")}>
                <Columns3 className="h-4 w-4" /> Lavagna
              </button>
            </div>
            <Menu pulsante={(apri) => <Pulsante variante="secondario" icona={<Download className="h-4 w-4" />} onClick={apri}>Esporta</Pulsante>}>
              {(chiudi) => (
                <>
                  <VoceMenu onClick={() => { scarica(`/api/pratiche/esporta${qs({ formato: "xlsx", q })}`); chiudi(); }}>Excel (.xlsx)</VoceMenu>
                  <VoceMenu onClick={() => { scarica(`/api/pratiche/esporta${qs({ formato: "csv", q })}`); chiudi(); }}>CSV</VoceMenu>
                </>
              )}
            </Menu>
            <Pulsante icona={<Plus className="h-4 w-4" />} onClick={() => { setClienteIniziale(null); setNuova(true); }}>Nuova pratica</Pulsante>
          </>
        }
      />

      <div className="relative mb-3">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input className="campo pl-9" type="search" placeholder="Cerca per cliente, telefono, indirizzo, descrizione…" value={testo} onChange={(e) => setTesto(e.target.value)} aria-label="Cerca pratiche" />
      </div>

      {elenco.isLoading && <Caricamento />}
      <Errore errore={elenco.error} />

      {elenco.data && vista === "schede" && (
        <>
          <Schede
            voci={[
              { valore: "attive", etichetta: "In corso", conteggio: totaleAttive },
              ...STATI_PRATICA.map((s) => ({ valore: s.valore, etichetta: s.etichetta, conteggio: conteggi[s.valore] ?? 0 })),
            ]}
            attiva={stato}
            onCambia={setStato}
          />
          {visibili.length === 0 ? (
            <Vuoto
              icona={<ClipboardList className="h-6 w-6" />}
              titolo={q ? "Nessuna pratica trovata" : stato === "attive" ? "Nessuna pratica in corso" : `Nessuna pratica in "${nomeStato(stato)}"`}
              testo={q ? "Prova a cambiare la ricerca." : "Una pratica è la richiesta di un cliente: da qui parte il sopralluogo e poi il preventivo."}
              azione={!q && <Pulsante icona={<Plus className="h-4 w-4" />} onClick={() => setNuova(true)}>Nuova pratica</Pulsante>}
            />
          ) : (
            <ul className="scheda divide-y divide-slate-100 dark:divide-slate-800">
              {visibili.map((p) => (
                <li key={p.id}>
                  <Link href={`/pratiche/${p.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <span className={cx("h-10 w-1 shrink-0 rounded-full", PALLINO_STATO[p.stato])} aria-hidden />
                    <div className="min-w-0 flex-1"><Contenuto p={p} /></div>
                    <ChevronRight className="h-5 w-5 shrink-0 text-slate-300" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {elenco.data && vista === "lavagna" && (
        <>
          <p className="mb-2 text-xs text-slate-500">Trascina le pratiche da una colonna all'altra per cambiarne lo stato (sul telefono usa i tre puntini). Le archiviate sono nella vista Elenco.</p>
          <Kanban
            colonne={colonne}
            elementi={elementiLavagna}
            onSposta={sposta}
            scheda={(p) => (
              <Link href={`/pratiche/${p.id}`} className="block pr-6">
                <Contenuto p={p} compatto />
              </Link>
            )}
          />
        </>
      )}

      <NuovaPratica aperta={nuova} onChiudi={() => setNuova(false)} clienteIniziale={clienteIniziale} onCreata={(id) => { setNuova(false); vai(`/pratiche/${id}`); }} />
    </div>
  );
}
