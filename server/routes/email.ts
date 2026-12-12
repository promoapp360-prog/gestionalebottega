// Testi preimpostati delle email e invio di documenti già caricati.
import type { Express } from "express";
import { and, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../db";
import { archivio } from "../storage";
import { richiedi } from "../auth";
import { ah, compila, registra, richiestaErrata } from "../util";
import { inviaEmail, testoEmail } from "../email";
import { aziendaCompleta } from "./impostazioni";
import { controllaAccessoEntita } from "./allegati";

/** Testo preimpostato già compilato con i valori indicati. */
export async function testoCompilato(tipo: string, valori: Record<string, string | number | null | undefined>) {
  const a = await aziendaCompleta();
  const t = await testoEmail(tipo);
  const v = { azienda: a.ragioneSociale ?? "", ...valori };
  return { oggetto: compila(t.oggetto, v), testo: compila(t.testo, v) };
}

/** Carica dall'archivio gli allegati indicati (con controllo dei permessi). */
export async function allegatiComeFile(req: any, ids: number[]) {
  if (!ids.length) return [];
  const righe = await db.select().from(schema.allegati).where(and(inArray(schema.allegati.id, ids), isNull(schema.allegati.eliminatoIl)));
  const out: { nome: string; dati: Buffer; tipo?: string }[] = [];
  for (const a of righe) {
    await controllaAccessoEntita(req, a.tipoEntita, a.idEntita, false);
    const dati = await archivio.leggi(a.chiave);
    if (dati) out.push({ nome: a.nome, dati, tipo: a.tipo ?? undefined });
  }
  return out;
}

export const schemaInvio = z.object({
  a: z.string().min(3, "Indica almeno un destinatario").max(1000),
  cc: z.string().max(1000).optional(),
  oggetto: z.string().min(1, "Scrivi l'oggetto").max(500),
  testo: z.string().max(20000),
});

export const listaIndirizzi = (s: string | undefined) => (s ?? "").split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);

export function rotteEmail(app: Express) {
  app.get("/api/email/testo/:tipo", richiedi(), ah(async (req, res) => {
    const valori = Object.fromEntries(Object.entries(req.query).map(([k, v]) => [k, String(v)]));
    res.json(await testoCompilato(req.params.tipo, valori));
  }));

  // invio di file già caricati (documenti aziendali, documenti di cantiere, ...)
  app.post("/api/email/documenti", richiedi(), ah(async (req, res) => {
    const d = schemaInvio.extend({ allegati: z.array(z.number().int()).min(1, "Seleziona almeno un documento").max(50) }).parse(req.body);
    const files = await allegatiComeFile(req, d.allegati);
    if (!files.length) throw richiestaErrata("Nessun file trovato.");
    await inviaEmail({ a: listaIndirizzi(d.a), cc: listaIndirizzi(d.cc), oggetto: d.oggetto, testo: d.testo, allegati: files });
    await registra(req, "email", "allegati", null, `Inviati ${files.length} documenti a ${d.a}`);
    res.json({ ok: true });
  }));
}
