// Cronologia attività: chi ha fatto cosa e quando, con filtri.
import { useEffect, useState } from "react";
import { Link } from "wouter";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { ExternalLink, History, Search, X } from "lucide-react";
import { api, qs } from "@/lib/api";
import { useParametro } from "@/lib/url";
import { Caricamento, Errore, Etichetta, Input, Intestazione, Pulsante, Scelta, Scheda, Vuoto, useRitardato } from "@/components/ui";
import { RISORSE } from "@shared/risorse";
import { dataOra as fmtDataOra } from "@shared/formati";

interface Riga { id: number; creatoIl: string; utenteId: number | null; utenteNome: string | null; azione: string; entita: string; idEntita: number | null; descrizione: string | null }
interface Risposta {
  righe: Riga[]; totale: number; pagina: number; perPagina: number;
  opzioni?: { utenti: { id: number; nome: string }[]; entita: string[]; azioni: string[] };
}

const AZIONI: Record<string, { etichetta: string; colore: string }> = {
  crea: { etichetta: "Creazione", colore: "verde" },
  modifica: { etichetta: "Modifica", colore: "blu" },
  elimina: { etichetta: "Eliminazione", colore: "rosso" },
  ripristina: { etichetta: "Ripristino", colore: "viola" },
  elimina_definitivo: { etichetta: "Eliminazione definitiva", colore: "rosso" },
  svuota_cestino: { etichetta: "Cestino svuotato", colore: "rosso" },
  accesso: { etichetta: "Accesso", colore: "grigio" },
  esporta: { etichetta: "Esportazione", colore: "grigio" },
  importa: { etichetta: "Importazione", colore: "viola" },
  email: { etichetta: "Email inviata", colore: "blu" },
  invio: { etichetta: "Invio", colore: "blu" },
  backup: { etichetta: "Copia di sicurezza", colore: "giallo" },
  ripristino_backup: { etichetta: "Ripristino copia", colore: "rosso" },
};
const etichettaAzione = (a: string) => AZIONI[a]?.etichetta ?? a.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

const ENTITA_EXTRA: Record<string, string> = {
  pratiche: "Pratiche", preventivi: "Preventivi", cantieri: "Cantieri", ordini: "Ordini", selezioni_materiali: "Scelte materiali",
  utenti: "Utenti", allegati: "File", contratti_template: "Modelli di contratto", sopralluoghi: "Sopralluoghi",
  impostazioni: "Impostazioni", impostazioni_azienda: "Dati aziendali", impostazioni_stampe: "Stampe", cestino: "Cestino",
  backup: "Copie di sicurezza", presenze: "Presenze", email: "Email", notifiche: "Notifiche", movimenti_magazzino: "Magazzino",
};
const etichettaEntita = (e: string) => RISORSE[e]?.etichetta ?? ENTITA_EXTRA[e] ?? e.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

/** Indirizzo della pagina dell'elemento, se ne ha una. */
function linkElemento(r: Riga): string | null {
  if (["elimina", "elimina_definitivo"].includes(r.azione)) return null;
  const id = r.idEntita;
  const conId: Record<string, string> = {
    clienti: "/clienti/", pratiche: "/pratiche/", preventivi: "/preventivi/", cantieri: "/cantieri/", ordini: "/ordini/",
    selezioni_materiali: "/materiali/", cataloghi: "/cataloghi/",
  };
  if (id && conId[r.entita]) return conId[r.entita] + id;
  const elenco: Record<string, string> = {
    fornitori: "/fornitori", mezzi: "/mezzi", attrezzature: "/attrezzature", subappaltatori: "/subappaltatori", artigiani: "/artigiani",
    operai: "/operai", fatture: "/fatture", documenti_azienda: "/documenti-azienda", pratiche_amministrative: "/pratiche-amministrative",
    contratti_template: "/contratti", promemoria: "/promemoria", prezzario_voci: "/prezzario", prezzario_categorie: "/prezzario",
    conti: "/cassa", movimenti: "/cassa", costi_fissi: "/cassa", presenze: "/presenze", utenti: "/impostazioni?scheda=utenti",
    elenchi: "/impostazioni?scheda=elenchi", backup: "/impostazioni?scheda=backup", cestino: "/cestino",
  };
  return elenco[r.entita] ?? null;
}

const PER_PAGINA = 50;

export default function Cronologia() {
  const [utenteId, setUtenteId] = useParametro("utente", "");
  const [entita, setEntita] = useParametro("entita", "");
  const [azione, setAzione] = useParametro("azione", "");
  const [dal, setDal] = useParametro("dal", "");
  const [al, setAl] = useParametro("al", "");
  const [testo, setTesto] = useState("");
  const cerca = useRitardato(testo, 350);
  const [pagina, setPagina] = useState(1);
  const [opzioni, setOpzioni] = useState<Risposta["opzioni"]>();
  useEffect(() => setPagina(1), [utenteId, entita, azione, dal, al, cerca]);

  const q = useQuery<Risposta>({
    queryKey: ["cronologia", { utenteId, entita, azione, dal, al, cerca, pagina }],
    queryFn: () => api.get(`/api/cronologia${qs({ utenteId, entita, azione, dal, al, q: cerca, pagina, perPagina: PER_PAGINA })}`),
    placeholderData: keepPreviousData,
  });
  useEffect(() => {
    if (q.data?.opzioni) setOpzioni(q.data.opzioni);
  }, [q.data?.opzioni]);

  const filtriAttivi = !!(utenteId || entita || azione || dal || al || testo);
  const azzera = () => {
    setUtenteId(""); setEntita(""); setAzione(""); setDal(""); setAl(""); setTesto("");
  };
  const pagine = q.data ? Math.max(1, Math.ceil(q.data.totale / PER_PAGINA)) : 1;

  return (
    <div>
      <Intestazione titolo="Cronologia attività" sottotitolo="Chi ha fatto cosa e quando." />
      <Scheda className="mb-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div className="relative sm:col-span-2 lg:col-span-3">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input className="campo pl-9" placeholder="Cerca nella descrizione…" value={testo} onChange={(e) => setTesto(e.target.value)} aria-label="Cerca" />
          </div>
          <Scelta etichetta="Utente" value={utenteId} onChange={(e) => setUtenteId(e.target.value)} vuota="Tutti"
            opzioni={[...(opzioni?.utenti ?? []).map((u) => ({ valore: String(u.id), etichetta: u.nome })), { valore: "sistema", etichetta: "Sistema / automatico" }]} />
          <Scelta etichetta="Tipo di elemento" value={entita} onChange={(e) => setEntita(e.target.value)} vuota="Tutti"
            opzioni={(opzioni?.entita ?? []).map((e) => ({ valore: e, etichetta: etichettaEntita(e) })).sort((a, b) => a.etichetta.localeCompare(b.etichetta))} />
          <Scelta etichetta="Azione" value={azione} onChange={(e) => setAzione(e.target.value)} vuota="Tutte"
            opzioni={(opzioni?.azioni ?? []).map((a) => ({ valore: a, etichetta: etichettaAzione(a) }))} />
          <Input etichetta="Dal" type="date" value={dal} onChange={(e) => setDal(e.target.value)} />
          <Input etichetta="Al" type="date" value={al} onChange={(e) => setAl(e.target.value)} />
          <div className="flex items-end">
            {filtriAttivi && <Pulsante variante="fantasma" icona={<X className="h-4 w-4" />} onClick={azzera}>Togli i filtri</Pulsante>}
          </div>
        </div>
      </Scheda>

      <Errore errore={q.error} />
      {q.isLoading ? <Caricamento /> : q.data && q.data.righe.length === 0 ? (
        <div className="scheda">
          <Vuoto
            icona={<History className="h-6 w-6" />}
            titolo={filtriAttivi ? "Nessuna attività con questi filtri" : "Nessuna attività registrata"}
            testo={filtriAttivi ? "Prova a cambiare o togliere qualche filtro." : "Ogni operazione fatta nel gestionale comparirà qui."}
            azione={filtriAttivi ? <Pulsante variante="secondario" onClick={azzera}>Togli i filtri</Pulsante> : undefined}
          />
        </div>
      ) : q.data && (
        <>
          <p className="mb-2 text-sm text-slate-500">{q.data.totale} attività</p>
          {/* telefono: card */}
          <ul className="space-y-2 md:hidden">
            {q.data.righe.map((r) => {
              const link = linkElemento(r);
              return (
                <li key={r.id} className="scheda p-3">
                  <div className="flex items-center justify-between gap-2">
                    <Etichetta colore={AZIONI[r.azione]?.colore ?? "grigio"}>{etichettaAzione(r.azione)}</Etichetta>
                    <span className="text-xs text-slate-500">{fmtDataOra(r.creatoIl)}</span>
                  </div>
                  <p className="mt-1.5 text-sm">{r.descrizione || etichettaEntita(r.entita)}</p>
                  <div className="mt-1 flex items-center justify-between gap-2 text-xs text-slate-500">
                    <span>{r.utenteNome ?? "Sistema"} · {etichettaEntita(r.entita)}</span>
                    {link && <Link href={link} className="inline-flex min-h-[36px] items-center gap-1 font-medium text-brand-600 dark:text-brand-300">Apri <ExternalLink className="h-3.5 w-3.5" /></Link>}
                  </div>
                </li>
              );
            })}
          </ul>
          {/* computer: tabella */}
          <div className="scheda hidden overflow-x-auto md:block">
            <table className="tabella w-full">
              <thead><tr><th>Quando</th><th>Chi</th><th>Azione</th><th>Elemento</th><th>Descrizione</th><th /></tr></thead>
              <tbody>
                {q.data.righe.map((r) => {
                  const link = linkElemento(r);
                  return (
                    <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="whitespace-nowrap tabular-nums">{fmtDataOra(r.creatoIl)}</td>
                      <td className="whitespace-nowrap">{r.utenteNome ?? <span className="text-slate-400">Sistema</span>}</td>
                      <td><Etichetta colore={AZIONI[r.azione]?.colore ?? "grigio"}>{etichettaAzione(r.azione)}</Etichetta></td>
                      <td className="whitespace-nowrap text-slate-600 dark:text-slate-300">{etichettaEntita(r.entita)}{r.idEntita ? <span className="text-slate-400"> n. {r.idEntita}</span> : null}</td>
                      <td className="max-w-md">{r.descrizione}</td>
                      <td className="text-right">{link && <Link href={link} className="inline-flex items-center gap-1 whitespace-nowrap text-sm font-medium text-brand-600 hover:underline dark:text-brand-300">Apri <ExternalLink className="h-3.5 w-3.5" /></Link>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {pagine > 1 && (
            <div className="mt-4 flex items-center justify-center gap-3">
              <Pulsante variante="secondario" disabled={pagina <= 1} onClick={() => setPagina((p) => p - 1)}>Precedenti</Pulsante>
              <span className="text-sm text-slate-500">Pagina {pagina} di {pagine}</span>
              <Pulsante variante="secondario" disabled={pagina >= pagine} onClick={() => setPagina((p) => p + 1)}>Successive</Pulsante>
            </div>
          )}
        </>
      )}
    </div>
  );
}
