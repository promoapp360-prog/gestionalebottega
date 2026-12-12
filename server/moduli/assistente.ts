// Rotte dell'assistente AI facoltativo. Senza ANTHROPIC_API_KEY rispondono 404 e il client nasconde i pulsanti.
import type { Express, NextFunction, Request, Response } from "express";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../db";
import { richiedi, controlla } from "../auth";
import { ah, ErroreHttp, registra, richiestaErrata } from "../util";
import { caricaFile, salvaAllegato } from "../routes/allegati";
import { cantieriAssegnati } from "../crud";
import { puo } from "../../shared/permessi";
import { TIPI_COSTO, UNITA_MISURA, STATI_CANTIERE, etichetta } from "../../shared/costanti";
import { avanzamentoCantiere, giorniRitardo, oggiRoma } from "../../shared/calcoli";
import { euro, data as fData, nomeCliente } from "../../shared/formati";
import { assistenteAttivo, chat, leggiFattura, propostaVoce } from "../integrazioni/assistente";

const attivo = (_req: Request, _res: Response, next: NextFunction) =>
  assistenteAttivo() ? next() : next(new ErroreHttp(404, "L'assistente non è attivo."));

function erroreAi(e: any): never {
  if (e instanceof ErroreHttp) throw e;
  const stato = e?.status;
  if (stato === 401) throw new ErroreHttp(502, "La chiave dell'assistente non è valida: controlla il Secret ANTHROPIC_API_KEY.");
  if (stato === 429 || stato === 529) throw new ErroreHttp(503, "L'assistente è occupato in questo momento. Riprova tra poco.");
  if (stato) throw new ErroreHttp(502, "L'assistente non ha risposto correttamente. Riprova.");
  throw new ErroreHttp(502, e?.message || "L'assistente non è raggiungibile. Riprova.");
}

const tipiCosto = () => Object.fromEntries(TIPI_COSTO.map((t) => [t.valore, t.etichetta]));

/** Riassunto testuale di prezzario e cantieri, limitato a ciò che il ruolo può vedere. */
async function contestoChat(req: Request): Promise<string> {
  const ruolo = req.utente!.ruolo;
  const interni = puo(ruolo, "prezziInterni");
  const conEconomica = puo(ruolo, "economica");
  const categorie = await db.select().from(schema.prezzarioCategorie).where(isNull(schema.prezzarioCategorie.eliminatoIl)).orderBy(asc(schema.prezzarioCategorie.ordine));
  const voci = await db.select().from(schema.prezzarioVoci).where(isNull(schema.prezzarioVoci.eliminatoIl)).orderBy(asc(schema.prezzarioVoci.categoriaId), asc(schema.prezzarioVoci.ordine)).limit(800);
  const righe: string[] = ["## PREZZARIO (categoria | codice | descrizione | UM | prezzo al cliente" + (interni ? " | prezzo subappaltatore" : "") + ")"];
  const nomeCat = new Map(categorie.map((c) => [c.id, c.nome]));
  for (const v of voci) {
    righe.push([nomeCat.get(v.categoriaId) ?? "", v.codice ?? "", v.descrizione.replace(/\s+/g, " ").slice(0, 300), v.um, euro(v.prezzo), ...(interni ? [v.prezzoSub != null ? euro(v.prezzoSub) : "—"] : [])].join(" | "));
  }

  let filtroCantieri: number[] | null = null;
  if (!puo(ruolo, "cantieri")) filtroCantieri = [];
  else if (ruolo === "tecnico_cantiere") filtroCantieri = await cantieriAssegnati(req.utente!.id);
  const condizioni = [isNull(schema.cantieri.eliminatoIl)];
  if (filtroCantieri) condizioni.push(inArray(schema.cantieri.id, filtroCantieri.length ? filtroCantieri : [-1]));
  const cantieri = await db.select().from(schema.cantieri).where(and(...condizioni)).orderBy(desc(schema.cantieri.id)).limit(150);
  const ids = cantieri.map((c) => c.id);
  const clienti = cantieri.length ? await db.select().from(schema.clienti).where(inArray(schema.clienti.id, cantieri.map((c) => c.clienteId))) : [];
  const fasi = ids.length ? await db.select().from(schema.cantiereFasi).where(and(inArray(schema.cantiereFasi.cantiereId, ids), isNull(schema.cantiereFasi.eliminatoIl))) : [];
  const rate = conEconomica && ids.length ? await db.select().from(schema.cantiereRate).where(and(inArray(schema.cantiereRate.cantiereId, ids), isNull(schema.cantiereRate.eliminatoIl))) : [];
  const oggi = oggiRoma();
  righe.push("", `## CANTIERI (oggi è ${fData(oggi)})`);
  for (const c of cantieri) {
    const cl = clienti.find((x) => x.id === c.clienteId);
    const f = fasi.filter((x) => x.cantiereId === c.id);
    const parti = [
      `- ${c.nome || "Cantiere " + c.id} — cliente ${cl ? nomeCliente(cl) : "?"} — ${c.indirizzo ?? "indirizzo non indicato"}`,
      `stato ${etichetta(STATI_CANTIERE, c.stato)}, inizio ${fData(c.dataInizio)}, consegna prevista ${fData(c.dataFinePrevista)}`,
      `avanzamento ${Math.round(avanzamentoCantiere(f as any))}%, ritardo ${giorniRitardo(c.dataFinePrevista, c.dataFineEffettiva, oggi)} giorni`,
    ];
    if (f.length) parti.push("fasi: " + f.map((x) => `${x.nome} ${Math.round(x.percentuale)}%`).join(", "));
    if (conEconomica) {
      parti.push(`importo opere ${euro(c.importoOpere)}, materiali ${euro(c.importoMateriali)}`);
      const r = rate.filter((x) => x.cantiereId === c.id);
      if (r.length) parti.push("rate: " + r.map((x) => `${x.descrizione} ${euro(x.importo)} ${x.pagata ? "pagata" : "da incassare" + (x.dataPrevista ? " entro " + fData(x.dataPrevista) : "")}`).join("; "));
    }
    righe.push(parti.join(" · "));
  }
  if (!cantieri.length) righe.push("(nessun cantiere visibile)");
  return righe.join("\n");
}

export function rotte(app: Express) {
  app.get("/api/assistente/stato", richiedi(), (_req, res) => res.json({ attivo: assistenteAttivo() }));

  // 1. voce di prezzario da una frase (proposta da confermare)
  app.post("/api/assistente/voce", richiedi("prezzario"), attivo, ah(async (req, res) => {
    const { frase } = z.object({ frase: z.string().trim().min(3, "Scrivi una frase").max(2000) }).parse(req.body);
    const categorie = await db.select().from(schema.prezzarioCategorie).where(isNull(schema.prezzarioCategorie.eliminatoIl)).orderBy(asc(schema.prezzarioCategorie.ordine));
    if (!categorie.length) throw richiestaErrata("Crea prima almeno una categoria del prezzario.");
    const esempi = await db.select().from(schema.prezzarioVoci).where(and(isNull(schema.prezzarioVoci.eliminatoIl), eq(schema.prezzarioVoci.esempio, false))).orderBy(desc(schema.prezzarioVoci.id)).limit(5);
    const p = await propostaVoce(frase, categorie.map((c) => c.nome), UNITA_MISURA, esempi.map((e) => `${e.codice ?? ""} | ${e.descrizione} | ${e.um} | ${e.prezzo}`)).catch(erroreAi);
    const cat = categorie.find((c) => c.nome.toLowerCase() === p.categoria.toLowerCase()) ?? categorie[0];
    const proposta = {
      categoriaId: cat.id,
      codice: p.codice || null,
      descrizione: p.descrizione,
      um: UNITA_MISURA.includes(p.um) ? p.um : "a corpo",
      prezzo: Math.max(0, p.prezzo),
      ...(puo(req.utente!.ruolo, "prezziInterni") ? { prezzoSub: p.prezzoSub > 0 ? p.prezzoSub : null } : {}),
      nota: p.nota,
    };
    await registra(req, "assistente", "prezzario_voci", null, `Proposta voce da frase`);
    res.json(proposta);
  }));

  // 2. foto o PDF di fattura/scontrino → proposta di costo di cantiere
  app.post("/api/assistente/fattura", richiedi("economica"), attivo, caricaFile("file", 1), ah(async (req, res) => {
    const f = (req.files as Express.Multer.File[] | undefined)?.[0];
    if (!f) throw richiestaErrata("Carica la foto o il PDF del documento.");
    if (!/^image\/(jpeg|png|gif|webp)$|^application\/pdf$/.test(f.mimetype)) throw richiestaErrata("Usa una foto JPG/PNG o un PDF.");
    if (f.size > 20 * 1024 * 1024) throw richiestaErrata("File troppo grande (massimo 20 MB).");
    const p = await leggiFattura(f.buffer, f.mimetype, tipiCosto()).catch(erroreAi);
    const tipo = TIPI_COSTO.some((t) => t.valore === p.tipo) ? p.tipo : "minuti";
    res.json({ ...p, tipo, data: /^\d{4}-\d{2}-\d{2}$/.test(p.data) ? p.data : oggiRoma() });
  }));

  // conferma: registra il costo sul cantiere con il documento allegato
  app.post("/api/assistente/fattura/conferma", richiedi("economica"), caricaFile("file", 1), ah(async (req, res) => {
    const d = z.object({
      cantiereId: z.coerce.number().int().positive("Scegli il cantiere"),
      tipo: z.string().refine((t) => TIPI_COSTO.some((x) => x.valore === t), "Tipo di costo non valido"),
      gruppo: z.enum(["opere", "materiali"]),
      descrizione: z.string().max(1000),
      importo: z.coerce.number().min(0),
      data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      pagato: z.preprocess((v) => v === true || v === "true" || v === "1", z.boolean()),
    }).parse(req.body);
    const [c] = await db.select({ id: schema.cantieri.id }).from(schema.cantieri).where(and(eq(schema.cantieri.id, d.cantiereId), isNull(schema.cantieri.eliminatoIl)));
    if (!c) throw richiestaErrata("Cantiere non trovato.");
    const [costo] = await db.insert(schema.cantiereCosti).values({
      cantiereId: d.cantiereId, tipo: d.tipo, gruppo: d.gruppo, descrizione: d.descrizione || null,
      previsto: d.importo, effettivo: d.importo, pagato: d.pagato, data: d.data, creatoDa: req.utente!.id,
    }).returning();
    const f = (req.files as Express.Multer.File[] | undefined)?.[0];
    if (f) await salvaAllegato(req, f, "cantiere_costi", costo.id, "documento", d.descrizione);
    await registra(req, "crea", "cantiere_costi", costo.id, `Costo da documento letto dall'assistente: ${d.descrizione}`);
    res.json({ id: costo.id });
  }));

  // 3. chat su prezzario e cantieri
  app.post("/api/assistente/chat", richiedi("assistente"), attivo, ah(async (req, res) => {
    const { messaggi } = z.object({
      messaggi: z.array(z.object({ ruolo: z.enum(["utente", "assistente"]), testo: z.string().max(8000) })).min(1).max(40),
    }).parse(req.body);
    if (messaggi[messaggi.length - 1].ruolo !== "utente") throw richiestaErrata("Scrivi una domanda.");
    controlla(req, "assistente");
    const contesto = await contestoChat(req);
    const risposta = await chat(contesto, messaggi).catch(erroreAi);
    res.json({ risposta });
  }));
}
