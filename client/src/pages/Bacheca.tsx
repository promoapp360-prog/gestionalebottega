// Bacheca (home): riquadri permessi al ruolo, ognuno porta alla sua sezione.
import type { ReactNode } from "react";
import { Link } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlarmClock, CalendarClock, ChevronRight, ClipboardList, Coins, FileText, HardHat, Plus, CheckCircle2,
} from "lucide-react";
import { api } from "@/lib/api";
import { useSessione } from "@/lib/sessione";
import { Barra, Caricamento, Errore, Etichetta, cx, useToast } from "@/components/ui";
import { data as fmtData, dataOra as fmtDataOra, euro } from "@shared/formati";

interface DatiBacheca {
  nome: string;
  oggi: string;
  saluto: string;
  pratiche?: { totale: number; stati: { stato: string; etichetta: string; n: number }[]; voci: { id: number; titolo: string; cliente: string; stato: string; statoEtichetta: string }[] };
  preventivi?: { aperti: number; stati: { stato: string; etichetta: string; n: number }[] };
  cantieri?: { totale: number; inRitardo: number; voci: { id: number; nome: string; cliente: string; fase: string | null; avanzamento: number; ritardo: number; finePrevista: string | null }[] };
  scadenze?: { totale: number; scadute: number; voci: { chiave: string; tipo: string; descrizione: string; oggetto: string; data: string; giorni: number; stato: string; link: string }[] };
  rate?: { totale: number; totaleScadute: number; numero: number; voci: { id: number; cantiereId: number; cantiere: string; descrizione: string; importo: number; data: string; scaduta: boolean }[] };
  promemoria?: { voci: { id: number; testo: string; dataOra: string; inRitardo: boolean; cliente: string | null; cantiere: string | null }[] };
}

const COLORE_STATO_PREVENTIVO: Record<string, string> = {
  da_fare: "bg-slate-400", in_esecuzione: "bg-brand-400", da_mandare: "bg-amber-400", consegnati: "bg-sky-500",
  revisione_firma: "bg-violet-500", accettato: "bg-emerald-500", rifiutato: "bg-red-400",
};

function Riquadro({ titolo, icona, href, conteggio, nota, children, className }: {
  titolo: string; icona: ReactNode; href: string; conteggio?: ReactNode; nota?: ReactNode; children: ReactNode; className?: string;
}) {
  return (
    <section className={cx("scheda flex flex-col overflow-hidden", className)}>
      <Link href={href} className="group flex items-center gap-3 border-b border-slate-100 px-4 py-3 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-900/40 dark:text-brand-200">{icona}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{titolo}</span>
          {nota && <span className="block truncate text-xs text-slate-500 dark:text-slate-400">{nota}</span>}
        </span>
        {conteggio !== undefined && <span className="text-2xl font-bold tabular-nums text-slate-800 dark:text-slate-100">{conteggio}</span>}
        <ChevronRight className="h-5 w-5 shrink-0 text-slate-300 group-hover:text-slate-500" aria-hidden />
      </Link>
      <div className="flex-1">{children}</div>
    </section>
  );
}

function Vuota({ testo }: { testo: string }) {
  return (
    <p className="flex items-center gap-2 px-4 py-5 text-sm text-slate-500 dark:text-slate-400">
      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" aria-hidden /> {testo}
    </p>
  );
}

function RigaLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <li>
      <Link href={href} className="flex min-h-[48px] items-center gap-3 px-4 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/50">{children}</Link>
    </li>
  );
}

function giorniTesto(g: number) {
  if (g < 0) return g === -1 ? "scaduta ieri" : `scaduta da ${-g} giorni`;
  if (g === 0) return "scade oggi";
  if (g === 1) return "scade domani";
  return `tra ${g} giorni`;
}

export default function Bacheca() {
  const { utente } = useSessione();
  const toast = useToast();
  const qc = useQueryClient();
  const q = useQuery<DatiBacheca>({ queryKey: ["bacheca"], queryFn: () => api.get("/api/bacheca"), refetchOnWindowFocus: true });
  const d = q.data;

  const segnaFatto = async (id: number) => {
    try {
      await api.patch(`/api/promemoria/${id}`, { fatto: true });
      toast.ok("Promemoria fatto");
      qc.invalidateQueries({ queryKey: ["bacheca"] });
      qc.invalidateQueries({ queryKey: ["promemoria"] });
    } catch (e) {
      toast.errore(e);
    }
  };

  const giornoEsteso = new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date());

  return (
    <div>
      <div className="mb-5 overflow-hidden rounded-2xl bg-gradient-to-br from-brand-500 to-brand-700 px-5 py-6 text-white shadow-sm sm:px-7 sm:py-8">
        <p className="text-sm font-medium capitalize text-brand-100">{giornoEsteso}</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">{d?.saluto ?? "Ciao"}, {d?.nome ?? utente?.nome}</h1>
        <p className="mt-1 text-sm text-brand-100">Ecco cosa c'è da fare oggi.</p>
        {d && (
          <div className="mt-4 flex flex-wrap gap-2 text-sm">
            {d.promemoria && <Link href="/promemoria" className="rounded-full bg-white/15 px-3 py-1.5 hover:bg-white/25">{d.promemoria.voci.length} promemoria</Link>}
            {d.cantieri && <Link href="/cantieri" className="rounded-full bg-white/15 px-3 py-1.5 hover:bg-white/25">{d.cantieri.totale} cantieri attivi</Link>}
            {d.scadenze && d.scadenze.scadute > 0 && <span className="rounded-full bg-red-500/90 px-3 py-1.5">{d.scadenze.scadute} scadenze superate</span>}
          </div>
        )}
      </div>

      {q.isLoading && <Caricamento />}
      <Errore errore={q.error} />

      {d && (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {d.promemoria && (
            <Riquadro titolo="Promemoria di oggi" icona={<AlarmClock className="h-5 w-5" />} href="/promemoria" conteggio={d.promemoria.voci.length}>
              {d.promemoria.voci.length === 0 ? (
                <div className="flex items-center justify-between gap-2 px-4 py-4">
                  <span className="text-sm text-slate-500">Niente in programma per oggi.</span>
                  <Link href="/promemoria?nuovo=1" className="inline-flex min-h-[44px] items-center gap-1 rounded-lg px-3 text-sm font-medium text-brand-600 hover:bg-brand-50 dark:text-brand-300 dark:hover:bg-brand-900/30">
                    <Plus className="h-4 w-4" /> Nuovo
                  </Link>
                </div>
              ) : (
                <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                  {d.promemoria.voci.map((p) => (
                    <li key={p.id} className="flex items-start gap-3 px-4 py-2.5">
                      <button
                        type="button"
                        aria-label="Segna come fatto"
                        title="Segna come fatto"
                        onClick={() => segnaFatto(p.id)}
                        className="-m-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-400 hover:text-emerald-600"
                      >
                        <span className="h-5 w-5 rounded-full border-2 border-current" />
                      </button>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium">{p.testo}</p>
                        <p className={cx("text-xs", p.inRitardo ? "text-red-600" : "text-slate-500")}>
                          {p.inRitardo ? `In ritardo · ${fmtDataOra(p.dataOra)}` : `Ore ${fmtDataOra(p.dataOra).slice(-5)}`}
                          {p.cliente && ` · ${p.cliente}`}
                          {p.cantiere && ` · ${p.cantiere}`}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Riquadro>
          )}

          {d.pratiche && (
            <Riquadro titolo="Pratiche da lavorare" icona={<ClipboardList className="h-5 w-5" />} href="/pratiche" conteggio={d.pratiche.totale}>
              <div className="flex flex-wrap gap-1.5 px-4 pt-3">
                {d.pratiche.stati.filter((s) => s.n > 0).map((s) => <Etichetta key={s.stato} colore={s.stato === "ufficio_tecnico" ? "giallo" : "blu"}>{s.etichetta}: {s.n}</Etichetta>)}
              </div>
              {d.pratiche.voci.length === 0 ? <Vuota testo="Nessuna pratica in attesa." /> : (
                <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
                  {d.pratiche.voci.map((p) => (
                    <RigaLink key={p.id} href={`/pratiche/${p.id}`}>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{p.titolo}</p>
                        <p className="truncate text-xs text-slate-500">{p.cliente || "Cliente non indicato"}</p>
                      </div>
                      <Etichetta colore={p.stato === "ufficio_tecnico" ? "giallo" : "grigio"} className="shrink-0">{p.statoEtichetta}</Etichetta>
                    </RigaLink>
                  ))}
                </ul>
              )}
            </Riquadro>
          )}

          {d.preventivi && (
            <Riquadro titolo="Preventivi per stato" icona={<FileText className="h-5 w-5" />} href="/preventivi" conteggio={d.preventivi.aperti} nota="aperti (esclusi accettati e rifiutati)">
              <ul className="space-y-2.5 px-4 py-4">
                {d.preventivi.stati.map((s) => {
                  const max = Math.max(1, ...d.preventivi!.stati.map((x) => x.n));
                  return (
                    <li key={s.stato}>
                      <Link href="/preventivi" className="block">
                        <div className="mb-1 flex items-center justify-between text-sm">
                          <span>{s.etichetta}</span>
                          <span className="font-semibold tabular-nums">{s.n}</span>
                        </div>
                        <Barra valore={(s.n / max) * 100} colore={COLORE_STATO_PREVENTIVO[s.stato]} />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </Riquadro>
          )}

          {d.cantieri && (
            <Riquadro
              titolo="Cantieri attivi"
              icona={<HardHat className="h-5 w-5" />}
              href="/cantieri"
              conteggio={d.cantieri.totale}
              nota={d.cantieri.inRitardo ? `${d.cantieri.inRitardo} in ritardo` : "nessuno in ritardo"}
              className="md:col-span-2 xl:col-span-1"
            >
              {d.cantieri.voci.length === 0 ? <Vuota testo={utente?.ruolo === "tecnico_cantiere" ? "Non hai cantieri attivi assegnati." : "Nessun cantiere attivo."} /> : (
                <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                  {d.cantieri.voci.map((k) => (
                    <RigaLink key={k.id} href={`/cantieri/${k.id}`}>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-sm font-medium">{k.nome}</p>
                          {k.ritardo > 0
                            ? <Etichetta colore="rosso" className="shrink-0">{k.ritardo} {k.ritardo === 1 ? "giorno" : "giorni"} di ritardo</Etichetta>
                            : <span className="shrink-0 text-xs text-slate-500">{k.finePrevista ? `fine ${fmtData(k.finePrevista)}` : ""}</span>}
                        </div>
                        <p className="truncate text-xs text-slate-500">{[k.cliente, k.fase].filter(Boolean).join(" · ")}</p>
                        <div className="mt-1.5 flex items-center gap-2">
                          <Barra valore={k.avanzamento} colore={k.ritardo > 0 ? "bg-red-500" : "bg-brand-500"} />
                          <span className="w-10 shrink-0 text-right text-xs font-semibold tabular-nums">{k.avanzamento}%</span>
                        </div>
                      </div>
                    </RigaLink>
                  ))}
                </ul>
              )}
            </Riquadro>
          )}

          {d.scadenze && (
            <Riquadro
              titolo="Scadenze entro 60 giorni"
              icona={<CalendarClock className="h-5 w-5" />}
              href={d.scadenze.voci[0]?.link ?? "/"}
              conteggio={d.scadenze.totale}
              nota={d.scadenze.scadute ? `${d.scadenze.scadute} già scadute` : "documenti, mezzi, attrezzature, DURC, visite"}
            >
              {d.scadenze.voci.length === 0 ? <Vuota testo="Tutto in regola per i prossimi 60 giorni." /> : (
                <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                  {d.scadenze.voci.map((s) => (
                    <RigaLink key={s.chiave} href={s.link}>
                      <span className={cx("h-2.5 w-2.5 shrink-0 rounded-full", s.stato === "scaduto" ? "bg-red-500" : s.stato === "entro30" ? "bg-amber-500" : "bg-yellow-300")} aria-hidden />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{s.tipo}{s.descrizione ? ` · ${s.descrizione}` : ""}</p>
                        <p className="truncate text-xs text-slate-500">{s.oggetto}</p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-sm tabular-nums">{fmtData(s.data)}</p>
                        <p className={cx("text-xs", s.giorni < 0 ? "font-medium text-red-600" : "text-slate-500")}>{giorniTesto(s.giorni)}</p>
                      </div>
                    </RigaLink>
                  ))}
                </ul>
              )}
            </Riquadro>
          )}

          {d.rate && (
            <Riquadro titolo="Rate da incassare (30 giorni)" icona={<Coins className="h-5 w-5" />} href="/cantieri" conteggio={d.rate.numero} nota={`Totale ${euro(d.rate.totale)}`}>
              {d.rate.totaleScadute > 0 && (
                <p className="mx-4 mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">Già scadute: <strong>{euro(d.rate.totaleScadute)}</strong></p>
              )}
              {d.rate.voci.length === 0 ? <Vuota testo="Nessuna rata da incassare nei prossimi 30 giorni." /> : (
                <ul className="mt-1 divide-y divide-slate-100 dark:divide-slate-800">
                  {d.rate.voci.map((r) => (
                    <RigaLink key={r.id} href={`/cantieri/${r.cantiereId}?scheda=economica`}>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{r.cantiere}</p>
                        <p className="truncate text-xs text-slate-500">{r.descrizione}</p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-sm font-semibold tabular-nums">{euro(r.importo)}</p>
                        <p className={cx("text-xs", r.scaduta ? "font-medium text-red-600" : "text-slate-500")}>{r.scaduta ? "scaduta il " : ""}{fmtData(r.data)}</p>
                      </div>
                    </RigaLink>
                  ))}
                </ul>
              )}
            </Riquadro>
          )}
        </div>
      )}
    </div>
  );
}
