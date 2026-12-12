import { useState } from "react";
import { FileSpreadsheet, FileText, Mail } from "lucide-react";
import { api, qs, scarica, useDato } from "@/lib/api";
import { SceltaRisorsa, useElenchi } from "@/components/Campi";
import { FinestraEmail, LinkPdf } from "@/components/Comuni";
import { Avviso, Campo, Caricamento, Errore, Pulsante, Scelta, Scheda, Spunta, Vuoto } from "@/components/ui";
import { data as fData, euro } from "@shared/formati";
import { Importo, oggiIso, primoDelMese, usePanoramica, type Conto } from "./comuni";

export function PrimaNota() {
  const pan = usePanoramica();
  const elenchi = useElenchi();
  const [f, setF] = useState<{ contoId: string; categoria: string; cantiereId: number | null; da: string; a: string }>({ contoId: "", categoria: "", cantiereId: null, da: primoDelMese(), a: oggiIso() });
  const [email, setEmail] = useState(false);
  const [conPdf, setConPdf] = useState(false);
  const parametri = { contoId: f.contoId, categoria: f.categoria, cantiereId: f.cantiereId ?? "", da: f.da, a: f.a };
  const q = useDato<any>(`/api/cassa/prima-nota${qs(parametri)}`, ["cassa", "prima-nota", parametri]);
  const conti: Conto[] = pan.data?.conti ?? [];
  const categorie = (elenchi.data?.categorie_movimenti ?? []).map((v) => ({ valore: v.etichetta, etichetta: v.etichetta }));
  const d = q.data;

  const scorciatoia = (tipo: "mese" | "mesePrec" | "anno") => {
    const o = new Date();
    if (tipo === "mese") setF({ ...f, da: primoDelMese(o), a: oggiIso() });
    if (tipo === "mesePrec") {
      const p = new Date(o.getFullYear(), o.getMonth() - 1, 1);
      const u = new Date(o.getFullYear(), o.getMonth(), 0);
      const iso = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
      setF({ ...f, da: iso(p), a: iso(u) });
    }
    if (tipo === "anno") setF({ ...f, da: `${o.getFullYear()}-01-01`, a: `${o.getFullYear()}-12-31` });
  };

  return (
    <div className="space-y-4">
      <Scheda>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
          <Scelta etichetta="Conto" vuota="Tutti i conti" opzioni={conti.map((c) => ({ valore: String(c.id), etichetta: c.nome }))} value={f.contoId} onChange={(e) => setF({ ...f, contoId: e.target.value })} />
          <Scelta etichetta="Categoria" vuota="Tutte" opzioni={[...categorie, { valore: "__nessuna", etichetta: "Senza categoria" }]} value={f.categoria} onChange={(e) => setF({ ...f, categoria: e.target.value })} />
          <div className="col-span-2 md:col-span-1"><SceltaRisorsa risorsa="cantieri" etichetta="Cantiere" valore={f.cantiereId} onCambia={(id) => setF({ ...f, cantiereId: id })} segnaposto="Tutti" /></div>
          <Campo etichetta="Dal"><input type="date" className="campo" value={f.da} onChange={(e) => setF({ ...f, da: e.target.value })} /></Campo>
          <Campo etichetta="Al"><input type="date" className="campo" value={f.a} onChange={(e) => setF({ ...f, a: e.target.value })} /></Campo>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Pulsante piccolo variante="secondario" onClick={() => scorciatoia("mese")}>Questo mese</Pulsante>
          <Pulsante piccolo variante="secondario" onClick={() => scorciatoia("mesePrec")}>Mese scorso</Pulsante>
          <Pulsante piccolo variante="secondario" onClick={() => scorciatoia("anno")}>Quest'anno</Pulsante>
        </div>
      </Scheda>

      <div className="flex flex-wrap gap-2">
        <Pulsante variante="secondario" icona={<FileSpreadsheet className="h-4 w-4" />} onClick={() => scarica(`/api/cassa/prima-nota/excel${qs(parametri)}`)}>Excel</Pulsante>
        <LinkPdf href={`/api/cassa/prima-nota/pdf${qs(parametri)}`}><FileText className="h-4 w-4" /> PDF</LinkPdf>
        <Pulsante icona={<Mail className="h-4 w-4" />} onClick={() => setEmail(true)} disabled={!d}>Invia al commercialista</Pulsante>
      </div>

      {q.isLoading ? <Caricamento /> : q.error ? <Errore errore={q.error} /> : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="scheda p-3"><p className="text-xs text-slate-500">{d.filtroParziale ? "Partenza" : "Saldo iniziale"}</p><p className="text-lg font-semibold"><Importo valore={d.saldoIniziale} /></p></div>
            <div className="scheda p-3"><p className="text-xs text-slate-500">Entrate</p><p className="text-lg font-semibold text-emerald-700 dark:text-emerald-400">{euro(d.totali.entrate)}</p></div>
            <div className="scheda p-3"><p className="text-xs text-slate-500">Uscite</p><p className="text-lg font-semibold text-red-600 dark:text-red-400">{euro(d.totali.uscite)}</p></div>
            <div className="scheda p-3"><p className="text-xs text-slate-500">Saldo finale</p><p className="text-lg font-semibold"><Importo valore={d.totali.saldoFinale} /></p></div>
          </div>
          {d.filtroParziale && <Avviso>Con il filtro per categoria o cantiere il saldo progressivo parte da zero e somma solo i movimenti filtrati.</Avviso>}
          {!d.giorni.length ? (
            <Scheda><Vuoto titolo="Nessun movimento nel periodo" testo="Cambia il periodo o i filtri, oppure importa i movimenti dalla scheda Movimenti." /></Scheda>
          ) : (
            <div className="space-y-3">
              {d.giorni.map((g: any) => (
                <Scheda key={g.data} corpo={false} titolo={<span className="capitalize">{new Date(`${g.data}T12:00:00`).toLocaleDateString("it-IT", { weekday: "long" })} {fData(g.data)}</span>}
                  azioni={<span className="text-sm">Saldo <Importo valore={g.saldo} grassetto /></span>}>
                  <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                    {g.movimenti.map((m: any) => (
                      <li key={m.id} className="flex items-start justify-between gap-3 px-4 py-2.5">
                        <div className="min-w-0">
                          <p className="break-words text-sm">{m.descrizione || "Senza descrizione"}</p>
                          <p className="text-xs text-slate-500">{[m.conto, m.categoria, m.cantiere].filter(Boolean).join(" · ")}</p>
                        </div>
                        <div className="shrink-0 text-right">
                          <Importo valore={m.importo} segno grassetto />
                          <p className="text-xs text-slate-500 tabular-nums">saldo {euro(m.saldo)}</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                  <div className="flex justify-end gap-4 border-t border-slate-100 px-4 py-2 text-xs text-slate-500 dark:border-slate-800">
                    <span>Entrate {euro(g.entrate)}</span><span>Uscite {euro(g.uscite)}</span>
                  </div>
                </Scheda>
              ))}
            </div>
          )}
        </>
      )}

      <FinestraEmail aperta={email} onChiudi={() => setEmail(false)} titolo="Invia la prima nota al commercialista" tipoTesto="prima_nota"
        destinatario={d?.emailCommercialista ?? ""} valori={{ periodo: d?.periodo ?? "" }}
        nota={!d?.emailCommercialista ? <Avviso tipo="attenzione">L'email del commercialista non è impostata: puoi aggiungerla in Impostazioni &gt; Dati aziendali.</Avviso> : undefined}
        extra={<div className="space-y-1"><p className="text-sm text-slate-600 dark:text-slate-300">In allegato il file Excel della prima nota con i filtri scelti.</p><Spunta etichetta="Allega anche il PDF" checked={conPdf} onChange={setConPdf} /></div>}
        onInvia={(e) => api.post("/api/cassa/prima-nota/email", { ...e, filtri: parametri, conPdf })} />
    </div>
  );
}
