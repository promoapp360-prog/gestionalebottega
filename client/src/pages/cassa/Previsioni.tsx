import { useState } from "react";
import { Link } from "wouter";
import { useDato } from "@/lib/api";
import { Caricamento, Errore, Etichetta, Scelta, Scheda } from "@/components/ui";
import { data as fData, euro } from "@shared/formati";
import { Cifra, Importo, NOMI_FONTI, type Voce } from "./comuni";

const PERIODI = [
  { valore: "30", etichetta: "Prossimi 30 giorni" },
  { valore: "90", etichetta: "Prossimi 3 mesi" },
  { valore: "180", etichetta: "Prossimi 6 mesi" },
  { valore: "365", etichetta: "Prossimi 12 mesi" },
];

function Elenco({ voci, segno, vuoto }: { voci: Voce[]; segno: 1 | -1; vuoto: string }) {
  if (!voci.length) return <p className="p-4 text-sm text-slate-500">{vuoto}</p>;
  return (
    <ul className="divide-y divide-slate-100 dark:divide-slate-800">
      {voci.map((v, i) => (
        <li key={`${v.fonte}-${v.id}-${i}`} className="flex items-start justify-between gap-3 px-4 py-2.5">
          <div className="min-w-0">
            <p className="break-words text-sm font-medium">{v.descrizione}</p>
            <p className="text-xs text-slate-500">
              {v.data ? fData(v.data) : "senza data"} · {NOMI_FONTI[v.fonte]}
              {v.cantiere && <> · {v.cantiereId ? <Link href={`/cantieri/${v.cantiereId}`} className="hover:underline">{v.cantiere}</Link> : v.cantiere}</>}
            </p>
            {v.scaduta && <Etichetta colore="rosso" className="mt-1">{v.data ? "Scaduta" : "Senza data"}</Etichetta>}
          </div>
          <Importo valore={segno * v.importo} segno />
        </li>
      ))}
    </ul>
  );
}

export function Previsioni() {
  const [giorni, setGiorni] = useState("90");
  const q = useDato<any>(`/api/cassa/previsioni?giorni=${giorni}`, ["cassa", "previsioni", giorni]);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Scelta etichetta="Periodo" vuota={false} opzioni={PERIODI} value={giorni} onChange={(e) => setGiorni(e.target.value)} className="w-full sm:w-60" />
        <p className="max-w-xl text-xs text-slate-500">Le voci scadute o senza data sono sempre incluse. Una fattura emessa collegata a una rata conta una volta sola (la rata). I costi di cantiere senza data usano la consegna prevista del cantiere. I costi fissi sono IVA compresa.</p>
      </div>
      {q.isLoading ? <Caricamento /> : q.error ? <Errore errore={q.error} /> : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Cifra titolo="Entrate attese" valore={euro(q.data.totali.entrate)} colore="verde" nota={`${q.data.entrate.length} voci`} />
            <Cifra titolo="Uscite previste" valore={euro(q.data.totali.uscite)} colore="rosso" nota={`${q.data.uscite.length} voci`} />
            <Cifra titolo="Differenza" valore={euro(q.data.totali.netto)} colore={q.data.totali.netto < 0 ? "rosso" : "blu"} nota={`fino al ${fData(q.data.fine)}`} />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Scheda titolo="Entrate attese" corpo={false}>
              <Elenco voci={q.data.entrate} segno={1} vuoto="Nessuna rata di cantiere o fattura emessa da incassare nel periodo." />
            </Scheda>
            <Scheda titolo="Uscite previste" corpo={false}>
              <Elenco voci={q.data.uscite} segno={-1} vuoto="Nessuna fattura, costo di cantiere o costo fisso da pagare nel periodo." />
            </Scheda>
          </div>
        </>
      )}
    </div>
  );
}
