// Cronologia attività: chi ha fatto cosa e quando, con filtri e paginazione.
import type { Express } from "express";
import { and, desc, eq, ilike, isNull, sql, type SQL } from "drizzle-orm";
import { db, schema } from "../../db";
import { richiedi } from "../../auth";
import { ah } from "../../util";

const L = schema.logAttivita;
const GIORNO = /^\d{4}-\d{2}-\d{2}$/;

export function rotteCronologia(app: Express) {
  app.get("/api/cronologia", richiedi("cronologia"), ah(async (req, res) => {
    const q = req.query as Record<string, any>;
    const pagina = Math.max(1, Number(q.pagina) || 1);
    const perPagina = Math.min(200, Math.max(1, Number(q.perPagina) || 50));
    const cond: SQL[] = [isNull(L.eliminatoIl)];
    if (q.utenteId === "sistema") cond.push(isNull(L.utenteId));
    else if (Number(q.utenteId)) cond.push(eq(L.utenteId, Number(q.utenteId)));
    if (typeof q.entita === "string" && q.entita) cond.push(eq(L.entita, q.entita));
    if (typeof q.azione === "string" && q.azione) cond.push(eq(L.azione, q.azione));
    if (typeof q.dal === "string" && GIORNO.test(q.dal)) cond.push(sql`${L.creatoIl} >= (${q.dal}::date)::timestamp at time zone 'Europe/Rome'`);
    if (typeof q.al === "string" && GIORNO.test(q.al)) cond.push(sql`${L.creatoIl} < (${q.al}::date + 1)::timestamp at time zone 'Europe/Rome'`);
    const testo = typeof q.q === "string" ? q.q.trim() : "";
    if (testo) for (const p of testo.split(/\s+/).slice(0, 5)) cond.push(ilike(L.descrizione, `%${p}%`));
    const where = and(...cond);
    const [{ totale }] = await db.select({ totale: sql<number>`count(*)::int` }).from(L).where(where);
    const righe = await db.select({
      id: L.id, creatoIl: L.creatoIl, utenteId: L.utenteId, utenteNome: L.utenteNome,
      azione: L.azione, entita: L.entita, idEntita: L.idEntita, descrizione: L.descrizione,
    }).from(L).where(where).orderBy(desc(L.creatoIl), desc(L.id)).limit(perPagina).offset((pagina - 1) * perPagina);

    // valori disponibili per i filtri (solo alla prima pagina, per non ripetere il lavoro)
    let opzioni: Record<string, unknown> | undefined;
    if (pagina === 1) {
      const utenti = await db.select({ id: schema.utenti.id, nome: schema.utenti.nome }).from(schema.utenti).orderBy(schema.utenti.nome);
      const entita = await db.selectDistinct({ v: L.entita }).from(L).orderBy(L.entita);
      const azioni = await db.selectDistinct({ v: L.azione }).from(L).orderBy(L.azione);
      opzioni = { utenti, entita: entita.map((e) => e.v), azioni: azioni.map((a) => a.v) };
    }
    res.json({ righe, totale, pagina, perPagina, opzioni });
  }));
}
