// Cassa (solo Titolare e Amministratore): saldi, movimenti, entrate e uscite, costi,
// proiezione di liquidità, riconciliazione, prima nota e rendiconto.
import { useParametro } from "@/lib/url";
import { Intestazione, Schede } from "@/components/ui";
import { Panoramica } from "./Panoramica";
import { Movimenti } from "./Movimenti";
import { Conti } from "./Conti";
import { Previsioni } from "./Previsioni";
import { Costi } from "./Costi";
import { Proiezione } from "./Proiezione";
import { Riconciliazione } from "./Riconciliazione";
import { PrimaNota } from "./PrimaNota";
import { Rendiconto } from "./Rendiconto";

type Scheda = "panoramica" | "movimenti" | "conti" | "previsioni" | "costi" | "proiezione" | "riconciliazione" | "prima-nota" | "rendiconto";

const VOCI: { valore: Scheda; etichetta: string }[] = [
  { valore: "panoramica", etichetta: "Panoramica" },
  { valore: "movimenti", etichetta: "Movimenti" },
  { valore: "conti", etichetta: "Conti" },
  { valore: "previsioni", etichetta: "Entrate e uscite" },
  { valore: "costi", etichetta: "Costi" },
  { valore: "proiezione", etichetta: "Proiezione" },
  { valore: "riconciliazione", etichetta: "Riconciliazione" },
  { valore: "prima-nota", etichetta: "Prima nota" },
  { valore: "rendiconto", etichetta: "Rendiconto" },
];

export default function Cassa() {
  const [scheda, setScheda] = useParametro("scheda", "panoramica");
  const attiva = (VOCI.some((v) => v.valore === scheda) ? scheda : "panoramica") as Scheda;
  return (
    <div>
      <Intestazione titolo="Cassa" sottotitolo="Soldi in banca, incassi e pagamenti in arrivo, prima nota per il commercialista" />
      <Schede voci={VOCI} attiva={attiva} onCambia={setScheda} />
      {attiva === "panoramica" && <Panoramica vai={setScheda} />}
      {attiva === "movimenti" && <Movimenti />}
      {attiva === "conti" && <Conti />}
      {attiva === "previsioni" && <Previsioni />}
      {attiva === "costi" && <Costi />}
      {attiva === "proiezione" && <Proiezione />}
      {attiva === "riconciliazione" && <Riconciliazione />}
      {attiva === "prima-nota" && <PrimaNota />}
      {attiva === "rendiconto" && <Rendiconto />}
    </div>
  );
}
