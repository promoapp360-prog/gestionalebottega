// Funzioni comuni del modulo amministrazione: scelta dei cantieri (con i limiti del tecnico di cantiere).
import type { Express, Request } from "express";
import { and, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { db, schema } from "../../db";
import { richiedi } from "../../auth";
import { ah, idParam, nonTrovato, vietato } from "../../util";
import { cantieriAssegnati } from "../../crud";
import { puo, type Permesso } from "../../../shared/permessi";
import { nomeCliente } from "../../../shared/formati";

export const titoloCantiere = (c: { id: number; nome?: string | null; indirizzo?: string | null }) => c.nome || c.indirizzo || `Cantiere ${c.id}`;

const PERMESSI_SCELTA: Permesso[] = ["amministrazione", "fatture", "presenze", "personale"];

/** Cantieri che l'utente può scegliere (il tecnico di cantiere solo i suoi). */
export async function cantieriVisibili(req: Request, opz: { q?: string; id?: number; limite?: number } = {}) {
  const u = req.utente!;
  const cond: SQL[] = [isNull(schema.cantieri.eliminatoIl)];
  if (u.ruolo === "tecnico_cantiere") {
    const ids = await cantieriAssegnati(u.id);
    if (!ids.length) return [];
    cond.push(inArray(schema.cantieri.id, ids));
  }
  if (opz.id) cond.push(eq(schema.cantieri.id, opz.id));
  const q = (opz.q ?? "").trim();
  if (q) {
    for (const p of q.split(/\s+/).slice(0, 4)) {
      cond.push(or(
        ilike(schema.cantieri.nome, `%${p}%`), ilike(schema.cantieri.indirizzo, `%${p}%`),
        ilike(schema.clienti.nome, `%${p}%`), ilike(schema.clienti.cognome, `%${p}%`), ilike(schema.clienti.ragioneSociale, `%${p}%`),
      )!);
    }
  }
  const righe = await db
    .select({ c: schema.cantieri, cl: schema.clienti })
    .from(schema.cantieri)
    .leftJoin(schema.clienti, eq(schema.clienti.id, schema.cantieri.clienteId))
    .where(and(...cond))
    .orderBy(sql`case ${schema.cantieri.stato} when 'attivo' then 0 when 'preparazione' then 1 else 2 end`, desc(schema.cantieri.id))
    .limit(opz.limite ?? 50);
  return righe.map(({ c, cl }) => ({
    id: c.id,
    titolo: `${titoloCantiere(c)}${cl ? ` - ${nomeCliente(cl)}` : ""}`,
    nome: c.nome,
    indirizzo: c.indirizzo,
    stato: c.stato,
    clienteId: c.clienteId,
    cliente: cl ? nomeCliente(cl) : null,
    subappaltatoreId: c.subappaltatoreId,
  }));
}

export function rotteComuni(app: Express) {
  // scelta del cantiere (usata da pratiche amministrative, contratti, fatture, presenze)
  app.get("/api/amministrazione/cantieri", richiedi(), ah(async (req, res) => {
    if (!PERMESSI_SCELTA.some((p) => puo(req.utente!.ruolo, p))) throw vietato();
    const perPagina = Math.min(100, Math.max(1, Number(req.query.perPagina) || 30));
    const righe = await cantieriVisibili(req, { q: String(req.query.q ?? ""), limite: perPagina });
    res.json({ righe, totale: righe.length, pagina: 1, perPagina, relazioni: {} });
  }));
  app.get("/api/amministrazione/cantieri/:id", richiedi(), ah(async (req, res) => {
    if (!PERMESSI_SCELTA.some((p) => puo(req.utente!.ruolo, p))) throw vietato();
    const [r] = await cantieriVisibili(req, { id: idParam(req) });
    if (!r) throw nonTrovato("Cantiere");
    res.json(r);
  }));
}

