// Prezzario: file modello, esportazione CSV/Excel e importazione (righe già lette e abbinate dal client
// con il componente ImportaFile). Le categorie mancanti vengono create; con "aggiorna per codice"
// una riga con lo stesso codice di una voce esistente la aggiorna invece di crearne una nuova.
import type { Express } from "express";
import { and, asc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import Papa from "papaparse";
import { db, schema } from "../../db";
import { richiedi } from "../../auth";
import { ah, registra } from "../../util";
import { inviaEsportazione, type ColonnaExport } from "../../crud";
import { puo } from "../../../shared/permessi";
import { UNITA_MISURA } from "../../../shared/costanti";
import * as C from "../../../shared/calcoli";
import { categorieAttive } from "./voci";

const tCat = schema.prezzarioCategorie;
const tVoci = schema.prezzarioVoci;

/** Intestazioni usate da esportazione e modello (le stesse che l'importazione riconosce da sola). */
export const COLONNE_CSV = {
  categoria: "Categoria",
  codice: "Codice",
  descrizione: "Descrizione",
  um: "Unità di misura",
  prezzo: "Prezzo",
  prezzoSub: "Prezzo subappaltatore",
  ricarico: "Ricarico %",
  margine: "Margine",
};

const SINONIMI_UM: Record<string, string> = {
  m2: "mq", "m²": "mq", metriquadri: "mq", metroquadro: "mq",
  m: "ml", mt: "ml", metrilineari: "ml", metrolineare: "ml",
  m3: "mc", "m³": "mc", metricubi: "mc",
  n: "n.", nr: "n.", "nr.": "n.", num: "n.", numero: "n.", pz: "n.", "pz.": "n.", cad: "n.", "cad.": "n.", cadauno: "n.",
  acorpo: "a corpo", corpo: "a corpo", forfait: "a corpo",
  h: "ora", ore: "ora", ora: "ora",
  mesi: "mese",
  apunto: "a punto", punto: "a punto", punti: "a punto",
  percentuale: "%",
};

/** Riconduce l'unità di misura scritta nel file a quelle del gestionale; se non la riconosce la lascia com'è. */
export function normalizzaUm(v: string | null | undefined): string {
  const t = (v ?? "").trim();
  if (!t) return "a corpo";
  const esatta = UNITA_MISURA.find((u) => u.toLowerCase() === t.toLowerCase());
  if (esatta) return esatta;
  const k = t.toLowerCase().replace(/\s+/g, "");
  return SINONIMI_UM[k] ?? SINONIMI_UM[k.replace(/\.$/, "")] ?? t.slice(0, 20);
}

const rigaImport = z.object({
  categoria: z.string().trim().max(200).nullable().optional(),
  codice: z.string().trim().max(100).nullable().optional(),
  descrizione: z.string().trim().min(1, "Descrizione mancante").max(5000),
  um: z.string().max(40).nullable().optional(),
  prezzo: z.number().finite().nullable().optional(),
  prezzoSub: z.number().finite().nullable().optional(),
  ricarico: z.number().finite().nullable().optional(),
});

export function rotteCsv(app: Express) {
  // file modello da compilare
  app.get("/api/prezzario/modello.csv", richiedi("prezzario"), ah(async (req, res) => {
    const interni = puo(req.utente!.ruolo, "prezziInterni");
    const intest = [COLONNE_CSV.categoria, COLONNE_CSV.codice, COLONNE_CSV.descrizione, COLONNE_CSV.um, COLONNE_CSV.prezzo,
      ...(interni ? [COLONNE_CSV.prezzoSub, COLONNE_CSV.ricarico] : [])];
    const esempi = [
      ["Pavimenti", "PAV.01", "Posa di pavimento in gres porcellanato (esempio)", "mq", "0,00", ...(interni ? ["0,00", ""] : [])],
      ["Pareti e tinteggiature", "TIN.01", "Tinteggiatura pareti con idropittura, due mani (esempio)", "mq", "0,00", ...(interni ? ["0,00", "30"] : [])],
      ["Impianto elettrico", "ELE.01", "Punto luce completo (esempio)", "a punto", "0,00", ...(interni ? ["", ""] : [])],
    ];
    const csv = Papa.unparse({ fields: intest, data: esempi }, { delimiter: ";" });
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="modello-prezzario.csv"`);
    res.send("﻿" + csv);
  }));

  // esportazione completa (CSV o Excel); i prezzi interni solo per chi li può vedere
  app.get("/api/prezzario/esporta", richiedi("prezzario"), ah(async (req, res) => {
    const interni = puo(req.utente!.ruolo, "prezziInterni");
    const formato = req.query.formato === "xlsx" ? "xlsx" : "csv";
    const righe = await db.select({ v: tVoci, categoria: tCat.nome }).from(tVoci).innerJoin(tCat, eq(tCat.id, tVoci.categoriaId))
      .where(and(isNull(tVoci.eliminatoIl), isNull(tCat.eliminatoIl)))
      .orderBy(asc(tCat.ordine), asc(tCat.id), asc(tVoci.ordine), asc(tVoci.id));
    const colonne: ColonnaExport[] = [
      { titolo: COLONNE_CSV.categoria, valore: (r) => r.categoria, larghezza: 26 },
      { titolo: COLONNE_CSV.codice, valore: (r) => r.v.codice ?? "" },
      { titolo: COLONNE_CSV.descrizione, valore: (r) => r.v.descrizione, larghezza: 60 },
      { titolo: COLONNE_CSV.um, valore: (r) => r.v.um },
      { titolo: COLONNE_CSV.prezzo, valore: (r) => Number(r.v.prezzo), tipo: "euro" },
    ];
    if (interni) {
      colonne.push(
        { titolo: COLONNE_CSV.prezzoSub, valore: (r) => (r.v.prezzoSub === null ? null : Number(r.v.prezzoSub)), tipo: "euro", larghezza: 22 },
        { titolo: COLONNE_CSV.ricarico, valore: (r) => (r.v.ricarico === null ? null : Number(r.v.ricarico)) },
        { titolo: COLONNE_CSV.margine, valore: (r) => (r.v.prezzoSub === null ? null : C.marginePrezzario(r.v.prezzo, r.v.prezzoSub)), tipo: "euro" },
      );
    }
    await registra(req, "esporta", "prezzario_voci", null, `Esportazione prezzario (${formato.toUpperCase()}, ${righe.length} voci)`);
    await inviaEsportazione(res, "prezzario", colonne, righe, formato);
  }));

  // importazione
  app.post("/api/prezzario/importa", richiedi("prezzario"), ah(async (req, res) => {
    const d = z.object({
      righe: z.array(rigaImport).min(1, "Nessuna riga da importare").max(5000, "Massimo 5000 righe per volta"),
      aggiornaPerCodice: z.boolean().default(true),
      categoriaPredefinita: z.string().trim().max(200).optional(),
    }).parse(req.body);
    const interni = puo(req.utente!.ruolo, "prezziInterni");
    const utente = req.utente!.id;

    const esito = await db.transaction(async (tx) => {
      const categorie = await categorieAttive();
      const perNome = new Map(categorie.map((c) => [c.nome.trim().toLowerCase(), c]));
      let ordineCat = categorie.reduce((m, c) => Math.max(m, c.ordine), -1);
      const categorieCreate: string[] = [];

      const esistenti = await tx.select().from(tVoci).where(isNull(tVoci.eliminatoIl));
      const perCodice = new Map<string, typeof esistenti[number]>();
      const idCatAttive = new Set(categorie.map((c) => c.id));
      for (const v of esistenti) if (v.codice && idCatAttive.has(v.categoriaId)) perCodice.set(v.codice.trim().toLowerCase(), v);
      const ordineVoci = new Map<number, number>();
      for (const v of esistenti) ordineVoci.set(v.categoriaId, Math.max(ordineVoci.get(v.categoriaId) ?? -1, v.ordine));

      const nomeDefault = d.categoriaPredefinita || "Voci importate";
      async function idCategoria(nome: string | null | undefined) {
        const n = (nome || nomeDefault).trim().slice(0, 200);
        const k = n.toLowerCase();
        let c = perNome.get(k);
        if (!c) {
          [c] = await tx.insert(tCat).values({ nome: n, ordine: ++ordineCat, creatoDa: utente }).returning();
          perNome.set(k, c);
          categorieCreate.push(n);
        }
        return c.id;
      }

      let creati = 0;
      let aggiornati = 0;
      for (const r of d.righe) {
        const categoriaId = await idCategoria(r.categoria);
        const sub = interni ? r.prezzoSub ?? null : undefined;
        let prezzo = r.prezzo ?? null;
        let ricarico = interni ? r.ricarico ?? null : undefined;
        if (interni) {
          if (prezzo === null && sub && ricarico !== null && ricarico !== undefined) prezzo = C.prezzoDaRicarico(sub, ricarico);
          else if (prezzo !== null && sub) ricarico = C.ricaricoDaPrezzi(prezzo, sub);
        }
        const valori: Record<string, any> = {
          categoriaId,
          codice: r.codice || null,
          descrizione: r.descrizione,
          um: normalizzaUm(r.um),
          prezzo: prezzo ?? 0,
        };
        if (interni) {
          valori.prezzoSub = sub;
          valori.ricarico = ricarico;
        }
        const chiave = r.codice?.trim().toLowerCase();
        const esistente = d.aggiornaPerCodice && chiave ? perCodice.get(chiave) : undefined;
        if (esistente) {
          // aggiornamento: i campi lasciati vuoti nel file non cancellano quelli salvati
          const set: Record<string, any> = { categoriaId, descrizione: valori.descrizione, modificatoIl: new Date() };
          if (r.um) set.um = valori.um;
          if (r.prezzo !== null && r.prezzo !== undefined) set.prezzo = valori.prezzo;
          else if (prezzo !== null) set.prezzo = prezzo;
          if (interni && r.prezzoSub !== null && r.prezzoSub !== undefined) set.prezzoSub = sub;
          if (interni) {
            const p = set.prezzo ?? esistente.prezzo;
            const s = set.prezzoSub !== undefined ? set.prezzoSub : esistente.prezzoSub;
            set.ricarico = s ? C.ricaricoDaPrezzi(p, s) : (r.ricarico ?? esistente.ricarico);
          }
          if (esistente.categoriaId !== categoriaId) {
            const o = (ordineVoci.get(categoriaId) ?? -1) + 1;
            ordineVoci.set(categoriaId, o);
            set.ordine = o;
          }
          const [agg] = await tx.update(tVoci).set(set).where(eq(tVoci.id, esistente.id)).returning();
          perCodice.set(chiave!, agg);
          aggiornati++;
        } else {
          const o = (ordineVoci.get(categoriaId) ?? -1) + 1;
          ordineVoci.set(categoriaId, o);
          const [nuova] = await tx.insert(tVoci).values({ ...(valori as any), ordine: o, creatoDa: utente }).returning();
          if (chiave) perCodice.set(chiave, nuova);
          creati++;
        }
      }
      return { creati, aggiornati, categorieCreate };
    });
    await registra(req, "importa", "prezzario_voci", null,
      `Importazione prezzario: ${esito.creati} nuove, ${esito.aggiornati} aggiornate${esito.categorieCreate.length ? `, categorie create: ${esito.categorieCreate.join(", ")}` : ""}`);
    res.json(esito);
  }));
}
