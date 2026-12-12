// Documenti di cantiere, vista trasversale: scelto un cliente, tutti i documenti dei suoi cantieri
// (checklist e file) filtrati per stato, con collegamento alla scheda del cantiere.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink, FileText, FolderOpen, Mail } from "lucide-react";
import { api, qs } from "@/lib/api";
import { useParametro } from "@/lib/url";
import { SceltaRisorsa } from "@/components/Campi";
import { EtichettaScadenza } from "@/components/Scadenze";
import { FinestraEmail } from "@/components/Comuni";
import { Caricamento, Errore, Etichetta, Intestazione, Pulsante, Scelta, Scheda, Vuoto, cx } from "@/components/ui";
import { STATI_DOCUMENTO, etichetta } from "@shared/costanti";
import * as F from "@shared/formati";
import { LinkCantiere } from "./comuni";

interface FileC { id: number; nome: string; tipo: string | null; creatoIl: string; categoria: string | null }
interface Doc { id: number; nome: string; stato: string; scadenza: string | null; nota: string | null; tipo: string; cartella: string | null; statoScadenza: string | null; allegati: FileC[] }
interface CantiereDoc { id: number; titolo: string; indirizzo: string | null; stato: string; conteggi: Record<string, number>; documenti: Doc[]; altriFile: FileC[] }

const COLORE_STATO: Record<string, string> = { da_completare: "rosso", in_lavorazione: "giallo", completato: "verde" };

function RigaFile({ f, scelto, onScegli }: { f: FileC; scelto: boolean; onScegli: () => void }) {
  return (
    <li className="flex items-center gap-2">
      <input type="checkbox" className="h-5 w-5 shrink-0" checked={scelto} onChange={onScegli} aria-label={`Seleziona ${f.nome}`} />
      <a href={`/api/file/${f.id}`} target="_blank" rel="noreferrer" className="flex min-h-[36px] min-w-0 flex-1 items-center gap-2 rounded px-1 text-sm hover:bg-slate-50 dark:hover:bg-slate-800">
        <FileText className="h-4 w-4 shrink-0 text-slate-400" /><span className="truncate">{f.nome}</span>
        <span className="ml-auto shrink-0 text-xs text-slate-400">{F.data(f.creatoIl)}</span>
      </a>
    </li>
  );
}

export default function DocumentiCantiere() {
  const [cliente, setCliente] = useParametro("cliente", "");
  const [stato, setStato] = useParametro("stato", "");
  const [scelti, setScelti] = useState<number[]>([]);
  const [email, setEmail] = useState(false);
  const clienteId = cliente ? Number(cliente) : null;
  const q = useQuery<{ cliente: { id: number; nome: string }; cantieri: CantiereDoc[] }>({
    queryKey: ["documenti-cantiere", clienteId, stato],
    queryFn: () => api.get(`/api/amministrazione/documenti-cantiere${qs({ clienteId, stato })}`),
    enabled: !!clienteId,
  });
  const cambia = (id: number) => setScelti((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const tuttiFile = (q.data?.cantieri ?? []).flatMap((c) => [...c.documenti.flatMap((d) => d.allegati), ...c.altriFile]);
  const fileScelti = tuttiFile.filter((f) => scelti.includes(f.id));

  return (
    <div>
      <Intestazione
        titolo="Documenti di cantiere"
        sottotitolo="Scegli un cliente per vedere tutti i documenti dei suoi cantieri."
        azioni={<Pulsante variante="secondario" icona={<Mail className="h-4 w-4" />} disabled={!fileScelti.length} onClick={() => setEmail(true)}>Invia per email{fileScelti.length ? ` (${fileScelti.length})` : ""}</Pulsante>}
      />
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-[2fr_1fr]">
        <SceltaRisorsa risorsa="clienti" etichetta="Cliente" valore={clienteId} onCambia={(id) => { setCliente(id ? String(id) : ""); setScelti([]); }} segnaposto="Cerca il cliente per nome…" />
        <Scelta etichetta="Stato del documento" vuota="Tutti gli stati" opzioni={STATI_DOCUMENTO} value={stato} onChange={(e) => setStato(e.target.value)} />
      </div>

      {!clienteId && <div className="scheda"><Vuoto icona={<FolderOpen className="h-6 w-6" />} titolo="Nessun cliente scelto" testo="Cerca il cliente qui sopra: vedrai la checklist dei documenti e tutti i file dei suoi cantieri." /></div>}
      {clienteId && q.isLoading && <Caricamento />}
      {q.error && <Errore errore={q.error} />}
      {q.data && q.data.cantieri.length === 0 && <div className="scheda"><Vuoto titolo="Nessun cantiere" testo={`${q.data.cliente.nome} non ha ancora cantieri.`} /></div>}

      <div className="space-y-4">
        {q.data?.cantieri.map((c) => (
          <Scheda key={c.id} corpo={false}
            titolo={<span className="flex flex-wrap items-center gap-2">{c.titolo}<Etichetta>{c.stato === "attivo" ? "Attivo" : c.stato === "chiuso" ? "Chiuso" : "In preparazione"}</Etichetta></span>}
            azioni={<LinkCantiere id={c.id}><span className="inline-flex min-h-[40px] items-center gap-1 text-sm font-medium">Apri il cantiere <ExternalLink className="h-4 w-4" /></span></LinkCantiere>}>
            <div className="flex flex-wrap gap-2 border-b border-slate-100 px-4 py-2 text-xs dark:border-slate-800">
              <span className="text-slate-500">{c.conteggi.totale} documenti:</span>
              <Etichetta colore="rosso">{c.conteggi.da_completare} da completare</Etichetta>
              <Etichetta colore="giallo">{c.conteggi.in_lavorazione} in lavorazione</Etichetta>
              <Etichetta colore="verde">{c.conteggi.completato} completati</Etichetta>
            </div>
            {c.documenti.length === 0 && <p className="px-4 py-4 text-sm text-slate-500">{stato ? `Nessun documento "${etichetta(STATI_DOCUMENTO, stato).toLowerCase()}".` : "Nessun documento nella checklist."}</p>}
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {c.documenti.map((d) => (
                <li key={d.id} className="px-4 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="min-w-0 flex-1 font-medium">{d.nome}{d.cartella && <span className="font-normal text-slate-500"> · {d.cartella}</span>}</p>
                    <Etichetta colore={COLORE_STATO[d.stato]}>{etichetta(STATI_DOCUMENTO, d.stato)}</Etichetta>
                    {d.scadenza && <span className="text-xs text-slate-500">scade il {F.data(d.scadenza)}</span>}
                    {d.statoScadenza && <EtichettaScadenza data={d.scadenza} />}
                  </div>
                  {d.nota && <p className="mt-1 text-sm text-slate-500">{d.nota}</p>}
                  {d.allegati.length > 0 && <ul className={cx("mt-2 space-y-1")}>{d.allegati.map((f) => <RigaFile key={f.id} f={f} scelto={scelti.includes(f.id)} onScegli={() => cambia(f.id)} />)}</ul>}
                </li>
              ))}
            </ul>
            {c.altriFile.length > 0 && !stato && (
              <div className="border-t border-slate-100 px-4 py-3 dark:border-slate-800">
                <p className="mb-2 text-sm font-semibold">Altri file del cantiere</p>
                <ul className="space-y-1">{c.altriFile.map((f) => <RigaFile key={f.id} f={f} scelto={scelti.includes(f.id)} onScegli={() => cambia(f.id)} />)}</ul>
              </div>
            )}
          </Scheda>
        ))}
      </div>

      <FinestraEmail
        aperta={email}
        onChiudi={() => setEmail(false)}
        titolo="Invia documenti per email"
        tipoTesto="documenti"
        nota={<p className="text-sm text-slate-600 dark:text-slate-300">In allegato: {fileScelti.map((f) => f.nome).join(", ")}</p>}
        onInvia={(d) => api.post("/api/email/documenti", { ...d, allegati: fileScelti.map((f) => f.id) })}
      />
    </div>
  );
}
