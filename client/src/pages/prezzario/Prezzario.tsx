// Prezzario: categorie riordinabili, voci per categoria con riordino a trascinamento, ricerca,
// azioni sulla categoria (rinomina, duplica, aumenta prezzi, elimina), importazione ed esportazione CSV/Excel.
import { useMemo, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Copy, Download, FileSpreadsheet, FolderPlus, ListTree, MoreVertical, Pencil, Percent, Plus, Search, Trash2, Upload, X,
} from "lucide-react";
import { api, scarica, useDato } from "@/lib/api";
import { useSessione } from "@/lib/sessione";
import { useParametro } from "@/lib/url";
import { ElencoOrdinabile } from "@/components/Kanban";
import { ImportaFile, type CampoImport } from "@/components/Comuni";
import {
  Caricamento, Errore, Etichetta, Finestra, Interruttore, Intestazione, Menu, Pulsante, PulsanteIcona, Scelta, Scheda, Vuoto, VoceMenu, cx, useConferma, useToast,
} from "@/components/ui";
import { euro, perc } from "@shared/formati";
import type { ConfigPreventivi } from "@shared/config";
import { ElencoCategorie, FinestraAumento, FinestraNome } from "./Categorie";
import { ModuloVoce } from "./ModuloVoce";
import type { Categoria, DatiPrezzario, Voce } from "./tipi";

const CHIAVE = ["prezzario"];

export default function Prezzario() {
  const qc = useQueryClient();
  const toast = useToast();
  const conferma = useConferma();
  const { puo } = useSessione();
  const q = useQuery<DatiPrezzario>({ queryKey: CHIAVE, queryFn: () => api.get("/api/prezzario") });
  const cfg = useDato<ConfigPreventivi>("/api/impostazioni/preventivi", ["impostazioni", "preventivi"]);
  const [catParam, setCatParam] = useParametro("categoria", "");
  const [cerca, setCerca] = useState("");
  const [modulo, setModulo] = useState<{ voce: Voce | null } | null>(null);
  const [nomeCat, setNomeCat] = useState<{ categoria: Categoria | null } | null>(null);
  const [aumento, setAumento] = useState<Categoria | null>(null);
  const [gestisciCat, setGestisciCat] = useState(false);
  const [importa, setImporta] = useState(false);
  const [aggiornaPerCodice, setAggiornaPerCodice] = useState(true);

  const categorie = useMemo(() => q.data?.categorie ?? [], [q.data]);
  const tutte = useMemo(() => q.data?.voci ?? [], [q.data]);
  const interni = !!q.data?.interni && cfg.data?.prezziSub !== false;
  const scrivi = puo("prezzario");
  const attiva = categorie.find((c) => String(c.id) === catParam) ?? categorie[0] ?? null;
  const vociAttive = useMemo(() => tutte.filter((v) => v.categoriaId === attiva?.id), [tutte, attiva?.id]);
  const nomiCat = useMemo(() => new Map(categorie.map((c) => [c.id, c.nome])), [categorie]);
  const risultati = useMemo(() => {
    const parole = cerca.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!parole.length) return null;
    return tutte.filter((v) => {
      const t = `${v.codice ?? ""} ${v.descrizione} ${nomiCat.get(v.categoriaId) ?? ""}`.toLowerCase();
      return parole.every((p) => t.includes(p));
    });
  }, [cerca, tutte, nomiCat]);

  const aggiorna = () => {
    qc.invalidateQueries({ queryKey: CHIAVE });
    qc.invalidateQueries({ queryKey: ["prezzario_voci"] });
    qc.invalidateQueries({ queryKey: ["prezzario_categorie"] });
  };
  const esegui = async (fn: () => Promise<unknown>, ok?: string) => {
    try {
      await fn();
      if (ok) toast.ok(ok);
    } catch (e) {
      toast.errore(e);
      throw e;
    } finally {
      aggiorna();
    }
  };
  const ordineNuova = (categoriaId: number) => tutte.filter((v) => v.categoriaId === categoriaId).reduce((m, v) => Math.max(m, v.ordine), -1) + 1;

  // ---------- azioni sulle categorie ----------
  const salvaNomeCategoria = async (nome: string) => {
    const c = nomeCat?.categoria;
    if (c) await esegui(() => api.patch(`/api/prezzario_categorie/${c.id}`, { nome }), "Categoria rinominata");
    else {
      const ordine = categorie.reduce((m, x) => Math.max(m, x.ordine), -1) + 1;
      await esegui(async () => {
        const n = await api.post<{ id: number }>("/api/prezzario_categorie", { nome, ordine });
        setCatParam(String(n.id));
      }, "Categoria creata");
    }
  };
  const duplica = (c: Categoria) => esegui(async () => {
    const n = await api.post<{ id: number }>(`/api/prezzario/categorie/${c.id}/duplica`);
    setCatParam(String(n.id));
  }, `Categoria duplicata con ${c.voci} voci`).catch(() => {});
  const elimina = async (c: Categoria) => {
    const ok = await conferma({
      titolo: "Eliminare la categoria?",
      testo: <>La categoria <strong>{c.nome}</strong> e le sue <strong>{c.voci} voci</strong> andranno nel cestino. Potrai ripristinarle dal cestino entro 30 giorni. I preventivi già fatti non cambiano.</>,
      conferma: "Elimina", pericolo: true,
    });
    if (!ok) return;
    await esegui(() => api.del(`/api/prezzario_categorie/${c.id}`), "Categoria spostata nel cestino").catch(() => {});
    if (attiva?.id === c.id) setCatParam("");
  };
  const applicaAumento = async (percentuale: number, anchePrezzoSub: boolean) => {
    const c = aumento!;
    await esegui(() => api.post(`/api/prezzario/categorie/${c.id}/aumenta`, { percentuale, anchePrezzoSub }), "Prezzi aggiornati");
  };
  const azioniCategoria = (c: Categoria, chiudiFuori?: () => void) => (
    <Menu pulsante={(apri) => <PulsanteIcona etichetta={`Azioni sulla categoria ${c.nome}`} onClick={apri}><MoreVertical className="h-4 w-4" /></PulsanteIcona>}>
      {(chiudi) => (
        <>
          <VoceMenu icona={<Pencil className="h-4 w-4" />} onClick={() => { chiudi(); chiudiFuori?.(); setNomeCat({ categoria: c }); }}>Rinomina</VoceMenu>
          <VoceMenu icona={<Copy className="h-4 w-4" />} onClick={() => { chiudi(); chiudiFuori?.(); duplica(c); }}>Duplica con le voci</VoceMenu>
          <VoceMenu icona={<Percent className="h-4 w-4" />} onClick={() => { chiudi(); chiudiFuori?.(); setCatParam(String(c.id)); setAumento(c); }}>Aumenta tutti i prezzi…</VoceMenu>
          <VoceMenu icona={<Trash2 className="h-4 w-4" />} pericolo onClick={() => { chiudi(); chiudiFuori?.(); elimina(c); }}>Elimina</VoceMenu>
        </>
      )}
    </Menu>
  );
  const riordinaCategorie = (ids: number[]) => esegui(() => api.post("/api/prezzario_categorie/riordina", { ids })).catch(() => {});

  // ---------- azioni sulle voci ----------
  const riordinaVoci = (ids: number[]) => esegui(() => api.post("/api/prezzario_voci/riordina", { ids })).catch(() => {});
  const duplicaVoce = (v: Voce) => esegui(() => api.post("/api/prezzario_voci", {
    categoriaId: v.categoriaId, codice: v.codice, descrizione: v.descrizione, um: v.um, prezzo: v.prezzo,
    ...(interni ? { prezzoSub: v.prezzoSub ?? null, ricarico: v.ricarico ?? null } : {}), ordine: ordineNuova(v.categoriaId),
  }), "Voce duplicata").catch(() => {});
  const eliminaVoce = async (v: Voce) => {
    const ok = await conferma({ titolo: "Eliminare la voce?", testo: <>«{v.descrizione}» andrà nel cestino. I preventivi già fatti non cambiano.</>, conferma: "Elimina", pericolo: true });
    if (ok) await esegui(() => api.del(`/api/prezzario_voci/${v.id}`), "Voce spostata nel cestino").catch(() => {});
  };

  // ---------- importazione ----------
  const campiImport: CampoImport[] = [
    { chiave: "categoria", etichetta: "Categoria", sinonimi: ["capitolo", "gruppo"] },
    { chiave: "codice", etichetta: "Codice", sinonimi: ["cod", "articolo", "rif"] },
    { chiave: "descrizione", etichetta: "Descrizione", obbligatorio: true, sinonimi: ["voce", "lavorazione"] },
    { chiave: "um", etichetta: "Unità di misura", sinonimi: ["um", "u.m.", "unita", "misura"] },
    { chiave: "prezzo", etichetta: "Prezzo", tipo: "numero", sinonimi: ["prezzo unitario", "importo", "euro"] },
    ...(interni ? [
      { chiave: "prezzoSub", etichetta: "Prezzo subappaltatore", tipo: "numero" as const, sinonimi: ["prezzo sub", "subappalto", "costo"] },
      { chiave: "ricarico", etichetta: "Ricarico %", tipo: "numero" as const, sinonimi: ["ricarico"] },
    ] : []),
  ];
  const confermaImport = async (righe: Record<string, any>[]) => {
    const r = await api.post<{ creati: number; aggiornati: number; categorieCreate: string[] }>("/api/prezzario/importa", {
      righe, aggiornaPerCodice, categoriaPredefinita: attiva?.nome,
    });
    aggiorna();
    toast.info(`${r.creati} voci nuove, ${r.aggiornati} aggiornate${r.categorieCreate.length ? `; categorie create: ${r.categorieCreate.join(", ")}` : ""}.`);
  };

  if (q.isLoading) return <Caricamento />;
  if (q.error) return <Errore errore={q.error} />;

  const menuAltro = (
    <Menu pulsante={(apri) => <Pulsante variante="secondario" icona={<FileSpreadsheet className="h-4 w-4" />} onClick={apri}>Importa / esporta</Pulsante>}>
      {(chiudi) => (
        <>
          {scrivi && <VoceMenu icona={<Upload className="h-4 w-4" />} onClick={() => { chiudi(); setImporta(true); }}>Importa da CSV o Excel…</VoceMenu>}
          <VoceMenu icona={<Download className="h-4 w-4" />} onClick={() => { chiudi(); scarica("/api/prezzario/esporta?formato=csv"); }}>Esporta in CSV</VoceMenu>
          <VoceMenu icona={<Download className="h-4 w-4" />} onClick={() => { chiudi(); scarica("/api/prezzario/esporta?formato=xlsx"); }}>Esporta in Excel</VoceMenu>
          <VoceMenu icona={<FileSpreadsheet className="h-4 w-4" />} onClick={() => { chiudi(); scarica("/api/prezzario/modello.csv"); }}>Scarica il file modello</VoceMenu>
        </>
      )}
    </Menu>
  );

  const rigaVoce = (v: Voce, maniglia?: ReactNode, conCategoria = false) => (
    <div className="flex items-start gap-1 border-b border-slate-100 py-2 pr-1 last:border-0 dark:border-slate-800">
      {maniglia ?? <span className="w-2 shrink-0" />}
      <button type="button" disabled={!scrivi} onClick={() => setModulo({ voce: v })} className="min-w-0 flex-1 py-1 text-left disabled:cursor-default">
        {conCategoria && <span className="block text-xs font-medium text-brand-600 dark:text-brand-300">{nomiCat.get(v.categoriaId)}</span>}
        <span className="block text-sm leading-snug">{v.descrizione}</span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
          {v.codice && <span className="font-mono">{v.codice}</span>}
          <span>{v.um}</span>
          {v.esempio && <Etichetta colore="giallo">esempio</Etichetta>}
          {interni && (
            <span className="sm:hidden">
              {v.prezzoSub !== null && v.prezzoSub !== undefined ? <>Sub {euro(v.prezzoSub)} · ric. {v.ricarico === null || v.ricarico === undefined ? "—" : perc(v.ricarico)} · margine {euro(v.margine)}</> : "Sub —"}
            </span>
          )}
        </span>
      </button>
      {interni && (
        <div className="hidden w-64 shrink-0 grid-cols-3 gap-2 py-1 text-right text-xs tabular-nums text-slate-500 sm:grid">
          <span><span className="block text-[10px] uppercase">Sub</span>{v.prezzoSub === null || v.prezzoSub === undefined ? "—" : euro(v.prezzoSub)}</span>
          <span><span className="block text-[10px] uppercase">Ricarico</span>{v.ricarico === null || v.ricarico === undefined ? "—" : perc(v.ricarico)}</span>
          <span className={cx((v.margine ?? 0) < 0 && "text-red-600")}><span className="block text-[10px] uppercase">Margine</span>{v.margine === null || v.margine === undefined ? "—" : euro(v.margine)}</span>
        </div>
      )}
      <div className="w-24 shrink-0 py-1 text-right">
        <span className="block text-sm font-semibold tabular-nums">{euro(v.prezzo)}</span>
        <span className="block text-xs text-slate-500">al {v.um}</span>
      </div>
      {scrivi && (
        <Menu pulsante={(apri) => <PulsanteIcona etichetta="Azioni sulla voce" onClick={apri}><MoreVertical className="h-4 w-4" /></PulsanteIcona>}>
          {(chiudi) => (
            <>
              <VoceMenu icona={<Pencil className="h-4 w-4" />} onClick={() => { chiudi(); setModulo({ voce: v }); }}>Modifica</VoceMenu>
              <VoceMenu icona={<Copy className="h-4 w-4" />} onClick={() => { chiudi(); duplicaVoce(v); }}>Duplica</VoceMenu>
              <VoceMenu icona={<Trash2 className="h-4 w-4" />} pericolo onClick={() => { chiudi(); eliminaVoce(v); }}>Elimina</VoceMenu>
            </>
          )}
        </Menu>
      )}
    </div>
  );

  const finestre = (
    <>
      <ModuloVoce aperta={!!modulo} onChiudi={() => setModulo(null)} voce={modulo?.voce ?? null} categorie={categorie}
        categoriaIniziale={attiva?.id ?? null} interni={interni} ordineNuova={ordineNuova} onSalvata={aggiorna} />
      <FinestraNome aperta={!!nomeCat} titolo={nomeCat?.categoria ? "Rinomina categoria" : "Nuova categoria"} iniziale={nomeCat?.categoria?.nome ?? ""}
        onChiudi={() => setNomeCat(null)} onSalva={salvaNomeCategoria} />
      <FinestraAumento categoria={aumento} voci={aumento ? tutte.filter((v) => v.categoriaId === aumento.id) : []} interni={interni}
        onChiudi={() => setAumento(null)} onApplica={applicaAumento} />
      <ImportaFile
        aperta={importa}
        onChiudi={() => setImporta(false)}
        titolo="Importa il prezzario"
        campi={campiImport}
        modello="/api/prezzario/modello.csv"
        onConferma={confermaImport}
        nota={
          <div className="space-y-2">
            <Interruttore etichetta="Aggiorna le voci esistenti con lo stesso codice" checked={aggiornaPerCodice} onChange={setAggiornaPerCodice}
              aiuto="Se è spento, ogni riga del file diventa una voce nuova." />
            <p className="text-xs text-slate-500">Le categorie che non esistono vengono create. Le righe senza categoria finiscono in «{attiva?.nome ?? "Voci importate"}».</p>
          </div>
        }
      />
      <Finestra aperta={gestisciCat} onChiudi={() => setGestisciCat(false)} titolo="Categorie"
        piedi={scrivi ? <Pulsante icona={<FolderPlus className="h-4 w-4" />} onClick={() => { setGestisciCat(false); setNomeCat({ categoria: null }); }}>Nuova categoria</Pulsante> : undefined}>
        <p className="mb-2 text-xs text-slate-500">Tieni premuto sulla maniglia e trascina per cambiare l'ordine.</p>
        <ElencoCategorie categorie={categorie} attiva={attiva?.id ?? null} onOrdina={riordinaCategorie}
          onScegli={(id) => { setCatParam(String(id)); setGestisciCat(false); }}
          azioni={(c) => (scrivi ? azioniCategoria(c, () => setGestisciCat(false)) : null)} />
      </Finestra>
    </>
  );

  if (!categorie.length) {
    return (
      <div>
        <Intestazione titolo="Prezzario" azioni={menuAltro} />
        <Scheda>
          <Vuoto titolo="Il prezzario è vuoto" testo="Crea una categoria (per esempio «Pavimenti») e aggiungi le voci con i tuoi prezzi, oppure importa un file CSV o Excel."
            azione={scrivi ? <div className="flex flex-wrap justify-center gap-2"><Pulsante icona={<FolderPlus className="h-4 w-4" />} onClick={() => setNomeCat({ categoria: null })}>Nuova categoria</Pulsante><Pulsante variante="secondario" icona={<Upload className="h-4 w-4" />} onClick={() => setImporta(true)}>Importa</Pulsante></div> : undefined} />
        </Scheda>
        {finestre}
      </div>
    );
  }

  return (
    <div>
      <Intestazione
        titolo="Prezzario"
        sottotitolo={`${tutte.length} voci in ${categorie.length} categorie`}
        azioni={<>{menuAltro}{scrivi && <Pulsante icona={<Plus className="h-4 w-4" />} onClick={() => setModulo({ voce: null })}>Nuova voce</Pulsante>}</>}
      />

      <div className="relative mb-4">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input className="campo pl-9 pr-10" placeholder="Cerca per codice o descrizione…" value={cerca} onChange={(e) => setCerca(e.target.value)} aria-label="Cerca nel prezzario" />
        {cerca && (
          <button type="button" className="absolute right-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center text-slate-400" aria-label="Svuota la ricerca" onClick={() => setCerca("")}>
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {risultati ? (
        <Scheda titolo={`${risultati.length} ${risultati.length === 1 ? "voce trovata" : "voci trovate"}`}>
          {risultati.length ? risultati.slice(0, 300).map((v) => <div key={v.id}>{rigaVoce(v, undefined, true)}</div>) : (
            <Vuoto titolo="Nessuna voce trovata" testo="Prova con un'altra parola o con il codice." />
          )}
          {risultati.length > 300 && <p className="mt-2 text-xs text-slate-500">Sono mostrate le prime 300: affina la ricerca.</p>}
        </Scheda>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
          {/* computer: colonna delle categorie */}
          <Scheda className="hidden self-start lg:block" titolo="Categorie" corpo={false}
            azioni={scrivi ? <PulsanteIcona etichetta="Nuova categoria" onClick={() => setNomeCat({ categoria: null })}><FolderPlus className="h-4 w-4" /></PulsanteIcona> : undefined}>
            <div className="p-2">
              <ElencoCategorie categorie={categorie} attiva={attiva?.id ?? null} onScegli={(id) => setCatParam(String(id))} onOrdina={riordinaCategorie}
                azioni={(c) => (scrivi ? azioniCategoria(c) : null)} />
            </div>
          </Scheda>

          <div className="min-w-0 space-y-3">
            {/* telefono: selettore della categoria */}
            <div className="flex items-end gap-2 lg:hidden">
              <Scelta className="min-w-0 flex-1" etichetta="Categoria" vuota={false} value={attiva?.id ?? ""}
                opzioni={categorie.map((c) => ({ valore: c.id, etichetta: `${c.nome} (${c.voci})` }))}
                onChange={(e) => setCatParam(e.target.value)} />
              <Pulsante variante="secondario" icona={<ListTree className="h-4 w-4" />} onClick={() => setGestisciCat(true)} aria-label="Gestisci le categorie">Categorie</Pulsante>
            </div>

            {attiva && (
              <Scheda
                titolo={<span>{attiva.nome} <span className="text-sm font-normal text-slate-500">· {vociAttive.length} voci</span></span>}
                azioni={scrivi ? <>{azioniCategoria(attiva)}<Pulsante piccolo icona={<Plus className="h-4 w-4" />} onClick={() => setModulo({ voce: null })}>Aggiungi voce</Pulsante></> : undefined}
              >
                {vociAttive.length ? (
                  <>
                    {scrivi && vociAttive.length > 1 && <p className="mb-1 text-xs text-slate-500">Trascina la maniglia a sinistra per cambiare l'ordine delle voci.</p>}
                    {scrivi ? (
                      <ElencoOrdinabile elementi={vociAttive} onOrdina={riordinaVoci} riga={(v, maniglia) => rigaVoce(v, maniglia)} />
                    ) : (
                      vociAttive.map((v) => <div key={v.id}>{rigaVoce(v)}</div>)
                    )}
                  </>
                ) : (
                  <Vuoto titolo="Nessuna voce in questa categoria" testo="Aggiungi la prima voce con il suo prezzo, oppure importa un file."
                    azione={scrivi ? <Pulsante icona={<Plus className="h-4 w-4" />} onClick={() => setModulo({ voce: null })}>Aggiungi voce</Pulsante> : undefined} />
                )}
              </Scheda>
            )}
          </div>
        </div>
      )}
      {finestre}
    </div>
  );
}
