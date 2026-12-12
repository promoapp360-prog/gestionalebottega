// Scheda pratica: stato, dati del lavoro, cliente, sopralluogo, preventivo creato e allegati.
import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { Archive, CheckCircle2, ClipboardList, ExternalLink, FileText, Mail, MapPin, MoreVertical, Phone, Printer, Trash2, User } from "lucide-react";
import { api, useDato } from "@/lib/api";
import { useSessione } from "@/lib/sessione";
import { Indietro, LinkPdf, PulsanteWhatsapp } from "@/components/Comuni";
import { Allegati } from "@/components/Allegati";
import { STATI_PREVENTIVO, STATI_CANTIERE, TIPI_LAVORO, etichetta } from "@shared/costanti";
import { data, dataOra, indirizzo, nomeCliente } from "@shared/formati";
import {
  AreaTesto, Caricamento, Errore, Etichetta, Input, Intestazione, Menu, Pulsante, PulsanteIcona, Scheda, VoceMenu, useConferma, useToast,
} from "@/components/ui";
import { COLORE_STATO, STATI_PRATICA, nomeStato } from "./stati";
import { SceltaCommerciale } from "./SceltaCommerciale";

export default function SchedaPratica({ params }: { params: { id: string } }) {
  const id = Number(params.id);
  const [, vai] = useLocation();
  const { puo } = useSessione();
  const toast = useToast();
  const conferma = useConferma();
  const qc = useQueryClient();
  const q = useDato<any>(`/api/pratiche/${id}`, ["pratiche", "scheda", id]);
  const [dati, setDati] = useState({ titolo: "", descrizione: "", videoLink: "", commercialeId: null as number | null });
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    if (q.data) setDati({ titolo: q.data.titolo ?? "", descrizione: q.data.descrizione ?? "", videoLink: q.data.videoLink ?? "", commercialeId: q.data.commercialeId });
  }, [q.data]);

  if (q.isLoading) return <Caricamento />;
  if (q.error || !q.data) return <div><Indietro href="/pratiche" testo="Pratiche" /><Errore errore={q.error ?? new Error("Pratica non trovata.")} /></div>;
  const p = q.data;
  const c = p.cliente;
  const sop = p.sopralluogo;
  const modificato = dati.titolo !== (p.titolo ?? "") || dati.descrizione !== (p.descrizione ?? "") || dati.videoLink !== (p.videoLink ?? "") || dati.commercialeId !== p.commercialeId;

  const aggiorna = () => qc.invalidateQueries({ queryKey: ["pratiche"] });
  const cambiaStato = async (stato: string) => {
    try {
      await api.patch(`/api/pratiche/${id}`, { stato });
      toast.ok(`Stato: ${nomeStato(stato)}`);
      aggiorna();
    } catch (e) {
      toast.errore(e);
    }
  };
  const salva = async () => {
    if (!dati.commercialeId) return toast.errore("Il commerciale assegnato è obbligatorio.");
    setSalvando(true);
    try {
      await api.patch(`/api/pratiche/${id}`, dati);
      toast.ok("Pratica salvata");
      aggiorna();
    } catch (e) {
      toast.errore(e);
    } finally {
      setSalvando(false);
    }
  };
  const elimina = async () => {
    if (!(await conferma({ titolo: "Eliminare la pratica?", testo: "La pratica finirà nel cestino e potrà essere ripristinata entro 30 giorni.", conferma: "Elimina", pericolo: true }))) return;
    try {
      await api.del(`/api/pratiche/${id}`);
      aggiorna();
      toast.ok("Pratica spostata nel cestino");
      vai("/pratiche");
    } catch (e) {
      toast.errore(e);
    }
  };

  return (
    <div>
      <Intestazione
        indietro={<Indietro href="/pratiche" testo="Pratiche" />}
        titolo={nomeCliente(c) || `Pratica ${id}`}
        sottotitolo={<span className="flex flex-wrap items-center gap-2">Pratica n. {id} · aperta il {data(p.creatoIl)} <Etichetta colore={COLORE_STATO[p.stato]}>{nomeStato(p.stato)}</Etichetta></span>}
        azioni={
          <>
            <Link href={`/pratiche/${id}/sopralluogo`} className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-brand-500 px-4 text-sm font-medium text-white hover:bg-brand-600">
              <ClipboardList className="h-4 w-4" /> {sop ? "Apri sopralluogo" : "Fai il sopralluogo"}
            </Link>
            <Menu pulsante={(apri) => <PulsanteIcona etichetta="Altre azioni" onClick={apri} className="border border-slate-300 dark:border-slate-700"><MoreVertical className="h-5 w-5" /></PulsanteIcona>}>
              {(chiudi) => (
                <>
                  {p.stato !== "archiviata" && <VoceMenu icona={<Archive className="h-4 w-4" />} onClick={() => { chiudi(); cambiaStato("archiviata"); }}>Archivia</VoceMenu>}
                  <VoceMenu icona={<Trash2 className="h-4 w-4" />} pericolo onClick={() => { chiudi(); elimina(); }}>Elimina</VoceMenu>
                </>
              )}
            </Menu>
          </>
        }
      />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-4">
          <Scheda titolo="Stato della pratica">
            <div className="scorri-x -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
              {STATI_PRATICA.map((s, i) => (
                <button key={s.valore} type="button" onClick={() => s.valore !== p.stato && cambiaStato(s.valore)} aria-pressed={p.stato === s.valore}
                  className={`flex min-h-[44px] shrink-0 items-center gap-2 rounded-lg border px-3 text-sm ${p.stato === s.valore ? "border-brand-500 bg-brand-500 font-medium text-white" : "border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"}`}>
                  {s.valore !== "archiviata" && <span className="text-xs opacity-70">{i + 1}</span>} {s.etichetta}
                </button>
              ))}
            </div>
          </Scheda>

          <Scheda titolo="Lavoro richiesto">
            <div className="space-y-3">
              <Input etichetta="Titolo breve" value={dati.titolo} onChange={(e) => setDati({ ...dati, titolo: e.target.value })} maxLength={200} />
              <AreaTesto etichetta="Descrizione del lavoro" rows={4} value={dati.descrizione} onChange={(e) => setDati({ ...dati, descrizione: e.target.value })} />
              <SceltaCommerciale valore={dati.commercialeId} onCambia={(v) => setDati({ ...dati, commercialeId: v })} />
              {p.commerciale && !dati.commercialeId && <p className="text-xs text-slate-500">Attuale: {p.commerciale.nome}</p>}
              <Input etichetta="Link al video descrittivo" type="url" inputMode="url" placeholder="https://…" value={dati.videoLink} onChange={(e) => setDati({ ...dati, videoLink: e.target.value })} />
              {p.videoLink && (
                <a href={p.videoLink} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm text-brand-600 hover:underline"><ExternalLink className="h-4 w-4" /> Apri il video</a>
              )}
              <div className="flex justify-end">
                <Pulsante onClick={salva} attesa={salvando} disabled={!modificato}>Salva modifiche</Pulsante>
              </div>
            </div>
          </Scheda>

          <Scheda titolo="Allegati">
            <div className="space-y-6">
              <Allegati tipoEntita="pratiche" idEntita={id} categoria="planimetria" titolo="Planimetrie" />
              <Allegati tipoEntita="pratiche" idEntita={id} categoria="video" titolo="Video" />
              <Allegati tipoEntita="pratiche" idEntita={id} categoria="documento" titolo="Altri documenti e foto" />
              <Allegati tipoEntita="pratiche" idEntita={id} categoria="nota_vocale" titolo="Note vocali" voce />
            </div>
          </Scheda>
        </div>

        <div className="space-y-4">
          <Scheda titolo="Cliente" azioni={<Link href={`/clienti/${c.id}`} className="text-sm text-brand-600 hover:underline">Apri scheda</Link>}>
            <div className="space-y-2 text-sm">
              <p className="flex items-center gap-2 font-medium"><User className="h-4 w-4 text-slate-400" />{nomeCliente(c)}</p>
              {c.cellulare && (
                <div className="flex flex-wrap items-center gap-2">
                  <a href={`tel:${c.cellulare}`} className="inline-flex items-center gap-2 text-brand-600 hover:underline"><Phone className="h-4 w-4" />{c.cellulare}</a>
                  <PulsanteWhatsapp telefono={c.cellulare} />
                </div>
              )}
              {c.email && <a href={`mailto:${c.email}`} className="flex items-center gap-2 text-brand-600 hover:underline"><Mail className="h-4 w-4" />{c.email}</a>}
              {indirizzo(c) && (
                <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(indirizzo(c))}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 hover:underline">
                  <MapPin className="h-4 w-4 text-slate-400" />{indirizzo(c)}
                </a>
              )}
            </div>
          </Scheda>

          <Scheda titolo="Sopralluogo">
            {sop ? (
              <div className="space-y-3 text-sm">
                <p className="flex items-center gap-2">
                  {sop.confermato ? <><CheckCircle2 className="h-4 w-4 text-emerald-600" /> Confermato il {dataOra(sop.confermatoIl)}</> : <><ClipboardList className="h-4 w-4 text-amber-500" /> In bozza · salvato il {dataOra(sop.modificatoIl)}</>}
                </p>
                <p className="text-slate-500">{etichetta(TIPI_LAVORO, sop.tipoLavoro)}{sop.data ? ` · ${data(sop.data)}` : ""} · {sop.stanze} stanze · {sop.infissi} infissi · {sop.lavorazioni} lavorazioni</p>
                <div className="flex flex-wrap gap-2">
                  <Link href={`/pratiche/${id}/sopralluogo`} className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 px-4 text-sm font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800">
                    <ClipboardList className="h-4 w-4" /> Apri
                  </Link>
                  <LinkPdf href={`/api/pratiche/${id}/sopralluogo/pdf`}><Printer className="h-4 w-4" /> PDF</LinkPdf>
                </div>
              </div>
            ) : (
              <div className="space-y-3 text-sm">
                <p className="text-slate-500">Il sopralluogo non è ancora stato fatto. Compila misure, infissi e lavorazioni dal telefono: si salva da solo.</p>
                <Link href={`/pratiche/${id}/sopralluogo`} className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-brand-500 px-4 text-sm font-medium text-white hover:bg-brand-600">
                  <ClipboardList className="h-4 w-4" /> Fai il sopralluogo
                </Link>
              </div>
            )}
          </Scheda>

          {puo("preventiviLeggi") && (
            <Scheda titolo="Preventivo">
              {p.preventivi.length === 0 ? (
                <p className="text-sm text-slate-500">Il preventivo si crea in automatico quando confermi il sopralluogo.</p>
              ) : (
                <ul className="space-y-2">
                  {p.preventivi.map((v: any) => (
                    <li key={v.id}>
                      <Link href={`/preventivi/${v.id}`} className="flex items-center gap-3 rounded-lg border border-slate-200 p-3 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50">
                        <FileText className="h-5 w-5 text-brand-500" />
                        <div className="min-w-0 flex-1">
                          <p className="font-medium">{v.numero}</p>
                          <p className="truncate text-xs text-slate-500">{data(v.data)}{v.oggetto ? ` · ${v.oggetto}` : ""}</p>
                        </div>
                        <Etichetta>{etichetta(STATI_PREVENTIVO, v.stato)}</Etichetta>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Scheda>
          )}

          {p.cantieri.length > 0 && (
            <Scheda titolo="Cantiere">
              <ul className="space-y-2">
                {p.cantieri.map((x: any) => (
                  <li key={x.id} className="flex items-center justify-between gap-2 text-sm">
                    {puo("cantieri") ? <Link href={`/cantieri/${x.id}`} className="font-medium text-brand-600 hover:underline">{x.nome || `Cantiere ${x.id}`}</Link> : <span className="font-medium">{x.nome || `Cantiere ${x.id}`}</span>}
                    <Etichetta>{etichetta(STATI_CANTIERE, x.stato)}</Etichetta>
                  </li>
                ))}
              </ul>
            </Scheda>
          )}

        </div>
      </div>
    </div>
  );
}
