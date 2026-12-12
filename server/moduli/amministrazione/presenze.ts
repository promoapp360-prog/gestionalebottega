// Presenze: foglio mensile (righe = persone, colonne = giorni), inserimento rapido del giorno,
// esportazione Excel e PDF per il commercialista, invio per email.
// Il tecnico di cantiere vede e scrive solo le presenze dei cantieri a lui assegnati.
import type { Express, Request } from "express";
import { and, asc, eq, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { z } from "zod";
import ExcelJS from "exceljs";
import { db, schema } from "../../db";
import { richiedi } from "../../auth";
import { ah, ErroreHttp, registra, richiestaErrata } from "../../util";
import { cantieriAssegnati } from "../../crud";
import { inviaEmail } from "../../email";
import { schemaInvio, listaIndirizzi } from "../../routes/email";
import { aziendaCompleta } from "../../routes/impostazioni";
import { inviaPdf } from "../../pdf/base";
import { pdfPresenze } from "../../pdf/presenze";
import { CODICI_PRESENZA } from "../../../shared/costanti";
import { aggiungiGiorni, arrotonda, oggiRoma, oreGiorno } from "../../../shared/calcoli";
import * as F from "../../../shared/formati";
import { titoloCantiere } from "./comuni";

export type TipoPersona = "operaio" | "artigiano";
export interface PersonaFoglio { tipo: TipoPersona; id: number; nome: string; ruolo: string | null; chiave: string }
export interface GiornoFoglio { data: string; giorno: number; settimana: string; festivo: boolean; festa: string | null }
export interface PresenzaFoglio { id: number; tipoPersona: TipoPersona; personaId: number; data: string; ore: number | null; codice: string | null; cantiereId: number | null; nota: string | null }
export interface TotalePersona { ore: number; ordinarie: number; straordinarie: number; giorniLavorati: number; codici: Record<string, number>; perCantiere: Record<string, number> }
export interface DatiMese {
  mese: string; titolo: string; giorni: GiornoFoglio[]; persone: PersonaFoglio[]; presenze: PresenzaFoglio[];
  cantieri: { id: number; titolo: string }[]; totali: Record<string, TotalePersona>; totaleGenerale: TotalePersona; limitato: boolean;
}

export const CODICI = CODICI_PRESENZA.map((c) => c.valore);
const SETTIMANA = ["dom", "lun", "mar", "mer", "gio", "ven", "sab"];
export const chiavePersona = (tipo: string, id: number) => `${tipo}-${id}`;

// ---------- calendario ----------
function pasqua(anno: number): string {
  // algoritmo anonimo gregoriano
  const a = anno % 19, b = Math.floor(anno / 100), c = anno % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mese = Math.floor((h + l - 7 * m + 114) / 31), giorno = ((h + l - 7 * m + 114) % 31) + 1;
  return `${anno}-${String(mese).padStart(2, "0")}-${String(giorno).padStart(2, "0")}`;
}

function festeNazionali(anno: number): Record<string, string> {
  const p = pasqua(anno);
  return {
    [`${anno}-01-01`]: "Capodanno", [`${anno}-01-06`]: "Epifania", [p]: "Pasqua", [aggiungiGiorni(p, 1)]: "Lunedì dell'Angelo",
    [`${anno}-04-25`]: "Festa della Liberazione", [`${anno}-05-01`]: "Festa dei lavoratori", [`${anno}-06-02`]: "Festa della Repubblica",
    [`${anno}-08-15`]: "Ferragosto", [`${anno}-11-01`]: "Ognissanti", [`${anno}-12-08`]: "Immacolata", [`${anno}-12-25`]: "Natale", [`${anno}-12-26`]: "Santo Stefano",
  };
}

export function giorniDelMese(mese: string): GiornoFoglio[] {
  const [y, m] = mese.split("-").map(Number);
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const feste = festeNazionali(y);
  return Array.from({ length: n }, (_, i) => {
    const data = `${mese}-${String(i + 1).padStart(2, "0")}`;
    const dow = new Date(Date.UTC(y, m - 1, i + 1)).getUTCDay();
    return { data, giorno: i + 1, settimana: SETTIMANA[dow], festivo: dow === 0 || !!feste[data], festa: feste[data] ?? null };
  });
}

const vuoto = (): TotalePersona => ({ ore: 0, ordinarie: 0, straordinarie: 0, giorniLavorati: 0, codici: {}, perCantiere: {} });
function aggiungi(t: TotalePersona, p: { ore: number | null; codice: string | null; cantiereId: number | null }) {
  const o = Number(p.ore ?? 0);
  if (o > 0) {
    const g = oreGiorno(o);
    t.ore = arrotonda(t.ore + o);
    t.ordinarie = arrotonda(t.ordinarie + g.ordinarie);
    t.straordinarie = arrotonda(t.straordinarie + g.straordinarie);
    t.giorniLavorati += 1;
    const k = String(p.cantiereId ?? 0);
    t.perCantiere[k] = arrotonda((t.perCantiere[k] ?? 0) + o);
  }
  if (p.codice) t.codici[p.codice] = (t.codici[p.codice] ?? 0) + 1;
}

// ---------- lettura ----------
const sMese = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Mese non valido");

export async function caricaMese(req: Request, mese: string, conArtigiani: boolean): Promise<DatiMese> {
  const u = req.utente!;
  const giorni = giorniDelMese(mese);
  const primo = giorni[0].data, ultimo = giorni[giorni.length - 1].data;
  const limitato = u.ruolo === "tecnico_cantiere";
  const assegnati = limitato ? await cantieriAssegnati(u.id) : [];
  if (limitato && !assegnati.length) {
    return { mese, titolo: F.mese(mese), giorni, persone: [], presenze: [], cantieri: [], totali: {}, totaleGenerale: vuoto(), limitato };
  }

  const condP = [isNull(schema.presenze.eliminatoIl), gte(schema.presenze.data, primo), lte(schema.presenze.data, ultimo)];
  if (limitato) condP.push(inArray(schema.presenze.cantiereId, assegnati));
  const presenze = (await db.select().from(schema.presenze).where(and(...condP)).orderBy(asc(schema.presenze.data))).map((p) => ({
    id: p.id, tipoPersona: p.tipoPersona as TipoPersona, personaId: p.personaId, data: p.data, ore: p.ore, codice: p.codice, cantiereId: p.cantiereId, nota: p.nota,
  }));

  // persone del foglio
  const idsOperai = new Set<number>(), idsArtigiani = new Set<number>();
  for (const p of presenze) (p.tipoPersona === "artigiano" ? idsArtigiani : idsOperai).add(p.personaId);
  let operai: (typeof schema.operai.$inferSelect)[] = [];
  let artigiani: (typeof schema.artigiani.$inferSelect)[] = [];
  if (limitato) {
    const ass = await db.select().from(schema.cantiereAssegnazioni)
      .where(and(isNull(schema.cantiereAssegnazioni.eliminatoIl), inArray(schema.cantiereAssegnazioni.cantiereId, assegnati), inArray(schema.cantiereAssegnazioni.tipo, ["operaio", "artigiano"])));
    for (const a of ass) (a.tipo === "artigiano" ? idsArtigiani : idsOperai).add(a.refId);
    if (idsOperai.size) operai = await db.select().from(schema.operai).where(and(inArray(schema.operai.id, [...idsOperai]), isNull(schema.operai.eliminatoIl)));
    if (idsArtigiani.size) artigiani = await db.select().from(schema.artigiani).where(and(inArray(schema.artigiani.id, [...idsArtigiani]), isNull(schema.artigiani.eliminatoIl)));
  } else {
    // operai in forza nel mese + chi ha presenze registrate
    operai = await db.select().from(schema.operai).where(and(isNull(schema.operai.eliminatoIl), or(
      and(
        or(isNull(schema.operai.dataAssunzione), lte(schema.operai.dataAssunzione, ultimo)),
        or(isNull(schema.operai.dataCessazione), gte(schema.operai.dataCessazione, primo)),
      ),
      idsOperai.size ? inArray(schema.operai.id, [...idsOperai]) : sql`false`,
    )));
    if (conArtigiani) artigiani = await db.select().from(schema.artigiani).where(isNull(schema.artigiani.eliminatoIl));
    else if (idsArtigiani.size) artigiani = await db.select().from(schema.artigiani).where(inArray(schema.artigiani.id, [...idsArtigiani]));
  }
  operai.sort((a, b) => `${a.cognome ?? ""} ${a.nome}`.localeCompare(`${b.cognome ?? ""} ${b.nome}`, "it"));
  artigiani.sort((a, b) => a.nome.localeCompare(b.nome, "it"));
  const persone: PersonaFoglio[] = [
    ...operai.map((o) => ({ tipo: "operaio" as const, id: o.id, nome: [o.cognome, o.nome].filter(Boolean).join(" "), ruolo: o.ruolo, chiave: chiavePersona("operaio", o.id) })),
    ...artigiani.map((a) => ({ tipo: "artigiano" as const, id: a.id, nome: a.nome, ruolo: a.ragioneSociale ? `Artigiano - ${a.ragioneSociale}` : "Artigiano", chiave: chiavePersona("artigiano", a.id) })),
  ];

  // cantieri selezionabili (aperti) + quelli già usati nel mese
  const usati = [...new Set(presenze.map((p) => p.cantiereId).filter((x): x is number => !!x))];
  const condC = [isNull(schema.cantieri.eliminatoIl)];
  if (limitato) condC.push(inArray(schema.cantieri.id, assegnati));
  else condC.push(or(sql`${schema.cantieri.stato} <> 'chiuso'`, usati.length ? inArray(schema.cantieri.id, usati) : sql`false`)!);
  const cantieri = (await db.select({ id: schema.cantieri.id, nome: schema.cantieri.nome, indirizzo: schema.cantieri.indirizzo }).from(schema.cantieri).where(and(...condC)).orderBy(asc(schema.cantieri.nome)))
    .map((c) => ({ id: c.id, titolo: titoloCantiere(c) }));

  const totali: Record<string, TotalePersona> = {};
  const totaleGenerale = vuoto();
  for (const p of persone) totali[p.chiave] = vuoto();
  for (const p of presenze) {
    const k = chiavePersona(p.tipoPersona, p.personaId);
    if (!totali[k]) continue;
    aggiungi(totali[k], p);
    aggiungi(totaleGenerale, p);
  }
  return { mese, titolo: F.mese(mese), giorni, persone, presenze, cantieri, totali, totaleGenerale, limitato };
}

// ---------- scrittura in blocco ----------
const sRiga = z.object({
  tipoPersona: z.enum(["operaio", "artigiano"]),
  personaId: z.number().int().positive(),
  data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data non valida"),
  ore: z.number().min(0, "Le ore non possono essere negative").max(24, "Al massimo 24 ore al giorno").nullable().optional(),
  codice: z.enum(CODICI as [string, ...string[]]).nullable().optional(),
  cantiereId: z.number().int().positive().nullable().optional(),
  nota: z.string().max(500).nullable().optional(),
});
type RigaIn = z.infer<typeof sRiga>;

export async function salvaRighe(req: Request, righe: RigaIn[]) {
  const u = req.utente!;
  const limitato = u.ruolo === "tecnico_cantiere";
  const assegnati = limitato ? new Set(await cantieriAssegnati(u.id)) : null;
  if (!righe.length) return { salvate: 0, eliminate: 0 };

  // persone esistenti
  const idsO = [...new Set(righe.filter((r) => r.tipoPersona === "operaio").map((r) => r.personaId))];
  const idsA = [...new Set(righe.filter((r) => r.tipoPersona === "artigiano").map((r) => r.personaId))];
  const esistentiO = idsO.length ? new Set((await db.select({ id: schema.operai.id }).from(schema.operai).where(and(inArray(schema.operai.id, idsO), isNull(schema.operai.eliminatoIl)))).map((r) => r.id)) : new Set<number>();
  const esistentiA = idsA.length ? new Set((await db.select({ id: schema.artigiani.id }).from(schema.artigiani).where(and(inArray(schema.artigiani.id, idsA), isNull(schema.artigiani.eliminatoIl)))).map((r) => r.id)) : new Set<number>();
  // cantieri esistenti
  const idsC = [...new Set(righe.map((r) => r.cantiereId).filter((x): x is number => !!x))];
  const esistentiC = idsC.length ? new Set((await db.select({ id: schema.cantieri.id }).from(schema.cantieri).where(and(inArray(schema.cantieri.id, idsC), isNull(schema.cantieri.eliminatoIl)))).map((r) => r.id)) : new Set<number>();

  // presenze già registrate per le stesse persone e date
  const date = [...new Set(righe.map((r) => r.data))];
  const precedenti = await db.select().from(schema.presenze).where(and(
    isNull(schema.presenze.eliminatoIl), inArray(schema.presenze.data, date),
    inArray(schema.presenze.personaId, [...new Set(righe.map((r) => r.personaId))]),
  ));
  const perChiave = new Map(precedenti.map((p) => [`${p.tipoPersona}-${p.personaId}-${p.data}`, p]));

  for (const r of righe) {
    if (!(r.tipoPersona === "operaio" ? esistentiO : esistentiA).has(r.personaId)) throw richiestaErrata(`${r.tipoPersona === "operaio" ? "Operaio" : "Artigiano"} non trovato.`);
    if (r.cantiereId && !esistentiC.has(r.cantiereId)) throw richiestaErrata("Cantiere non trovato.");
    if (limitato) {
      if (!r.cantiereId || !assegnati!.has(r.cantiereId)) throw new ErroreHttp(403, "Puoi registrare le presenze solo sui cantieri a te assegnati: scegli il cantiere.");
      const prec = perChiave.get(`${r.tipoPersona}-${r.personaId}-${r.data}`);
      if (prec && (!prec.cantiereId || !assegnati!.has(prec.cantiereId))) {
        throw new ErroreHttp(403, `Il ${F.data(r.data)} questa persona è già registrata su un altro cantiere o con un'assenza: chiedi all'ufficio di modificarla.`);
      }
    }
  }

  let salvate = 0, eliminate = 0;
  await db.transaction(async (tx) => {
    for (const r of righe) {
      const ore = r.ore && r.ore > 0 ? arrotonda(r.ore, 2) : null;
      const codice = r.codice || null;
      if (ore === null && !codice) {
        const prec = perChiave.get(`${r.tipoPersona}-${r.personaId}-${r.data}`);
        if (prec) {
          await tx.update(schema.presenze).set({ eliminatoIl: new Date(), modificatoIl: new Date() }).where(eq(schema.presenze.id, prec.id));
          eliminate++;
        }
        continue;
      }
      await tx.insert(schema.presenze)
        .values({ tipoPersona: r.tipoPersona, personaId: r.personaId, data: r.data, ore, codice, cantiereId: r.cantiereId ?? null, nota: r.nota ?? null, creatoDa: u.id })
        .onConflictDoUpdate({
          target: [schema.presenze.tipoPersona, schema.presenze.personaId, schema.presenze.data],
          set: { ore, codice, cantiereId: r.cantiereId ?? null, nota: r.nota ?? null, eliminatoIl: null, modificatoIl: new Date() },
        });
      salvate++;
    }
  });
  const giorniTxt = date.length === 1 ? F.data(date[0]) : `${date.length} giorni`;
  await registra(req, "modifica", "presenze", null, `Presenze: ${salvate} registrate, ${eliminate} tolte (${giorniTxt})`);
  return { salvate, eliminate };
}

// ---------- esportazione ----------
export async function excelPresenze(d: DatiMese, azienda: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = azienda || "Gestionale";
  const ws = wb.addWorksheet(`Presenze ${d.mese}`, { pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 } });
  const nG = d.giorni.length;
  const colTot = 2 + nG; // prima colonna dei totali
  const ultimaCol = colTot + 2 + CODICI.length;
  ws.getCell(1, 1).value = `Foglio presenze - ${d.titolo}${azienda ? ` - ${azienda}` : ""}`;
  ws.getCell(1, 1).font = { bold: true, size: 13 };
  ws.mergeCells(1, 1, 1, Math.min(ultimaCol, 20));
  ws.getCell(2, 1).value = `Codici: ${CODICI_PRESENZA.map((c) => `${c.valore} = ${c.etichetta}`).join(" · ")}. Straordinario = ore oltre le 8 al giorno.`;
  ws.getCell(2, 1).font = { italic: true, size: 9, color: { argb: "FF475569" } };
  ws.mergeCells(2, 1, 2, Math.min(ultimaCol, 30));

  const intest = ws.getRow(4);
  const sotto = ws.getRow(5);
  intest.getCell(1).value = "Persona";
  d.giorni.forEach((g, i) => {
    intest.getCell(2 + i).value = g.giorno;
    sotto.getCell(2 + i).value = g.settimana;
  });
  intest.getCell(colTot).value = "Ore ord.";
  intest.getCell(colTot + 1).value = "Straord.";
  intest.getCell(colTot + 2).value = "Totale ore";
  CODICI.forEach((c, i) => (intest.getCell(colTot + 3 + i).value = c));
  for (const r of [intest, sotto]) {
    r.font = { bold: true, size: 9 };
    r.alignment = { horizontal: "center", vertical: "middle" };
  }
  ws.getColumn(1).width = 26;
  for (let i = 0; i < nG; i++) ws.getColumn(2 + i).width = 4.6;
  for (let i = colTot; i <= ultimaCol; i++) ws.getColumn(i).width = 8.5;

  const perCella = new Map(d.presenze.map((p) => [`${chiavePersona(p.tipoPersona, p.personaId)}|${p.data}`, p]));
  let riga = 6;
  for (const p of d.persone) {
    const r = ws.getRow(riga++);
    r.getCell(1).value = p.nome + (p.tipo === "artigiano" ? " (artigiano)" : "");
    d.giorni.forEach((g, i) => {
      const x = perCella.get(`${p.chiave}|${g.data}`);
      if (!x) return;
      const c = r.getCell(2 + i);
      if (x.ore && x.codice) c.value = `${F.numero(x.ore, 2)} ${x.codice}`;
      else if (x.ore) c.value = Number(x.ore);
      else c.value = x.codice;
    });
    const t = d.totali[p.chiave] ?? vuoto();
    r.getCell(colTot).value = t.ordinarie;
    r.getCell(colTot + 1).value = t.straordinarie;
    r.getCell(colTot + 2).value = t.ore;
    CODICI.forEach((c, i) => (r.getCell(colTot + 3 + i).value = t.codici[c] || null));
    r.font = { size: 9 };
    r.alignment = { horizontal: "center" };
    r.getCell(1).alignment = { horizontal: "left" };
  }
  const rt = ws.getRow(riga);
  rt.getCell(1).value = "Totale";
  rt.getCell(colTot).value = d.totaleGenerale.ordinarie;
  rt.getCell(colTot + 1).value = d.totaleGenerale.straordinarie;
  rt.getCell(colTot + 2).value = d.totaleGenerale.ore;
  CODICI.forEach((c, i) => (rt.getCell(colTot + 3 + i).value = d.totaleGenerale.codici[c] || null));
  rt.font = { bold: true, size: 9 };
  rt.alignment = { horizontal: "center" };

  // colori: festivi in grigio, bordi sottili
  const bordo = { style: "thin" as const, color: { argb: "FFCBD5E1" } };
  for (let rr = 4; rr <= riga; rr++) {
    for (let cc = 1; cc <= ultimaCol; cc++) {
      const cell = ws.getRow(rr).getCell(cc);
      cell.border = { top: bordo, bottom: bordo, left: bordo, right: bordo };
      const g = cc >= 2 && cc < colTot ? d.giorni[cc - 2] : null;
      if (rr <= 5) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: g?.festivo ? "FFCBD5E1" : "FFE2E8F0" } };
      else if (g?.festivo) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F5F9" } };
    }
  }
  ws.views = [{ state: "frozen", xSplit: 1, ySplit: 5 }];

  // dettaglio giorno per giorno
  const det = wb.addWorksheet("Dettaglio");
  det.columns = [
    { header: "Persona", key: "persona", width: 28 }, { header: "Data", key: "data", width: 12 }, { header: "Ore", key: "ore", width: 8 },
    { header: "Ordinarie", key: "ord", width: 10 }, { header: "Straordinarie", key: "str", width: 13 }, { header: "Codice", key: "codice", width: 10 },
    { header: "Cantiere", key: "cantiere", width: 34 }, { header: "Nota", key: "nota", width: 30 },
  ];
  const nomi = new Map(d.persone.map((p) => [p.chiave, p.nome]));
  const cantieri = new Map(d.cantieri.map((c) => [c.id, c.titolo]));
  for (const p of d.presenze) {
    const k = chiavePersona(p.tipoPersona, p.personaId);
    if (!nomi.has(k)) continue;
    const g = oreGiorno(p.ore);
    det.addRow({
      persona: nomi.get(k), data: new Date(`${p.data}T12:00:00`), ore: p.ore ?? null, ord: p.ore ? g.ordinarie : null, str: p.ore ? g.straordinarie : null,
      codice: p.codice ? `${p.codice} - ${CODICI_PRESENZA.find((c) => c.valore === p.codice)?.etichetta ?? ""}` : null,
      cantiere: p.cantiereId ? cantieri.get(p.cantiereId) ?? `Cantiere ${p.cantiereId}` : null, nota: p.nota,
    });
  }
  det.getColumn("data").numFmt = "dd/mm/yyyy";
  det.getRow(1).font = { bold: true };
  det.views = [{ state: "frozen", ySplit: 1 }];

  return Buffer.from(await wb.xlsx.writeBuffer());
}

// ---------- rotte ----------
export function rottePresenze(app: Express) {
  app.get("/api/presenze/mese", richiedi("presenze"), ah(async (req, res) => {
    const mese = sMese.parse(req.query.mese ?? oggiRoma().slice(0, 7));
    res.json(await caricaMese(req, mese, req.query.artigiani === "1" || req.query.artigiani === "true"));
  }));

  app.put("/api/presenze/mese", richiedi("presenze"), ah(async (req, res) => {
    const { righe } = z.object({ righe: z.array(sRiga).max(3000) }).parse(req.body);
    res.json(await salvaRighe(req, righe));
  }));

  // vista "oggi": chi c'è in un giorno
  app.get("/api/presenze/giorno", richiedi("presenze"), ah(async (req, res) => {
    const data = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).parse(req.query.data ?? oggiRoma());
    const d = await caricaMese(req, data.slice(0, 7), true);
    res.json({ data, persone: d.persone, presenze: d.presenze.filter((p) => p.data === data), cantieri: d.cantieri, limitato: d.limitato });
  }));

  // inserimento rapido: un cantiere, più persone, stesse ore
  app.post("/api/presenze/rapide", richiedi("presenze"), ah(async (req, res) => {
    const b = z.object({
      data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      cantiereId: z.number().int().positive().nullable().optional(),
      ore: z.number().min(0).max(24).nullable().optional(),
      codice: z.enum(CODICI as [string, ...string[]]).nullable().optional(),
      persone: z.array(z.object({ tipoPersona: z.enum(["operaio", "artigiano"]), personaId: z.number().int().positive() })).min(1, "Spunta almeno una persona").max(200),
    }).parse(req.body);
    if (!b.codice && !(b.ore && b.ore > 0)) throw richiestaErrata("Indica le ore lavorate oppure un codice di assenza.");
    if (!b.codice && !b.cantiereId) throw richiestaErrata("Scegli il cantiere.");
    res.json(await salvaRighe(req, b.persone.map((p) => ({ ...p, data: b.data, ore: b.ore ?? null, codice: b.codice ?? null, cantiereId: b.cantiereId ?? null }))));
  }));

  app.get("/api/presenze/esporta", richiedi("presenze"), ah(async (req, res) => {
    const mese = sMese.parse(req.query.mese);
    const d = await caricaMese(req, mese, req.query.artigiani === "1");
    const a = await aziendaCompleta();
    const nome = `presenze-${mese}`;
    await registra(req, "esporta", "presenze", null, `Esportazione presenze ${d.titolo}`);
    if (req.query.formato === "pdf") return inviaPdf(res, await pdfPresenze(d), nome, req.query.scarica === "1");
    const buf = await excelPresenze(d, a.ragioneSociale ?? "");
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${nome}.xlsx"`);
    res.send(buf);
  }));

  app.post("/api/presenze/email", richiedi("presenze"), ah(async (req, res) => {
    const b = schemaInvio.extend({
      mese: sMese,
      artigiani: z.boolean().optional(),
      formati: z.array(z.enum(["xlsx", "pdf"])).min(1, "Scegli almeno un formato").default(["xlsx", "pdf"]),
    }).parse(req.body);
    const d = await caricaMese(req, b.mese, !!b.artigiani);
    const a = await aziendaCompleta();
    const allegati: { nome: string; dati: Buffer; tipo?: string }[] = [];
    if (b.formati.includes("xlsx")) allegati.push({ nome: `presenze-${b.mese}.xlsx`, dati: await excelPresenze(d, a.ragioneSociale ?? ""), tipo: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    if (b.formati.includes("pdf")) allegati.push({ nome: `presenze-${b.mese}.pdf`, dati: await pdfPresenze(d), tipo: "application/pdf" });
    await inviaEmail({ a: listaIndirizzi(b.a), cc: listaIndirizzi(b.cc), oggetto: b.oggetto, testo: b.testo, allegati });
    await registra(req, "email", "presenze", null, `Presenze ${d.titolo} inviate a ${b.a}`);
    res.json({ ok: true });
  }));
}
