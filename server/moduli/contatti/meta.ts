// Ricezione dei contatti da Meta (indirizzo pubblico, protetto dalla firma) e pagina di collegamento nelle Impostazioni.
import type { Express, Request } from "express";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db";
import { richiedi } from "../../auth";
import { ErroreHttp, ah, idParam, registra, richiestaErrata } from "../../util";
import {
  ErroreMeta, VERSIONE_API, avvisiLead, chiaviMeta, collegaPagina, firmaValida, leadRecenti, leggiLead, statoPagina,
} from "../../integrazioni/meta";
import { T, avvisaPerEmail, completaDaMeta, contattoVisibile, leggiImpostazioni, salvaDaMeta, salvaImpostazioni } from "./dati";

/** Gli errori di Meta diventano messaggi leggibili invece di un generico "errore". */
async function conMeta<R>(fn: () => Promise<R>): Promise<R> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ErroreMeta) throw new ErroreHttp(502, e.message);
    throw e;
  }
}

const indirizzoBase = (req: Request) => `${req.protocol}://${req.get("host")}`;

export function rotteMeta(app: Express) {
  // 1) Verifica dell'indirizzo: Meta la fa una volta, quando si salva il webhook nella sua pagina
  app.get("/api/meta/webhook", (req, res) => {
    const { tokenVerifica } = chiaviMeta();
    const q = req.query as Record<string, unknown>;
    const sfida = String(q["hub.challenge"] ?? "");
    if (tokenVerifica && q["hub.mode"] === "subscribe" && q["hub.verify_token"] === tokenVerifica && /^[\w-]{1,200}$/.test(sfida)) {
      return res.status(200).type("text/plain").send(sfida);
    }
    res.status(403).type("text/plain").send("Verifica non riuscita");
  });

  // 2) Avviso di un modulo compilato. Tutto il lavoro si fa prima di rispondere:
  //    con la pubblicazione Autoscale il server può fermarsi subito dopo la risposta.
  app.post("/api/meta/webhook", ah(async (req, res) => {
    const { segretoApp, tokenPagina } = chiaviMeta();
    if (!segretoApp) return res.status(503).json({ errore: "Collegamento a Meta non configurato." });
    if (!firmaValida((req as any).corpoGrezzo, req.get("x-hub-signature-256"), segretoApp)) {
      return res.status(401).json({ errore: "Firma non valida." });
    }
    for (const a of avvisiLead(req.body).slice(0, 50)) {
      try {
        let lead = null;
        if (tokenPagina) {
          try {
            lead = await leggiLead(a.leadId);
          } catch (e: any) {
            console.error(`Meta: contatto ${a.leadId} non letto:`, e?.message ?? e);
          }
        }
        const c = await salvaDaMeta(a.leadId, lead, a.creatoIl);
        if (c) {
          await registra(null, "crea", "contatti", c.id, "Nuovo contatto arrivato da Meta");
          if (lead) await avvisaPerEmail(c, indirizzoBase(req));
        }
      } catch (e) {
        console.error(`Meta: contatto ${a.leadId} non salvato:`, e);
      }
    }
    await salvaImpostazioni({ ultimoAvvisoMeta: new Date().toISOString() }).catch(() => {});
    res.json({ ok: true });
  }));

  // ---------- Impostazioni › Contatti ----------
  app.get("/api/impostazioni/contatti", richiedi("impostazioni"), ah(async (req, res) => {
    const k = chiaviMeta();
    const imp = await leggiImpostazioni();
    const [daLeggere] = await db.select({ id: T.id }).from(T).where(and(eq(T.metaDaLeggere, true), isNull(T.eliminatoIl))).limit(1);
    res.json({
      config: imp.config,
      emailAvvisi: imp.emailAvvisi,
      meta: {
        // mai i valori: solo se ci sono
        segretoApp: !!k.segretoApp, tokenVerifica: !!k.tokenVerifica, tokenPagina: !!k.tokenPagina,
        versione: VERSIONE_API, ultimoAvviso: imp.ultimoAvvisoMeta, daLeggere: !!daLeggere,
        indirizzo: `${indirizzoBase(req)}/api/meta/webhook`,
      },
    });
  }));

  app.put("/api/impostazioni/contatti", richiedi("impostazioni"), ah(async (req, res) => {
    const d = z.object({
      assegnazione: z.enum(["nessuno", "fisso", "rotazione"]),
      utenteId: z.coerce.number().int().positive().nullable().optional(),
      avvisoEmail: z.boolean(),
    }).parse(req.body);
    if (d.assegnazione === "fisso" && !d.utenteId) throw richiestaErrata("Scegli a chi assegnare i nuovi contatti.");
    await salvaImpostazioni({ assegnazione: d.assegnazione, utenteId: d.assegnazione === "fisso" ? d.utenteId : null, avvisoEmail: d.avvisoEmail });
    await registra(req, "modifica", "impostazioni", null, "Impostazioni dei contatti");
    res.json((await leggiImpostazioni()).config);
  }));

  app.post("/api/meta/verifica", richiedi("impostazioni"), ah(async (_req, res) => {
    res.json(await conMeta(statoPagina));
  }));

  app.post("/api/meta/collega", richiedi("impostazioni"), ah(async (req, res) => {
    const s = await conMeta(collegaPagina);
    await registra(req, "modifica", "impostazioni", null, `Meta: pagina "${s.nome}" collegata`);
    res.json(s);
  }));

  // Scarica i contatti recenti: recupera quelli arrivati prima del collegamento o mentre il token era scaduto
  app.post("/api/meta/scarica", richiedi("impostazioni"), ah(async (req, res) => {
    const { giorni } = z.object({ giorni: z.coerce.number().int().min(1).max(90).default(30) }).parse(req.body ?? {});
    const lead = await conMeta(() => leadRecenti(giorni));
    let nuovi = 0;
    for (const l of lead) if (await salvaDaMeta(l.leadId, l, l.creatoIl)) nuovi++;
    // completa quelli rimasti senza dati
    const incompleti = await db.select().from(T).where(and(eq(T.metaDaLeggere, true), isNull(T.eliminatoIl))).limit(50);
    let completati = 0;
    for (const c of incompleti) {
      if (!c.metaLeadId) continue;
      try {
        await completaDaMeta(c.id, await leggiLead(c.metaLeadId));
        completati++;
      } catch {
        // resta da leggere
      }
    }
    await registra(req, "importa", "contatti", null, `Meta: ${nuovi} nuovi contatti scaricati, ${completati} completati`);
    res.json({ trovati: lead.length, nuovi, completati });
  }));

  // Rilegge da Meta i dati di un contatto rimasto incompleto
  app.post("/api/contatti/:id/rileggi", richiedi("contatti"), ah(async (req, res) => {
    const c = await contattoVisibile(req, idParam(req));
    if (!c.metaLeadId) throw richiestaErrata("Questo contatto non arriva da Meta.");
    res.json(await completaDaMeta(c.id, await conMeta(() => leggiLead(c.metaLeadId!))));
  }));
}
