// Cataloghi dei fornitori: ricerca articoli con foto e importazione in blocco da Excel/CSV.
import type { Express } from "express";
import { and, asc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../../db";
import { richiedi } from "../../auth";
import { ah, idParam, nonTrovato, registra, richiestaErrata } from "../../util";
import { GRUPPI_MATERIALI, UNITA_MISURA } from "../../../shared/costanti";
import { fotoArticoli, nomiCollegati, numero } from "./comuni";

/** Riconosce il gruppo dal testo importato ("Mobile bagno", "mobile_bagno", "SANITARI"...). */
function gruppoDa(v: string | null | undefined): string | null {
  if (!v) return null;
  const n = v.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z]/g, "");
  const g = GRUPPI_MATERIALI.find((x) => x.valore.replace(/_/g, "") === n || x.etichetta.toLowerCase().replace(/[^a-z]/g, "") === n);
  if (g) return g.valore;
  if (n.startsWith("piastrel") || n.includes("gres") || n.includes("rivestim")) return "piastrelle";
  if (n.includes("sanitar") || n.includes("vaso") || n.includes("bidet") || n.includes("lavabo")) return "sanitari";
  if (n.includes("docc") || n.includes("piatto")) return "docce";
  if (n.includes("mobil")) return "mobile_bagno";
  if (n.includes("rubinet") || n.includes("miscelat")) return "rubinetteria";
  if (n.includes("specch")) return "specchi";
  return "altro";
}

/** Unità di misura scritta in vari modi → quella dell'elenco, se riconosciuta. */
function umDa(v: string | null | undefined): string | null {
  if (!v) return null;
  const t = v.trim().toLowerCase().replace(/\.$/, "");
  const alias: Record<string, string> = { m2: "mq", "m²": "mq", ml: "ml", m: "ml", pz: "n.", pezzi: "n.", n: "n.", nr: "n.", cad: "n.", kg: "kg", mc: "mc", m3: "mc" };
  if (alias[t]) return alias[t];
  return UNITA_MISURA.find((u) => u.toLowerCase() === t) ?? v.trim().slice(0, 30);
}

const schemaImport = z.object({
  gruppo: z.string().max(100).optional().nullable(),
  righe: z.array(z.object({
    codice: z.preprocess((v) => (v === null || v === undefined || v === "" ? null : String(v).trim()), z.string().max(200).nullable()).optional(),
    descrizione: z.preprocess((v) => (v === null || v === undefined ? "" : String(v).trim()), z.string().max(2000)),
    um: z.preprocess((v) => (v === null || v === undefined || v === "" ? null : String(v)), z.string().max(60).nullable()).optional(),
    prezzo: numero.optional(),
    immagine: z.preprocess((v) => (v === null || v === undefined || v === "" ? null : String(v).trim()), z.string().max(2000).nullable()).optional(),
    gruppo: z.preprocess((v) => (v === null || v === undefined || v === "" ? null : String(v)), z.string().max(100).nullable()).optional(),
  })).min(1, "Il file non contiene righe valide").max(5000, "Al massimo 5000 righe per volta"),
});

export function rotteCataloghi(app: Express) {
  // ricerca negli articoli di tutti i cataloghi, con foto e fornitore (configuratore materiali e righe d'ordine)
  app.get("/api/magazzino/articoli", richiedi("ordini"), ah(async (req, res) => {
    const q = req.query as Record<string, string>;
    const cond: SQL[] = [isNull(schema.catalogoArticoli.eliminatoIl), isNull(schema.cataloghi.eliminatoIl)];
    const cat = Number(q.catalogoId);
    if (Number.isInteger(cat) && cat > 0) cond.push(eq(schema.catalogoArticoli.catalogoId, cat));
    const forn = Number(q.fornitoreId);
    if (Number.isInteger(forn) && forn > 0) cond.push(eq(schema.cataloghi.fornitoreId, forn));
    if (q.gruppo) cond.push(eq(schema.catalogoArticoli.gruppo, q.gruppo));
    for (const p of (q.q ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 5)) {
      const l = `%${p}%`;
      cond.push(or(ilike(schema.catalogoArticoli.codice, l), ilike(schema.catalogoArticoli.descrizione, l), ilike(schema.cataloghi.nome, l))!);
    }
    const pagina = Math.max(1, Number(q.pagina) || 1);
    const perPagina = Math.min(200, Math.max(1, Number(q.perPagina) || 40));
    const where = and(...cond);
    const [{ totale }] = await db.select({ totale: sql<number>`count(*)::int` }).from(schema.catalogoArticoli)
      .innerJoin(schema.cataloghi, eq(schema.cataloghi.id, schema.catalogoArticoli.catalogoId)).where(where);
    const righe = await db.select({
      id: schema.catalogoArticoli.id, catalogoId: schema.catalogoArticoli.catalogoId, gruppo: schema.catalogoArticoli.gruppo,
      codice: schema.catalogoArticoli.codice, descrizione: schema.catalogoArticoli.descrizione, um: schema.catalogoArticoli.um,
      prezzo: schema.catalogoArticoli.prezzo, immagine: schema.catalogoArticoli.immagine,
      catalogo: schema.cataloghi.nome, fornitoreId: schema.cataloghi.fornitoreId,
    }).from(schema.catalogoArticoli).innerJoin(schema.cataloghi, eq(schema.cataloghi.id, schema.catalogoArticoli.catalogoId))
      .where(where).orderBy(asc(schema.catalogoArticoli.descrizione), asc(schema.catalogoArticoli.id))
      .limit(perPagina).offset((pagina - 1) * perPagina);
    const foto = await fotoArticoli(righe);
    const nomi = await nomiCollegati(righe);
    res.json({
      righe: righe.map((r) => ({ ...r, foto: foto[r.id]?.url ?? null, fornitore: r.fornitoreId ? nomi.fornitori[r.fornitoreId] ?? null : null })),
      totale, pagina, perPagina, relazioni: {},
    });
  }));

  // conteggio articoli per catalogo (elenco cataloghi)
  app.get("/api/magazzino/cataloghi-conteggi", richiedi("ordini"), ah(async (_req, res) => {
    const r = await db.select({ id: schema.catalogoArticoli.catalogoId, n: sql<number>`count(*)::int` }).from(schema.catalogoArticoli)
      .where(isNull(schema.catalogoArticoli.eliminatoIl)).groupBy(schema.catalogoArticoli.catalogoId);
    res.json(Object.fromEntries(r.map((x) => [x.id, x.n])));
  }));

  // importazione articoli: inserimento in blocco in una transazione, aggiornando gli articoli con lo stesso codice
  app.post("/api/cataloghi/:id/importa", richiedi("ordini"), ah(async (req, res) => {
    const id = idParam(req);
    const [cat] = await db.select().from(schema.cataloghi).where(and(eq(schema.cataloghi.id, id), isNull(schema.cataloghi.eliminatoIl)));
    if (!cat) throw nonTrovato("Catalogo");
    const d = schemaImport.parse(req.body);
    const gruppoFisso = d.gruppo ? gruppoDa(d.gruppo) : null;
    const valide = d.righe.filter((r) => r.descrizione || r.codice).map((r) => ({
      codice: r.codice ?? null,
      descrizione: r.descrizione || r.codice!,
      um: umDa(r.um),
      prezzo: r.prezzo ?? null,
      immagine: r.immagine ?? null,
      gruppo: gruppoFisso ?? gruppoDa(r.gruppo) ?? null,
    }));
    if (!valide.length) throw richiestaErrata("Nessuna riga con descrizione o codice.");
    const esito = await db.transaction(async (tx) => {
      const codici = [...new Set(valide.map((r) => r.codice).filter((c): c is string => !!c))];
      const esistenti = new Map<string, number>();
      for (let i = 0; i < codici.length; i += 500) {
        const blocco = codici.slice(i, i + 500);
        const r = await tx.select({ id: schema.catalogoArticoli.id, codice: schema.catalogoArticoli.codice }).from(schema.catalogoArticoli)
          .where(and(eq(schema.catalogoArticoli.catalogoId, id), isNull(schema.catalogoArticoli.eliminatoIl), inArray(schema.catalogoArticoli.codice, blocco)));
        for (const x of r) if (x.codice) esistenti.set(x.codice, x.id);
      }
      // se lo stesso codice compare più volte nel file vale l'ultima riga
      const perCodice = new Map<string, (typeof valide)[number]>();
      const senzaCodice: typeof valide = [];
      for (const r of valide) (r.codice ? perCodice.set(r.codice, r) : senzaCodice.push(r));
      const nuovi: (typeof valide)[number][] = [...senzaCodice];
      let aggiornati = 0;
      for (const [codice, r] of perCodice) {
        const idEs = esistenti.get(codice);
        if (idEs) {
          const set: Record<string, any> = { descrizione: r.descrizione, modificatoIl: new Date() };
          if (r.um !== null) set.um = r.um;
          if (r.prezzo !== null) set.prezzo = r.prezzo;
          if (r.immagine !== null) set.immagine = r.immagine;
          if (r.gruppo !== null) set.gruppo = r.gruppo;
          await tx.update(schema.catalogoArticoli).set(set).where(eq(schema.catalogoArticoli.id, idEs));
          aggiornati++;
        } else nuovi.push(r);
      }
      for (let i = 0; i < nuovi.length; i += 500) {
        await tx.insert(schema.catalogoArticoli).values(nuovi.slice(i, i + 500).map((r) => ({ ...r, catalogoId: id, creatoDa: req.utente!.id })));
      }
      return { inseriti: nuovi.length, aggiornati };
    });
    await registra(req, "importa", "catalogo_articoli", id, `Catalogo "${cat.nome}": ${esito.inseriti} articoli nuovi, ${esito.aggiornati} aggiornati`);
    res.json(esito);
  }));

  // svuota il catalogo (tutti gli articoli nel cestino), utile prima di caricare un listino nuovo
  app.post("/api/cataloghi/:id/svuota", richiedi("ordini"), ah(async (req, res) => {
    const id = idParam(req);
    const r = await db.update(schema.catalogoArticoli).set({ eliminatoIl: new Date() })
      .where(and(eq(schema.catalogoArticoli.catalogoId, id), isNull(schema.catalogoArticoli.eliminatoIl))).returning({ id: schema.catalogoArticoli.id });
    await registra(req, "elimina", "catalogo_articoli", id, `Catalogo svuotato: ${r.length} articoli nel cestino`);
    res.json({ eliminati: r.length });
  }));
}
