// Rotte specifiche del modulo "cassa" (solo Titolare e Amministratore: permesso "cassa").
// Conti e costi fissi usano le rotte generiche (/api/conti, /api/costi_fissi); qui:
// movimenti con impronta anti-doppioni, importazione dalla banca, panoramica, entrate/uscite,
// proiezione, riconciliazione, prima nota (Excel, PDF, email), rendiconto, costi variabili.
import type { Express, Request } from "express";
import { and, asc, desc, eq, gte, ilike, inArray, isNotNull, isNull, lte, ne, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../db";
import { richiedi } from "../auth";
import { ah, ErroreHttp, idParam, nonTrovato, registra, richiestaErrata } from "../util";
import { ripulisci, risolviRelazioni, schemaScrittura } from "../crud";
import { RISORSE } from "../../shared/risorse";
import * as C from "../../shared/calcoli";
import * as F from "../../shared/formati";
import { inviaEmail } from "../email";
import { listaIndirizzi, schemaInvio } from "../routes/email";
import { aziendaCompleta } from "../routes/impostazioni";
import { inviaPdf } from "../pdf/base";
import { descriviPeriodo, pdfPrimaNota, pdfRendiconto } from "../pdf/cassa";
import { fonteDaFile, impronta, improntePerLotto } from "../integrazioni/banca";
import * as D from "./cassa/dati";
import { excelPrimaNota, excelRendiconto } from "./cassa/excel";

const { movimenti, conti, cantiereRate, fatture, costiFissi } = schema;
const defMov = RISORSE.movimenti;
const sCrea = schemaScrittura(defMov, false);
const sModifica = schemaScrittura(defMov, true);
const n0 = (v: unknown) => C.num(v as any) ?? 0;
const DATA = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

// ---------- utilità ----------
async function contoValido(id: number) {
  const [c] = await db.select().from(conti).where(and(eq(conti.id, id), isNull(conti.eliminatoIl)));
  if (!c) throw richiestaErrata("Conto non trovato.");
  return c;
}

/** Impronta per un movimento inserito a mano: se esiste già un movimento uguale si usa l'occorrenza successiva. */
async function improntaLibera(contoId: number, m: { data: string; importo: number; descrizione: string | null }, escludiId?: number) {
  for (let n = 1; n < 500; n++) {
    const imp = impronta(contoId, { data: m.data, importo: m.importo, descrizione: m.descrizione ?? "" }, n);
    const cond: SQL[] = [eq(movimenti.impronta, imp), isNull(movimenti.eliminatoIl)];
    if (escludiId) cond.push(ne(movimenti.id, escludiId));
    const [x] = await db.select({ id: movimenti.id }).from(movimenti).where(and(...cond)).limit(1);
    if (!x) return imp;
  }
  return impronta(contoId, { data: m.data, importo: m.importo, descrizione: `${m.descrizione ?? ""} ${Date.now()}` });
}

function filtriPrimaNota(q: Record<string, any>): D.FiltriPrimaNota {
  const s = z.object({
    contoId: z.coerce.number().int().positive().optional().catch(undefined),
    categoria: z.string().max(100).optional().catch(undefined),
    cantiereId: z.coerce.number().int().positive().optional().catch(undefined),
    da: DATA.optional().catch(undefined),
    a: DATA.optional().catch(undefined),
  });
  const f = s.parse({ ...q, categoria: q.categoria || undefined, contoId: q.contoId || undefined, cantiereId: q.cantiereId || undefined, da: q.da || undefined, a: q.a || undefined });
  return f;
}

/** Toglie l'abbinamento di un movimento e riporta rata/fattura a "non pagata". */
async function annullaAbbinamento(tx: any, m: typeof movimenti.$inferSelect) {
  const restaCollegato = async (campo: "rataId" | "fatturaId", id: number) => {
    const [x] = await tx.select({ id: movimenti.id }).from(movimenti)
      .where(and(eq(movimenti[campo], id), isNull(movimenti.eliminatoIl), ne(movimenti.id, m.id))).limit(1);
    return !!x;
  };
  const toccate: string[] = [];
  if (m.rataId && !(await restaCollegato("rataId", m.rataId))) {
    await tx.update(cantiereRate).set({ pagata: false, dataIncasso: null, modificatoIl: new Date() }).where(eq(cantiereRate.id, m.rataId));
    toccate.push(`rata ${m.rataId}`);
  }
  if (m.fatturaId && !(await restaCollegato("fatturaId", m.fatturaId))) {
    const [f] = await tx.update(fatture).set({ pagata: false, dataPagamento: null, modificatoIl: new Date() }).where(eq(fatture.id, m.fatturaId)).returning();
    toccate.push(`fattura ${m.fatturaId}`);
    // la rata collegata alla fattura era stata segnata pagata insieme alla fattura
    if (f?.rataId && !m.rataId) {
      const [r] = await tx.select().from(cantiereRate).where(eq(cantiereRate.id, f.rataId));
      if (r?.pagata && r.dataIncasso === m.data && !(await restaCollegato("rataId", f.rataId))) {
        await tx.update(cantiereRate).set({ pagata: false, dataIncasso: null, modificatoIl: new Date() }).where(eq(cantiereRate.id, f.rataId));
        toccate.push(`rata ${f.rataId}`);
      }
    }
  }
  await tx.update(movimenti).set({ rataId: null, fatturaId: null, modificatoIl: new Date() }).where(eq(movimenti.id, m.id));
  return toccate;
}

async function descrizioniAbbinamento(righe: { rataId: number | null; fatturaId: number | null }[]) {
  const rIds = [...new Set(righe.map((r) => r.rataId).filter((x): x is number => !!x))];
  const fIds = [...new Set(righe.map((r) => r.fatturaId).filter((x): x is number => !!x))];
  const rate = rIds.length ? await db.select({ id: cantiereRate.id, descrizione: cantiereRate.descrizione }).from(cantiereRate).where(inArray(cantiereRate.id, rIds)) : [];
  const fatt = fIds.length ? await db.select({ id: fatture.id, numero: fatture.numero, tipo: fatture.tipo }).from(fatture).where(inArray(fatture.id, fIds)) : [];
  const mr = new Map(rate.map((r) => [r.id, `Rata: ${r.descrizione}`]));
  const mf = new Map(fatt.map((f) => [f.id, `Fattura ${f.tipo === "ricevuta" ? "ricevuta" : "emessa"} ${f.numero}`]));
  return (r: { rataId: number | null; fatturaId: number | null }) => (r.rataId ? mr.get(r.rataId) : r.fatturaId ? mf.get(r.fatturaId) : null) ?? null;
}

export function rotte(app: Express) {
  const cassa = richiedi("cassa");

  // ---------- panoramica ----------
  app.get("/api/cassa/panoramica", cassa, ah(async (_req, res) => {
    const oggi = C.oggiRoma();
    const fra30 = C.aggiungiGiorni(oggi, 30);
    const { conti: elenco, saldo } = await D.saldiConti();
    const { entrate, uscite } = await D.previsioni(oggi, fra30);
    const nel = (v: D.Voce) => !!v.data && v.data >= oggi && v.data <= fra30;
    const somma = (a: D.Voce[]) => C.arrotonda(a.reduce((t, v) => t + v.importo, 0));
    const e30 = entrate.filter(nel), u30 = uscite.filter(nel);
    const eScad = entrate.filter((v) => v.scaduta), uScad = uscite.filter((v) => v.scaduta);
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(movimenti)
      .innerJoin(conti, eq(conti.id, movimenti.contoId))
      .where(and(isNull(movimenti.eliminatoIl), isNull(conti.eliminatoIl), isNull(movimenti.rataId), isNull(movimenti.fatturaId)));
    const candidati = await D.candidatiAperti();
    const recenti = await db.select().from(movimenti).innerJoin(conti, eq(conti.id, movimenti.contoId))
      .where(and(isNull(movimenti.eliminatoIl), isNull(conti.eliminatoIl), isNull(movimenti.rataId), isNull(movimenti.fatturaId)))
      .orderBy(desc(movimenti.data)).limit(300);
    const conProposta = recenti.filter(({ movimenti: m }) => D.proposteMovimento(m, candidati).length > 0).length;
    res.json({
      oggi, saldo, conti: elenco,
      prossimi30: {
        entrate: somma(e30), uscite: somma(u30), netto: C.arrotonda(somma(e30) - somma(u30)),
        voci: [...e30.map((v) => ({ ...v, segno: 1 })), ...u30.map((v) => ({ ...v, segno: -1 }))].sort((a, b) => (a.data ?? "").localeCompare(b.data ?? "")).slice(0, 30),
      },
      scadute: { entrate: somma(eScad), uscite: somma(uScad), nEntrate: eScad.length, nUscite: uScad.length },
      saldoTra30: C.arrotonda(saldo + somma(e30) - somma(u30) + somma(eScad) - somma(uScad)),
      movimentiNonAbbinati: n, conProposta,
    });
  }));

  // ---------- entrate attese e uscite previste ----------
  app.get("/api/cassa/previsioni", cassa, ah(async (req, res) => {
    const oggi = C.oggiRoma();
    const giorni = Math.min(Math.max(Number(req.query.giorni) || 90, 7), 400);
    const fine = C.aggiungiGiorni(oggi, giorni);
    const { entrate, uscite } = await D.previsioni(oggi, fine);
    const entro = (v: D.Voce) => v.scaduta || (!!v.data && v.data <= fine);
    const e = entrate.filter(entro), u = uscite.filter(entro);
    const somma = (a: D.Voce[]) => C.arrotonda(a.reduce((t, v) => t + v.importo, 0));
    res.json({ oggi, fine, giorni, entrate: e, uscite: u, totali: { entrate: somma(e), uscite: somma(u), netto: C.arrotonda(somma(e) - somma(u)) } });
  }));

  // ---------- proiezione di liquidità ----------
  app.get("/api/cassa/proiezione", cassa, ah(async (req, res) => {
    const mesi = Math.min(Math.max(Number(req.query.mesi) || 12, 3), 24);
    res.json(await D.proiezione(C.oggiRoma(), mesi));
  }));

  // ---------- costi fissi e variabili ----------
  app.get("/api/cassa/costi-fissi", cassa, ah(async (_req, res) => {
    const oggi = C.oggiRoma();
    const righe = await db.select().from(costiFissi).where(isNull(costiFissi.eliminatoIl)).orderBy(asc(costiFissi.nome));
    const out = righe.map((c) => {
      const attivo = (!c.dataInizio || c.dataInizio <= oggi) && (!c.dataFine || c.dataFine >= oggi);
      const prossima = D.occorrenzeCosto(c, oggi, C.aggiungiGiorni(oggi, 400))[0] ?? null;
      return { ...c, equivalenteMensile: C.equivalenteMensile(c.importo, c.frequenza), equivalenteMensileIvato: C.equivalenteMensile(D.importoConIva(c), c.frequenza), attivo, prossima };
    });
    const attivi = out.filter((c) => c.attivo);
    const mensile = C.arrotonda(attivi.reduce((t, c) => t + c.equivalenteMensile, 0));
    const mensileIvato = C.arrotonda(attivi.reduce((t, c) => t + c.equivalenteMensileIvato, 0));
    const perCategoria: Record<string, number> = {};
    for (const c of attivi) perCategoria[c.categoria || "Senza categoria"] = C.arrotonda((perCategoria[c.categoria || "Senza categoria"] ?? 0) + c.equivalenteMensile);
    res.json({ righe: out, totali: { mensile, annuale: C.arrotonda(mensile * 12), mensileIvato, annualeIvato: C.arrotonda(mensileIvato * 12) }, perCategoria });
  }));

  app.get("/api/cassa/costi-variabili", cassa, ah(async (req, res) => {
    const anno = Number(req.query.anno) || undefined;
    res.json(await D.costiVariabili(anno && anno > 1990 && anno < 2100 ? anno : undefined));
  }));

  // ---------- movimenti ----------
  app.get("/api/cassa/movimenti", cassa, ah(async (req, res) => {
    const q = req.query as Record<string, string>;
    const pagina = Math.max(1, Number(q.pagina) || 1);
    const perPagina = Math.min(200, Math.max(1, Number(q.perPagina) || 50));
    const cond: SQL[] = [isNull(movimenti.eliminatoIl), isNull(conti.eliminatoIl)];
    if (Number(q.contoId)) cond.push(eq(movimenti.contoId, Number(q.contoId)));
    if (q.categoria) cond.push(q.categoria === "__nessuna" ? or(isNull(movimenti.categoria), eq(movimenti.categoria, ""))! : eq(movimenti.categoria, q.categoria));
    if (Number(q.cantiereId)) cond.push(eq(movimenti.cantiereId, Number(q.cantiereId)));
    if (DATA.safeParse(q.da).success) cond.push(gte(movimenti.data, q.da));
    if (DATA.safeParse(q.a).success) cond.push(lte(movimenti.data, q.a));
    if (q.tipo === "entrate") cond.push(sql`${movimenti.importo} > 0`);
    if (q.tipo === "uscite") cond.push(sql`${movimenti.importo} < 0`);
    if (q.stato === "abbinati") cond.push(or(isNotNull(movimenti.rataId), isNotNull(movimenti.fatturaId))!);
    if (q.stato === "non_abbinati") cond.push(and(isNull(movimenti.rataId), isNull(movimenti.fatturaId))!);
    const testo = (q.q ?? "").trim();
    if (testo) for (const p of testo.split(/\s+/).slice(0, 5)) cond.push(or(ilike(movimenti.descrizione, `%${p}%`), ilike(movimenti.categoria, `%${p}%`), ilike(sql`${movimenti.importo}::text`, `%${p.replace(",", ".")}%`))!);
    const where = and(...cond);
    const [{ totale, entrate, uscite }] = await db.select({
      totale: sql<number>`count(*)::int`,
      entrate: sql<string>`coalesce(sum(case when ${movimenti.importo} > 0 then ${movimenti.importo} else 0 end),0)`,
      uscite: sql<string>`coalesce(sum(case when ${movimenti.importo} < 0 then -${movimenti.importo} else 0 end),0)`,
    }).from(movimenti).innerJoin(conti, eq(conti.id, movimenti.contoId)).where(where);
    const righe = (await db.select({ m: movimenti }).from(movimenti).innerJoin(conti, eq(conti.id, movimenti.contoId)).where(where)
      .orderBy(desc(movimenti.data), desc(movimenti.id)).limit(perPagina).offset((pagina - 1) * perPagina)).map((x) => x.m);
    const relazioni = await risolviRelazioni(defMov, righe);
    const abb = await descrizioniAbbinamento(righe);
    res.json({
      righe: righe.map((r) => ({ ...r, abbinamento: abb(r) })), totale, pagina, perPagina, relazioni,
      somme: { entrate: C.arrotonda(n0(entrate)), uscite: C.arrotonda(n0(uscite)), netto: C.arrotonda(n0(entrate) - n0(uscite)) },
    });
  }));

  // inserimento/modifica/eliminazione: sostituiscono le rotte generiche per calcolare l'impronta
  // e tenere coerenti rate e fatture abbinate
  app.post("/api/movimenti", cassa, ah(async (req, res) => {
    const d: Record<string, any> = sCrea.parse(req.body ?? {});
    await contoValido(d.contoId);
    d.importo = C.arrotonda(Number(d.importo));
    if (!d.importo) throw richiestaErrata("L'importo non può essere zero.");
    d.impronta = await improntaLibera(d.contoId, d as any);
    const [r] = await db.insert(movimenti).values({ ...(d as any), creatoDa: req.utente!.id }).returning();
    await registra(req, "crea", "movimenti", r.id, `Movimento: ${F.euro(r.importo)} ${r.descrizione ?? ""}`);
    res.status(201).json(ripulisci(defMov, r, req));
  }));

  app.patch("/api/movimenti/:id", cassa, ah(async (req, res) => {
    const id = idParam(req);
    const [prima] = await db.select().from(movimenti).where(and(eq(movimenti.id, id), isNull(movimenti.eliminatoIl)));
    if (!prima) throw nonTrovato("Movimento");
    const d: Record<string, any> = sModifica.parse(req.body ?? {});
    for (const k of Object.keys(d)) if (d[k] === undefined) delete d[k];
    if ("contoId" in d && d.contoId === null) throw richiestaErrata("Scegli il conto.");
    if ("data" in d && !d.data) throw richiestaErrata("Indica la data.");
    if ("importo" in d) {
      if (d.importo === null || !C.arrotonda(Number(d.importo))) throw richiestaErrata("L'importo non può essere zero.");
      d.importo = C.arrotonda(Number(d.importo));
    }
    if (d.contoId) await contoValido(d.contoId);
    const nuovo = { ...prima, ...d };
    // l'impronta si ricalcola solo se cambiano conto, data o importo: riscrivere la descrizione
    // della banca non deve far rientrare lo stesso movimento alla prossima importazione
    const cambiaChiave = ["contoId", "data", "importo"].some((k) => k in d && (d as any)[k] !== (k === "importo" ? n0((prima as any)[k]) : (prima as any)[k]));
    if ((prima.rataId || prima.fatturaId) && "importo" in d && d.importo !== n0(prima.importo)) {
      throw new ErroreHttp(409, "Il movimento è abbinato a una rata o fattura: annulla prima l'abbinamento per cambiare l'importo.");
    }
    if (cambiaChiave) d.impronta = await improntaLibera(nuovo.contoId, { data: nuovo.data, importo: n0(nuovo.importo), descrizione: nuovo.descrizione }, id);
    const [r] = await db.update(movimenti).set({ ...d, modificatoIl: new Date() }).where(eq(movimenti.id, id)).returning();
    await registra(req, "modifica", "movimenti", id, `Movimento: ${F.euro(r.importo)} ${r.descrizione ?? ""}`);
    res.json(ripulisci(defMov, r, req));
  }));

  app.delete("/api/movimenti/:id", cassa, ah(async (req, res) => {
    const id = idParam(req);
    const [m] = await db.select().from(movimenti).where(and(eq(movimenti.id, id), isNull(movimenti.eliminatoIl)));
    if (!m) throw nonTrovato("Movimento");
    await db.transaction(async (tx) => {
      if (m.rataId || m.fatturaId) await annullaAbbinamento(tx, m);
      await tx.update(movimenti).set({ eliminatoIl: new Date() }).where(eq(movimenti.id, id));
    });
    await registra(req, "elimina", "movimenti", id, `Movimento: ${F.euro(m.importo)} ${m.descrizione ?? ""}`);
    res.json({ ok: true });
  }));

  // ---------- importazione dal file della banca ----------
  app.post("/api/cassa/importa", cassa, ah(async (req, res) => {
    const cella = z.union([z.string().max(1000), z.number(), z.null()]).optional();
    const corpo = z.object({
      contoId: z.coerce.number().int().positive(),
      nomeFile: z.string().max(200).optional(),
      categoria: z.string().max(100).nullable().optional(),
      righe: z.array(z.object({ data: cella, descrizione: cella, importo: cella, dare: cella, avere: cella, categoria: cella })).min(1, "Il file non contiene righe").max(5000),
    }).parse(req.body);
    const conto = await contoValido(corpo.contoId);
    const fonte = fonteDaFile(corpo.righe.map((r) => ({
      data: r.data == null ? null : String(r.data), descrizione: r.descrizione == null ? null : String(r.descrizione),
      importo: r.importo ?? null, dare: r.dare ?? null, avere: r.avere ?? null, categoria: r.categoria == null ? null : String(r.categoria),
    })), corpo.nomeFile);
    const { movimenti: letti, scartati } = await fonte.leggiMovimenti();
    const impronte = improntePerLotto(conto.id, letti);
    const esistenti = new Set<string>();
    for (let i = 0; i < impronte.length; i += 1000) {
      const blocco = impronte.slice(i, i + 1000);
      const r = await db.select({ impronta: movimenti.impronta }).from(movimenti).where(and(isNull(movimenti.eliminatoIl), inArray(movimenti.impronta, blocco)));
      for (const x of r) if (x.impronta) esistenti.add(x.impronta);
    }
    const nuovi = letti.map((m, i) => ({ m, imp: impronte[i] })).filter((x) => !esistenti.has(x.imp));
    if (nuovi.length) {
      await db.transaction(async (tx) => {
        for (let i = 0; i < nuovi.length; i += 500) {
          await tx.insert(movimenti).values(nuovi.slice(i, i + 500).map(({ m, imp }) => ({
            contoId: conto.id, data: m.data, descrizione: m.descrizione || null, importo: m.importo,
            categoria: m.categoria || corpo.categoria || null, impronta: imp, creatoDa: req.utente!.id,
          })));
        }
      });
    }
    const doppioni = letti.length - nuovi.length;
    await registra(req, "importa", "movimenti", conto.id, `${fonte.nome} su "${conto.nome}": ${nuovi.length} nuovi, ${doppioni} doppioni scartati, ${scartati.length} righe non valide`);
    res.json({ importati: nuovi.length, doppioni, scartati: scartati.length, dettagliScartati: scartati.slice(0, 50) });
  }));

  // ---------- riconciliazione ----------
  app.get("/api/cassa/riconciliazione", cassa, ah(async (req, res) => {
    const soloConProposta = req.query.soloConProposta === "1";
    const righe = (await db.select({ m: movimenti, conto: conti.nome }).from(movimenti).innerJoin(conti, eq(conti.id, movimenti.contoId))
      .where(and(isNull(movimenti.eliminatoIl), isNull(conti.eliminatoIl), isNull(movimenti.rataId), isNull(movimenti.fatturaId)))
      .orderBy(desc(movimenti.data), desc(movimenti.id)).limit(300));
    const candidati = await D.candidatiAperti();
    const nonAbbinati = righe.map(({ m, conto }) => ({ ...m, conto, proposte: D.proposteMovimento(m, candidati).slice(0, 5) }))
      .filter((m) => !soloConProposta || m.proposte.length);
    const abbinatiRighe = (await db.select({ m: movimenti, conto: conti.nome }).from(movimenti).innerJoin(conti, eq(conti.id, movimenti.contoId))
      .where(and(isNull(movimenti.eliminatoIl), or(isNotNull(movimenti.rataId), isNotNull(movimenti.fatturaId))))
      .orderBy(desc(movimenti.modificatoIl)).limit(50));
    const abb = await descrizioniAbbinamento(abbinatiRighe.map((x) => x.m));
    res.json({
      nonAbbinati,
      abbinati: abbinatiRighe.map(({ m, conto }) => ({ ...m, conto, abbinamento: abb(m) })),
      aperti: { entrate: candidati.entrate.length, uscite: candidati.uscite.length },
    });
  }));

  app.get("/api/cassa/movimenti/:id/proposte", cassa, ah(async (req, res) => {
    const id = idParam(req);
    const [m] = await db.select().from(movimenti).where(and(eq(movimenti.id, id), isNull(movimenti.eliminatoIl)));
    if (!m) throw nonTrovato("Movimento");
    const candidati = await D.candidatiAperti();
    res.json({ movimento: m, proposte: D.proposteMovimento(m, candidati, req.query.tutte === "1").slice(0, 100) });
  }));

  app.post("/api/cassa/movimenti/:id/abbina", cassa, ah(async (req, res) => {
    const id = idParam(req);
    const { tipo, id: refId } = z.object({ tipo: z.enum(["rata", "fattura"]), id: z.coerce.number().int().positive() }).parse(req.body);
    const esito = await db.transaction(async (tx) => {
      const [m] = await tx.select().from(movimenti).where(and(eq(movimenti.id, id), isNull(movimenti.eliminatoIl))).for("update");
      if (!m) throw nonTrovato("Movimento");
      if (m.rataId || m.fatturaId) throw new ErroreHttp(409, "Il movimento è già abbinato: annulla prima l'abbinamento.");
      const imp = n0(m.importo);
      if (tipo === "rata") {
        const [r] = await tx.select().from(cantiereRate).where(and(eq(cantiereRate.id, refId), isNull(cantiereRate.eliminatoIl))).for("update");
        if (!r) throw nonTrovato("Rata");
        if (imp <= 0) throw richiestaErrata("Una rata si abbina solo a un'entrata.");
        if (r.pagata) throw new ErroreHttp(409, "La rata risulta già pagata.");
        await tx.update(cantiereRate).set({ pagata: true, dataIncasso: m.data, modificatoIl: new Date() }).where(eq(cantiereRate.id, r.id));
        await tx.update(movimenti).set({ rataId: r.id, cantiereId: m.cantiereId ?? r.cantiereId, modificatoIl: new Date() }).where(eq(movimenti.id, id));
        return { descrizione: `rata "${r.descrizione}" (${F.euro(r.importo)}) segnata come pagata il ${F.data(m.data)}`, differenza: C.arrotonda(imp - n0(r.importo)) };
      }
      const [f] = await tx.select().from(fatture).where(and(eq(fatture.id, refId), isNull(fatture.eliminatoIl))).for("update");
      if (!f) throw nonTrovato("Fattura");
      if (f.tipo === "emessa" && imp <= 0) throw richiestaErrata("Una fattura emessa si abbina solo a un'entrata.");
      if (f.tipo === "ricevuta" && imp >= 0) throw richiestaErrata("Una fattura ricevuta si abbina solo a un'uscita.");
      if (f.pagata) throw new ErroreHttp(409, "La fattura risulta già pagata.");
      await tx.update(fatture).set({ pagata: true, dataPagamento: m.data, modificatoIl: new Date() }).where(eq(fatture.id, f.id));
      // fattura emessa per una rata: anche la rata risulta incassata
      if (f.rataId) {
        await tx.update(cantiereRate).set({ pagata: true, dataIncasso: m.data, modificatoIl: new Date() })
          .where(and(eq(cantiereRate.id, f.rataId), eq(cantiereRate.pagata, false)));
      }
      await tx.update(movimenti).set({ fatturaId: f.id, cantiereId: m.cantiereId ?? f.cantiereId, modificatoIl: new Date() }).where(eq(movimenti.id, id));
      return { descrizione: `fattura ${f.numero} (${F.euro(f.totale)}) segnata come ${f.tipo === "emessa" ? "incassata" : "pagata"} il ${F.data(m.data)}`, differenza: C.arrotonda(Math.abs(imp) - n0(f.totale)) };
    });
    await registra(req, "riconcilia", "movimenti", id, `Abbinamento movimento ${id}: ${esito.descrizione}`);
    res.json({ ok: true, ...esito });
  }));

  app.post("/api/cassa/movimenti/:id/annulla-abbinamento", cassa, ah(async (req, res) => {
    const id = idParam(req);
    const toccate = await db.transaction(async (tx) => {
      const [m] = await tx.select().from(movimenti).where(and(eq(movimenti.id, id), isNull(movimenti.eliminatoIl))).for("update");
      if (!m) throw nonTrovato("Movimento");
      if (!m.rataId && !m.fatturaId) throw richiestaErrata("Il movimento non è abbinato.");
      return annullaAbbinamento(tx, m);
    });
    await registra(req, "annulla_riconciliazione", "movimenti", id, `Abbinamento annullato (${toccate.join(", ") || "nessuna modifica"} di nuovo da pagare)`);
    res.json({ ok: true, ripristinate: toccate });
  }));

  // ---------- prima nota ----------
  app.get("/api/cassa/prima-nota", cassa, ah(async (req, res) => {
    const p = await D.primaNota(filtriPrimaNota(req.query as any));
    const a = await aziendaCompleta();
    res.json({ ...p, emailCommercialista: a.emailCommercialista ?? null, periodo: descriviPeriodo(p.filtri.da, p.filtri.a) });
  }));

  const nomeFilePrimaNota = (f: D.FiltriPrimaNota) => `prima-nota${f.da ? `-${f.da}` : ""}${f.a ? `-${f.a}` : ""}`;

  app.get("/api/cassa/prima-nota/excel", cassa, ah(async (req, res) => {
    const f = filtriPrimaNota(req.query as any);
    const p = await D.primaNota(f);
    const a = await aziendaCompleta();
    const buf = await excelPrimaNota(p, a.ragioneSociale);
    await registra(req, "esporta", "movimenti", null, `Prima nota Excel (${descriviPeriodo(f.da, f.a)})`);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${nomeFilePrimaNota(f)}.xlsx"`);
    res.send(buf);
  }));

  app.get("/api/cassa/prima-nota/pdf", cassa, ah(async (req, res) => {
    const f = filtriPrimaNota(req.query as any);
    const buf = await pdfPrimaNota(await D.primaNota(f));
    await registra(req, "stampa", "movimenti", null, `Prima nota PDF (${descriviPeriodo(f.da, f.a)})`);
    inviaPdf(res, buf, `${nomeFilePrimaNota(f)}.pdf`, req.query.scarica === "1");
  }));

  app.post("/api/cassa/prima-nota/email", cassa, ah(async (req, res) => {
    const d = schemaInvio.extend({ filtri: z.record(z.string(), z.any()).optional(), conPdf: z.boolean().optional() }).parse(req.body);
    const f = filtriPrimaNota(d.filtri ?? {});
    const p = await D.primaNota(f);
    const a = await aziendaCompleta();
    const allegati = [{ nome: `${nomeFilePrimaNota(f)}.xlsx`, dati: await excelPrimaNota(p, a.ragioneSociale), tipo: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }];
    if (d.conPdf) allegati.push({ nome: `${nomeFilePrimaNota(f)}.pdf`, dati: await pdfPrimaNota(p), tipo: "application/pdf" });
    await inviaEmail({ a: listaIndirizzi(d.a), cc: listaIndirizzi(d.cc), oggetto: d.oggetto, testo: d.testo, allegati });
    await registra(req, "email", "movimenti", null, `Prima nota (${descriviPeriodo(f.da, f.a)}) inviata a ${d.a}`);
    res.json({ ok: true });
  }));

  // ---------- rendiconto ----------
  const annoDa = (req: Request) => {
    const a = Number(req.query.anno);
    return a > 1990 && a < 2100 ? Math.trunc(a) : Number(C.oggiRoma().slice(0, 4));
  };
  app.get("/api/cassa/rendiconto", cassa, ah(async (req, res) => {
    res.json(await D.rendiconto(annoDa(req)));
  }));
  app.get("/api/cassa/rendiconto/pdf", cassa, ah(async (req, res) => {
    const anno = annoDa(req);
    const buf = await pdfRendiconto(await D.rendiconto(anno));
    await registra(req, "stampa", "rendiconto", null, `Rendiconto ${anno} PDF`);
    inviaPdf(res, buf, `rendiconto-${anno}.pdf`, req.query.scarica === "1");
  }));
  app.get("/api/cassa/rendiconto/excel", cassa, ah(async (req, res) => {
    const anno = annoDa(req);
    const buf = await excelRendiconto(await D.rendiconto(anno));
    await registra(req, "esporta", "rendiconto", null, `Rendiconto ${anno} Excel`);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="rendiconto-${anno}.xlsx"`);
    res.send(buf);
  }));
}
