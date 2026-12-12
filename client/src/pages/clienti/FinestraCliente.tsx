// Finestra per creare o modificare un cliente (anagrafica + contatti aggiuntivi).
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { Finestra, Pulsante, useToast } from "@/components/ui";
import { ModuloCliente, clienteVuoto, erroreCliente, perServer, type DatiCliente } from "./ModuloCliente";

export function FinestraCliente({
  aperta, onChiudi, iniziale, onSalvato,
}: { aperta: boolean; onChiudi: () => void; iniziale?: DatiCliente | null; onSalvato?: (c: any) => void }) {
  const [valori, setValori] = useState<DatiCliente>(iniziale ?? clienteVuoto());
  const [attesa, setAttesa] = useState(false);
  const toast = useToast();
  const qc = useQueryClient();
  useEffect(() => {
    if (aperta) setValori(iniziale ?? clienteVuoto());
  }, [aperta]);

  const salva = async () => {
    const err = erroreCliente(valori);
    if (err) return toast.errore(err);
    setAttesa(true);
    try {
      const c = valori.id
        ? await api.put(`/api/clienti/${valori.id}/completo`, perServer(valori))
        : await api.post("/api/clienti/completo", perServer(valori));
      qc.invalidateQueries({ queryKey: ["clienti"] });
      qc.invalidateQueries({ queryKey: ["cliente"] });
      toast.ok(valori.id ? "Cliente salvato" : "Cliente creato");
      onSalvato?.(c);
      onChiudi();
    } catch (e) {
      toast.errore(e);
    } finally {
      setAttesa(false);
    }
  };

  return (
    <Finestra
      aperta={aperta}
      onChiudi={onChiudi}
      titolo={valori.id ? "Modifica cliente" : "Nuovo cliente"}
      larga
      piedi={
        <>
          <Pulsante variante="secondario" onClick={onChiudi}>Annulla</Pulsante>
          <Pulsante onClick={salva} attesa={attesa}>Salva</Pulsante>
        </>
      }
    >
      <ModuloCliente valori={valori} onCambia={setValori} />
    </Finestra>
  );
}
