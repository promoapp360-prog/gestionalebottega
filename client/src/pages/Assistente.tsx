// Assistente AI facoltativo: compare solo se il server ha la chiave ANTHROPIC_API_KEY.
// Ogni proposta va controllata e confermata: l'assistente non salva nulla da solo.
import { useEffect, useRef, useState } from "react";
import { Camera, Send, Sparkles } from "lucide-react";
import { api } from "@/lib/api";
import { useSessione } from "@/lib/sessione";
import { useParametro } from "@/lib/url";
import { AreaTesto, Avviso, Input, Intestazione, Pulsante, Scelta, Scheda, Schede, Spunta, Vuoto, cx, useToast } from "@/components/ui";
import { InputNumero, SceltaRisorsa } from "@/components/Campi";
import { ridimensiona } from "@/components/Allegati";
import { TIPI_COSTO, UNITA_MISURA } from "@shared/costanti";
import { euro } from "@shared/formati";

const AVVISO = "Le risposte dell'assistente possono contenere errori: controlla sempre prima di salvare.";

function NuovaVoce() {
  const toast = useToast();
  const { puo } = useSessione();
  const [frase, setFrase] = useState("");
  const [p, setP] = useState<any>(null);
  const [attesa, setAttesa] = useState(false);
  const proponi = async () => {
    setAttesa(true);
    try { setP(await api.post("/api/assistente/voce", { frase })); } catch (e) { toast.errore(e); } finally { setAttesa(false); }
  };
  const salva = async () => {
    setAttesa(true);
    try {
      const { nota, ...voce } = p;
      await api.post("/api/prezzario_voci", voce);
      toast.ok("Voce aggiunta al prezzario");
      setP(null); setFrase("");
    } catch (e) { toast.errore(e); } finally { setAttesa(false); }
  };
  return (
    <div className="space-y-4">
      <Scheda titolo="Descrivi la lavorazione">
        <div className="space-y-3">
          <AreaTesto rows={3} etichetta="Frase" placeholder="Es. posa parquet prefinito incollato, 45 euro al mq, il posatore ne chiede 30"
            value={frase} onChange={(e) => setFrase(e.target.value)} />
          <Pulsante icona={<Sparkles className="h-4 w-4" />} onClick={proponi} attesa={attesa && !p} disabled={frase.trim().length < 3}>Proponi la voce</Pulsante>
        </div>
      </Scheda>
      {p && (
        <Scheda titolo="Proposta da controllare">
          <div className="space-y-3">
            {p.nota && <Avviso tipo="attenzione">{p.nota}</Avviso>}
            <SceltaRisorsa risorsa="prezzario_categorie" etichetta="Categoria" valore={p.categoriaId} onCambia={(id) => setP({ ...p, categoriaId: id })} obbligatorio />
            <div className="grid gap-3 sm:grid-cols-3">
              <Input etichetta="Codice" value={p.codice ?? ""} onChange={(e) => setP({ ...p, codice: e.target.value || null })} />
              <Scelta etichetta="Unità di misura" vuota={false} opzioni={UNITA_MISURA.map((u) => ({ valore: u, etichetta: u }))} value={p.um} onChange={(e) => setP({ ...p, um: e.target.value })} />
              <label className="block text-sm"><span className="etichetta">Prezzo al cliente (€)</span><InputNumero valore={p.prezzo} onCambia={(v) => setP({ ...p, prezzo: v ?? 0 })} /></label>
            </div>
            {puo("prezziInterni") && (
              <label className="block text-sm sm:w-1/3"><span className="etichetta">Prezzo subappaltatore (€)</span><InputNumero valore={p.prezzoSub} onCambia={(v) => setP({ ...p, prezzoSub: v })} /></label>
            )}
            <AreaTesto etichetta="Descrizione" rows={4} value={p.descrizione} onChange={(e) => setP({ ...p, descrizione: e.target.value })} />
            <div className="flex flex-wrap gap-2">
              <Pulsante onClick={salva} attesa={attesa} disabled={!p.categoriaId || !p.descrizione}>Aggiungi al prezzario</Pulsante>
              <Pulsante variante="secondario" onClick={() => setP(null)}>Scarta</Pulsante>
            </div>
          </div>
        </Scheda>
      )}
    </div>
  );
}

function LeggiFattura() {
  const toast = useToast();
  const file = useRef<HTMLInputElement>(null);
  const [doc, setDoc] = useState<File | null>(null);
  const [p, setP] = useState<any>(null);
  const [cantiereId, setCantiereId] = useState<number | null>(null);
  const [attesa, setAttesa] = useState(false);
  const leggi = async (f: File) => {
    const pronto = f.type.startsWith("image/") ? await ridimensiona(f) : f;
    setDoc(pronto); setP(null); setAttesa(true);
    try {
      const fd = new FormData();
      fd.set("file", pronto);
      setP(await api.post("/api/assistente/fattura", fd));
    } catch (e) { toast.errore(e); } finally { setAttesa(false); }
  };
  const conferma = async () => {
    if (!cantiereId) return toast.errore("Scegli il cantiere.");
    setAttesa(true);
    try {
      const fd = new FormData();
      const descr = [p.fornitore, p.numero && `n. ${p.numero}`, p.descrizione].filter(Boolean).join(" · ");
      Object.entries({ cantiereId, tipo: p.tipo, gruppo: p.gruppo, descrizione: descr, importo: p.totale, data: p.data, pagato: !!p.pagato }).forEach(([k, v]) => fd.set(k, String(v)));
      if (doc) fd.set("file", doc);
      await api.post("/api/assistente/fattura/conferma", fd);
      toast.ok("Costo registrato sul cantiere");
      setP(null); setDoc(null);
    } catch (e) { toast.errore(e); } finally { setAttesa(false); }
  };
  return (
    <div className="space-y-4">
      <Scheda titolo="Foto della fattura, dello scontrino o della bolla">
        <input ref={file} type="file" accept="image/*,application/pdf" capture="environment" hidden onChange={(e) => e.target.files?.[0] && leggi(e.target.files[0])} />
        <div className="flex flex-wrap items-center gap-3">
          <Pulsante icona={<Camera className="h-4 w-4" />} onClick={() => file.current?.click()} attesa={attesa && !p}>Scatta o scegli il file</Pulsante>
          {doc && <span className="text-sm text-slate-500">{doc.name}</span>}
        </div>
      </Scheda>
      {p && (
        <Scheda titolo="Dati letti: controllali prima di salvare">
          <div className="space-y-3">
            {p.nota && <Avviso tipo="attenzione">{p.nota}</Avviso>}
            <SceltaRisorsa risorsa="cantieri" etichetta="Cantiere" valore={cantiereId} onCambia={setCantiereId} obbligatorio />
            <div className="grid gap-3 sm:grid-cols-2">
              <Input etichetta="Fornitore" value={p.fornitore} onChange={(e) => setP({ ...p, fornitore: e.target.value })} />
              <Input etichetta="Numero documento" value={p.numero} onChange={(e) => setP({ ...p, numero: e.target.value })} />
              <Input etichetta="Data" type="date" value={p.data} onChange={(e) => setP({ ...p, data: e.target.value })} />
              <label className="block text-sm"><span className="etichetta">Totale (€)</span><InputNumero valore={p.totale} onCambia={(v) => setP({ ...p, totale: v ?? 0 })} /></label>
              <Scelta etichetta="Tipo di costo" vuota={false} opzioni={TIPI_COSTO} value={p.tipo} onChange={(e) => setP({ ...p, tipo: e.target.value })} />
              <Scelta etichetta="Gruppo" vuota={false} opzioni={[{ valore: "opere", etichetta: "Opere" }, { valore: "materiali", etichetta: "Materiali" }]} value={p.gruppo} onChange={(e) => setP({ ...p, gruppo: e.target.value })} />
            </div>
            <p className="text-sm text-slate-500">Imponibile {euro(p.imponibile)} · IVA {euro(p.iva)}</p>
            <AreaTesto etichetta="Descrizione" rows={2} value={p.descrizione} onChange={(e) => setP({ ...p, descrizione: e.target.value })} />
            <Spunta etichetta="Già pagato" checked={!!p.pagato} onChange={(v) => setP({ ...p, pagato: v })} />
            <div className="flex flex-wrap gap-2">
              <Pulsante onClick={conferma} attesa={attesa} disabled={!cantiereId}>Registra il costo</Pulsante>
              <Pulsante variante="secondario" onClick={() => { setP(null); setDoc(null); }}>Scarta</Pulsante>
            </div>
          </div>
        </Scheda>
      )}
    </div>
  );
}

interface Msg { ruolo: "utente" | "assistente"; testo: string }

function Chat() {
  const toast = useToast();
  const [messaggi, setMessaggi] = useState<Msg[]>([]);
  const [testo, setTesto] = useState("");
  const [attesa, setAttesa] = useState(false);
  const fondo = useRef<HTMLDivElement>(null);
  useEffect(() => fondo.current?.scrollIntoView({ behavior: "smooth", block: "end" }), [messaggi, attesa]);
  const invia = async () => {
    const domanda = testo.trim();
    if (!domanda || attesa) return;
    const nuovi: Msg[] = [...messaggi, { ruolo: "utente", testo: domanda }];
    setMessaggi(nuovi); setTesto(""); setAttesa(true);
    try {
      const r = await api.post<{ risposta: string }>("/api/assistente/chat", { messaggi: nuovi });
      setMessaggi([...nuovi, { ruolo: "assistente", testo: r.risposta }]);
    } catch (e) {
      toast.errore(e);
      setMessaggi(messaggi); setTesto(domanda);
    } finally { setAttesa(false); }
  };
  const esempi = ["Quanto costa al mq la posa di piastrelle?", "Quali cantieri sono in ritardo?", "Quali rate devo incassare questo mese?"];
  return (
    <Scheda corpo={false}>
      <div className="flex h-[60vh] min-h-[360px] flex-col">
        <div className="flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
          {!messaggi.length && (
            <div className="space-y-2 text-sm text-slate-500">
              <p>Fai una domanda sul prezzario o sui cantieri. Per esempio:</p>
              <div className="flex flex-wrap gap-2">
                {esempi.map((e) => <button key={e} type="button" onClick={() => setTesto(e)} className="rounded-full border border-slate-300 px-3 py-1.5 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800">{e}</button>)}
              </div>
            </div>
          )}
          {messaggi.map((m, i) => (
            <div key={i} className={cx("max-w-[85%] whitespace-pre-wrap rounded-2xl px-4 py-2 text-sm", m.ruolo === "utente" ? "ml-auto bg-brand-500 text-white" : "bg-slate-100 dark:bg-slate-800")}>{m.testo}</div>
          ))}
          {attesa && <div className="w-24 animate-pulse rounded-2xl bg-slate-100 px-4 py-2 text-sm dark:bg-slate-800">Penso…</div>}
          <div ref={fondo} />
        </div>
        <form className="flex gap-2 border-t border-slate-200 p-3 dark:border-slate-800" onSubmit={(e) => { e.preventDefault(); invia(); }}>
          <input className="campo flex-1" aria-label="Domanda" placeholder="Scrivi la domanda…" value={testo} onChange={(e) => setTesto(e.target.value)} />
          <Pulsante type="submit" icona={<Send className="h-4 w-4" />} attesa={attesa} disabled={!testo.trim()}>Invia</Pulsante>
        </form>
      </div>
    </Scheda>
  );
}

export default function Assistente() {
  const { utente, puo } = useSessione();
  const [scheda, setScheda] = useParametro("scheda", "chat");
  if (!(utente as any)?.assistente) {
    return <Vuoto titolo="Assistente non attivo" testo="Per attivarlo va aggiunto il Secret ANTHROPIC_API_KEY su Replit e riavviata l'app." />;
  }
  const voci = [
    { valore: "chat", etichetta: "Domande" },
    ...(puo("prezzario") ? [{ valore: "voce", etichetta: "Nuova voce di prezzario" }] : []),
    ...(puo("economica") ? [{ valore: "fattura", etichetta: "Leggi una fattura" }] : []),
  ];
  const attiva = voci.find((v) => v.valore === scheda)?.valore ?? "chat";
  return (
    <div className="mx-auto max-w-3xl">
      <Intestazione titolo="Assistente" sottotitolo={AVVISO} />
      <div className="mb-4"><Schede voci={voci} attiva={attiva} onCambia={setScheda} /></div>
      {attiva === "chat" && <Chat />}
      {attiva === "voce" && <NuovaVoce />}
      {attiva === "fattura" && <LeggiFattura />}
    </div>
  );
}
