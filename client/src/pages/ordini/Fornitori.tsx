// Anagrafica fornitori: elenco, scheda, contatti rapidi (telefono, WhatsApp, email), cataloghi e ordini del fornitore.
import { useState } from "react";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Mail, Phone, Plus } from "lucide-react";
import { api, qs } from "@/lib/api";
import { PaginaRisorsa } from "@/components/PaginaRisorsa";
import { PulsanteWhatsapp } from "@/components/Comuni";
import { Pulsante } from "@/components/ui";
import * as F from "@shared/formati";
import { StatoOrdine } from "./comuni";
import { NuovoOrdine } from "./Ordini";

const collegamento = "inline-flex min-h-[36px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800";

function DettaglioFornitore({ f }: { f: any }) {
  const [nuovo, setNuovo] = useState(false);
  const cataloghi = useQuery<{ righe: { id: number; nome: string }[] }>({
    queryKey: ["cataloghi", "fornitore", f.id], queryFn: () => api.get(`/api/cataloghi${qs({ f_fornitoreId: f.id, perPagina: 50 })}`),
  });
  const ordini = useQuery<{ righe: any[]; totale: number }>({
    queryKey: ["ordini", "fornitore", f.id], queryFn: () => api.get(`/api/ordini${qs({ fornitoreId: f.id, perPagina: 5 })}`),
  });
  return (
    <div className="space-y-4 border-t border-slate-100 pt-4 dark:border-slate-800">
      <div className="flex flex-wrap gap-2">
        {f.telefono && <a href={`tel:${f.telefono}`} className={collegamento}><Phone className="h-4 w-4" /> Chiama</a>}
        {f.telefono && <PulsanteWhatsapp telefono={f.telefono} testo={`Buongiorno${f.referente ? ` ${f.referente}` : ""}, `} />}
        {f.email && <a href={`mailto:${f.email}`} className={collegamento}><Mail className="h-4 w-4" /> Email</a>}
        <Pulsante piccolo icona={<Plus className="h-4 w-4" />} onClick={() => setNuovo(true)}>Nuovo ordine</Pulsante>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <h3 className="mb-2 text-sm font-semibold">Cataloghi</h3>
          {cataloghi.data?.righe.length === 0 && <p className="text-sm text-slate-500">Nessun catalogo. <Link href="/cataloghi" className="text-brand-600 hover:underline">Crea un catalogo</Link></p>}
          <ul className="space-y-1">
            {cataloghi.data?.righe.map((c) => <li key={c.id}><Link href={`/cataloghi/${c.id}`} className="text-sm text-brand-600 hover:underline">{c.nome}</Link></li>)}
          </ul>
        </div>
        <div>
          <h3 className="mb-2 text-sm font-semibold">Ultimi ordini {ordini.data?.totale ? `(${ordini.data.totale})` : ""}</h3>
          {ordini.data?.righe.length === 0 && <p className="text-sm text-slate-500">Nessun ordine.</p>}
          <ul className="space-y-1">
            {ordini.data?.righe.map((o) => (
              <li key={o.id} className="flex items-center justify-between gap-2 text-sm">
                <Link href={`/ordini/${o.id}`} className="text-brand-600 hover:underline">{o.numero}</Link>
                <span className="text-slate-500">{F.data(o.dataOrdine)}</span>
                <StatoOrdine stato={o.stato} />
              </li>
            ))}
          </ul>
        </div>
      </div>
      {nuovo && <NuovoOrdine aperta onChiudi={() => setNuovo(false)} iniziale={{ fornitoreId: f.id }} />}
    </div>
  );
}

export default function Fornitori() {
  return (
    <PaginaRisorsa
      nome="fornitori"
      sottotitolo="Aziende da cui acquisti materiali, con contatti, categoria e catalogo"
      testoVuoto="Aggiungi il primo fornitore: servirà per gli ordini e per i cataloghi."
      dettaglio={(f) => <DettaglioFornitore f={f} />}
    />
  );
}
