// Nuova pratica: cliente scelto o creato al volo, commerciale assegnato (obbligatorio), descrizione
// e allegati (planimetrie, video, documenti e foto, nota vocale), caricati subito dopo la creazione.
import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Camera, FileText, Film, Image as Img, Map as Mappa, Mic, Trash2, Upload, UserPlus, Users } from "lucide-react";
import { api } from "@/lib/api";
import { useSessione } from "@/lib/sessione";
import { caricaAllegati, RegistraVoce } from "@/components/Allegati";
import { SceltaRisorsa } from "@/components/Campi";
import { AreaTesto, Finestra, Input, Pulsante, PulsanteIcona, cx, useToast } from "@/components/ui";
import { ModuloCliente, clienteVuoto, erroreCliente, perServer, type DatiCliente } from "../clienti/ModuloCliente";
import { RUOLI_COMMERCIALE, SceltaCommerciale } from "./SceltaCommerciale";

type Gruppo = "planimetria" | "video" | "documento" | "nota_vocale";
const GRUPPI: { valore: Gruppo; titolo: string; aiuto: string; accetta?: string }[] = [
  { valore: "planimetria", titolo: "Planimetrie", aiuto: "PDF o immagini", accetta: "application/pdf,image/*" },
  { valore: "video", titolo: "Video descrittivo", aiuto: "File video (oppure incolla il link sotto)", accetta: "video/*" },
  { valore: "documento", titolo: "Altri documenti e foto", aiuto: "Qualsiasi documento o foto" },
  { valore: "nota_vocale", titolo: "Nota vocale", aiuto: "Registrala dal telefono" },
];

const peso = (b: number) => (b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1).replace(".", ",")} MB` : `${Math.ceil(b / 1024)} kB`);

function ElencoFile({ file, onTogli }: { file: File[]; onTogli: (i: number) => void }) {
  const urls = useMemo(() => file.map((f) => (f.type.startsWith("audio/") || f.type.startsWith("image/") ? URL.createObjectURL(f) : null)), [file]);
  useEffect(() => () => urls.forEach((u) => u && URL.revokeObjectURL(u)), [urls]);
  if (!file.length) return null;
  return (
    <ul className="mt-2 space-y-1.5">
      {file.map((f, i) => (
        <li key={`${f.name}-${i}`} className="flex items-center gap-2 rounded-lg border border-slate-200 p-1.5 text-sm dark:border-slate-800">
          {f.type.startsWith("image/") && urls[i] ? <img src={urls[i]!} alt="" className="h-9 w-9 rounded object-cover" /> : (
            <span className="flex h-9 w-9 items-center justify-center rounded bg-slate-100 text-slate-500 dark:bg-slate-800">
              {f.type.startsWith("video/") ? <Film className="h-4 w-4" /> : f.type.startsWith("audio/") ? <Mic className="h-4 w-4" /> : <FileText className="h-4 w-4" />}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate">{f.name}</p>
            {f.type.startsWith("audio/") && urls[i] ? <audio controls src={urls[i]!} className="mt-1 h-8 w-full" /> : <p className="text-xs text-slate-500">{peso(f.size)}</p>}
          </div>
          <PulsanteIcona etichetta="Togli" onClick={() => onTogli(i)}><Trash2 className="h-4 w-4 text-red-600" /></PulsanteIcona>
        </li>
      ))}
    </ul>
  );
}

function ScegliFile({ gruppo, onAggiungi }: { gruppo: (typeof GRUPPI)[number]; onAggiungi: (f: File[]) => void }) {
  const file = useRef<HTMLInputElement>(null);
  const foto = useRef<HTMLInputElement>(null);
  if (gruppo.valore === "nota_vocale") return <RegistraVoce onFatto={(f) => onAggiungi([f])} />;
  return (
    <div className="flex flex-wrap gap-2">
      <input ref={file} type="file" multiple hidden accept={gruppo.accetta} onChange={(e) => { onAggiungi([...(e.target.files ?? [])]); e.target.value = ""; }} />
      {gruppo.valore !== "video" && (
        <>
          <input ref={foto} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { onAggiungi([...(e.target.files ?? [])]); e.target.value = ""; }} />
          <Pulsante variante="secondario" piccolo icona={<Camera className="h-4 w-4" />} onClick={() => foto.current?.click()}>Foto</Pulsante>
        </>
      )}
      <Pulsante variante="secondario" piccolo icona={<Upload className="h-4 w-4" />} onClick={() => file.current?.click()}>Scegli file</Pulsante>
    </div>
  );
}

const ICONE: Record<Gruppo, typeof Mappa> = { planimetria: Mappa, video: Film, documento: Img, nota_vocale: Mic };

export function NuovaPratica({ aperta, onChiudi, clienteIniziale, onCreata }: { aperta: boolean; onChiudi: () => void; clienteIniziale?: number | null; onCreata: (id: number) => void }) {
  const { utente } = useSessione();
  const toast = useToast();
  const qc = useQueryClient();
  const [modo, setModo] = useState<"esistente" | "nuovo">("esistente");
  const [clienteId, setClienteId] = useState<number | null>(null);
  const [cliente, setCliente] = useState<DatiCliente>(clienteVuoto());
  const [commercialeId, setCommercialeId] = useState<number | null>(null);
  const [titolo, setTitolo] = useState("");
  const [descrizione, setDescrizione] = useState("");
  const [videoLink, setVideoLink] = useState("");
  const [file, setFile] = useState<Record<Gruppo, File[]>>({ planimetria: [], video: [], documento: [], nota_vocale: [] });
  const [attesa, setAttesa] = useState<string | null>(null);
  const [provato, setProvato] = useState(false);

  useEffect(() => {
    if (!aperta) return;
    setModo("esistente");
    setClienteId(clienteIniziale ?? null);
    setCliente(clienteVuoto());
    setCommercialeId(utente && RUOLI_COMMERCIALE.includes(utente.ruolo) ? utente.id : null);
    setTitolo(""); setDescrizione(""); setVideoLink("");
    setFile({ planimetria: [], video: [], documento: [], nota_vocale: [] });
    setProvato(false);
  }, [aperta]);

  const crea = async () => {
    setProvato(true);
    if (modo === "esistente" && !clienteId) return toast.errore("Scegli il cliente oppure creane uno nuovo.");
    if (modo === "nuovo") {
      const err = erroreCliente(cliente);
      if (err) return toast.errore(err);
    }
    if (!commercialeId) return toast.errore("Scegli il commerciale assegnato.");
    setAttesa("Creo la pratica…");
    try {
      const p = await api.post<{ id: number }>("/api/pratiche", {
        clienteId: modo === "esistente" ? clienteId : undefined,
        cliente: modo === "nuovo" ? perServer(cliente) : undefined,
        commercialeId, titolo, descrizione, videoLink,
      });
      let errori = 0;
      for (const g of GRUPPI) {
        if (!file[g.valore].length) continue;
        setAttesa(`Carico ${g.titolo.toLowerCase()}…`);
        try {
          await caricaAllegati("pratiche", p.id, file[g.valore], g.valore);
        } catch (e) {
          errori++;
          toast.errore(e);
        }
      }
      qc.invalidateQueries({ queryKey: ["pratiche"] });
      qc.invalidateQueries({ queryKey: ["clienti"] });
      toast.ok(errori ? "Pratica creata, ma alcuni file non sono stati caricati: riprova dalla scheda." : "Pratica creata");
      onCreata(p.id);
    } catch (e) {
      toast.errore(e);
    } finally {
      setAttesa(null);
    }
  };

  return (
    <Finestra
      aperta={aperta}
      onChiudi={() => !attesa && onChiudi()}
      titolo="Nuova pratica"
      larga
      piedi={
        <>
          <Pulsante variante="secondario" onClick={onChiudi} disabled={!!attesa}>Annulla</Pulsante>
          <Pulsante onClick={crea} attesa={!!attesa}>{attesa ?? "Crea pratica"}</Pulsante>
        </>
      }
    >
      <div className="space-y-5">
        <section>
          <h3 className="mb-2 text-sm font-semibold">Cliente</h3>
          <div className="mb-3 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Cliente">
            {([["esistente", "Cliente esistente", Users], ["nuovo", "Nuovo cliente", UserPlus]] as const).map(([m, et, Icona]) => (
              <button key={m} type="button" role="radio" aria-checked={modo === m} onClick={() => setModo(m)}
                className={cx("flex min-h-[44px] items-center justify-center gap-2 rounded-lg border text-sm font-medium",
                  modo === m ? "border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-900/30 dark:text-brand-200" : "border-slate-300 dark:border-slate-700")}>
                <Icona className="h-4 w-4" /> {et}
              </button>
            ))}
          </div>
          {modo === "esistente" ? (
            <SceltaRisorsa risorsa="clienti" etichetta="Cliente" obbligatorio valore={clienteId} onCambia={(id) => setClienteId(id)} segnaposto="Cerca per nome, telefono, indirizzo…" />
          ) : (
            <ModuloCliente valori={cliente} onCambia={setCliente} />
          )}
          {provato && modo === "esistente" && !clienteId && <p className="mt-1 text-xs text-red-600">Scegli il cliente.</p>}
        </section>

        <section className="space-y-3">
          <h3 className="text-sm font-semibold">Lavoro</h3>
          <SceltaCommerciale valore={commercialeId} onCambia={setCommercialeId} errore={provato && !commercialeId} />
          {provato && !commercialeId && <p className="-mt-2 text-xs text-red-600">Il commerciale è obbligatorio.</p>}
          <Input etichetta="Titolo breve" placeholder="es. Ristrutturazione bagno" value={titolo} onChange={(e) => setTitolo(e.target.value)} maxLength={200} />
          <AreaTesto etichetta="Descrizione del lavoro" rows={4} value={descrizione} onChange={(e) => setDescrizione(e.target.value)} placeholder="Cosa chiede il cliente, tempi, particolarità…" />
        </section>

        <section className="space-y-4">
          <h3 className="text-sm font-semibold">Allegati</h3>
          {GRUPPI.map((g) => {
            const Icona = ICONE[g.valore];
            return (
              <div key={g.valore} className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="flex items-center gap-2 text-sm font-medium"><Icona className="h-4 w-4 text-slate-400" /> {g.titolo}</p>
                    <p className="text-xs text-slate-500">{g.aiuto}</p>
                  </div>
                  <ScegliFile gruppo={g} onAggiungi={(f) => setFile((x) => ({ ...x, [g.valore]: [...x[g.valore], ...f] }))} />
                </div>
                <ElencoFile file={file[g.valore]} onTogli={(i) => setFile((x) => ({ ...x, [g.valore]: x[g.valore].filter((_, j) => j !== i) }))} />
                {g.valore === "video" && (
                  <Input className="mt-2" etichetta="Link al video" type="url" inputMode="url" placeholder="https://…" value={videoLink} onChange={(e) => setVideoLink(e.target.value)} />
                )}
              </div>
            );
          })}
        </section>
      </div>
    </Finestra>
  );
}
