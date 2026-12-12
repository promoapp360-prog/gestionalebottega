// Funzioni comuni del modulo ordini e magazzino.
import type { Express, Request } from "express";
import { and, asc, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../../db";
import { richiedi } from "../../auth";
import { ah, idParam, nonTrovato, nomeFileSicuro } from "../../util";
import { arrotonda, totaleVoce, num } from "../../../shared/calcoli";
import { nomeCliente, indirizzo as fmtIndirizzo } from "../../../shared/formati";

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type Conn = typeof db | Tx;

/** Numero da corpo JSON: accetta 1.234,56 o 1234.56; vuoto → null. */
export const numero = z.preprocess((v) => (v === "" || v === undefined ? null : typeof v === "string" ? num(v) : v), z.number().finite().nullable());
export const testo = (max = 2000) => z.preprocess((v) => (v === "" || v === undefined ? null : v), z.string().max(max).nullable());
export const idOpz = z.preprocess((v) => (v === "" || v === undefined || v === null ? null : Number(v)), z.number().int().positive().nullable());
export const dataOpz = z.preprocess((v) => (v === "" || v === undefined ? null : v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data non valida").nullable());

/** Totali di un insieme di righe d'ordine. */
export function totaliRighe(righe: { quantita: number | null; prezzoAcquisto: number | null; prezzoCliente: number | null }[]) {
  let acquisto = 0;
  let cliente = 0;
  for (const r of righe) {
    acquisto += totaleVoce(r.prezzoAcquisto, r.quantita);
    cliente += totaleVoce(r.prezzoCliente, r.quantita);
  }
  return { acquisto: arrotonda(acquisto), cliente: arrotonda(cliente), margine: arrotonda(cliente - acquisto) };
}

/**
 * Tiene allineata la riga di costo del cantiere collegata all'ordine (Economica del cantiere):
 * tipo "ordini", gruppo "materiali", previsto = totale d'acquisto. Se l'ordine è eliminato o
 * non ha cantiere, la riga di costo viene tolta (eliminazione logica).
 */
export async function sincronizzaCosto(c: Conn, ordineId: number, utenteId?: number | null) {
  const [o] = await c.select().from(schema.ordini).where(eq(schema.ordini.id, ordineId));
  const esistenti = await c.select().from(schema.cantiereCosti)
    .where(and(eq(schema.cantiereCosti.ordineId, ordineId), isNull(schema.cantiereCosti.eliminatoIl)));
  if (!o || o.eliminatoIl || !o.cantiereId) {
    if (esistenti.length) {
      await c.update(schema.cantiereCosti).set({ eliminatoIl: new Date() })
        .where(inArray(schema.cantiereCosti.id, esistenti.map((e) => e.id)));
    }
    return;
  }
  const righe = await c.select().from(schema.ordineRighe).where(and(eq(schema.ordineRighe.ordineId, ordineId), isNull(schema.ordineRighe.eliminatoIl)));
  const tot = totaliRighe(righe);
  let fornitore = "";
  if (o.fornitoreId) {
    const [f] = await c.select({ azienda: schema.fornitori.azienda }).from(schema.fornitori).where(eq(schema.fornitori.id, o.fornitoreId));
    fornitore = f?.azienda ?? "";
  }
  const descrizione = `Ordine ${o.numero ?? o.id}${fornitore ? ` - ${fornitore}` : ""}`;
  const [primo, ...altri] = esistenti;
  if (altri.length) {
    await c.update(schema.cantiereCosti).set({ eliminatoIl: new Date() }).where(inArray(schema.cantiereCosti.id, altri.map((e) => e.id)));
  }
  if (primo) {
    await c.update(schema.cantiereCosti)
      .set({ cantiereId: o.cantiereId, previsto: tot.acquisto, descrizione, data: o.dataOrdine, tipo: "ordini", gruppo: "materiali", modificatoIl: new Date() })
      .where(eq(schema.cantiereCosti.id, primo.id));
  } else {
    await c.insert(schema.cantiereCosti).values({
      cantiereId: o.cantiereId, tipo: "ordini", gruppo: "materiali", descrizione, previsto: tot.acquisto, effettivo: 0,
      pagato: false, data: o.dataOrdine, ordineId, creatoDa: utenteId ?? null,
    });
  }
}

/** Nomi leggibili di cantieri, clienti e fornitori per un elenco di righe. */
export async function nomiCollegati(righe: { clienteId?: number | null; cantiereId?: number | null; fornitoreId?: number | null }[]) {
  const ids = (k: "clienteId" | "cantiereId" | "fornitoreId") => [...new Set(righe.map((r) => r[k]).filter((v): v is number => typeof v === "number"))];
  const clienti: Record<number, string> = {};
  const cantieri: Record<number, string> = {};
  const fornitori: Record<number, string> = {};
  const ic = ids("clienteId");
  if (ic.length) for (const x of await db.select().from(schema.clienti).where(inArray(schema.clienti.id, ic))) clienti[x.id] = nomeCliente(x) || `Cliente ${x.id}`;
  const ica = ids("cantiereId");
  if (ica.length) for (const x of await db.select({ id: schema.cantieri.id, nome: schema.cantieri.nome, indirizzo: schema.cantieri.indirizzo }).from(schema.cantieri).where(inArray(schema.cantieri.id, ica))) cantieri[x.id] = titoloCantiere(x);
  const ifo = ids("fornitoreId");
  if (ifo.length) for (const x of await db.select({ id: schema.fornitori.id, azienda: schema.fornitori.azienda }).from(schema.fornitori).where(inArray(schema.fornitori.id, ifo))) fornitori[x.id] = x.azienda;
  return { clienti, cantieri, fornitori };
}

export const titoloCantiere = (c: { id: number; nome: string | null; indirizzo: string | null }) => c.nome || c.indirizzo || `Cantiere ${c.id}`;

/** Indirizzo di consegna proposto: quello del cantiere, altrimenti quello del cliente. */
export async function indirizzoProposto(clienteId?: number | null, cantiereId?: number | null): Promise<string | null> {
  if (cantiereId) {
    const [c] = await db.select({ indirizzo: schema.cantieri.indirizzo }).from(schema.cantieri).where(eq(schema.cantieri.id, cantiereId));
    if (c?.indirizzo) return c.indirizzo;
  }
  if (clienteId) {
    const [c] = await db.select().from(schema.clienti).where(eq(schema.clienti.id, clienteId));
    const i = fmtIndirizzo(c);
    if (i) return i;
  }
  return null;
}

// ---------- foto degli articoli ----------
const eLink = (s: string | null | undefined) => !!s && /^https?:\/\//i.test(s);

/**
 * Foto degli articoli: link esterno nel campo "immagine", altrimenti la prima immagine allegata all'articolo,
 * altrimenti un'immagine allegata al catalogo con lo stesso nome indicato nel campo "immagine" (importazioni).
 * Restituisce per ogni articolo l'URL da mostrare e, se interno, l'id dell'allegato.
 */
export async function fotoArticoli(articoli: { id: number; catalogoId: number; immagine: string | null }[]) {
  const out: Record<number, { url: string; allegatoId?: number } | undefined> = {};
  if (!articoli.length) return out;
  const ids = articoli.map((a) => a.id);
  const proprie = await db.select({ id: schema.allegati.id, idEntita: schema.allegati.idEntita, tipo: schema.allegati.tipo })
    .from(schema.allegati)
    .where(and(eq(schema.allegati.tipoEntita, "catalogo_articoli"), inArray(schema.allegati.idEntita, ids), isNull(schema.allegati.eliminatoIl)))
    .orderBy(asc(schema.allegati.id));
  const perArticolo = new Map<number, number>();
  for (const a of proprie) if (a.tipo?.startsWith("image/") && !perArticolo.has(a.idEntita)) perArticolo.set(a.idEntita, a.id);
  const daNome = articoli.filter((a) => !eLink(a.immagine) && !perArticolo.has(a.id) && a.immagine);
  const perNome = new Map<string, number>();
  if (daNome.length) {
    const cat = [...new Set(daNome.map((a) => a.catalogoId))];
    const delCatalogo = await db.select({ id: schema.allegati.id, idEntita: schema.allegati.idEntita, nome: schema.allegati.nome, tipo: schema.allegati.tipo })
      .from(schema.allegati)
      .where(and(eq(schema.allegati.tipoEntita, "cataloghi"), inArray(schema.allegati.idEntita, cat), isNull(schema.allegati.eliminatoIl)));
    for (const a of delCatalogo) if (a.tipo?.startsWith("image/")) perNome.set(`${a.idEntita}|${chiaveNome(a.nome)}`, a.id);
  }
  for (const a of articoli) {
    if (eLink(a.immagine)) out[a.id] = { url: a.immagine! };
    else if (perArticolo.has(a.id)) out[a.id] = { url: `/api/file/${perArticolo.get(a.id)}`, allegatoId: perArticolo.get(a.id) };
    else if (a.immagine) {
      const id = perNome.get(`${a.catalogoId}|${chiaveNome(a.immagine)}`) ?? perNome.get(`${a.catalogoId}|${chiaveNome(a.immagine).replace(/\.[a-z0-9]+$/, "")}`);
      if (id) out[a.id] = { url: `/api/file/${id}`, allegatoId: id };
    }
  }
  return out;
}
const chiaveNome = (s: string) => nomeFileSicuro(s.trim()).toLowerCase();

// ---------- scelta del cantiere (indipendente dalla pagina Cantieri) ----------
export function rotteComuni(app: Express) {
  // elenco compatto dei cantieri per le caselle di scelta: /api/magazzino/cantieri?q=&f_clienteId=
  app.get("/api/magazzino/cantieri", richiedi("ordini"), ah(async (req, res) => {
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const cond: SQL[] = [isNull(schema.cantieri.eliminatoIl)];
    const cliente = Number(req.query.f_clienteId);
    if (Number.isInteger(cliente) && cliente > 0) cond.push(eq(schema.cantieri.clienteId, cliente));
    for (const p of q.split(/\s+/).filter(Boolean).slice(0, 5)) {
      cond.push(or(ilike(schema.cantieri.nome, `%${p}%`), ilike(schema.cantieri.indirizzo, `%${p}%`),
        sql`${schema.cantieri.clienteId} in (select id from clienti where concat_ws(' ', nome, cognome, ragione_sociale) ilike ${`%${p}%`})`)!);
    }
    const righe = await db.select({ id: schema.cantieri.id, nome: schema.cantieri.nome, indirizzo: schema.cantieri.indirizzo, clienteId: schema.cantieri.clienteId, stato: schema.cantieri.stato })
      .from(schema.cantieri).where(and(...cond)).orderBy(desc(schema.cantieri.id)).limit(Math.min(50, Number(req.query.perPagina) || 20));
    const nomi = await nomiCollegati(righe);
    res.json({
      righe: righe.map((r) => ({ ...r, titolo: `${titoloCantiere(r)}${nomi.clienti[r.clienteId] ? ` · ${nomi.clienti[r.clienteId]}` : ""}` })),
      totale: righe.length, pagina: 1, perPagina: righe.length, relazioni: {},
    });
  }));

  app.get("/api/magazzino/cantieri/:id", richiedi("ordini"), ah(async (req, res) => {
    const id = idParam(req);
    const [r] = await db.select({ id: schema.cantieri.id, nome: schema.cantieri.nome, indirizzo: schema.cantieri.indirizzo, clienteId: schema.cantieri.clienteId })
      .from(schema.cantieri).where(eq(schema.cantieri.id, id));
    if (!r) throw nonTrovato("Cantiere");
    const nomi = await nomiCollegati([r]);
    res.json({ ...r, titolo: `${titoloCantiere(r)}${nomi.clienti[r.clienteId] ? ` · ${nomi.clienti[r.clienteId]}` : ""}` });
  }));
}

/** Utente che compie l'operazione. */
export const utenteDi = (req: Request) => req.utente!.id;
