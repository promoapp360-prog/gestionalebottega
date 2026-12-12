// Operai: dati, stipendio e tariffe (calcolate dallo stipendio / 173 ma modificabili), straordinari,
// visita medica e corsi con scadenza, buste paga mese per mese.
import { PaginaRisorsa } from "@/components/PaginaRisorsa";
import { useSessione } from "@/lib/sessione";
import { Etichetta } from "@/components/ui";
import { oggiRoma } from "@shared/calcoli";
import { BustePaga, RinnovoRapido, ScadenzePersonale, TariffeCalcolate } from "./comuni";

export default function Operai() {
  const { puo } = useSessione();
  return (
    <div>
      <PaginaRisorsa
        nome="operai"
        sottotitolo="Dipendenti: tariffe, straordinari, visite mediche, corsi e buste paga."
        testoVuoto="Aggiungi il primo operaio: con lo stipendio lordo mensile le tariffe si calcolano da sole."
        colonne={["nome", "cognome", "ruolo", "telefono", "tariffaOraria", "dataCessazione"]}
        dettaglio={(r) => (
          <div className="space-y-4 border-t border-slate-100 pt-4 dark:border-slate-800">
            {r.dataCessazione && r.dataCessazione < oggiRoma() && <Etichetta colore="grigio">Non più in forza</Etichetta>}
            <TariffeCalcolate operaio={r} />
            {puo("personale") && <RinnovoRapido tipoEntita="operai" idEntita={r.id} tipi={["visita_medica", "corso", "altro"]} />}
            <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
              <BustePaga operaioId={r.id} solaLettura={!puo("personale")} />
            </div>
          </div>
        )}
      />
      <ScadenzePersonale tipoEntita="operai" />
    </div>
  );
}
