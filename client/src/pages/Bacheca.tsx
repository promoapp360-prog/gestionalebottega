import { useSessione } from "@/lib/sessione";
import { Intestazione, Scheda } from "@/components/ui";

export default function Bacheca() {
  const { utente } = useSessione();
  return (
    <div>
      <Intestazione titolo={`Buongiorno, ${utente?.nome}`} sottotitolo="Benvenuto nel gestionale de La Bottega degli Artigiani" />
      <Scheda><p className="text-sm text-slate-500">Usa il menu per aprire le sezioni.</p></Scheda>
    </div>
  );
}
