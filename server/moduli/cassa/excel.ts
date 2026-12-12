// File Excel della Cassa: prima nota (con totali del giorno e saldo progressivo) e rendiconto.
import ExcelJS from "exceljs";
import * as F from "../../../shared/formati";
import type { primaNota, rendiconto } from "./dati";
import { descriviPeriodo } from "../../pdf/cassa";

const EURO = '#,##0.00 "€";[Red]-#,##0.00 "€"';
const dataExcel = (d: string) => new Date(`${d}T12:00:00Z`);

export async function excelPrimaNota(p: Awaited<ReturnType<typeof primaNota>>, azienda?: string | null): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = azienda ?? "Gestionale";
  const ws = wb.addWorksheet("Prima nota");
  ws.columns = [
    { key: "data", width: 12 }, { key: "descrizione", width: 46 }, { key: "conto", width: 18 }, { key: "categoria", width: 20 },
    { key: "cantiere", width: 26 }, { key: "entrate", width: 14 }, { key: "uscite", width: 14 }, { key: "saldo", width: 15 },
  ];
  ws.addRow([`Prima nota${azienda ? ` - ${azienda}` : ""}`]).font = { bold: true, size: 14 };
  ws.addRow([`Periodo: ${descriviPeriodo(p.filtri.da, p.filtri.a)}${p.conto ? ` · Conto: ${p.conto}` : " · Tutti i conti"}${p.filtri.categoria ? ` · Categoria: ${p.filtri.categoria === "__nessuna" ? "senza categoria" : p.filtri.categoria}` : ""}${p.cantiere ? ` · Cantiere: ${p.cantiere}` : ""}`]);
  ws.addRow([]);
  const testata = ws.addRow(["Data", "Descrizione", "Conto", "Categoria", "Cantiere", "Entrate", "Uscite", "Saldo"]);
  testata.font = { bold: true, color: { argb: "FFFFFFFF" } };
  testata.eachCell((c) => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF3D52A0" } }; });
  const iniziale = ws.addRow([null, p.filtroParziale ? "Partenza (solo movimenti filtrati)" : "Saldo iniziale", null, null, null, null, null, p.saldoIniziale]);
  iniziale.font = { bold: true };
  for (const g of p.giorni) {
    for (const m of g.movimenti) {
      ws.addRow([dataExcel(m.data), m.descrizione ?? "", m.conto, m.categoria ?? "", m.cantiere ?? "", m.importo >= 0 ? m.importo : null, m.importo < 0 ? -m.importo : null, m.saldo]);
    }
    const t = ws.addRow([null, `Totale del ${F.data(g.data)}`, null, null, null, g.entrate, g.uscite, g.saldo]);
    t.font = { bold: true };
    t.eachCell((c) => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F5F9" } }; });
  }
  const fine = ws.addRow([null, "Totale periodo", null, null, null, p.totali.entrate, p.totali.uscite, p.totali.saldoFinale]);
  fine.font = { bold: true };
  fine.eachCell((c) => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE2E8F0" } }; });
  ws.getColumn(1).numFmt = "dd/mm/yyyy";
  for (const k of [6, 7, 8]) ws.getColumn(k).numFmt = EURO;
  ws.views = [{ state: "frozen", ySplit: 4 }];
  ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: 8 } };
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function excelRendiconto(r: Awaited<ReturnType<typeof rendiconto>>): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(`Rendiconto ${r.anno}`);
  ws.columns = [{ width: 18 }, { width: 16 }, { width: 18 }, { width: 16 }, { width: 16 }];
  ws.addRow([`Rendiconto ${r.anno}`]).font = { bold: true, size: 14 };
  ws.addRow([]);
  ws.addRow(["Mese", "Ricavi", "Spese di cantiere", "Costi fissi", "Utile"]).font = { bold: true };
  for (const m of r.mesi) ws.addRow([F.mese(m.mese), m.ricavi, m.speseCantiere, m.costiFissi, m.utile]);
  ws.addRow(["Totale", r.totali.ricavi, r.totali.speseCantiere, r.totali.costiFissi, r.totali.utile]).font = { bold: true };
  for (const k of [2, 3, 4, 5]) ws.getColumn(k).numFmt = EURO;

  const wc = wb.addWorksheet("Margine per cantiere");
  wc.columns = [{ width: 32 }, { width: 16 }, { width: 16 }, { width: 16 }, { width: 11 }, { width: 16 }, { width: 16 }, { width: 16 }, { width: 11 }];
  wc.addRow(["Cantiere", "Importo aggiornato", "Costi previsti", "Utile previsto", "Margine %", "Incassato", "Costi pagati", "Utile realizzato", "Margine real. %"]).font = { bold: true };
  for (const c of r.cantieri) {
    wc.addRow([c.nome, c.importoAggiornato, c.costiPrevisti, c.utilePrevisto, c.marginePrevistoPerc / 100, c.incassato, c.costiPagati, c.utileRealizzato, c.margineRealizzatoPerc / 100]);
  }
  for (const k of [2, 3, 4, 6, 7, 8]) wc.getColumn(k).numFmt = EURO;
  for (const k of [5, 9]) wc.getColumn(k).numFmt = "0.00%";
  return Buffer.from(await wb.xlsx.writeBuffer());
}
