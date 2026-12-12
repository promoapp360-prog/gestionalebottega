// File del cantiere: documenti della checklist, cartelle, pagamenti, file generali e
// documentazione ereditata dalla pratica (sopralluogo compreso). Usato da zip, email e scaricamento.
import type { Response } from "express";
import { and, asc, eq, inArray, isNull, or } from "drizzle-orm";
import { ZipArchive } from "archiver";
import { db, schema } from "../../db";
import { archivio } from "../../storage";
import { nomeFileSicuro } from "../../util";
import type { Cantiere } from "./servizio";

export type Allegato = typeof schema.allegati.$inferSelect;
export interface FileCantiere { allegato: Allegato; percorso: string; gruppo: "generale" | "checklist" | "cartelle" | "pagamenti" | "pratica" }

/** Allegati della pratica d'origine (e del suo sopralluogo). */
export async function allegatiPratica(praticaId: number | null): Promise<Allegato[]> {
  if (!praticaId) return [];
  const sop = await db.select({ id: schema.sopralluoghi.id }).from(schema.sopralluoghi).where(eq(schema.sopralluoghi.praticaId, praticaId));
  const cond = [and(eq(schema.allegati.tipoEntita, "pratiche"), eq(schema.allegati.idEntita, praticaId))];
  if (sop.length) cond.push(and(eq(schema.allegati.tipoEntita, "sopralluoghi"), inArray(schema.allegati.idEntita, sop.map((s) => s.id))));
  return db.select().from(schema.allegati).where(and(or(...cond), isNull(schema.allegati.eliminatoIl))).orderBy(asc(schema.allegati.creatoIl));
}

export async function fileCantiere(c: Cantiere): Promise<FileCantiere[]> {
  const docs = await db.select().from(schema.cantiereDocumenti).where(and(eq(schema.cantiereDocumenti.cantiereId, c.id), isNull(schema.cantiereDocumenti.eliminatoIl))).orderBy(asc(schema.cantiereDocumenti.ordine), asc(schema.cantiereDocumenti.id));
  const cartelle = await db.select().from(schema.cantiereCartelle).where(and(eq(schema.cantiereCartelle.cantiereId, c.id), isNull(schema.cantiereCartelle.eliminatoIl)));
  const nomeCartella = new Map(cartelle.map((x) => [x.id, x.nome]));
  const docIds = docs.map((d) => d.id);
  const cond = [and(eq(schema.allegati.tipoEntita, "cantieri"), eq(schema.allegati.idEntita, c.id))];
  if (docIds.length) cond.push(and(eq(schema.allegati.tipoEntita, "cantiere_documenti"), inArray(schema.allegati.idEntita, docIds)));
  const allegati = await db.select().from(schema.allegati).where(and(or(...cond), isNull(schema.allegati.eliminatoIl))).orderBy(asc(schema.allegati.creatoIl));
  const perDoc = new Map(docs.map((d) => [d.id, d]));
  const out: FileCantiere[] = [];
  const pulisci = (s: string) => nomeFileSicuro(s).replace(/\.+$/, "") || "documento";
  for (const a of allegati) {
    if (a.tipoEntita === "cantieri") {
      out.push({ allegato: a, percorso: `Generale/${a.nome}`, gruppo: "generale" });
      continue;
    }
    const d = perDoc.get(a.idEntita);
    if (!d) continue;
    if (d.tipo === "checklist") out.push({ allegato: a, percorso: `Checklist/${pulisci(d.nome)}/${a.nome}`, gruppo: "checklist" });
    else if (d.tipo === "pagamento") out.push({ allegato: a, percorso: `Pagamenti/${pulisci(d.nome)}/${a.nome}`, gruppo: "pagamenti" });
    else {
      const cart = d.cartellaId ? nomeCartella.get(d.cartellaId) : null;
      out.push({ allegato: a, percorso: `Cartelle/${pulisci(cart ?? "Altri documenti")}/${pulisci(d.nome)}/${a.nome}`, gruppo: "cartelle" });
    }
  }
  for (const a of await allegatiPratica(c.praticaId)) out.push({ allegato: a, percorso: `Pratica/${a.nome}`, gruppo: "pratica" });
  return out;
}

/** Zip in streaming: legge un file alla volta dall'archivio, così la memoria resta bassa. */
export async function inviaZip(res: Response, nome: string, files: FileCantiere[]) {
  const zip = new ZipArchive({ zlib: { level: 6 } });
  res.setHeader("Content-Type", "application/zip");
  res.setHeader("Content-Disposition", `attachment; filename="${nomeFileSicuro(nome)}.zip"`);
  res.setHeader("Cache-Control", "no-store");
  zip.on("warning", (e) => console.warn("[zip]", e));
  zip.on("error", (e) => {
    console.error("[zip]", e);
    res.destroy(e);
  });
  zip.pipe(res);
  const usati = new Set<string>();
  for (const f of files) {
    const dati = await archivio.leggi(f.allegato.chiave);
    if (!dati) continue;
    // nomi doppi: aggiunge (2), (3)...
    let p = f.percorso;
    for (let n = 2; usati.has(p.toLowerCase()); n++) p = f.percorso.replace(/(\.[^./]+)?$/, (est) => ` (${n})${est}`);
    usati.add(p.toLowerCase());
    const scritto = new Promise((ok) => zip.once("entry", ok));
    zip.append(dati, { name: p, date: f.allegato.creatoIl });
    await scritto;
  }
  if (!files.length) zip.append("Nessun documento caricato per questo cantiere.\n", { name: "LEGGIMI.txt" });
  await zip.finalize();
}
