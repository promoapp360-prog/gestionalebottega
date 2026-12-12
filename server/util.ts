import type { Request, Response, NextFunction, RequestHandler } from "express";
import { ZodError } from "zod";
import { db, schema } from "./db";

export class ErroreHttp extends Error {
  constructor(public stato: number, messaggio: string) {
    super(messaggio);
  }
}
export const vietato = () => new ErroreHttp(403, "Non hai i permessi per questa operazione.");
export const nonTrovato = (cosa = "Elemento") => new ErroreHttp(404, `${cosa} non trovato.`);
export const richiestaErrata = (m: string) => new ErroreHttp(400, m);

/** Avvolge un gestore asincrono così gli errori arrivano al gestore centrale. */
export const ah =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown> | unknown): RequestHandler =>
  (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };

export function gestoreErrori(err: any, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ErroreHttp) return res.status(err.stato).json({ errore: err.message });
  if (err instanceof ZodError) {
    const primo = err.issues[0];
    const campo = primo?.path?.join(".");
    return res.status(400).json({
      errore: `Controlla i dati inseriti${campo ? ` (campo: ${campo})` : ""}.`,
      dettagli: err.issues.map((i) => ({ campo: i.path.join("."), messaggio: i.message })),
    });
  }
  if (err?.code === "LIMIT_FILE_SIZE") return res.status(413).json({ errore: "Il file è troppo grande." });
  if (err?.code === "23505") return res.status(409).json({ errore: "Esiste già un elemento con questi dati." });
  if (err?.code === "23503") return res.status(409).json({ errore: "Operazione non possibile: l'elemento è collegato ad altri dati." });
  if (err?.type === "entity.too.large") return res.status(413).json({ errore: "Dati troppo grandi." });
  console.error(err);
  res.status(500).json({ errore: "Si è verificato un errore. Riprova tra poco." });
}

export function idParam(req: Request, nome = "id"): number {
  const n = Number(req.params[nome]);
  if (!Number.isInteger(n) || n <= 0) throw richiestaErrata("Identificativo non valido.");
  return n;
}

/** Registra un'operazione nella cronologia attività. */
export async function registra(
  req: Request | null,
  azione: string,
  entita: string,
  idEntita?: number | null,
  descrizione?: string,
) {
  try {
    const u = req?.utente;
    await db.insert(schema.logAttivita).values({
      utenteId: u?.id ?? null,
      utenteNome: u?.nome ?? null,
      creatoDa: u?.id ?? null,
      azione,
      entita,
      idEntita: idEntita ?? null,
      descrizione: descrizione?.slice(0, 500),
    });
  } catch (e) {
    console.error("Cronologia non registrata", e);
  }
}

/** Sostituisce i segnaposto {nome} in un testo. */
export function compila(testo: string, valori: Record<string, string | number | null | undefined>): string {
  return testo.replace(/\{(\w+)\}/g, (_, k) => (valori[k] ?? "").toString());
}

export function nomeFileSicuro(nome: string): string {
  return nome.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w.\- ]+/g, "_").slice(0, 120) || "file";
}
