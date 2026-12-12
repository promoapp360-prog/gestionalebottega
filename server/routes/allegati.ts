// File allegati a qualunque entità. Salvati nell'archivio (Object Storage), scaricabili solo da utenti collegati.
import type { Express, Request } from "express";
import multer from "multer";
import { and, asc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../db";
import { archivio, nuovaChiave } from "../storage";
import { richiedi } from "../auth";
import { ah, idParam, nonTrovato, registra, vietato, richiestaErrata, nomeFileSicuro } from "../util";
import { RISORSE } from "../../shared/risorse";
import { puo, type Permesso } from "../../shared/permessi";
import { puoVedereCantiere } from "../crud";
import { clienteVisibile, praticaVisibile } from "../moduli/clienti/ambito";

export const MAX_MB = 50;
const TIPI_AMMESSI = /^(image\/|audio\/|video\/|application\/pdf|text\/(plain|csv)|application\/(vnd\.openxmlformats|vnd\.ms-excel|msword|vnd\.oasis|zip|x-zip|octet-stream))/;
const ESTENSIONI_AMMESSE = /\.(jpe?g|png|gif|webp|heic|heif|pdf|mp3|m4a|aac|ogg|oga|opus|wav|webm|mp4|mov|3gp|txt|csv|xlsx?|docx?|odt|ods|zip|dwg|dxf)$/i;

export const caricamento = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_MB * 1024 * 1024, files: 10 },
  fileFilter: (_req, file, cb) => {
    if (TIPI_AMMESSI.test(file.mimetype) && ESTENSIONI_AMMESSE.test(file.originalname)) cb(null, true);
    else cb(new Error("TIPO_NON_AMMESSO"));
  },
});

/** Converte l'errore del filtro in un messaggio chiaro. */
export function caricaFile(campo = "file", max = 10) {
  const mw = caricamento.array(campo, max);
  return (req: any, res: any, next: any) =>
    mw(req, res, (err: any) => {
      if (err?.message === "TIPO_NON_AMMESSO") return next(richiestaErrata("Tipo di file non ammesso."));
      next(err);
    });
}

// permessi per tipo di entità (lettura, scrittura)
const PERMESSI_ENTITA: Record<string, [Permesso, Permesso]> = {
  pratiche: ["pratiche", "pratiche"],
  sopralluoghi: ["sopralluoghi", "sopralluoghi"],
  preventivi: ["preventiviLeggi", "preventiviScrivi"],
  cantieri: ["cantieri", "cantieri"],
  ordini: ["ordini", "ordini"],
  selezioni_materiali: ["ordini", "ordini"],
  azienda: ["impostazioni", "impostazioni"],
};

export function permessiEntita(tipo: string): [Permesso, Permesso] | null {
  if (PERMESSI_ENTITA[tipo]) return PERMESSI_ENTITA[tipo];
  const d = RISORSE[tipo];
  if (d) return [d.leggi, d.scrivi];
  return null;
}

/** Il cantiere a cui appartiene un'entità (per limitare i tecnici di cantiere). */
async function cantiereDi(tipo: string, id: number): Promise<number | null> {
  if (tipo === "cantieri") return id;
  const tab: any = { cantiere_documenti: schema.cantiereDocumenti, rapportini: schema.rapportini, cantiere_costi: schema.cantiereCosti }[tipo];
  if (!tab) return null;
  const [r] = await db.select({ c: tab.cantiereId }).from(tab).where(eq(tab.id, id));
  return r?.c ?? null;
}

export async function controllaAccessoEntita(req: Request, tipo: string, id: number, scrittura: boolean) {
  const p = permessiEntita(tipo);
  if (!p) throw richiestaErrata("Tipo di elemento non valido.");
  if (!puo(req.utente!.ruolo, scrittura ? p[1] : p[0])) throw vietato();
  if (req.utente!.ruolo === "tecnico_cantiere") {
    const c = await cantiereDi(tipo, id);
    if (c !== null && !(await puoVedereCantiere(req, c))) throw vietato();
  }
  // il Commerciale vede solo i file di clienti, pratiche, sopralluoghi e preventivi propri
  if (req.utente!.ruolo === "commerciale") {
    if (tipo === "clienti") await clienteVisibile(req, id);
    else if (tipo === "pratiche") await praticaVisibile(req, id);
    else if (tipo === "sopralluoghi") {
      const [s] = await db.select({ p: schema.sopralluoghi.praticaId }).from(schema.sopralluoghi).where(eq(schema.sopralluoghi.id, id));
      if (!s) throw nonTrovato("Sopralluogo");
      await praticaVisibile(req, s.p);
    } else if (tipo === "preventivi") {
      const [p] = await db.select({ pr: schema.preventivi.praticaId, cl: schema.preventivi.clienteId }).from(schema.preventivi).where(eq(schema.preventivi.id, id));
      if (!p) throw nonTrovato("Preventivo");
      if (p.pr) await praticaVisibile(req, p.pr);
      else await clienteVisibile(req, p.cl);
    }
  }
}

export async function salvaAllegato(
  req: Request,
  f: Express.Multer.File,
  tipoEntita: string,
  idEntita: number,
  categoria?: string | null,
  descrizione?: string | null,
) {
  const nome = Buffer.from(f.originalname, "latin1").toString("utf8");
  const chiave = nuovaChiave(tipoEntita, nome);
  await archivio.salva(chiave, f.buffer, f.mimetype);
  const [a] = await db
    .insert(schema.allegati)
    .values({ tipoEntita, idEntita, categoria: categoria ?? null, descrizione: descrizione ?? null, chiave, nome: nomeFileSicuro(nome), tipo: f.mimetype, dimensione: f.size, creatoDa: req.utente!.id })
    .returning();
  return a;
}

export function rotteAllegati(app: Express) {
  app.get("/api/allegati", richiedi(), ah(async (req, res) => {
    const q = z.object({ tipoEntita: z.string(), idEntita: z.coerce.number().int(), categoria: z.string().optional() }).parse(req.query);
    await controllaAccessoEntita(req, q.tipoEntita, q.idEntita, false);
    const cond = [eq(schema.allegati.tipoEntita, q.tipoEntita), eq(schema.allegati.idEntita, q.idEntita), isNull(schema.allegati.eliminatoIl)];
    if (q.categoria) cond.push(eq(schema.allegati.categoria, q.categoria));
    res.json(await db.select().from(schema.allegati).where(and(...cond)).orderBy(asc(schema.allegati.creatoIl)));
  }));

  app.post("/api/allegati", richiedi(), caricaFile(), ah(async (req, res) => {
    const b = z.object({ tipoEntita: z.string(), idEntita: z.coerce.number().int(), categoria: z.string().optional(), descrizione: z.string().optional() }).parse(req.body);
    await controllaAccessoEntita(req, b.tipoEntita, b.idEntita, true);
    const files = (req.files as Express.Multer.File[]) ?? [];
    if (!files.length) throw richiestaErrata("Nessun file ricevuto.");
    const out = [];
    for (const f of files) out.push(await salvaAllegato(req, f, b.tipoEntita, b.idEntita, b.categoria, b.descrizione));
    await registra(req, "crea", "allegati", out[0].id, `Caricati ${out.length} file su ${b.tipoEntita} ${b.idEntita}`);
    res.status(201).json(out);
  }));

  app.patch("/api/allegati/:id", richiedi(), ah(async (req, res) => {
    const id = idParam(req);
    const [a] = await db.select().from(schema.allegati).where(eq(schema.allegati.id, id));
    if (!a || a.eliminatoIl) throw nonTrovato("File");
    await controllaAccessoEntita(req, a.tipoEntita, a.idEntita, true);
    const d = z.object({ nome: z.string().min(1).max(200).optional(), descrizione: z.string().max(1000).nullable().optional(), categoria: z.string().nullable().optional() }).parse(req.body);
    const [r] = await db.update(schema.allegati).set({ ...d, modificatoIl: new Date() }).where(eq(schema.allegati.id, id)).returning();
    res.json(r);
  }));

  app.delete("/api/allegati/:id", richiedi(), ah(async (req, res) => {
    const id = idParam(req);
    const [a] = await db.select().from(schema.allegati).where(eq(schema.allegati.id, id));
    if (!a || a.eliminatoIl) throw nonTrovato("File");
    await controllaAccessoEntita(req, a.tipoEntita, a.idEntita, true);
    await db.update(schema.allegati).set({ eliminatoIl: new Date() }).where(eq(schema.allegati.id, id));
    await registra(req, "elimina", "allegati", id, `File: ${a.nome}`);
    res.json({ ok: true });
  }));

  // scaricamento protetto
  app.get("/api/file/:id", richiedi(), ah(async (req, res) => {
    const id = idParam(req);
    const [a] = await db.select().from(schema.allegati).where(eq(schema.allegati.id, id));
    if (!a) throw nonTrovato("File");
    await controllaAccessoEntita(req, a.tipoEntita, a.idEntita, false);
    const dati = await archivio.leggi(a.chiave);
    if (!dati) throw nonTrovato("File");
    res.setHeader("Content-Type", a.tipo || "application/octet-stream");
    res.setHeader("Content-Length", dati.length);
    res.setHeader("Cache-Control", "private, max-age=3600");
    const disp = req.query.scarica ? "attachment" : "inline";
    res.setHeader("Content-Disposition", `${disp}; filename="${nomeFileSicuro(a.nome)}"`);
    res.send(dati);
  }));
}
