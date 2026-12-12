import { useDato } from "@/lib/api";
import { Avviso, Caricamento, Errore, Scheda } from "@/components/ui";
import { euro, mese as fMese } from "@shared/formati";
import { Cifra, Importo } from "./comuni";
import { GraficoLiquidita, type MeseGrafico } from "./GraficoLiquidita";

export function Proiezione() {
  const q = useDato<any>("/api/cassa/proiezione?mesi=12", ["cassa", "proiezione"]);
  if (q.isLoading) return <Caricamento />;
  if (q.error) return <Errore errore={q.error} />;
  const d = q.data;
  const mesi: (MeseGrafico & { saldoIniziale: number })[] = d.mesi;
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Cifra titolo="Saldo di oggi" valore={euro(d.saldoIniziale)} colore={d.saldoIniziale < 0 ? "rosso" : "blu"} nota={`${d.numeroConti} conti`} />
        <Cifra titolo="Entrate attese (12 mesi)" valore={euro(d.totali.entrate)} colore="verde" />
        <Cifra titolo="Uscite + costi fissi (12 mesi)" valore={euro(d.totali.uscite + d.totali.costiFissi)} colore="rosso" nota={`di cui costi fissi ${euro(d.totali.costiFissi)}`} />
        <Cifra titolo={`Saldo a fine ${fMese(mesi[mesi.length - 1].mese)}`} valore={euro(d.saldoFinale)} colore={d.saldoFinale < 0 ? "rosso" : "blu"}
          nota={d.meseMinimo ? `Punto più basso: ${euro(d.meseMinimo.saldo)} a ${fMese(d.meseMinimo.mese)}` : undefined} />
      </div>
      {d.primoMeseNegativo && <Avviso tipo="attenzione">Attenzione: con queste previsioni il saldo va sotto zero a <strong>{fMese(d.primoMeseNegativo)}</strong>.</Avviso>}
      {d.numeroConti === 0 && <Avviso>Non ci sono conti: la proiezione parte da zero. Aggiungi i conti con il saldo per un risultato realistico.</Avviso>}

      <Scheda titolo="Andamento della liquidità">
        <GraficoLiquidita mesi={mesi} />
        <p className="mt-3 text-xs text-slate-500">
          Saldo di partenza = somma dei conti oggi. Entrate: rate di cantiere non pagate e fatture emesse non incassate alla loro data prevista.
          Uscite: fatture ricevute da pagare e costi di cantiere non pagati. Costi fissi IVA compresa nei mesi in cui si pagano.
          Le voci già scadute o senza data sono messe nel mese corrente.
        </p>
      </Scheda>

      <Scheda titolo="Mese per mese" corpo={false}>
        <ul className="divide-y divide-slate-100 dark:divide-slate-800 sm:hidden">
          {mesi.map((m) => (
            <li key={m.mese} className="px-4 py-3 text-sm">
              <div className="flex justify-between font-medium"><span className="capitalize">{fMese(m.mese)}</span><Importo valore={m.saldoFinale} grassetto /></div>
              <div className="mt-1 grid grid-cols-3 gap-1 text-xs text-slate-500">
                <span>Entrate<br /><Importo valore={m.entrate} /></span>
                <span>Uscite<br /><Importo valore={-m.uscite} /></span>
                <span>Fissi<br /><Importo valore={-m.costiFissi} /></span>
              </div>
            </li>
          ))}
        </ul>
        <div className="hidden overflow-x-auto sm:block">
          <table className="tabella w-full">
            <thead><tr><th>Mese</th><th className="num">Saldo iniziale</th><th className="num">Entrate attese</th><th className="num">Uscite previste</th><th className="num">Costi fissi</th><th className="num">Saldo finale</th></tr></thead>
            <tbody>
              {mesi.map((m) => (
                <tr key={m.mese}>
                  <td className="capitalize">{fMese(m.mese)}</td>
                  <td className="num"><Importo valore={m.saldoIniziale} /></td>
                  <td className="num text-emerald-700 dark:text-emerald-400">{euro(m.entrate)}</td>
                  <td className="num text-red-600 dark:text-red-400">{euro(m.uscite)}</td>
                  <td className="num text-amber-700 dark:text-amber-400">{euro(m.costiFissi)}</td>
                  <td className="num font-semibold"><Importo valore={m.saldoFinale} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Scheda>
    </div>
  );
}
