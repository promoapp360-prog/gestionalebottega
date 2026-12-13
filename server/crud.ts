// Motore generico delle risorse definite in shared/risorse.ts:
// elenco paginato con ricerca e filtri, scheda, creazione, modifica, eliminazione logica,
// esportazione Excel/CSV, campi interni nascosti a chi non ha il permesso.
import type { Express, Request, Response } from "express";
import { and, asc, desc, eq, ilike, inArray, isNull, isNotNull, or, sql, getTableColumns, type SQL } from "drizzle-orm";
import { z } from "zod";
import ExcelJS from "exceljs";
import Papa from "papaparse";
import { db, schema } from "./db";
import { RISORSE, type Campo, type DefRisorsa } from "../shared/risorse";
import { puo } from "../shared/permessi";
import { ah, idParam, nonTrovato, registra, vietato, richiestaErrata } from "./util";
import { richiedi } from "./auth";
import { GANCI } from "./ganci";
import * as F from "../shared/formati";
import { etichetta } from "../shared/costanti";

export const TABELLE: Record<string, any> = {
  clienti: schema.clienti,
  contatti_cliente: schema.contattiCliente,
  prezzario_categorie: schema.prezzarioCategorie,
  prezzario_voci: schema.prezzarioVoci,
  fornitori: schema.fornitori,
  cataloghi: schema.cataloghi,
  catalogo_articoli: schema.catalogoArticoli,
  mezzi: schema.mezzi,
  attrezzature: schema.attrezzature,
  scadenze: schema.scadenze,
  subappaltatori: schema.subappaltatori,
  artigiani: schema.artigiani,
  operai: schema.operai,
  buste_paga: schema.bustePaga,
  documenti_azienda: schema.documentiAzienda,
  pratiche_amministrative: schema.praticheAmministrative,
  fatture: schema.fatture,
  conti: schema.conti,
  movimenti: schema.movimenti,
  costi_fissi: schema.costiFissi,
  promemoria: schema.promemoria,
  cantiere_documenti: schema.cantiereDocumenti,
  cantiere_cartelle: schema.cantiereCartelle,
  cantiere_fasi: schema.cantiereFasi,
  cantiere_rate: schema.cantiereRate,
  cantiere_costi: schema.cantiereCosti,
  cantiere_varianti: schema.cantiereVarianti,
  cantiere_assegnazioni: schema.cantiereAssegnazioni,
  rapportini: schema.rapportini,
  ordine_righe: schema.ordineRighe,
  elenchi: schema.elenchi,
};

// Tabelle con pagine dedicate ma che finiscono comunque nel cestino.
export const TABELLE_CESTINO: Record<string, { tabella: any; etichetta: string; titolo: (r: any) => string; permesso: any }> = {
  contatti: { tabella: schema.contatti, etichetta: "Contatti", titolo: (r) => [r.nome, r.cognome].filter(Boolean).join(" ") || r.telefono || r.email || `Contatto ${r.id}`, permesso: "contatti" },
  pratiche: { tabella: schema.pratiche, etichetta: "Pratiche", titolo: (r) => r.titolo || `Pratica ${r.id}`, permesso: "pratiche" },
  preventivi: { tabella: schema.preventivi, etichetta: "Preventivi", titolo: (r) => `${r.numero} ${r.oggetto ?? ""}`, permesso: "preventiviScrivi" },
  cantieri: { tabella: schema.cantieri, etichetta: "Cantieri", titolo: (r) => r.nome || r.indirizzo || `Cantiere ${r.id}`, permesso: "cantieriScrivi" },
  ordini: { tabella: schema.ordini, etichetta: "Ordini", titolo: (r) => r.numero || `Ordine ${r.id}`, permesso: "ordini" },
  selezioni_materiali: { tabella: schema.selezioniMateriali, etichetta: "Scelte materiali", titolo: (r) => r.titolo, permesso: "ordini" },
  utenti: { tabella: schema.utenti, etichetta: "Utenti", titolo: (r) => r.nome, permesso: "utenti" },
  allegati: { tabella: schema.allegati, etichetta: "File", titolo: (r) => r.nome, permesso: "bacheca" },
  contratti_template: { tabella: schema.contrattiTemplate, etichetta: "Modelli di contratto", titolo: (r) => r.nome, permesso: "amministrazione" },
};

// ---------- ambiti di visibilità ----------
export async function cantieriAssegnati(utenteId: number): Promise<number[]> {
  const righe = await db
    .select({ id: schema.cantiereAssegnazioni.cantiereId })
    .from(schema.cantiereAssegnazioni)
    .where(and(eq(schema.cantiereAssegnazioni.tipo, "utente"), eq(schema.cantiereAssegnazioni.refId, utenteId), isNull(schema.cantiereAssegnazioni.eliminatoIl)));
  return righe.map((r) => r.id);
}

/** true se l'utente può vedere quel cantiere (il tecnico di cantiere solo i suoi). */
export async function puoVedereCantiere(req: Request, cantiereId: number): Promise<boolean> {
  const u = req.utente!;
  if (!puo(u.ruolo, "cantieri")) return false;
  if (u.ruolo !== "tecnico_cantiere") return true;
  return (await cantieriAssegnati(u.id)).includes(cantiereId);
}

/** Condizione SQL aggiuntiva per limitare ciò che un ruolo vede. */
async function ambito(def: DefRisorsa, tabella: any, req: Request): Promise<SQL | undefined> {
  const u = req.utente!;
  if (def.perCantiere && u.ruolo === "tecnico_cantiere") {
    const ids = await cantieriAssegnati(u.id);
    return ids.length ? inArray(tabella.cantiereId, ids) : sql`false`;
  }
  if (u.ruolo === "commerciale" && (def.nome === "clienti" || def.nome === "contatti_cliente")) {
    const colId = def.nome === "clienti" ? tabella.id : tabella.clienteId;
    return or(
      def.nome === "clienti" ? eq(tabella.creatoDa, u.id) : sql`false`,
      inArray(colId, db.select({ id: schema.pratiche.clienteId }).from(schema.pratiche).where(eq(schema.pratiche.commercialeId, u.id))),
      inArray(colId, db.select({ id: schema.clienti.id }).from(schema.clienti).where(eq(schema.clienti.creatoDa, u.id))),
    );
  }
  return undefined;
}

// ---------- validazione dai campi ----------
const vuotoANull = (v: unknown) => (v === "" || v === undefined ? null : v);
const numero = z.preprocess((v) => {
  v = vuotoANull(v);
  if (typeof v === "string") {
    const s = v.replace(/\s|€/g, "");
    return Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s);
  }
  return v;
}, z.number().finite().nullable());

function zodCampo(c: Campo) {
  let s: z.ZodTypeAny;
  switch (c.tipo) {
    case "numero": case "euro": case "perc": s = numero; break;
    case "intero": case "relazione": s = z.preprocess((v) => { v = vuotoANull(v); return typeof v === "string" ? Number(v) : v; }, z.number().int().nullable()); break;
    case "data": s = z.preprocess(vuotoANull, z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data non valida").nullable()); break;
    case "mese": s = z.preprocess(vuotoANull, z.string().regex(/^\d{4}-\d{2}$/, "Mese non valido").nullable()); break;
    case "dataOra": s = z.preprocess((v) => { v = vuotoANull(v); return v === null ? null : new Date(v as string); }, z.date().nullable()); break;
    case "siNo": s = z.preprocess((v) => v === "true" ? true : v === "false" ? false : v ?? false, z.boolean()); break;
    case "email": s = z.preprocess(vuotoANull, z.string().max(300).nullable()); break;
    default: s = z.preprocess((v) => (v === undefined ? null : v), z.string().max(20000).nullable());
  }
  if (c.obbligatorio) {
    s = s.refine((v) => v !== null && v !== "", { message: `${c.etichetta}: campo obbligatorio` });
  }
  return s;
}

export function schemaScrittura(def: DefRisorsa, parziale: boolean) {
  const forma: Record<string, z.ZodTypeAny> = {};
  for (const c of def.campi) forma[c.chiave] = parziale ? zodCampo(c).optional() : zodCampo(c);
  return z.object(forma);
}

// ---------- pulizia dei campi interni ----------
export function ripulisci<T extends Record<string, any>>(def: DefRisorsa, riga: T, req: Request): T {
  const out: any = { ...riga };
  for (const c of def.campi) if (c.interno && !puo(req.utente?.ruolo, c.interno)) delete out[c.chiave];
  return out;
}
function togliInterniInIngresso(def: DefRisorsa, dati: Record<string, any>, req: Request) {
  for (const c of def.campi) if (c.interno && !puo(req.utente?.ruolo, c.interno)) delete dati[c.chiave];
}

// ---------- relazioni: titoli leggibili per gli elenchi ----------
export async function risolviRelazioni(def: DefRisorsa, righe: any[]): Promise<Record<string, Record<number, string>>> {
  const out: Record<string, Record<number, string>> = {};
  for (const c of def.campi.filter((c) => c.tipo === "relazione" && c.relazione)) {
    const ids = [...new Set(righe.map((r) => r[c.chiave]).filter((v) => typeof v === "number"))] as number[];
    if (!ids.length) continue;
    const titoli = await titoliDi(c.relazione!, ids);
    out[c.chiave] = titoli;
  }
  return out;
}

export async function titoliDi(nome: string, ids: number[]): Promise<Record<number, string>> {
  const out: Record<number, string> = {};
  if (!ids.length) return out;
  if (nome === "cantieri") {
    const r = await db.select({ id: schema.cantieri.id, nome: schema.cantieri.nome, indirizzo: schema.cantieri.indirizzo }).from(schema.cantieri).where(inArray(schema.cantieri.id, ids));
    for (const x of r) out[x.id] = x.nome || x.indirizzo || `Cantiere ${x.id}`;
    return out;
  }
  const tab = TABELLE[nome];
  const def = RISORSE[nome];
  if (!tab || !def) return out;
  const r = await db.select().from(tab).where(inArray(tab.id, ids));
  for (const x of r as any[]) out[x.id] = def.titolo(x);
  return out;
}

// ---------- query elenco ----------
function condizioniElenco(def: DefRisorsa, tabella: any, query: Record<string, any>): SQL[] {
  const cond: SQL[] = [isNull(tabella.eliminatoIl)];
  const q = typeof query.q === "string" ? query.q.trim() : "";
  if (q) {
    const parole = q.split(/\s+/).slice(0, 5);
    for (const p of parole) {
      const ors = def.cerca.filter((k) => tabella[k]).map((k) => ilike(sql`${tabella[k]}::text`, `%${p}%`));
      if (ors.length) cond.push(or(...ors)!);
    }
  }
  for (const k of def.filtri ?? []) {
    const v = query[`f_${k}`];
    if (v === undefined || v === "" || !tabella[k]) continue;
    if (v === "null") cond.push(isNull(tabella[k]));
    else if (v === "notnull") cond.push(isNotNull(tabella[k]));
    else if (v === "true" || v === "false") cond.push(eq(tabella[k], v === "true"));
    else if (tabella[k].dataType === "number") cond.push(eq(tabella[k], Number(v)));
    else cond.push(eq(tabella[k], String(v)));
  }
  return cond;
}

function ordinamento(def: DefRisorsa, tabella: any, query: Record<string, any>) {
  if (typeof query.ordina === "string") {
    const [campo, verso] = query.ordina.split(":");
    if (tabella[campo]) return [verso === "desc" ? desc(tabella[campo]) : asc(tabella[campo]), asc(tabella.id)];
  }
  return (def.ordina ?? [{ campo: "id", verso: "desc" as const }])
    .filter((o) => tabella[o.campo])
    .map((o) => (o.verso === "desc" ? desc(tabella[o.campo]) : sql`${tabella[o.campo]} asc nulls last`));
}

export async function elenca(def: DefRisorsa, req: Request, limiteMax = 200, queryExtra: Record<string, any> = {}) {
  const tabella = TABELLE[def.nome];
  const query = { ...(req.query as Record<string, any>), ...queryExtra };
  const pagina = Math.max(1, Number(query.pagina) || 1);
  const perPagina = Math.min(limiteMax, Math.max(1, Number(query.perPagina) || 50));
  const cond = condizioniElenco(def, tabella, query);
  const amb = await ambito(def, tabella, req);
  if (amb) cond.push(amb);
  const where = and(...cond);
  const [{ totale }] = await db.select({ totale: sql<number>`count(*)::int` }).from(tabella).where(where);
  const righe = await db
    .select()
    .from(tabella)
    .where(where)
    .orderBy(...ordinamento(def, tabella, query))
    .limit(perPagina)
    .offset((pagina - 1) * perPagina);
  return { righe: righe.map((r: any) => ripulisci(def, r, req)), totale, pagina, perPagina };
}

// ---------- esportazione ----------
export interface ColonnaExport { titolo: string; valore: (r: any) => unknown; larghezza?: number; tipo?: "euro" | "numero" | "data" }

export async function inviaEsportazione(res: Response, nomeFile: string, colonne: ColonnaExport[], righe: any[], formato: string) {
  if (formato === "csv") {
    const dati = righe.map((r) => Object.fromEntries(colonne.map((c) => {
      const v = c.valore(r);
      return [c.titolo, c.tipo === "data" ? F.data(v as string) : typeof v === "number" ? String(v).replace(".", ",") : v ?? ""];
    })));
    const csv = Papa.unparse(dati, { delimiter: ";" });
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${nomeFile}.csv"`);
    return res.send("﻿" + csv);
  }
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(nomeFile.slice(0, 30));
  ws.columns = colonne.map((c) => ({ header: c.titolo, key: c.titolo, width: c.larghezza ?? Math.max(12, c.titolo.length + 2) }));
  for (const r of righe) {
    ws.addRow(Object.fromEntries(colonne.map((c) => {
      const v = c.valore(r);
      if (c.tipo === "data" && typeof v === "string" && v) return [c.titolo, new Date(v + "T12:00:00")];
      return [c.titolo, v ?? ""];
    })));
  }
  colonne.forEach((c, i) => {
    const col = ws.getColumn(i + 1);
    if (c.tipo === "euro") col.numFmt = '#,##0.00 "€"';
    if (c.tipo === "data") col.numFmt = "dd/mm/yyyy";
  });
  ws.getRow(1).font = { bold: true };
  ws.views = [{ state: "frozen", ySplit: 1 }];
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="${nomeFile}.xlsx"`);
  await wb.xlsx.write(res);
  res.end();
}

function colonneDaDef(def: DefRisorsa, req: Request, relazioni: Record<string, Record<number, string>>): ColonnaExport[] {
  const col: ColonnaExport[] = [{ titolo: "N.", valore: (r) => r.id, larghezza: 8 }];
  for (const c of def.campi) {
    if (c.nascosto && c.tipo !== "relazione") continue;
    if (c.interno && !puo(req.utente?.ruolo, c.interno)) continue;
    col.push({
      titolo: c.etichetta,
      larghezza: c.tipo === "testoLungo" ? 40 : undefined,
      tipo: c.tipo === "euro" ? "euro" : c.tipo === "data" ? "data" : undefined,
      valore: (r) => {
        const v = r[c.chiave];
        if (c.tipo === "relazione") return relazioni[c.chiave]?.[v] ?? v;
        if (c.tipo === "scelta") return etichetta(c.opzioni ?? [], v);
        if (c.tipo === "siNo") return v ? "Sì" : "No";
        if (c.tipo === "dataOra") return F.dataOra(v);
        return v;
      },
    });
  }
  return col;
}

// ---------- rotte ----------
export function rotteRisorse(app: Express) {
  for (const def of Object.values(RISORSE)) {
    const tabella = TABELLE[def.nome];
    if (!tabella) continue;
    const base = `/api/${def.nome}`;
    const ganci = GANCI[def.nome] ?? {};
    const sCrea = schemaScrittura(def, false);
    const sModifica = schemaScrittura(def, true);

    app.get(base, richiedi(def.leggi), ah(async (req, res) => {
      const r = await elenca(def, req);
      const relazioni = await risolviRelazioni(def, r.righe);
      res.json({ ...r, relazioni });
    }));

    app.get(`${base}/esporta`, richiedi(def.leggi), ah(async (req, res) => {
      const r = await elenca(def, req, 10000, { perPagina: "10000" });
      const relazioni = await risolviRelazioni(def, r.righe);
      await registra(req, "esporta", def.nome, null, `Esportazione ${def.etichetta}`);
      await inviaEsportazione(res, def.nome, colonneDaDef(def, req, relazioni), r.righe, String(req.query.formato || "xlsx"));
    }));

    app.get(`${base}/:id`, richiedi(def.leggi), ah(async (req, res) => {
      const id = idParam(req);
      const amb = await ambito(def, tabella, req);
      const [r] = await db.select().from(tabella).where(and(eq(tabella.id, id), isNull(tabella.eliminatoIl), amb));
      if (!r) throw nonTrovato(def.singolare);
      const relazioni = await risolviRelazioni(def, [r]);
      res.json({ ...ripulisci(def, r, req), _relazioni: relazioni });
    }));

    app.post(base, richiedi(def.scrivi), ah(async (req, res) => {
      const ingresso = { ...req.body };
      togliInterniInIngresso(def, ingresso, req);
      for (const c of def.campi) if (ingresso[c.chiave] === undefined && c.predefinito !== undefined) ingresso[c.chiave] = c.predefinito;
      let dati: Record<string, any> = sCrea.parse(ingresso);
      for (const k of Object.keys(dati)) if (dati[k] === null && tabella[k]?.notNull && tabella[k]?.hasDefault) delete dati[k];
      if (ganci.prima) dati = await ganci.prima(dati, req, null);
      if (def.perCantiere && dati.cantiereId && !(await puoVedereCantiere(req, dati.cantiereId))) throw vietato();
      const [r] = (await db.insert(tabella).values({ ...dati, creatoDa: req.utente!.id }).returning()) as any[];
      await registra(req, "crea", def.nome, r.id, `${def.singolare}: ${def.titolo(r)}`);
      if (ganci.dopo) await ganci.dopo(r, req, "crea");
      res.status(201).json(ripulisci(def, r, req));
    }));

    app.patch(`${base}/:id`, richiedi(def.scrivi), ah(async (req, res) => {
      const id = idParam(req);
      const amb = await ambito(def, tabella, req);
      const [prima] = await db.select().from(tabella).where(and(eq(tabella.id, id), isNull(tabella.eliminatoIl), amb));
      if (!prima) throw nonTrovato(def.singolare);
      const ingresso = { ...req.body };
      togliInterniInIngresso(def, ingresso, req);
      let dati: Record<string, any> = sModifica.parse(ingresso);
      for (const k of Object.keys(dati)) if (dati[k] === undefined) delete dati[k];
      for (const k of Object.keys(dati)) if (dati[k] === null && tabella[k]?.notNull && tabella[k]?.hasDefault) delete dati[k];
      if (ganci.prima) dati = await ganci.prima(dati, req, prima);
      const [r] = await db.update(tabella).set({ ...dati, modificatoIl: new Date() }).where(eq(tabella.id, id)).returning();
      await registra(req, "modifica", def.nome, id, `${def.singolare}: ${def.titolo(r)}`);
      if (ganci.dopo) await ganci.dopo(r, req, "modifica", prima);
      res.json(ripulisci(def, r, req));
    }));

    app.delete(`${base}/:id`, richiedi(def.scrivi), ah(async (req, res) => {
      const id = idParam(req);
      const amb = await ambito(def, tabella, req);
      const [r] = await db.update(tabella).set({ eliminatoIl: new Date() }).where(and(eq(tabella.id, id), isNull(tabella.eliminatoIl), amb)).returning();
      if (!r) throw nonTrovato(def.singolare);
      await registra(req, "elimina", def.nome, id, `${def.singolare}: ${def.titolo(r)}`);
      if (ganci.dopo) await ganci.dopo(r, req, "elimina");
      res.json({ ok: true });
    }));

    // riordino (trascinamento): riceve l'elenco degli id nell'ordine voluto
    if (tabella.ordine) {
      app.post(`${base}/riordina`, richiedi(def.scrivi), ah(async (req, res) => {
        const { ids, campo, valore } = z.object({ ids: z.array(z.number().int()).max(1000), campo: z.string().optional(), valore: z.string().optional() }).parse(req.body);
        await db.transaction(async (tx) => {
          for (let i = 0; i < ids.length; i++) {
            const set: any = { ordine: i };
            if (campo && valore !== undefined && def.filtri?.includes(campo) && tabella[campo]) set[campo] = valore;
            await tx.update(tabella).set(set).where(eq(tabella.id, ids[i]));
          }
        });
        res.json({ ok: true });
      }));
    }
  }

  // ---------- cestino ----------
  const tutteCestino = () => {
    const voci: { nome: string; tabella: any; etichetta: string; titolo: (r: any) => string; permesso: any }[] = [];
    for (const def of Object.values(RISORSE)) if (TABELLE[def.nome]) voci.push({ nome: def.nome, tabella: TABELLE[def.nome], etichetta: def.etichetta, titolo: def.titolo, permesso: def.scrivi });
    for (const [nome, v] of Object.entries(TABELLE_CESTINO)) voci.push({ nome, ...v });
    return voci;
  };

  app.get("/api/cestino", richiedi("cestino"), ah(async (req, res) => {
    await svuotaScaduti();
    const out: any[] = [];
    for (const v of tutteCestino()) {
      const righe = (await db.select().from(v.tabella).where(isNotNull(v.tabella.eliminatoIl)).orderBy(desc(v.tabella.eliminatoIl)).limit(200)) as any[];
      for (const r of righe) out.push({ risorsa: v.nome, gruppo: v.etichetta, id: r.id, titolo: v.titolo(r), eliminatoIl: r.eliminatoIl });
    }
    out.sort((a, b) => +new Date(b.eliminatoIl) - +new Date(a.eliminatoIl));
    res.json(out.slice(0, 500));
  }));

  app.post("/api/cestino/:risorsa/:id/ripristina", richiedi("cestino"), ah(async (req, res) => {
    const v = tutteCestino().find((x) => x.nome === req.params.risorsa);
    if (!v) throw richiestaErrata("Tipo non valido.");
    const id = idParam(req);
    await db.update(v.tabella).set({ eliminatoIl: null }).where(eq(v.tabella.id, id));
    await registra(req, "ripristina", v.nome, id, `Ripristino da cestino`);
    res.json({ ok: true });
  }));

  app.delete("/api/cestino/:risorsa/:id", richiedi("svuotaCestino"), ah(async (req, res) => {
    const v = tutteCestino().find((x) => x.nome === req.params.risorsa);
    if (!v) throw richiestaErrata("Tipo non valido.");
    const id = idParam(req);
    await db.delete(v.tabella).where(and(eq(v.tabella.id, id), isNotNull(v.tabella.eliminatoIl)));
    await registra(req, "elimina_definitivo", v.nome, id, "Eliminazione definitiva");
    res.json({ ok: true });
  }));

  app.post("/api/cestino/svuota", richiedi("svuotaCestino"), ah(async (req, res) => {
    const bloccati = await svuotaScaduti(0);
    await registra(req, "svuota_cestino", "cestino", null, "Cestino svuotato");
    res.json({ ok: true, nonEliminati: bloccati });
  }));

  async function svuotaScaduti(giorni = 30): Promise<number> {
    const limite = new Date(Date.now() - giorni * 86_400_000);
    let bloccati = 0;
    // prima i figli, poi i genitori: si ripete due volte per gestire i collegamenti
    for (let giro = 0; giro < 2; giro++) {
      bloccati = 0;
      for (const v of tutteCestino()) {
        const righe = await db.select({ id: v.tabella.id }).from(v.tabella).where(and(isNotNull(v.tabella.eliminatoIl), sql`${v.tabella.eliminatoIl} <= ${limite}`));
        for (const r of righe) {
          try {
            await db.delete(v.tabella).where(eq(v.tabella.id, r.id));
          } catch {
            bloccati++;
          }
        }
      }
    }
    return bloccati;
  }
}

export { getTableColumns };
