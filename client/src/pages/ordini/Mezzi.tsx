// Mezzi aziendali: foto, stato, proprietà, posizione, autista; scadenze (assicurazione, bollo, revisione, tagliando).
import { ElencoBeni } from "./ElencoBeni";
import { STATI_MEZZO, PROPRIETA_MEZZO, POSIZIONE_MEZZO, etichetta } from "@shared/costanti";
import * as F from "@shared/formati";

export default function Mezzi() {
  return (
    <ElencoBeni
      tipo="mezzi"
      titolo="Mezzi"
      sottotitolo="furgoni, auto e macchine operatrici"
      testoVuoto="Aggiungi i mezzi dell'azienda con le loro scadenze: riceverai l'avviso a 60 e 30 giorni."
      filtriRapidi={[
        { valore: "scadenze", etichetta: "Scadenze entro 60 giorni" },
        { valore: "officina", etichetta: "In officina" },
        { valore: "leasing", etichetta: "Leasing" },
        { valore: "fuori_sede", etichetta: "Fuori sede" },
      ]}
      filtriTendina={[
        { chiave: "stato", etichetta: "Stato", opzioni: STATI_MEZZO },
        { chiave: "proprieta", etichetta: "Proprietà", opzioni: PROPRIETA_MEZZO },
        { chiave: "posizione", etichetta: "Posizione", opzioni: POSIZIONE_MEZZO },
      ]}
      righeInfo={(b) => (
        <>
          <span className="block">{[b.tipo, b.targa, [b.marca, b.modello].filter(Boolean).join(" ")].filter(Boolean).join(" · ") || "—"}</span>
          <span className="block">
            {[
              b.posizione === "cantiere" ? (b.cantiere ? `In cantiere: ${b.cantiere}` : "In cantiere") : etichetta(POSIZIONE_MEZZO, b.posizione),
              b.proprieta && b.proprieta !== "proprieta" ? etichetta(PROPRIETA_MEZZO, b.proprieta) : null,
              b.autista && `Autista: ${b.autista}`,
              b.km ? `${F.numero(b.km, 0)} km` : b.oreMotore ? `${F.numero(b.oreMotore, 0)} ore` : null,
            ].filter(Boolean).join(" · ")}
          </span>
        </>
      )}
      cartelleDocumenti={[{ categoria: "documenti", titolo: "Documenti (libretto, contratto di leasing o noleggio…)" }]}
    />
  );
}
