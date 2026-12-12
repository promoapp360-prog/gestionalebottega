// Scheda del catalogo: dati, file del listino, foto, articoli con foto, importazione da Excel/CSV.
import { useEffect, useState } from "react";
import { useLocation, useParams } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Eraser, Plus, Search, Trash2, Upload } from "lucide-react";
import { api, qs, scarica } from "@/lib/api";
import { ModuloRisorsa } from "@/components/Campi";
import { Allegati } from "@/components/Allegati";
import { ImportaFile, Indietro, type CampoImport } from "@/components/Comuni";
import {
  Avviso, Caricamento, Errore, Finestra, Intestazione, Menu, Pulsante, PulsanteIcona, Scelta, Scheda, VoceMenu, Vuoto, useConferma, useRitardato, useToast,
} from "@/components/ui";
import { GRUPPI_MATERIALI, etichetta } from "@shared/costanti";
import * as F from "@shared/formati";
import { Foto, Paginazione, type Articolo } from "./comuni";

const CAMPI_IMPORT: CampoImport[] = [
  { chiave: "codice", etichetta: "Codice", sinonimi: ["cod", "codice articolo", "articolo", "sku", "riferimento"] },
  { chiave: "descrizione", etichetta: "Descrizione", obbligatorio: true, sinonimi: ["descrizione articolo", "nome", "prodotto", "denominazione"] },
  { chiave: "um", etichetta: "Unità di misura", sinonimi: ["um", "u.m.", "unita", "unità"] },
  { chiave: "prezzo", etichetta: "Prezzo", tipo: "numero", sinonimi: ["prezzo listino", "listino", "prezzo unitario", "costo", "importo"] },
  { chiave: "immagine", etichetta: "Immagine (link o nome del file)", sinonimi: ["immagine", "foto", "image", "url immagine", "link foto"] },
  { chiave: "gruppo", etichetta: "Gruppo", sinonimi: ["categoria", "famiglia", "tipologia"] },
];

export default function SchedaCatalogo() {
  const { id } = useParams<{ id: string }>();
  const idNum = Number(id);
  const [, vai] = useLocation();
  const qc = useQueryClient();
  const toast = useToast();
  const conferma = useConferma();
  const cat = useQuery<any>({ queryKey: ["cataloghi", "scheda", id], queryFn: () => api.get(`/api/cataloghi/${id}`) });
  const [dati, setDati] = useState<Record<string, any> | null>(null);
  const [testo, setTesto] = useState("");
  const q = useRitardato(testo);
  const [gruppo, setGruppo] = useState("");
  const [pagina, setPagina] = useState(1);
  const [articolo, setArticolo] = useState<Record<string, any> | null>(null);
  const [importa, setImporta] = useState(false);
  const [gruppoImport, setGruppoImport] = useState("");
  const [salvando, setSalvando] = useState(false);
  useEffect(() => { if (cat.data) setDati(cat.data); }, [cat.data]);
  const p = { catalogoId: id, q, gruppo, pagina, perPagina: 40 };
  const art = useQuery<{ righe: Articolo[]; totale: number }>({
    queryKey: ["magazzino-articoli", p], queryFn: () => api.get(`/api/magazzino/articoli${qs(p)}`), placeholderData: (x) => x,
  });
  const aggiorna = () => {
    qc.invalidateQueries({ queryKey: ["magazzino-articoli"] });
    qc.invalidateQueries({ queryKey: ["catalogo_articoli"] });
  };

  if (cat.isLoading || (cat.data && !dati)) return <Caricamento />;
  if (cat.error || !dati) return <div><Indietro href="/cataloghi" testo="Cataloghi" /><Errore errore={cat.error ?? new Error("Catalogo non trovato.")} /></div>;

  const salvaCatalogo = async () => {
    setSalvando(true);
    try {
      await api.patch(`/api/cataloghi/${id}`, { nome: dati.nome, fornitoreId: dati.fornitoreId, descrizione: dati.descrizione });
      toast.ok("Catalogo salvato");
      qc.invalidateQueries({ queryKey: ["cataloghi"] });
    } catch (e) {
      toast.errore(e);
    } finally {
      setSalvando(false);
    }
  };
  const eliminaCatalogo = async () => {
    if (!(await conferma({ titolo: "Eliminare il catalogo?", testo: "Il catalogo finirà nel cestino e i suoi articoli non compariranno più nelle ricerche.", conferma: "Elimina", pericolo: true }))) return;
    try {
      await api.del(`/api/cataloghi/${id}`);
      qc.invalidateQueries({ queryKey: ["cataloghi"] });
      aggiorna();
      vai("/cataloghi");
    } catch (e) {
      toast.errore(e);
    }
  };
  const svuota = async () => {
    if (!(await conferma({ titolo: "Svuotare il catalogo?", testo: `Tutti gli articoli (${art.data?.totale ?? 0}) finiranno nel cestino. Utile prima di importare un listino nuovo.`, conferma: "Svuota", pericolo: true }))) return;
    try {
      const r = await api.post(`/api/cataloghi/${id}/svuota`);
      toast.ok(`${r.eliminati} articoli nel cestino`);
      aggiorna();
    } catch (e) {
      toast.errore(e);
    }
  };
  const salvaArticolo = async (chiudi: boolean) => {
    if (!articolo) return;
    const { id: aid, creatoIl, modificatoIl, eliminatoIl, creatoDa, _relazioni, foto, catalogo, fornitore, fornitoreId, ...resto } = articolo;
    try {
      const r = aid ? await api.patch(`/api/catalogo_articoli/${aid}`, resto) : await api.post("/api/catalogo_articoli", { ...resto, catalogoId: idNum });
      toast.ok("Articolo salvato");
      aggiorna();
      if (chiudi) setArticolo(null);
      else setArticolo({ ...articolo, ...r });
    } catch (e) {
      toast.errore(e);
    }
  };
  const eliminaArticolo = async () => {
    if (!articolo?.id) return;
    if (!(await conferma({ titolo: "Eliminare l'articolo?", testo: "Finirà nel cestino.", conferma: "Elimina", pericolo: true }))) return;
    try {
      await api.del(`/api/catalogo_articoli/${articolo.id}`);
      aggiorna();
      setArticolo(null);
    } catch (e) {
      toast.errore(e);
    }
  };
  const esporta = (formato: string) => scarica(`/api/catalogo_articoli/esporta${qs({ f_catalogoId: id, formato })}`);

  return (
    <div className="space-y-4">
      <Intestazione
        indietro={<Indietro href="/cataloghi" testo="Cataloghi" />}
        titolo={cat.data.nome}
        sottotitolo={cat.data._relazioni?.fornitoreId?.[cat.data.fornitoreId] ?? "Fornitore non indicato"}
        azioni={<PulsanteIcona etichetta="Elimina catalogo" onClick={eliminaCatalogo}><Trash2 className="h-5 w-5 text-red-600" /></PulsanteIcona>}
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <Scheda titolo="Dati del catalogo">
          <ModuloRisorsa nome="cataloghi" valori={dati} onCambia={setDati} relazioni={cat.data._relazioni} />
          <div className="mt-4 flex justify-end"><Pulsante onClick={salvaCatalogo} attesa={salvando}>Salva</Pulsante></div>
        </Scheda>
        <Scheda titolo="File del listino">
          <Allegati tipoEntita="cataloghi" idEntita={idNum} categoria="listino" titolo="" />
          <p className="mt-2 text-xs text-slate-500">Carica il listino del fornitore (PDF, Excel o CSV) per averlo sempre a portata di mano. Per riempire il catalogo usa «Importa articoli».</p>
          <div className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-800">
            <Allegati tipoEntita="cataloghi" idEntita={idNum} categoria="foto" titolo="Foto degli articoli da collegare per nome" />
            <p className="mt-2 text-xs text-slate-500">Se nel file importato la colonna «Immagine» contiene il nome di una foto (es. <em>lavabo-01.jpg</em>), carica qui le foto con lo stesso nome: verranno abbinate da sole.</p>
          </div>
        </Scheda>
      </div>

      <Scheda
        titolo={`Articoli${art.data ? ` (${art.data.totale})` : ""}`}
        azioni={
          <>
            <Pulsante piccolo variante="secondario" icona={<Upload className="h-4 w-4" />} onClick={() => setImporta(true)}>Importa articoli</Pulsante>
            <Menu pulsante={(apri) => <Pulsante piccolo variante="secondario" icona={<Download className="h-4 w-4" />} onClick={apri}>Esporta</Pulsante>}>
              {(chiudi) => (
                <>
                  <VoceMenu onClick={() => { esporta("xlsx"); chiudi(); }}>Excel (.xlsx)</VoceMenu>
                  <VoceMenu onClick={() => { esporta("csv"); chiudi(); }}>CSV</VoceMenu>
                  <VoceMenu pericolo icona={<Eraser className="h-4 w-4" />} onClick={() => { chiudi(); svuota(); }}>Svuota il catalogo</VoceMenu>
                </>
              )}
            </Menu>
            <Pulsante piccolo icona={<Plus className="h-4 w-4" />} onClick={() => setArticolo({ gruppo: "altro", um: "n." })}>Nuovo articolo</Pulsante>
          </>
        }
      >
        <div className="mb-3 grid gap-2 sm:grid-cols-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input className="campo pl-9" placeholder="Cerca per codice o descrizione…" value={testo} onChange={(e) => { setTesto(e.target.value); setPagina(1); }} aria-label="Cerca articoli" />
          </div>
          <Scelta aria-label="Gruppo" vuota="Tutti i gruppi" opzioni={GRUPPI_MATERIALI} value={gruppo} onChange={(e) => { setGruppo(e.target.value); setPagina(1); }} />
        </div>
        {art.isLoading && <Caricamento />}
        {art.error && <Errore errore={art.error} />}
        {art.data?.righe.length === 0 && (
          <Vuoto titolo={q || gruppo ? "Nessun articolo trovato" : "Il catalogo è vuoto"}
            testo={q || gruppo ? "Prova un'altra ricerca." : "Importa gli articoli da un file Excel o CSV del fornitore, oppure aggiungili uno alla volta."}
            azione={!q && !gruppo ? <Pulsante icona={<Upload className="h-4 w-4" />} onClick={() => setImporta(true)}>Importa articoli</Pulsante> : undefined} />
        )}
        <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {art.data?.righe.map((a) => (
            <li key={a.id}>
              <button type="button" className="flex w-full gap-3 rounded-xl border border-slate-200 p-2 text-left hover:border-brand-300 dark:border-slate-800" onClick={() => setArticolo({ ...a })}>
                <Foto src={a.foto} alt={a.descrizione} />
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 block text-sm font-medium">{a.descrizione}</span>
                  <span className="block truncate text-xs text-slate-500">{[a.codice, etichetta(GRUPPI_MATERIALI, a.gruppo)].filter(Boolean).join(" · ")}</span>
                  <span className="block text-sm tabular-nums">{a.prezzo !== null ? `${F.euro(a.prezzo)}${a.um ? ` / ${a.um}` : ""}` : "Prezzo non indicato"}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        {art.data && <Paginazione pagina={pagina} totale={art.data.totale} perPagina={40} onCambia={setPagina} />}
      </Scheda>

      <Finestra aperta={!!articolo} onChiudi={() => setArticolo(null)} larga titolo={articolo?.id ? articolo.descrizione : "Nuovo articolo"}
        piedi={
          <>
            {articolo?.id && <Pulsante variante="fantasma" className="mr-auto text-red-600" icona={<Trash2 className="h-4 w-4" />} onClick={eliminaArticolo}>Elimina</Pulsante>}
            <Pulsante variante="secondario" onClick={() => setArticolo(null)}>Chiudi</Pulsante>
            {!articolo?.id && <Pulsante variante="secondario" onClick={() => salvaArticolo(false)}>Salva e aggiungi foto</Pulsante>}
            <Pulsante onClick={() => salvaArticolo(true)}>Salva</Pulsante>
          </>
        }>
        {articolo && (
          <div className="space-y-5">
            <ModuloRisorsa nome="catalogo_articoli" valori={articolo} onCambia={setArticolo} escludi={["catalogoId"]} />
            {articolo.id ? (
              <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
                <Allegati tipoEntita="catalogo_articoli" idEntita={articolo.id} titolo="Foto dell'articolo" />
                <p className="mt-1 text-xs text-slate-500">La prima foto caricata è quella mostrata nella scelta materiali e nel PDF. In alternativa indica un link nel campo «Immagine».</p>
              </div>
            ) : <p className="text-xs text-slate-500">Dopo il primo salvataggio potrai caricare le foto.</p>}
          </div>
        )}
      </Finestra>

      <ImportaFile
        aperta={importa}
        onChiudi={() => setImporta(false)}
        titolo={`Importa articoli in «${cat.data.nome}»`}
        campi={CAMPI_IMPORT}
        nota={
          <div className="space-y-3">
            <Avviso>Gli articoli con un codice già presente nel catalogo vengono aggiornati (descrizione, prezzo, unità, immagine); gli altri vengono aggiunti.</Avviso>
            <Scelta etichetta="Gruppo per tutti gli articoli (facoltativo)" vuota="Prendi il gruppo dal file (o «Altro»)" opzioni={GRUPPI_MATERIALI}
              value={gruppoImport} onChange={(e) => setGruppoImport(e.target.value)} />
          </div>
        }
        onConferma={async (righe) => {
          const r = await api.post(`/api/cataloghi/${id}/importa`, { righe, gruppo: gruppoImport || null });
          toast.info(`${r.inseriti} articoli nuovi, ${r.aggiornati} aggiornati`);
          aggiorna();
        }}
      />
    </div>
  );
}
