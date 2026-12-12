// Scheda del cantiere: intestazione con stato e avanzamento, tre schede (Documenti, Operativa, Economica).
import { useEffect, useState } from "react";
import { useLocation, useParams } from "wouter";
import { AlertTriangle, MessageCircle, MoreVertical, Pencil, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import { useSessione } from "@/lib/sessione";
import { useParametro } from "@/lib/url";
import { Indietro } from "@/components/Comuni";
import { InputNumero, SceltaRisorsa } from "@/components/Campi";
import {
  AreaTesto, Barra, Campo, Caricamento, Errore, Etichetta, Finestra, Input, Intestazione, Menu, Pulsante, PulsanteIcona, Scelta, Schede, VoceMenu,
  useConferma, useToast,
} from "@/components/ui";
import { ALIQUOTE_IVA, STATI_CANTIERE } from "@shared/costanti";
import { COLORE_STATO, NOME_STATO, useAggiorna, useCantiere, type Completo } from "./comuni";
import TabDocumenti from "./TabDocumenti";
import TabOperativa from "./TabOperativa";
import TabEconomica from "./TabEconomica";

/** Modifica dei dati del cantiere (cliente, indirizzo, date, fase, importi, link WhatsApp, note). */
export function FinestraDati({ aperta, onChiudi, dati }: { aperta: boolean; onChiudi: () => void; dati: Completo }) {
  const toast = useToast();
  const aggiorna = useAggiorna(dati.cantiere.id);
  const [d, setD] = useState<Record<string, any>>({});
  const [attesa, setAttesa] = useState(false);
  useEffect(() => {
    if (aperta) setD({ ...dati.cantiere });
  }, [aperta]);
  const imposta = (k: string, v: unknown) => setD((x) => ({ ...x, [k]: v }));
  const salva = async () => {
    setAttesa(true);
    try {
      const { nome, clienteId, indirizzo, dataInizio, dataFinePrevista, dataFineEffettiva, fase, stato, importoOpere, importoMateriali, iva, whatsappLink, note } = d;
      await api.patch(`/api/cantieri/${dati.cantiere.id}`, { nome, clienteId, indirizzo, dataInizio, dataFinePrevista, dataFineEffettiva, fase, stato, importoOpere, importoMateriali, iva, whatsappLink, note });
      toast.ok("Dati salvati");
      aggiorna();
      onChiudi();
    } catch (e) {
      toast.errore(e);
    } finally {
      setAttesa(false);
    }
  };
  return (
    <Finestra aperta={aperta} onChiudi={onChiudi} titolo="Dati del cantiere" larga
      piedi={<><Pulsante variante="secondario" onClick={onChiudi}>Annulla</Pulsante><Pulsante onClick={salva} attesa={attesa}>Salva</Pulsante></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input className="sm:col-span-2" etichetta="Nome del cantiere" value={d.nome ?? ""} onChange={(e) => imposta("nome", e.target.value)} />
        <div className="sm:col-span-2">
          <SceltaRisorsa risorsa="clienti" etichetta="Cliente" obbligatorio valore={d.clienteId} titoloIniziale={dati.cliente ? [dati.cliente.nome, dati.cliente.cognome].filter(Boolean).join(" ") || dati.cliente.ragioneSociale : undefined} onCambia={(id) => imposta("clienteId", id)} />
        </div>
        <Input className="sm:col-span-2" etichetta="Indirizzo del cantiere" value={d.indirizzo ?? ""} onChange={(e) => imposta("indirizzo", e.target.value)} />
        <Input etichetta="Data inizio" type="date" value={d.dataInizio ?? ""} onChange={(e) => imposta("dataInizio", e.target.value)} />
        <Input etichetta="Consegna prevista" type="date" value={d.dataFinePrevista ?? ""} onChange={(e) => imposta("dataFinePrevista", e.target.value)} />
        <Input etichetta="Fine lavori effettiva" type="date" value={d.dataFineEffettiva ?? ""} onChange={(e) => imposta("dataFineEffettiva", e.target.value)} />
        <Scelta etichetta="Stato" vuota={false} opzioni={STATI_CANTIERE} value={d.stato ?? "preparazione"} onChange={(e) => imposta("stato", e.target.value)} />
        <Input className="sm:col-span-2" etichetta="Fase attuale" value={d.fase ?? ""} onChange={(e) => imposta("fase", e.target.value)} />
        <Campo etichetta="Importo opere (IVA esclusa)"><InputNumero valore={d.importoOpere} onCambia={(v) => imposta("importoOpere", v)} suffisso="€" /></Campo>
        <Campo etichetta="Importo materiali (IVA esclusa)"><InputNumero valore={d.importoMateriali} onCambia={(v) => imposta("importoMateriali", v)} suffisso="€" /></Campo>
        <Scelta etichetta="Aliquota IVA" vuota={false} opzioni={ALIQUOTE_IVA.map((a) => ({ valore: a, etichetta: `${a}%` }))} value={d.iva ?? 10} onChange={(e) => imposta("iva", Number(e.target.value))} />
        <Input etichetta="Link al gruppo WhatsApp" type="url" placeholder="https://chat.whatsapp.com/…" value={d.whatsappLink ?? ""} onChange={(e) => imposta("whatsappLink", e.target.value)} />
        <AreaTesto className="sm:col-span-2" etichetta="Note" value={d.note ?? ""} onChange={(e) => imposta("note", e.target.value)} />
      </div>
    </Finestra>
  );
}

export default function SchedaCantiere() {
  const params = useParams<{ id: string }>();
  const id = Number(params.id);
  const { puo } = useSessione();
  const toast = useToast();
  const conferma = useConferma();
  const [, vai] = useLocation();
  const q = useCantiere(id);
  const aggiorna = useAggiorna(id);
  const [scheda, setScheda] = useParametro("scheda", "documenti");
  const [dati, setDati] = useState(false);

  if (q.isLoading) return <Caricamento />;
  if (q.error || !q.data) return <div className="space-y-3"><Indietro href="/cantieri" testo="Cantieri" /><Errore errore={q.error ?? new Error("Cantiere non trovato.")} /></div>;
  const d = q.data;
  const c = d.cantiere;
  const scrivi = d.permessi.scrivi;
  const economica = d.permessi.economica && puo("economica");

  const cambiaStato = async (stato: string) => {
    try {
      await api.patch(`/api/cantieri/${id}`, { stato });
      toast.ok(`Cantiere: ${NOME_STATO[stato]}`);
      aggiorna();
    } catch (e) {
      toast.errore(e);
    }
  };
  const elimina = async () => {
    if (!(await conferma({ titolo: "Eliminare il cantiere?", testo: "Il cantiere finirà nel cestino: si può ripristinare entro 30 giorni.", conferma: "Elimina", pericolo: true }))) return;
    try {
      await api.del(`/api/cantieri/${id}`);
      toast.ok("Cantiere eliminato");
      aggiorna();
      vai("/cantieri");
    } catch (e) {
      toast.errore(e);
    }
  };

  const voci = [
    { valore: "documenti", etichetta: "Documenti" },
    { valore: "operativa", etichetta: "Operativa" },
    ...(economica ? [{ valore: "economica", etichetta: "Economica" }] : []),
  ];
  const attiva = voci.some((v) => v.valore === scheda) ? scheda : "documenti";

  return (
    <div>
      <Intestazione
        indietro={<Indietro href="/cantieri" testo="Cantieri" />}
        titolo={c.nome || c.indirizzo || `Cantiere ${c.id}`}
        sottotitolo={
          <span className="flex flex-wrap items-center gap-2">
            <Etichetta colore={COLORE_STATO[c.stato]}>{NOME_STATO[c.stato]}</Etichetta>
            {d.cliente && <span>{[d.cliente.nome, d.cliente.cognome].filter(Boolean).join(" ") || d.cliente.ragioneSociale}</span>}
            {c.indirizzo && c.nome && <span>· {c.indirizzo}</span>}
          </span>
        }
        azioni={
          <>
            {c.whatsappLink && (
              <a href={c.whatsappLink} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-emerald-600 px-4 text-sm font-medium text-white hover:bg-emerald-700">
                <MessageCircle className="h-4 w-4" /> Gruppo WhatsApp
              </a>
            )}
            {scrivi && (
              <>
                <select aria-label="Stato del cantiere" className="campo w-auto min-h-[44px]" value={c.stato} onChange={(e) => cambiaStato(e.target.value)}>
                  {STATI_CANTIERE.map((s) => <option key={s.valore} value={s.valore}>{NOME_STATO[s.valore]}</option>)}
                </select>
                <Pulsante variante="secondario" icona={<Pencil className="h-4 w-4" />} onClick={() => setDati(true)}>Modifica</Pulsante>
                <Menu pulsante={(apri) => <PulsanteIcona etichetta="Altre azioni" onClick={apri}><MoreVertical className="h-5 w-5" /></PulsanteIcona>}>
                  {(chiudi) => <VoceMenu pericolo icona={<Trash2 className="h-4 w-4" />} onClick={() => { chiudi(); elimina(); }}>Elimina cantiere</VoceMenu>}
                </Menu>
              </>
            )}
          </>
        }
      />
      <div className="scheda mb-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="font-medium">Avanzamento generale{c.fase ? ` · fase: ${c.fase}` : ""}</span>
          <span className="flex items-center gap-2">
            {d.giorniRitardo > 0 && c.stato !== "chiuso" && <Etichetta colore="rosso"><AlertTriangle className="mr-1 h-3 w-3" />{d.giorniRitardo} giorni di ritardo</Etichetta>}
            <strong className="tabular-nums">{d.avanzamento}%</strong>
          </span>
        </div>
        <div className="mt-2"><Barra valore={d.avanzamento} colore={d.giorniRitardo > 0 && c.stato !== "chiuso" ? "bg-amber-500" : undefined} /></div>
        <p className="mt-1 text-xs text-slate-500">Documenti completati {d.conteggioDocumenti.completati}/{d.conteggioDocumenti.totale}</p>
      </div>
      <Schede voci={voci} attiva={attiva} onCambia={setScheda} />
      {attiva === "documenti" && <TabDocumenti dati={d} onModifica={() => setDati(true)} />}
      {attiva === "operativa" && <TabOperativa dati={d} />}
      {attiva === "economica" && economica && <TabEconomica dati={d} onModifica={() => setDati(true)} />}
      {scrivi && <FinestraDati aperta={dati} onChiudi={() => setDati(false)} dati={d} />}
    </div>
  );
}
