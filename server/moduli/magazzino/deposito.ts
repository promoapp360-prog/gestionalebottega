// Magazzino a cinque colonne: ogni riga d'ordine si sposta tra gli stati, con storico dei movimenti.
import type { Express } from "express";
import { and, asc, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../../db";
import { richiedi } from "../../auth";
import { ah, idParam, nonTrovato, registra } from "../../util";
import { STATI_MAGAZZINO, etichetta } from "../../../shared/costanti";
import { nomiCollegati } from "./comuni";

const STATI = STATI_MAGAZZINO.map((s) => s.valore) as [string, ...string[]];

export function rotteDeposito(app: Express) {
  // righe d'ordine con i dati dell'ordine, filtrabili per cantiere, fornitore e testo
  app.get("/api/magazzino/righe", richiedi("magazzino"), ah(async (req, res) => {
    const q = req.query as Record<string, string>;
    const cond: SQL[] = [isNull(schema.ordineRighe.eliminatoIl), isNull(schema.ordini.eliminatoIl)];
    const ca = Number(q.cantiereId);
    if (Number.isInteger(ca) && ca > 0) cond.push(eq(schema.ordini.cantiereId, ca));
    const fo = Number(q.fornitoreId);
    if (Number.isInteger(fo) && fo > 0) cond.push(eq(schema.ordini.fornitoreId, fo));
    for (const p of (q.q ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 5)) {
      const l = `%${p}%`;
      cond.push(or(ilike(schema.ordineRighe.descrizione, l), ilike(schema.ordineRighe.codice, l), ilike(schema.ordini.numero, l))!);
    }
    // i consegnati da più di 60 giorni restano nello storico ma non affollano la lavagna (salvo richiesta)
    if (q.tutti !== "1") {
      cond.push(sql`not (${schema.ordineRighe.statoMagazzino} = 'consegnati' and ${schema.ordineRighe.modificatoIl} < now() - interval '60 days')`);
    }
    const righe = await db.select({
      id: schema.ordineRighe.id, ordineId: schema.ordineRighe.ordineId, codice: schema.ordineRighe.codice, descrizione: schema.ordineRighe.descrizione,
      um: schema.ordineRighe.um, quantita: schema.ordineRighe.quantita, statoMagazzino: schema.ordineRighe.statoMagazzino,
      modificatoIl: schema.ordineRighe.modificatoIl,
      numero: schema.ordini.numero, cantiereId: schema.ordini.cantiereId, clienteId: schema.ordini.clienteId, fornitoreId: schema.ordini.fornitoreId,
      consegnaPrevista: schema.ordini.consegnaPrevista, statoOrdine: schema.ordini.stato,
    }).from(schema.ordineRighe).innerJoin(schema.ordini, eq(schema.ordini.id, schema.ordineRighe.ordineId))
      .where(and(...cond))
      .orderBy(sql`${schema.ordini.consegnaPrevista} asc nulls last`, asc(schema.ordini.id), asc(schema.ordineRighe.ordine), asc(schema.ordineRighe.id))
      .limit(1500);
    const nomi = await nomiCollegati(righe);
    res.json(righe.map((r) => ({
      ...r,
      cantiere: r.cantiereId ? nomi.cantieri[r.cantiereId] ?? null : null,
      cliente: r.clienteId ? nomi.clienti[r.clienteId] ?? null : null,
      fornitore: r.fornitoreId ? nomi.fornitori[r.fornitoreId] ?? null : null,
    })));
  }));

  // spostamento di una riga in un'altra colonna (registra il movimento come il gancio delle righe d'ordine)
  app.post("/api/magazzino/righe/:id/sposta", richiedi("magazzino"), ah(async (req, res) => {
    const id = idParam(req);
    const d = z.object({ stato: z.enum(STATI), nota: z.string().max(500).optional().nullable() }).parse(req.body);
    const r = await db.transaction(async (tx) => {
      const [prima] = await tx.select({ riga: schema.ordineRighe, ordineEliminato: schema.ordini.eliminatoIl })
        .from(schema.ordineRighe).innerJoin(schema.ordini, eq(schema.ordini.id, schema.ordineRighe.ordineId))
        .where(and(eq(schema.ordineRighe.id, id), isNull(schema.ordineRighe.eliminatoIl)));
      if (!prima || prima.ordineEliminato) throw nonTrovato("Riga d'ordine");
      if (prima.riga.statoMagazzino === d.stato) return { riga: prima.riga, spostata: false };
      const [r] = await tx.update(schema.ordineRighe).set({ statoMagazzino: d.stato, modificatoIl: new Date() }).where(eq(schema.ordineRighe.id, id)).returning();
      await tx.insert(schema.movimentiMagazzino).values({ rigaId: id, da: prima.riga.statoMagazzino, a: d.stato, nota: d.nota ?? null, creatoDa: req.utente!.id });
      // quando tutte le righe sono consegnate l'ordine diventa "consegnato"
      const restanti = await tx.select({ n: sql<number>`count(*)::int` }).from(schema.ordineRighe)
        .where(and(eq(schema.ordineRighe.ordineId, r.ordineId), isNull(schema.ordineRighe.eliminatoIl), sql`${schema.ordineRighe.statoMagazzino} <> 'consegnati'`));
      if (restanti[0].n === 0) await tx.update(schema.ordini).set({ stato: "consegnato", modificatoIl: new Date() }).where(eq(schema.ordini.id, r.ordineId));
      return { riga: r, spostata: true, da: prima.riga.statoMagazzino };
    });
    if (r.spostata) {
      await registra(req, "sposta", "ordine_righe", id,
        `${r.riga.descrizione}: ${etichetta(STATI_MAGAZZINO, r.da)} → ${etichetta(STATI_MAGAZZINO, r.riga.statoMagazzino)}`);
    }
    res.json(r.riga);
  }));

  // storico dei movimenti: di una riga (rigaId) o generale, filtrabile per cantiere/fornitore
  app.get("/api/magazzino/movimenti", richiedi("magazzino"), ah(async (req, res) => {
    const q = req.query as Record<string, string>;
    const cond: SQL[] = [isNull(schema.movimentiMagazzino.eliminatoIl)];
    const riga = Number(q.rigaId);
    if (Number.isInteger(riga) && riga > 0) cond.push(eq(schema.movimentiMagazzino.rigaId, riga));
    const ordine = Number(q.ordineId);
    if (Number.isInteger(ordine) && ordine > 0) cond.push(eq(schema.ordineRighe.ordineId, ordine));
    const ca = Number(q.cantiereId);
    if (Number.isInteger(ca) && ca > 0) cond.push(eq(schema.ordini.cantiereId, ca));
    const fo = Number(q.fornitoreId);
    if (Number.isInteger(fo) && fo > 0) cond.push(eq(schema.ordini.fornitoreId, fo));
    const pagina = Math.max(1, Number(q.pagina) || 1);
    const perPagina = Math.min(200, Math.max(1, Number(q.perPagina) || 50));
    const base = db.select({
      id: schema.movimentiMagazzino.id, rigaId: schema.movimentiMagazzino.rigaId, da: schema.movimentiMagazzino.da, a: schema.movimentiMagazzino.a,
      nota: schema.movimentiMagazzino.nota, il: schema.movimentiMagazzino.creatoIl, utente: schema.utenti.nome,
      descrizione: schema.ordineRighe.descrizione, quantita: schema.ordineRighe.quantita, um: schema.ordineRighe.um,
      ordineId: schema.ordini.id, numero: schema.ordini.numero, cantiereId: schema.ordini.cantiereId, fornitoreId: schema.ordini.fornitoreId,
    }).from(schema.movimentiMagazzino)
      .innerJoin(schema.ordineRighe, eq(schema.ordineRighe.id, schema.movimentiMagazzino.rigaId))
      .innerJoin(schema.ordini, eq(schema.ordini.id, schema.ordineRighe.ordineId))
      .leftJoin(schema.utenti, eq(schema.utenti.id, schema.movimentiMagazzino.creatoDa))
      .where(and(...cond));
    const [{ totale }] = await db.select({ totale: sql<number>`count(*)::int` }).from(schema.movimentiMagazzino)
      .innerJoin(schema.ordineRighe, eq(schema.ordineRighe.id, schema.movimentiMagazzino.rigaId))
      .innerJoin(schema.ordini, eq(schema.ordini.id, schema.ordineRighe.ordineId)).where(and(...cond));
    const righe = await base.orderBy(desc(schema.movimentiMagazzino.creatoIl), desc(schema.movimentiMagazzino.id)).limit(perPagina).offset((pagina - 1) * perPagina);
    const nomi = await nomiCollegati(righe);
    res.json({
      righe: righe.map((r) => ({ ...r, cantiere: r.cantiereId ? nomi.cantieri[r.cantiereId] ?? null : null, fornitore: r.fornitoreId ? nomi.fornitori[r.fornitoreId] ?? null : null })),
      totale, pagina, perPagina, relazioni: {},
    });
  }));

  // conteggi per colonna (bacheca)
  app.get("/api/magazzino/riepilogo", richiedi("magazzino"), ah(async (_req, res) => {
    const r = await db.select({ stato: schema.ordineRighe.statoMagazzino, n: sql<number>`count(*)::int` }).from(schema.ordineRighe)
      .innerJoin(schema.ordini, eq(schema.ordini.id, schema.ordineRighe.ordineId))
      .where(and(isNull(schema.ordineRighe.eliminatoIl), isNull(schema.ordini.eliminatoIl), inArray(schema.ordineRighe.statoMagazzino, STATI.filter((s) => s !== "consegnati"))))
      .groupBy(schema.ordineRighe.statoMagazzino);
    res.json(Object.fromEntries(r.map((x) => [x.stato, x.n])));
  }));
}
