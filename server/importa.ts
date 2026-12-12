// Lettura di file CSV/Excel caricati, per le importazioni con abbinamento colonne
// (prezzario, articoli dei cataloghi, attrezzature, movimenti della banca).
import type { Express } from "express";
import ExcelJS from "exceljs";
import Papa from "papaparse";
import { richiedi } from "./auth";
import { ah, richiestaErrata } from "./util";
import { caricaFile } from "./routes/allegati";

export interface FileLetto { intestazioni: string[]; righe: string[][] }
const MAX_RIGHE = 5000;

function valoreCella(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    if ("result" in v && v.result !== undefined) return valoreCella(v.result as ExcelJS.CellValue);
    if ("text" in v) return String((v as any).text);
    if ("richText" in v) return (v as any).richText.map((t: any) => t.text).join("");
    if ("hyperlink" in v) return String((v as any).hyperlink);
    return "";
  }
  return String(v);
}

export async function leggiFileTabella(dati: Buffer, nome: string): Promise<FileLetto> {
  let tutte: string[][];
  if (/\.xlsx$/i.test(nome)) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(dati as any);
    const ws = wb.worksheets[0];
    if (!ws) throw richiestaErrata("Il file Excel non contiene fogli.");
    tutte = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      if (tutte.length > MAX_RIGHE) return;
      const valori = row.values as ExcelJS.CellValue[];
      tutte.push(valori.slice(1).map(valoreCella));
    });
  } else if (/\.(csv|txt)$/i.test(nome)) {
    let testo = dati.toString("utf8");
    if (testo.includes("�")) testo = dati.toString("latin1");
    const r = Papa.parse<string[]>(testo.replace(/^﻿/, ""), { skipEmptyLines: true, delimiter: "" });
    tutte = r.data.slice(0, MAX_RIGHE + 1).map((x) => x.map((c) => (c ?? "").trim()));
  } else {
    throw richiestaErrata("Formato non supportato: carica un file .xlsx o .csv.");
  }
  if (!tutte.length) throw richiestaErrata("Il file è vuoto.");
  const n = Math.max(...tutte.map((r) => r.length));
  const intestazioni = tutte[0].map((h, i) => h || `Colonna ${i + 1}`);
  while (intestazioni.length < n) intestazioni.push(`Colonna ${intestazioni.length + 1}`);
  return { intestazioni, righe: tutte.slice(1).filter((r) => r.some((c) => c !== "")) };
}

export function rotteImporta(app: Express) {
  // legge un file e restituisce intestazioni e righe; l'abbinamento delle colonne lo fa l'utente
  app.post("/api/importa/leggi", richiedi(), caricaFile("file", 1), ah(async (req, res) => {
    const f = (req.files as Express.Multer.File[])?.[0];
    if (!f) throw richiestaErrata("Nessun file ricevuto.");
    res.json(await leggiFileTabella(f.buffer, Buffer.from(f.originalname, "latin1").toString("utf8")));
  }));
}
