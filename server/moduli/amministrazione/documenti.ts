// Documenti aziendali (riquadri con file e scadenza), documenti di cantiere per cliente,
// riepilogo delle scadenze di subappaltatori, artigiani e operai.
import type { Express } from "express";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../../db";
import { richiedi } from "../../auth";
import { ah, richiestaErrata } from "../../util";
import { oggiRoma, statoScadenza } from "../../../shared/calcoli";
import { nomeCliente } from "../../../shared/formati";
import { titoloCantiere } from "./comuni";

async function allegatiDi(tipoEntita: string, ids: number[]) {
  const out = new Map<number, { id: number; nome: string; tipo: string | null; dimensione: number | null; creatoIl: Date; categoria: string | null }[]>();
  if (!ids.length) return out;
  const righe = await db.select({
    id: schema.allegati.id, idEntita: schema.allegati.idEntita, nome: schema.allegati.nome, tipo: schema.allegati.tipo,
    dimensione: schema.allegati.dimensione, creatoIl: schema.allegati.creatoIl, categoria: schema.allegati.categoria,
  }).from(schema.allegati)
    .where(and(eq(schema.allegati.tipoEntita, tipoEntita), inArray(schema.allegati.idEntita, ids), isNull(schema.allegati.eliminatoIl)))
    .orderBy(asc(schema.allegati.creatoIl));
  for (const { idEntita, ...a } of righe) {
    if (!out.has(idEntita)) out.set(idEntita, []);
    out.get(idEntita)!.push(a);
  }
  return out;
}

const TABELLE_PERSONALE: Record<string, { tabella: any; titolo: (r: any) => string }> = {
  subappaltatori: { tabella: schema.subappaltatori, titolo: (r) => r.ragioneSociale },
  artigiani: { tabella: schema.artigiani, titolo: (r) => r.nome },
  operai: { tabella: schema.operai, titolo: (r) => [r.nome, r.cognome].filter(Boolean).join(" ") },
};

export function rotteDocumenti(app: Express) {
  // riquadri dei documenti aziendali con i loro file
  app.get("/api/amministrazione/documenti-azienda", richiedi("amministrazione"), ah(async (_req, res) => {
    const docs = await db.select().from(schema.documentiAzienda).where(isNull(schema.documentiAzienda.eliminatoIl))
      .orderBy(asc(schema.documentiAzienda.ordine), asc(schema.documentiAzienda.id));
    const files = await allegatiDi("documenti_azienda", docs.map((d) => d.id));
    const oggi = oggiRoma();
    res.json(docs.map((d) => ({ ...d, stato: d.scadenza ? statoScadenza(d.scadenza, oggi) : null, allegati: files.get(d.id) ?? [] })));
  }));

  // vista trasversale: tutti i documenti dei cantieri di un cliente
  app.get("/api/amministrazione/documenti-cantiere", richiedi("amministrazione"), ah(async (req, res) => {
    const q = z.object({ clienteId: z.coerce.number().int().positive(), stato: z.string().optional(), cantiereId: z.coerce.number().int().positive().optional() }).parse(req.query);
    const [cl] = await db.select().from(schema.clienti).where(eq(schema.clienti.id, q.clienteId));
    if (!cl) throw richiestaErrata("Cliente non trovato.");
    const condC = [eq(schema.cantieri.clienteId, q.clienteId), isNull(schema.cantieri.eliminatoIl)];
    if (q.cantiereId) condC.push(eq(schema.cantieri.id, q.cantiereId));
    const cantieri = await db.select().from(schema.cantieri).where(and(...condC)).orderBy(desc(schema.cantieri.id));
    const ids = cantieri.map((c) => c.id);
    const condD = [isNull(schema.cantiereDocumenti.eliminatoIl), ids.length ? inArray(schema.cantiereDocumenti.cantiereId, ids) : eq(schema.cantiereDocumenti.id, -1)];
    const tutti = ids.length ? await db.select().from(schema.cantiereDocumenti).where(and(...condD)).orderBy(asc(schema.cantiereDocumenti.ordine), asc(schema.cantiereDocumenti.id)) : [];
    const documenti = q.stato ? tutti.filter((d) => d.stato === q.stato) : tutti;
    const fileDoc = await allegatiDi("cantiere_documenti", documenti.map((d) => d.id));
    const fileCantiere = await allegatiDi("cantieri", ids);
    const cartelle = ids.length ? await db.select().from(schema.cantiereCartelle).where(and(inArray(schema.cantiereCartelle.cantiereId, ids), isNull(schema.cantiereCartelle.eliminatoIl))) : [];
    const nomeCartella = new Map(cartelle.map((c) => [c.id, c.nome]));
    const oggi = oggiRoma();
    res.json({
      cliente: { id: cl.id, nome: nomeCliente(cl) },
      cantieri: cantieri.map((c) => {
        const suoi = tutti.filter((d) => d.cantiereId === c.id);
        return {
          id: c.id, titolo: titoloCantiere(c), indirizzo: c.indirizzo, stato: c.stato,
          conteggi: {
            totale: suoi.length,
            da_completare: suoi.filter((d) => d.stato === "da_completare").length,
            in_lavorazione: suoi.filter((d) => d.stato === "in_lavorazione").length,
            completato: suoi.filter((d) => d.stato === "completato").length,
          },
          documenti: documenti.filter((d) => d.cantiereId === c.id).map((d) => ({
            ...d, cartella: d.cartellaId ? nomeCartella.get(d.cartellaId) ?? null : null,
            statoScadenza: d.scadenza && d.stato !== "completato" ? statoScadenza(d.scadenza, oggi) : null,
            allegati: fileDoc.get(d.id) ?? [],
          })),
          altriFile: fileCantiere.get(c.id) ?? [],
        };
      }),
    });
  }));

  // scadenze aperte di subappaltatori / artigiani / operai, con il nome della persona
  app.get("/api/amministrazione/scadenze-personale", richiedi("personale"), ah(async (req, res) => {
    const tipo = z.enum(["subappaltatori", "artigiani", "operai"]).parse(req.query.tipoEntita);
    const t = TABELLE_PERSONALE[tipo];
    const sc = await db.select().from(schema.scadenze)
      .where(and(eq(schema.scadenze.tipoEntita, tipo), isNull(schema.scadenze.eliminatoIl), eq(schema.scadenze.completata, false)))
      .orderBy(asc(schema.scadenze.data));
    const ids = [...new Set(sc.map((s) => s.idEntita))];
    const persone = ids.length ? ((await db.select().from(t.tabella).where(and(inArray(t.tabella.id, ids), isNull(t.tabella.eliminatoIl)))) as any[]) : [];
    const nomi = new Map(persone.map((p) => [p.id, t.titolo(p)]));
    const oggi = oggiRoma();
    res.json(sc.filter((s) => nomi.has(s.idEntita)).map((s) => ({ ...s, nome: nomi.get(s.idEntita), stato: statoScadenza(s.data, oggi) })));
  }));
}
