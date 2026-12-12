import { useState } from "react";
import { Link } from "wouter";
import { FileSpreadsheet, FileText } from "lucide-react";
import { scarica, useDato } from "@/lib/api";
import { LinkPdf } from "@/components/Comuni";
import { Caricamento, Errore, Pulsante, Scelta, Scheda } from "@/components/ui";
import { STATI_CANTIERE, etichetta } from "@shared/costanti";
import { euro, mese as fMese, perc } from "@shared/formati";
import { Cifra, Importo } from "./comuni";

export function Rendiconto() {
  const corrente = new Date().getFullYear();
  const [anno, setAnno] = useState(String(corrente));
  const q = useDato<any>(`/api/cassa/rendiconto?anno=${anno}`, ["cassa", "rendiconto", anno]);
  const anni = Array.from({ length: 8 }, (_, i) => String(corrente + 1 - i)).map((a) => ({ valore: a, etichetta: a }));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Scelta etichetta="Anno" vuota={false} opzioni={anni} value={anno} onChange={(e) => setAnno(e.target.value)} className="w-40" />
        <div className="flex flex-wrap gap-2">
          <Pulsante variante="secondario" icona={<FileSpreadsheet className="h-4 w-4" />} onClick={() => scarica(`/api/cassa/rendiconto/excel?anno=${anno}`)}>Excel</Pulsante>
          <LinkPdf href={`/api/cassa/rendiconto/pdf?anno=${anno}`}><FileText className="h-4 w-4" /> PDF</LinkPdf>
        </div>
      </div>
      {q.isLoading ? <Caricamento /> : q.error ? <Errore errore={q.error} /> : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Cifra titolo="Ricavi" valore={euro(q.data.totali.ricavi)} colore="verde" />
            <Cifra titolo="Spese di cantiere" valore={euro(q.data.totali.speseCantiere)} colore="rosso" />
            <Cifra titolo="Costi fissi" valore={euro(q.data.totali.costiFissi)} colore="giallo" />
            <Cifra titolo="Utile" valore={euro(q.data.totali.utile)} colore={q.data.totali.utile < 0 ? "rosso" : "blu"} nota={`Margine ${perc(q.data.marginePerc)} sui ricavi`} />
          </div>

          <Scheda titolo={`Mese per mese ${q.data.anno}`} corpo={false}>
            <ul className="divide-y divide-slate-100 dark:divide-slate-800 sm:hidden">
              {q.data.mesi.map((m: any) => (
                <li key={m.mese} className="px-4 py-3 text-sm">
                  <div className="flex justify-between font-medium"><span className="capitalize">{fMese(m.mese)}</span><Importo valore={m.utile} grassetto /></div>
                  <div className="mt-1 grid grid-cols-3 gap-1 text-xs text-slate-500">
                    <span>Ricavi<br />{euro(m.ricavi)}</span><span>Cantieri<br />{euro(m.speseCantiere)}</span><span>Fissi<br />{euro(m.costiFissi)}</span>
                  </div>
                </li>
              ))}
            </ul>
            <div className="hidden overflow-x-auto sm:block">
              <table className="tabella w-full">
                <thead><tr><th>Mese</th><th className="num">Ricavi</th><th className="num">Spese di cantiere</th><th className="num">Costi fissi</th><th className="num">Utile</th></tr></thead>
                <tbody>
                  {q.data.mesi.map((m: any) => (
                    <tr key={m.mese}>
                      <td className="capitalize">{fMese(m.mese)}</td>
                      <td className="num">{euro(m.ricavi)}</td>
                      <td className="num">{euro(m.speseCantiere)}</td>
                      <td className="num">{euro(m.costiFissi)}</td>
                      <td className="num font-semibold"><Importo valore={m.utile} /></td>
                    </tr>
                  ))}
                  <tr className="font-semibold">
                    <td>Totale</td><td className="num">{euro(q.data.totali.ricavi)}</td><td className="num">{euro(q.data.totali.speseCantiere)}</td>
                    <td className="num">{euro(q.data.totali.costiFissi)}</td><td className="num"><Importo valore={q.data.totali.utile} /></td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="border-t border-slate-100 px-4 py-2 text-xs text-slate-500 dark:border-slate-800">
              Ricavi: rate di cantiere incassate e fatture emesse incassate non collegate a una rata (imponibile). Spese di cantiere: costi segnati come pagati, alla loro data. Costi fissi: IVA esclusa, nei mesi in cui si pagano.
            </p>
          </Scheda>

          <Scheda titolo="Margine per cantiere" corpo={false}>
            {!q.data.cantieri.length ? <p className="p-4 text-sm text-slate-500">Nessun cantiere con importi o costi.</p> : (
              <>
                <ul className="divide-y divide-slate-100 dark:divide-slate-800 md:hidden">
                  {q.data.cantieri.map((c: any) => (
                    <li key={c.id} className="px-4 py-3 text-sm">
                      <div className="flex justify-between gap-2"><Link href={`/cantieri/${c.id}`} className="font-medium text-brand-600">{c.nome}</Link><span className="font-semibold">{perc(c.marginePrevistoPerc)}</span></div>
                      <div className="mt-1 grid grid-cols-2 gap-1 text-xs text-slate-500">
                        <span>Importo {euro(c.importoAggiornato)}</span><span>Costi previsti {euro(c.costiPrevisti)}</span>
                        <span>Utile previsto <Importo valore={c.utilePrevisto} /></span><span>Utile realizzato <Importo valore={c.utileRealizzato} /></span>
                      </div>
                    </li>
                  ))}
                </ul>
                <div className="hidden overflow-x-auto md:block">
                  <table className="tabella w-full">
                    <thead><tr><th>Cantiere</th><th>Stato</th><th className="num">Importo aggiornato</th><th className="num">Costi previsti</th><th className="num">Utile previsto</th><th className="num">Margine</th><th className="num">Incassato</th><th className="num">Costi pagati</th><th className="num">Utile realizzato</th></tr></thead>
                    <tbody>
                      {q.data.cantieri.map((c: any) => (
                        <tr key={c.id}>
                          <td><Link href={`/cantieri/${c.id}`} className="text-brand-600 hover:underline">{c.nome}</Link></td>
                          <td>{etichetta(STATI_CANTIERE, c.stato)}</td>
                          <td className="num">{euro(c.importoAggiornato)}</td>
                          <td className="num">{euro(c.costiPrevisti)}</td>
                          <td className="num"><Importo valore={c.utilePrevisto} /></td>
                          <td className="num font-semibold">{perc(c.marginePrevistoPerc)}</td>
                          <td className="num">{euro(c.incassato)}</td>
                          <td className="num">{euro(c.costiPagati)}</td>
                          <td className="num"><Importo valore={c.utileRealizzato} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </Scheda>
        </>
      )}
    </div>
  );
}
