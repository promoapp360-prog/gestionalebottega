import { ArrowDownLeft, ArrowUpRight, Landmark, Link2, AlertTriangle, Wallet } from "lucide-react";
import { Avviso, Caricamento, Errore, Pulsante, Scheda, Vuoto } from "@/components/ui";
import { data as fData, euro } from "@shared/formati";
import { Cifra, Importo, NOMI_FONTI, usePanoramica, type Conto, type Voce } from "./comuni";

export function Panoramica({ vai }: { vai: (s: string) => void }) {
  const q = usePanoramica();
  if (q.isLoading) return <Caricamento />;
  if (q.error) return <Errore errore={q.error} />;
  const d = q.data;
  if (!d.conti.length) {
    return (
      <Scheda>
        <Vuoto icona={<Landmark className="h-6 w-6" />} titolo="Nessun conto"
          testo="Per iniziare aggiungi i conti correnti (e la cassa contanti) con il saldo di partenza. Poi potrai importare i movimenti dal file della banca."
          azione={<Pulsante onClick={() => vai("conti")}>Aggiungi un conto</Pulsante>} />
      </Scheda>
    );
  }
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Cifra titolo="Saldo disponibile" icona={<Wallet className="h-4 w-4" />} valore={euro(d.saldo)} colore={d.saldo < 0 ? "rosso" : "blu"}
          nota={`Somma di ${d.conti.length} ${d.conti.length === 1 ? "conto" : "conti"}`} />
        <Cifra titolo="Entrate prossimi 30 giorni" icona={<ArrowDownLeft className="h-4 w-4" />} valore={euro(d.prossimi30.entrate)} colore="verde"
          nota="Rate e fatture emesse da incassare" />
        <Cifra titolo="Uscite prossimi 30 giorni" icona={<ArrowUpRight className="h-4 w-4" />} valore={euro(d.prossimi30.uscite)} colore="rosso"
          nota="Fatture da pagare, costi di cantiere e fissi" />
        <Cifra titolo="Saldo stimato tra 30 giorni" valore={euro(d.saldoTra30)} colore={d.saldoTra30 < 0 ? "rosso" : "blu"}
          nota="Comprese le voci già scadute" />
      </div>

      {(d.scadute.nEntrate > 0 || d.scadute.nUscite > 0) && (
        <Avviso tipo="attenzione">
          {d.scadute.nEntrate > 0 && <>Ci sono <strong>{d.scadute.nEntrate}</strong> incassi scaduti o senza data ({euro(d.scadute.entrate)}). </>}
          {d.scadute.nUscite > 0 && <>Ci sono <strong>{d.scadute.nUscite}</strong> pagamenti scaduti o senza data ({euro(d.scadute.uscite)}). </>}
          <button className="font-medium underline" onClick={() => vai("previsioni")}>Vedi l'elenco</button>
        </Avviso>
      )}
      {d.conProposta > 0 && (
        <Avviso>
          <strong>{d.conProposta}</strong> movimenti della banca sembrano corrispondere a rate o fatture aperte.{" "}
          <button className="font-medium underline" onClick={() => vai("riconciliazione")}>Abbinali ora</button>
        </Avviso>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Scheda titolo="Conti" azioni={<Pulsante piccolo variante="secondario" onClick={() => vai("conti")}>Gestisci</Pulsante>} corpo={false}>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {d.conti.map((c: Conto) => (
              <li key={c.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate font-medium">{c.nome}</p>
                  <p className="truncate text-xs text-slate-500">{[c.banca, c.ultimoMovimento && `ultimo movimento ${fData(c.ultimoMovimento)}`].filter(Boolean).join(" · ") || "Nessun movimento"}</p>
                </div>
                <Importo valore={c.saldo} grassetto />
              </li>
            ))}
          </ul>
        </Scheda>

        <Scheda titolo="In arrivo nei prossimi 30 giorni" azioni={<Pulsante piccolo variante="secondario" onClick={() => vai("previsioni")}>Tutto</Pulsante>} corpo={false}>
          {d.prossimi30.voci.length === 0 ? (
            <p className="p-4 text-sm text-slate-500">Nessuna entrata o uscita prevista nei prossimi 30 giorni.</p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {d.prossimi30.voci.map((v: Voce & { segno: number }, i: number) => (
                <li key={`${v.fonte}-${v.id}-${i}`} className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{v.descrizione}</p>
                    <p className="truncate text-xs text-slate-500">{fData(v.data)} · {NOMI_FONTI[v.fonte]}{v.cantiere ? ` · ${v.cantiere}` : ""}</p>
                  </div>
                  <Importo valore={v.segno * v.importo} segno />
                </li>
              ))}
            </ul>
          )}
        </Scheda>
      </div>

      {d.movimentiNonAbbinati > 0 && (
        <p className="flex items-center gap-2 text-sm text-slate-500"><Link2 className="h-4 w-4" />{d.movimentiNonAbbinati} movimenti non ancora abbinati a rate o fatture (è normale per spese varie, commissioni, stipendi).</p>
      )}
      {d.saldo < 0 && <p className="flex items-center gap-2 text-sm text-red-600"><AlertTriangle className="h-4 w-4" />Il saldo complessivo è negativo.</p>}
    </div>
  );
}
