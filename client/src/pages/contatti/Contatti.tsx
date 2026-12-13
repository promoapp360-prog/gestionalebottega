// Contatti: le richieste in arrivo (Facebook, Instagram, sito, telefono) da richiamare e far diventare clienti.
// Tre viste: Elenco per stato, Lavagna a colonne, Resoconto per campagna.
import { useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlarmClock, BarChart3, ChevronRight, Columns3, Download, List, Mail, MapPin, Megaphone, Phone, Plus, Search, UserPlus, UserRound } from "lucide-react";
import { api, qs, scarica } from "@/lib/api";
import { useParametro } from "@/lib/url";
import { useSessione } from "@/lib/sessione";
import { Kanban } from "@/components/Kanban";
import { FONTI_CONTATTO, STATI_CONTATTO, STATI_CONTATTO_APERTI } from "@shared/costanti";
import { dataOra } from "@shared/formati";
import { Caricamento, Errore, Etichetta, Intestazione, Menu, Pulsante, Schede, VoceMenu, Vuoto, cx, useRitardato, useToast } from "@/components/ui";
import { COLORE_STATO, FinestraContatto, PALLINO_STATO, daQuanto, nomeFonte, nomeStato, type RigaContatto } from "./comuni";
import { Resoconto } from "./Resoconto";

function Contenuto({ c, compatto }: { c: RigaContatto; compatto?: boolean }) {
  const scaduto = c.prossimoPromemoria && new Date(c.prossimoPromemoria).getTime() < Date.now();
  return (
    <div className="min-w-0">
      <div className="flex items-start justify-between gap-2">
        <p className="truncate font-medium">{c.nomeCompleto}</p>
        {!compatto && <Etichetta colore={COLORE_STATO[c.stato]} className="shrink-0">{nomeStato(c.stato)}</Etichetta>}
      </div>
      {c.metaDaLeggere
        ? <p className="text-sm text-amber-700 dark:text-amber-300">Dati ancora da leggere da Meta</p>
        : c.richiesta && <p className="line-clamp-2 whitespace-pre-line text-sm text-slate-600 dark:text-slate-300">{c.richiesta}</p>}
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
        {c.telefono && <span className="inline-flex items-center gap-1"><Phone className="h-3.5 w-3.5" />{c.telefono}</span>}
        {!compatto && c.email && <span className="inline-flex min-w-0 items-center gap-1 truncate"><Mail className="h-3.5 w-3.5" />{c.email}</span>}
        {c.citta && <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{c.citta}</span>}
        <span className="inline-flex items-center gap-1"><Megaphone className="h-3.5 w-3.5" />{nomeFonte(c)}{c.metaCampagna ? ` · ${c.metaCampagna}` : ""}</span>
        <span className={cx(c.stato === "nuovo" && "font-medium text-brand-600 dark:text-brand-300")}>{daQuanto(c.ricevutoIl)}</span>
        <span className="inline-flex items-center gap-1"><UserRound className="h-3.5 w-3.5" />{c.assegnato ?? "Non assegnato"}</span>
        {c.prossimoPromemoria && c.stato !== "perso" && (
          <span className={cx("inline-flex items-center gap-1", scaduto && "font-medium text-red-600")}><AlarmClock className="h-3.5 w-3.5" />{dataOra(c.prossimoPromemoria)}</span>
        )}
        {c.stato === "perso" && c.motivoPerso && <span>{c.motivoPerso}</span>}
      </div>
    </div>
  );
}

export default function Contatti() {
  const [, vai] = useLocation();
  const { puo } = useSessione();
  const toast = useToast();
  const qc = useQueryClient();
  const [vista, setVista] = useParametro("vista", "elenco");
  const [stato, setStato] = useParametro("stato", "aperti");
  const [fonte, setFonte] = useParametro("fonte", "");
  const [assegnato, setAssegnato] = useParametro("assegnato", "");
  const [testo, setTesto] = useState("");
  const q = useRitardato(testo);
  const [nuovo, setNuovo] = useState(false);

  const filtri = { q, fonte, assegnato };
  const elenco = useQuery<{ righe: RigaContatto[]; conteggi: Record<string, number> }>({
    queryKey: ["contatti", "elenco", filtri],
    queryFn: () => api.get(`/api/contatti${qs(filtri)}`),
    placeholderData: (x) => x,
    refetchInterval: 60_000, // i contatti di Meta arrivano da soli: l'elenco si aggiorna ogni minuto
    enabled: vista !== "resoconto",
  });
  const righe = elenco.data?.righe ?? [];
  const conteggi = elenco.data?.conteggi ?? {};
  const aperti = STATI_CONTATTO_APERTI.reduce((t, s) => t + (conteggi[s] ?? 0), 0);
  const visibili = useMemo(() => righe.filter((r) => (stato === "aperti" ? STATI_CONTATTO_APERTI.includes(r.stato) : r.stato === stato)), [righe, stato]);
  const colonne = STATI_CONTATTO.filter((s) => STATI_CONTATTO_APERTI.includes(s.valore)).map((s) => ({ id: s.valore, titolo: s.etichetta, colore: PALLINO_STATO[s.valore] }));
  const elementiLavagna = useMemo(() => righe.filter((r) => STATI_CONTATTO_APERTI.includes(r.stato)).map((r) => ({ ...r, colonna: r.stato })), [righe]);
  const filtrato = !!(q || fonte || assegnato);

  const sposta = async (id: number, colonna: string, ordine: number[]) => {
    try {
      await api.post("/api/contatti/riordina", { ids: ordine, stato: colonna });
      const r = righe.find((x) => x.id === id);
      if (r && r.stato !== colonna) toast.ok(`Contatto spostato in "${nomeStato(colonna)}"`);
    } catch (e) {
      toast.errore(e);
    } finally {
      qc.invalidateQueries({ queryKey: ["contatti"] });
    }
  };

  const viste = [["elenco", "Elenco", List], ["lavagna", "Lavagna", Columns3], ["resoconto", "Resoconto", BarChart3]] as const;

  return (
    <div>
      <Intestazione
        titolo="Contatti"
        sottotitolo={elenco.data ? `${aperti} da seguire${conteggi.nuovo ? ` · ${conteggi.nuovo} ${conteggi.nuovo === 1 ? "nuovo" : "nuovi"}` : ""}` : undefined}
        azioni={
          <>
            <div className="flex rounded-lg border border-slate-300 p-0.5 dark:border-slate-700" role="group" aria-label="Vista">
              {viste.map(([v, et, Icona]) => (
                <button key={v} type="button" onClick={() => setVista(v)} aria-pressed={vista === v} className={cx("inline-flex min-h-[40px] items-center gap-1.5 rounded-md px-3 text-sm", vista === v ? "bg-brand-500 text-white" : "text-slate-600 dark:text-slate-300")}>
                  <Icona className="h-4 w-4" /> <span className={cx(vista !== v && "hidden sm:inline")}>{et}</span>
                </button>
              ))}
            </div>
            <Menu pulsante={(apri) => <Pulsante variante="secondario" icona={<Download className="h-4 w-4" />} onClick={apri}>Esporta</Pulsante>}>
              {(chiudi) => (
                <>
                  <VoceMenu onClick={() => { scarica(`/api/contatti/esporta${qs({ formato: "xlsx", ...filtri })}`); chiudi(); }}>Excel (.xlsx)</VoceMenu>
                  <VoceMenu onClick={() => { scarica(`/api/contatti/esporta${qs({ formato: "csv", ...filtri })}`); chiudi(); }}>CSV</VoceMenu>
                </>
              )}
            </Menu>
            <Pulsante icona={<Plus className="h-4 w-4" />} onClick={() => setNuovo(true)}>Nuovo contatto</Pulsante>
          </>
        }
      />

      {vista === "resoconto" ? <Resoconto /> : (
        <>
          <div className="mb-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input className="campo pl-9" type="search" placeholder="Cerca per nome, telefono, email, città, campagna…" value={testo} onChange={(e) => setTesto(e.target.value)} aria-label="Cerca contatti" />
            </div>
            <select className="campo sm:w-48" value={fonte} onChange={(e) => setFonte(e.target.value)} aria-label="Provenienza">
              <option value="">Tutte le provenienze</option>
              {FONTI_CONTATTO.map((f) => <option key={f.valore} value={f.valore}>{f.etichetta}</option>)}
            </select>
            <select className="campo sm:w-44" value={assegnato} onChange={(e) => setAssegnato(e.target.value)} aria-label="Assegnazione">
              <option value="">{puo("contattiTutti") ? "Di tutti" : "Miei e liberi"}</option>
              <option value="io">Assegnati a me</option>
              <option value="nessuno">Non assegnati</option>
            </select>
          </div>

          {elenco.isLoading && <Caricamento />}
          <Errore errore={elenco.error} />

          {elenco.data && vista === "elenco" && (
            <>
              <Schede
                voci={[
                  { valore: "aperti", etichetta: "Da seguire", conteggio: aperti },
                  ...STATI_CONTATTO.map((s) => ({ valore: s.valore, etichetta: s.etichetta, conteggio: conteggi[s.valore] ?? 0 })),
                ]}
                attiva={stato}
                onCambia={setStato}
              />
              {visibili.length === 0 ? (
                <Vuoto
                  icona={<UserPlus className="h-6 w-6" />}
                  titolo={filtrato ? "Nessun contatto trovato" : stato === "aperti" ? "Nessun contatto da seguire" : `Nessun contatto in "${nomeStato(stato)}"`}
                  testo={filtrato ? "Prova a cambiare la ricerca o i filtri." : "Qui arrivano da soli i contatti delle campagne Facebook e Instagram. Quelli che chiamano o scrivono puoi aggiungerli a mano."}
                  azione={!filtrato && <Pulsante icona={<Plus className="h-4 w-4" />} onClick={() => setNuovo(true)}>Nuovo contatto</Pulsante>}
                />
              ) : (
                <ul className="scheda divide-y divide-slate-100 dark:divide-slate-800">
                  {visibili.map((c) => (
                    <li key={c.id}>
                      <Link href={`/contatti/${c.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/50">
                        <span className={cx("h-10 w-1 shrink-0 rounded-full", PALLINO_STATO[c.stato])} aria-hidden />
                        <div className="min-w-0 flex-1"><Contenuto c={c} /></div>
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
              <p className="mb-2 text-xs text-slate-500">Trascina i contatti da una colonna all'altra (sul telefono usa i tre puntini). Quelli diventati clienti o persi sono nella vista Elenco.</p>
              <Kanban
                colonne={colonne}
                elementi={elementiLavagna}
                onSposta={sposta}
                scheda={(c) => <Link href={`/contatti/${c.id}`} className="block pr-6"><Contenuto c={c} compatto /></Link>}
              />
            </>
          )}
        </>
      )}

      <FinestraContatto aperta={nuovo} onChiudi={() => setNuovo(false)} onSalvato={(c) => vai(`/contatti/${c.id}`)} />
    </div>
  );
}
