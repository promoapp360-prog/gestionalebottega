// Pagina generica: elenco con ricerca, filtri, esportazione e scheda di modifica.
import { useState, type ReactNode } from "react";
import { Plus, Search, Download, Trash2, ChevronLeft, ChevronRight, Copy } from "lucide-react";
import { useElenco, useSalva, useElimina, qs, scarica } from "@/lib/api";
import { useSessione } from "@/lib/sessione";
import { RISORSE, type Campo } from "@shared/risorse";
import { etichetta } from "@shared/costanti";
import * as F from "@shared/formati";
import { ModuloRisorsa, valoriPredefiniti, useElenchi } from "./Campi";
import { Allegati } from "./Allegati";
import { Scadenze } from "./Scadenze";
import {
  Caricamento, Errore, Etichetta, Finestra, Intestazione, Menu, Pulsante, Scelta, Vuoto, VoceMenu, cx, useConferma, useRitardato, useToast,
} from "./ui";

export function formattaValore(c: Campo, v: any, relazioni?: Record<string, Record<number, string>>): ReactNode {
  if (v === null || v === undefined || v === "") return <span className="text-slate-400">—</span>;
  switch (c.tipo) {
    case "euro": return F.euro(v);
    case "perc": return F.perc(v);
    case "numero": return F.numero(v, 3);
    case "data": return F.data(v);
    case "dataOra": return F.dataOra(v);
    case "mese": return F.mese(v);
    case "siNo": return v ? <Etichetta colore="verde">Sì</Etichetta> : <Etichetta>No</Etichetta>;
    case "scelta": return etichetta(c.opzioni ?? [], v);
    case "relazione": return relazioni?.[c.chiave]?.[v] ?? `#${v}`;
    case "testoLungo": return <span className="line-clamp-2">{v}</span>;
    case "telefono": return <a href={`tel:${v}`} className="text-brand-600 hover:underline" onClick={(e) => e.stopPropagation()}>{v}</a>;
    case "email": return <a href={`mailto:${v}`} className="text-brand-600 hover:underline" onClick={(e) => e.stopPropagation()}>{v}</a>;
    default: return String(v);
  }
}

export interface PropsPagina {
  nome: string;
  titolo?: string;
  sottotitolo?: ReactNode;
  filtriFissi?: Record<string, unknown>; // es. { f_cantiereId: 3 }
  nuovi?: Record<string, unknown>; // valori impostati sui nuovi elementi
  incorporata?: boolean; // dentro un'altra pagina: niente intestazione grande
  colonne?: string[]; // chiavi delle colonne da mostrare (predefinito: inElenco)
  dettaglio?: (riga: any, chiudi: () => void) => ReactNode; // contenuto aggiuntivo nella scheda
  azioniTestata?: ReactNode;
  onApri?: (riga: any) => void; // sostituisce la scheda standard
  testoVuoto?: string;
  perPagina?: number;
  duplica?: boolean;
  nascondiFiltri?: boolean;
}

export function PaginaRisorsa(p: PropsPagina) {
  const def = RISORSE[p.nome];
  const { puo } = useSessione();
  const toast = useToast();
  const conferma = useConferma();
  const elenchi = useElenchi();
  const [testo, setTesto] = useState("");
  const q = useRitardato(testo);
  const [pagina, setPagina] = useState(1);
  const [filtri, setFiltri] = useState<Record<string, string>>({});
  const [aperta, setAperta] = useState<Record<string, any> | null>(null);
  const parametri = { q, pagina, perPagina: p.perPagina ?? 50, ...Object.fromEntries(Object.entries(filtri).map(([k, v]) => [`f_${k}`, v])), ...p.filtriFissi };
  const elenco = useElenco(p.nome, parametri);
  const salva = useSalva(p.nome);
  const elimina = useElimina(p.nome);
  const puoScrivere = puo(def.scrivi);

  const campiColonne = (p.colonne ?? def.campi.filter((c) => c.inElenco).map((c) => c.chiave))
    .map((k) => def.campi.find((c) => c.chiave === k)!)
    .filter((c) => c && (!c.interno || puo(c.interno)));
  const campiFiltro = (p.nascondiFiltri ? [] : def.filtri ?? [])
    .map((k) => def.campi.find((c) => c.chiave === k))
    .filter((c): c is Campo => !!c && ["scelta", "siNo", "elenco"].includes(c.tipo) && !p.filtriFissi?.[`f_${c.chiave}`]);

  const apri = (r: any) => (p.onApri ? p.onApri(r) : setAperta({ ...r }));
  const nuovo = () => {
    const fissi = Object.fromEntries(Object.entries(p.filtriFissi ?? {}).filter(([k]) => k.startsWith("f_")).map(([k, v]) => [k.slice(2), v]));
    setAperta(valoriPredefiniti(p.nome, { ...fissi, ...p.nuovi }));
  };

  const registra = async (chiudi = true) => {
    if (!aperta) return;
    const { id, creatoIl, modificatoIl, eliminatoIl, creatoDa, _relazioni, ...dati } = aperta;
    try {
      const r: any = await salva.mutateAsync({ id, dati });
      toast.ok("Salvato");
      if (chiudi) setAperta(null);
      else setAperta({ ...aperta, ...r });
    } catch (e) {
      toast.errore(e);
    }
  };

  const cancella = async () => {
    if (!aperta?.id) return;
    if (!(await conferma({ titolo: `Eliminare ${def.singolare.toLowerCase()}?`, testo: "Finirà nel cestino: potrai ripristinarlo entro 30 giorni.", conferma: "Elimina", pericolo: true }))) return;
    try {
      await elimina.mutateAsync(aperta.id);
      toast.ok("Spostato nel cestino");
      setAperta(null);
    } catch (e) {
      toast.errore(e);
    }
  };

  const esporta = (formato: string) => scarica(`/api/${p.nome}/esporta${qs({ ...parametri, formato, pagina: undefined, perPagina: undefined })}`);
  const pagine = elenco.data ? Math.max(1, Math.ceil(elenco.data.totale / elenco.data.perPagina)) : 1;

  const testata = (
    <div className="flex flex-wrap items-center gap-2">
      {p.azioniTestata}
      <Menu pulsante={(apri) => <Pulsante variante="secondario" icona={<Download className="h-4 w-4" />} onClick={apri}>Esporta</Pulsante>}>
        {(chiudi) => (
          <>
            <VoceMenu onClick={() => { esporta("xlsx"); chiudi(); }}>Excel (.xlsx)</VoceMenu>
            <VoceMenu onClick={() => { esporta("csv"); chiudi(); }}>CSV</VoceMenu>
          </>
        )}
      </Menu>
      {puoScrivere && <Pulsante icona={<Plus className="h-4 w-4" />} onClick={nuovo}>Nuovo</Pulsante>}
    </div>
  );

  return (
    <div>
      {!p.incorporata ? (
        <Intestazione titolo={p.titolo ?? def.etichetta} sottotitolo={p.sottotitolo ?? (elenco.data ? `${elenco.data.totale} in elenco` : undefined)} azioni={testata} />
      ) : (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {p.titolo && <h3 className="font-semibold">{p.titolo}</h3>}
          {testata}
        </div>
      )}

      <div className="mb-3 flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="campo pl-9" placeholder="Cerca…" value={testo} onChange={(e) => { setTesto(e.target.value); setPagina(1); }} aria-label="Cerca" />
        </div>
        {campiFiltro.map((c) => (
          <Scelta
            key={c.chiave}
            aria-label={c.etichetta}
            className="sm:w-48"
            vuota={`${c.etichetta}: tutti`}
            opzioni={c.tipo === "siNo" ? [{ valore: "true", etichetta: "Sì" }, { valore: "false", etichetta: "No" }] : c.tipo === "elenco" ? (elenchi.data?.[c.elenco!] ?? []).map((v) => ({ valore: v.etichetta, etichetta: v.etichetta })) : c.opzioni ?? []}
            value={filtri[c.chiave] ?? ""}
            onChange={(e) => { setFiltri({ ...filtri, [c.chiave]: e.target.value }); setPagina(1); }}
          />
        ))}
      </div>

      <div className="scheda overflow-hidden">
        {elenco.isLoading && <Caricamento />}
        {elenco.error && <div className="p-4"><Errore errore={elenco.error} /></div>}
        {elenco.data && elenco.data.righe.length === 0 && (
          <Vuoto
            titolo={q || Object.values(filtri).some(Boolean) ? "Nessun risultato" : `Nessun elemento in ${def.etichetta.toLowerCase()}`}
            testo={q ? "Prova con un'altra parola." : p.testoVuoto ?? (puoScrivere ? "Inizia aggiungendo il primo." : undefined)}
            azione={puoScrivere && !q ? <Pulsante icona={<Plus className="h-4 w-4" />} onClick={nuovo}>Aggiungi</Pulsante> : undefined}
          />
        )}
        {elenco.data && elenco.data.righe.length > 0 && (
          <>
            {/* computer: tabella */}
            <div className="hidden overflow-x-auto md:block">
              <table className="tabella w-full">
                <thead>
                  <tr>{campiColonne.map((c) => <th key={c.chiave} className={cx(["euro", "perc", "numero", "intero"].includes(c.tipo) && "num")}>{c.etichetta}</th>)}</tr>
                </thead>
                <tbody>
                  {elenco.data.righe.map((r) => (
                    <tr key={r.id} className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50" onClick={() => apri(r)} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && apri(r)}>
                      {campiColonne.map((c) => (
                        <td key={c.chiave} className={cx(["euro", "perc", "numero", "intero"].includes(c.tipo) && "num")}>{formattaValore(c, r[c.chiave], elenco.data!.relazioni)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {/* telefono: schede */}
            <ul className="divide-y divide-slate-100 md:hidden dark:divide-slate-800">
              {elenco.data.righe.map((r) => (
                <li key={r.id}>
                  <button className="block w-full px-4 py-3 text-left active:bg-slate-50 dark:active:bg-slate-800" onClick={() => apri(r)}>
                    <p className="font-medium">{def.titolo(r)}</p>
                    <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-sm text-slate-500">
                      {campiColonne.slice(0, 4).filter((c) => r[c.chiave] !== null && r[c.chiave] !== "" && r[c.chiave] !== undefined).map((c) => (
                        <span key={c.chiave}>{formattaValore(c, r[c.chiave], elenco.data!.relazioni)}</span>
                      ))}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      {pagine > 1 && (
        <div className="mt-3 flex items-center justify-center gap-2 text-sm">
          <Pulsante variante="secondario" piccolo disabled={pagina <= 1} onClick={() => setPagina(pagina - 1)} aria-label="Pagina precedente"><ChevronLeft className="h-4 w-4" /></Pulsante>
          <span>Pagina {pagina} di {pagine}</span>
          <Pulsante variante="secondario" piccolo disabled={pagina >= pagine} onClick={() => setPagina(pagina + 1)} aria-label="Pagina successiva"><ChevronRight className="h-4 w-4" /></Pulsante>
        </div>
      )}

      <Finestra
        aperta={!!aperta}
        onChiudi={() => setAperta(null)}
        larga
        titolo={aperta?.id ? def.titolo(aperta) || def.singolare : `Nuovo: ${def.singolare.toLowerCase()}`}
        piedi={
          <>
            {aperta?.id && puoScrivere && <Pulsante variante="fantasma" className="mr-auto text-red-600" icona={<Trash2 className="h-4 w-4" />} onClick={cancella}>Elimina</Pulsante>}
            {aperta?.id && puoScrivere && p.duplica && (
              <Pulsante variante="secondario" icona={<Copy className="h-4 w-4" />} onClick={() => { const { id, ...resto } = aperta; setAperta(resto); toast.info("Copia pronta: modifica e salva."); }}>Duplica</Pulsante>
            )}
            <Pulsante variante="secondario" onClick={() => setAperta(null)}>Chiudi</Pulsante>
            {puoScrivere && <Pulsante onClick={() => registra(true)} attesa={salva.isPending}>Salva</Pulsante>}
          </>
        }
      >
        {aperta && (
          <div className="space-y-6">
            <fieldset disabled={!puoScrivere} className="contents">
              <ModuloRisorsa nome={p.nome} valori={aperta} onCambia={setAperta} relazioni={aperta._relazioni ?? elenco.data?.relazioni} />
            </fieldset>
            {aperta.id && p.dettaglio?.(aperta, () => setAperta(null))}
            {aperta.id && def.scadenze && <div className="border-t border-slate-100 pt-4 dark:border-slate-800"><Scadenze tipoEntita={p.nome} idEntita={aperta.id} tipi={def.scadenze} /></div>}
            {aperta.id && def.allegati && <div className="border-t border-slate-100 pt-4 dark:border-slate-800"><Allegati tipoEntita={p.nome} idEntita={aperta.id} sola_lettura={!puoScrivere} /></div>}
            {!aperta.id && (def.allegati || def.scadenze) && <p className="text-xs text-slate-500">Dopo il primo salvataggio potrai aggiungere file{def.scadenze ? " e scadenze" : ""}.</p>}
            {!aperta.id && (def.allegati || def.scadenze) && (
              <Pulsante variante="secondario" onClick={() => registra(false)} attesa={salva.isPending}>Salva e continua</Pulsante>
            )}
          </div>
        )}
      </Finestra>
    </div>
  );
}
