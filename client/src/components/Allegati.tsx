// Riquadro dei file collegati a un elemento: carica (anche dalla fotocamera), registra note vocali, apri, elimina.
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Camera, FileText, Image as Img, Mic, Square, Trash2, Upload, Music, Film, Download } from "lucide-react";
import { api, qs } from "@/lib/api";
import { dataOra } from "@shared/formati";
import { Pulsante, PulsanteIcona, useConferma, useToast, cx } from "./ui";

export interface Allegato { id: number; nome: string; tipo: string | null; dimensione: number | null; categoria: string | null; descrizione: string | null; creatoIl: string }

const MAX_LATO = 1600;

/** Ridimensiona le immagini a 1600 px sul lato lungo prima di caricarle (meno peso, meno memoria sul server). */
export async function ridimensiona(file: File): Promise<File> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scala = Math.min(1, MAX_LATO / Math.max(bmp.width, bmp.height));
    if (scala === 1 && file.size < 1.5 * 1024 * 1024) return file;
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * scala);
    c.height = Math.round(bmp.height * scala);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.85));
    if (!blob) return file;
    return new File([blob], file.name.replace(/\.(png|webp|jpe?g)$/i, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return file;
  }
}

export async function caricaAllegati(tipoEntita: string, idEntita: number, files: File[], categoria?: string) {
  const fd = new FormData();
  fd.set("tipoEntita", tipoEntita);
  fd.set("idEntita", String(idEntita));
  if (categoria) fd.set("categoria", categoria);
  for (const f of files) fd.append("file", await ridimensiona(f));
  return api.post<Allegato[]>("/api/allegati", fd);
}

function Icona({ tipo }: { tipo: string | null }) {
  if (tipo?.startsWith("image/")) return <Img className="h-5 w-5" />;
  if (tipo?.startsWith("audio/")) return <Music className="h-5 w-5" />;
  if (tipo?.startsWith("video/")) return <Film className="h-5 w-5" />;
  return <FileText className="h-5 w-5" />;
}

const peso = (b: number | null) => (!b ? "" : b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1).replace(".", ",")} MB` : `${Math.ceil(b / 1024)} kB`);

export function useAllegati(tipoEntita: string, idEntita: number | null | undefined, categoria?: string) {
  return useQuery<Allegato[]>({
    queryKey: ["allegati", tipoEntita, idEntita, categoria],
    queryFn: () => api.get(`/api/allegati${qs({ tipoEntita, idEntita, categoria })}`),
    enabled: !!idEntita,
  });
}

/** Registratore di note vocali dal microfono del telefono. */
export function RegistraVoce({ onFatto }: { onFatto: (f: File) => void }) {
  const [rec, setRec] = useState<MediaRecorder | null>(null);
  const [secondi, setSecondi] = useState(0);
  const toast = useToast();
  useEffect(() => {
    if (!rec) return;
    const t = setInterval(() => setSecondi((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [rec]);
  if (typeof window !== "undefined" && !("MediaRecorder" in window)) return null;
  const avvia = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const tipo = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg"].find((t) => MediaRecorder.isTypeSupported(t)) ?? "";
      const r = new MediaRecorder(stream, tipo ? { mimeType: tipo } : undefined);
      const pezzi: Blob[] = [];
      r.ondataavailable = (e) => e.data.size && pezzi.push(e.data);
      r.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const mime = (r.mimeType || "audio/webm").split(";")[0];
        const est = mime.includes("mp4") ? "m4a" : mime.includes("ogg") ? "ogg" : "webm";
        const ora = new Date().toLocaleString("it-IT").replace(/[/:, ]+/g, "-");
        onFatto(new File(pezzi, `nota-vocale-${ora}.${est}`, { type: mime }));
        setRec(null);
      };
      r.start();
      setSecondi(0);
      setRec(r);
    } catch {
      toast.errore("Microfono non disponibile: controlla i permessi del browser.");
    }
  };
  return rec ? (
    <Pulsante variante="pericolo" piccolo icona={<Square className="h-4 w-4" />} onClick={() => rec.stop()}>
      Ferma ({Math.floor(secondi / 60)}:{String(secondi % 60).padStart(2, "0")})
    </Pulsante>
  ) : (
    <Pulsante variante="secondario" piccolo icona={<Mic className="h-4 w-4" />} onClick={avvia}>Nota vocale</Pulsante>
  );
}

export function Allegati({
  tipoEntita, idEntita, categoria, titolo = "File", sola_lettura, voce, compatto, selezionabili, onSelezione,
}: {
  tipoEntita: string; idEntita: number; categoria?: string; titolo?: string; sola_lettura?: boolean; voce?: boolean; compatto?: boolean;
  selezionabili?: boolean; onSelezione?: (ids: number[]) => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const conferma = useConferma();
  const file = useRef<HTMLInputElement>(null);
  const foto = useRef<HTMLInputElement>(null);
  const [carico, setCarico] = useState(false);
  const [scelti, setScelti] = useState<number[]>([]);
  const q = useAllegati(tipoEntita, idEntita, categoria);

  const carica = async (lista: File[]) => {
    if (!lista.length) return;
    setCarico(true);
    try {
      await caricaAllegati(tipoEntita, idEntita, lista, categoria);
      qc.invalidateQueries({ queryKey: ["allegati", tipoEntita, idEntita] });
      toast.ok(lista.length > 1 ? `${lista.length} file caricati` : "File caricato");
    } catch (e) {
      toast.errore(e);
    } finally {
      setCarico(false);
    }
  };

  const elimina = async (a: Allegato) => {
    if (!(await conferma({ titolo: "Eliminare il file?", testo: `"${a.nome}" finirà nel cestino.`, conferma: "Elimina", pericolo: true }))) return;
    await api.del(`/api/allegati/${a.id}`).catch(toast.errore);
    qc.invalidateQueries({ queryKey: ["allegati", tipoEntita, idEntita] });
  };

  const cambiaScelta = (id: number) => {
    const n = scelti.includes(id) ? scelti.filter((x) => x !== id) : [...scelti, id];
    setScelti(n);
    onSelezione?.(n);
  };

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        {titolo && <h3 className="text-sm font-semibold">{titolo}</h3>}
        {!sola_lettura && (
          <div className="flex flex-wrap gap-2">
            <input ref={file} type="file" multiple hidden onChange={(e) => { carica([...(e.target.files ?? [])]); e.target.value = ""; }} />
            <input ref={foto} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { carica([...(e.target.files ?? [])]); e.target.value = ""; }} />
            <Pulsante variante="secondario" piccolo icona={<Camera className="h-4 w-4" />} onClick={() => foto.current?.click()} attesa={carico}>Foto</Pulsante>
            <Pulsante variante="secondario" piccolo icona={<Upload className="h-4 w-4" />} onClick={() => file.current?.click()} attesa={carico}>Carica</Pulsante>
            {voce && <RegistraVoce onFatto={(f) => carica([f])} />}
          </div>
        )}
      </div>
      {q.data?.length === 0 && <p className="rounded-lg border border-dashed border-slate-300 p-4 text-center text-sm text-slate-500 dark:border-slate-700">Nessun file. {!sola_lettura && "Carica un documento o scatta una foto."}</p>}
      <ul className={cx("grid gap-2", compatto ? "grid-cols-1" : "grid-cols-1 sm:grid-cols-2")}>
        {q.data?.map((a) => (
          <li key={a.id} className="flex items-center gap-3 rounded-lg border border-slate-200 p-2 dark:border-slate-800">
            {selezionabili && <input type="checkbox" className="h-5 w-5" checked={scelti.includes(a.id)} onChange={() => cambiaScelta(a.id)} aria-label={`Seleziona ${a.nome}`} />}
            {a.tipo?.startsWith("image/") ? (
              <a href={`/api/file/${a.id}`} target="_blank" rel="noreferrer" className="shrink-0">
                <img src={`/api/file/${a.id}`} alt={a.nome} loading="lazy" className="h-12 w-12 rounded object-cover" />
              </a>
            ) : (
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded bg-slate-100 text-slate-500 dark:bg-slate-800"><Icona tipo={a.tipo} /></div>
            )}
            <div className="min-w-0 flex-1">
              <a href={`/api/file/${a.id}`} target="_blank" rel="noreferrer" className="block truncate text-sm font-medium hover:underline">{a.nome}</a>
              <p className="text-xs text-slate-500">{dataOra(a.creatoIl)} {peso(a.dimensione) && `· ${peso(a.dimensione)}`}</p>
              {a.tipo?.startsWith("audio/") && <audio controls preload="none" src={`/api/file/${a.id}`} className="mt-1 h-8 w-full" />}
            </div>
            <a href={`/api/file/${a.id}?scarica=1`} className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Scarica"><Download className="h-4 w-4" /></a>
            {!sola_lettura && <PulsanteIcona etichetta="Elimina file" onClick={() => elimina(a)}><Trash2 className="h-4 w-4 text-red-600" /></PulsanteIcona>}
          </li>
        ))}
      </ul>
    </div>
  );
}
