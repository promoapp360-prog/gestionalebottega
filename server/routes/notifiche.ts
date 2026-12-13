// Notifiche (campanella): calcolate quando l'utente apre l'app, senza processi sempre accesi.
import type { Express, Request } from "express";
import { and, desc, eq, inArray, isNull, lt, lte, not, or, sql } from "drizzle-orm";
import { db, schema } from "../db";
import { richiedi } from "../auth";
import { ah, idParam } from "../util";
import { puo } from "../../shared/permessi";
import { aggiungiGiorni, oggiRoma } from "../../shared/calcoli";
import { data as fmtData, euro } from "../../shared/formati";
import { TIPI_SCADENZA, etichetta } from "../../shared/costanti";
import { leggiConfigPreventivi } from "./impostazioni";

const LINK_SCADENZA: Record<string, string> = {
  mezzi: "/mezzi", attrezzature: "/attrezzature", subappaltatori: "/subappaltatori", artigiani: "/artigiani", operai: "/operai",
};

async function generaNotifiche(req: Request) {
  const u = req.utente!;
  const oggi = oggiRoma();
  const tra30 = aggiungiGiorni(oggi, 30);
  const nuove: { chiave: string; tipo: string; testo: string; link?: string }[] = [];

  if (puo(u.ruolo, "amministrazione") || puo(u.ruolo, "mezzi")) {
    const sc = await db.select().from(schema.scadenze)
      .where(and(isNull(schema.scadenze.eliminatoIl), eq(schema.scadenze.completata, false), lte(schema.scadenze.data, tra30))).limit(100);
    for (const s of sc) {
      if (!LINK_SCADENZA[s.tipoEntita]) continue;
      if (s.tipoEntita !== "mezzi" && s.tipoEntita !== "attrezzature" && !puo(u.ruolo, "amministrazione")) continue;
      const scaduta = s.data < oggi;
      nuove.push({
        chiave: `scadenza-${s.id}-${s.data}-${scaduta ? "s" : "p"}`,
        tipo: "scadenza",
        testo: `${etichetta(TIPI_SCADENZA, s.tipo)}${s.descrizione ? ` (${s.descrizione})` : ""}: ${scaduta ? "scaduta" : "scade"} il ${fmtData(s.data)}`,
        link: LINK_SCADENZA[s.tipoEntita],
      });
    }
  }
  if (puo(u.ruolo, "amministrazione")) {
    const docs = await db.select().from(schema.documentiAzienda)
      .where(and(isNull(schema.documentiAzienda.eliminatoIl), lte(schema.documentiAzienda.scadenza, tra30))).limit(50);
    for (const d of docs) nuove.push({ chiave: `docaz-${d.id}-${d.scadenza}`, tipo: "scadenza", testo: `${d.nome}: scade il ${fmtData(d.scadenza)}`, link: "/documenti-azienda" });
  }
  if (puo(u.ruolo, "economica")) {
    const rate = await db.select({ r: schema.cantiereRate, nome: schema.cantieri.nome, indirizzo: schema.cantieri.indirizzo })
      .from(schema.cantiereRate).innerJoin(schema.cantieri, eq(schema.cantieri.id, schema.cantiereRate.cantiereId))
      .where(and(isNull(schema.cantiereRate.eliminatoIl), isNull(schema.cantieri.eliminatoIl), eq(schema.cantiereRate.pagata, false), lt(schema.cantiereRate.dataPrevista, oggi))).limit(50);
    for (const { r, nome, indirizzo } of rate) {
      nuove.push({ chiave: `rata-${r.id}-${r.dataPrevista}`, tipo: "rata", testo: `Rata scaduta: ${r.descrizione} ${euro(r.importo)} - ${nome || indirizzo || "cantiere"}`, link: `/cantieri/${r.cantiereId}?scheda=economica` });
    }
  }
  if (u.ruolo === "commerciale") {
    const p = await db.select().from(schema.pratiche)
      .where(and(isNull(schema.pratiche.eliminatoIl), eq(schema.pratiche.commercialeId, u.id), not(eq(schema.pratiche.creatoDa, u.id)))).limit(50);
    for (const x of p) nuove.push({ chiave: `pratica-${x.id}`, tipo: "pratica", testo: `Ti è stata assegnata la pratica: ${x.titolo || x.descrizione?.slice(0, 60) || x.id}`, link: `/pratiche/${x.id}` });
  }
  if (puo(u.ruolo, "contatti")) {
    // contatti nuovi: i miei e, per chi li smista, quelli non ancora assegnati
    const K = schema.contatti;
    const di = puo(u.ruolo, "contattiTutti") || u.ruolo === "commerciale" ? or(eq(K.assegnatoA, u.id), isNull(K.assegnatoA)) : eq(K.assegnatoA, u.id);
    const nuovi = await db.select().from(K).where(and(isNull(K.eliminatoIl), eq(K.stato, "nuovo"), di)).orderBy(desc(K.id)).limit(50);
    for (const x of nuovi) {
      const nome = [x.nome, x.cognome].filter(Boolean).join(" ") || x.telefono || x.email || `n. ${x.id}`;
      nuove.push({ chiave: `contatto-${x.id}`, tipo: "contatto", testo: `Nuovo contatto${x.fonte === "meta" ? " da Facebook / Instagram" : ""}: ${nome}`, link: `/contatti/${x.id}` });
    }
  }
  if (u.ruolo === "ufficio_tecnico") {
    const p = await db.select().from(schema.pratiche).where(and(isNull(schema.pratiche.eliminatoIl), eq(schema.pratiche.stato, "ufficio_tecnico"))).limit(50);
    for (const x of p) nuove.push({ chiave: `pratica-ut-${x.id}`, tipo: "pratica", testo: `Pratica da lavorare: ${x.titolo || x.id}`, link: `/pratiche/${x.id}` });
  }
  if (puo(u.ruolo, "preventiviScrivi")) {
    const cfg = await leggiConfigPreventivi();
    const limite = new Date(Date.now() - cfg.giorniFermo * 86_400_000);
    const p = await db.select().from(schema.preventivi)
      .where(and(isNull(schema.preventivi.eliminatoIl), not(inArray(schema.preventivi.stato, ["accettato", "rifiutato"])), lt(schema.preventivi.modificatoIl, limite))).limit(50);
    for (const x of p) nuove.push({ chiave: `fermo-${x.id}-${x.modificatoIl.toISOString().slice(0, 10)}`, tipo: "preventivo", testo: `Preventivo ${x.numero} fermo da più di ${cfg.giorniFermo} giorni`, link: `/preventivi/${x.id}` });
  }
  const prom = await db.select().from(schema.promemoria)
    .where(and(isNull(schema.promemoria.eliminatoIl), eq(schema.promemoria.fatto, false), or(eq(schema.promemoria.utenteId, u.id), and(isNull(schema.promemoria.utenteId), eq(schema.promemoria.creatoDa, u.id))), lte(schema.promemoria.dataOra, new Date(Date.now() + 3600_000)))).limit(50);
  for (const x of prom) nuove.push({ chiave: `prom-${x.id}`, tipo: "promemoria", testo: `Promemoria: ${x.testo}`, link: "/promemoria" });

  if (nuove.length) {
    await db.insert(schema.notifiche).values(nuove.map((n) => ({ ...n, utenteId: u.id }))).onConflictDoNothing();
  }
}

export function rotteNotifiche(app: Express) {
  app.get("/api/notifiche", richiedi(), ah(async (req, res) => {
    await generaNotifiche(req);
    // pulizia: notifiche lette più vecchie di 60 giorni
    await db.delete(schema.notifiche).where(and(eq(schema.notifiche.letta, true), lt(schema.notifiche.creatoIl, new Date(Date.now() - 60 * 86_400_000))));
    const r = await db.select().from(schema.notifiche).where(and(eq(schema.notifiche.utenteId, req.utente!.id), isNull(schema.notifiche.eliminatoIl)))
      .orderBy(schema.notifiche.letta, desc(schema.notifiche.creatoIl)).limit(50);
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.notifiche)
      .where(and(eq(schema.notifiche.utenteId, req.utente!.id), eq(schema.notifiche.letta, false), isNull(schema.notifiche.eliminatoIl)));
    res.json({ voci: r, nonLette: n });
  }));

  app.post("/api/notifiche/:id/letta", richiedi(), ah(async (req, res) => {
    await db.update(schema.notifiche).set({ letta: true }).where(and(eq(schema.notifiche.id, idParam(req)), eq(schema.notifiche.utenteId, req.utente!.id)));
    res.json({ ok: true });
  }));

  app.post("/api/notifiche/tutte-lette", richiedi(), ah(async (req, res) => {
    await db.update(schema.notifiche).set({ letta: true }).where(eq(schema.notifiche.utenteId, req.utente!.id));
    res.json({ ok: true });
  }));
}
