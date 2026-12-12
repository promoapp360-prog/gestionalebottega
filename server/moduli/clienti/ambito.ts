// Ambito di visibilità del modulo clienti/pratiche: il Commerciale vede solo clienti e pratiche propri.
// La regola dei clienti è la stessa di server/crud.ts (ambito delle risorse "clienti"):
// clienti creati da lui oppure collegati a una pratica di cui è il commerciale.
import type { Request } from "express";
import { and, eq, inArray, isNull, or, type SQL } from "drizzle-orm";
import { db, schema } from "../../db";
import { ErroreHttp, nonTrovato } from "../../util";

const C = schema.clienti;
const P = schema.pratiche;

export const eCommerciale = (req: Request) => req.utente?.ruolo === "commerciale";

/** Condizione SQL sui clienti visibili all'utente (undefined = tutti). */
export function condizioneClienti(req: Request): SQL | undefined {
  if (!eCommerciale(req)) return undefined;
  const u = req.utente!.id;
  return or(
    eq(C.creatoDa, u),
    inArray(C.id, db.select({ id: P.clienteId }).from(P).where(eq(P.commercialeId, u))),
  );
}

/** Condizione SQL sulle pratiche visibili all'utente (undefined = tutte). */
export function condizionePratiche(req: Request): SQL | undefined {
  if (!eCommerciale(req)) return undefined;
  const u = req.utente!.id;
  return or(eq(P.commercialeId, u), eq(P.creatoDa, u));
}

export async function clienteVisibile(req: Request, id: number) {
  const [c] = await db.select().from(C).where(and(eq(C.id, id), isNull(C.eliminatoIl), condizioneClienti(req)));
  if (!c) throw nonTrovato("Cliente");
  return c;
}

export async function praticaVisibile(req: Request, id: number) {
  const [p] = await db.select().from(P).where(and(eq(P.id, id), isNull(P.eliminatoIl), condizionePratiche(req)));
  if (!p) throw new ErroreHttp(404, "Pratica non trovata.");
  return p;
}
