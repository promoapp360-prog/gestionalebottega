// Resoconto dei contatti: quanti ne porta ogni provenienza e campagna, quanti diventano clienti e lavori.
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useParametro } from "@/lib/url";
import { FONTI_CONTATTO, etichetta } from "@shared/costanti";
import { euro, numero, perc } from "@shared/formati";
import { Barra, Caricamento, Errore, Scheda, Vuoto } from "@/components/ui";
import { BarChart3 } from "lucide-react";

interface Riga {
  fonte: string; campagna: string; totale: number; lavorati: number; aperti: number; clienti: number; persi: number;
  lavori: number; valore: number | null; oreRisposta: number | null;
}
interface Dati { giorni: number; vediValore: boolean; righe: Riga[]; motivi: { motivo: string; n: number }[] }

const PERIODI = [["30", "Ultimi 30 giorni"], ["90", "Ultimi 90 giorni"], ["365", "Ultimo anno"], ["0", "Da sempre"]] as const;
const quota = (parte: number, tutto: number) => (tutto ? (parte / tutto) * 100 : 0);

function tempo(ore: number | null) {
  if (ore === null || ore === undefined) return "—";
  if (ore < 1) return `${Math.max(1, Math.round(ore * 60))} min`;
  if (ore < 48) return `${numero(ore, 0)} ore`;
  return `${numero(ore / 24, 0)} giorni`;
}

function Riquadro({ titolo, valore, nota }: { titolo: string; valore: string; nota?: string }) {
  return (
    <div className="scheda p-3">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{titolo}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums">{valore}</p>
      {nota && <p className="text-xs text-slate-500">{nota}</p>}
    </div>
  );
}

export function Resoconto() {
  const [giorni, setGiorni] = useParametro("periodo", "90");
  const q = useQuery<Dati>({ queryKey: ["contatti", "resoconto", giorni], queryFn: () => api.get(`/api/contatti/resoconto?giorni=${giorni}`) });
  const d = q.data;
  const somma = (k: "totale" | "lavorati" | "clienti" | "persi" | "lavori") => (d?.righe ?? []).reduce((t, r) => t + r[k], 0);
  const totale = somma("totale");
  const conTempo = (d?.righe ?? []).filter((r) => r.oreRisposta !== null && r.lavorati > 0);
  const oreMedie = conTempo.length ? conTempo.reduce((t, r) => t + r.oreRisposta! * r.lavorati, 0) / conTempo.reduce((t, r) => t + r.lavorati, 0) : null;
  const valore = (d?.righe ?? []).reduce((t, r) => t + (r.valore ?? 0), 0);

  return (
    <div className="space-y-4">
      <select className="campo sm:w-56" value={giorni} onChange={(e) => setGiorni(e.target.value)} aria-label="Periodo">
        {PERIODI.map(([v, et]) => <option key={v} value={v}>{et}</option>)}
      </select>

      {q.isLoading && <Caricamento />}
      <Errore errore={q.error} />

      {d && totale === 0 && <Vuoto icona={<BarChart3 className="h-6 w-6" />} titolo="Nessun contatto nel periodo" testo="Scegli un periodo più lungo, oppure aspetta i primi contatti dalle campagne." />}

      {d && totale > 0 && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Riquadro titolo="Contatti ricevuti" valore={String(totale)} nota={`${somma("lavorati")} già lavorati`} />
            <Riquadro titolo="Diventati clienti" valore={String(somma("clienti"))} nota={`${perc(quota(somma("clienti"), totale))} dei contatti`} />
            <Riquadro titolo="Lavori acquisiti" valore={String(somma("lavori"))} nota={d.vediValore && valore ? euro(valore) : "contatti arrivati al cantiere"} />
            <Riquadro titolo="Tempo di risposta" valore={tempo(oreMedie)} nota="in media, dall'arrivo al primo contatto" />
          </div>

          <Scheda titolo="Per provenienza e campagna" corpo={false}>
            <div className="scorri-x overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <thead>
                  <tr className="border-b border-slate-100 text-left text-xs uppercase tracking-wide text-slate-500 dark:border-slate-800">
                    <th className="px-4 py-2 font-medium">Provenienza</th>
                    <th className="px-2 py-2 text-right font-medium">Contatti</th>
                    <th className="px-2 py-2 text-right font-medium">Da seguire</th>
                    <th className="px-2 py-2 text-right font-medium">Clienti</th>
                    <th className="px-2 py-2 text-right font-medium">Persi</th>
                    <th className="px-2 py-2 text-right font-medium">Lavori</th>
                    {d.vediValore && <th className="px-2 py-2 text-right font-medium">Valore lavori</th>}
                    <th className="px-4 py-2 font-medium">Diventano clienti</th>
                  </tr>
                </thead>
                <tbody>
                  {d.righe.map((r) => (
                    <tr key={`${r.fonte}|${r.campagna}`} className="border-b border-slate-100 last:border-0 dark:border-slate-800">
                      <td className="px-4 py-2">
                        <p className="font-medium">{r.fonte === "meta" ? r.campagna : etichetta(FONTI_CONTATTO, r.fonte)}</p>
                        {r.fonte === "meta" && <p className="text-xs text-slate-500">Campagna Facebook / Instagram</p>}
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums">{r.totale}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{r.aperti}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{r.clienti}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{r.persi}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{r.lavori}</td>
                      {d.vediValore && <td className="px-2 py-2 text-right tabular-nums">{r.valore ? euro(r.valore) : "—"}</td>}
                      <td className="px-4 py-2">
                        <div className="flex items-center gap-2">
                          <div className="w-24"><Barra valore={quota(r.clienti, r.totale)} colore="bg-emerald-500" /></div>
                          <span className="tabular-nums text-slate-600 dark:text-slate-300">{perc(quota(r.clienti, r.totale))}</span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Scheda>

          {d.motivi.length > 0 && (
            <Scheda titolo="Perché si perdono">
              <ul className="space-y-2">
                {d.motivi.map((m) => (
                  <li key={m.motivo} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 text-sm">
                    <span className="truncate">{m.motivo}</span>
                    <span className="tabular-nums text-slate-500">{m.n}</span>
                    <div className="col-span-2"><Barra valore={quota(m.n, somma("persi"))} colore="bg-slate-400" /></div>
                  </li>
                ))}
              </ul>
            </Scheda>
          )}
        </>
      )}
    </div>
  );
}
