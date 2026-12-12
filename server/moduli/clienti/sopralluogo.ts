// Scheda sopralluogo: lettura e salvataggio in un colpo (stanze, infissi, lavorazioni), conferma, PDF.
import type { Express } from "express";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../../db";
import { richiedi } from "../../auth";
import { ah, idParam, registra } from "../../util";
import { num } from "../../../shared/calcoli";
import { nomeCliente } from "../../../shared/formati";
import { puo } from "../../../shared/permessi";
import { creaBozzaDaSopralluogo } from "../../servizi/preventivi";
import { inviaPdf } from "../../pdf/base";
import { pdfSopralluogo } from "../../pdf/sopralluogo";
import { praticaVisibile } from "./ambito";
import { caricaSopralluogo, catalogoLavorazioni } from "./dati-sopralluogo";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const numero = z.preprocess((v) => num(v as any), z.number().min(-1e9).max(1e9).nullable());
const testo = (max = 2000) => z.preprocess((v) => (v === undefined || v === "" ? null : v), z.string().max(max).nullable());
const rigaBase = { id: z.number().int().positive().optional().nullable(), k: z.string().max(60).optional() };

const sSopralluogo = z.object({
  tipoLavoro: z.enum(["interna", "tetti"]).default("interna"),
  data: z.preprocess((v) => (v === "" || v === undefined ? null : v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data non valida").nullable()),
  note: testo(20000),
  stanze: z.array(z.object({
    ...rigaBase,
    piano: z.preprocess((v) => (typeof v === "string" && v.trim() ? v.trim() : "Piano terra"), z.string().max(100)),
    nome: z.preprocess((v) => (typeof v === "string" && v.trim() ? v.trim() : "Stanza"), z.string().max(150)),
    latoA: numero, latoB: numero, altezza: numero,
    mqPavimento: numero, mqPareti: numero, mqPavSoffitto: numero, mlBattiscopa: numero,
  })).max(300).default([]),
  infissi: z.array(z.object({
    ...rigaBase, tipo: testo(200), larghezza: numero, altezza: numero, quantita: numero, note: testo(1000),
  })).max(300).default([]),
  lavorazioni: z.array(z.object({
    ...rigaBase, codice: z.string().min(1).max(100), quantita: numero, note: testo(1000),
  })).max(300).default([]),
});
export type DatiSopralluogo = z.infer<typeof sSopralluogo>;

/** Aggiorna le righe esistenti, inserisce le nuove, mette nel cestino logico quelle tolte. Restituisce k → id. */
async function sincronizza(tx: Tx, tabella: any, sopralluogoId: number, righe: any[], utenteId: number, conOrdine: boolean) {
  const esistenti = await tx.select({ id: tabella.id }).from(tabella).where(and(eq(tabella.sopralluogoId, sopralluogoId), isNull(tabella.eliminatoIl)));
  const ids = new Set<number>(esistenti.map((e: any) => e.id));
  const tenuti: number[] = [];
  const mappa: { k?: string; id: number }[] = [];
  for (const [i, r] of righe.entries()) {
    const { id, k, ...valori } = r;
    if (conOrdine) valori.ordine = i;
    if (id && ids.has(id)) {
      await tx.update(tabella).set({ ...valori, modificatoIl: new Date() }).where(eq(tabella.id, id));
      tenuti.push(id);
      mappa.push({ k, id });
    } else {
      const [n] = await tx.insert(tabella).values({ ...valori, sopralluogoId, creatoDa: utenteId }).returning({ id: tabella.id });
      tenuti.push(n.id);
      mappa.push({ k, id: n.id });
    }
  }
  const via = [...ids].filter((x) => !tenuti.includes(x));
  if (via.length) await tx.update(tabella).set({ eliminatoIl: new Date() }).where(inArray(tabella.id, via));
  return mappa;
}

async function salvaSopralluogo(praticaId: number, d: DatiSopralluogo, utenteId: number) {
  // una lavorazione per codice
  const visti = new Set<string>();
  const lavorazioni = d.lavorazioni.filter((l) => (visti.has(l.codice) ? false : (visti.add(l.codice), true)));
  return db.transaction(async (tx) => {
    const [sop] = await tx.insert(schema.sopralluoghi)
      .values({ praticaId, tipoLavoro: d.tipoLavoro, data: d.data, note: d.note, creatoDa: utenteId })
      .onConflictDoUpdate({ target: schema.sopralluoghi.praticaId, set: { tipoLavoro: d.tipoLavoro, data: d.data, note: d.note, eliminatoIl: null, modificatoIl: new Date() } })
      .returning();
    const stanze = await sincronizza(tx, schema.sopralluogoStanze, sop.id, d.stanze, utenteId, true);
    const infissi = await sincronizza(tx, schema.sopralluogoInfissi, sop.id, d.infissi, utenteId, true);
    const lav = await sincronizza(tx, schema.sopralluogoLavorazioni, sop.id, lavorazioni, utenteId, false);
    return { id: sop.id, modificatoIl: sop.modificatoIl, confermato: sop.confermato, stanze, infissi, lavorazioni: lav };
  });
}

export function rotteSopralluogo(app: Express) {
  app.get("/api/pratiche/:id/sopralluogo", richiedi("sopralluoghi"), ah(async (req, res) => {
    const id = idParam(req);
    const pratica = await praticaVisibile(req, id);
    const [cliente] = await db.select().from(schema.clienti).where(eq(schema.clienti.id, pratica.clienteId));
    const [prev] = await db.select({ id: schema.preventivi.id, numero: schema.preventivi.numero }).from(schema.preventivi)
      .where(and(eq(schema.preventivi.praticaId, id), isNull(schema.preventivi.eliminatoIl))).limit(1);
    const sop = await caricaSopralluogo(id);
    res.json({
      ...sop,
      pratica: { id: pratica.id, titolo: pratica.titolo, descrizione: pratica.descrizione, stato: pratica.stato, nomeCliente: nomeCliente(cliente) },
      preventivo: prev && puo(req.utente!.ruolo, "preventiviLeggi") ? prev : null,
      catalogoLavorazioni: await catalogoLavorazioni(),
    });
  }));

  app.put("/api/pratiche/:id/sopralluogo", richiedi("sopralluoghi"), ah(async (req, res) => {
    const id = idParam(req);
    await praticaVisibile(req, id);
    const d = sSopralluogo.parse(req.body);
    const r = await salvaSopralluogo(id, d, req.utente!.id);
    // il salvataggio automatico è frequente: una riga di cronologia al massimo ogni 10 minuti per pratica
    const LA = schema.logAttivita;
    const [ultimo] = await db.select({ il: sql<string | null>`max(${LA.creatoIl})` }).from(LA)
      .where(and(eq(LA.entita, "sopralluoghi"), eq(LA.idEntita, r.id), eq(LA.utenteId, req.utente!.id)));
    if (!ultimo?.il || Date.now() - new Date(ultimo.il).getTime() > 10 * 60_000) {
      await registra(req, "modifica", "sopralluoghi", r.id, `Sopralluogo della pratica ${id} salvato`);
    }
    res.json(r);
  }));

  app.post("/api/pratiche/:id/sopralluogo/conferma", richiedi("sopralluoghi"), ah(async (req, res) => {
    const id = idParam(req);
    const pratica = await praticaVisibile(req, id);
    let sopId: number;
    if (req.body && Array.isArray(req.body.stanze)) {
      sopId = (await salvaSopralluogo(id, sSopralluogo.parse(req.body), req.utente!.id)).id;
    } else {
      const s = await caricaSopralluogo(id);
      sopId = s.id ?? (await salvaSopralluogo(id, sSopralluogo.parse({}), req.utente!.id)).id;
    }
    await db.update(schema.sopralluoghi).set({ confermato: true, confermatoIl: new Date(), modificatoIl: new Date() }).where(eq(schema.sopralluoghi.id, sopId));
    // la pratica passa "In preventivo" (senza tornare indietro se è già più avanti)
    if (["bozza", "ufficio_tecnico"].includes(pratica.stato)) {
      await db.update(schema.pratiche).set({ stato: "preventivo", modificatoIl: new Date() }).where(eq(schema.pratiche.id, id));
    }
    const preventivoId = await creaBozzaDaSopralluogo(id, req.utente!.id);
    await registra(req, "conferma", "sopralluoghi", sopId, `Sopralluogo della pratica ${id} confermato`);
    await registra(req, "crea", "preventivi", preventivoId, `Bozza di preventivo dalla pratica ${id}`);
    res.json({ ok: true, preventivoId });
  }));

  app.get("/api/pratiche/:id/sopralluogo/pdf", richiedi("sopralluoghi"), ah(async (req, res) => {
    const id = idParam(req);
    await praticaVisibile(req, id);
    const { buffer, nome } = await pdfSopralluogo(id);
    await registra(req, "stampa", "sopralluoghi", null, `PDF sopralluogo pratica ${id}`);
    inviaPdf(res, buffer, nome, !!req.query.scarica);
  }));
}
