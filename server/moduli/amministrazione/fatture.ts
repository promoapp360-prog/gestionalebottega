// Registro fatture (manuale): elenco per anno, riepilogo IVA mensile, esportazione Excel,
// invio e importazione attraverso il punto di aggancio server/integrazioni/fatturazione.ts.
import type { Express, Request } from "express";
import { and, asc, desc, eq, gte, ilike, isNull, lt, lte, or, type SQL } from "drizzle-orm";
import { z } from "zod";
import ExcelJS from "exceljs";
import { db, schema } from "../../db";
import { richiedi } from "../../auth";
import { ah, idParam, nonTrovato, registra, richiestaErrata } from "../../util";
import { risolviRelazioni, ripulisci } from "../../crud";
import { RISORSE } from "../../../shared/risorse";
import { arrotonda, oggiRoma } from "../../../shared/calcoli";
import { NOMI_MESI } from "../../../shared/formati";
import { aziendaCompleta } from "../../routes/impostazioni";
import { importaFatture, inviaFattura, servizioFatturazione } from "../../integrazioni/fatturazione";

const def = RISORSE.fatture;
const sAnno = z.coerce.number().int().min(2000).max(2100);

function condizioni(q: { anno: number; tipo?: string; stato?: string; q?: string; cantiereId?: number }): SQL[] {
  const oggi = oggiRoma();
  const c: SQL[] = [isNull(schema.fatture.eliminatoIl), gte(schema.fatture.data, `${q.anno}-01-01`), lte(schema.fatture.data, `${q.anno}-12-31`)];
  if (q.tipo === "emessa" || q.tipo === "ricevuta") c.push(eq(schema.fatture.tipo, q.tipo));
  if (q.stato === "pagate") c.push(eq(schema.fatture.pagata, true));
  if (q.stato === "da_pagare") c.push(eq(schema.fatture.pagata, false));
  if (q.stato === "scadute") c.push(eq(schema.fatture.pagata, false), lt(schema.fatture.scadenza, oggi));
  if (q.cantiereId) c.push(eq(schema.fatture.cantiereId, q.cantiereId));
  const testo = (q.q ?? "").trim();
  if (testo) for (const p of testo.split(/\s+/).slice(0, 4)) c.push(or(ilike(schema.fatture.numero, `%${p}%`), ilike(schema.fatture.soggetto, `%${p}%`), ilike(schema.fatture.note, `%${p}%`))!);
  return c;
}

const sElenco = z.object({
  anno: sAnno.default(Number(oggiRoma().slice(0, 4))),
  tipo: z.string().optional(), stato: z.string().optional(), q: z.string().max(200).optional(),
  cantiereId: z.coerce.number().int().positive().optional(),
});

export interface MeseIva { mese: string; etichetta: string; imponibileEmesse: number; ivaDebito: number; imponibileRicevute: number; ivaCredito: number; saldo: number; numeroEmesse: number; numeroRicevute: number }

export async function riepilogoIva(anno: number) {
  const righe = await db.select().from(schema.fatture).where(and(...condizioni({ anno })));
  const mesi: MeseIva[] = NOMI_MESI.map((n, i) => ({
    mese: `${anno}-${String(i + 1).padStart(2, "0")}`, etichetta: `${n[0].toUpperCase()}${n.slice(1)}`,
    imponibileEmesse: 0, ivaDebito: 0, imponibileRicevute: 0, ivaCredito: 0, saldo: 0, numeroEmesse: 0, numeroRicevute: 0,
  }));
  for (const f of righe) {
    const m = mesi[Number(f.data.slice(5, 7)) - 1];
    if (f.tipo === "emessa") {
      m.imponibileEmesse = arrotonda(m.imponibileEmesse + Number(f.imponibile));
      m.ivaDebito = arrotonda(m.ivaDebito + Number(f.iva));
      m.numeroEmesse++;
    } else {
      m.imponibileRicevute = arrotonda(m.imponibileRicevute + Number(f.imponibile));
      m.ivaCredito = arrotonda(m.ivaCredito + Number(f.iva));
      m.numeroRicevute++;
    }
  }
  for (const m of mesi) m.saldo = arrotonda(m.ivaDebito - m.ivaCredito);
  const totale = mesi.reduce((t, m) => ({
    imponibileEmesse: arrotonda(t.imponibileEmesse + m.imponibileEmesse), ivaDebito: arrotonda(t.ivaDebito + m.ivaDebito),
    imponibileRicevute: arrotonda(t.imponibileRicevute + m.imponibileRicevute), ivaCredito: arrotonda(t.ivaCredito + m.ivaCredito),
    saldo: arrotonda(t.saldo + m.saldo), numeroEmesse: t.numeroEmesse + m.numeroEmesse, numeroRicevute: t.numeroRicevute + m.numeroRicevute,
  }), { imponibileEmesse: 0, ivaDebito: 0, imponibileRicevute: 0, ivaCredito: 0, saldo: 0, numeroEmesse: 0, numeroRicevute: 0 });
  return { anno, mesi, totale };
}

function totali(righe: { imponibile: number; iva: number; totale: number; pagata: boolean }[]) {
  return righe.reduce((t, r) => ({
    imponibile: arrotonda(t.imponibile + Number(r.imponibile)), iva: arrotonda(t.iva + Number(r.iva)), totale: arrotonda(t.totale + Number(r.totale)),
    daPagare: arrotonda(t.daPagare + (r.pagata ? 0 : Number(r.totale))), numero: t.numero + 1,
  }), { imponibile: 0, iva: 0, totale: 0, daPagare: 0, numero: 0 });
}

export function rotteFatture(app: Express) {
  app.get("/api/fatture/integrazione", richiedi("fatture"), (_req, res) => {
    const s = servizioFatturazione();
    res.json({ nome: s.nome, manuale: s.manuale, descrizione: s.descrizione });
  });

  app.get("/api/fatture/registro", richiedi("fatture"), ah(async (req: Request, res) => {
    const q = sElenco.parse(req.query);
    const righe = await db.select().from(schema.fatture).where(and(...condizioni(q))).orderBy(desc(schema.fatture.data), desc(schema.fatture.id)).limit(2000);
    const relazioni = await risolviRelazioni(def, righe);
    const anni = await db.selectDistinct({ a: schema.fatture.data }).from(schema.fatture).where(isNull(schema.fatture.eliminatoIl));
    const elencoAnni = [...new Set([...anni.map((x) => Number(x.a.slice(0, 4))), Number(oggiRoma().slice(0, 4))])].sort((a, b) => b - a);
    res.json({
      righe: righe.map((r) => ripulisci(def, r, req)), relazioni, anni: elencoAnni,
      totali: { emesse: totali(righe.filter((r) => r.tipo === "emessa")), ricevute: totali(righe.filter((r) => r.tipo === "ricevuta")) },
    });
  }));

  app.get("/api/fatture/riepilogo-iva", richiedi("fatture"), ah(async (req, res) => {
    res.json(await riepilogoIva(sAnno.parse(req.query.anno ?? oggiRoma().slice(0, 4))));
  }));

  // registro completo in Excel: emesse, ricevute, riepilogo IVA
  app.get("/api/fatture/esporta-registro", richiedi("fatture"), ah(async (req, res) => {
    const q = sElenco.parse(req.query);
    const righe = await db.select().from(schema.fatture).where(and(...condizioni({ anno: q.anno, q: q.q, stato: q.stato }))).orderBy(asc(schema.fatture.data), asc(schema.fatture.id));
    const rel = await risolviRelazioni(def, righe);
    const iva = await riepilogoIva(q.anno);
    const a = await aziendaCompleta();
    const wb = new ExcelJS.Workbook();
    wb.creator = a.ragioneSociale ?? "Gestionale";
    const EURO = '#,##0.00 "€"';
    for (const tipo of ["emessa", "ricevuta"] as const) {
      const ws = wb.addWorksheet(tipo === "emessa" ? "Fatture emesse" : "Fatture ricevute");
      ws.columns = [
        { header: "Numero", key: "numero", width: 14 }, { header: "Data", key: "data", width: 12 },
        { header: tipo === "emessa" ? "Cliente" : "Fornitore", key: "soggetto", width: 32 }, { header: "Cantiere", key: "cantiere", width: 28 },
        { header: "Imponibile", key: "imponibile", width: 14 }, { header: "IVA", key: "iva", width: 12 }, { header: "Totale", key: "totale", width: 14 },
        { header: "Scadenza", key: "scadenza", width: 12 }, { header: tipo === "emessa" ? "Incassata" : "Pagata", key: "pagata", width: 10 },
        { header: "Data pagamento", key: "dataPagamento", width: 14 }, { header: "Rif. esterno", key: "idEsterno", width: 16 }, { header: "Note", key: "note", width: 30 },
      ];
      const sue = righe.filter((r) => r.tipo === tipo);
      for (const r of sue) {
        ws.addRow({
          numero: r.numero, data: new Date(`${r.data}T12:00:00`),
          soggetto: r.soggetto || (r.clienteId ? rel.clienteId?.[r.clienteId] : r.fornitoreId ? rel.fornitoreId?.[r.fornitoreId] : "") || "",
          cantiere: r.cantiereId ? rel.cantiereId?.[r.cantiereId] ?? "" : "", imponibile: Number(r.imponibile), iva: Number(r.iva), totale: Number(r.totale),
          scadenza: r.scadenza ? new Date(`${r.scadenza}T12:00:00`) : null, pagata: r.pagata ? "Sì" : "No",
          dataPagamento: r.dataPagamento ? new Date(`${r.dataPagamento}T12:00:00`) : null, idEsterno: r.idEsterno ?? "", note: r.note ?? "",
        });
      }
      const t = totali(sue);
      const rt = ws.addRow({ numero: "Totale", imponibile: t.imponibile, iva: t.iva, totale: t.totale });
      rt.font = { bold: true };
      for (const k of ["imponibile", "iva", "totale"]) ws.getColumn(k).numFmt = EURO;
      for (const k of ["data", "scadenza", "dataPagamento"]) ws.getColumn(k).numFmt = "dd/mm/yyyy";
      ws.getRow(1).font = { bold: true };
      ws.views = [{ state: "frozen", ySplit: 1 }];
    }
    const wi = wb.addWorksheet("Riepilogo IVA");
    wi.columns = [
      { header: "Mese", key: "etichetta", width: 14 }, { header: "Imponibile emesse", key: "imponibileEmesse", width: 18 },
      { header: "IVA a debito", key: "ivaDebito", width: 15 }, { header: "Imponibile ricevute", key: "imponibileRicevute", width: 19 },
      { header: "IVA a credito", key: "ivaCredito", width: 15 }, { header: "Saldo (debito - credito)", key: "saldo", width: 22 },
    ];
    for (const m of iva.mesi) wi.addRow(m);
    const tr = wi.addRow({ etichetta: `Totale ${q.anno}`, ...iva.totale });
    tr.font = { bold: true };
    for (const k of ["imponibileEmesse", "ivaDebito", "imponibileRicevute", "ivaCredito", "saldo"]) wi.getColumn(k).numFmt = EURO;
    wi.getRow(1).font = { bold: true };
    await registra(req, "esporta", "fatture", null, `Registro fatture ${q.anno}`);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="registro-fatture-${q.anno}.xlsx"`);
    res.send(Buffer.from(await wb.xlsx.writeBuffer()));
  }));

  // trasmissione (oggi manuale: si annota il riferimento)
  app.post("/api/fatture/:id/invia", richiedi("fatture"), ah(async (req, res) => {
    const id = idParam(req);
    const { idEsterno } = z.object({ idEsterno: z.string().max(200).nullable().optional() }).parse(req.body);
    const [f] = await db.select().from(schema.fatture).where(and(eq(schema.fatture.id, id), isNull(schema.fatture.eliminatoIl)));
    if (!f) throw nonTrovato("Fattura");
    const esito = await inviaFattura(f, { idEsterno });
    if (esito.stato === "errore") throw richiestaErrata(esito.messaggio);
    const [r] = await db.update(schema.fatture).set({ idEsterno: esito.idEsterno, modificatoIl: new Date() }).where(eq(schema.fatture.id, id)).returning();
    await registra(req, "invia", "fatture", id, esito.messaggio);
    res.json({ esito, fattura: ripulisci(def, r, req) });
  }));

  // importazione (oggi da file Excel/CSV letto nel browser)
  app.post("/api/fatture/importa", richiedi("fatture"), ah(async (req, res) => {
    const { righe } = z.object({ righe: z.array(z.record(z.string(), z.any())).min(1, "Nessuna riga da importare").max(5000) }).parse(req.body);
    const { valide, scartate } = await importaFatture(righe);
    let create = 0, doppie = 0;
    for (const f of valide) {
      const cond = f.idEsterno
        ? eq(schema.fatture.idEsterno, f.idEsterno)
        : and(eq(schema.fatture.tipo, f.tipo), eq(schema.fatture.numero, f.numero), eq(schema.fatture.data, f.data));
      const [gia] = await db.select({ id: schema.fatture.id }).from(schema.fatture).where(and(isNull(schema.fatture.eliminatoIl), cond)).limit(1);
      if (gia) { doppie++; continue; }
      await db.insert(schema.fatture).values({
        tipo: f.tipo, numero: f.numero, data: f.data, soggetto: f.soggetto ?? null, imponibile: f.imponibile ?? 0, iva: f.iva ?? 0, totale: f.totale ?? 0,
        scadenza: f.scadenza ?? null, pagata: !!f.pagata, idEsterno: f.idEsterno ?? null, note: f.note ?? null, creatoDa: req.utente!.id,
      });
      create++;
    }
    await registra(req, "importa", "fatture", null, `Importate ${create} fatture (${doppie} già presenti, ${scartate.length} scartate)`);
    res.json({ create, doppie, scartate });
  }));
}
