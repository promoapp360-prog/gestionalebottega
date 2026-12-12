// Scheda cliente: anagrafica e contatti, numeri principali e storico completo
// (pratiche, preventivi, cantieri, ordini, documenti) con modifica, duplica, elimina.
import { useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Copy, FileText, FolderOpen, Mail, MapPin, MoreVertical, Pencil, Phone, Plus, Trash2 } from "lucide-react";
import { api, useDato } from "@/lib/api";
import { useSessione } from "@/lib/sessione";
import { useParametro } from "@/lib/url";
import { Indietro, PulsanteWhatsapp } from "@/components/Comuni";
import { Allegati } from "@/components/Allegati";
import { STATI_CANTIERE, STATI_ORDINE, STATI_PREVENTIVO, etichetta } from "@shared/costanti";
import { data, dataOra, euro, indirizzo, nomeCliente } from "@shared/formati";
import {
  Caricamento, Errore, Etichetta, Intestazione, Menu, Pulsante, PulsanteIcona, Scheda, Schede, VoceMenu, Vuoto, useConferma, useToast,
} from "@/components/ui";
import { FinestraCliente } from "./FinestraCliente";
import { COLORE_STATO, nomeStato } from "../pratiche/stati";

type Tab = "pratiche" | "preventivi" | "cantieri" | "ordini" | "documenti";

const NOMI_ENTITA: Record<string, string> = { clienti: "Cliente", pratiche: "Pratica", sopralluoghi: "Sopralluogo", preventivi: "Preventivo", cantieri: "Cantiere" };
const COLORE_PREVENTIVO: Record<string, string> = { accettato: "verde", rifiutato: "rosso", revisione_firma: "blu", consegnati: "viola" };
const COLORE_CANTIERE: Record<string, string> = { attivo: "verde", preparazione: "giallo", chiuso: "grigio" };

function Riga({ href, children, destra }: { href?: string | null; children: ReactNode; destra?: ReactNode }) {
  const contenuto = (
    <>
      <div className="min-w-0 flex-1">{children}</div>
      {destra}
      {href && <ChevronRight className="h-5 w-5 shrink-0 text-slate-300" />}
    </>
  );
  return (
    <li>
      {href ? (
        <Link href={href} className="flex items-center gap-3 px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/50">{contenuto}</Link>
      ) : (
        <div className="flex items-center gap-3 px-4 py-3">{contenuto}</div>
      )}
    </li>
  );
}

function Numero({ titolo, valore, nota, onClick }: { titolo: string; valore: number; nota?: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="scheda min-h-[44px] p-3 text-left hover:border-brand-300">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{titolo}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums">{valore}</p>
      {nota && <p className="text-xs text-slate-500">{nota}</p>}
    </button>
  );
}

export default function SchedaCliente({ params }: { params: { id: string } }) {
  const id = Number(params.id);
  const [, vai] = useLocation();
  const { puo } = useSessione();
  const toast = useToast();
  const conferma = useConferma();
  const qc = useQueryClient();
  const [tab, setTab] = useParametro("scheda", "pratiche");
  const [modifica, setModifica] = useState(false);
  const q = useDato<any>(`/api/clienti/${id}/scheda`, ["cliente", id, "scheda"]);

  if (q.isLoading) return <Caricamento />;
  if (q.error || !q.data) return <div><Indietro href="/clienti" testo="Clienti" /><Errore errore={q.error ?? new Error("Cliente non trovato.")} /></div>;
  const { cliente: c, conteggi, pratiche, preventivi, cantieri, ordini, documenti } = q.data;
  const nome = nomeCliente(c) || `Cliente ${c.id}`;

  const duplica = async () => {
    try {
      const n = await api.post(`/api/clienti/${id}/duplica`);
      qc.invalidateQueries({ queryKey: ["clienti"] });
      toast.ok("Cliente duplicato");
      vai(`/clienti/${n.id}`);
    } catch (e) {
      toast.errore(e);
    }
  };
  const elimina = async () => {
    const ok = await conferma({
      titolo: "Eliminare il cliente?",
      testo: `"${nome}" finirà nel cestino: potrà essere ripristinato entro 30 giorni. Pratiche, preventivi e cantieri collegati non vengono cancellati.`,
      conferma: "Elimina", pericolo: true,
    });
    if (!ok) return;
    try {
      await api.del(`/api/clienti/${id}`);
      qc.invalidateQueries({ queryKey: ["clienti"] });
      toast.ok("Cliente spostato nel cestino");
      vai("/clienti");
    } catch (e) {
      toast.errore(e);
    }
  };

  const vediCantieri = puo("cantieri");
  const voci: { valore: Tab; etichetta: string; conteggio: number }[] = [
    { valore: "pratiche", etichetta: "Pratiche", conteggio: conteggi.pratiche },
    ...(puo("preventiviLeggi") ? [{ valore: "preventivi" as Tab, etichetta: "Preventivi", conteggio: conteggi.preventivi }] : []),
    { valore: "cantieri", etichetta: "Cantieri", conteggio: conteggi.cantieri },
    ...(puo("ordini") ? [{ valore: "ordini" as Tab, etichetta: "Ordini", conteggio: conteggi.ordini }] : []),
    { valore: "documenti", etichetta: "Documenti", conteggio: conteggi.documenti },
  ];
  const tabAttiva = (voci.some((v) => v.valore === tab) ? tab : "pratiche") as Tab;

  return (
    <div>
      <Intestazione
        indietro={<Indietro href="/clienti" testo="Clienti" />}
        titolo={nome}
        sottotitolo={c.tipo === "societa" ? "Società" : "Persona fisica"}
        azioni={
          <>
            <Link href={`/pratiche?nuova=1&cliente=${id}`} className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-brand-500 px-4 text-sm font-medium text-white hover:bg-brand-600">
              <Plus className="h-4 w-4" /> Nuova pratica
            </Link>
            <Pulsante variante="secondario" icona={<Pencil className="h-4 w-4" />} onClick={() => setModifica(true)}>Modifica</Pulsante>
            <Menu pulsante={(apri) => <PulsanteIcona etichetta="Altre azioni" onClick={apri} className="border border-slate-300 dark:border-slate-700"><MoreVertical className="h-5 w-5" /></PulsanteIcona>}>
              {(chiudi) => (
                <>
                  <VoceMenu icona={<Copy className="h-4 w-4" />} onClick={() => { chiudi(); duplica(); }}>Duplica cliente</VoceMenu>
                  <VoceMenu icona={<Trash2 className="h-4 w-4" />} pericolo onClick={() => { chiudi(); elimina(); }}>Elimina</VoceMenu>
                </>
              )}
            </Menu>
          </>
        }
      />

      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Numero titolo="Pratiche" valore={conteggi.pratiche} onClick={() => setTab("pratiche")} />
        <Numero titolo="Preventivi" valore={conteggi.preventivi} nota={conteggi.preventiviAperti ? `${conteggi.preventiviAperti} apert${conteggi.preventiviAperti === 1 ? "o" : "i"}` : undefined} onClick={() => setTab("preventivi")} />
        <Numero titolo="Cantieri" valore={conteggi.cantieri} nota={conteggi.cantieriAttivi ? `${conteggi.cantieriAttivi} attiv${conteggi.cantieriAttivi === 1 ? "o" : "i"}` : undefined} onClick={() => setTab("cantieri")} />
        <Numero titolo="Documenti" valore={conteggi.documenti} onClick={() => setTab("documenti")} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <div className="space-y-4">
          <Scheda titolo="Anagrafica">
            <dl className="space-y-3 text-sm">
              {c.cellulare && (
                <div className="flex flex-wrap items-center gap-2">
                  <a href={`tel:${c.cellulare}`} className="inline-flex items-center gap-2 font-medium text-brand-600 hover:underline"><Phone className="h-4 w-4" />{c.cellulare}</a>
                  <PulsanteWhatsapp telefono={c.cellulare} />
                </div>
              )}
              {c.email && <a href={`mailto:${c.email}`} className="flex items-center gap-2 text-brand-600 hover:underline"><Mail className="h-4 w-4" />{c.email}</a>}
              {indirizzo(c) && (
                <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(indirizzo(c))}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 hover:underline">
                  <MapPin className="h-4 w-4 text-slate-400" />{indirizzo(c)}
                </a>
              )}
              {c.tipo === "societa" && c.piva && <div><dt className="text-xs text-slate-500">Partita IVA</dt><dd>{c.piva}</dd></div>}
              {c.codiceFiscale && <div><dt className="text-xs text-slate-500">Codice fiscale</dt><dd>{c.codiceFiscale}</dd></div>}
              {c.note && <div><dt className="text-xs text-slate-500">Note</dt><dd className="whitespace-pre-line">{c.note}</dd></div>}
              {!c.cellulare && !c.email && !indirizzo(c) && <p className="text-slate-500">Nessun recapito inserito.</p>}
            </dl>
          </Scheda>
          <Scheda titolo="Contatti aggiuntivi" azioni={<Pulsante variante="fantasma" piccolo onClick={() => setModifica(true)}>Gestisci</Pulsante>}>
            {c.contatti.length === 0 ? (
              <p className="text-sm text-slate-500">Nessun contatto aggiuntivo.</p>
            ) : (
              <ul className="space-y-3">
                {c.contatti.map((k: any) => (
                  <li key={k.id} className="text-sm">
                    <p className="font-medium">{k.nome} {k.ruolo && <span className="font-normal text-slate-500">· {k.ruolo}</span>}</p>
                    <div className="flex flex-wrap gap-x-3">
                      {k.telefono && <a href={`tel:${k.telefono}`} className="text-brand-600 hover:underline">{k.telefono}</a>}
                      {k.email && <a href={`mailto:${k.email}`} className="text-brand-600 hover:underline">{k.email}</a>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Scheda>
        </div>

        <div className="min-w-0">
          <Schede<Tab> voci={voci} attiva={tabAttiva} onCambia={setTab} />

          {tabAttiva === "pratiche" && (
            pratiche.length === 0 ? (
              <Vuoto titolo="Nessuna pratica" testo="Apri una pratica per registrare la richiesta del cliente e fare il sopralluogo."
                azione={<Link href={`/pratiche?nuova=1&cliente=${id}`} className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-brand-500 px-4 text-sm font-medium text-white"><Plus className="h-4 w-4" /> Nuova pratica</Link>} />
            ) : (
              <ul className="scheda divide-y divide-slate-100 dark:divide-slate-800">
                {pratiche.map((p: any) => (
                  <Riga key={p.id} href={`/pratiche/${p.id}`} destra={<Etichetta colore={COLORE_STATO[p.stato]}>{nomeStato(p.stato)}</Etichetta>}>
                    <p className="truncate font-medium">{p.titolo || p.descrizione?.slice(0, 80) || `Pratica ${p.id}`}</p>
                    <p className="text-xs text-slate-500">N. {p.id} · {data(p.creatoIl)}{p.commerciale ? ` · ${p.commerciale}` : ""}</p>
                  </Riga>
                ))}
              </ul>
            )
          )}

          {tabAttiva === "preventivi" && (
            preventivi.length === 0 ? <Vuoto titolo="Nessun preventivo" testo="I preventivi nascono dalla conferma del sopralluogo di una pratica." /> : (
              <ul className="scheda divide-y divide-slate-100 dark:divide-slate-800">
                {preventivi.map((p: any) => (
                  <Riga key={p.id} href={`/preventivi/${p.id}`} destra={<div className="text-right"><p className="text-sm font-semibold tabular-nums">{euro(p.totale)}</p><Etichetta colore={COLORE_PREVENTIVO[p.stato] ?? (p.aperto ? "giallo" : "grigio")}>{etichetta(STATI_PREVENTIVO, p.stato)}</Etichetta></div>}>
                    <p className="truncate font-medium">{p.numero}{p.revisione > 1 ? ` rev. ${p.revisione}` : ""}</p>
                    <p className="truncate text-xs text-slate-500">{data(p.data)}{p.oggetto ? ` · ${p.oggetto}` : ""}</p>
                  </Riga>
                ))}
              </ul>
            )
          )}

          {tabAttiva === "cantieri" && (
            cantieri.length === 0 ? <Vuoto titolo="Nessun cantiere" testo="Il cantiere si crea da un preventivo accettato." /> : (
              <ul className="scheda divide-y divide-slate-100 dark:divide-slate-800">
                {cantieri.map((x: any) => (
                  <Riga key={x.id} href={vediCantieri ? `/cantieri/${x.id}` : null} destra={<Etichetta colore={COLORE_CANTIERE[x.stato]}>{etichetta(STATI_CANTIERE, x.stato)}</Etichetta>}>
                    <p className="truncate font-medium">{x.nome || x.indirizzo || `Cantiere ${x.id}`}</p>
                    <p className="text-xs text-slate-500">{x.dataInizio ? `Dal ${data(x.dataInizio)}` : "Data di inizio da definire"}{x.dataFinePrevista ? ` · fine prevista ${data(x.dataFinePrevista)}` : ""}</p>
                  </Riga>
                ))}
              </ul>
            )
          )}

          {tabAttiva === "ordini" && (
            ordini.length === 0 ? <Vuoto titolo="Nessun ordine" testo="Qui compaiono gli ordini ai fornitori fatti per questo cliente o per i suoi cantieri." /> : (
              <ul className="scheda divide-y divide-slate-100 dark:divide-slate-800">
                {ordini.map((o: any) => (
                  <Riga key={o.id} href={`/ordini/${o.id}`} destra={<Etichetta>{etichetta(STATI_ORDINE, o.stato)}</Etichetta>}>
                    <p className="truncate font-medium">{o.numero || `Ordine ${o.id}`}</p>
                    <p className="truncate text-xs text-slate-500">{data(o.dataOrdine)}{o.fornitore ? ` · ${o.fornitore}` : ""}</p>
                  </Riga>
                ))}
              </ul>
            )
          )}

          {tabAttiva === "documenti" && (
            <div className="space-y-4">
              <Scheda titolo="File del cliente">
                <Allegati tipoEntita="clienti" idEntita={id} titolo="" voce />
              </Scheda>
              <Scheda titolo="Tutti i documenti collegati" corpo={false}>
                {documenti.length === 0 ? (
                  <p className="p-4 text-sm text-slate-500">Nessun documento: planimetrie, foto e note vocali delle pratiche compariranno qui.</p>
                ) : (
                  <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                    {documenti.map((d: any) => (
                      <li key={d.id} className="flex items-center gap-3 px-4 py-2.5">
                        <FileText className="h-5 w-5 shrink-0 text-slate-400" />
                        <div className="min-w-0 flex-1">
                          <a href={`/api/file/${d.id}`} target="_blank" rel="noopener noreferrer" className="block truncate text-sm font-medium hover:underline">{d.nome}</a>
                          <p className="text-xs text-slate-500">{NOMI_ENTITA[d.tipoEntita] ?? d.tipoEntita}{d.tipoEntita !== "clienti" ? ` ${d.idEntita}` : ""} · {dataOra(d.creatoIl)}</p>
                        </div>
                        {d.tipoEntita === "pratiche" && (
                          <Link href={`/pratiche/${d.idEntita}`} aria-label="Apri la pratica" className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"><FolderOpen className="h-4 w-4" /></Link>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </Scheda>
            </div>
          )}
        </div>
      </div>

      <FinestraCliente
        aperta={modifica}
        onChiudi={() => setModifica(false)}
        iniziale={{ ...c, contatti: c.contatti.map((k: any) => ({ id: k.id, nome: k.nome, ruolo: k.ruolo, telefono: k.telefono, email: k.email })) }}
        onSalvato={() => qc.invalidateQueries({ queryKey: ["cliente", id] })}
      />
    </div>
  );
}
