// Registro fatture (manuale): emesse e ricevute, riepilogo IVA per mese, esportazione Excel,
// importazione da file e annotazione della trasmissione (punto di aggancio per la fatturazione elettronica).
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Download, FileUp, Plus, Search, Send, Trash2 } from "lucide-react";
import { api, qs, scarica, useDato } from "@/lib/api";
import { useParametro } from "@/lib/url";
import { useSessione } from "@/lib/sessione";
import { ModuloRisorsa, valoriPredefiniti } from "@/components/Campi";
import { Allegati } from "@/components/Allegati";
import { ImportaFile, type CampoImport } from "@/components/Comuni";
import { Avviso, Caricamento, Errore, Etichetta, Finestra, Input, Intestazione, Pulsante, Scelta, Scheda, Schede, Vuoto, cx, useConferma, useRitardato, useToast } from "@/components/ui";
import { arrotonda, num, oggiRoma } from "@shared/calcoli";
import * as F from "@shared/formati";
import { LinkCantiere, Riquadro, SceltaCantiere } from "./comuni";

interface Totali { imponibile: number; iva: number; totale: number; daPagare: number; numero: number }
interface Registro { righe: any[]; relazioni: Record<string, Record<number, string>>; anni: number[]; totali: { emesse: Totali; ricevute: Totali } }
interface MeseIva { mese: string; etichetta: string; imponibileEmesse: number; ivaDebito: number; imponibileRicevute: number; ivaCredito: number; saldo: number; numeroEmesse: number; numeroRicevute: number }

const STATI = [
  { valore: "da_pagare", etichetta: "Da pagare / incassare" },
  { valore: "scadute", etichetta: "Scadute non pagate" },
  { valore: "pagate", etichetta: "Pagate / incassate" },
];

const CAMPI_IMPORT: CampoImport[] = [
  { chiave: "tipo", etichetta: "Tipo (emessa/ricevuta)", obbligatorio: true, sinonimi: ["tipo documento", "emessa", "ricevuta"] },
  { chiave: "numero", etichetta: "Numero", obbligatorio: true, sinonimi: ["numero fattura", "n.", "num"] },
  { chiave: "data", etichetta: "Data", obbligatorio: true, tipo: "data", sinonimi: ["data fattura", "data documento"] },
  { chiave: "soggetto", etichetta: "Cliente o fornitore", sinonimi: ["cliente", "fornitore", "ragione sociale", "denominazione", "controparte"] },
  { chiave: "imponibile", etichetta: "Imponibile", tipo: "numero" },
  { chiave: "iva", etichetta: "IVA", tipo: "numero", sinonimi: ["imposta"] },
  { chiave: "totale", etichetta: "Totale", tipo: "numero", sinonimi: ["totale documento", "importo"] },
  { chiave: "scadenza", etichetta: "Scadenza", tipo: "data", sinonimi: ["data scadenza"] },
  { chiave: "pagata", etichetta: "Pagata (sì/no)", sinonimi: ["pagato", "incassata", "saldata"] },
  { chiave: "idEsterno", etichetta: "Identificativo SDI", sinonimi: ["id sdi", "identificativo", "protocollo"] },
];

function statoFattura(r: any) {
  if (r.pagata) return <Etichetta colore="verde">{r.tipo === "emessa" ? "Incassata" : "Pagata"}</Etichetta>;
  if (r.scadenza && r.scadenza < oggiRoma()) return <Etichetta colore="rosso">Scaduta</Etichetta>;
  return <Etichetta colore="giallo">{r.tipo === "emessa" ? "Da incassare" : "Da pagare"}</Etichetta>;
}

function SchedaFattura({ aperta, setAperta, relazioni }: { aperta: Record<string, any>; setAperta: (v: Record<string, any> | null) => void; relazioni: Record<string, Record<number, string>> }) {
  const qc = useQueryClient();
  const toast = useToast();
  const conferma = useConferma();
  const [attesa, setAttesa] = useState(false);
  const [rif, setRif] = useState<string>(aperta.idEsterno ?? "");

  const cambia = (v: Record<string, any>) => {
    // imponibile o IVA cambiati: il totale si ricalcola
    if (v.imponibile !== aperta.imponibile || v.iva !== aperta.iva) v = { ...v, totale: arrotonda((num(v.imponibile) ?? 0) + (num(v.iva) ?? 0)) };
    if (v.pagata && !aperta.pagata && !v.dataPagamento) v = { ...v, dataPagamento: oggiRoma() };
    setAperta(v);
  };
  const aliquota = (p: number) => {
    const imp = num(aperta.imponibile) ?? 0;
    const iva = arrotonda(imp * p / 100);
    setAperta({ ...aperta, iva, totale: arrotonda(imp + iva) });
  };
  const aggiorna = () => qc.invalidateQueries({ queryKey: ["fatture"] });
  const salva = async (chiudi: boolean) => {
    const { id, creatoIl, modificatoIl, eliminatoIl, creatoDa, _relazioni, idEsterno, rataId, ...dati } = aperta;
    setAttesa(true);
    try {
      const r = id ? await api.patch(`/api/fatture/${id}`, dati) : await api.post("/api/fatture", dati);
      toast.ok("Fattura salvata");
      aggiorna();
      if (chiudi) setAperta(null);
      else setAperta({ ...aperta, ...r });
    } catch (e) {
      toast.errore(e);
    } finally {
      setAttesa(false);
    }
  };
  const elimina = async () => {
    if (!(await conferma({ titolo: `Eliminare la fattura ${aperta.numero}?`, testo: "Finirà nel cestino: potrai ripristinarla entro 30 giorni.", conferma: "Elimina", pericolo: true }))) return;
    try {
      await api.del(`/api/fatture/${aperta.id}`);
      aggiorna();
      setAperta(null);
      toast.ok("Fattura spostata nel cestino");
    } catch (e) {
      toast.errore(e);
    }
  };
  const trasmessa = async () => {
    try {
      const r = await api.post(`/api/fatture/${aperta.id}/invia`, { idEsterno: rif || null });
      toast.ok(r.esito.messaggio);
      setAperta({ ...aperta, idEsterno: r.fattura.idEsterno });
      aggiorna();
    } catch (e) {
      toast.errore(e);
    }
  };

  return (
    <Finestra aperta onChiudi={() => setAperta(null)} larga
      titolo={aperta.id ? `Fattura ${aperta.numero}` : aperta.tipo === "ricevuta" ? "Nuova fattura ricevuta" : "Nuova fattura emessa"}
      piedi={
        <>
          {aperta.id && <Pulsante variante="fantasma" className="mr-auto text-red-600" icona={<Trash2 className="h-4 w-4" />} onClick={elimina}>Elimina</Pulsante>}
          <Pulsante variante="secondario" onClick={() => setAperta(null)}>Chiudi</Pulsante>
          {!aperta.id && <Pulsante variante="secondario" onClick={() => salva(false)} attesa={attesa}>Salva e allega il file</Pulsante>}
          <Pulsante onClick={() => salva(true)} attesa={attesa}>Salva</Pulsante>
        </>
      }>
      <div className="space-y-4">
        <ModuloRisorsa nome="fatture" valori={aperta} onCambia={cambia} relazioni={aperta._relazioni ?? relazioni} escludi={["cantiereId"]} />
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-slate-500">Calcola l'IVA sull'imponibile:</span>
          {[22, 10, 4].map((p) => <Pulsante key={p} piccolo variante="secondario" onClick={() => aliquota(p)}>{p}%</Pulsante>)}
        </div>
        <SceltaCantiere valore={aperta.cantiereId} onCambia={(id) => setAperta({ ...aperta, cantiereId: id })} />
        {aperta.cantiereId && <p className="text-sm"><LinkCantiere id={aperta.cantiereId}>Apri la scheda del cantiere</LinkCantiere></p>}
        {aperta.id ? (
          <>
            <div className="border-t border-slate-100 pt-4 dark:border-slate-800"><Allegati tipoEntita="fatture" idEntita={aperta.id} titolo="File della fattura" /></div>
            {aperta.tipo === "emessa" && (
              <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                <p className="text-sm font-semibold">Trasmissione allo SDI</p>
                <p className="mt-1 text-xs text-slate-500">Trasmetti la fattura con il tuo programma di fatturazione e annota qui il numero o protocollo ricevuto.</p>
                <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-end">
                  <Input className="flex-1" etichetta="Riferimento (facoltativo)" value={rif} onChange={(e) => setRif(e.target.value)} placeholder="Es. identificativo SDI" />
                  <Pulsante variante="secondario" icona={<Send className="h-4 w-4" />} onClick={trasmessa}>Segna come trasmessa</Pulsante>
                </div>
                {aperta.idEsterno && <p className="mt-2 flex items-center gap-1 text-sm text-emerald-700"><CheckCircle2 className="h-4 w-4" /> Trasmessa: {aperta.idEsterno}</p>}
              </div>
            )}
          </>
        ) : <p className="text-xs text-slate-500">Dopo il salvataggio potrai allegare il PDF o l'XML della fattura.</p>}
      </div>
    </Finestra>
  );
}

function Elenco({ tipo, anno, setAnno }: { tipo: "emessa" | "ricevuta"; anno: string; setAnno: (v: string) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [stato, setStato] = useState("");
  const [testo, setTesto] = useState("");
  const q = useRitardato(testo);
  const [aperta, setAperta] = useState<Record<string, any> | null>(null);
  const dati = useQuery<Registro>({ queryKey: ["fatture", "registro", tipo, anno, stato, q], queryFn: () => api.get(`/api/fatture/registro${qs({ tipo, anno, stato, q })}`) });
  const t = tipo === "emessa" ? dati.data?.totali.emesse : dati.data?.totali.ricevute;
  const rel = dati.data?.relazioni ?? {};
  const soggetto = (r: any) => r.soggetto || (r.clienteId && rel.clienteId?.[r.clienteId]) || (r.fornitoreId && rel.fornitoreId?.[r.fornitoreId]) || "—";

  const segnaPagata = async (r: any) => {
    try {
      await api.patch(`/api/fatture/${r.id}`, { pagata: true, dataPagamento: oggiRoma() });
      toast.ok(tipo === "emessa" ? "Segnata come incassata" : "Segnata come pagata");
      qc.invalidateQueries({ queryKey: ["fatture"] });
    } catch (e) {
      toast.errore(e);
    }
  };

  return (
    <div>
      <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-[120px_220px_1fr_auto]">
        <Scelta aria-label="Anno" vuota={false} opzioni={(dati.data?.anni ?? [Number(anno)]).map((a) => ({ valore: String(a), etichetta: String(a) }))} value={anno} onChange={(e) => setAnno(e.target.value)} />
        <Scelta aria-label="Stato" vuota="Tutte" opzioni={STATI} value={stato} onChange={(e) => setStato(e.target.value)} />
        <div className="relative col-span-2 sm:col-span-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="campo pl-9" placeholder="Cerca numero, soggetto, note…" value={testo} onChange={(e) => setTesto(e.target.value)} aria-label="Cerca" />
        </div>
        <Pulsante className="col-span-2 sm:col-span-1" icona={<Plus className="h-4 w-4" />} onClick={() => setAperta(valoriPredefiniti("fatture", { tipo, data: oggiRoma() }))}>Nuova</Pulsante>
      </div>
      {t && (
        <div className="mb-3 grid grid-cols-2 gap-2 lg:grid-cols-4">
          <Riquadro titolo="Fatture" valore={t.numero} />
          <Riquadro titolo="Imponibile" valore={F.euro(t.imponibile)} />
          <Riquadro titolo={tipo === "emessa" ? "IVA a debito" : "IVA a credito"} valore={F.euro(t.iva)} />
          <Riquadro titolo={tipo === "emessa" ? "Da incassare" : "Da pagare"} valore={F.euro(t.daPagare)} colore={t.daPagare ? "giallo" : "verde"} nota={`su ${F.euro(t.totale)} totali`} />
        </div>
      )}
      <div className="scheda overflow-hidden">
        {dati.isLoading && <Caricamento />}
        {dati.error && <div className="p-4"><Errore errore={dati.error} /></div>}
        {dati.data && dati.data.righe.length === 0 && (
          <Vuoto titolo={`Nessuna fattura ${tipo} nel ${anno}`} testo={q || stato ? "Prova a cambiare i filtri." : "Registra le fatture a mano o importale da un file Excel."}
            azione={<Pulsante icona={<Plus className="h-4 w-4" />} onClick={() => setAperta(valoriPredefiniti("fatture", { tipo, data: oggiRoma() }))}>Registra una fattura</Pulsante>} />
        )}
        {dati.data && dati.data.righe.length > 0 && (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="tabella w-full">
                <thead>
                  <tr><th>Numero</th><th>Data</th><th>{tipo === "emessa" ? "Cliente" : "Fornitore"}</th><th>Cantiere</th><th className="num">Imponibile</th><th className="num">IVA</th><th className="num">Totale</th><th>Scadenza</th><th>Stato</th><th></th></tr>
                </thead>
                <tbody>
                  {dati.data.righe.map((r) => (
                    <tr key={r.id} className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50" onClick={() => setAperta({ ...r })}>
                      <td className="font-medium">{r.numero}{r.idEsterno && <span className="ml-1 text-xs text-emerald-600" title={`Trasmessa: ${r.idEsterno}`}>●</span>}</td>
                      <td>{F.data(r.data)}</td>
                      <td>{soggetto(r)}</td>
                      <td>{r.cantiereId ? rel.cantiereId?.[r.cantiereId] ?? `#${r.cantiereId}` : "—"}</td>
                      <td className="num">{F.euro(r.imponibile)}</td>
                      <td className="num">{F.euro(r.iva)}</td>
                      <td className="num font-medium">{F.euro(r.totale)}</td>
                      <td>{F.data(r.scadenza) || "—"}</td>
                      <td>{statoFattura(r)}</td>
                      <td onClick={(e) => e.stopPropagation()}>{!r.pagata && <Pulsante piccolo variante="fantasma" onClick={() => segnaPagata(r)}>{tipo === "emessa" ? "Incassata" : "Pagata"}</Pulsante>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="divide-y divide-slate-100 md:hidden dark:divide-slate-800">
              {dati.data.righe.map((r) => (
                <li key={r.id} className="flex items-start gap-2 px-4 py-3">
                  <button className="min-w-0 flex-1 text-left" onClick={() => setAperta({ ...r })}>
                    <p className="font-medium">{r.numero} · {F.euro(r.totale)}</p>
                    <p className="truncate text-sm text-slate-500">{F.data(r.data)} · {soggetto(r)}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">{statoFattura(r)}{r.scadenza && <span>scade il {F.data(r.scadenza)}</span>}</div>
                  </button>
                  {!r.pagata && <Pulsante piccolo variante="secondario" onClick={() => segnaPagata(r)}>{tipo === "emessa" ? "Incassata" : "Pagata"}</Pulsante>}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      {aperta && <SchedaFattura key={aperta.id ?? "nuova"} aperta={aperta} setAperta={setAperta} relazioni={rel} />}
    </div>
  );
}

function RiepilogoIva({ anno, setAnno }: { anno: string; setAnno: (v: string) => void }) {
  const q = useQuery<{ anno: number; mesi: MeseIva[]; totale: Omit<MeseIva, "mese" | "etichetta"> }>({ queryKey: ["fatture", "iva", anno], queryFn: () => api.get(`/api/fatture/riepilogo-iva?anno=${anno}`) });
  const anni = useDato<Registro>(`/api/fatture/registro?anno=${anno}&tipo=nessuno`, ["fatture", "anni", anno]);
  const saldo = (v: number) => <span className={cx(v > 0 ? "text-red-600" : v < 0 ? "text-emerald-600" : "")}>{F.euro(v)}</span>;
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-end gap-2">
        <Scelta etichetta="Anno" className="w-32" vuota={false} opzioni={(anni.data?.anni ?? [Number(anno)]).map((a) => ({ valore: String(a), etichetta: String(a) }))} value={anno} onChange={(e) => setAnno(e.target.value)} />
        <p className="pb-2 text-sm text-slate-500">IVA a debito (fatture emesse) − IVA a credito (fatture ricevute), per data della fattura.</p>
      </div>
      {q.isLoading && <Caricamento />}
      {q.data && (
        <>
          <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
            <Riquadro titolo="IVA a debito" valore={F.euro(q.data.totale.ivaDebito)} nota={`${q.data.totale.numeroEmesse} fatture emesse`} />
            <Riquadro titolo="IVA a credito" valore={F.euro(q.data.totale.ivaCredito)} nota={`${q.data.totale.numeroRicevute} fatture ricevute`} />
            <Riquadro titolo="Saldo dell'anno" valore={F.euro(q.data.totale.saldo)} colore={q.data.totale.saldo > 0 ? "rosso" : "verde"} nota={q.data.totale.saldo > 0 ? "IVA da versare" : "IVA a credito"} />
          </div>
          <Scheda corpo={false}>
            <div className="hidden overflow-x-auto md:block">
              <table className="tabella w-full">
                <thead><tr><th>Mese</th><th className="num">Imponibile emesse</th><th className="num">IVA a debito</th><th className="num">Imponibile ricevute</th><th className="num">IVA a credito</th><th className="num">Saldo</th></tr></thead>
                <tbody>
                  {q.data.mesi.map((m) => (
                    <tr key={m.mese} className={cx(!m.numeroEmesse && !m.numeroRicevute && "text-slate-400")}>
                      <td>{m.etichetta}</td><td className="num">{F.euro(m.imponibileEmesse)}</td><td className="num">{F.euro(m.ivaDebito)}</td>
                      <td className="num">{F.euro(m.imponibileRicevute)}</td><td className="num">{F.euro(m.ivaCredito)}</td><td className="num font-medium">{saldo(m.saldo)}</td>
                    </tr>
                  ))}
                  <tr className="font-bold">
                    <td>Totale {q.data.anno}</td><td className="num">{F.euro(q.data.totale.imponibileEmesse)}</td><td className="num">{F.euro(q.data.totale.ivaDebito)}</td>
                    <td className="num">{F.euro(q.data.totale.imponibileRicevute)}</td><td className="num">{F.euro(q.data.totale.ivaCredito)}</td><td className="num">{saldo(q.data.totale.saldo)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <ul className="divide-y divide-slate-100 md:hidden dark:divide-slate-800">
              {q.data.mesi.filter((m) => m.numeroEmesse || m.numeroRicevute).map((m) => (
                <li key={m.mese} className="px-4 py-3 text-sm">
                  <p className="font-medium">{m.etichetta}</p>
                  <p className="text-slate-500">Debito {F.euro(m.ivaDebito)} · Credito {F.euro(m.ivaCredito)}</p>
                  <p>Saldo {saldo(m.saldo)}</p>
                </li>
              ))}
              {!q.data.mesi.some((m) => m.numeroEmesse || m.numeroRicevute) && <li className="px-4 py-6 text-center text-sm text-slate-500">Nessuna fattura registrata nel {anno}.</li>}
            </ul>
          </Scheda>
        </>
      )}
    </div>
  );
}

export default function Fatture() {
  const { puo } = useSessione();
  const qc = useQueryClient();
  const toast = useToast();
  const [scheda, setScheda] = useParametro("scheda", "emesse");
  const [anno, setAnno] = useParametro("anno", oggiRoma().slice(0, 4));
  const [importa, setImporta] = useState(false);
  const integrazione = useDato<{ nome: string; manuale: boolean; descrizione: string }>("/api/fatture/integrazione", ["fatture", "integrazione"]);
  if (!puo("fatture")) return <Avviso tipo="attenzione">Non hai accesso alle fatture.</Avviso>;
  return (
    <div>
      <Intestazione
        titolo="Fatture"
        sottotitolo="Registro delle fatture emesse e ricevute, con riepilogo IVA."
        azioni={
          <>
            <Pulsante variante="secondario" icona={<FileUp className="h-4 w-4" />} onClick={() => setImporta(true)}>Importa</Pulsante>
            <Pulsante variante="secondario" icona={<Download className="h-4 w-4" />} onClick={() => scarica(`/api/fatture/esporta-registro?anno=${anno}`)}>Excel {anno}</Pulsante>
          </>
        }
      />
      <Schede
        voci={[{ valore: "emesse", etichetta: "Emesse" }, { valore: "ricevute", etichetta: "Ricevute" }, { valore: "iva", etichetta: "Riepilogo IVA" }]}
        attiva={scheda}
        onCambia={setScheda}
      />
      {scheda === "emesse" && <Elenco key="e" tipo="emessa" anno={anno} setAnno={setAnno} />}
      {scheda === "ricevute" && <Elenco key="r" tipo="ricevuta" anno={anno} setAnno={setAnno} />}
      {scheda === "iva" && <RiepilogoIva anno={anno} setAnno={setAnno} />}
      {integrazione.data?.manuale && <p className="mt-4 text-xs text-slate-500">{integrazione.data.descrizione}</p>}
      <ImportaFile
        aperta={importa}
        onChiudi={() => setImporta(false)}
        titolo="Importa fatture da file"
        campi={CAMPI_IMPORT}
        nota={<Avviso>Esporta l'elenco delle fatture dal tuo programma di fatturazione (Excel o CSV) e caricalo qui. Le fatture già presenti (stesso numero, tipo e data, o stesso identificativo SDI) vengono saltate.</Avviso>}
        onConferma={async (righe) => {
          const r = await api.post("/api/fatture/importa", { righe });
          qc.invalidateQueries({ queryKey: ["fatture"] });
          toast.info(`${r.create} nuove, ${r.doppie} già presenti${r.scartate.length ? `, ${r.scartate.length} scartate (es. riga ${r.scartate[0].riga}: ${r.scartate[0].motivo})` : ""}`);
        }}
      />
    </div>
  );
}
