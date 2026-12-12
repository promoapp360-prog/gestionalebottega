// Ricerca nel prezzario e aggiunta delle voci al preventivo: il prezzo viene COPIATO nella voce
// (se poi cambia il prezzario, il preventivo non cambia).
import { useState } from "react";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { Check, Plus, Search } from "lucide-react";
import { api, qs } from "@/lib/api";
import { Caricamento, Errore, Finestra, Pulsante, Scelta, Vuoto, useRitardato } from "@/components/ui";
import { euro } from "@shared/formati";
import { nuovoId, type Voce } from "./tipi";

interface VocePrezzario { id: number; categoriaId: number; codice: string | null; descrizione: string; um: string; prezzo: number; prezzoSub?: number | null }

export function FinestraPrezzario({ aperta, onChiudi, onAggiungi, titoloSezione }: {
  aperta: boolean; onChiudi: () => void; onAggiungi: (v: Voce) => void; titoloSezione?: string;
}) {
  const [cerca, setCerca] = useState("");
  const [categoria, setCategoria] = useState("");
  const [aggiunte, setAggiunte] = useState<number[]>([]);
  const q = useRitardato(cerca.trim(), 250);
  const categorie = useQuery<{ righe: { id: number; nome: string }[] }>({
    queryKey: ["prezzario_categorie", "tutte"],
    queryFn: () => api.get("/api/prezzario_categorie?perPagina=200"),
    enabled: aperta,
  });
  const voci = useQuery<{ righe: VocePrezzario[]; totale: number }>({
    queryKey: ["prezzario_voci", "ricerca", q, categoria],
    queryFn: () => api.get(`/api/prezzario_voci${qs({ q, f_categoriaId: categoria, perPagina: 50 })}`),
    enabled: aperta,
    placeholderData: keepPreviousData,
  });
  const nomeCat = (id: number) => categorie.data?.righe.find((c) => c.id === id)?.nome ?? "";

  const aggiungi = (p: VocePrezzario) => {
    onAggiungi({
      id: nuovoId(), tipo: "voce", voceId: p.id, codice: p.codice, descrizione: p.descrizione, um: p.um,
      prezzo: p.prezzo, prezzoSub: p.prezzoSub ?? null, quantita: 1, usaMisure: false, evidenziata: false, misure: [],
    });
    setAggiunte((a) => [...a, p.id]);
  };
  const chiudi = () => { setAggiunte([]); onChiudi(); };

  return (
    <Finestra aperta={aperta} onChiudi={chiudi} larga titolo={`Aggiungi dal prezzario${titoloSezione ? ` in "${titoloSezione}"` : ""}`}
      piedi={<Pulsante onClick={chiudi}>{aggiunte.length ? `Fatto (${aggiunte.length} aggiunte)` : "Chiudi"}</Pulsante>}>
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_14rem]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input className="campo pl-9" type="search" autoFocus placeholder="Cerca per descrizione o codice…" value={cerca} onChange={(e) => setCerca(e.target.value)} aria-label="Cerca nel prezzario" />
          </div>
          <Scelta aria-label="Categoria" vuota="Tutte le categorie" opzioni={(categorie.data?.righe ?? []).map((c) => ({ valore: c.id, etichetta: c.nome }))} value={categoria} onChange={(e) => setCategoria(e.target.value)} />
        </div>
        <p className="text-xs text-slate-500">Il prezzo viene copiato nel preventivo con quantità 1: poi puoi modificarlo nella riga.</p>
        {voci.isLoading ? <Caricamento /> : voci.error ? <Errore errore={voci.error} /> : !voci.data?.righe.length ? (
          <Vuoto titolo="Nessuna voce trovata" testo={q ? "Prova con un'altra parola." : "Il prezzario è vuoto: aggiungi le voci nella sezione Prezzario."} />
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {voci.data.righe.map((p) => {
              const fatto = aggiunte.includes(p.id);
              return (
                <li key={p.id} className="flex items-start gap-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm">{p.descrizione}</p>
                    <p className="text-xs text-slate-500">{[p.codice, nomeCat(p.categoriaId), p.um].filter(Boolean).join(" · ")}</p>
                  </div>
                  <span className="shrink-0 pt-0.5 text-sm font-medium tabular-nums">{euro(p.prezzo)}</span>
                  <Pulsante piccolo variante={fatto ? "successo" : "secondario"} icona={fatto ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />} onClick={() => aggiungi(p)} aria-label={`Aggiungi ${p.descrizione}`}>
                    {fatto ? "Ancora" : "Aggiungi"}
                  </Pulsante>
                </li>
              );
            })}
            {voci.data.totale > voci.data.righe.length && <li className="py-2 text-xs text-slate-500">Mostrate le prime {voci.data.righe.length} di {voci.data.totale}: affina la ricerca.</li>}
          </ul>
        )}
      </div>
    </Finestra>
  );
}
