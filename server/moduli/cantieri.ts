// Rotte specifiche del modulo "cantieri".
// Le sotto-tabelle (documenti, cartelle, fasi, rate, costi, varianti, assegnazioni, rapportini) usano le
// risorse generiche; qui ci sono il cantiere, le viste d'insieme, i PDF, lo zip e la pagina pubblica.
import type { Express, Request } from "express";
import { and, asc, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../db";
import { richiedi } from "../auth";
import { ah, idParam, nonTrovato, registra, richiestaErrata, vietato, nomeFileSicuro } from "../util";
import { inviaEsportazione } from "../crud";
import { archivio } from "../storage";
import { inviaEmail } from "../email";
import { listaIndirizzi, schemaInvio } from "../routes/email";
import { leggiConfigPreventivi } from "../routes/impostazioni";
import { inviaPdf } from "../pdf/base";
import { pdfCartello, pdfCronoprogramma, pdfQr, pdfRapportini, type RapportinoPdf } from "../pdf/cantiere";
import * as C from "../../shared/calcoli";
import { etichetta, GRUPPO_COSTO_PREDEFINITO, STATI_CANTIERE } from "../../shared/costanti";
import { nomeCliente } from "../../shared/formati";
import { puo } from "../../shared/permessi";
import {
  ambitoCantieri, cantiereVisibile, completaChecklist, creaCantiere, creaDaPreventivo, economia, nomiPersone, presenzeCantiere, riassunti,
  type Cantiere,
} from "./cantieri/servizio";
import { allegatiPratica, fileCantiere, inviaZip } from "./cantieri/documenti";
import { htmlPubblico, urlPubblico } from "./cantieri/pubblica";

// ---------- validazione ----------
const vuoto = (v: unknown) => (v === "" || v === undefined ? null : v);
const testo = (max = 2000) => z.preprocess(vuoto, z.string().trim().max(max).nullable());
const giorno = z.preprocess(vuoto, z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data non valida").nullable());
const numero = z.preprocess((v) => (vuoto(v) === null ? null : C.num(v as any)), z.number().finite().min(0).nullable());
const intero = z.preprocess((v) => (vuoto(v) === null ? null : Number(v)), z.number().int().positive().nullable());
const link = z.preprocess(vuoto, z.string().trim().max(500).regex(/^https?:\/\/\S+$/i, "Il link deve iniziare con https://").nullable());

const campiCantiere = {
  nome: testo(300),
  clienteId: intero,
  indirizzo: testo(500),
  dataInizio: giorno,
  dataFinePrevista: giorno,
  dataFineEffettiva: giorno,
  fase: testo(200),
  stato: z.enum(["preparazione", "attivo", "chiuso"]),
  importoOpere: numero,
  importoMateriali: numero,
  iva: numero,
  subappaltatoreId: intero,
  whatsappLink: link,
  note: testo(5000),
};
const sNuovo = z.object(campiCantiere).partial().extend({ clienteId: z.preprocess((v) => Number(v), z.number({ message: "Scegli il cliente" }).int().positive("Scegli il cliente")) });
const sModifica = z.object(campiCantiere).partial();

const oggi = () => C.oggiRoma();

async function cliente(id: number | null) {
  if (!id) return null;
  const [c] = await db.select().from(schema.clienti).where(eq(schema.clienti.id, id));
  return c ?? null;
}

/** Elenco dei cantieri con filtri, ambito del tecnico, ricerca anche sul nome del cliente. */
async function elencoCantieri(req: Request, limite = 500) {
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  const stato = String(req.query.stato ?? req.query.f_stato ?? "");
  const clienteId = Number(req.query.f_clienteId) || null;
  const pagina = Math.max(1, Number(req.query.pagina) || 1);
  const perPagina = Math.min(limite, Math.max(1, Number(req.query.perPagina) || 200));
  const T = schema.cantieri;
  const cond: SQL[] = [isNull(T.eliminatoIl)];
  const ambito = await ambitoCantieri(req);
  if (ambito) cond.push(ambito.length ? inArray(T.id, ambito) : sql`false`);
  if (clienteId) cond.push(eq(T.clienteId, clienteId));
  for (const p of q.split(/\s+/).filter(Boolean).slice(0, 5)) {
    const like = `%${p}%`;
    cond.push(or(
      ilike(T.nome, like), ilike(T.indirizzo, like), ilike(T.fase, like), ilike(T.note, like),
      inArray(T.clienteId, db.select({ id: schema.clienti.id }).from(schema.clienti).where(or(
        ilike(schema.clienti.nome, like), ilike(schema.clienti.cognome, like), ilike(schema.clienti.ragioneSociale, like),
        ilike(schema.clienti.cellulare, like), ilike(schema.clienti.email, like),
      ))),
    )!);
  }
  // conteggi per scheda (con la stessa ricerca)
  const conteggiRighe = await db.select({ stato: T.stato, n: sql<number>`count(*)::int` }).from(T).where(and(...cond)).groupBy(T.stato);
  const conteggi = Object.fromEntries(STATI_CANTIERE.map((s) => [s.valore, conteggiRighe.find((r) => r.stato === s.valore)?.n ?? 0]));
  if (stato && STATI_CANTIERE.some((s) => s.valore === stato)) cond.push(eq(T.stato, stato));
  const where = and(...cond);
  const [{ totale }] = await db.select({ totale: sql<number>`count(*)::int` }).from(T).where(where);
  const righe = await db.select().from(T).where(where).orderBy(asc(T.ordine), desc(T.id)).limit(perPagina).offset((pagina - 1) * perPagina);
  const idClienti = [...new Set(righe.map((r) => r.clienteId))];
  const clienti = idClienti.length ? await db.select().from(schema.clienti).where(inArray(schema.clienti.id, idClienti)) : [];
  const nomi: Record<number, string> = Object.fromEntries(clienti.map((c) => [c.id, nomeCliente(c) || `Cliente ${c.id}`]));
  const r = await riassunti(righe);
  return {
    righe: righe.map((c) => ({ ...c, cliente: nomi[c.clienteId] ?? "", ...r[c.id] })),
    totale, pagina, perPagina, conteggi,
    relazioni: { clienteId: nomi },
  };
}

export function rotte(app: Express) {
  // ---------- pagina pubblica (QR): registrata qui, quindi prima del fallback della SPA ----------
  app.get("/p/:codice", ah(async (req, res) => {
    const { stato, html } = await htmlPubblico(String(req.params.codice));
    res.status(stato).type("html").setHeader("Cache-Control", "no-cache").send(html);
  }));

  // Il gruppo (opere/materiali) di un costo nuovo segue il tipo quando non è indicato:
  // il predefinito "opere" della risorsa generica altrimenti impedirebbe al gancio di scattare.
  app.post("/api/cantiere_costi", (req, _res, next) => {
    const b = req.body ?? {};
    if (b && typeof b === "object" && b.tipo && (b.gruppo === undefined || b.gruppo === null || b.gruppo === "")) b.gruppo = GRUPPO_COSTO_PREDEFINITO[b.tipo] ?? "opere";
    next();
  });

  // ---------- elenco ----------
  app.get("/api/cantieri", richiedi("cantieri"), ah(async (req, res) => {
    res.json(await elencoCantieri(req));
  }));

  app.get("/api/cantieri/esporta", richiedi("cantieri"), ah(async (req, res) => {
    const r = await elencoCantieri(req, 10000);
    await registra(req, "esporta", "cantieri", null, "Esportazione cantieri");
    await inviaEsportazione(res, "cantieri", [
      { titolo: "N.", valore: (x) => x.id, larghezza: 8 },
      { titolo: "Cantiere", valore: (x) => x.nome, larghezza: 30 },
      { titolo: "Cliente", valore: (x) => x.cliente, larghezza: 25 },
      { titolo: "Indirizzo", valore: (x) => x.indirizzo, larghezza: 35 },
      { titolo: "Stato", valore: (x) => etichetta(STATI_CANTIERE, x.stato) },
      { titolo: "Fase", valore: (x) => x.fase },
      { titolo: "Inizio", valore: (x) => x.dataInizio, tipo: "data" },
      { titolo: "Consegna prevista", valore: (x) => x.dataFinePrevista, tipo: "data" },
      { titolo: "Fine effettiva", valore: (x) => x.dataFineEffettiva, tipo: "data" },
      { titolo: "Subappaltatori", valore: (x) => x.subappaltatori.join(", "), larghezza: 25 },
      { titolo: "Documenti completati", valore: (x) => `${x.documenti.completati}/${x.documenti.totale}` },
      { titolo: "Avanzamento %", valore: (x) => x.avanzamento },
      { titolo: "Giorni di ritardo", valore: (x) => x.giorniRitardo },
      { titolo: "Importo opere", valore: (x) => x.importoOpere, tipo: "euro" },
      { titolo: "Importo materiali", valore: (x) => x.importoMateriali, tipo: "euro" },
    ], r.righe, String(req.query.formato || "xlsx"));
  }));

  // riordino delle card (trascinamento)
  app.post("/api/cantieri/riordina", richiedi("cantieriScrivi"), ah(async (req, res) => {
    const { ids } = z.object({ ids: z.array(z.number().int()).max(2000) }).parse(req.body);
    await db.transaction(async (tx) => {
      for (let i = 0; i < ids.length; i++) await tx.update(schema.cantieri).set({ ordine: i }).where(eq(schema.cantieri.id, ids[i]));
    });
    res.json({ ok: true });
  }));

  // persone assegnabili (utenti, subappaltatori, artigiani, operai): solo i nomi
  app.get("/api/cantieri/persone", richiedi("cantieriScrivi"), ah(async (_req, res) => {
    res.json(await nomiPersone());
  }));

  // ---------- creazione ----------
  app.post("/api/cantieri", richiedi("cantieriScrivi"), ah(async (req, res) => {
    const d = sNuovo.parse(req.body);
    if (!(await cliente(d.clienteId))) throw richiestaErrata("Cliente non trovato.");
    const c = await db.transaction((tx) => creaCantiere(req, { ...d, stato: d.stato ?? "preparazione" } as any, tx));
    const altri: Record<string, unknown> = {};
    for (const k of ["importoOpere", "importoMateriali", "iva", "subappaltatoreId", "whatsappLink", "dataFineEffettiva"] as const) if (d[k] !== undefined && d[k] !== null) altri[k] = d[k];
    if (Object.keys(altri).length) await db.update(schema.cantieri).set(altri).where(eq(schema.cantieri.id, c.id));
    await registra(req, "crea", "cantieri", c.id, `Cantiere: ${c.nome || c.indirizzo || c.id}`);
    res.status(201).json({ id: c.id });
  }));

  // contratto con il modulo preventivi: crea (o restituisce) il cantiere di un preventivo accettato
  app.post("/api/cantieri/da-preventivo/:preventivoId", richiedi("cantieriScrivi"), ah(async (req, res) => {
    const r = await creaDaPreventivo(req, idParam(req, "preventivoId"));
    res.status(r.esistente ? 200 : 201).json({ id: r.id });
  }));

  // ---------- dettaglio ----------
  app.get("/api/cantieri/:id", richiedi("cantieri"), ah(async (req, res) => {
    const c = await cantiereVisibile(req, idParam(req));
    const cl = await cliente(c.clienteId);
    res.json({ ...c, cliente: nomeCliente(cl), _relazioni: { clienteId: { [c.clienteId]: nomeCliente(cl) } } });
  }));

  app.get("/api/cantieri/:id/completo", richiedi("cantieri"), ah(async (req, res) => {
    const c = await cantiereVisibile(req, idParam(req));
    const [cl, praticaR, preventivoR, documenti, cartelle, fasi, assegnazioni, ereditati, persone] = await Promise.all([
      cliente(c.clienteId),
      c.praticaId ? db.select({ id: schema.pratiche.id, titolo: schema.pratiche.titolo, stato: schema.pratiche.stato }).from(schema.pratiche).where(eq(schema.pratiche.id, c.praticaId)) : Promise.resolve([]),
      c.preventivoId ? db.select({ id: schema.preventivi.id, numero: schema.preventivi.numero, oggetto: schema.preventivi.oggetto, stato: schema.preventivi.stato }).from(schema.preventivi).where(eq(schema.preventivi.id, c.preventivoId)) : Promise.resolve([]),
      db.select().from(schema.cantiereDocumenti).where(and(eq(schema.cantiereDocumenti.cantiereId, c.id), isNull(schema.cantiereDocumenti.eliminatoIl))).orderBy(asc(schema.cantiereDocumenti.ordine), asc(schema.cantiereDocumenti.id)),
      db.select().from(schema.cantiereCartelle).where(and(eq(schema.cantiereCartelle.cantiereId, c.id), isNull(schema.cantiereCartelle.eliminatoIl))).orderBy(asc(schema.cantiereCartelle.nome)),
      db.select().from(schema.cantiereFasi).where(and(eq(schema.cantiereFasi.cantiereId, c.id), isNull(schema.cantiereFasi.eliminatoIl))).orderBy(asc(schema.cantiereFasi.ordine), asc(schema.cantiereFasi.inizioPrevisto), asc(schema.cantiereFasi.id)),
      db.select().from(schema.cantiereAssegnazioni).where(and(eq(schema.cantiereAssegnazioni.cantiereId, c.id), isNull(schema.cantiereAssegnazioni.eliminatoIl))).orderBy(asc(schema.cantiereAssegnazioni.tipo), asc(schema.cantiereAssegnazioni.id)),
      allegatiPratica(c.praticaId),
      nomiPersone(),
    ]);
    // file collegati ai documenti
    const idDoc = documenti.map((d) => d.id);
    const allegatiDoc = idDoc.length
      ? await db.select().from(schema.allegati).where(and(eq(schema.allegati.tipoEntita, "cantiere_documenti"), inArray(schema.allegati.idEntita, idDoc), isNull(schema.allegati.eliminatoIl))).orderBy(asc(schema.allegati.creatoIl))
      : [];
    const generali = await db.select().from(schema.allegati).where(and(eq(schema.allegati.tipoEntita, "cantieri"), eq(schema.allegati.idEntita, c.id), isNull(schema.allegati.eliminatoIl))).orderBy(asc(schema.allegati.creatoIl));
    const t = oggi();
    const nomeDi = (tipo: string, id: number) => persone[tipo]?.find((p) => p.id === id);
    const r = (await riassunti([c]))[c.id];
    const scrivi = puo(req.utente!.ruolo, "cantieriScrivi");
    res.json({
      cantiere: c,
      cliente: cl,
      pratica: praticaR[0] ?? null,
      preventivo: preventivoR[0] ?? null,
      documenti: documenti.map((d) => ({ ...d, allegati: allegatiDoc.filter((a) => a.idEntita === d.id) })),
      cartelle,
      fasi: fasi.map((f) => ({ ...f, ritardo: C.giorniRitardo(f.finePrevista, f.fineEffettiva, t) })),
      assegnazioni: assegnazioni.map((a) => ({ ...a, nome: nomeDi(a.tipo, a.refId)?.nome ?? `#${a.refId}`, contatto: a.tipo === "utente" ? null : nomeDi(a.tipo, a.refId)?.extra ?? null })),
      ereditati,
      generali,
      utenti: Object.fromEntries(persone.utente.map((u) => [u.id, u.nome])),
      subappaltatore: c.subappaltatoreId ? nomeDi("subappaltatore", c.subappaltatoreId)?.nome ?? null : null,
      conteggioDocumenti: r.documenti, avanzamento: r.avanzamento, giorniRitardo: r.giorniRitardo, subappaltatori: r.subappaltatori,
      urlPubblico: c.codicePubblico ? urlPubblico(req, c.codicePubblico) : null,
      permessi: { scrivi, economica: puo(req.utente!.ruolo, "economica") },
    });
  }));

  // ---------- modifica / eliminazione ----------
  app.patch("/api/cantieri/:id", richiedi("cantieriScrivi"), ah(async (req, res) => {
    const id = idParam(req);
    const prima = await cantiereVisibile(req, id);
    const d = sModifica.parse(req.body);
    for (const k of Object.keys(d) as (keyof typeof d)[]) if (d[k] === undefined) delete d[k];
    if (d.clienteId === null) delete d.clienteId;
    if (d.clienteId && !(await cliente(d.clienteId))) throw richiestaErrata("Cliente non trovato.");
    for (const k of ["importoOpere", "importoMateriali", "iva"] as const) if (d[k] === null) (d as any)[k] = 0;
    if (d.stato === "chiuso" && prima.stato !== "chiuso" && !prima.dataFineEffettiva && d.dataFineEffettiva === undefined) (d as any).dataFineEffettiva = oggi();
    const [c] = await db.update(schema.cantieri).set({ ...(d as any), modificatoIl: new Date() }).where(eq(schema.cantieri.id, id)).returning();
    const desc = d.stato && d.stato !== prima.stato ? `Stato: ${etichetta(STATI_CANTIERE, d.stato)}` : "Dati del cantiere";
    await registra(req, "modifica", "cantieri", id, `${c.nome || c.indirizzo || `Cantiere ${id}`} - ${desc}`);
    res.json(c);
  }));

  app.delete("/api/cantieri/:id", richiedi("cantieriScrivi"), ah(async (req, res) => {
    const id = idParam(req);
    const c = await cantiereVisibile(req, id);
    await db.update(schema.cantieri).set({ eliminatoIl: new Date() }).where(eq(schema.cantieri.id, id));
    await registra(req, "elimina", "cantieri", id, `Cantiere: ${c.nome || c.indirizzo || id}`);
    res.json({ ok: true });
  }));

  // aggiunge alla checklist le voci dell'elenco base che mancano
  app.post("/api/cantieri/:id/checklist", richiedi("cantieriScrivi"), ah(async (req, res) => {
    const c = await cantiereVisibile(req, idParam(req));
    const n = await completaChecklist(c.id, req.utente!.id);
    if (n) await registra(req, "modifica", "cantieri", c.id, `Checklist: aggiunte ${n} voci`);
    res.json({ aggiunte: n });
  }));

  // ---------- presenze del cantiere (lettura) ----------
  app.get("/api/cantieri/:id/presenze", richiedi("cantieri"), ah(async (req, res) => {
    const c = await cantiereVisibile(req, idParam(req));
    const q = z.object({ dal: giorno.optional(), al: giorno.optional() }).parse(req.query);
    const { elenco, totaleOre, perPersona } = await presenzeCantiere(c.id, q.dal ?? undefined, q.al ?? undefined);
    res.json({ elenco: elenco.slice(0, 500), totaleOre, perPersona, totaleRighe: elenco.length });
  }));

  // ---------- economia (solo Titolare e Amministratore) ----------
  app.get("/api/cantieri/:id/economia", richiedi("economica"), ah(async (req, res) => {
    const c = await cantiereVisibile(req, idParam(req));
    res.json({ cantiere: { id: c.id, importoOpere: c.importoOpere, importoMateriali: c.importoMateriali, iva: c.iva }, ...(await economia(req, c)) });
  }));

  // rate dallo schema predefinito (Impostazioni > Preventivi), calcolate sull'importo aggiornato
  app.post("/api/cantieri/:id/rate/schema", richiedi("economica"), ah(async (req, res) => {
    const c = await cantiereVisibile(req, idParam(req));
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.cantiereRate).where(and(eq(schema.cantiereRate.cantiereId, c.id), isNull(schema.cantiereRate.eliminatoIl)));
    if (n > 0) throw richiestaErrata("Ci sono già delle rate: eliminale prima di applicare lo schema.");
    const e = await economia(req, c);
    const schemaRate = (await leggiConfigPreventivi()).schemaRate;
    if (schemaRate.length) {
      await db.insert(schema.cantiereRate).values(schemaRate.map((r, i) => ({
        cantiereId: c.id, descrizione: r.descrizione, percentuale: r.percentuale, importo: C.importoRata(e.riepilogo.importoAggiornato, r.percentuale), ordine: i, creatoDa: req.utente!.id,
      })));
    }
    await registra(req, "crea", "cantiere_rate", c.id, `Rate dallo schema predefinito (${schemaRate.length})`);
    res.json({ create: schemaRate.length });
  }));

  // ---------- file: scaricamento, zip, email ----------
  /** File che appartengono al cantiere (anche quelli ereditati dalla pratica, che il tecnico non vede altrove). */
  async function fileScelti(c: Cantiere, ids: number[] | null) {
    const tutti = await fileCantiere(c);
    if (!ids) return tutti;
    const scelti = tutti.filter((f) => ids.includes(f.allegato.id));
    if (scelti.length !== new Set(ids).size) throw vietato();
    return scelti;
  }

  app.get("/api/cantieri/:id/file/:allegato", richiedi("cantieri"), ah(async (req, res) => {
    const c = await cantiereVisibile(req, idParam(req));
    const [f] = await fileScelti(c, [idParam(req, "allegato")]);
    const dati = await archivio.leggi(f.allegato.chiave);
    if (!dati) throw nonTrovato("File");
    res.setHeader("Content-Type", f.allegato.tipo || "application/octet-stream");
    res.setHeader("Content-Length", dati.length);
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.setHeader("Content-Disposition", `${req.query.scarica ? "attachment" : "inline"}; filename="${nomeFileSicuro(f.allegato.nome)}"`);
    res.send(dati);
  }));

  app.get("/api/cantieri/:id/zip", richiedi("cantieri"), ah(async (req, res) => {
    const c = await cantiereVisibile(req, idParam(req));
    const ids = typeof req.query.allegati === "string" && req.query.allegati
      ? req.query.allegati.split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0)
      : null;
    const files = await fileScelti(c, ids);
    await registra(req, "esporta", "cantieri", c.id, `Scaricati ${files.length} documenti (zip)`);
    await inviaZip(res, `Documenti ${c.nome || c.indirizzo || `cantiere ${c.id}`}`, files);
  }));

  app.post("/api/cantieri/:id/email", richiedi("cantieri"), ah(async (req, res) => {
    const c = await cantiereVisibile(req, idParam(req));
    const d = schemaInvio.extend({ allegati: z.array(z.number().int()).min(1, "Seleziona almeno un documento").max(50) }).parse(req.body);
    const files = await fileScelti(c, d.allegati);
    const allegati: { nome: string; dati: Buffer; tipo?: string }[] = [];
    let peso = 0;
    for (const f of files) {
      const dati = await archivio.leggi(f.allegato.chiave);
      if (!dati) continue;
      peso += dati.length;
      if (peso > 20 * 1024 * 1024) throw richiestaErrata("I documenti scelti superano 20 MB: usa \"Scarica tutto\" e inviali in più email.");
      allegati.push({ nome: f.allegato.nome, dati, tipo: f.allegato.tipo ?? undefined });
    }
    if (!allegati.length) throw richiestaErrata("Nessun file trovato.");
    await inviaEmail({ a: listaIndirizzi(d.a), cc: listaIndirizzi(d.cc), oggetto: d.oggetto, testo: d.testo, allegati });
    await registra(req, "email", "cantieri", c.id, `Inviati ${allegati.length} documenti a ${d.a}`);
    res.json({ ok: true });
  }));

  // ---------- PDF ----------
  const nomePdf = (c: Cantiere, tipo: string) => `${tipo} ${c.nome || c.indirizzo || `cantiere ${c.id}`}`;

  app.get("/api/cantieri/:id/cartello.pdf", richiedi("cantieri"), ah(async (req, res) => {
    const c = await cantiereVisibile(req, idParam(req));
    if (!c.codicePubblico) throw richiestaErrata("Il cantiere non ha un codice pubblico.");
    inviaPdf(res, await pdfCartello(c, await cliente(c.clienteId), urlPubblico(req, c.codicePubblico)), nomePdf(c, "Cartello"));
  }));

  app.get("/api/cantieri/:id/qr.pdf", richiedi("cantieri"), ah(async (req, res) => {
    const c = await cantiereVisibile(req, idParam(req));
    if (!c.codicePubblico) throw richiestaErrata("Il cantiere non ha un codice pubblico.");
    inviaPdf(res, await pdfQr(c, urlPubblico(req, c.codicePubblico)), nomePdf(c, "QR"));
  }));

  app.get("/api/cantieri/:id/cronoprogramma.pdf", richiedi("cantieri"), ah(async (req, res) => {
    const c = await cantiereVisibile(req, idParam(req));
    const fasi = await db.select().from(schema.cantiereFasi).where(and(eq(schema.cantiereFasi.cantiereId, c.id), isNull(schema.cantiereFasi.eliminatoIl))).orderBy(asc(schema.cantiereFasi.ordine), asc(schema.cantiereFasi.inizioPrevisto), asc(schema.cantiereFasi.id));
    inviaPdf(res, await pdfCronoprogramma(c, await cliente(c.clienteId), fasi), nomePdf(c, "Cronoprogramma"));
  }));

  app.get("/api/cantieri/:id/rapportini.pdf", richiedi("cantieri"), ah(async (req, res) => {
    const c = await cantiereVisibile(req, idParam(req));
    const q = z.object({ dal: giorno.optional(), al: giorno.optional() }).parse(req.query);
    const cond: SQL[] = [eq(schema.rapportini.cantiereId, c.id), isNull(schema.rapportini.eliminatoIl)];
    if (q.dal) cond.push(sql`${schema.rapportini.data} >= ${q.dal}`);
    if (q.al) cond.push(sql`${schema.rapportini.data} <= ${q.al}`);
    const righe = await db.select().from(schema.rapportini).where(and(...cond)).orderBy(asc(schema.rapportini.data), asc(schema.rapportini.id)).limit(500);
    const idAutori = [...new Set(righe.map((r) => r.autoreId).filter((x): x is number => !!x))];
    const autori = idAutori.length ? await db.select({ id: schema.utenti.id, nome: schema.utenti.nome }).from(schema.utenti).where(inArray(schema.utenti.id, idAutori)) : [];
    const ids = righe.map((r) => r.id);
    const foto = ids.length
      ? await db.select().from(schema.allegati).where(and(eq(schema.allegati.tipoEntita, "rapportini"), inArray(schema.allegati.idEntita, ids), isNull(schema.allegati.eliminatoIl), sql`${schema.allegati.tipo} in ('image/jpeg','image/png','image/jpg')`)).orderBy(asc(schema.allegati.creatoIl))
      : [];
    // al massimo 6 foto per rapportino e 80 in tutto, per tenere il PDF leggero
    const MAX_TOT = 80;
    let usate = 0;
    const out: RapportinoPdf[] = [];
    for (const r of righe) {
      const bufs: Buffer[] = [];
      for (const a of foto.filter((f) => f.idEntita === r.id).slice(0, 6)) {
        if (usate >= MAX_TOT) break;
        const b = await archivio.leggi(a.chiave);
        if (b) { bufs.push(b); usate++; }
      }
      out.push({ data: r.data, autore: autori.find((u) => u.id === r.autoreId)?.nome ?? "", testo: r.testo, ore: r.ore, meteo: r.meteo, foto: bufs });
    }
    inviaPdf(res, await pdfRapportini(c, await cliente(c.clienteId), out, q.dal ?? null, q.al ?? null), nomePdf(c, "Rapportini"));
  }));
}
