// Contrattualistica: modelli Word con segnaposto, modelli d'esempio, generazione del contratto da un cantiere.
import type { Express, Request } from "express";
import { and, asc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../../db";
import { archivio, nuovaChiave } from "../../storage";
import { richiedi } from "../../auth";
import { ah, idParam, nonTrovato, registra, richiestaErrata, nomeFileSicuro } from "../../util";
import { caricaFile, salvaAllegato } from "../../routes/allegati";
import { aziendaCompleta } from "../../routes/impostazioni";
import * as F from "../../../shared/formati";
import * as C from "../../../shared/calcoli";
import { SEGNAPOSTO, MODELLI_ESEMPIO, compilaModello, modelloEsempio, verificaModello, type Rata } from "./docx";
import { titoloCantiere } from "./comuni";

const MIME_DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const TIPI = ["appalto", "subappalto"] as const;

function inviaDocx(res: any, dati: Buffer, nomeFile: string) {
  const nome = nomeFileSicuro(nomeFile.endsWith(".docx") ? nomeFile : `${nomeFile}.docx`);
  res.setHeader("Content-Type", MIME_DOCX);
  res.setHeader("Content-Length", dati.length);
  res.setHeader("Content-Disposition", `attachment; filename="${nome}"`);
  res.setHeader("Cache-Control", "no-store");
  res.send(dati);
}

async function leggiModello(id: number) {
  const [t] = await db.select().from(schema.contrattiTemplate).where(and(eq(schema.contrattiTemplate.id, id), isNull(schema.contrattiTemplate.eliminatoIl)));
  if (!t) throw nonTrovato("Modello di contratto");
  const dati = await archivio.leggi(t.chiave);
  if (!dati) throw nonTrovato("File del modello");
  return { t, dati };
}

/** Tutti i dati di un cantiere che possono finire nel contratto. */
export async function datiContratto(cantiereId: number, subappaltatoreId?: number | null) {
  const [c] = await db.select().from(schema.cantieri).where(and(eq(schema.cantieri.id, cantiereId), isNull(schema.cantieri.eliminatoIl)));
  if (!c) throw nonTrovato("Cantiere");
  const [cl] = await db.select().from(schema.clienti).where(eq(schema.clienti.id, c.clienteId));
  const [prev] = c.preventivoId ? await db.select().from(schema.preventivi).where(eq(schema.preventivi.id, c.preventivoId)) : [];
  const rateDb = await db.select().from(schema.cantiereRate)
    .where(and(eq(schema.cantiereRate.cantiereId, c.id), isNull(schema.cantiereRate.eliminatoIl)))
    .orderBy(asc(schema.cantiereRate.ordine), asc(schema.cantiereRate.id));
  const varianti = await db.select().from(schema.cantiereVarianti)
    .where(and(eq(schema.cantiereVarianti.cantiereId, c.id), isNull(schema.cantiereVarianti.eliminatoIl), eq(schema.cantiereVarianti.approvata, true)));
  const costiSub = await db.select().from(schema.cantiereCosti)
    .where(and(eq(schema.cantiereCosti.cantiereId, c.id), isNull(schema.cantiereCosti.eliminatoIl), eq(schema.cantiereCosti.tipo, "subappalto")));
  const subId = subappaltatoreId ?? c.subappaltatoreId;
  const [sub] = subId ? await db.select().from(schema.subappaltatori).where(and(eq(schema.subappaltatori.id, subId), isNull(schema.subappaltatori.eliminatoIl))) : [];
  if (subappaltatoreId && !sub) throw nonTrovato("Subappaltatore");
  const a = await aziendaCompleta();

  const appalto = C.arrotonda(Number(c.importoOpere) + Number(c.importoMateriali));
  const totVarianti = C.arrotonda(varianti.reduce((t, v) => t + Number(v.importo), 0));
  const aggiornato = C.arrotonda(appalto + totVarianti);
  const iva = C.arrotonda(aggiornato * Number(c.iva) / 100);
  const subappalto = C.arrotonda(costiSub.reduce((t, x) => t + Number(x.previsto || x.effettivo || 0), 0));

  let rate: Rata[] = rateDb.map((r, i) => ({
    numero: String(i + 1),
    descrizione: r.descrizione,
    percentuale: r.percentuale !== null ? F.perc(r.percentuale) : "",
    importo: F.euro(r.importo),
    data_prevista: F.data(r.dataPrevista),
  }));
  if (!rate.length && prev?.rate?.length) {
    rate = prev.rate.map((r, i) => ({
      numero: String(i + 1),
      descrizione: r.descrizione,
      percentuale: F.perc(r.percentuale),
      importo: F.euro(C.importoRata(appalto, r.percentuale)),
      data_prevista: "",
    }));
  }
  const oggi = C.oggiRoma();
  const v = (x: unknown) => (x === null || x === undefined ? "" : String(x));
  const dati: Record<string, string> = {
    azienda_ragione_sociale: v(a.ragioneSociale), azienda_piva: v(a.piva), azienda_codice_fiscale: v(a.codiceFiscale), azienda_rea: v(a.rea),
    azienda_sede_legale: v(a.sedeLegale), azienda_sede_operativa: v(a.sedeOperativa), azienda_telefono: v(a.telefono), azienda_email: v(a.email),
    azienda_pec: v(a.pec), azienda_iban: v(a.iban), azienda_legale_rappresentante: v(a.legaleRappresentante),
    cliente_nome: F.nomeCliente(cl), cliente_codice_fiscale: v(cl?.codiceFiscale), cliente_piva: v(cl?.piva), cliente_indirizzo: F.indirizzo(cl),
    cliente_email: v(cl?.email), cliente_cellulare: v(cl?.cellulare),
    cantiere_nome: titoloCantiere(c), cantiere_indirizzo: v(c.indirizzo), cantiere_data_inizio: F.data(c.dataInizio), cantiere_data_fine_prevista: F.data(c.dataFinePrevista),
    preventivo_numero: v(prev?.numero), preventivo_data: F.data(prev?.data ?? null), preventivo_oggetto: v(prev?.oggetto), tempi_esecuzione: v(prev?.tempiEsecuzione),
    importo_opere: F.euro(c.importoOpere), importo_materiali: F.euro(c.importoMateriali), importo_appalto: F.euro(appalto), importo_varianti: F.euro(totVarianti),
    importo_aggiornato: F.euro(aggiornato), iva_percentuale: F.perc(c.iva), importo_iva: F.euro(iva), importo_totale: F.euro(C.arrotonda(aggiornato + iva)),
    importo_subappalto: subappalto ? F.euro(subappalto) : "",
    rate_testo: rate.map((r) => `${r.numero}. ${r.descrizione}: ${r.percentuale ? `${r.percentuale} pari a ` : ""}${r.importo}${r.data_prevista ? `, entro il ${r.data_prevista}` : ""}`).join("\n"),
    numero_rate: String(rate.length),
    data_oggi: F.data(oggi), anno: oggi.slice(0, 4),
    sub_ragione_sociale: v(sub?.ragioneSociale), sub_piva: v(sub?.piva), sub_sede_legale: v(sub?.sedeLegale), sub_rea: v(sub?.rea),
    sub_registro_imprese: v(sub?.registroImprese), sub_email: v(sub?.email), sub_pec: v(sub?.pec), sub_telefono: v(sub?.telefono), sub_iban: v(sub?.iban),
    sub_legale_rappresentante: v(sub?.legaleRappresentante), sub_cf_legale_rappresentante: v(sub?.cfLegaleRappresentante), sub_lavorazioni: v(sub?.lavorazioni),
  };
  return { dati, rate, cantiere: c, sub };
}

export function rotteContratti(app: Express) {
  app.get("/api/contratti/segnaposto", richiedi("amministrazione"), (_req, res) => res.json(SEGNAPOSTO));

  app.get("/api/contratti/template", richiedi("amministrazione"), ah(async (_req, res) => {
    res.json(await db.select().from(schema.contrattiTemplate).where(isNull(schema.contrattiTemplate.eliminatoIl)).orderBy(asc(schema.contrattiTemplate.tipo), asc(schema.contrattiTemplate.nome)));
  }));

  // caricamento di un modello .docx (controllato prima di salvarlo)
  app.post("/api/contratti/template", richiedi("amministrazione"), caricaFile("file", 1), ah(async (req, res) => {
    const b = z.object({ nome: z.string().max(200).optional(), tipo: z.enum(TIPI).default("appalto") }).parse(req.body);
    const f = (req.files as Express.Multer.File[] | undefined)?.[0];
    if (!f) throw richiestaErrata("Scegli il file Word (.docx) del modello.");
    const nomeFile = Buffer.from(f.originalname, "latin1").toString("utf8");
    if (!/\.docx$/i.test(nomeFile)) throw richiestaErrata("Il modello deve essere un file Word .docx (i vecchi .doc non sono supportati: aprilo in Word e salvalo come .docx).");
    const { segnaposto } = verificaModello(f.buffer);
    const chiave = nuovaChiave("contratti", nomeFile);
    await archivio.salva(chiave, f.buffer, MIME_DOCX);
    const [t] = await db.insert(schema.contrattiTemplate).values({
      nome: (b.nome || nomeFile.replace(/\.docx$/i, "")).slice(0, 200), tipo: b.tipo, chiave, nomeFile: nomeFileSicuro(nomeFile), creatoDa: req.utente!.id,
    }).returning();
    await registra(req, "crea", "contratti_template", t.id, `Modello di contratto: ${t.nome}`);
    res.status(201).json({ ...t, segnaposto });
  }));

  app.patch("/api/contratti/template/:id", richiedi("amministrazione"), ah(async (req, res) => {
    const id = idParam(req);
    const d = z.object({ nome: z.string().min(1).max(200).optional(), tipo: z.enum(TIPI).optional() }).parse(req.body);
    const [t] = await db.update(schema.contrattiTemplate).set({ ...d, modificatoIl: new Date() })
      .where(and(eq(schema.contrattiTemplate.id, id), isNull(schema.contrattiTemplate.eliminatoIl))).returning();
    if (!t) throw nonTrovato("Modello di contratto");
    await registra(req, "modifica", "contratti_template", id, `Modello di contratto: ${t.nome}`);
    res.json(t);
  }));

  app.delete("/api/contratti/template/:id", richiedi("amministrazione"), ah(async (req, res) => {
    const id = idParam(req);
    const [t] = await db.update(schema.contrattiTemplate).set({ eliminatoIl: new Date() })
      .where(and(eq(schema.contrattiTemplate.id, id), isNull(schema.contrattiTemplate.eliminatoIl))).returning();
    if (!t) throw nonTrovato("Modello di contratto");
    await registra(req, "elimina", "contratti_template", id, `Modello di contratto: ${t.nome}`);
    res.json({ ok: true });
  }));

  app.get("/api/contratti/template/:id/file", richiedi("amministrazione"), ah(async (req, res) => {
    const { t, dati } = await leggiModello(idParam(req));
    inviaDocx(res, dati, t.nomeFile || t.nome);
  }));

  // modelli d'esempio neutri
  app.get("/api/contratti/esempio", richiedi("amministrazione"), ah(async (req, res) => {
    const m = modelloEsempio(String(req.query.tipo ?? "appalto"));
    inviaDocx(res, m.dati, m.file);
  }));

  app.post("/api/contratti/esempio", richiedi("amministrazione"), ah(async (req, res) => {
    const { tipo } = z.object({ tipo: z.enum(TIPI) }).parse(req.body);
    const m = modelloEsempio(tipo);
    verificaModello(m.dati);
    const chiave = nuovaChiave("contratti", m.file);
    await archivio.salva(chiave, m.dati, MIME_DOCX);
    const [t] = await db.insert(schema.contrattiTemplate).values({ nome: MODELLI_ESEMPIO[tipo].nome, tipo, chiave, nomeFile: m.file, creatoDa: req.utente!.id }).returning();
    await registra(req, "crea", "contratti_template", t.id, `Modello d'esempio: ${t.nome}`);
    res.status(201).json(t);
  }));

  // anteprima dei valori che verranno inseriti
  app.get("/api/contratti/dati", richiedi("amministrazione"), ah(async (req, res) => {
    const q = z.object({ cantiereId: z.coerce.number().int().positive(), subappaltatoreId: z.coerce.number().int().positive().optional() }).parse(req.query);
    const { dati, rate } = await datiContratto(q.cantiereId, q.subappaltatoreId);
    res.json({ dati, rate });
  }));

  // generazione del contratto compilato
  app.post("/api/contratti/genera", richiedi("amministrazione"), ah(async (req: Request, res) => {
    const b = z.object({
      templateId: z.number().int().positive(),
      cantiereId: z.number().int().positive(),
      subappaltatoreId: z.number().int().positive().nullable().optional(),
      salvaNelCantiere: z.boolean().optional(),
    }).parse(req.body);
    const { t, dati: modello } = await leggiModello(b.templateId);
    const { dati, rate, cantiere, sub } = await datiContratto(b.cantiereId, b.subappaltatoreId);
    if (t.tipo === "subappalto" && !sub) throw richiestaErrata("Per un contratto di subappalto scegli il subappaltatore (oppure indicalo sul cantiere).");
    const buf = compilaModello(modello, dati, rate);
    const nome = `Contratto ${t.tipo === "subappalto" ? `subappalto ${sub?.ragioneSociale ?? ""}` : "appalto"} - ${titoloCantiere(cantiere)}`.replace(/\s+/g, " ").trim();
    if (b.salvaNelCantiere) {
      await salvaAllegato(req, { originalname: Buffer.from(`${nome}.docx`, "utf8").toString("latin1"), buffer: buf, mimetype: MIME_DOCX, size: buf.length } as Express.Multer.File, "cantieri", cantiere.id, "contratto");
    }
    await registra(req, "genera", "contratti_template", t.id, `Contratto generato per ${titoloCantiere(cantiere)}${b.salvaNelCantiere ? " (salvato nei file del cantiere)" : ""}`);
    inviaDocx(res, buf, nome);
  }));
}
