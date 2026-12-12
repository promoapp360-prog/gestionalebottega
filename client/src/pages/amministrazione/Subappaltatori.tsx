// Subappaltatori: anagrafica completa, più email, documenti con scadenza (DURC 120 giorni, assicurazione annuale, altri).
import { PaginaRisorsa } from "@/components/PaginaRisorsa";
import { useSessione } from "@/lib/sessione";
import { ElencoEmail, RinnovoRapido, ScadenzePersonale } from "./comuni";

export default function Subappaltatori() {
  const { puo } = useSessione();
  return (
    <div>
      <PaginaRisorsa
        nome="subappaltatori"
        sottotitolo="Imprese a cui affidi lavorazioni: dati, documenti e scadenze (DURC, assicurazione)."
        testoVuoto="Aggiungi il primo subappaltatore: potrai poi caricare DURC, assicurazione e altri documenti."
        dettaglio={(r) => (
          <div className="space-y-4 border-t border-slate-100 pt-4 dark:border-slate-800">
            {r.email && <div><p className="etichetta">Scrivi a</p><ElencoEmail valore={r.email} /></div>}
            {puo("personale") && <RinnovoRapido tipoEntita="subappaltatori" idEntita={r.id} tipi={["durc", "assicurazione", "altro"]} />}
          </div>
        )}
      />
      <ScadenzePersonale tipoEntita="subappaltatori" />
    </div>
  );
}
