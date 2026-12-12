// Prezzario: vista completa (categorie + voci), azioni sulle categorie (duplica, elimina con le voci,
// ripristino dal cestino insieme alle voci, aumento percentuale dei prezzi).
import type { Express, Request } from "express";
import { and, asc, eq, ilike, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../../db";
import { richiedi } from "../../auth";
import { ah, idParam, nonTrovato, registra, richiestaErrata } from "../../util";
import { ripulisci } from "../../crud";
import { RISORSE } from "../../../shared/risorse";
import { puo } from "../../../shared/permessi";
import * as C from "../../../shared/calcoli";

const defVoci = RISORSE.prezzario_voci;
const tCat = schema.prezzarioCategorie;
const tVoci = schema.prezzarioVoci;

/** Voce pronta per l'uscita: campi interni tolti a chi non li può vedere, margine solo per chi può. */
export function voceUscita(r: typeof tVoci.$inferSelect, req: Request) {
  const out: Record<string, any> = ripulisci(defVoci, r, req);
  if (puo(req.utente?.ruolo, "prezziInterni")) out.margine = r.prezzoSub === null ? null : C.marginePrezzario(r.prezzo, r.prezzoSub);
  delete out.eliminatoIl;
  return out;
}

export async function categorieAttive() {
  return db.select().from(tCat).where(isNull(tCat.eliminatoIl)).orderBy(asc(tCat.ordine), asc(tCat.id));
}

async function categoria(id: number) {
  const [c] = await db.select().from(tCat).where(and(eq(tCat.id, id), isNull(tCat.eliminatoIl)));
  if (!c) throw nonTrovato("Categoria");
  return c;
}

export function rotteVoci(app: Express) {
  // tutto il prezzario in una volta (categorie con conteggio + voci delle categorie attive)
  app.get("/api/prezzario", richiedi("preventiviLeggi"), ah(async (req, res) => {
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const categorie = await categorieAttive();
    const cond = [isNull(tVoci.eliminatoIl), isNull(tCat.eliminatoIl)];
    for (const p of q.split(/\s+/).filter(Boolean).slice(0, 5)) {
      cond.push(or(ilike(tVoci.codice, `%${p}%`), ilike(tVoci.descrizione, `%${p}%`))!);
    }
    const righe = await db.select({ v: tVoci }).from(tVoci).innerJoin(tCat, eq(tCat.id, tVoci.categoriaId))
      .where(and(...cond)).orderBy(asc(tCat.ordine), asc(tCat.id), asc(tVoci.ordine), asc(tVoci.id)).limit(10000);
    const conteggi = new Map<number, number>();
    for (const { v } of righe) conteggi.set(v.categoriaId, (conteggi.get(v.categoriaId) ?? 0) + 1);
    res.json({
      categorie: categorie.map((c) => ({ id: c.id, nome: c.nome, ordine: c.ordine, esempio: c.esempio, voci: conteggi.get(c.id) ?? 0 })),
      voci: righe.map(({ v }) => voceUscita(v, req)),
      interni: puo(req.utente?.ruolo, "prezziInterni"),
    });
  }));

  // duplica una categoria con tutte le sue voci, subito dopo l'originale
  app.post("/api/prezzario/categorie/:id/duplica", richiedi("prezzario"), ah(async (req, res) => {
    const c = await categoria(idParam(req));
    const { nome } = z.object({ nome: z.string().trim().min(1).max(200).optional() }).parse(req.body ?? {});
    const nuova = await db.transaction(async (tx) => {
      await tx.update(tCat).set({ ordine: sql`${tCat.ordine} + 1` }).where(and(isNull(tCat.eliminatoIl), sql`${tCat.ordine} > ${c.ordine}`));
      const [n] = await tx.insert(tCat).values({ nome: nome ?? `${c.nome} (copia)`, ordine: c.ordine + 1, creatoDa: req.utente!.id }).returning();
      const voci = await tx.select().from(tVoci).where(and(eq(tVoci.categoriaId, c.id), isNull(tVoci.eliminatoIl))).orderBy(asc(tVoci.ordine), asc(tVoci.id));
      if (voci.length) {
        await tx.insert(tVoci).values(voci.map((v, i) => ({
          categoriaId: n.id, codice: v.codice, descrizione: v.descrizione, um: v.um, prezzo: v.prezzo,
          prezzoSub: v.prezzoSub, ricarico: v.ricarico, ordine: i, creatoDa: req.utente!.id,
        })));
      }
      return { ...n, voci: voci.length };
    });
    await registra(req, "crea", "prezzario_categorie", nuova.id, `Categoria duplicata: ${c.nome} → ${nuova.nome} (${nuova.voci} voci)`);
    res.status(201).json(nuova);
  }));

  // aumenta (o diminuisce) di una percentuale tutti i prezzi della categoria
  app.post("/api/prezzario/categorie/:id/aumenta", richiedi("prezzario"), ah(async (req, res) => {
    const c = await categoria(idParam(req));
    const d = z.object({
      percentuale: z.number().finite().min(-90, "La riduzione massima è del 90%").max(1000, "Percentuale troppo alta").refine((v) => v !== 0, "Indica una percentuale diversa da zero"),
      anchePrezzoSub: z.boolean().default(true),
    }).parse(req.body);
    const sub = d.anchePrezzoSub && puo(req.utente!.ruolo, "prezziInterni");
    const fattore = 1 + d.percentuale / 100;
    const n = await db.transaction(async (tx) => {
      const voci = await tx.select().from(tVoci).where(and(eq(tVoci.categoriaId, c.id), isNull(tVoci.eliminatoIl)));
      for (const v of voci) {
        const prezzo = C.arrotonda(Number(v.prezzo) * fattore);
        const prezzoSub = sub && v.prezzoSub !== null ? C.arrotonda(Number(v.prezzoSub) * fattore) : v.prezzoSub;
        await tx.update(tVoci).set({ prezzo, prezzoSub, ricarico: prezzoSub ? C.ricaricoDaPrezzi(prezzo, prezzoSub) : v.ricarico, modificatoIl: new Date() }).where(eq(tVoci.id, v.id));
      }
      return voci.length;
    });
    await registra(req, "modifica", "prezzario_categorie", c.id, `Prezzi ${d.percentuale > 0 ? "aumentati" : "ridotti"} del ${C.arrotonda(Math.abs(d.percentuale))}%${sub ? " (anche prezzi subappaltatore)" : ""}: ${c.nome}, ${n} voci`);
    res.json({ voci: n });
  }));

  // eliminazione della categoria: va nel cestino insieme alle sue voci (stesso istante)
  app.delete("/api/prezzario_categorie/:id", richiedi("prezzario"), ah(async (req, res) => {
    const c = await categoria(idParam(req));
    const ora = new Date();
    const n = await db.transaction(async (tx) => {
      await tx.update(tCat).set({ eliminatoIl: ora }).where(eq(tCat.id, c.id));
      const r = await tx.update(tVoci).set({ eliminatoIl: ora }).where(and(eq(tVoci.categoriaId, c.id), isNull(tVoci.eliminatoIl))).returning({ id: tVoci.id });
      return r.length;
    });
    await registra(req, "elimina", "prezzario_categorie", c.id, `Categoria: ${c.nome} (con ${n} voci)`);
    res.json({ ok: true, voci: n });
  }));

  // ripristino dal cestino: tornano anche le voci eliminate insieme alla categoria
  app.post("/api/cestino/prezzario_categorie/:id/ripristina", richiedi("cestino"), ah(async (req, res) => {
    const id = idParam(req);
    const [c] = await db.select().from(tCat).where(eq(tCat.id, id));
    if (!c) throw nonTrovato("Categoria");
    if (!c.eliminatoIl) throw richiestaErrata("La categoria non è nel cestino.");
    await db.transaction(async (tx) => {
      await tx.update(tVoci).set({ eliminatoIl: null }).where(and(eq(tVoci.categoriaId, id), eq(tVoci.eliminatoIl, c.eliminatoIl!)));
      await tx.update(tCat).set({ eliminatoIl: null }).where(eq(tCat.id, id));
    });
    await registra(req, "ripristina", "prezzario_categorie", id, `Ripristino da cestino: ${c.nome} (con le sue voci)`);
    res.json({ ok: true });
  }));

  // una voce ripristinata da sola dentro una categoria ancora nel cestino resterebbe invisibile: lo si spiega
  app.post("/api/cestino/prezzario_voci/:id/ripristina", richiedi("cestino"), ah(async (req, res, next) => {
    const id = idParam(req);
    const [v] = await db.select({ cat: tCat.eliminatoIl, nome: tCat.nome }).from(tVoci).innerJoin(tCat, eq(tCat.id, tVoci.categoriaId)).where(eq(tVoci.id, id));
    if (v?.cat) throw richiestaErrata(`Ripristina prima la categoria "${v.nome}": la voce tornerà insieme a lei.`);
    next();
  }));
}
