// Cestino: elementi eliminati negli ultimi 30 giorni, ripristino ed eliminazione definitiva (solo Titolare).
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { RotateCcw, Search, Trash2, XCircle } from "lucide-react";
import { api } from "@/lib/api";
import { useSessione } from "@/lib/sessione";
import { Avviso, Caricamento, Errore, Etichetta, Intestazione, Pulsante, Scelta, Vuoto, cx, useConferma, useToast } from "@/components/ui";
import { dataOra as fmtDataOra } from "@shared/formati";

interface Voce { risorsa: string; gruppo: string; id: number; titolo: string; eliminatoIl: string }

const GIORNI_CESTINO = 30;

function giorniRimasti(eliminatoIl: string): number {
  const passati = (Date.now() - new Date(eliminatoIl).getTime()) / 86_400_000;
  return Math.max(0, Math.ceil(GIORNI_CESTINO - passati));
}

export default function Cestino() {
  const { puo } = useSessione();
  const toast = useToast();
  const conferma = useConferma();
  const qc = useQueryClient();
  const titolare = puo("svuotaCestino");
  const [gruppo, setGruppo] = useState("");
  const [testo, setTesto] = useState("");
  const [lavoro, setLavoro] = useState<string | null>(null);

  const q = useQuery<Voce[]>({ queryKey: ["cestino"], queryFn: () => api.get("/api/cestino") });
  const gruppi = useMemo(() => [...new Set((q.data ?? []).map((v) => v.gruppo))].sort(), [q.data]);
  const voci = (q.data ?? []).filter((v) => (!gruppo || v.gruppo === gruppo) && (!testo || v.titolo.toLowerCase().includes(testo.toLowerCase())));

  const aggiorna = () => qc.invalidateQueries();

  const ripristina = async (v: Voce) => {
    setLavoro(`${v.risorsa}-${v.id}`);
    try {
      await api.post(`/api/cestino/${v.risorsa}/${v.id}/ripristina`);
      toast.ok(`"${v.titolo}" ripristinato`);
      aggiorna();
    } catch (e) {
      toast.errore(e);
    } finally {
      setLavoro(null);
    }
  };

  const eliminaDefinitivo = async (v: Voce) => {
    const ok = await conferma({
      titolo: "Eliminare per sempre?",
      testo: <>L'elemento <strong>{v.titolo}</strong> verrà cancellato definitivamente e non potrà più essere recuperato.</>,
      conferma: "Elimina per sempre",
      pericolo: true,
      parola: "ELIMINA",
    });
    if (!ok) return;
    setLavoro(`${v.risorsa}-${v.id}`);
    try {
      await api.del(`/api/cestino/${v.risorsa}/${v.id}`);
      toast.ok("Eliminato definitivamente");
      aggiorna();
    } catch (e: any) {
      toast.errore(e?.stato === 409 ? "Non si può eliminare: altri elementi (anche nel cestino) sono ancora collegati. Elimina prima quelli." : e);
    } finally {
      setLavoro(null);
    }
  };

  const svuota = async () => {
    const ok = await conferma({
      titolo: "Svuotare il cestino?",
      testo: <>Tutti i {q.data?.length ?? 0} elementi nel cestino verranno cancellati definitivamente. L'operazione <strong>non si può annullare</strong>.</>,
      conferma: "Svuota cestino",
      pericolo: true,
      parola: "SVUOTA",
    });
    if (!ok) return;
    setLavoro("svuota");
    try {
      const r = await api.post<{ ok: boolean; nonEliminati: number }>("/api/cestino/svuota");
      if (r.nonEliminati) toast.info(`Cestino svuotato. ${r.nonEliminati} elementi non si possono eliminare perché collegati ad altri dati ancora attivi.`);
      else toast.ok("Cestino svuotato");
      aggiorna();
    } catch (e) {
      toast.errore(e);
    } finally {
      setLavoro(null);
    }
  };

  return (
    <div>
      <Intestazione
        titolo="Cestino"
        sottotitolo={`Gli elementi eliminati restano qui per ${GIORNI_CESTINO} giorni, poi vengono cancellati da soli.`}
        azioni={titolare && !!q.data?.length && (
          <Pulsante variante="pericolo" icona={<Trash2 className="h-4 w-4" />} onClick={svuota} attesa={lavoro === "svuota"}>Svuota cestino</Pulsante>
        )}
      />
      {!titolare && <div className="mb-4"><Avviso>Puoi ripristinare gli elementi. Solo il Titolare può eliminarli definitivamente o svuotare il cestino.</Avviso></div>}
      <Errore errore={q.error} />
      {q.isLoading ? <Caricamento /> : !q.data?.length ? (
        <div className="scheda">
          <Vuoto icona={<Trash2 className="h-6 w-6" />} titolo="Il cestino è vuoto" testo="Quando elimini qualcosa (un cliente, un preventivo, un file…) lo ritrovi qui e puoi ripristinarlo entro 30 giorni." />
        </div>
      ) : (
        <>
          <div className="mb-3 grid gap-2 sm:grid-cols-[1fr_240px]">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input className="campo pl-9" placeholder="Cerca nel cestino…" value={testo} onChange={(e) => setTesto(e.target.value)} aria-label="Cerca" />
            </div>
            <Scelta aria-label="Tipo" value={gruppo} onChange={(e) => setGruppo(e.target.value)} vuota="Tutti i tipi" opzioni={gruppi.map((g) => ({ valore: g, etichetta: g }))} />
          </div>
          {voci.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">Nessun elemento corrisponde alla ricerca.</p>
          ) : (
            <ul className="scheda divide-y divide-slate-100 dark:divide-slate-800">
              {voci.map((v) => {
                const giorni = giorniRimasti(v.eliminatoIl);
                const occupato = lavoro === `${v.risorsa}-${v.id}`;
                return (
                  <li key={`${v.risorsa}-${v.id}`} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:gap-4 sm:px-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Etichetta>{v.gruppo}</Etichetta>
                        <span className={cx("text-xs font-medium", giorni <= 3 ? "text-red-600" : giorni <= 7 ? "text-amber-600" : "text-slate-500")}>
                          {giorni === 0 ? "Verrà cancellato a breve" : giorni === 1 ? "Ancora 1 giorno" : `Ancora ${giorni} giorni`}
                        </span>
                      </div>
                      <p className="mt-1 truncate text-sm font-medium">{v.titolo || `Elemento ${v.id}`}</p>
                      <p className="text-xs text-slate-500">Eliminato il {fmtDataOra(v.eliminatoIl)}</p>
                    </div>
                    <div className="flex gap-2">
                      <Pulsante variante="secondario" icona={<RotateCcw className="h-4 w-4" />} onClick={() => ripristina(v)} attesa={occupato} className="flex-1 sm:flex-none">Ripristina</Pulsante>
                      {titolare && (
                        <Pulsante variante="fantasma" icona={<XCircle className="h-4 w-4" />} onClick={() => eliminaDefinitivo(v)} disabled={occupato} className="flex-1 text-red-600 sm:flex-none dark:text-red-400">Elimina per sempre</Pulsante>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
