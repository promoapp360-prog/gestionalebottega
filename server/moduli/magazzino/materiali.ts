// Configuratore materiali per cliente (scelte materiali): righe per gruppo, PDF da firmare, trasformazione in ordini.
import type { Express } from "express";
import { and, asc, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../../db";
import { richiedi } from "../../auth";
import { ah, idParam, nonTrovato, registra, richiestaErrata } from "../../util";
import { GRUPPI_MATERIALI } from "../../../shared/costanti";
import { arrotonda, totaleVoce } from "../../../shared/calcoli";
import { inviaPdf } from "../../pdf/base";
import { pdfSelezione } from "../../pdf/ordini";
import { type Conn, fotoArticoli, idOpz, nomiCollegati, numero, testo } from "./comuni";
import { creaOrdine } from "./ordini";

const GRUPPI = GRUPPI_MATERIALI.map((g) => g.valore) as [string, ...string[]];

const schemaTestata = z.object({
  clienteId: z.coerce.number().int().positive({ message: "Scegli il cliente" }),
  cantiereId: idOpz.optional(),
  titolo: z.string().trim().min(1, "Scrivi un titolo").max(300),
  note: testo(5000).optional(),
});
const schemaRiga = z.object({
  gruppo: z.enum(GRUPPI).optional().nullable(),
  articoloId: idOpz.optional(),
  codice: testo(200).optional(),
  descrizione: z.string().trim().min(1, "Scrivi la descrizione").max(2000),
  um: testo(30).optional(),
  quantita: numero.optional(),
  prezzo: numero.optional(),
  ambiente: testo(200).optional(),
  note: testo(2000).optional(),
});

async function selezioneViva(c: Conn, id: number) {
  const [s] = await c.select().from(schema.selezioniMateriali).where(and(eq(schema.selezioniMateriali.id, id), isNull(schema.selezioniMateriali.eliminatoIl)));
  if (!s) throw nonTrovato("Scelta materiali");
  return s;
}

/** Righe della scelta con i dati dell'articolo di catalogo (foto, catalogo, fornitore, prezzo di listino). */
export async function righeSelezione(selezioneId: number) {
  const righe = await db.select().from(schema.selezioneRighe)
    .where(and(eq(schema.selezioneRighe.selezioneId, selezioneId), isNull(schema.selezioneRighe.eliminatoIl)))
    .orderBy(asc(schema.selezioneRighe.ordine), asc(schema.selezioneRighe.id));
  const idArt = [...new Set(righe.map((r) => r.articoloId).filter((v): v is number => !!v))];
  const articoli = idArt.length
    ? await db.select({
        id: schema.catalogoArticoli.id, catalogoId: schema.catalogoArticoli.catalogoId, immagine: schema.catalogoArticoli.immagine,
        prezzo: schema.catalogoArticoli.prezzo, catalogo: schema.cataloghi.nome, fornitoreId: schema.cataloghi.fornitoreId,
      }).from(schema.catalogoArticoli).leftJoin(schema.cataloghi, eq(schema.cataloghi.id, schema.catalogoArticoli.catalogoId))
        .where(inArray(schema.catalogoArticoli.id, idArt))
    : [];
  const foto = await fotoArticoli(articoli);
  const nomi = await nomiCollegati(articoli);
  const perId = new Map(articoli.map((a) => [a.id, a]));
  return righe.map((r) => {
    const a = r.articoloId ? perId.get(r.articoloId) : undefined;
    return {
      ...r,
      foto: a ? foto[a.id]?.url ?? null : null,
      fotoAllegatoId: a ? foto[a.id]?.allegatoId ?? null : null,
      catalogo: a?.catalogo ?? null,
      fornitoreId: a?.fornitoreId ?? null,
      fornitore: a?.fornitoreId ? nomi.fornitori[a.fornitoreId] ?? null : null,
      prezzoListino: a?.prezzo ?? null,
    };
  });
}

export function rotteMateriali(app: Express) {
  app.get("/api/selezioni", richiedi("ordini"), ah(async (req, res) => {
    const q = req.query as Record<string, string>;
    const cond: SQL[] = [isNull(schema.selezioniMateriali.eliminatoIl)];
    for (const k of ["clienteId", "cantiereId"] as const) {
      const v = Number(q[k] ?? q[`f_${k}`]);
      if (Number.isInteger(v) && v > 0) cond.push(eq(schema.selezioniMateriali[k], v));
    }
    for (const p of (q.q ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 5)) {
      const l = `%${p}%`;
      cond.push(or(ilike(schema.selezioniMateriali.titolo, l), ilike(schema.selezioniMateriali.note, l),
        sql`${schema.selezioniMateriali.clienteId} in (select id from clienti where concat_ws(' ', nome, cognome, ragione_sociale) ilike ${l})`)!);
    }
    const pagina = Math.max(1, Number(q.pagina) || 1);
    const perPagina = Math.min(200, Math.max(1, Number(q.perPagina) || 50));
    const where = and(...cond);
    const [{ totale }] = await db.select({ totale: sql<number>`count(*)::int` }).from(schema.selezioniMateriali).where(where);
    const righe = await db.select().from(schema.selezioniMateriali).where(where)
      .orderBy(desc(schema.selezioniMateriali.modificatoIl)).limit(perPagina).offset((pagina - 1) * perPagina);
    const ids = righe.map((r) => r.id);
    const conteggi = ids.length
      ? await db.select({ id: schema.selezioneRighe.selezioneId, n: sql<number>`count(*)::int` }).from(schema.selezioneRighe)
          .where(and(inArray(schema.selezioneRighe.selezioneId, ids), isNull(schema.selezioneRighe.eliminatoIl))).groupBy(schema.selezioneRighe.selezioneId)
      : [];
    const ordini = ids.length
      ? await db.select({ id: schema.ordini.selezioneId, n: sql<number>`count(*)::int` }).from(schema.ordini)
          .where(and(inArray(schema.ordini.selezioneId, ids), isNull(schema.ordini.eliminatoIl))).groupBy(schema.ordini.selezioneId)
      : [];
    const nomi = await nomiCollegati(righe);
    res.json({
      righe: righe.map((s) => ({
        ...s, nRighe: conteggi.find((c) => c.id === s.id)?.n ?? 0, nOrdini: ordini.find((c) => c.id === s.id)?.n ?? 0,
        cliente: nomi.clienti[s.clienteId] ?? null, cantiere: s.cantiereId ? nomi.cantieri[s.cantiereId] ?? null : null,
      })),
      totale, pagina, perPagina, relazioni: {},
    });
  }));

  app.get("/api/selezioni/:id", richiedi("ordini"), ah(async (req, res) => {
    const s = await selezioneViva(db, idParam(req));
    const righe = await righeSelezione(s.id);
    const nomi = await nomiCollegati([s]);
    const ordini = await db.select({ id: schema.ordini.id, numero: schema.ordini.numero, fornitoreId: schema.ordini.fornitoreId, stato: schema.ordini.stato })
      .from(schema.ordini).where(and(eq(schema.ordini.selezioneId, s.id), isNull(schema.ordini.eliminatoIl))).orderBy(asc(schema.ordini.id));
    const nomiOrd = await nomiCollegati(ordini);
    const totale = arrotonda(righe.reduce((t, r) => t + totaleVoce(r.prezzo, r.quantita), 0));
    res.json({
      ...s, righe, totale,
      cliente: nomi.clienti[s.clienteId] ?? null, cantiere: s.cantiereId ? nomi.cantieri[s.cantiereId] ?? null : null,
      ordini: ordini.map((o) => ({ ...o, fornitore: o.fornitoreId ? nomiOrd.fornitori[o.fornitoreId] ?? null : null })),
    });
  }));

  app.post("/api/selezioni", richiedi("ordini"), ah(async (req, res) => {
    const d = schemaTestata.parse(req.body);
    const [s] = await db.insert(schema.selezioniMateriali).values({ ...d, creatoDa: req.utente!.id }).returning();
    await registra(req, "crea", "selezioni_materiali", s.id, `Scelta materiali: ${s.titolo}`);
    res.status(201).json(s);
  }));

  app.patch("/api/selezioni/:id", richiedi("ordini"), ah(async (req, res) => {
    const id = idParam(req);
    await selezioneViva(db, id);
    const d = schemaTestata.partial().parse(req.body);
    const set: Record<string, any> = { modificatoIl: new Date() };
    for (const [k, v] of Object.entries(d)) if (v !== undefined) set[k] = v;
    const [s] = await db.update(schema.selezioniMateriali).set(set).where(eq(schema.selezioniMateriali.id, id)).returning();
    await registra(req, "modifica", "selezioni_materiali", id, `Scelta materiali: ${s.titolo}`);
    res.json(s);
  }));

  app.delete("/api/selezioni/:id", richiedi("ordini"), ah(async (req, res) => {
    const id = idParam(req);
    const s = await selezioneViva(db, id);
    await db.update(schema.selezioniMateriali).set({ eliminatoIl: new Date() }).where(eq(schema.selezioniMateriali.id, id));
    await registra(req, "elimina", "selezioni_materiali", id, `Scelta materiali: ${s.titolo}`);
    res.json({ ok: true });
  }));

  // duplica (stessa scelta per un altro bagno o un altro cliente)
  app.post("/api/selezioni/:id/duplica", richiedi("ordini"), ah(async (req, res) => {
    const id = idParam(req);
    const s = await selezioneViva(db, id);
    const n = await db.transaction(async (tx) => {
      const [nuova] = await tx.insert(schema.selezioniMateriali).values({
        clienteId: s.clienteId, cantiereId: s.cantiereId, titolo: `${s.titolo} (copia)`, note: s.note, creatoDa: req.utente!.id,
      }).returning();
      const righe = await tx.select().from(schema.selezioneRighe).where(and(eq(schema.selezioneRighe.selezioneId, id), isNull(schema.selezioneRighe.eliminatoIl)));
      if (righe.length) {
        await tx.insert(schema.selezioneRighe).values(righe.map(({ id: _i, creatoIl: _c, modificatoIl: _m, eliminatoIl: _e, selezioneId: _s, ...r }) => ({ ...r, selezioneId: nuova.id, creatoDa: req.utente!.id })));
      }
      return nuova;
    });
    await registra(req, "crea", "selezioni_materiali", n.id, `Scelta materiali duplicata: ${n.titolo}`);
    res.status(201).json(n);
  }));

  // ---------- righe ----------
  app.post("/api/selezioni/:id/righe", richiedi("ordini"), ah(async (req, res) => {
    const id = idParam(req);
    const d = schemaRiga.parse(req.body);
    await selezioneViva(db, id);
    const [{ m }] = await db.select({ m: sql<number>`coalesce(max(${schema.selezioneRighe.ordine}), -1)::int` }).from(schema.selezioneRighe).where(eq(schema.selezioneRighe.selezioneId, id));
    const [r] = await db.insert(schema.selezioneRighe).values({
      ...d, gruppo: d.gruppo ?? "altro", quantita: d.quantita ?? 1, selezioneId: id, ordine: m + 1, creatoDa: req.utente!.id,
    }).returning();
    await db.update(schema.selezioniMateriali).set({ modificatoIl: new Date() }).where(eq(schema.selezioniMateriali.id, id));
    await registra(req, "crea", "selezione_righe", r.id, `Materiale scelto: ${r.descrizione}`);
    res.status(201).json(r);
  }));

  app.patch("/api/selezioni/:id/righe/:riga", richiedi("ordini"), ah(async (req, res) => {
    const id = idParam(req);
    const riga = idParam(req, "riga");
    await selezioneViva(db, id);
    const d = schemaRiga.partial().parse(req.body);
    const set: Record<string, any> = { modificatoIl: new Date() };
    for (const [k, v] of Object.entries(d)) if (v !== undefined) set[k] = v;
    const [r] = await db.update(schema.selezioneRighe).set(set)
      .where(and(eq(schema.selezioneRighe.id, riga), eq(schema.selezioneRighe.selezioneId, id), isNull(schema.selezioneRighe.eliminatoIl))).returning();
    if (!r) throw nonTrovato("Riga");
    await db.update(schema.selezioniMateriali).set({ modificatoIl: new Date() }).where(eq(schema.selezioniMateriali.id, id));
    await registra(req, "modifica", "selezione_righe", r.id, `Materiale scelto: ${r.descrizione}`);
    res.json(r);
  }));

  app.delete("/api/selezioni/:id/righe/:riga", richiedi("ordini"), ah(async (req, res) => {
    const id = idParam(req);
    const riga = idParam(req, "riga");
    const [r] = await db.update(schema.selezioneRighe).set({ eliminatoIl: new Date() })
      .where(and(eq(schema.selezioneRighe.id, riga), eq(schema.selezioneRighe.selezioneId, id), isNull(schema.selezioneRighe.eliminatoIl))).returning();
    if (!r) throw nonTrovato("Riga");
    await registra(req, "elimina", "selezione_righe", r.id, `Materiale scelto: ${r.descrizione}`);
    res.json({ ok: true });
  }));

  // ---------- PDF da firmare ----------
  app.get("/api/selezioni/:id/pdf", richiedi("ordini"), ah(async (req, res) => {
    const s = await selezioneViva(db, idParam(req));
    const buf = await pdfSelezione(s.id, { prezzi: req.query.prezzi === "1" });
    inviaPdf(res, buf, `Scelta materiali ${s.titolo}`, req.query.scarica === "1");
  }));

  // ---------- trasformazione in ordini (uno per fornitore del catalogo) ----------
  app.post("/api/selezioni/:id/ordina", richiedi("ordini"), ah(async (req, res) => {
    const id = idParam(req);
    const opz = z.object({
      fornitoreLibere: idOpz.optional(), // fornitore per le voci libere / articoli di cataloghi senza fornitore
      righe: z.array(z.number().int()).max(1000).optional(), // solo alcune righe (predefinito: tutte)
    }).parse(req.body ?? {});
    const s = await selezioneViva(db, id);
    let righe = await righeSelezione(id);
    if (opz.righe?.length) righe = righe.filter((r) => opz.righe!.includes(r.id));
    if (!righe.length) throw richiestaErrata("La scelta non contiene materiali da ordinare.");
    const gruppi = new Map<number | null, typeof righe>();
    for (const r of righe) {
      const f = r.fornitoreId ?? opz.fornitoreLibere ?? null;
      if (!gruppi.has(f)) gruppi.set(f, []);
      gruppi.get(f)!.push(r);
    }
    const etichettaGruppo = (g: string | null) => GRUPPI_MATERIALI.find((x) => x.valore === g)?.etichetta ?? "";
    const creati = await db.transaction(async (tx) => {
      const out = [];
      for (const [fornitoreId, lista] of gruppi) {
        const o = await creaOrdine(tx, req, {
          clienteId: s.clienteId, cantiereId: s.cantiereId, fornitoreId, selezioneId: s.id,
          note: `Da scelta materiali: ${s.titolo}`,
        }, lista.map((r) => ({
          articoloId: r.articoloId, codice: r.codice, um: r.um, quantita: r.quantita ?? 1,
          descrizione: [r.descrizione, r.ambiente && `(${r.ambiente})`].filter(Boolean).join(" ") || etichettaGruppo(r.gruppo),
          prezzoAcquisto: r.prezzoListino ?? 0,
          prezzoCliente: r.prezzo ?? r.prezzoListino ?? 0,
        })));
        out.push(o);
      }
      await tx.update(schema.selezioniMateriali).set({ ordineId: out[0].id, modificatoIl: new Date() }).where(eq(schema.selezioniMateriali.id, id));
      return out;
    });
    for (const o of creati) await registra(req, "crea", "ordini", o.id, `Ordine ${o.numero} da scelta materiali "${s.titolo}"`);
    res.status(201).json({ ordini: creati.map((o) => ({ id: o.id, numero: o.numero, fornitoreId: o.fornitoreId })) });
  }));
}
