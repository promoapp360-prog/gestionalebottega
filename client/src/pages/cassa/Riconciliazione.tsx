import { useState } from "react";
import { CheckCircle2, Link2, Search, Undo2 } from "lucide-react";
import { api, useDato } from "@/lib/api";
import { Avviso, Caricamento, Errore, Etichetta, Finestra, Interruttore, Pulsante, Scheda, Vuoto, useConferma, useToast } from "@/components/ui";
import { data as fData, euro } from "@shared/formati";
import { Importo, useAggiornaCassa } from "./comuni";

interface Proposta { tipo: "rata" | "fattura"; id: number; descrizione: string; data: string | null; importo: number; cantiere: string | null; giorni: number; compatibile: boolean }

function distanza(p: Proposta) {
  if (p.giorni >= 999) return "senza data";
  if (p.giorni === 0) return "stesso giorno";
  return `${p.giorni} ${p.giorni === 1 ? "giorno" : "giorni"} di distanza`;
}

function RigaProposta({ p, onAbbina }: { p: Proposta; onAbbina: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-700">
      <div className="min-w-0 flex-1">
        <p className="break-words text-sm font-medium">{p.descrizione}</p>
        <p className="text-xs text-slate-500">
          {euro(p.importo)} · {p.data ? `prevista ${fData(p.data)}` : "senza data"} · {distanza(p)}{p.cantiere ? ` · ${p.cantiere}` : ""}
        </p>
        {!p.compatibile && <Etichetta colore="giallo" className="mt-1">Importo diverso</Etichetta>}
      </div>
      <Pulsante piccolo variante={p.compatibile ? "successo" : "secondario"} icona={<Link2 className="h-4 w-4" />} onClick={onAbbina}>Abbina</Pulsante>
    </div>
  );
}

export function Riconciliazione() {
  const [soloConProposta, setSoloConProposta] = useState(true);
  const q = useDato<any>(`/api/cassa/riconciliazione${soloConProposta ? "?soloConProposta=1" : ""}`, ["cassa", "riconciliazione", soloConProposta]);
  const toast = useToast();
  const conferma = useConferma();
  const aggiorna = useAggiornaCassa();
  const [cerca, setCerca] = useState<any | null>(null);
  const tutte = useDato<any>(cerca ? `/api/cassa/movimenti/${cerca.id}/proposte?tutte=1` : null, ["cassa", "proposte", cerca?.id]);

  const abbina = async (m: any, p: Proposta) => {
    const cosa = p.tipo === "rata" ? "la rata diventerà Pagata" : Number(m.importo) > 0 ? "la fattura risulterà incassata" : "la fattura risulterà pagata";
    const ok = await conferma({
      titolo: "Confermi l'abbinamento?",
      testo: (
        <div className="space-y-2">
          <p>Movimento del <strong>{fData(m.data)}</strong>: {m.descrizione || "senza descrizione"} (<strong>{euro(m.importo)}</strong>)</p>
          <p>con <strong>{p.descrizione}</strong> ({euro(p.importo)}).</p>
          <p>Dopo la conferma {cosa} con data {fData(m.data)}. Potrai annullare l'abbinamento.</p>
          {!p.compatibile && <Avviso tipo="attenzione">Gli importi sono diversi di {euro(Math.abs(Math.abs(Number(m.importo)) - p.importo))}: abbina solo se è davvero lo stesso pagamento.</Avviso>}
        </div>
      ),
      conferma: "Abbina",
    });
    if (!ok) return;
    try {
      const r = await api.post<{ descrizione: string }>(`/api/cassa/movimenti/${m.id}/abbina`, { tipo: p.tipo, id: p.id });
      toast.ok(`Fatto: ${r.descrizione}`);
      setCerca(null);
      aggiorna();
    } catch (e) {
      toast.errore(e);
    }
  };

  const annulla = async (m: any) => {
    const ok = await conferma({
      titolo: "Annullare l'abbinamento?",
      testo: <p>Il movimento del {fData(m.data)} ({euro(m.importo)}) non sarà più collegato a <strong>{m.abbinamento}</strong>, che tornerà da pagare.</p>,
      conferma: "Annulla abbinamento", pericolo: true,
    });
    if (!ok) return;
    try {
      await api.post(`/api/cassa/movimenti/${m.id}/annulla-abbinamento`);
      toast.ok("Abbinamento annullato");
      aggiorna();
    } catch (e) {
      toast.errore(e);
    }
  };

  if (q.isLoading) return <Caricamento />;
  if (q.error) return <Errore errore={q.error} />;
  const d = q.data;

  return (
    <div className="space-y-4">
      <Avviso>
        Qui colleghi i movimenti della banca alle <strong>rate di cantiere</strong> e alle <strong>fatture</strong> aperte. Il programma propone quelle con lo stesso importo e la data più vicina; tu confermi.
        Aperte ora: {d.aperti.entrate} da incassare, {d.aperti.uscite} fatture da pagare.
      </Avviso>
      <Scheda titolo="Movimenti da abbinare" azioni={<Interruttore etichetta="Solo con proposta" checked={soloConProposta} onChange={setSoloConProposta} />}>
        {!d.nonAbbinati.length ? (
          <Vuoto icona={<CheckCircle2 className="h-6 w-6" />} titolo={soloConProposta ? "Nessuna proposta di abbinamento" : "Tutti i movimenti sono abbinati"}
            testo={soloConProposta ? "Non ci sono movimenti che corrispondono per importo a rate o fatture aperte. Togli il filtro per abbinare a mano." : undefined} />
        ) : (
          <ul className="space-y-4">
            {d.nonAbbinati.map((m: any) => (
              <li key={m.id} className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="break-words font-medium">{m.descrizione || "Senza descrizione"}</p>
                    <p className="text-xs text-slate-500">{fData(m.data)} · {m.conto}{m.categoria ? ` · ${m.categoria}` : ""}</p>
                  </div>
                  <Importo valore={m.importo} segno grassetto className="text-lg" />
                </div>
                <div className="mt-3 space-y-2">
                  {m.proposte.length ? m.proposte.map((p: Proposta) => <RigaProposta key={`${p.tipo}-${p.id}`} p={p} onAbbina={() => abbina(m, p)} />)
                    : <p className="text-sm text-slate-500">Nessuna rata o fattura con lo stesso importo.</p>}
                  <Pulsante piccolo variante="fantasma" icona={<Search className="h-4 w-4" />} onClick={() => setCerca(m)}>Cerca tra tutte le {Number(m.importo) > 0 ? "rate e fatture emesse" : "fatture ricevute"}</Pulsante>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Scheda>

      <Scheda titolo="Abbinamenti recenti" corpo={false}>
        {!d.abbinati.length ? <p className="p-4 text-sm text-slate-500">Nessun movimento abbinato.</p> : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {d.abbinati.map((m: any) => (
              <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-medium">{m.descrizione || "Senza descrizione"}</p>
                  <p className="text-xs text-slate-500">{fData(m.data)} · {m.conto}</p>
                  <Etichetta colore="verde" className="mt-1"><Link2 className="mr-1 h-3 w-3" />{m.abbinamento}</Etichetta>
                </div>
                <Importo valore={m.importo} segno />
                <Pulsante piccolo variante="secondario" icona={<Undo2 className="h-4 w-4" />} onClick={() => annulla(m)}>Annulla</Pulsante>
              </li>
            ))}
          </ul>
        )}
      </Scheda>

      <Finestra aperta={!!cerca} onChiudi={() => setCerca(null)} titolo="Scegli a cosa abbinare" larga>
        {cerca && (
          <div className="space-y-3">
            <p className="text-sm">Movimento del <strong>{fData(cerca.data)}</strong>: {cerca.descrizione || "senza descrizione"} · <Importo valore={cerca.importo} segno grassetto /></p>
            {tutte.isLoading ? <Caricamento /> : tutte.error ? <Errore errore={tutte.error} /> : !tutte.data?.proposte?.length ? (
              <p className="text-sm text-slate-500">Non ci sono {Number(cerca.importo) > 0 ? "rate o fatture emesse da incassare" : "fatture ricevute da pagare"}.</p>
            ) : tutte.data.proposte.map((p: Proposta) => <RigaProposta key={`${p.tipo}-${p.id}`} p={p} onAbbina={() => abbina(cerca, p)} />)}
          </div>
        )}
      </Finestra>
    </div>
  );
}
