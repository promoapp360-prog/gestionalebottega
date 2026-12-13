// Pratiche: elenco per stato, nuova pratica (anche con cliente creato al volo), scheda, cambio stato, cestino.
import type { Express, Request } from "express";
import { and, asc, desc, eq, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../../db";
import { richiedi } from "../../auth";
import { ah, idParam, registra, richiestaErrata, vietato } from "../../util";
import { inviaEsportazione } from "../../crud";
import { STATI_PRATICA, etichetta } from "../../../shared/costanti";
import { nomeCliente, indirizzo } from "../../../shared/formati";
import { puo } from "../../../shared/permessi";
import { clienteVisibile, condizionePratiche, praticaVisibile, eCommerciale } from "./ambito";
import { salvaCliente, validaCliente } from "./clienti";

const P = schema.pratiche;
const C = schema.clienti;
const U = schema.utenti;
const PID = sql.raw(`"pratiche"."id"`);

export const RUOLI_COMMERCIALE = ["commerciale", "titolare", "amministratore"];
const STATI = STATI_PRATICA.map((s) => s.valore) as [string, ...string[]];

const testo = (max = 5000) => z.preprocess((v) => (v === undefined || v === "" ? null : v), z.string().max(max).nullable());
const sPratica = z.object({
  titolo: testo(200).optional(),
  descrizione: testo(20000).optional(),
  videoLink: testo(1000).optional(),
  commercialeId: z.coerce.number().int().positive().optional(),
  clienteId: z.coerce.number().int().positive().optional(),
  stato: z.enum(STATI).optional(),
});

export async function controllaCommerciale(req: Request, id: number) {
  if (eCommerciale(req) && id !== req.utente!.id) throw richiestaErrata("Come commerciale puoi assegnare la pratica solo a te stesso.");
  const [u] = await db.select().from(U).where(and(eq(U.id, id), eq(U.attivo, true), isNull(U.eliminatoIl)));
  if (!u || !RUOLI_COMMERCIALE.includes(u.ruolo)) throw richiestaErrata("Scegli un commerciale valido.");
}

function condizioneRicerca(q: string): SQL[] {
  const out: SQL[] = [];
  for (const parola of q.trim().split(/\s+/).filter(Boolean).slice(0, 5)) {
    const p = `%${parola}%`;
    out.push(or(
      sql`${P.titolo} ilike ${p}`, sql`${P.descrizione} ilike ${p}`, sql`${P.id}::text = ${parola}`,
      sql`${C.nome} ilike ${p}`, sql`${C.cognome} ilike ${p}`, sql`${C.ragioneSociale} ilike ${p}`,
      sql`${C.cellulare} ilike ${p}`, sql`${C.email} ilike ${p}`, sql`${C.via} ilike ${p}`, sql`${C.citta} ilike ${p}`,
    )!);
  }
  return out;
}

async function elencoPratiche(req: Request, limite: number) {
  const query = req.query as Record<string, string | undefined>;
  const cond: (SQL | undefined)[] = [isNull(P.eliminatoIl), condizionePratiche(req), ...condizioneRicerca(String(query.q ?? ""))];
  if (query.clienteId) cond.push(eq(P.clienteId, Number(query.clienteId)));
  if (query.commercialeId) cond.push(eq(P.commercialeId, Number(query.commercialeId)));
  const base = and(...cond);
  const conStato = query.stato ? and(base, eq(P.stato, String(query.stato))) : base;
  const righe = await db
    .select({
      id: P.id, titolo: P.titolo, descrizione: P.descrizione, stato: P.stato, ordine: P.ordine, creatoIl: P.creatoIl, modificatoIl: P.modificatoIl,
      clienteId: P.clienteId, commercialeId: P.commercialeId, videoLink: P.videoLink,
      cliente: { tipo: C.tipo, nome: C.nome, cognome: C.cognome, ragioneSociale: C.ragioneSociale, cellulare: C.cellulare, email: C.email, via: C.via, civico: C.civico, cap: C.cap, citta: C.citta },
      commerciale: U.nome,
      sopralluogoConfermato: sql<boolean | null>`(select s.confermato from sopralluoghi s where s.pratica_id = ${PID} and s.eliminato_il is null limit 1)`,
      preventivoId: sql<number | null>`(select v.id from preventivi v where v.pratica_id = ${PID} and v.eliminato_il is null order by v.id limit 1)`,
      preventivoNumero: sql<string | null>`(select v.numero from preventivi v where v.pratica_id = ${PID} and v.eliminato_il is null order by v.id limit 1)`,
      nFile: sql<number>`(select count(*)::int from allegati a where a.tipo_entita = 'pratiche' and a.id_entita = ${PID} and a.eliminato_il is null)`,
    })
    .from(P)
    .innerJoin(C, eq(C.id, P.clienteId))
    .leftJoin(U, eq(U.id, P.commercialeId))
    .where(conStato)
    .orderBy(asc(P.ordine), desc(P.id))
    .limit(limite);
  const conteggi = await db.select({ stato: P.stato, n: sql<number>`count(*)::int` }).from(P).innerJoin(C, eq(C.id, P.clienteId)).where(base).groupBy(P.stato);
  return {
    righe: righe.map((r) => ({ ...r, nomeCliente: nomeCliente(r.cliente) || `Cliente ${r.clienteId}`, indirizzo: indirizzo(r.cliente) })),
    conteggi: Object.fromEntries(conteggi.map((c) => [c.stato, c.n])) as Record<string, number>,
  };
}

export function rottePratiche(app: Express) {
  app.get("/api/pratiche", richiedi("pratiche"), ah(async (req, res) => {
    const r = await elencoPratiche(req, Math.min(1000, Math.max(1, Number(req.query.perPagina) || 500)));
    res.json({ ...r, totale: r.righe.length });
  }));

  app.get("/api/pratiche/esporta", richiedi("pratiche"), ah(async (req, res) => {
    const r = await elencoPratiche(req, 10000);
    await registra(req, "esporta", "pratiche", null, "Esportazione pratiche");
    await inviaEsportazione(res, "pratiche", [
      { titolo: "N.", valore: (x) => x.id, larghezza: 8 },
      { titolo: "Cliente", valore: (x) => x.nomeCliente, larghezza: 28 },
      { titolo: "Telefono", valore: (x) => x.cliente.cellulare },
      { titolo: "Indirizzo", valore: (x) => x.indirizzo, larghezza: 30 },
      { titolo: "Titolo", valore: (x) => x.titolo, larghezza: 28 },
      { titolo: "Descrizione", valore: (x) => x.descrizione, larghezza: 40 },
      { titolo: "Stato", valore: (x) => etichetta(STATI_PRATICA, x.stato), larghezza: 26 },
      { titolo: "Commerciale", valore: (x) => x.commerciale, larghezza: 20 },
      { titolo: "Preventivo", valore: (x) => x.preventivoNumero },
      { titolo: "Creata il", valore: (x) => new Date(x.creatoIl).toISOString().slice(0, 10), tipo: "data" },
    ], r.righe, String(req.query.formato || "xlsx"));
  }));

  // riordino e cambio colonna dalla lavagna
  app.post("/api/pratiche/riordina", richiedi("pratiche"), ah(async (req, res) => {
    const { ids, stato } = z.object({ ids: z.array(z.number().int()).max(1000), stato: z.enum(STATI).optional() }).parse(req.body);
    if (!ids.length) return res.json({ ok: true });
    const visibili = await db.select({ id: P.id, stato: P.stato }).from(P).where(and(inArray(P.id, ids), isNull(P.eliminatoIl), condizionePratiche(req)));
    const ok = new Map(visibili.map((v) => [v.id, v.stato]));
    await db.transaction(async (tx) => {
      for (let i = 0; i < ids.length; i++) {
        if (!ok.has(ids[i])) continue;
        await tx.update(P).set(stato ? { ordine: i, stato, modificatoIl: new Date() } : { ordine: i }).where(eq(P.id, ids[i]));
      }
    });
    if (stato) {
      for (const id of ids) {
        if (ok.has(id) && ok.get(id) !== stato) await registra(req, "modifica", "pratiche", id, `Pratica ${id}: stato "${etichetta(STATI_PRATICA, stato)}"`);
      }
    }
    res.json({ ok: true });
  }));

  app.get("/api/pratiche/:id", richiedi("pratiche"), ah(async (req, res) => {
    const id = idParam(req);
    const p = await praticaVisibile(req, id);
    const [cliente] = await db.select().from(C).where(eq(C.id, p.clienteId));
    const [comm] = await db.select({ id: U.id, nome: U.nome, ruolo: U.ruolo, telefono: U.telefono }).from(U).where(eq(U.id, p.commercialeId));
    const [sop] = await db.select().from(schema.sopralluoghi).where(and(eq(schema.sopralluoghi.praticaId, id), isNull(schema.sopralluoghi.eliminatoIl)));
    let riepilogoSop = null;
    if (sop) {
      const r = await db.execute(sql`select
        (select count(*)::int from sopralluogo_stanze where sopralluogo_id = ${sop.id} and eliminato_il is null) as stanze,
        (select count(*)::int from sopralluogo_infissi where sopralluogo_id = ${sop.id} and eliminato_il is null) as infissi,
        (select count(*)::int from sopralluogo_lavorazioni where sopralluogo_id = ${sop.id} and eliminato_il is null) as lavorazioni`);
      const n = r.rows[0] as { stanze: number; infissi: number; lavorazioni: number };
      riepilogoSop = { id: sop.id, tipoLavoro: sop.tipoLavoro, data: sop.data, confermato: sop.confermato, confermatoIl: sop.confermatoIl, modificatoIl: sop.modificatoIl, ...n };
    }
    const preventivi = puo(req.utente!.ruolo, "preventiviLeggi")
      ? await db.select({ id: schema.preventivi.id, numero: schema.preventivi.numero, stato: schema.preventivi.stato, data: schema.preventivi.data, oggetto: schema.preventivi.oggetto })
        .from(schema.preventivi).where(and(eq(schema.preventivi.praticaId, id), isNull(schema.preventivi.eliminatoIl))).orderBy(asc(schema.preventivi.id))
      : [];
    const cantieri = await db.select({ id: schema.cantieri.id, nome: schema.cantieri.nome, stato: schema.cantieri.stato })
      .from(schema.cantieri).where(and(eq(schema.cantieri.praticaId, id), isNull(schema.cantieri.eliminatoIl)));
    res.json({ ...p, cliente, commerciale: comm ?? null, sopralluogo: riepilogoSop, preventivi, cantieri });
  }));

  // nuova pratica: cliente esistente (clienteId) oppure creato al volo (cliente: {...campi, contatti})
  app.post("/api/pratiche", richiedi("pratiche"), ah(async (req, res) => {
    const corpo = z.object({ cliente: z.record(z.string(), z.unknown()).optional().nullable() }).passthrough().parse(req.body);
    const d = sPratica.parse(corpo);
    if (!d.commercialeId) throw richiestaErrata("Il commerciale assegnato è obbligatorio.");
    await controllaCommerciale(req, d.commercialeId);
    let nuovoCliente: ReturnType<typeof validaCliente> | null = null;
    if (corpo.cliente) {
      if (!puo(req.utente!.ruolo, "clienti")) throw vietato();
      nuovoCliente = validaCliente(corpo.cliente);
    } else {
      if (!d.clienteId) throw richiestaErrata("Scegli il cliente o creane uno nuovo.");
      await clienteVisibile(req, d.clienteId);
    }
    const { pratica, cliente } = await db.transaction(async (tx) => {
      let clienteId = d.clienteId!;
      let cliente = null;
      if (nuovoCliente) {
        cliente = await salvaCliente(tx, req, nuovoCliente.dati, nuovoCliente.contatti ?? []);
        clienteId = cliente.id;
      }
      const [pratica] = await tx.insert(P).values({
        clienteId, commercialeId: d.commercialeId!, titolo: d.titolo ?? null, descrizione: d.descrizione ?? null,
        videoLink: d.videoLink ?? null, stato: d.stato ?? "bozza", creatoDa: req.utente!.id,
      }).returning();
      return { pratica, cliente };
    });
    if (cliente) await registra(req, "crea", "clienti", cliente.id, `Cliente: ${nomeCliente(cliente)} (da nuova pratica)`);
    await registra(req, "crea", "pratiche", pratica.id, `Pratica ${pratica.id}${pratica.titolo ? `: ${pratica.titolo}` : ""}`);
    res.status(201).json(pratica);
  }));

  app.patch("/api/pratiche/:id", richiedi("pratiche"), ah(async (req, res) => {
    const id = idParam(req);
    const prima = await praticaVisibile(req, id);
    const d = sPratica.parse(req.body);
    if (d.commercialeId && d.commercialeId !== prima.commercialeId) await controllaCommerciale(req, d.commercialeId);
    if (d.clienteId && d.clienteId !== prima.clienteId) await clienteVisibile(req, d.clienteId);
    const set: Record<string, any> = { modificatoIl: new Date() };
    for (const [k, v] of Object.entries(d)) if (v !== undefined) set[k] = v;
    const [r] = await db.update(P).set(set).where(eq(P.id, id)).returning();
    const cosa = d.stato && d.stato !== prima.stato ? `stato "${etichetta(STATI_PRATICA, d.stato)}"` : "modifica";
    await registra(req, "modifica", "pratiche", id, `Pratica ${id}: ${cosa}`);
    res.json(r);
  }));

  app.delete("/api/pratiche/:id", richiedi("pratiche"), ah(async (req, res) => {
    const id = idParam(req);
    const p = await praticaVisibile(req, id);
    await db.update(P).set({ eliminatoIl: new Date() }).where(eq(P.id, id));
    await registra(req, "elimina", "pratiche", id, `Pratica ${id}${p.titolo ? `: ${p.titolo}` : ""}`);
    res.json({ ok: true });
  }));
}
