// Esportazione Excel del preventivo per uso interno: prezzi interni, prezzi cliente, subappalto, margini.
import ExcelJS from "exceljs";
import { mqFatturatiInfisso, mqInfisso, prezzoCliente, totaleVoce } from "../../../shared/calcoli";
import { nomeCliente } from "../../../shared/formati";
import { etichetta, STATI_PREVENTIVO } from "../../../shared/costanti";
import type { PreventivoCompleto } from "./dati";

const EURO = '#,##0.00 "€"';
const QTA = "#,##0.###";

export async function excelPreventivo(c: PreventivoCompleto, opz: { margini: boolean }): Promise<Buffer> {
  const p = c.preventivo;
  const r = c.riepilogo;
  const magg = p.maggiorazione ?? 0;
  const wb = new ExcelJS.Workbook();
  wb.creator = "Gestionale";
  const ws = wb.addWorksheet("Preventivo");

  ws.addRow([`Preventivo ${p.numero} - revisione ${p.revisione ?? 1}${p.definitivo ? " (definitiva)" : " (bozza)"}`]).font = { bold: true, size: 14 };
  ws.addRow(["USO INTERNO - contiene prezzi interni"]).font = { bold: true, color: { argb: "FFB91C1C" } };
  const info: [string, unknown][] = [
    ["Cliente", nomeCliente(c.cliente as any)], ["Indirizzo cantiere", p.indirizzoCantiere], ["Oggetto", p.oggetto],
    ["Data", p.data ? p.data.split("-").reverse().join("/") : ""], ["Stato", etichetta(STATI_PREVENTIVO, p.stato)],
    ["Maggiorazione interna %", magg], ["Sconto %", p.sconto], ["IVA %", p.iva],
  ];
  for (const [k, v] of info) ws.addRow([k, v ?? ""]).getCell(1).font = { bold: true };
  ws.addRow([]);

  const intest = ["N.", "Codice", "Descrizione", "UM", "Quantità", "Prezzo interno", "Prezzo cliente", "Totale cliente", "Prezzo subappalto", "Totale subappalto"];
  if (opz.margini) intest.push("Margine");
  const h = ws.addRow(intest);
  h.font = { bold: true, color: { argb: "FFFFFFFF" } };
  h.eachCell((cell) => { cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF3D52A0" } }; });

  c.sezioni.forEach((s, i) => {
    const sub = s.voci.filter((v) => v.tipo === "voce").reduce((t, v) => t + totaleVoce(prezzoCliente(v.prezzo, magg), v.quantita), 0);
    const rs = ws.addRow([`${i + 1}`, "", s.titolo, "", "", "", "", sub]);
    rs.font = { bold: true };
    rs.eachCell((cell) => { cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F5F9" } }; });
    let n = 0;
    for (const v of s.voci) {
      if (v.tipo === "testo") { ws.addRow(["", "", v.descrizione]).font = { italic: true }; continue; }
      n++;
      const pc = prezzoCliente(v.prezzo, magg);
      const tot = totaleVoce(pc, v.quantita);
      const totSub = totaleVoce(v.prezzoSub, v.quantita);
      const riga: unknown[] = [`${i + 1}.${n}`, v.codice ?? "", v.descrizione, v.um ?? "", v.quantita, v.prezzo, pc, tot, v.prezzoSub ?? null, v.prezzoSub == null ? null : totSub];
      if (opz.margini) riga.push(v.prezzoSub == null ? null : tot - totSub);
      const row = ws.addRow(riga);
      if (v.evidenziata) row.font = { bold: true };
    }
  });

  ws.addRow([]);
  const tot: [string, number | undefined][] = [
    ["Imponibile", r.imponibile], ["Sconto", r.sconto], ["Imponibile scontato", r.imponibileScontato], ["IVA", r.iva], ["Totale", r.totale],
    ["Costo di subappalto", r.costoSubappalto],
  ];
  if (opz.margini) tot.push(["Margine previsto", r.margine]);
  for (const [k, v] of tot) {
    const row = ws.addRow(["", "", k, "", "", "", "", v ?? 0]);
    row.getCell(3).font = { bold: true };
  }
  if (opz.margini) ws.addRow(["", "", "Margine previsto %", "", "", "", "", (r.marginePerc ?? 0) / 100]).getCell(8).numFmt = "0.00%";

  ws.columns.forEach((col, i) => {
    col.width = [7, 12, 60, 8, 11, 15, 15, 16, 17, 17, 15][i] ?? 14;
    if (i >= 5) col.numFmt = EURO;
    if (i === 4) col.numFmt = QTA;
  });
  ws.getColumn(3).alignment = { wrapText: true, vertical: "top" };
  for (let i = 1; i <= 11; i++) ws.getRow(i).getCell(2).numFmt = "General";

  // misure parziali
  const conMisure = c.sezioni.flatMap((s, i) => s.voci.filter((v) => v.tipo === "voce").map((v, j) => ({ n: `${i + 1}.${j + 1}`, v }))).filter((x) => x.v.usaMisure && x.v.misure.length);
  if (conMisure.length) {
    const wm = wb.addWorksheet("Misure");
    wm.addRow(["Voce", "Descrizione", "Simili", "Lunghezza", "Larghezza", "Altezza"]).font = { bold: true };
    for (const { n, v } of conMisure) {
      wm.addRow([n, v.descrizione]).font = { bold: true };
      for (const m of v.misure) wm.addRow(["", m.descrizione ?? "", m.simili, m.lunghezza, m.larghezza, m.altezza]);
      wm.addRow(["", "Quantità", v.quantita]).font = { italic: true };
    }
    wm.columns.forEach((col, i) => { col.width = [8, 50, 10, 12, 12, 12][i] ?? 12; });
  }

  // infissi
  if (c.infissi.length) {
    const wi = wb.addWorksheet("Infissi");
    wi.addRow([`Minimo di fatturazione: ${p.minimoInfissi ?? 0} mq`]).font = { bold: true };
    wi.addRow(["Tipo", "Larghezza", "Altezza", "Quantità", "mq cad.", "mq fatturati cad.", "mq fatturati totali", "Note"]).font = { bold: true };
    for (const x of c.infissi) {
      const fatt = mqFatturatiInfisso(x.larghezza, x.altezza, p.minimoInfissi);
      wi.addRow([x.tipo ?? "", x.larghezza, x.altezza, x.quantita, mqInfisso(x.larghezza, x.altezza), fatt, fatt * (x.quantita ?? 1), x.note ?? ""]);
    }
    wi.columns.forEach((col, i) => { col.width = [24, 11, 11, 10, 10, 16, 18, 30][i] ?? 12; });
  }

  return Buffer.from(await wb.xlsx.writeBuffer());
}
