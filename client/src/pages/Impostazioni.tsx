import { useSessione } from "@/lib/sessione";
import { useParametro } from "@/lib/url";
import { Intestazione, Schede } from "@/components/ui";
import { Profilo, DatiAzienda, Utenti, Elenchi, Email, DatiEsempio } from "./impostazioni/Generali";
import { SCHEDE_EXTRA } from "./impostazioni/extra";

export default function Impostazioni() {
  const { puo } = useSessione();
  const [scheda, setScheda] = useParametro("scheda", "profilo");
  const voci = [
    { valore: "profilo", etichetta: "Profilo", el: <Profilo />, ok: true },
    { valore: "azienda", etichetta: "Dati aziendali", el: <DatiAzienda />, ok: puo("impostazioni") },
    ...SCHEDE_EXTRA.map((s) => ({ ...s, el: <s.Componente />, ok: puo(s.permesso) })),
    { valore: "elenchi", etichetta: "Elenchi", el: <Elenchi />, ok: puo("impostazioni") },
    { valore: "utenti", etichetta: "Utenti", el: <Utenti />, ok: puo("utenti") },
    { valore: "email", etichetta: "Email", el: <Email />, ok: puo("impostazioni") },
    { valore: "esempi", etichetta: "Dati di esempio", el: <DatiEsempio />, ok: puo("impostazioni") },
  ].filter((v) => v.ok);
  const attiva = voci.find((v) => v.valore === scheda) ?? voci[0];
  return (
    <div>
      <Intestazione titolo="Impostazioni" />
      <Schede voci={voci.map((v) => ({ valore: v.valore, etichetta: v.etichetta }))} attiva={attiva.valore} onCambia={setScheda} />
      {attiva.el}
    </div>
  );
}
