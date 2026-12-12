// Bacheca: una sola rotta che restituisce i riquadri permessi al ruolo dell'utente.
import type { Express, Request } from "express";
import { and, asc, desc, eq, inArray, isNotNull, isNull, lte, ne, or, sql, type SQL } from "drizzle-orm";
import { db, schema } from "../../db";
import { richiedi } from "../../auth";
import { ah } from "../../util";
import { cantieriAssegnati, titoliDi } from "../../crud";
import { puo } from "../../../shared/permessi";
import { aggiungiGiorni, avanzamentoCantiere, differenzaGiorni, giorniRitardo, oggiRoma, statoScadenza } from "../../../shared/calcoli";
import { nomeCliente } from "../../../shared/formati";
import { STATI_PRATICA, STATI_PREVENTIVO, TIPI_SCADENZA, etichetta } from "../../../shared/costanti";

const PRATICHE_DA_LAVORARE = ["bozza", "ufficio_tecnico", "preventivo", "revisione"];

/** Dove porta una scadenza e quale permesso serve per vederla. */
export const DESTINAZIONE_SCADENZA: Record<string, { link: string; permesso: "mezzi" | "personale" | "amministrazione"; nome: string }> = {
  mezzi: { link: "/mezzi", permesso: "mezzi", nome: "Mezzo" },
  attrezzature: { link: "/attrezzature", permesso: "mezzi", nome: "Attrezzatura" },
  subappaltatori: { link: "/subappaltatori", permesso: "personale", nome: "Subappaltatore" },
  artigiani: { link: "/artigiani", permesso: "personale", nome: "Artigiano" },
  operai: { link: "/operai", permesso: "personale", nome: "Operaio" },
  documenti_azienda: { link: "/documenti-azienda", permesso: "amministrazione", nome: "Documento aziendale" },
};

/** Promemoria di un utente (quelli assegnati a lui o, se senza assegnatario, creati da lui). */
export function condizionePromemoriaMiei(utenteId: number): SQL {
  return or(
    eq(schema.promemoria.utenteId, utenteId),
    and(isNull(schema.promemoria.utenteId), eq(schema.promemoria.creatoDa, utenteId)),
  )!;
}

/** Inizio di domani a Roma, come condizione SQL su un timestamp. */
export const inizioDomaniRoma = sql`((now() at time zone 'Europe/Rome')::date + 1)::timestamp at time zone 'Europe/Rome'`;

/** Condizione "pratiche visibili": il commerciale vede solo le sue. */
function ambitoPratiche(req: Request): SQL | undefined {
  const u = req.utente!;
  return u.ruolo === "commerciale" ? eq(schema.pratiche.commercialeId, u.id) : undefined;
}

function ambitoPreventivi(req: Request): SQL | undefined {
  const u = req.utente!;
  if (u.ruolo !== "commerciale") return undefined;
  return or(
    inArray(schema.preventivi.praticaId, db.select({ id: schema.pratiche.id }).from(schema.pratiche).where(eq(schema.pratiche.commercialeId, u.id))),
    inArray(schema.preventivi.clienteId, db.select({ id: schema.clienti.id }).from(schema.clienti).where(eq(schema.clienti.creatoDa, u.id))),
  );
}

async function riquadroPratiche(req: Request) {
  const amb = ambitoPratiche(req);
  const dove = and(isNull(schema.pratiche.eliminatoIl), inArray(schema.pratiche.stato, PRATICHE_DA_LAVORARE), amb);
  const conteggi = await db.select({ stato: schema.pratiche.stato, n: sql<number>`count(*)::int` }).from(schema.pratiche).where(dove).groupBy(schema.pratiche.stato);
  const per = Object.fromEntries(conteggi.map((c) => [c.stato, c.n]));
  // per l'ufficio tecnico vengono prima le pratiche da lavorare in ufficio
  const prima = req.utente!.ruolo === "ufficio_tecnico" ? sql`case when ${schema.pratiche.stato} = 'ufficio_tecnico' then 0 else 1 end` : sql`(0 + 0)`;
  const ultime = await db
    .select({ p: schema.pratiche, c: schema.clienti })
    .from(schema.pratiche)
    .leftJoin(schema.clienti, eq(schema.clienti.id, schema.pratiche.clienteId))
    .where(dove)
    .orderBy(prima, desc(schema.pratiche.modificatoIl))
    .limit(6);
  return {
    totale: conteggi.reduce((s, c) => s + c.n, 0),
    stati: PRATICHE_DA_LAVORARE.map((s) => ({ stato: s, etichetta: etichetta(STATI_PRATICA, s), n: per[s] ?? 0 })),
    voci: ultime.map(({ p, c }) => ({
      id: p.id,
      titolo: p.titolo || p.descrizione?.slice(0, 60) || `Pratica ${p.id}`,
      cliente: nomeCliente(c),
      stato: p.stato,
      statoEtichetta: etichetta(STATI_PRATICA, p.stato),
      modificatoIl: p.modificatoIl,
    })),
  };
}

async function riquadroPreventivi(req: Request) {
  const dove = and(isNull(schema.preventivi.eliminatoIl), ambitoPreventivi(req));
  const conteggi = await db.select({ stato: schema.preventivi.stato, n: sql<number>`count(*)::int` }).from(schema.preventivi).where(dove).groupBy(schema.preventivi.stato);
  const per = Object.fromEntries(conteggi.map((c) => [c.stato, c.n]));
  const stati = STATI_PREVENTIVO.map((s) => ({ stato: s.valore, etichetta: s.etichetta, n: per[s.valore] ?? 0 }));
  return { aperti: stati.filter((s) => !["accettato", "rifiutato"].includes(s.stato)).reduce((t, s) => t + s.n, 0), stati };
}

async function riquadroCantieri(req: Request, oggi: string) {
  const u = req.utente!;
  const cond: SQL[] = [isNull(schema.cantieri.eliminatoIl), eq(schema.cantieri.stato, "attivo")];
  if (u.ruolo === "tecnico_cantiere") {
    const ids = await cantieriAssegnati(u.id);
    if (!ids.length) return { totale: 0, inRitardo: 0, voci: [] };
    cond.push(inArray(schema.cantieri.id, ids));
  }
  const cantieri = await db.select({ k: schema.cantieri, c: schema.clienti })
    .from(schema.cantieri).leftJoin(schema.clienti, eq(schema.clienti.id, schema.cantieri.clienteId))
    .where(and(...cond)).limit(200);
  const ids = cantieri.map((x) => x.k.id);
  const fasi = ids.length
    ? await db.select().from(schema.cantiereFasi).where(and(inArray(schema.cantiereFasi.cantiereId, ids), isNull(schema.cantiereFasi.eliminatoIl)))
    : [];
  const voci = cantieri.map(({ k, c }) => {
    const proprie = fasi.filter((f) => f.cantiereId === k.id);
    return {
      id: k.id,
      nome: k.nome || k.indirizzo || `Cantiere ${k.id}`,
      cliente: nomeCliente(c),
      fase: k.fase,
      avanzamento: avanzamentoCantiere(proprie),
      ritardo: giorniRitardo(k.dataFinePrevista, k.dataFineEffettiva, oggi),
      finePrevista: k.dataFinePrevista,
    };
  });
  voci.sort((a, b) => b.ritardo - a.ritardo || a.avanzamento - b.avanzamento);
  return { totale: voci.length, inRitardo: voci.filter((v) => v.ritardo > 0).length, voci: voci.slice(0, 8) };
}

interface VoceScadenza { chiave: string; tipo: string; descrizione: string; oggetto: string; data: string; giorni: number; stato: string; link: string }

async function riquadroScadenze(req: Request, oggi: string) {
  const u = req.utente!;
  const limite = aggiungiGiorni(oggi, 60);
  const voci: VoceScadenza[] = [];
  const voce = (v: Omit<VoceScadenza, "giorni" | "stato">) => voci.push({ ...v, giorni: differenzaGiorni(oggi, v.data), stato: statoScadenza(v.data, oggi) });

  // scadenze di mezzi, attrezzature, DURC, visite mediche, corsi...
  const tipiPermessi = Object.entries(DESTINAZIONE_SCADENZA).filter(([, d]) => puo(u.ruolo, d.permesso)).map(([k]) => k);
  if (tipiPermessi.length) {
    const sc = await db.select().from(schema.scadenze).where(and(
      isNull(schema.scadenze.eliminatoIl), eq(schema.scadenze.completata, false), lte(schema.scadenze.data, limite),
      inArray(schema.scadenze.tipoEntita, tipiPermessi),
    )).orderBy(asc(schema.scadenze.data)).limit(200);
    const titoli: Record<string, Record<number, string>> = {};
    for (const t of new Set(sc.map((s) => s.tipoEntita))) {
      titoli[t] = await titoliDi(t, [...new Set(sc.filter((s) => s.tipoEntita === t).map((s) => s.idEntita))]);
    }
    for (const s of sc) {
      const d = DESTINAZIONE_SCADENZA[s.tipoEntita];
      voce({
        chiave: `s${s.id}`,
        tipo: etichetta(TIPI_SCADENZA, s.tipo),
        descrizione: s.descrizione ?? "",
        oggetto: titoli[s.tipoEntita]?.[s.idEntita] ?? d.nome,
        data: s.data,
        link: d.link,
      });
    }
  }
  // documenti aziendali con scadenza
  if (puo(u.ruolo, "amministrazione")) {
    const docs = await db.select().from(schema.documentiAzienda).where(and(
      isNull(schema.documentiAzienda.eliminatoIl), isNotNull(schema.documentiAzienda.scadenza), lte(schema.documentiAzienda.scadenza, limite),
    )).limit(100);
    for (const d of docs) voce({ chiave: `d${d.id}`, tipo: "Documento aziendale", descrizione: "", oggetto: d.nome, data: d.scadenza!, link: "/documenti-azienda" });
  }
  // documenti (checklist) di cantiere non completati con scadenza
  if (puo(u.ruolo, "cantieri")) {
    const cond: SQL[] = [
      isNull(schema.cantiereDocumenti.eliminatoIl), isNull(schema.cantieri.eliminatoIl), ne(schema.cantieri.stato, "chiuso"),
      ne(schema.cantiereDocumenti.stato, "completato"), isNotNull(schema.cantiereDocumenti.scadenza), lte(schema.cantiereDocumenti.scadenza, limite),
    ];
    let vuoto = false;
    if (u.ruolo === "tecnico_cantiere") {
      const ids = await cantieriAssegnati(u.id);
      if (ids.length) cond.push(inArray(schema.cantiereDocumenti.cantiereId, ids));
      else vuoto = true;
    }
    if (!vuoto) {
      const docs = await db.select({ d: schema.cantiereDocumenti, nome: schema.cantieri.nome, indirizzo: schema.cantieri.indirizzo })
        .from(schema.cantiereDocumenti).innerJoin(schema.cantieri, eq(schema.cantieri.id, schema.cantiereDocumenti.cantiereId))
        .where(and(...cond)).limit(100);
      for (const { d, nome, indirizzo } of docs) {
        voce({
          chiave: `c${d.id}`, tipo: "Documento di cantiere", descrizione: d.nome,
          oggetto: nome || indirizzo || `Cantiere ${d.cantiereId}`, data: d.scadenza!, link: `/cantieri/${d.cantiereId}?scheda=documenti`,
        });
      }
    }
  }
  voci.sort((a, b) => a.data.localeCompare(b.data));
  return { totale: voci.length, scadute: voci.filter((v) => v.stato === "scaduto").length, voci: voci.slice(0, 12) };
}

async function riquadroRate(oggi: string) {
  const limite = aggiungiGiorni(oggi, 30);
  const righe = await db.select({ r: schema.cantiereRate, nome: schema.cantieri.nome, indirizzo: schema.cantieri.indirizzo })
    .from(schema.cantiereRate).innerJoin(schema.cantieri, eq(schema.cantieri.id, schema.cantiereRate.cantiereId))
    .where(and(
      isNull(schema.cantiereRate.eliminatoIl), isNull(schema.cantieri.eliminatoIl), eq(schema.cantiereRate.pagata, false),
      isNotNull(schema.cantiereRate.dataPrevista), lte(schema.cantiereRate.dataPrevista, limite),
    ))
    .orderBy(asc(schema.cantiereRate.dataPrevista)).limit(100);
  const voci = righe.map(({ r, nome, indirizzo }) => ({
    id: r.id,
    cantiereId: r.cantiereId,
    cantiere: nome || indirizzo || `Cantiere ${r.cantiereId}`,
    descrizione: r.descrizione,
    importo: r.importo,
    data: r.dataPrevista!,
    scaduta: r.dataPrevista! < oggi,
  }));
  const somma = (v: typeof voci) => Math.round(v.reduce((s, x) => s + (x.importo || 0), 0) * 100) / 100;
  return {
    totale: somma(voci),
    totaleScadute: somma(voci.filter((v) => v.scaduta)),
    numero: voci.length,
    voci: voci.slice(0, 10),
  };
}

async function riquadroPromemoria(req: Request, oggi: string) {
  const righe = await db.select().from(schema.promemoria).where(and(
    isNull(schema.promemoria.eliminatoIl), eq(schema.promemoria.fatto, false), condizionePromemoriaMiei(req.utente!.id),
    sql`${schema.promemoria.dataOra} < ${inizioDomaniRoma}`,
  )).orderBy(asc(schema.promemoria.dataOra)).limit(30);
  const clienti = await titoliDi("clienti", [...new Set(righe.map((r) => r.clienteId).filter((x): x is number => !!x))]);
  const cantieri = await titoliDi("cantieri", [...new Set(righe.map((r) => r.cantiereId).filter((x): x is number => !!x))]);
  return {
    voci: righe.map((r) => ({
      id: r.id,
      testo: r.testo,
      dataOra: r.dataOra,
      inRitardo: oggiRoma(r.dataOra) < oggi,
      cliente: r.clienteId ? clienti[r.clienteId] ?? null : null,
      cantiere: r.cantiereId ? cantieri[r.cantiereId] ?? null : null,
    })),
  };
}

export function rotteBacheca(app: Express) {
  app.get("/api/bacheca", richiedi("bacheca"), ah(async (req, res) => {
    const u = req.utente!;
    const oggi = oggiRoma();
    const ora = Number(new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", hour: "2-digit", hour12: false }).format(new Date()));
    const out: Record<string, unknown> = {
      nome: u.nome,
      oggi,
      saluto: ora < 13 ? "Buongiorno" : ora < 18 ? "Buon pomeriggio" : "Buonasera",
    };
    if (puo(u.ruolo, "pratiche")) out.pratiche = await riquadroPratiche(req);
    if (puo(u.ruolo, "preventiviLeggi")) out.preventivi = await riquadroPreventivi(req);
    if (puo(u.ruolo, "cantieri")) out.cantieri = await riquadroCantieri(req, oggi);
    out.scadenze = await riquadroScadenze(req, oggi);
    if ((out.scadenze as any).totale === 0 && !["mezzi", "personale", "amministrazione", "cantieri"].some((p) => puo(u.ruolo, p as any))) delete out.scadenze;
    if (puo(u.ruolo, "economica") || puo(u.ruolo, "cassa")) out.rate = await riquadroRate(oggi);
    if (puo(u.ruolo, "promemoria")) out.promemoria = await riquadroPromemoria(req, oggi);
    res.json(out);
  }));
}

