// Promemoria: ognuno vede e modifica solo i propri.
// Queste rotte sostituiscono quelle generiche di /api/promemoria (registrate prima).
import type { Express, Request } from "express";
import { and, asc, desc, eq, ilike, isNull, sql, type SQL } from "drizzle-orm";
import { db, schema } from "../../db";
import { richiedi } from "../../auth";
import { ah, idParam, nonTrovato, registra, vietato } from "../../util";
import { inviaEsportazione, puoVedereCantiere, risolviRelazioni, schemaScrittura } from "../../crud";
import { RISORSE } from "../../../shared/risorse";
import { dataOra as fmtDataOra } from "../../../shared/formati";
import { condizionePromemoriaMiei, inizioDomaniRoma } from "./bacheca";

const def = RISORSE.promemoria;
const T = schema.promemoria;
const sCrea = schemaScrittura(def, false);
const sModifica = schemaScrittura(def, true);

function condizioni(req: Request, vista?: string): SQL[] {
  const q = req.query as Record<string, any>;
  const cond: SQL[] = [isNull(T.eliminatoIl), condizionePromemoriaMiei(req.utente!.id)];
  if (vista === "oggi") cond.push(eq(T.fatto, false), sql`${T.dataOra} < ${inizioDomaniRoma}`);
  else if (vista === "prossimi") cond.push(eq(T.fatto, false), sql`${T.dataOra} >= ${inizioDomaniRoma}`);
  else if (vista === "fatti") cond.push(eq(T.fatto, true));
  if (q.f_fatto === "true" || q.f_fatto === "false") cond.push(eq(T.fatto, q.f_fatto === "true"));
  if (q.f_clienteId && Number(q.f_clienteId)) cond.push(eq(T.clienteId, Number(q.f_clienteId)));
  if (q.f_cantiereId && Number(q.f_cantiereId)) cond.push(eq(T.cantiereId, Number(q.f_cantiereId)));
  const testo = typeof q.q === "string" ? q.q.trim() : "";
  if (testo) for (const p of testo.split(/\s+/).slice(0, 5)) cond.push(ilike(T.testo, `%${p}%`));
  return cond;
}

async function controllaCollegamenti(req: Request, dati: Record<string, any>) {
  if (dati.cantiereId && !(await puoVedereCantiere(req, dati.cantiereId))) throw vietato();
}

async function trovaMio(req: Request, id: number) {
  const [r] = await db.select().from(T).where(and(eq(T.id, id), isNull(T.eliminatoIl), condizionePromemoriaMiei(req.utente!.id)));
  if (!r) throw nonTrovato("Promemoria");
  return r;
}

export function rottePromemoria(app: Express) {
  app.get("/api/promemoria", richiedi("promemoria"), ah(async (req, res) => {
    const vista = typeof req.query.vista === "string" ? req.query.vista : undefined;
    const pagina = Math.max(1, Number(req.query.pagina) || 1);
    const perPagina = Math.min(200, Math.max(1, Number(req.query.perPagina) || 50));
    const where = and(...condizioni(req, vista));
    const [{ totale }] = await db.select({ totale: sql<number>`count(*)::int` }).from(T).where(where);
    const righe = await db.select().from(T).where(where)
      .orderBy(vista === "fatti" ? desc(T.dataOra) : asc(T.dataOra), asc(T.id))
      .limit(perPagina).offset((pagina - 1) * perPagina);
    const relazioni = await risolviRelazioni(def, righe);
    // conteggi delle tre viste (per le schede)
    const miei = and(isNull(T.eliminatoIl), condizionePromemoriaMiei(req.utente!.id));
    const [c] = await db.select({
      oggi: sql<number>`count(*) filter (where not ${T.fatto} and ${T.dataOra} < ${inizioDomaniRoma})::int`,
      prossimi: sql<number>`count(*) filter (where not ${T.fatto} and ${T.dataOra} >= ${inizioDomaniRoma})::int`,
      fatti: sql<number>`count(*) filter (where ${T.fatto})::int`,
    }).from(T).where(miei);
    res.json({ righe, totale, pagina, perPagina, relazioni, conteggi: c });
  }));

  app.get("/api/promemoria/esporta", richiedi("promemoria"), ah(async (req, res) => {
    const righe = await db.select().from(T).where(and(...condizioni(req))).orderBy(asc(T.dataOra)).limit(10000);
    const relazioni = await risolviRelazioni(def, righe);
    await registra(req, "esporta", "promemoria", null, "Esportazione Promemoria");
    await inviaEsportazione(res, "promemoria", [
      { titolo: "Data e ora", valore: (r) => fmtDataOra(r.dataOra), larghezza: 18 },
      { titolo: "Testo", valore: (r) => r.testo, larghezza: 50 },
      { titolo: "Cliente", valore: (r) => (r.clienteId ? relazioni.clienteId?.[r.clienteId] : "") ?? "", larghezza: 25 },
      { titolo: "Cantiere", valore: (r) => (r.cantiereId ? relazioni.cantiereId?.[r.cantiereId] : "") ?? "", larghezza: 25 },
      { titolo: "Fatto", valore: (r) => (r.fatto ? "Sì" : "No") },
    ], righe, String(req.query.formato || "xlsx"));
  }));

  app.get("/api/promemoria/:id", richiedi("promemoria"), ah(async (req, res) => {
    const r = await trovaMio(req, idParam(req));
    res.json({ ...r, _relazioni: await risolviRelazioni(def, [r]) });
  }));

  app.post("/api/promemoria", richiedi("promemoria"), ah(async (req, res) => {
    const dati: Record<string, any> = sCrea.parse({ fatto: false, ...req.body });
    await controllaCollegamenti(req, dati);
    const [r] = await db.insert(T).values({ ...(dati as any), utenteId: req.utente!.id, creatoDa: req.utente!.id }).returning();
    await registra(req, "crea", "promemoria", r.id, `Promemoria: ${r.testo}`);
    res.status(201).json(r);
  }));

  app.patch("/api/promemoria/:id", richiedi("promemoria"), ah(async (req, res) => {
    const id = idParam(req);
    await trovaMio(req, id);
    const dati: Record<string, any> = sModifica.parse(req.body);
    for (const k of Object.keys(dati)) if (dati[k] === undefined) delete dati[k];
    await controllaCollegamenti(req, dati);
    const [r] = await db.update(T).set({ ...(dati as any), modificatoIl: new Date() }).where(eq(T.id, id)).returning();
    const cosa = dati.fatto === true && Object.keys(dati).length === 1 ? "Promemoria fatto" : dati.fatto === false && Object.keys(dati).length === 1 ? "Promemoria riaperto" : "Promemoria";
    await registra(req, "modifica", "promemoria", id, `${cosa}: ${r.testo}`);
    res.json(r);
  }));

  app.delete("/api/promemoria/:id", richiedi("promemoria"), ah(async (req, res) => {
    const id = idParam(req);
    const r = await trovaMio(req, id);
    await db.update(T).set({ eliminatoIl: new Date() }).where(eq(T.id, id));
    await registra(req, "elimina", "promemoria", id, `Promemoria: ${r.testo}`);
    res.json({ ok: true });
  }));
}
