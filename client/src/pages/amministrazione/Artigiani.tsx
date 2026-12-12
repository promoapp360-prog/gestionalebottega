// Artigiani: dati, tariffe (oraria, giornaliera, a corpo), DURC e assicurazione con scadenza.
import { PaginaRisorsa } from "@/components/PaginaRisorsa";
import { useSessione } from "@/lib/sessione";
import { ElencoEmail, RinnovoRapido, ScadenzePersonale } from "./comuni";

export default function Artigiani() {
  const { puo } = useSessione();
  return (
    <div>
      <PaginaRisorsa
        nome="artigiani"
        sottotitolo="Artigiani che lavorano con te: tariffe, contatti, DURC e assicurazione."
        testoVuoto="Aggiungi il primo artigiano con le sue tariffe."
        dettaglio={(r) => (
          <div className="space-y-4 border-t border-slate-100 pt-4 dark:border-slate-800">
            {r.email && <div><p className="etichetta">Scrivi a</p><ElencoEmail valore={r.email} /></div>}
            {puo("personale") && <RinnovoRapido tipoEntita="artigiani" idEntita={r.id} tipi={["durc", "assicurazione", "altro"]} />}
          </div>
        )}
      />
      <ScadenzePersonale tipoEntita="artigiani" />
    </div>
  );
}
