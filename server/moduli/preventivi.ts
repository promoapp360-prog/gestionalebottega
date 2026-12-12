// Rotte specifiche del modulo "preventivi": lavagna ed elenco, editor (albero completo),
// stato, definitivo e revisioni, duplicazione, PDF per il cliente, email, Excel interno.
import type { Express, Request } from "express";
import { and, asc, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../db";
import { richiedi } from "../auth";
import { ah, idParam, nonTrovato, registra, richiestaErrata } from "../util";
import { puo } from "../../shared/permessi";
import { STATI_PREVENTIVO, etichetta } from "../../shared/costanti";
import { nomeCliente } from "../../shared/formati";
import { inviaEmail } from "../email";
import { listaIndirizzi, schemaInvio } from "../routes/email";
import { inviaPdf } from "../pdf/base";
import { pdfPreventivo } from "../pdf/preventivo";
import {
  ambitoPreventivi, caricaCompleto, configEditor, preventivoVisibile, ripulisciPerRuolo, totaliDi,
  type Preventivo, type PreventivoCompleto,
} from "./preventivi/dati";
import { creaVuoto, duplica, rendiDefinitivo, salvaCompleto, schemaCompleto } from "./preventivi/salva";
import { excelPreventivo } from "./preventivi/excel";

const STATI = STATI_PREVENTIVO.map((s) => s.valore) as [string, ...string[]];
const P = schema.preventivi;
const C = schema.clienti;

/** Righe di lavagna/elenco con i dati del cliente e il totale. */
async function righeElenco(req: Request, opz: { q?: string; stato?: string; pagina?: number; perPagina?: number; limite?: number }) {
  const cond: SQL[] = [isNull(P.eliminatoIl)];
  const amb = ambitoPreventivi(req);
  if (amb) cond.push(amb);
  if (opz.stato && STATI.includes(opz.stato)) cond.push(eq(P.stato, opz.stato));
  const q = (opz.q ?? "").trim();
  if (q) {
    for (const parola of q.split(/\s+/).slice(0, 5)) {
      const like = `%${parola}%`;
      const telefono = parola.replace(/[\s.\-/]/g, "");
      cond.push(or(
        ilike(P.numero, like), ilike(P.oggetto, like), ilike(P.indirizzoCantiere, like),
        ilike(C.nome, like), ilike(C.cognome, like), ilike(C.ragioneSociale, like), ilike(C.email, like),
        ilike(C.cellulare, like),
        telefono.length >= 3 ? sql`regexp_replace(coalesce(${C.cellulare}, ''), '[^0-9+]', '', 'g') ilike ${`%${telefono}%`}` : sql`false`,
      )!);
    }
  }
  const where = and(...cond);
  const base = db.select({ p: P, c: { id: C.id, tipo: C.tipo, nome: C.nome, cognome: C.cognome, ragioneSociale: C.ragioneSociale, cellulare: C.cellulare, email: C.email } })
    .from(P).innerJoin(C, eq(C.id, P.clienteId)).where(where);
  let totale = 0;
  let righe;
  if (opz.pagina) {
    const perPagina = Math.min(100, Math.max(1, opz.perPagina || 25));
    [{ totale }] = await db.select({ totale: sql<number>`count(*)::int` }).from(P).innerJoin(C, eq(C.id, P.clienteId)).where(where);
    righe = await base.orderBy(sql`${P.data} desc nulls last`, desc(P.id)).limit(perPagina).offset((opz.pagina - 1) * perPagina);
  } else {
    righe = await base.orderBy(asc(P.ordine), desc(P.modificatoIl)).limit(opz.limite ?? 1000);
  }
  const totali = await totaliDi(righe.map((r) => r.p));
  return {
    totale,
    righe: righe.map(({ p, c }) => ({
      id: p.id, numero: p.numero, oggetto: p.oggetto, stato: p.stato, ordine: p.ordine, data: p.data,
      revisione: p.revisione, definitivo: p.definitivo, cantiereId: p.cantiereId, praticaId: p.praticaId, modificatoIl: p.modificatoIl,
      clienteId: c.id, cliente: nomeCliente(c), telefono: c.cellulare, email: c.email,
      imponibile: totali[p.id]?.imponibileScontato ?? 0, totale: totali[p.id]?.totale ?? 0,
    })),
  };
}

/** Albero completo pronto per l'editor, ripulito secondo il ruolo. */
async function rispostaCompleta(req: Request, p: Preventivo) {
  const ruolo = req.utente!.ruolo;
  const completo = ripulisciPerRuolo(await caricaCompleto(p), ruolo);
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.preventivoVersioni)
    .where(and(eq(schema.preventivoVersioni.preventivoId, p.id), isNull(schema.preventivoVersioni.eliminatoIl)));
  let pratica: { id: number; titolo: string | null } | null = null;
  if (p.praticaId) {
    const [pr] = await db.select({ id: schema.pratiche.id, titolo: schema.pratiche.titolo }).from(schema.pratiche).where(eq(schema.pratiche.id, p.praticaId));
    pratica = pr ?? null;
  }
  return {
    ...completo,
    pratica,
    versioni: n,
    config: await configEditor(),
    permessi: { scrivi: puo(ruolo, "preventiviScrivi"), interni: puo(ruolo, "prezziInterni"), margini: puo(ruolo, "margini") },
  };
}

async function versione(p: Preventivo, vid: number): Promise<PreventivoCompleto> {
  const [v] = await db.select().from(schema.preventivoVersioni)
    .where(and(eq(schema.preventivoVersioni.id, vid), eq(schema.preventivoVersioni.preventivoId, p.id), isNull(schema.preventivoVersioni.eliminatoIl)));
  if (!v) throw nonTrovato("Revisione");
  return v.dati as PreventivoCompleto;
}

/** Albero (corrente o di una revisione salvata) con tutti i dati: per PDF ed Excel. */
async function alberoPer(req: Request, p: Preventivo): Promise<PreventivoCompleto> {
  const vid = Number(req.query.versione);
  return Number.isInteger(vid) && vid > 0 ? versione(p, vid) : caricaCompleto(p);
}

const nomeFile = (c: PreventivoCompleto) => `Preventivo ${c.preventivo.numero}${(c.preventivo.revisione ?? 1) > 1 ? ` rev ${c.preventivo.revisione}` : ""}`;

export function rotte(app: Express) {
  // ---------- lavagna ed elenco ----------
  app.get("/api/preventivi/lavagna", richiedi("preventiviLeggi"), ah(async (req, res) => {
    const { righe } = await righeElenco(req, { q: String(req.query.q ?? "") });
    res.json({ righe });
  }));

  app.get("/api/preventivi", richiedi("preventiviLeggi"), ah(async (req, res) => {
    const pagina = Math.max(1, Number(req.query.pagina) || 1);
    const perPagina = Math.min(100, Math.max(1, Number(req.query.perPagina) || 25));
    const r = await righeElenco(req, { q: String(req.query.q ?? ""), stato: String(req.query.stato ?? ""), pagina, perPagina });
    res.json({ righe: r.righe, totale: r.totale, pagina, perPagina, relazioni: {} });
  }));

  // nuovo preventivo vuoto
  app.post("/api/preventivi", richiedi("preventiviScrivi"), ah(async (req, res) => {
    const d = z.object({ clienteId: z.number().int().positive("Scegli il cliente"), oggetto: z.string().max(1000).optional() }).parse(req.body);
    const id = await creaVuoto(d.clienteId, d.oggetto?.trim() || null, req.utente!.id);
    await registra(req, "crea", "preventivi", id, "Nuovo preventivo vuoto");
    res.status(201).json({ id });
  }));

  // ---------- singolo preventivo ----------
  app.get("/api/preventivi/:id(\\d+)", richiedi("preventiviLeggi"), ah(async (req, res) => {
    const p = await preventivoVisibile(req, idParam(req));
    const c = ripulisciPerRuolo(await caricaCompleto(p), req.utente!.ruolo);
    res.json({ ...c.preventivo, cliente: c.cliente, riepilogo: c.riepilogo });
  }));

  app.get("/api/preventivi/:id(\\d+)/completo", richiedi("preventiviLeggi"), ah(async (req, res) => {
    const p = await preventivoVisibile(req, idParam(req));
    res.json(await rispostaCompleta(req, p));
  }));

  app.put("/api/preventivi/:id(\\d+)/completo", richiedi("preventiviScrivi"), ah(async (req, res) => {
    const p = await preventivoVisibile(req, idParam(req));
    const d = schemaCompleto.parse(req.body);
    const { nuovaRevisione } = await salvaCompleto(p, d, req.utente!.id);
    await registra(req, "modifica", "preventivi", p.id, nuovaRevisione ? `Preventivo ${p.numero}: aperta la revisione ${p.revisione + 1}` : `Preventivo ${p.numero} salvato`);
    const [agg] = await db.select().from(P).where(eq(P.id, p.id));
    res.json({ ...(await rispostaCompleta(req, agg)), nuovaRevisione });
  }));

  app.delete("/api/preventivi/:id(\\d+)", richiedi("preventiviScrivi"), ah(async (req, res) => {
    const p = await preventivoVisibile(req, idParam(req));
    await db.update(P).set({ eliminatoIl: new Date() }).where(eq(P.id, p.id));
    await registra(req, "elimina", "preventivi", p.id, `Preventivo ${p.numero} spostato nel cestino`);
    res.json({ ok: true });
  }));

  // stato (lavagna, accettato/rifiutato) ed eventuale nuovo ordine della colonna
  app.post("/api/preventivi/:id(\\d+)/stato", richiedi("preventiviScrivi"), ah(async (req, res) => {
    const p = await preventivoVisibile(req, idParam(req));
    const d = z.object({ stato: z.enum(STATI), ordine: z.array(z.number().int()).max(2000).optional() }).parse(req.body);
    await db.transaction(async (tx) => {
      await tx.update(P).set({ stato: d.stato, modificatoIl: new Date() }).where(eq(P.id, p.id));
      if (d.ordine?.length) {
        const ids = d.ordine.filter((x, i, a) => a.indexOf(x) === i);
        for (const [i, x] of ids.entries()) await tx.update(P).set({ ordine: i }).where(and(eq(P.id, x), isNull(P.eliminatoIl)));
      }
    });
    if (d.stato !== p.stato) await registra(req, "stato", "preventivi", p.id, `Preventivo ${p.numero}: ${etichetta(STATI_PREVENTIVO, p.stato)} → ${etichetta(STATI_PREVENTIVO, d.stato)}`);
    res.json({ ok: true });
  }));

  app.post("/api/preventivi/:id(\\d+)/definitivo", richiedi("preventiviScrivi"), ah(async (req, res) => {
    const p = await preventivoVisibile(req, idParam(req));
    await rendiDefinitivo(p, req.utente!.id);
    await registra(req, "definitivo", "preventivi", p.id, `Preventivo ${p.numero}: revisione ${p.revisione} salvata come definitiva`);
    const [agg] = await db.select().from(P).where(eq(P.id, p.id));
    res.json(await rispostaCompleta(req, agg));
  }));

  app.post("/api/preventivi/:id(\\d+)/duplica", richiedi("preventiviScrivi"), ah(async (req, res) => {
    const p = await preventivoVisibile(req, idParam(req));
    const nuovo = await duplica(p, req.utente!.id);
    await registra(req, "crea", "preventivi", nuovo.id, `Preventivo ${nuovo.numero} duplicato da ${p.numero}`);
    res.status(201).json(nuovo);
  }));

  // ---------- revisioni ----------
  app.get("/api/preventivi/:id(\\d+)/versioni", richiedi("preventiviLeggi"), ah(async (req, res) => {
    const p = await preventivoVisibile(req, idParam(req));
    const righe = await db.select({ id: schema.preventivoVersioni.id, revisione: schema.preventivoVersioni.revisione, creatoIl: schema.preventivoVersioni.creatoIl, creatoDa: schema.preventivoVersioni.creatoDa, dati: schema.preventivoVersioni.dati })
      .from(schema.preventivoVersioni)
      .where(and(eq(schema.preventivoVersioni.preventivoId, p.id), isNull(schema.preventivoVersioni.eliminatoIl)))
      .orderBy(desc(schema.preventivoVersioni.revisione), desc(schema.preventivoVersioni.id));
    const idsUtenti = [...new Set(righe.map((r) => r.creatoDa).filter((x): x is number => !!x))];
    const utenti = idsUtenti.length ? await db.select({ id: schema.utenti.id, nome: schema.utenti.nome }).from(schema.utenti).where(inArray(schema.utenti.id, idsUtenti)) : [];
    res.json(righe.map((r) => {
      const dati = r.dati as PreventivoCompleto;
      return { id: r.id, revisione: r.revisione, creatoIl: r.creatoIl, autore: utenti.find((u) => u.id === r.creatoDa)?.nome ?? null, totale: dati?.riepilogo?.totale ?? 0 };
    }));
  }));

  app.get("/api/preventivi/:id(\\d+)/versioni/:vid(\\d+)", richiedi("preventiviLeggi"), ah(async (req, res) => {
    const p = await preventivoVisibile(req, idParam(req));
    res.json(ripulisciPerRuolo(await versione(p, idParam(req, "vid")), req.utente!.ruolo));
  }));

  // ---------- documenti ----------
  app.get("/api/preventivi/:id(\\d+)/pdf", richiedi("preventiviLeggi"), ah(async (req, res) => {
    const p = await preventivoVisibile(req, idParam(req));
    const c = await alberoPer(req, p);
    inviaPdf(res, await pdfPreventivo(c), nomeFile(c), req.query.scarica === "1");
  }));

  app.get("/api/preventivi/:id(\\d+)/excel", richiedi("prezziInterni"), ah(async (req, res) => {
    const p = await preventivoVisibile(req, idParam(req));
    const c = await alberoPer(req, p);
    const buf = await excelPreventivo(c, { margini: puo(req.utente!.ruolo, "margini") });
    await registra(req, "esporta", "preventivi", p.id, `Preventivo ${p.numero} esportato in Excel`);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${nomeFile(c).replace(/[^\w\- ]+/g, "_")} (interno).xlsx"`);
    res.setHeader("Cache-Control", "no-store");
    res.send(buf);
  }));

  app.post("/api/preventivi/:id(\\d+)/email", richiedi("preventiviLeggi"), ah(async (req, res) => {
    const p = await preventivoVisibile(req, idParam(req));
    const d = schemaInvio.parse(req.body);
    const a = listaIndirizzi(d.a);
    if (!a.length) throw richiestaErrata("Indica almeno un destinatario.");
    const c = await caricaCompleto(p);
    const pdf = await pdfPreventivo(c);
    await inviaEmail({ a, cc: listaIndirizzi(d.cc), oggetto: d.oggetto, testo: d.testo, allegati: [{ nome: `${nomeFile(c)}.pdf`, dati: pdf, tipo: "application/pdf" }] });
    await registra(req, "email", "preventivi", p.id, `Preventivo ${p.numero} inviato a ${d.a}`);
    res.json({ ok: true });
  }));
}
