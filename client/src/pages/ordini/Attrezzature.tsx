// Attrezzature: foto, stato, posizione, affidatario, contaore, verifiche periodiche, documenti; importazione da Excel/CSV.
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Upload } from "lucide-react";
import { api } from "@/lib/api";
import { useSessione } from "@/lib/sessione";
import { ImportaFile, type CampoImport } from "@/components/Comuni";
import { Avviso, Pulsante, useToast } from "@/components/ui";
import { STATI_ATTREZZATURA, PROPRIETA_ATTREZZATURA, POSIZIONE_ATTREZZATURA, etichetta } from "@shared/costanti";
import * as F from "@shared/formati";
import { ElencoBeni } from "./ElencoBeni";

const CAMPI_IMPORT: CampoImport[] = [
  { chiave: "nome", etichetta: "Nome", obbligatorio: true, sinonimi: ["attrezzatura", "descrizione", "denominazione"] },
  { chiave: "codice", etichetta: "Codice", sinonimi: ["cod", "inventario", "n. inventario"] },
  { chiave: "gruppo", etichetta: "Gruppo", sinonimi: ["categoria", "famiglia", "tipo"] },
  { chiave: "marca", etichetta: "Marca", sinonimi: ["produttore"] },
  { chiave: "modello", etichetta: "Modello" },
  { chiave: "matricola", etichetta: "Matricola", sinonimi: ["seriale", "numero di serie", "n. serie", "serial"] },
  { chiave: "stato", etichetta: "Stato" },
  { chiave: "proprieta", etichetta: "Proprietà o noleggio", sinonimi: ["proprietà", "possesso"] },
  { chiave: "posizione", etichetta: "Posizione", sinonimi: ["ubicazione", "dove"] },
  { chiave: "affidataA", etichetta: "Affidata a", sinonimi: ["assegnata a", "responsabile", "operaio"] },
  { chiave: "contaore", etichetta: "Contaore", tipo: "numero", sinonimi: ["ore"] },
  { chiave: "note", etichetta: "Note" },
];

export default function Attrezzature() {
  const qc = useQueryClient();
  const toast = useToast();
  const { puo } = useSessione();
  const [importa, setImporta] = useState(false);
  return (
    <>
      <ElencoBeni
        tipo="attrezzature"
        titolo="Attrezzature"
        sottotitolo="elettroutensili, ponteggi, macchine da cantiere"
        testoVuoto="Aggiungi le attrezzature una alla volta oppure importale da un file Excel o CSV."
        azioniExtra={puo("mezzi") && <Pulsante variante="secondario" icona={<Upload className="h-4 w-4" />} onClick={() => setImporta(true)}>Importa</Pulsante>}
        filtriRapidi={[
          { valore: "scadenze", etichetta: "Verifiche entro 60 giorni" },
          { valore: "riparazione", etichetta: "In riparazione o rotte" },
          { valore: "noleggio", etichetta: "A noleggio" },
          { valore: "fuori_magazzino", etichetta: "Fuori magazzino" },
        ]}
        filtriTendina={[
          { chiave: "stato", etichetta: "Stato", opzioni: STATI_ATTREZZATURA },
          { chiave: "posizione", etichetta: "Posizione", opzioni: POSIZIONE_ATTREZZATURA },
          { chiave: "proprieta", etichetta: "Proprietà", opzioni: PROPRIETA_ATTREZZATURA },
        ]}
        righeInfo={(b) => (
          <>
            <span className="block">{[b.codice, b.gruppo, [b.marca, b.modello].filter(Boolean).join(" "), b.matricola && `matr. ${b.matricola}`].filter(Boolean).join(" · ") || "—"}</span>
            <span className="block">
              {[
                b.posizione === "cantiere" ? (b.cantiere ? `In cantiere: ${b.cantiere}` : "In cantiere") : etichetta(POSIZIONE_ATTREZZATURA, b.posizione),
                b.proprieta === "noleggio" ? "A noleggio" : null,
                b.affidataA && `Affidata a ${b.affidataA}`,
                b.contaore ? `${F.numero(b.contaore, 0)} ore` : null,
              ].filter(Boolean).join(" · ")}
            </span>
          </>
        )}
        cartelleDocumenti={[
          { categoria: "certificati", titolo: "Certificati" },
          { categoria: "garanzia", titolo: "Garanzia" },
          { categoria: "manuale", titolo: "Manuale d'uso" },
        ]}
      />
      <ImportaFile
        aperta={importa}
        onChiudi={() => setImporta(false)}
        titolo="Importa attrezzature"
        campi={CAMPI_IMPORT}
        nota={<Avviso>Le attrezzature con un codice già presente vengono aggiornate; le altre vengono aggiunte. Stato, proprietà e posizione si riconoscono anche scritti a parole (es. «In riparazione», «Furgone»).</Avviso>}
        onConferma={async (righe) => {
          const r = await api.post("/api/magazzino/attrezzature/importa", { righe });
          toast.info(`${r.inseriti} nuove, ${r.aggiornati} aggiornate`);
          qc.invalidateQueries({ queryKey: ["beni", "attrezzature"] });
          qc.invalidateQueries({ queryKey: ["attrezzature"] });
        }}
      />
    </>
  );
}
