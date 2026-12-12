// Elenco dei cataloghi dei fornitori; la scheda di ogni catalogo contiene listino, articoli e importazione.
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { useState } from "react";
import { api } from "@/lib/api";
import { PaginaRisorsa } from "@/components/PaginaRisorsa";
import { Pulsante } from "@/components/ui";
import { CercaArticoli } from "./comuni";

export default function Cataloghi() {
  const [, vai] = useLocation();
  const [cerca, setCerca] = useState(false);
  const conteggi = useQuery<Record<string, number>>({ queryKey: ["magazzino-articoli", "conteggi"], queryFn: () => api.get("/api/magazzino/cataloghi-conteggi") });
  const totale = Object.values(conteggi.data ?? {}).reduce((t, n) => t + n, 0);
  return (
    <>
      <PaginaRisorsa
        nome="cataloghi"
        sottotitolo={conteggi.data ? `${totale} articoli in tutti i cataloghi. Apri un catalogo per caricare il listino e importare gli articoli.` : undefined}
        testoVuoto="Crea il catalogo di un fornitore, poi importa gli articoli da Excel o CSV."
        onApri={(r) => vai(`/cataloghi/${r.id}`)}
        azioniTestata={<Pulsante variante="secondario" icona={<Search className="h-4 w-4" />} onClick={() => setCerca(true)}>Cerca articoli</Pulsante>}
      />
      {cerca && (
        <CercaArticoli aperta onChiudi={() => setCerca(false)} titolo="Articoli di tutti i cataloghi" testoPulsante="Apri catalogo"
          onScegli={(a) => vai(`/cataloghi/${a.catalogoId}`)} />
      )}
    </>
  );
}
