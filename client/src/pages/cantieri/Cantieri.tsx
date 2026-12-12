// Elenco dei cantieri: schede In preparazione · Attivi · Chiusi, ricerca, card riordinabili, nuovo cantiere.
import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { AlertTriangle, CalendarDays, Download, FileCheck2, HardHat, MapPin, Plus, Search, User, Users } from "lucide-react";
import { api, qs, scarica } from "@/lib/api";
import { useSessione } from "@/lib/sessione";
import { useParametro } from "@/lib/url";
import { SceltaRisorsa } from "@/components/Campi";
import { ElencoOrdinabile } from "@/components/Kanban";
import {
  Avviso, Barra, Caricamento, Errore, Etichetta, Finestra, Input, Intestazione, Menu, Pulsante, Scelta, Schede, VoceMenu, cx, useRitardato, useToast,
} from "@/components/ui";
import { STATI_CANTIERE } from "@shared/costanti";
import { data, euro, indirizzo as fmtIndirizzo } from "@shared/formati";
import { COLORE_STATO, NOME_STATO, type Cantiere } from "./comuni";

interface RigaCantiere extends Cantiere {
  cliente: string;
  documenti: { completati: number; totale: number };
  avanzamento: number;
  giorniRitardo: number;
  subappaltatori: string[];
}
interface Risposta { righe: RigaCantiere[]; totale: number; conteggi: Record<string, number> }

function CardCantiere({ c, maniglia }: { c: RigaCantiere; maniglia?: ReactNode }) {
  const docOk = c.documenti.totale > 0 && c.documenti.completati === c.documenti.totale;
  return (
    <div className="scheda mb-3 flex items-stretch">
      {maniglia && <div className="flex items-center border-r border-slate-100 dark:border-slate-800">{maniglia}</div>}
      <Link href={`/cantieri/${c.id}`} className="block min-w-0 flex-1 p-4 hover:bg-slate-50 dark:hover:bg-slate-800/50">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate font-semibold">{c.nome || c.indirizzo || `Cantiere ${c.id}`}</p>
            <p className="flex items-center gap-1 truncate text-sm text-slate-600 dark:text-slate-300"><User className="h-3.5 w-3.5 shrink-0" /> {c.cliente}</p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Etichetta colore={COLORE_STATO[c.stato]}>{NOME_STATO[c.stato] ?? c.stato}</Etichetta>
            {c.giorniRitardo > 0 && c.stato !== "chiuso" && (
              <Etichetta colore="rosso"><AlertTriangle className="mr-1 h-3 w-3" />{c.giorniRitardo} {c.giorniRitardo === 1 ? "giorno" : "giorni"} di ritardo</Etichetta>
            )}
          </div>
        </div>
        <div className="mt-2 grid gap-x-4 gap-y-1 text-sm text-slate-600 dark:text-slate-300 sm:grid-cols-2 lg:grid-cols-4">
          {c.indirizzo && <p className="flex items-center gap-1 truncate"><MapPin className="h-3.5 w-3.5 shrink-0" /> {c.indirizzo}</p>}
          <p className="flex items-center gap-1"><CalendarDays className="h-3.5 w-3.5 shrink-0" /> {data(c.dataInizio) || "—"} → {data(c.dataFinePrevista) || "—"}</p>
          {c.subappaltatori.length > 0 && <p className="flex items-center gap-1 truncate"><Users className="h-3.5 w-3.5 shrink-0" /> {c.subappaltatori.join(", ")}</p>}
          <p className={cx("flex items-center gap-1", docOk && "text-emerald-700 dark:text-emerald-400")}>
            <FileCheck2 className="h-3.5 w-3.5 shrink-0" /> Documenti {c.documenti.completati}/{c.documenti.totale}
          </p>
        </div>
        <div className="mt-3 flex items-center gap-3">
          <div className="flex-1"><Barra valore={c.avanzamento} colore={c.giorniRitardo > 0 && c.stato !== "chiuso" ? "bg-amber-500" : undefined} /></div>
          <span className="w-10 text-right text-sm font-semibold tabular-nums">{c.avanzamento}%</span>
        </div>
        {c.fase && <p className="mt-1 text-xs text-slate-500">Fase: {c.fase}</p>}
      </Link>
    </div>
  );
}

// ---------- nuovo cantiere ----------
function NuovoCantiere({ aperta, onChiudi }: { aperta: boolean; onChiudi: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [, vai] = useLocation();
  const [modo, setModo] = useState<"vuoto" | "preventivo">("vuoto");
  const [d, setD] = useState<Record<string, any>>({ stato: "preparazione" });
  const [attesa, setAttesa] = useState(false);
  useEffect(() => { if (aperta) { setD({ stato: "preparazione" }); setModo("vuoto"); } }, [aperta]);
  const preventivi = useQuery<{ righe: { id: number; numero: string; oggetto: string | null; cliente: string; cantiereId: number | null; totale: number }[] }>({
    queryKey: ["preventivi", "accettati-per-cantiere"],
    queryFn: () => api.get(`/api/preventivi${qs({ stato: "accettato", perPagina: 100, pagina: 1 })}`),
    enabled: aperta && modo === "preventivo",
  });
  const liberi = (preventivi.data?.righe ?? []).filter((p) => !p.cantiereId);

  const creaVuoto = async () => {
    if (!d.clienteId) return toast.errore("Scegli il cliente.");
    setAttesa(true);
    try {
      const r = await api.post<{ id: number }>("/api/cantieri", d);
      qc.invalidateQueries({ queryKey: ["cantieri"] });
      toast.ok("Cantiere creato");
      onChiudi();
      vai(`/cantieri/${r.id}`);
    } catch (e) {
      toast.errore(e);
    } finally {
      setAttesa(false);
    }
  };
  const daPreventivo = async (id: number) => {
    setAttesa(true);
    try {
      const r = await api.post<{ id: number }>(`/api/cantieri/da-preventivo/${id}`);
      qc.invalidateQueries({ queryKey: ["cantieri"] });
      qc.invalidateQueries({ queryKey: ["preventivi"] });
      toast.ok("Cantiere creato dal preventivo");
      onChiudi();
      vai(`/cantieri/${r.id}`);
    } catch (e) {
      toast.errore(e);
    } finally {
      setAttesa(false);
    }
  };

  return (
    <Finestra aperta={aperta} onChiudi={onChiudi} titolo="Nuovo cantiere"
      piedi={modo === "vuoto" ? <><Pulsante variante="secondario" onClick={onChiudi}>Annulla</Pulsante><Pulsante onClick={creaVuoto} attesa={attesa}>Crea cantiere</Pulsante></> : undefined}>
      <Schede voci={[{ valore: "vuoto", etichetta: "Nuovo" }, { valore: "preventivo", etichetta: "Da preventivo accettato" }]} attiva={modo} onCambia={setModo} />
      {modo === "vuoto" ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <SceltaRisorsa risorsa="clienti" etichetta="Cliente" obbligatorio valore={d.clienteId}
              onCambia={(id, riga) => setD((x) => ({ ...x, clienteId: id, indirizzo: x.indirizzo || (riga ? fmtIndirizzo(riga) : "") }))} />
          </div>
          <Input className="sm:col-span-2" etichetta="Indirizzo del cantiere" value={d.indirizzo ?? ""} onChange={(e) => setD({ ...d, indirizzo: e.target.value })} aiuto="Si compila con l'indirizzo del cliente: correggilo se il cantiere è altrove." />
          <Input className="sm:col-span-2" etichetta="Nome del cantiere (facoltativo)" placeholder="Es. Rifacimento bagno" value={d.nome ?? ""} onChange={(e) => setD({ ...d, nome: e.target.value })} />
          <Input etichetta="Data inizio" type="date" value={d.dataInizio ?? ""} onChange={(e) => setD({ ...d, dataInizio: e.target.value })} />
          <Input etichetta="Consegna prevista" type="date" value={d.dataFinePrevista ?? ""} onChange={(e) => setD({ ...d, dataFinePrevista: e.target.value })} />
          <Input etichetta="Fase iniziale" placeholder="Es. Allestimento cantiere" value={d.fase ?? ""} onChange={(e) => setD({ ...d, fase: e.target.value })} />
          <Scelta etichetta="Stato" vuota={false} opzioni={STATI_CANTIERE} value={d.stato} onChange={(e) => setD({ ...d, stato: e.target.value })} />
          <p className="text-xs text-slate-500 sm:col-span-2">La checklist dei documenti si crea da sola con l'elenco delle Impostazioni.</p>
        </div>
      ) : (
        <div className="space-y-3">
          <Avviso>Il cantiere eredita cliente, indirizzo, importi, rate e i file della pratica. La pratica passa allo stato "Cantiere".</Avviso>
          {preventivi.isLoading && <Caricamento />}
          <Errore errore={preventivi.error} />
          {preventivi.data && liberi.length === 0 && <p className="py-6 text-center text-sm text-slate-500">Nessun preventivo accettato senza cantiere.</p>}
          <ul className="space-y-2">
            {liberi.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                <div className="min-w-0">
                  <p className="font-medium">{p.numero} · {p.cliente}</p>
                  <p className="truncate text-sm text-slate-500">{p.oggetto || "Senza oggetto"} · {euro(p.totale)}</p>
                </div>
                <Pulsante piccolo onClick={() => daPreventivo(p.id)} attesa={attesa}>Crea cantiere</Pulsante>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Finestra>
  );
}

export default function Cantieri() {
  const { puo } = useSessione();
  const toast = useToast();
  const qc = useQueryClient();
  const [stato, setStato] = useParametro("stato", "attivo");
  const [testo, setTesto] = useState("");
  const q = useRitardato(testo, 300);
  const [nuovo, setNuovo] = useState(false);
  const r = useQuery<Risposta>({
    queryKey: ["cantieri", "elenco", { stato, q }],
    queryFn: () => api.get(`/api/cantieri${qs({ stato, q, perPagina: 500 })}`),
    placeholderData: keepPreviousData,
  });
  const scrivi = puo("cantieriScrivi");
  const ordina = async (ids: number[]) => {
    try {
      await api.post("/api/cantieri/riordina", { ids });
      qc.invalidateQueries({ queryKey: ["cantieri"] });
    } catch (e) {
      toast.errore(e);
    }
  };
  const righe = r.data?.righe ?? [];
  const conteggi = r.data?.conteggi ?? {};

  return (
    <div>
      <Intestazione
        titolo="Cantieri"
        sottotitolo={puo("cantieriScrivi") ? "Trascina le card per metterle nell'ordine che preferisci." : "I cantieri a cui sei assegnato."}
        azioni={
          <>
            <Menu pulsante={(apri) => <Pulsante variante="secondario" icona={<Download className="h-4 w-4" />} onClick={apri}>Esporta</Pulsante>}>
              {(chiudi) => (
                <>
                  <VoceMenu onClick={() => { chiudi(); scarica(`/api/cantieri/esporta${qs({ stato, q, formato: "xlsx" })}`); }}>Excel (.xlsx)</VoceMenu>
                  <VoceMenu onClick={() => { chiudi(); scarica(`/api/cantieri/esporta${qs({ stato, q, formato: "csv" })}`); }}>CSV</VoceMenu>
                </>
              )}
            </Menu>
            {scrivi && <Pulsante icona={<Plus className="h-4 w-4" />} onClick={() => setNuovo(true)}>Nuovo cantiere</Pulsante>}
          </>
        }
      />
      <Schede voci={STATI_CANTIERE.map((s) => ({ valore: s.valore, etichetta: s.etichetta, conteggio: conteggi[s.valore] }))} attiva={stato} onCambia={setStato} />
      <div className="relative mb-4">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input className="campo pl-9" placeholder="Cerca per cliente, indirizzo, nome del cantiere…" value={testo} onChange={(e) => setTesto(e.target.value)} aria-label="Cerca cantieri" />
      </div>
      <Errore errore={r.error} />
      {r.isLoading ? (
        <Caricamento />
      ) : righe.length === 0 ? (
        <div className="scheda flex flex-col items-center px-4 py-12 text-center">
          <div className="mb-3 rounded-full bg-slate-100 p-3 text-slate-400 dark:bg-slate-800"><HardHat className="h-6 w-6" /></div>
          <p className="font-semibold">{q ? "Nessun cantiere trovato" : `Nessun cantiere ${(NOME_STATO[stato] ?? "").toLowerCase()}`}</p>
          <p className="mt-1 max-w-md text-sm text-slate-500">
            {q ? "Prova a cercare con altre parole." : scrivi ? "Crea un cantiere nuovo oppure partendo da un preventivo accettato." : "Quando ti assegnano un cantiere lo trovi qui."}
          </p>
          {scrivi && !q && <Pulsante className="mt-4" icona={<Plus className="h-4 w-4" />} onClick={() => setNuovo(true)}>Nuovo cantiere</Pulsante>}
        </div>
      ) : scrivi && !q ? (
        <ElencoOrdinabile elementi={righe} onOrdina={ordina} riga={(c, maniglia) => <CardCantiere c={c} maniglia={maniglia} />} />
      ) : (
        righe.map((c) => <CardCantiere key={c.id} c={c} />)
      )}
      <NuovoCantiere aperta={nuovo} onChiudi={() => setNuovo(false)} />
    </div>
  );
}
