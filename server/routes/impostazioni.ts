// Impostazioni: dati aziendali, immagini (logo, firme), preventivi, stampe, email, utenti, elenchi.
import type { Express } from "express";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../db";
import { archivio, nuovaChiave } from "../storage";
import { richiedi, controllaNuovaPassword, hashPassword } from "../auth";
import { ah, idParam, nonTrovato, registra, vietato, richiestaErrata, ErroreHttp } from "../util";
import { caricaFile } from "./allegati";
import { cifra, inviaEmail, impostazioniAzienda, type ConfigEmail } from "../email";
import { configPreventivi, configStampa } from "../../shared/config";
import { RUOLI } from "../../shared/permessi";
import { TESTI_EMAIL_PREDEFINITI, TIPI_STAMPA } from "../../shared/costanti";

const CAMPI_AZIENDA = [
  "ragioneSociale", "piva", "codiceFiscale", "codiceUnivoco", "rea", "sedeLegale", "sedeOperativa", "telefono", "email",
  "emailAmministrazione", "emailOrdini", "emailAvvisi", "emailCommercialista", "pec", "referenteOrdini",
  "legaleRappresentante", "rspp", "iban", "magazzini", "sitoWeb",
] as const;

const IMMAGINI: Record<string, "logoChiave" | "firmaChiave" | "firmaPosChiave" | "firmaPscChiave"> = {
  logo: "logoChiave", firma: "firmaChiave", firmaPos: "firmaPosChiave", firmaPsc: "firmaPscChiave",
};

export async function aziendaCompleta() {
  let a = await impostazioniAzienda();
  if (!a) [a] = await db.insert(schema.impostazioniAzienda).values({}).returning();
  return a;
}

export async function leggiConfigPreventivi() {
  const a = await aziendaCompleta();
  return configPreventivi(a.preventivi as any);
}

export async function leggiConfigStampa(tipo: string) {
  const [r] = await db.select().from(schema.impostazioniStampe).where(eq(schema.impostazioniStampe.tipo, tipo));
  return configStampa(tipo, r?.config as any);
}

/** Logo come buffer (caricato dalle impostazioni o quello predefinito). */
export async function immagineAzienda(tipo: keyof typeof IMMAGINI): Promise<Buffer | null> {
  const a = await aziendaCompleta();
  const k = a[IMMAGINI[tipo]];
  if (!k) return null;
  return archivio.leggi(k);
}

export function rotteImpostazioni(app: Express) {
  // dati pubblici minimi (pagina di accesso)
  app.get("/api/pubblico/azienda", ah(async (_req, res) => {
    const a = await aziendaCompleta();
    res.json({ ragioneSociale: a.ragioneSociale, logo: !!a.logoChiave });
  }));

  app.get("/api/logo", ah(async (_req, res) => {
    const dati = await immagineAzienda("logo");
    if (!dati) return res.redirect("/logo.png");
    res.setHeader("Content-Type", "image/png");
    res.setHeader("Cache-Control", "public, max-age=300");
    res.send(dati);
  }));

  // dati aziendali leggibili da tutti gli utenti collegati
  app.get("/api/azienda", richiedi(), ah(async (_req, res) => {
    const a = await aziendaCompleta();
    const out: Record<string, unknown> = { id: a.id, logoCaricato: !!a.logoChiave };
    for (const k of CAMPI_AZIENDA) out[k] = a[k];
    for (const [nome, col] of Object.entries(IMMAGINI)) out[`${nome}Caricato`] = !!a[col];
    out.preventivi = configPreventivi(a.preventivi as any);
    res.json(out);
  }));

  app.patch("/api/azienda", richiedi("impostazioni"), ah(async (req, res) => {
    const forma = Object.fromEntries(CAMPI_AZIENDA.map((k) => [k, z.string().max(2000).nullable().optional()]));
    const d = z.object(forma).parse(req.body);
    const a = await aziendaCompleta();
    await db.update(schema.impostazioniAzienda).set({ ...d, modificatoIl: new Date() }).where(eq(schema.impostazioniAzienda.id, a.id));
    await registra(req, "modifica", "impostazioni", a.id, "Dati aziendali");
    res.json({ ok: true });
  }));

  app.post("/api/azienda/immagine/:tipo", richiedi("impostazioni"), caricaFile("file", 1), ah(async (req, res) => {
    const col = IMMAGINI[req.params.tipo];
    if (!col) throw richiestaErrata("Tipo di immagine non valido.");
    const f = (req.files as Express.Multer.File[])?.[0];
    if (!f || !/^image\/(png|jpe?g)$/.test(f.mimetype)) throw richiestaErrata("Carica un'immagine PNG o JPG.");
    const a = await aziendaCompleta();
    const chiave = nuovaChiave("azienda", f.originalname);
    await archivio.salva(chiave, f.buffer, f.mimetype);
    if (a[col]) await archivio.elimina(a[col]!).catch(() => {});
    await db.update(schema.impostazioniAzienda).set({ [col]: chiave, modificatoIl: new Date() }).where(eq(schema.impostazioniAzienda.id, a.id));
    await registra(req, "modifica", "impostazioni", a.id, `Immagine: ${req.params.tipo}`);
    res.json({ ok: true });
  }));

  app.get("/api/azienda/immagine/:tipo", richiedi(), ah(async (req, res) => {
    const t = req.params.tipo as keyof typeof IMMAGINI;
    if (!IMMAGINI[t]) throw richiestaErrata("Tipo di immagine non valido.");
    const dati = await immagineAzienda(t);
    if (!dati) throw nonTrovato("Immagine");
    res.setHeader("Content-Type", "image/png");
    res.send(dati);
  }));

  app.delete("/api/azienda/immagine/:tipo", richiedi("impostazioni"), ah(async (req, res) => {
    const col = IMMAGINI[req.params.tipo];
    if (!col) throw richiestaErrata("Tipo di immagine non valido.");
    const a = await aziendaCompleta();
    if (a[col]) await archivio.elimina(a[col]!).catch(() => {});
    await db.update(schema.impostazioniAzienda).set({ [col]: null }).where(eq(schema.impostazioniAzienda.id, a.id));
    res.json({ ok: true });
  }));

  // ---------- preventivi ----------
  app.get("/api/impostazioni/preventivi", richiedi(), ah(async (_req, res) => {
    res.json(await leggiConfigPreventivi());
  }));
  app.put("/api/impostazioni/preventivi", richiedi("impostazioni"), ah(async (req, res) => {
    const d = z.object({
      prefisso: z.string().max(20), cifre: z.number().int().min(1).max(8), partenza: z.number().int().min(1),
      conAnno: z.boolean(), ivaPredefinita: z.number().min(0).max(100), validita: z.number().int().min(0).max(3650),
      prezziSub: z.boolean(), infissi: z.boolean(), minimoInfissi: z.number().min(0), misureParziali: z.boolean(),
      schemaRate: z.array(z.object({ descrizione: z.string().max(200), percentuale: z.number() })).max(20),
      mappaLavorazioni: z.record(z.string(), z.number().int().nullable()),
      giorniFermo: z.number().int().min(1).max(365), prefissoOrdini: z.string().max(20),
    }).partial().parse(req.body);
    const a = await aziendaCompleta();
    const nuovo = { ...configPreventivi(a.preventivi as any), ...d };
    await db.update(schema.impostazioniAzienda).set({ preventivi: nuovo as any }).where(eq(schema.impostazioniAzienda.id, a.id));
    await registra(req, "modifica", "impostazioni", a.id, "Impostazioni preventivi");
    res.json(nuovo);
  }));

  // ---------- stampe ----------
  app.get("/api/impostazioni/stampe/:tipo", richiedi(), ah(async (req, res) => {
    if (!TIPI_STAMPA.some((t) => t.valore === req.params.tipo)) throw richiestaErrata("Tipo di stampa non valido.");
    res.json(await leggiConfigStampa(req.params.tipo));
  }));
  app.put("/api/impostazioni/stampe/:tipo", richiedi("impostazioni"), ah(async (req, res) => {
    const tipo = req.params.tipo;
    if (!TIPI_STAMPA.some((t) => t.valore === tipo)) throw richiestaErrata("Tipo di stampa non valido.");
    const d = z.object({
      logo: z.boolean(), posizioneLogo: z.enum(["sinistra", "centro", "destra"]), colore: z.string().regex(/^#[0-9a-fA-F]{6}$/),
      intestazione: z.string().max(2000), piePagina: z.string().max(2000), introduzione: z.string().max(5000),
      condizioni: z.string().max(20000), noteLegali: z.string().max(10000), firma: z.boolean(), firmaAzienda: z.boolean(),
      colonne: z.object({ codice: z.boolean(), um: z.boolean(), quantita: z.boolean(), prezzo: z.boolean(), totale: z.boolean() }).partial(),
      soloTotaliSezione: z.boolean(), mostraSconto: z.boolean(),
    }).partial().parse(req.body);
    const config = configStampa(tipo, { ...(await leggiConfigStampa(tipo)), ...d } as any);
    await db.insert(schema.impostazioniStampe).values({ tipo, config: config as any }).onConflictDoUpdate({
      target: schema.impostazioniStampe.tipo, set: { config: config as any, modificatoIl: new Date() },
    });
    await registra(req, "modifica", "impostazioni", null, `Stampa: ${tipo}`);
    res.json(config);
  }));

  // ---------- email ----------
  app.get("/api/impostazioni/email", richiedi("impostazioni"), ah(async (_req, res) => {
    const a = await aziendaCompleta();
    const c = (a.configEmail ?? {}) as ConfigEmail;
    const testi: Record<string, any> = {};
    for (const [k, v] of Object.entries(TESTI_EMAIL_PREDEFINITI)) {
      testi[k] = { ...v, ...((a.testiEmail as any)?.[k] ?? {}), etichetta: v.etichetta };
    }
    res.json({
      host: c.host ?? "", porta: c.porta ?? 587, sicuro: c.sicuro ?? false, utente: c.utente ?? "",
      mittente: c.mittente ?? "", nomeMittente: c.nomeMittente ?? "", passwordImpostata: !!c.passwordCifrata, testi,
    });
  }));

  app.put("/api/impostazioni/email", richiedi("impostazioni"), ah(async (req, res) => {
    const d = z.object({
      host: z.string().max(200), porta: z.number().int().min(1).max(65535), sicuro: z.boolean(), utente: z.string().max(200),
      password: z.string().max(500).optional(), mittente: z.string().max(200), nomeMittente: z.string().max(200),
      testi: z.record(z.string(), z.object({ oggetto: z.string().max(500), testo: z.string().max(10000) })).optional(),
    }).partial().parse(req.body);
    const a = await aziendaCompleta();
    const c = { ...((a.configEmail ?? {}) as ConfigEmail) };
    for (const k of ["host", "porta", "sicuro", "utente", "mittente", "nomeMittente"] as const) if (d[k] !== undefined) (c as any)[k] = d[k];
    if (d.password) c.passwordCifrata = cifra(d.password);
    const set: any = { configEmail: c };
    if (d.testi) set.testiEmail = { ...((a.testiEmail as any) ?? {}), ...d.testi };
    await db.update(schema.impostazioniAzienda).set(set).where(eq(schema.impostazioniAzienda.id, a.id));
    await registra(req, "modifica", "impostazioni", a.id, "Impostazioni email");
    res.json({ ok: true });
  }));

  app.post("/api/impostazioni/email/prova", richiedi("impostazioni"), ah(async (req, res) => {
    const { a } = z.object({ a: z.string().email("Indirizzo email non valido") }).parse(req.body);
    await inviaEmail({ a, oggetto: "Prova di invio dal gestionale", testo: "Se leggi questo messaggio, l'invio delle email funziona." });
    res.json({ ok: true });
  }));

  // ---------- utenti ----------
  const pubblico = (u: typeof schema.utenti.$inferSelect) => ({
    id: u.id, nome: u.nome, telefono: u.telefono, ruolo: u.ruolo, attivo: u.attivo, ultimoAccesso: u.ultimoAccesso, creatoIl: u.creatoIl,
  });

  // elenco breve (per scegliere commerciali e tecnici): visibile a tutti gli utenti collegati
  app.get("/api/utenti/elenco", richiedi(), ah(async (_req, res) => {
    const r = await db.select({ id: schema.utenti.id, nome: schema.utenti.nome, ruolo: schema.utenti.ruolo })
      .from(schema.utenti).where(and(eq(schema.utenti.attivo, true), isNull(schema.utenti.eliminatoIl))).orderBy(asc(schema.utenti.nome));
    res.json(r);
  }));

  app.get("/api/utenti", richiedi("utenti"), ah(async (_req, res) => {
    const r = await db.select().from(schema.utenti).where(isNull(schema.utenti.eliminatoIl)).orderBy(asc(schema.utenti.nome));
    res.json(r.map(pubblico));
  }));

  const ruolo = z.enum(RUOLI);
  app.post("/api/utenti", richiedi("utenti"), ah(async (req, res) => {
    const d = z.object({ nome: z.string().min(1).max(100), telefono: z.string().max(40).nullable().optional(), ruolo, password: z.string().max(200) }).parse(req.body);
    if (d.ruolo === "titolare" && req.utente!.ruolo !== "titolare") throw vietato();
    await controllaNuovaPassword(d.password);
    const [u] = await db.insert(schema.utenti).values({
      nome: d.nome, telefono: d.telefono ?? null, ruolo: d.ruolo, passwordHash: await hashPassword(d.password), creatoDa: req.utente!.id,
    }).returning();
    await registra(req, "crea", "utenti", u.id, `Utente: ${u.nome} (${u.ruolo})`);
    res.status(201).json(pubblico(u));
  }));

  async function utenteModificabile(req: any, id: number) {
    const [u] = await db.select().from(schema.utenti).where(and(eq(schema.utenti.id, id), isNull(schema.utenti.eliminatoIl)));
    if (!u) throw nonTrovato("Utente");
    if (u.ruolo === "titolare" && req.utente.ruolo !== "titolare") throw new ErroreHttp(403, "Solo il Titolare può modificare il Titolare.");
    return u;
  }

  async function restaUnTitolare(escludiId: number) {
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.utenti)
      .where(and(eq(schema.utenti.ruolo, "titolare"), eq(schema.utenti.attivo, true), isNull(schema.utenti.eliminatoIl), sql`${schema.utenti.id} <> ${escludiId}`));
    return n > 0;
  }

  app.patch("/api/utenti/:id", richiedi("utenti"), ah(async (req, res) => {
    const id = idParam(req);
    const u = await utenteModificabile(req, id);
    const d = z.object({ nome: z.string().min(1).max(100), telefono: z.string().max(40).nullable(), ruolo, attivo: z.boolean() }).partial().parse(req.body);
    if (d.ruolo === "titolare" && req.utente!.ruolo !== "titolare") throw vietato();
    if (u.ruolo === "titolare" && (d.attivo === false || (d.ruolo && d.ruolo !== "titolare")) && !(await restaUnTitolare(id))) {
      throw new ErroreHttp(400, "Deve restare almeno un Titolare attivo.");
    }
    const [r] = await db.update(schema.utenti).set({ ...d, modificatoIl: new Date() }).where(eq(schema.utenti.id, id)).returning();
    await registra(req, "modifica", "utenti", id, `Utente: ${r.nome}${d.attivo === false ? " (revocato)" : ""}`);
    res.json(pubblico(r));
  }));

  app.post("/api/utenti/:id/password", richiedi("utenti"), ah(async (req, res) => {
    const id = idParam(req);
    await utenteModificabile(req, id);
    const { password } = z.object({ password: z.string().max(200) }).parse(req.body);
    await controllaNuovaPassword(password, id);
    await db.update(schema.utenti).set({ passwordHash: await hashPassword(password), primoAccesso: true, modificatoIl: new Date() }).where(eq(schema.utenti.id, id));
    await registra(req, "modifica", "utenti", id, "Password reimpostata");
    res.json({ ok: true });
  }));

  app.delete("/api/utenti/:id", richiedi("utenti"), ah(async (req, res) => {
    const id = idParam(req);
    const u = await utenteModificabile(req, id);
    if (id === req.utente!.id) throw new ErroreHttp(400, "Non puoi eliminare il tuo utente.");
    if (u.ruolo === "titolare" && !(await restaUnTitolare(id))) throw new ErroreHttp(400, "Deve restare almeno un Titolare attivo.");
    await db.update(schema.utenti).set({ eliminatoIl: new Date(), attivo: false }).where(eq(schema.utenti.id, id));
    await registra(req, "elimina", "utenti", id, `Utente: ${u.nome}`);
    res.json({ ok: true });
  }));

  // ---------- elenchi: tutti in una volta ----------
  app.get("/api/elenchi-tutti", richiedi(), ah(async (_req, res) => {
    const r = await db.select().from(schema.elenchi).where(isNull(schema.elenchi.eliminatoIl)).orderBy(asc(schema.elenchi.ordine), asc(schema.elenchi.id));
    const out: Record<string, { id: number; valore: string; etichetta: string; extra: any }[]> = {};
    for (const x of r) (out[x.elenco] ??= []).push({ id: x.id, valore: x.valore, etichetta: x.etichetta, extra: x.extra });
    res.json(out);
  }));

  // ---------- dati di esempio ----------
  app.post("/api/impostazioni/svuota-esempi", richiedi("impostazioni"), ah(async (req, res) => {
    const r = await db.delete(schema.prezzarioVoci).where(eq(schema.prezzarioVoci.esempio, true)).returning({ id: schema.prezzarioVoci.id });
    await registra(req, "elimina", "prezzario_voci", null, `Eliminati ${r.length} dati di esempio`);
    res.json({ eliminati: r.length });
  }));
}
