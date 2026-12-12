// Tipi, dati e piccoli componenti condivisi dalle pagine dei cantieri.
import { useEffect, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, useDato } from "@/lib/api";
import { ModuloRisorsa } from "@/components/Campi";
import { Finestra, Pulsante, useToast } from "@/components/ui";
import type { Allegato } from "@/components/Allegati";

export interface Cantiere {
  id: number; nome: string | null; clienteId: number; praticaId: number | null; preventivoId: number | null; indirizzo: string | null;
  dataInizio: string | null; dataFinePrevista: string | null; dataFineEffettiva: string | null; fase: string | null; stato: string; ordine: number;
  importoOpere: number; importoMateriali: number; iva: number; subappaltatoreId: number | null; whatsappLink: string | null; codicePubblico: string | null; note: string | null;
}
export interface Documento {
  id: number; cantiereId: number; tipo: "checklist" | "aggiuntivo" | "pagamento"; cartellaId: number | null; nome: string; stato: string;
  scadenza: string | null; nota: string | null; ordine: number; allegati: Allegato[];
}
export interface Fase {
  id: number; nome: string; inizioPrevisto: string | null; finePrevista: string | null; inizioEffettivo: string | null; fineEffettiva: string | null;
  percentuale: number; ordine: number; ritardo: number;
}
export interface Assegnazione { id: number; tipo: string; refId: number; ruolo: string | null; nome: string; contatto: string | null }
export interface Completo {
  cantiere: Cantiere;
  cliente: Record<string, any> | null;
  pratica: { id: number; titolo: string | null; stato: string } | null;
  preventivo: { id: number; numero: string; oggetto: string | null; stato: string } | null;
  documenti: Documento[];
  cartelle: { id: number; nome: string }[];
  fasi: Fase[];
  assegnazioni: Assegnazione[];
  ereditati: Allegato[];
  generali: Allegato[];
  utenti: Record<number, string>;
  subappaltatore: string | null;
  conteggioDocumenti: { completati: number; totale: number };
  avanzamento: number;
  giorniRitardo: number;
  subappaltatori: string[];
  urlPubblico: string | null;
  permessi: { scrivi: boolean; economica: boolean };
}

export const COLORE_STATO: Record<string, string> = { preparazione: "giallo", attivo: "blu", chiuso: "verde" };
export const NOME_STATO: Record<string, string> = { preparazione: "In preparazione", attivo: "Attivo", chiuso: "Chiuso" };
export const COLORE_DOC: Record<string, string> = { da_completare: "grigio", in_lavorazione: "giallo", completato: "verde" };

export function useCantiere(id: number) {
  return useDato<Completo>(`/api/cantieri/${id}/completo`, ["cantiere", id, "completo"]);
}

/** Ricarica tutti i dati del cantiere (e l'elenco). */
export function useAggiorna(id: number) {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ["cantiere", id] });
    qc.invalidateQueries({ queryKey: ["cantieri"] });
  };
}

/** Finestra con il modulo di una risorsa generica (crea se manca l'id, altrimenti modifica). */
export function FinestraRisorsa({
  aperta, onChiudi, nome, titolo, iniziale, escludi, soloCampi, onSalvato, extra, prima,
}: {
  aperta: boolean; onChiudi: () => void; nome: string; titolo: string; iniziale: Record<string, any>;
  escludi?: string[]; soloCampi?: string[]; onSalvato?: (r: any) => void; extra?: ReactNode; prima?: ReactNode;
}) {
  const toast = useToast();
  const [valori, setValori] = useState<Record<string, any>>(iniziale);
  const [attesa, setAttesa] = useState(false);
  useEffect(() => { if (aperta) setValori(iniziale); }, [aperta]);
  const salva = async () => {
    setAttesa(true);
    try {
      const { id, ...dati } = valori;
      const r = id ? await api.patch(`/api/${nome}/${id}`, dati) : await api.post(`/api/${nome}`, dati);
      toast.ok("Salvato");
      onSalvato?.(r);
      onChiudi();
    } catch (e) {
      toast.errore(e);
    } finally {
      setAttesa(false);
    }
  };
  return (
    <Finestra aperta={aperta} onChiudi={onChiudi} titolo={titolo}
      piedi={<><Pulsante variante="secondario" onClick={onChiudi}>Annulla</Pulsante><Pulsante onClick={salva} attesa={attesa}>Salva</Pulsante></>}>
      <div className="space-y-4">
        {prima}
        <ModuloRisorsa nome={nome} valori={valori} onCambia={setValori} escludi={escludi} soloCampi={soloCampi} />
        {extra}
      </div>
    </Finestra>
  );
}

/** Riga "etichetta: valore" per i riquadri di sola lettura. */
export function Dato({ etichetta, children }: { etichetta: string; children: ReactNode }) {
  if (children === null || children === undefined || children === "") return null;
  return (
    <div className="min-w-0">
      <dt className="text-xs text-slate-500 dark:text-slate-400">{etichetta}</dt>
      <dd className="break-words text-sm font-medium">{children}</dd>
    </div>
  );
}
