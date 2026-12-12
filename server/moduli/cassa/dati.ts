// Calcoli della Cassa che leggono il database: saldi, entrate attese, uscite previste,
// proiezione di liquidità, prima nota, rendiconto, costi variabili, proposte di riconciliazione.
// Le formule pure stanno in shared/calcoli.ts.
import { and, asc, eq, gte, inArray, isNotNull, isNull, lt, lte, or, sql, type SQL } from "drizzle-orm";
import { db, schema } from "../../db";
import * as C from "../../../shared/calcoli";

const { conti, movimenti, cantieri, cantiereRate, cantiereCosti, cantiereVarianti, fatture, costiFissi } = schema;

export type Fonte = "rata" | "fattura_emessa" | "fattura_ricevuta" | "costo_cantiere" | "costo_fisso";
export interface Voce {
  fonte: Fonte;
  id: number;
  descrizione: string;
  data: string | null;
  importo: number; // sempre positivo; il segno lo dà il gruppo (entrate/uscite)
  cantiereId: number | null;
  cantiere: string | null;
  scaduta: boolean;
}

const n0 = (v: unknown) => C.num(v as any) ?? 0;
const nomeCantiere = (c: { id: number; nome: string | null; indirizzo: string | null }) => c.nome || c.indirizzo || `Cantiere ${c.id}`;

// ---------- utilità di data ----------
export const meseDi = (d: string) => d.slice(0, 7);
export function aggiungiMesi(mese: string, k: number): string {
  const [y, m] = mese.split("-").map(Number);
  const t = y * 12 + (m - 1) + k;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}
export function ultimoGiorno(mese: string): string {
  const [y, m] = mese.split("-").map(Number);
  const g = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${mese}-${String(g).padStart(2, "0")}`;
}
function giornoNelMese(mese: string, giorno: number): string {
  const max = Number(ultimoGiorno(mese).slice(8));
  return `${mese}-${String(Math.min(giorno, max)).padStart(2, "0")}`;
}

// ---------- nomi dei cantieri ----------
async function mappaCantieri(ids: (number | null | undefined)[]): Promise<Map<number, string>> {
  const u = [...new Set(ids.filter((x): x is number => typeof x === "number"))];
  const m = new Map<number, string>();
  if (!u.length) return m;
  const r = await db.select({ id: cantieri.id, nome: cantieri.nome, indirizzo: cantieri.indirizzo }).from(cantieri).where(inArray(cantieri.id, u));
  for (const c of r) m.set(c.id, nomeCantiere(c));
  return m;
}

// ---------- saldi ----------
export async function saldiConti() {
  const elenco = await db.select().from(conti).where(isNull(conti.eliminatoIl)).orderBy(asc(conti.nome));
  const somme = await db
    .select({ contoId: movimenti.contoId, totale: sql<string>`coalesce(sum(${movimenti.importo}),0)`, n: sql<number>`count(*)::int`, ultimo: sql<string | null>`max(${movimenti.data})` })
    .from(movimenti)
    .where(isNull(movimenti.eliminatoIl))
    .groupBy(movimenti.contoId);
  const per = new Map(somme.map((s) => [s.contoId, s]));
  const righe = elenco.map((c) => {
    const s = per.get(c.id);
    return {
      ...c,
      totaleMovimenti: C.arrotonda(n0(s?.totale)),
      numeroMovimenti: s?.n ?? 0,
      ultimoMovimento: s?.ultimo ?? null,
      saldo: C.arrotonda(n0(c.saldoIniziale) + n0(s?.totale)),
    };
  });
  return { conti: righe, saldo: C.arrotonda(righe.reduce((t, c) => t + c.saldo, 0)) };
}

// ---------- costi fissi: date di pagamento ----------
type CostoFisso = typeof costiFissi.$inferSelect;
export const importoConIva = (c: { importo: unknown; iva?: unknown }) => C.arrotonda(n0(c.importo) * (1 + n0(c.iva) / 100));

/** Date (aaaa-mm-gg) in cui il costo fisso va pagato tra da e a (compresi). */
export function occorrenzeCosto(c: Pick<CostoFisso, "frequenza" | "dataInizio" | "dataFine">, da: string, a: string): string[] {
  if (a < da) return [];
  const out: string[] = [];
  const dentro = (d: string) => d >= da && d <= a && (!c.dataInizio || d >= c.dataInizio) && (!c.dataFine || d <= c.dataFine);
  if (c.frequenza === "settimanale") {
    let d = c.dataInizio ?? da;
    if (d < da) d = C.aggiungiGiorni(d, Math.ceil(C.differenzaGiorni(d, da) / 7) * 7);
    for (let k = 0; d <= a && k < 600; k++, d = C.aggiungiGiorni(d, 7)) if (dentro(d)) out.push(d);
    return out;
  }
  const giorno = c.dataInizio ? Number(c.dataInizio.slice(8, 10)) : 1;
  const primo = meseDi(da);
  const nMesi = (Number(a.slice(0, 4)) - Number(da.slice(0, 4))) * 12 + (Number(a.slice(5, 7)) - Number(da.slice(5, 7))) + 1;
  for (const m of C.mesiPagamentoCosto(c.frequenza, c.dataInizio, primo, nMesi)) {
    const d = giornoNelMese(m, giorno);
    if (dentro(d)) out.push(d);
  }
  return out;
}

async function costiFissiAttivi() {
  return db.select().from(costiFissi).where(isNull(costiFissi.eliminatoIl)).orderBy(asc(costiFissi.nome));
}

// ---------- entrate attese e uscite previste ----------
/**
 * Tutte le entrate attese e le uscite previste ancora aperte.
 * Costi fissi: le scadenze tra "da" e "a". Le voci senza data o già scadute restano (scaduta = true).
 */
export async function previsioni(oggi: string, a: string) {
  const entrate: Voce[] = [];
  const uscite: Voce[] = [];

  const rate = await db
    .select({ r: cantiereRate, c: { id: cantieri.id, nome: cantieri.nome, indirizzo: cantieri.indirizzo, dataFinePrevista: cantieri.dataFinePrevista } })
    .from(cantiereRate)
    .innerJoin(cantieri, eq(cantieri.id, cantiereRate.cantiereId))
    .where(and(isNull(cantiereRate.eliminatoIl), isNull(cantieri.eliminatoIl), eq(cantiereRate.pagata, false)));
  for (const { r, c } of rate) {
    if (n0(r.importo) <= 0) continue;
    entrate.push({ fonte: "rata", id: r.id, descrizione: r.descrizione, data: r.dataPrevista, importo: n0(r.importo), cantiereId: c.id, cantiere: nomeCantiere(c), scaduta: !r.dataPrevista || r.dataPrevista < oggi });
  }

  const fatt = await db.select().from(fatture).where(and(isNull(fatture.eliminatoIl), eq(fatture.pagata, false)));
  const nomi = await mappaCantieri(fatt.map((f) => f.cantiereId));
  for (const f of fatt) {
    const data = f.scadenza ?? f.data;
    const v: Voce = {
      fonte: f.tipo === "ricevuta" ? "fattura_ricevuta" : "fattura_emessa", id: f.id,
      descrizione: `Fattura ${f.numero}${f.soggetto ? ` - ${f.soggetto}` : ""}`, data, importo: n0(f.totale),
      cantiereId: f.cantiereId, cantiere: f.cantiereId ? nomi.get(f.cantiereId) ?? null : null, scaduta: !data || data < oggi,
    };
    if (v.importo <= 0) continue;
    if (f.tipo === "ricevuta") uscite.push(v);
    // una fattura emessa collegata a una rata è lo stesso incasso: conta la rata
    else if (!f.rataId) entrate.push(v);
  }

  const costi = await db
    .select({ k: cantiereCosti, c: { id: cantieri.id, nome: cantieri.nome, indirizzo: cantieri.indirizzo, dataFinePrevista: cantieri.dataFinePrevista } })
    .from(cantiereCosti)
    .innerJoin(cantieri, eq(cantieri.id, cantiereCosti.cantiereId))
    .where(and(isNull(cantiereCosti.eliminatoIl), isNull(cantieri.eliminatoIl), eq(cantiereCosti.pagato, false)));
  for (const { k, c } of costi) {
    const importo = n0(k.effettivo) || n0(k.previsto);
    if (importo <= 0) continue;
    const data = k.data ?? c.dataFinePrevista ?? null;
    uscite.push({ fonte: "costo_cantiere", id: k.id, descrizione: k.descrizione || k.tipo, data, importo, cantiereId: c.id, cantiere: nomeCantiere(c), scaduta: !data || data < oggi });
  }

  for (const cf of await costiFissiAttivi()) {
    const importo = importoConIva(cf);
    if (importo <= 0) continue;
    for (const d of occorrenzeCosto(cf, oggi, a)) {
      uscite.push({ fonte: "costo_fisso", id: cf.id, descrizione: cf.nome, data: d, importo, cantiereId: null, cantiere: null, scaduta: false });
    }
  }

  const ord = (x: Voce, y: Voce) => (x.data ?? "0000").localeCompare(y.data ?? "0000");
  entrate.sort(ord);
  uscite.sort(ord);
  return { entrate, uscite };
}

// ---------- proiezione di liquidità ----------
export async function proiezione(oggi: string, nMesi = 12) {
  const primo = meseDi(oggi);
  const ultimo = aggiungiMesi(primo, nMesi - 1);
  const fine = ultimoGiorno(ultimo);
  const { saldo, conti: elencoConti } = await saldiConti();
  const { entrate, uscite } = await previsioni(oggi, fine);
  const mesi = Array.from({ length: nMesi }, (_, k) => ({ mese: aggiungiMesi(primo, k), saldoIniziale: 0, entrate: 0, uscite: 0, costiFissi: 0, saldoFinale: 0, voci: 0 }));
  const indice = (d: string | null) => {
    if (!d || d < oggi) return 0; // scadute o senza data: si considerano nel mese corrente
    const i = mesi.findIndex((m) => m.mese === meseDi(d));
    return i;
  };
  for (const v of entrate) {
    const i = indice(v.data);
    if (i < 0) continue;
    mesi[i].entrate += v.importo;
    mesi[i].voci++;
  }
  for (const v of uscite) {
    const i = indice(v.data);
    if (i < 0) continue;
    if (v.fonte === "costo_fisso") mesi[i].costiFissi += v.importo;
    else mesi[i].uscite += v.importo;
    mesi[i].voci++;
  }
  let s = saldo;
  for (const m of mesi) {
    m.entrate = C.arrotonda(m.entrate);
    m.uscite = C.arrotonda(m.uscite);
    m.costiFissi = C.arrotonda(m.costiFissi);
    m.saldoIniziale = C.arrotonda(s);
    s = s + m.entrate - m.uscite - m.costiFissi;
    m.saldoFinale = C.arrotonda(s);
  }
  const minimo = mesi.reduce((x, m) => (m.saldoFinale < x.saldoFinale ? m : x), mesi[0]);
  return {
    oggi, saldoIniziale: saldo, numeroConti: elencoConti.length, mesi,
    totali: {
      entrate: C.arrotonda(mesi.reduce((t, m) => t + m.entrate, 0)),
      uscite: C.arrotonda(mesi.reduce((t, m) => t + m.uscite, 0)),
      costiFissi: C.arrotonda(mesi.reduce((t, m) => t + m.costiFissi, 0)),
    },
    saldoFinale: mesi[mesi.length - 1].saldoFinale,
    meseMinimo: minimo ? { mese: minimo.mese, saldo: minimo.saldoFinale } : null,
    primoMeseNegativo: mesi.find((m) => m.saldoFinale < 0)?.mese ?? null,
  };
}

// ---------- prima nota ----------
export interface FiltriPrimaNota { contoId?: number; categoria?: string; cantiereId?: number; da?: string; a?: string }

export async function primaNota(f: FiltriPrimaNota) {
  const elencoConti = await db.select().from(conti).where(isNull(conti.eliminatoIl));
  const idsConti = elencoConti.filter((c) => !f.contoId || c.id === f.contoId).map((c) => c.id);
  const cond: SQL[] = [isNull(movimenti.eliminatoIl), idsConti.length ? inArray(movimenti.contoId, idsConti) : sql`false`];
  if (f.categoria) cond.push(f.categoria === "__nessuna" ? or(isNull(movimenti.categoria), eq(movimenti.categoria, ""))! : eq(movimenti.categoria, f.categoria));
  if (f.cantiereId) cond.push(eq(movimenti.cantiereId, f.cantiereId));
  if (f.da) cond.push(gte(movimenti.data, f.da));
  if (f.a) cond.push(lte(movimenti.data, f.a));
  const righe = await db.select().from(movimenti).where(and(...cond)).orderBy(asc(movimenti.data), asc(movimenti.id)).limit(20000);

  // saldo di partenza: solo se si guarda un conto (o tutti) senza filtri di categoria/cantiere
  const filtroParziale = !!(f.categoria || f.cantiereId);
  let saldoIniziale = 0;
  if (!filtroParziale) {
    saldoIniziale = elencoConti.filter((c) => idsConti.includes(c.id)).reduce((t, c) => t + n0(c.saldoIniziale), 0);
    if (f.da && idsConti.length) {
      const [p] = await db.select({ t: sql<string>`coalesce(sum(${movimenti.importo}),0)` }).from(movimenti)
        .where(and(isNull(movimenti.eliminatoIl), inArray(movimenti.contoId, idsConti), lt(movimenti.data, f.da)));
      saldoIniziale += n0(p.t);
    }
  }
  saldoIniziale = C.arrotonda(saldoIniziale);
  const nomiConti = new Map(elencoConti.map((c) => [c.id, c.nome]));
  const nomiCantieri = await mappaCantieri(righe.map((r) => r.cantiereId));
  let saldo = saldoIniziale;
  let entrate = 0, uscite = 0;
  const giorni: { data: string; entrate: number; uscite: number; saldo: number; movimenti: any[] }[] = [];
  for (const r of righe) {
    const imp = n0(r.importo);
    saldo = C.arrotonda(saldo + imp);
    if (imp >= 0) entrate += imp; else uscite += -imp;
    let g = giorni[giorni.length - 1];
    if (!g || g.data !== r.data) giorni.push((g = { data: r.data, entrate: 0, uscite: 0, saldo: 0, movimenti: [] }));
    if (imp >= 0) g.entrate = C.arrotonda(g.entrate + imp); else g.uscite = C.arrotonda(g.uscite - imp);
    g.saldo = saldo;
    g.movimenti.push({
      id: r.id, data: r.data, descrizione: r.descrizione, importo: imp, categoria: r.categoria,
      contoId: r.contoId, conto: nomiConti.get(r.contoId) ?? "", cantiereId: r.cantiereId,
      cantiere: r.cantiereId ? nomiCantieri.get(r.cantiereId) ?? null : null, saldo,
      abbinato: !!(r.rataId || r.fatturaId),
    });
  }
  return {
    filtri: f, filtroParziale, saldoIniziale, giorni,
    totali: { entrate: C.arrotonda(entrate), uscite: C.arrotonda(uscite), saldoFinale: C.arrotonda(saldo), movimenti: righe.length },
    conto: f.contoId ? nomiConti.get(f.contoId) ?? null : null,
    cantiere: f.cantiereId ? (await mappaCantieri([f.cantiereId])).get(f.cantiereId) ?? null : null,
  };
}

// ---------- economia di tutti i cantieri ----------
export async function economiaCantieri() {
  const elenco = await db.select().from(cantieri).where(isNull(cantieri.eliminatoIl)).orderBy(asc(cantieri.id));
  if (!elenco.length) return [];
  const ids = elenco.map((c) => c.id);
  const [rate, costi, varianti] = await Promise.all([
    db.select().from(cantiereRate).where(and(isNull(cantiereRate.eliminatoIl), inArray(cantiereRate.cantiereId, ids))),
    db.select().from(cantiereCosti).where(and(isNull(cantiereCosti.eliminatoIl), inArray(cantiereCosti.cantiereId, ids))),
    db.select().from(cantiereVarianti).where(and(isNull(cantiereVarianti.eliminatoIl), inArray(cantiereVarianti.cantiereId, ids))),
  ]);
  return elenco.map((c) => {
    const e = C.economiaCantiere({
      importoOpere: c.importoOpere, importoMateriali: c.importoMateriali,
      varianti: varianti.filter((v) => v.cantiereId === c.id),
      costi: costi.filter((k) => k.cantiereId === c.id),
      rate: rate.filter((r) => r.cantiereId === c.id),
    });
    return { id: c.id, nome: nomeCantiere(c), stato: c.stato, ...e };
  });
}

// ---------- rendiconto mese per mese ----------
export async function rendiconto(anno: number) {
  const da = `${anno}-01-01`, a = `${anno}-12-31`;
  const mesi = Array.from({ length: 12 }, (_, i) => ({ mese: `${anno}-${String(i + 1).padStart(2, "0")}`, ricavi: 0, speseCantiere: 0, costiFissi: 0, utile: 0 }));
  const idx = (d: string) => Number(d.slice(5, 7)) - 1;

  // ricavi: rate incassate + fatture emesse incassate non collegate a una rata
  const rate = await db.select({ r: cantiereRate }).from(cantiereRate).innerJoin(cantieri, eq(cantieri.id, cantiereRate.cantiereId))
    .where(and(isNull(cantiereRate.eliminatoIl), isNull(cantieri.eliminatoIl), eq(cantiereRate.pagata, true), isNotNull(cantiereRate.dataIncasso), gte(cantiereRate.dataIncasso, da), lte(cantiereRate.dataIncasso, a)));
  for (const { r } of rate) mesi[idx(r.dataIncasso!)].ricavi += n0(r.importo);
  const fe = await db.select().from(fatture).where(and(isNull(fatture.eliminatoIl), eq(fatture.tipo, "emessa"), eq(fatture.pagata, true), isNull(fatture.rataId)));
  for (const f of fe) {
    const d = f.dataPagamento ?? f.scadenza ?? f.data;
    if (d >= da && d <= a) mesi[idx(d)].ricavi += n0(f.imponibile) || n0(f.totale);
  }

  // spese di cantiere: costi pagati (effettivo, se manca il previsto) alla loro data
  const costi = await db.select({ k: cantiereCosti }).from(cantiereCosti).innerJoin(cantieri, eq(cantieri.id, cantiereCosti.cantiereId))
    .where(and(isNull(cantiereCosti.eliminatoIl), isNull(cantieri.eliminatoIl), eq(cantiereCosti.pagato, true)));
  for (const { k } of costi) {
    const d = k.data ?? k.modificatoIl.toISOString().slice(0, 10);
    if (d >= da && d <= a) mesi[idx(d)].speseCantiere += n0(k.effettivo) || n0(k.previsto);
  }

  // costi fissi: importo (senza IVA) nei mesi in cui si pagano
  for (const cf of await costiFissiAttivi()) for (const d of occorrenzeCosto(cf, da, a)) mesi[idx(d)].costiFissi += n0(cf.importo);

  for (const m of mesi) {
    m.ricavi = C.arrotonda(m.ricavi);
    m.speseCantiere = C.arrotonda(m.speseCantiere);
    m.costiFissi = C.arrotonda(m.costiFissi);
    m.utile = C.arrotonda(m.ricavi - m.speseCantiere - m.costiFissi);
  }
  const somma = (k: "ricavi" | "speseCantiere" | "costiFissi" | "utile") => C.arrotonda(mesi.reduce((t, m) => t + m[k], 0));
  const totali = { ricavi: somma("ricavi"), speseCantiere: somma("speseCantiere"), costiFissi: somma("costiFissi"), utile: somma("utile") };
  const perCantiere = (await economiaCantieri()).filter((c) => c.importoAggiornato || c.costiPrevisti || c.incassato);
  return { anno, mesi, totali, marginePerc: totali.ricavi ? C.arrotonda((totali.utile / totali.ricavi) * 100) : 0, cantieri: perCantiere };
}

// ---------- costi variabili aggregati dai cantieri ----------
export async function costiVariabili(anno?: number) {
  const righe = await db.select({ k: cantiereCosti, c: { id: cantieri.id, nome: cantieri.nome, indirizzo: cantieri.indirizzo, stato: cantieri.stato } })
    .from(cantiereCosti).innerJoin(cantieri, eq(cantieri.id, cantiereCosti.cantiereId))
    .where(and(isNull(cantiereCosti.eliminatoIl), isNull(cantieri.eliminatoIl)));
  const filtrate = anno ? righe.filter(({ k }) => (k.data ?? k.creatoIl.toISOString().slice(0, 10)).startsWith(String(anno))) : righe;
  const vuoto = () => ({ previsto: 0, effettivo: 0, pagato: 0, daPagare: 0, voci: 0 });
  const perTipo: Record<string, ReturnType<typeof vuoto>> = {};
  const perCantiere = new Map<number, { id: number; nome: string; stato: string } & ReturnType<typeof vuoto>>();
  const tot = vuoto();
  for (const { k, c } of filtrate) {
    const eff = n0(k.effettivo) || 0;
    const imp = eff || n0(k.previsto);
    for (const t of [(perTipo[k.tipo] ??= vuoto()), tot, perCantiere.get(c.id) ?? (perCantiere.set(c.id, { id: c.id, nome: nomeCantiere(c), stato: c.stato, ...vuoto() }), perCantiere.get(c.id)!)]) {
      t.previsto += n0(k.previsto);
      t.effettivo += eff;
      if (k.pagato) t.pagato += imp; else t.daPagare += imp;
      t.voci++;
    }
  }
  const arr = (x: ReturnType<typeof vuoto>) => ({ ...x, previsto: C.arrotonda(x.previsto), effettivo: C.arrotonda(x.effettivo), pagato: C.arrotonda(x.pagato), daPagare: C.arrotonda(x.daPagare) });
  return {
    perTipo: Object.entries(perTipo).map(([tipo, v]) => ({ tipo, ...arr(v) })).sort((a, b) => b.previsto - a.previsto),
    perCantiere: [...perCantiere.values()].map((v) => ({ ...v, ...arr(v) })).sort((a, b) => b.previsto - a.previsto),
    totale: arr(tot),
  };
}

// ---------- riconciliazione ----------
export interface Proposta {
  tipo: "rata" | "fattura";
  id: number;
  descrizione: string;
  data: string | null;
  importo: number;
  cantiereId: number | null;
  cantiere: string | null;
  giorni: number; // distanza in giorni (999 = senza data)
  compatibile: boolean; // stesso importo
}

/** Rate e fatture ancora aperte e non già collegate a un altro movimento. */
export async function candidatiAperti() {
  const collegati = await db.select({ rataId: movimenti.rataId, fatturaId: movimenti.fatturaId }).from(movimenti)
    .where(and(isNull(movimenti.eliminatoIl), or(isNotNull(movimenti.rataId), isNotNull(movimenti.fatturaId))));
  const rateUsate = new Set(collegati.map((x) => x.rataId).filter(Boolean));
  const fattUsate = new Set(collegati.map((x) => x.fatturaId).filter(Boolean));
  const rate = (await db.select({ r: cantiereRate, c: { id: cantieri.id, nome: cantieri.nome, indirizzo: cantieri.indirizzo } })
    .from(cantiereRate).innerJoin(cantieri, eq(cantieri.id, cantiereRate.cantiereId))
    .where(and(isNull(cantiereRate.eliminatoIl), isNull(cantieri.eliminatoIl), eq(cantiereRate.pagata, false))))
    .filter(({ r }) => !rateUsate.has(r.id));
  const fatt = (await db.select().from(fatture).where(and(isNull(fatture.eliminatoIl), eq(fatture.pagata, false)))).filter((f) => !fattUsate.has(f.id));
  const nomi = await mappaCantieri(fatt.map((f) => f.cantiereId));
  return {
    entrate: [
      ...rate.map(({ r, c }) => ({ tipo: "rata" as const, id: r.id, descrizione: `Rata: ${r.descrizione}`, data: r.dataPrevista, importo: n0(r.importo), cantiereId: c.id, cantiere: nomeCantiere(c) })),
      ...fatt.filter((f) => f.tipo === "emessa").map((f) => ({ tipo: "fattura" as const, id: f.id, descrizione: `Fattura emessa ${f.numero}${f.soggetto ? ` - ${f.soggetto}` : ""}`, data: f.scadenza ?? f.data, importo: n0(f.totale), cantiereId: f.cantiereId, cantiere: f.cantiereId ? nomi.get(f.cantiereId) ?? null : null })),
    ],
    uscite: fatt.filter((f) => f.tipo === "ricevuta").map((f) => ({ tipo: "fattura" as const, id: f.id, descrizione: `Fattura ricevuta ${f.numero}${f.soggetto ? ` - ${f.soggetto}` : ""}`, data: f.scadenza ?? f.data, importo: n0(f.totale), cantiereId: f.cantiereId, cantiere: f.cantiereId ? nomi.get(f.cantiereId) ?? null : null })),
  };
}

/** Proposte per un movimento: stesso importo, ordinate per data più vicina. */
export function proposteMovimento(m: { importo: unknown; data: string }, candidati: Awaited<ReturnType<typeof candidatiAperti>>, tutte = false): Proposta[] {
  const imp = n0(m.importo);
  const elenco = imp >= 0 ? candidati.entrate : candidati.uscite;
  const out: Proposta[] = [];
  for (const c of elenco) {
    const p = C.punteggioAbbinamento(imp, m.data, c.importo, c.data);
    if (p === null && !tutte) continue;
    out.push({ ...c, compatibile: p !== null, giorni: p ?? (c.data ? Math.abs(C.differenzaGiorni(c.data, m.data)) : 999) });
  }
  return out.sort((a, b) => Number(b.compatibile) - Number(a.compatibile) || a.giorni - b.giorni);
}
