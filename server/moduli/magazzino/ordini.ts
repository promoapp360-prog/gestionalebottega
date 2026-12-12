// Ordini ai fornitori: elenco, scheda, righe, numerazione, PDF, invio email, costo nel cantiere.
import type { Express, Request } from "express";
import { and, asc, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../../db";
import { richiedi } from "../../auth";
import { ah, idParam, nonTrovato, registra, richiestaErrata } from "../../util";
import { formattaNumero, oggiRoma } from "../../../shared/calcoli";
import { STATI_ORDINE, STATI_MAGAZZINO } from "../../../shared/costanti";
import { leggiConfigPreventivi } from "../../routes/impostazioni";
import { inviaEmail } from "../../email";
import { allegatiComeFile, listaIndirizzi, schemaInvio } from "../../routes/email";
import { inviaPdf } from "../../pdf/base";
import { pdfOrdine } from "../../pdf/ordini";
import {
  type Conn, dataOpz, idOpz, indirizzoProposto, nomiCollegati, numero, sincronizzaCosto, testo, totaliRighe,
} from "./comuni";

const STATI = STATI_ORDINE.map((s) => s.valore) as [string, ...string[]];

export const schemaRiga = z.object({
  articoloId: idOpz.optional(),
  codice: testo(200).optional(),
  descrizione: z.string().trim().min(1, "Scrivi la descrizione dell'articolo").max(2000),
  um: testo(30).optional(),
  quantita: numero.optional(),
  prezzoAcquisto: numero.optional(),
  prezzoCliente: numero.optional(),
});
const schemaTestata = z.object({
  clienteId: idOpz.optional(),
  cantiereId: idOpz.optional(),
  fornitoreId: idOpz.optional(),
  dataOrdine: dataOpz.optional(),
  consegnaPrevista: dataOpz.optional(),
  indirizzoConsegna: testo(500).optional(),
  stato: z.enum(STATI).optional(),
  note: testo(5000).optional(),
});

/** Prossimo numero d'ordine (prefisso dalle impostazioni dei preventivi). Va chiamato dentro una transazione. */
export async function prossimoNumeroOrdine(c: Conn): Promise<string> {
  await c.execute(sql`select pg_advisory_xact_lock(hashtext('numerazione_ordini'))`);
  const cfg = await leggiConfigPreventivi();
  const anno = Number(oggiRoma().slice(0, 4));
  const conf = { prefisso: cfg.prefissoOrdini || "ORD-", cifre: cfg.cifre, conAnno: cfg.conAnno };
  const base = conf.conAnno ? `${conf.prefisso}${anno}-` : conf.prefisso;
  const righe = await c.select({ numero: schema.ordini.numero }).from(schema.ordini).where(ilike(schema.ordini.numero, `${base.replace(/[%_\\]/g, "\\$&")}%`));
  let max = 0;
  for (const r of righe) {
    const resto = (r.numero ?? "").slice(base.length);
    if (/^\d+$/.test(resto)) max = Math.max(max, Number(resto));
  }
  return formattaNumero(max + 1, conf, anno);
}

async function ordineVivo(c: Conn, id: number) {
  const [o] = await c.select().from(schema.ordini).where(and(eq(schema.ordini.id, id), isNull(schema.ordini.eliminatoIl)));
  if (!o) throw nonTrovato("Ordine");
  return o;
}

/** Crea un ordine con le sue righe (usato anche da "Trasforma in ordine"). */
export async function creaOrdine(
  c: Conn,
  req: Request,
  testata: z.infer<typeof schemaTestata> & { selezioneId?: number | null },
  righe: z.infer<typeof schemaRiga>[],
) {
  const num = await prossimoNumeroOrdine(c);
  const indirizzo = testata.indirizzoConsegna ?? (await indirizzoProposto(testata.clienteId, testata.cantiereId));
  const [o] = await c.insert(schema.ordini).values({
    ...testata,
    numero: num,
    dataOrdine: testata.dataOrdine ?? oggiRoma(),
    indirizzoConsegna: indirizzo,
    stato: testata.stato ?? "bozza",
    creatoDa: req.utente!.id,
  }).returning();
  if (righe.length) {
    await c.insert(schema.ordineRighe).values(righe.map((r, i) => ({
      ordineId: o.id, articoloId: r.articoloId ?? null, codice: r.codice ?? null, descrizione: r.descrizione, um: r.um ?? null,
      quantita: r.quantita ?? 1, prezzoAcquisto: r.prezzoAcquisto ?? 0, prezzoCliente: r.prezzoCliente ?? 0, ordine: i, creatoDa: req.utente!.id,
    })));
  }
  await sincronizzaCosto(c, o.id, req.utente!.id);
  return o;
}

// ---------- righe: operazioni condivise tra le rotte dell'ordine e quelle generiche /api/ordine_righe ----------
async function aggiungiRiga(req: Request, ordineId: number, dati: z.infer<typeof schemaRiga>) {
  return db.transaction(async (tx) => {
    await ordineVivo(tx, ordineId);
    const [{ m }] = await tx.select({ m: sql<number>`coalesce(max(${schema.ordineRighe.ordine}), -1)::int` }).from(schema.ordineRighe).where(eq(schema.ordineRighe.ordineId, ordineId));
    const [r] = await tx.insert(schema.ordineRighe).values({
      ordineId, articoloId: dati.articoloId ?? null, codice: dati.codice ?? null, descrizione: dati.descrizione, um: dati.um ?? null,
      quantita: dati.quantita ?? 1, prezzoAcquisto: dati.prezzoAcquisto ?? 0, prezzoCliente: dati.prezzoCliente ?? 0, ordine: m + 1, creatoDa: req.utente!.id,
    }).returning();
    await sincronizzaCosto(tx, ordineId, req.utente!.id);
    return r;
  });
}

const schemaModificaRiga = schemaRiga.partial().extend({ statoMagazzino: z.enum(STATI_MAGAZZINO.map((s) => s.valore) as [string, ...string[]]).optional() });

async function modificaRiga(req: Request, rigaId: number, dati: z.infer<typeof schemaModificaRiga>, ordineAtteso?: number) {
  return db.transaction(async (tx) => {
    const [prima] = await tx.select().from(schema.ordineRighe).where(and(eq(schema.ordineRighe.id, rigaId), isNull(schema.ordineRighe.eliminatoIl)));
    if (!prima || (ordineAtteso && prima.ordineId !== ordineAtteso)) throw nonTrovato("Riga");
    await ordineVivo(tx, prima.ordineId);
    const set: Record<string, any> = { modificatoIl: new Date() };
    for (const [k, v] of Object.entries(dati)) if (v !== undefined) set[k] = v;
    if (set.quantita === null) set.quantita = 1;
    if (set.prezzoAcquisto === null) set.prezzoAcquisto = 0;
    if (set.prezzoCliente === null) set.prezzoCliente = 0;
    const [r] = await tx.update(schema.ordineRighe).set(set).where(eq(schema.ordineRighe.id, rigaId)).returning();
    if (dati.statoMagazzino && dati.statoMagazzino !== prima.statoMagazzino) {
      await tx.insert(schema.movimentiMagazzino).values({ rigaId, da: prima.statoMagazzino, a: dati.statoMagazzino, creatoDa: req.utente!.id });
    }
    await sincronizzaCosto(tx, prima.ordineId, req.utente!.id);
    return r;
  });
}

async function eliminaRiga(req: Request, rigaId: number, ordineAtteso?: number) {
  return db.transaction(async (tx) => {
    const [prima] = await tx.select().from(schema.ordineRighe).where(and(eq(schema.ordineRighe.id, rigaId), isNull(schema.ordineRighe.eliminatoIl)));
    if (!prima || (ordineAtteso && prima.ordineId !== ordineAtteso)) throw nonTrovato("Riga");
    await tx.update(schema.ordineRighe).set({ eliminatoIl: new Date() }).where(eq(schema.ordineRighe.id, rigaId));
    await sincronizzaCosto(tx, prima.ordineId, req.utente!.id);
    return prima;
  });
}

async function righeDi(ordineIds: number[]) {
  if (!ordineIds.length) return [];
  return db.select().from(schema.ordineRighe)
    .where(and(inArray(schema.ordineRighe.ordineId, ordineIds), isNull(schema.ordineRighe.eliminatoIl)))
    .orderBy(asc(schema.ordineRighe.ordine), asc(schema.ordineRighe.id));
}

export function rotteOrdini(app: Express) {
  // ---------- elenco ----------
  app.get("/api/ordini", richiedi("ordini"), ah(async (req, res) => {
    const q = req.query as Record<string, string>;
    const cond: SQL[] = [isNull(schema.ordini.eliminatoIl)];
    for (const k of ["clienteId", "cantiereId", "fornitoreId", "selezioneId"] as const) {
      const v = Number(q[k] ?? q[`f_${k}`]);
      if (Number.isInteger(v) && v > 0) cond.push(eq(schema.ordini[k], v));
    }
    const stato = q.stato ?? q.f_stato;
    if (stato && STATI.includes(stato)) cond.push(eq(schema.ordini.stato, stato));
    const testoRicerca = (q.q ?? "").trim();
    for (const p of testoRicerca.split(/\s+/).filter(Boolean).slice(0, 5)) {
      const l = `%${p}%`;
      cond.push(or(
        ilike(schema.ordini.numero, l), ilike(schema.ordini.note, l), ilike(schema.ordini.indirizzoConsegna, l),
        sql`${schema.ordini.fornitoreId} in (select id from fornitori where azienda ilike ${l})`,
        sql`${schema.ordini.clienteId} in (select id from clienti where concat_ws(' ', nome, cognome, ragione_sociale) ilike ${l})`,
        sql`${schema.ordini.id} in (select ordine_id from ordine_righe where eliminato_il is null and (descrizione ilike ${l} or codice ilike ${l}))`,
      )!);
    }
    const pagina = Math.max(1, Number(q.pagina) || 1);
    const perPagina = Math.min(200, Math.max(1, Number(q.perPagina) || 50));
    const where = and(...cond);
    const [{ totale }] = await db.select({ totale: sql<number>`count(*)::int` }).from(schema.ordini).where(where);
    const righe = await db.select().from(schema.ordini).where(where)
      .orderBy(desc(schema.ordini.dataOrdine), desc(schema.ordini.id)).limit(perPagina).offset((pagina - 1) * perPagina);
    const tutte = await righeDi(righe.map((r) => r.id));
    const nomi = await nomiCollegati(righe);
    res.json({
      righe: righe.map((o) => {
        const mie = tutte.filter((r) => r.ordineId === o.id);
        const consegnate = mie.filter((r) => r.statoMagazzino === "consegnati").length;
        return {
          ...o, ...totaliRighe(mie), nRighe: mie.length, righeConsegnate: consegnate,
          cliente: o.clienteId ? nomi.clienti[o.clienteId] : null, cantiere: o.cantiereId ? nomi.cantieri[o.cantiereId] : null,
          fornitore: o.fornitoreId ? nomi.fornitori[o.fornitoreId] : null,
        };
      }),
      totale, pagina, perPagina, relazioni: {},
    });
  }));

  // ---------- scheda ----------
  app.get("/api/ordini/:id", richiedi("ordini"), ah(async (req, res) => {
    const o = await ordineVivo(db, idParam(req));
    const righe = await righeDi([o.id]);
    const nomi = await nomiCollegati([o]);
    const fornitore = o.fornitoreId ? (await db.select().from(schema.fornitori).where(eq(schema.fornitori.id, o.fornitoreId)))[0] ?? null : null;
    let selezione: { id: number; titolo: string } | null = null;
    if (o.selezioneId) {
      const [s] = await db.select({ id: schema.selezioniMateriali.id, titolo: schema.selezioniMateriali.titolo }).from(schema.selezioniMateriali)
        .where(and(eq(schema.selezioniMateriali.id, o.selezioneId), isNull(schema.selezioniMateriali.eliminatoIl)));
      selezione = s ?? null;
    }
    res.json({
      ...o, righe, totali: totaliRighe(righe), fornitore, selezione,
      cliente: o.clienteId ? nomi.clienti[o.clienteId] : null, cantiere: o.cantiereId ? nomi.cantieri[o.cantiereId] : null,
    });
  }));

  // indirizzo di consegna proposto per cliente/cantiere
  app.get("/api/ordini-indirizzo", richiedi("ordini"), ah(async (req, res) => {
    const cl = Number(req.query.clienteId) || null;
    const ca = Number(req.query.cantiereId) || null;
    res.json({ indirizzo: await indirizzoProposto(cl, ca) });
  }));

  app.post("/api/ordini", richiedi("ordini"), ah(async (req, res) => {
    const d = schemaTestata.extend({ righe: z.array(schemaRiga).max(500).optional() }).parse(req.body);
    const { righe = [], ...testata } = d;
    if (testata.cantiereId && !testata.clienteId) {
      const [c] = await db.select({ clienteId: schema.cantieri.clienteId }).from(schema.cantieri).where(eq(schema.cantieri.id, testata.cantiereId));
      testata.clienteId = c?.clienteId ?? null;
    }
    const o = await db.transaction((tx) => creaOrdine(tx, req, testata, righe));
    await registra(req, "crea", "ordini", o.id, `Ordine ${o.numero}`);
    res.status(201).json(o);
  }));

  app.patch("/api/ordini/:id", richiedi("ordini"), ah(async (req, res) => {
    const id = idParam(req);
    const d = schemaTestata.parse(req.body);
    const set: Record<string, any> = { modificatoIl: new Date() };
    for (const [k, v] of Object.entries(d)) if (v !== undefined) set[k] = v;
    const o = await db.transaction(async (tx) => {
      await ordineVivo(tx, id);
      const [r] = await tx.update(schema.ordini).set(set).where(eq(schema.ordini.id, id)).returning();
      await sincronizzaCosto(tx, id, req.utente!.id);
      return r;
    });
    await registra(req, "modifica", "ordini", id, `Ordine ${o.numero}`);
    res.json(o);
  }));

  app.delete("/api/ordini/:id", richiedi("ordini"), ah(async (req, res) => {
    const id = idParam(req);
    const o = await db.transaction(async (tx) => {
      const prima = await ordineVivo(tx, id);
      await tx.update(schema.ordini).set({ eliminatoIl: new Date() }).where(eq(schema.ordini.id, id));
      await sincronizzaCosto(tx, id, req.utente!.id);
      return prima;
    });
    await registra(req, "elimina", "ordini", id, `Ordine ${o.numero}`);
    res.json({ ok: true });
  }));

  // ripristino del costo nel cantiere quando l'ordine torna dal cestino (richiamabile dalla scheda)
  app.post("/api/ordini/:id/ricalcola", richiedi("ordini"), ah(async (req, res) => {
    const id = idParam(req);
    await ordineVivo(db, id);
    await sincronizzaCosto(db, id, req.utente!.id);
    res.json({ ok: true });
  }));

  // ---------- righe ----------
  app.post("/api/ordini/:id/righe", richiedi("ordini"), ah(async (req, res) => {
    const id = idParam(req);
    const r = await aggiungiRiga(req, id, schemaRiga.parse(req.body));
    await registra(req, "crea", "ordine_righe", r.id, `Riga d'ordine: ${r.descrizione}`);
    res.status(201).json(r);
  }));

  app.patch("/api/ordini/:id/righe/:riga", richiedi("ordini"), ah(async (req, res) => {
    const r = await modificaRiga(req, idParam(req, "riga"), schemaModificaRiga.parse(req.body), idParam(req));
    await registra(req, "modifica", "ordine_righe", r.id, `Riga d'ordine: ${r.descrizione}`);
    res.json(r);
  }));

  app.delete("/api/ordini/:id/righe/:riga", richiedi("ordini"), ah(async (req, res) => {
    const r = await eliminaRiga(req, idParam(req, "riga"), idParam(req));
    await registra(req, "elimina", "ordine_righe", r.id, `Riga d'ordine: ${r.descrizione}`);
    res.json({ ok: true });
  }));

  app.post("/api/ordini/:id/righe/riordina", richiedi("ordini"), ah(async (req, res) => {
    const id = idParam(req);
    const { ids } = z.object({ ids: z.array(z.number().int()).max(1000) }).parse(req.body);
    await db.transaction(async (tx) => {
      for (let i = 0; i < ids.length; i++) {
        await tx.update(schema.ordineRighe).set({ ordine: i }).where(and(eq(schema.ordineRighe.id, ids[i]), eq(schema.ordineRighe.ordineId, id)));
      }
    });
    res.json({ ok: true });
  }));

  // le rotte generiche delle righe passano dalle stesse regole (costo nel cantiere e storico del magazzino)
  app.post("/api/ordine_righe", richiedi("ordini"), ah(async (req, res) => {
    const { ordineId } = z.object({ ordineId: z.coerce.number().int().positive() }).passthrough().parse(req.body);
    const r = await aggiungiRiga(req, ordineId, schemaRiga.parse(req.body));
    await registra(req, "crea", "ordine_righe", r.id, `Riga d'ordine: ${r.descrizione}`);
    res.status(201).json(r);
  }));
  app.patch("/api/ordine_righe/:id", richiedi("ordini"), ah(async (req, res) => {
    const r = await modificaRiga(req, idParam(req), schemaModificaRiga.parse(req.body));
    await registra(req, "modifica", "ordine_righe", r.id, `Riga d'ordine: ${r.descrizione}`);
    res.json(r);
  }));
  app.delete("/api/ordine_righe/:id", richiedi("ordini"), ah(async (req, res) => {
    const r = await eliminaRiga(req, idParam(req));
    await registra(req, "elimina", "ordine_righe", r.id, `Riga d'ordine: ${r.descrizione}`);
    res.json({ ok: true });
  }));

  // ---------- PDF e invio ----------
  app.get("/api/ordini/:id/pdf", richiedi("ordini"), ah(async (req, res) => {
    const o = await ordineVivo(db, idParam(req));
    const buf = await pdfOrdine(o.id);
    inviaPdf(res, buf, `Ordine ${o.numero ?? o.id}`, req.query.scarica === "1");
  }));

  app.post("/api/ordini/:id/email", richiedi("ordini"), ah(async (req, res) => {
    const id = idParam(req);
    const d = schemaInvio.extend({ allegati: z.array(z.number().int()).max(20).optional() }).parse(req.body);
    const o = await ordineVivo(db, id);
    const righe = await righeDi([id]);
    if (!righe.length) throw richiestaErrata("L'ordine non ha righe: aggiungi almeno un articolo prima di inviarlo.");
    const buf = await pdfOrdine(id);
    const extra = await allegatiComeFile(req, d.allegati ?? []);
    await inviaEmail({
      a: listaIndirizzi(d.a), cc: listaIndirizzi(d.cc), oggetto: d.oggetto, testo: d.testo,
      allegati: [{ nome: `Ordine ${o.numero ?? o.id}.pdf`.replace(/[\\/]/g, "-"), dati: buf, tipo: "application/pdf" }, ...extra],
    });
    if (o.stato === "bozza") await db.update(schema.ordini).set({ stato: "inviato", modificatoIl: new Date() }).where(eq(schema.ordini.id, id));
    await registra(req, "email", "ordini", id, `Ordine ${o.numero} inviato a ${d.a}`);
    res.json({ ok: true });
  }));
}
