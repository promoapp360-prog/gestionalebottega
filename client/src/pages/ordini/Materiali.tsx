// Scelte materiali dei clienti (configuratore): elenco e creazione.
import { useState } from "react";
import { Link, useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Palette, Plus, Search } from "lucide-react";
import { api, qs } from "@/lib/api";
import { SceltaRisorsa } from "@/components/Campi";
import { Caricamento, Errore, Etichetta, Finestra, Input, Intestazione, Pulsante, Vuoto, useRitardato, useToast } from "@/components/ui";
import * as F from "@shared/formati";
import { Paginazione, SceltaCantiere } from "./comuni";

interface Selezione {
  id: number; titolo: string; cliente: string | null; cantiere: string | null; nRighe: number; nOrdini: number; modificatoIl: string; note: string | null;
}

function NuovaScelta({ onChiudi }: { onChiudi: () => void }) {
  const [, vai] = useLocation();
  const toast = useToast();
  const [d, setD] = useState<{ clienteId: number | null; cantiereId: number | null; titolo: string }>({ clienteId: null, cantiereId: null, titolo: "" });
  const [attesa, setAttesa] = useState(false);
  const crea = async () => {
    setAttesa(true);
    try {
      const s = await api.post("/api/selezioni", { ...d, titolo: d.titolo.trim() || "Scelta materiali" });
      vai(`/materiali/${s.id}`);
    } catch (e) {
      toast.errore(e);
    } finally {
      setAttesa(false);
    }
  };
  return (
    <Finestra aperta onChiudi={onChiudi} titolo="Nuova scelta materiali"
      piedi={<><Pulsante variante="secondario" onClick={onChiudi}>Annulla</Pulsante><Pulsante onClick={crea} attesa={attesa} disabled={!d.clienteId}>Crea</Pulsante></>}>
      <div className="space-y-4">
        <SceltaRisorsa risorsa="clienti" etichetta="Cliente" obbligatorio valore={d.clienteId} onCambia={(id) => setD({ ...d, clienteId: id, cantiereId: null })} />
        <SceltaCantiere etichetta="Cantiere (facoltativo)" valore={d.cantiereId} clienteId={d.clienteId} onCambia={(id, r) => setD({ ...d, cantiereId: id, clienteId: r?.clienteId ?? d.clienteId })} />
        <Input etichetta="Titolo" placeholder="Es. Bagno padronale, Cucina…" value={d.titolo} onChange={(e) => setD({ ...d, titolo: e.target.value })} />
      </div>
    </Finestra>
  );
}

export default function Materiali() {
  const [testo, setTesto] = useState("");
  const q = useRitardato(testo);
  const [cliente, setCliente] = useState<number | null>(null);
  const [pagina, setPagina] = useState(1);
  const [nuova, setNuova] = useState(false);
  const p = { q, clienteId: cliente, pagina, perPagina: 30 };
  const r = useQuery<{ righe: Selezione[]; totale: number }>({ queryKey: ["selezioni", "elenco", p], queryFn: () => api.get(`/api/selezioni${qs(p)}`), placeholderData: (x) => x });
  return (
    <div>
      <Intestazione titolo="Scelta materiali" sottotitolo="Piastrelle, sanitari, docce, mobili e accessori scelti da ogni cliente"
        azioni={<Pulsante icona={<Plus className="h-4 w-4" />} onClick={() => setNuova(true)}>Nuova scelta</Pulsante>} />
      <div className="mb-3 grid gap-2 sm:grid-cols-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="campo pl-9" placeholder="Cerca per titolo o cliente…" value={testo} onChange={(e) => { setTesto(e.target.value); setPagina(1); }} aria-label="Cerca" />
        </div>
        <SceltaRisorsa risorsa="clienti" valore={cliente} onCambia={(id) => { setCliente(id); setPagina(1); }} segnaposto="Tutti i clienti" />
      </div>
      {r.isLoading && <Caricamento />}
      {r.error && <Errore errore={r.error} />}
      {r.data?.righe.length === 0 && (
        <div className="scheda">
          <Vuoto icona={<Palette className="h-6 w-6" />} titolo={q || cliente ? "Nessuna scelta trovata" : "Nessuna scelta materiali"}
            testo="Crea la scelta del cliente: aggiungi gli articoli dai cataloghi divisi per gruppo, stampala da far firmare e trasformala in ordini ai fornitori."
            azione={<Pulsante icona={<Plus className="h-4 w-4" />} onClick={() => setNuova(true)}>Nuova scelta</Pulsante>} />
        </div>
      )}
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {r.data?.righe.map((s) => (
          <li key={s.id}>
            <Link href={`/materiali/${s.id}`} className="scheda block h-full p-4 hover:border-brand-300">
              <div className="flex items-start justify-between gap-2">
                <p className="font-semibold">{s.titolo}</p>
                {s.nOrdini > 0 ? <Etichetta colore="verde">{s.nOrdini === 1 ? "1 ordine" : `${s.nOrdini} ordini`}</Etichetta> : <Etichetta>Da ordinare</Etichetta>}
              </div>
              <p className="mt-1 text-sm">{s.cliente ?? "—"}</p>
              {s.cantiere && <p className="text-sm text-slate-500">{s.cantiere}</p>}
              <p className="mt-2 text-xs text-slate-500">{s.nRighe === 1 ? "1 materiale" : `${s.nRighe} materiali`} · modificata il {F.data(s.modificatoIl)}</p>
            </Link>
          </li>
        ))}
      </ul>
      {r.data && <Paginazione pagina={pagina} totale={r.data.totale} perPagina={30} onCambia={setPagina} />}
      {nuova && <NuovaScelta onChiudi={() => setNuova(false)} />}
    </div>
  );
}
