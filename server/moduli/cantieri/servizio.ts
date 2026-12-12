// Logica del modulo cantieri: accesso, creazione (anche da preventivo), riepiloghi, economia.
import type { Request } from "express";
import { randomBytes } from "crypto";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { db, schema } from "../../db";
import { cantieriAssegnati, puoVedereCantiere } from "../../crud";
import { ErroreHttp, nonTrovato, registra, vietato } from "../../util";
import { leggiConfigPreventivi } from "../../routes/impostazioni";
import * as C from "../../../shared/calcoli";
import { CHECKLIST_CANTIERE, GRUPPO_COSTO_PREDEFINITO } from "../../../shared/costanti";
import { nomeCliente } from "../../../shared/formati";
import { puo } from "../../../shared/permessi";

export type Cantiere = typeof schema.cantieri.$inferSelect;

/** Legge un cantiere controllando che l'utente possa vederlo (tecnico di cantiere: solo assegnati). */
export async function cantiereVisibile(req: Request, id: number): Promise<Cantiere> {
  const [c] = await db.select().from(schema.cantieri).where(and(eq(schema.cantieri.id, id), isNull(schema.cantieri.eliminatoIl)));
  if (!c) throw nonTrovato("Cantiere");
  if (!(await puoVedereCantiere(req, id))) throw vietato();
  return c;
}

/** Id dei cantieri visibili all'utente, o null se li vede tutti. */
export async function ambitoCantieri(req: Request): Promise<number[] | null> {
  const u = req.utente!;
  if (u.ruolo !== "tecnico_cantiere") return null;
  return cantieriAssegnati(u.id);
}

export function nuovoCodicePubblico(): string {
  // 12 caratteri senza simboli ambigui: non indovinabile, comodo da scrivere a mano
  const alfabeto = "abcdefghjkmnpqrstuvwxyz23456789";
  const b = randomBytes(12);
  return Array.from(b, (x) => alfabeto[x % alfabeto.length]).join("");
}

export async function vociChecklist(): Promise<string[]> {
  const r = await db
    .select({ etichetta: schema.elenchi.etichetta })
    .from(schema.elenchi)
    .where(and(eq(schema.elenchi.elenco, "checklist_cantiere"), isNull(schema.elenchi.eliminatoIl)))
    .orderBy(asc(schema.elenchi.ordine), asc(schema.elenchi.id));
  return r.length ? r.map((x) => x.etichetta) : CHECKLIST_CANTIERE;
}

/** Aggiunge alla checklist le voci dell'elenco che mancano (alla creazione: tutte). Restituisce quante ne ha aggiunte. */
export async function completaChecklist(cantiereId: number, utenteId: number | null, tx: any = db): Promise<number> {
  const voci = await vociChecklist();
  const esistenti = await tx
    .select({ nome: schema.cantiereDocumenti.nome, ordine: schema.cantiereDocumenti.ordine })
    .from(schema.cantiereDocumenti)
    .where(and(eq(schema.cantiereDocumenti.cantiereId, cantiereId), eq(schema.cantiereDocumenti.tipo, "checklist"), isNull(schema.cantiereDocumenti.eliminatoIl)));
  const nomi = new Set(esistenti.map((e: any) => e.nome.toLowerCase()));
  let ordine = esistenti.reduce((m: number, e: any) => Math.max(m, e.ordine + 1), 0);
  const nuove = voci.filter((v) => !nomi.has(v.toLowerCase())).map((nome) => ({ cantiereId, tipo: "checklist", nome, ordine: ordine++, creatoDa: utenteId }));
  if (nuove.length) await tx.insert(schema.cantiereDocumenti).values(nuove);
  return nuove.length;
}

export interface DatiNuovoCantiere {
  clienteId: number;
  nome?: string | null;
  indirizzo?: string | null;
  dataInizio?: string | null;
  dataFinePrevista?: string | null;
  fase?: string | null;
  stato?: string;
  note?: string | null;
}

export async function creaCantiere(req: Request, d: DatiNuovoCantiere, tx: any = db): Promise<Cantiere> {
  const utenteId = req.utente!.id;
  // in cima alla sua colonna
  const [primo] = await tx.select({ o: schema.cantieri.ordine }).from(schema.cantieri).where(isNull(schema.cantieri.eliminatoIl)).orderBy(asc(schema.cantieri.ordine)).limit(1);
  const [c] = await tx
    .insert(schema.cantieri)
    .values({ ...d, stato: d.stato ?? "preparazione", ordine: (primo?.o ?? 0) - 1, codicePubblico: nuovoCodicePubblico(), creatoDa: utenteId })
    .returning();
  await completaChecklist(c.id, utenteId, tx);
  return c;
}

// ---------- creazione da preventivo accettato ----------
export async function creaDaPreventivo(req: Request, preventivoId: number): Promise<{ id: number; esistente: boolean }> {
  const [p] = await db.select().from(schema.preventivi).where(and(eq(schema.preventivi.id, preventivoId), isNull(schema.preventivi.eliminatoIl)));
  if (!p) throw nonTrovato("Preventivo");
  // se esiste già un cantiere per questo preventivo restituisce quello
  const [gia] = await db.select({ id: schema.cantieri.id }).from(schema.cantieri).where(and(eq(schema.cantieri.preventivoId, p.id), isNull(schema.cantieri.eliminatoIl)));
  if (gia) return { id: gia.id, esistente: true };
  if (p.cantiereId) {
    const [c] = await db.select({ id: schema.cantieri.id }).from(schema.cantieri).where(and(eq(schema.cantieri.id, p.cantiereId), isNull(schema.cantieri.eliminatoIl)));
    if (c) return { id: c.id, esistente: true };
  }
  if (p.stato !== "accettato") throw new ErroreHttp(400, "Si può creare il cantiere solo da un preventivo accettato.");

  const [cliente] = await db.select().from(schema.clienti).where(eq(schema.clienti.id, p.clienteId));
  const sezioni = await db.select().from(schema.preventivoSezioni).where(and(eq(schema.preventivoSezioni.preventivoId, p.id), isNull(schema.preventivoSezioni.eliminatoIl))).orderBy(asc(schema.preventivoSezioni.ordine), asc(schema.preventivoSezioni.id));
  const voci = await db.select().from(schema.preventivoVoci).where(and(eq(schema.preventivoVoci.preventivoId, p.id), isNull(schema.preventivoVoci.eliminatoIl)));
  const catIds = [...new Set(sezioni.map((s) => s.categoriaId).filter((x): x is number => !!x))];
  const categorie = catIds.length ? await db.select().from(schema.prezzarioCategorie).where(inArray(schema.prezzarioCategorie.id, catIds)) : [];
  const nomeCat = new Map(categorie.map((c) => [c.id, c.nome]));
  // sezioni di materiali: categoria "Materiali" del prezzario o titolo che parla di materiali
  const sezMateriali = new Set(
    sezioni.filter((s) => /materiali?/i.test((s.categoriaId && nomeCat.get(s.categoriaId)) || "") || /^\s*materiali?\b/i.test(s.titolo)).map((s) => s.id),
  );
  const opz = { maggiorazione: p.maggiorazione, sconto: p.sconto, iva: p.iva };
  const rOpere = C.riepilogoPreventivo(voci.filter((v) => !sezMateriali.has(v.sezioneId)), opz);
  const rMateriali = C.riepilogoPreventivo(voci.filter((v) => sezMateriali.has(v.sezioneId)), opz);
  const importoOpere = rOpere.imponibileScontato;
  const importoMateriali = rMateriali.imponibileScontato;
  const totale = C.arrotonda(importoOpere + importoMateriali);

  let schemaRate = (Array.isArray(p.rate) ? p.rate : []).filter((r) => r && r.descrizione);
  if (!schemaRate.length) schemaRate = (await leggiConfigPreventivi()).schemaRate;

  const utenteId = req.utente!.id;
  const indirizzo = p.indirizzoCantiere || [cliente?.via, cliente?.civico, cliente?.cap, cliente?.citta].filter(Boolean).join(" ") || null;

  const id = await db.transaction(async (tx) => {
    const c = await creaCantiere(req, {
      clienteId: p.clienteId,
      nome: p.oggetto || `${nomeCliente(cliente)}`.trim() || null,
      indirizzo,
      fase: sezioni[0]?.titolo ?? null,
      note: p.tempiEsecuzione ? `Tempi di esecuzione: ${p.tempiEsecuzione}` : null,
    }, tx);
    await tx.update(schema.cantieri).set({ praticaId: p.praticaId, preventivoId: p.id, importoOpere, importoMateriali, iva: p.iva }).where(eq(schema.cantieri.id, c.id));
    if (schemaRate.length) {
      await tx.insert(schema.cantiereRate).values(schemaRate.map((r, i) => ({
        cantiereId: c.id, descrizione: r.descrizione, percentuale: r.percentuale, importo: C.importoRata(totale, r.percentuale), ordine: i, creatoDa: utenteId,
      })));
    }
    // una fase di cronoprogramma per ogni sezione del preventivo (le date si mettono dopo)
    const titoli = [...new Set(sezioni.map((s) => s.titolo.trim()).filter(Boolean))];
    if (titoli.length) await tx.insert(schema.cantiereFasi).values(titoli.map((nome, i) => ({ cantiereId: c.id, nome, ordine: i, creatoDa: utenteId })));
    // costi previsti dai prezzi di subappalto del preventivo
    const costi = [];
    if (rOpere.costoSubappalto > 0) costi.push({ cantiereId: c.id, tipo: "subappalto", gruppo: GRUPPO_COSTO_PREDEFINITO.subappalto, descrizione: `Subappalto previsto dal preventivo ${p.numero}`, previsto: rOpere.costoSubappalto, creatoDa: utenteId });
    if (rMateriali.costoSubappalto > 0) costi.push({ cantiereId: c.id, tipo: "minuti", gruppo: "materiali", descrizione: `Materiali previsti dal preventivo ${p.numero}`, previsto: rMateriali.costoSubappalto, creatoDa: utenteId });
    if (costi.length) await tx.insert(schema.cantiereCosti).values(costi);
    await tx.update(schema.preventivi).set({ cantiereId: c.id, modificatoIl: new Date() }).where(eq(schema.preventivi.id, p.id));
    if (p.praticaId) await tx.update(schema.pratiche).set({ stato: "cantiere", modificatoIl: new Date() }).where(eq(schema.pratiche.id, p.praticaId));
    return c.id;
  });
  await registra(req, "crea", "cantieri", id, `Cantiere creato dal preventivo ${p.numero}`);
  return { id, esistente: false };
}

// ---------- riepiloghi per le card ----------
export interface Riassunto { documenti: { completati: number; totale: number }; avanzamento: number; giorniRitardo: number; subappaltatori: string[] }

export async function riassunti(cantieri: Cantiere[]): Promise<Record<number, Riassunto>> {
  const ids = cantieri.map((c) => c.id);
  const out: Record<number, Riassunto> = {};
  const oggi = C.oggiRoma();
  for (const c of cantieri) out[c.id] = { documenti: { completati: 0, totale: 0 }, avanzamento: 0, giorniRitardo: C.giorniRitardo(c.dataFinePrevista, c.dataFineEffettiva, oggi), subappaltatori: [] };
  if (!ids.length) return out;
  const docs = await db
    .select({ c: schema.cantiereDocumenti.cantiereId, stato: schema.cantiereDocumenti.stato })
    .from(schema.cantiereDocumenti)
    .where(and(inArray(schema.cantiereDocumenti.cantiereId, ids), eq(schema.cantiereDocumenti.tipo, "checklist"), isNull(schema.cantiereDocumenti.eliminatoIl)));
  for (const d of docs) {
    out[d.c].documenti.totale++;
    if (d.stato === "completato") out[d.c].documenti.completati++;
  }
  const fasi = await db.select().from(schema.cantiereFasi).where(and(inArray(schema.cantiereFasi.cantiereId, ids), isNull(schema.cantiereFasi.eliminatoIl)));
  const perCantiere = new Map<number, typeof fasi>();
  for (const f of fasi) (perCantiere.get(f.cantiereId) ?? perCantiere.set(f.cantiereId, []).get(f.cantiereId)!).push(f);
  for (const [cid, ff] of perCantiere) out[cid].avanzamento = C.avanzamentoCantiere(ff);
  // subappaltatori: principale + assegnati
  const ass = await db
    .select({ c: schema.cantiereAssegnazioni.cantiereId, ref: schema.cantiereAssegnazioni.refId })
    .from(schema.cantiereAssegnazioni)
    .where(and(inArray(schema.cantiereAssegnazioni.cantiereId, ids), eq(schema.cantiereAssegnazioni.tipo, "subappaltatore"), isNull(schema.cantiereAssegnazioni.eliminatoIl)));
  const subIds = [...new Set([...ass.map((a) => a.ref), ...cantieri.map((c) => c.subappaltatoreId).filter((x): x is number => !!x)])];
  if (subIds.length) {
    const subs = await db.select({ id: schema.subappaltatori.id, nome: schema.subappaltatori.ragioneSociale }).from(schema.subappaltatori).where(inArray(schema.subappaltatori.id, subIds));
    const nome = new Map(subs.map((s) => [s.id, s.nome]));
    for (const c of cantieri) {
      const lista = [c.subappaltatoreId, ...ass.filter((a) => a.c === c.id).map((a) => a.ref)].filter((x): x is number => !!x);
      out[c.id].subappaltatori = [...new Set(lista.map((i) => nome.get(i)).filter((x): x is string => !!x))];
    }
  }
  return out;
}

// ---------- nomi delle persone assegnabili ----------
export async function nomiPersone(): Promise<Record<string, { id: number; nome: string; extra?: string | null }[]>> {
  const [utenti, subappaltatori, artigiani, operai] = await Promise.all([
    db.select({ id: schema.utenti.id, nome: schema.utenti.nome, extra: schema.utenti.ruolo }).from(schema.utenti).where(and(isNull(schema.utenti.eliminatoIl), eq(schema.utenti.attivo, true))).orderBy(asc(schema.utenti.nome)),
    db.select({ id: schema.subappaltatori.id, nome: schema.subappaltatori.ragioneSociale, extra: schema.subappaltatori.telefono }).from(schema.subappaltatori).where(isNull(schema.subappaltatori.eliminatoIl)).orderBy(asc(schema.subappaltatori.ragioneSociale)),
    db.select({ id: schema.artigiani.id, nome: schema.artigiani.nome, extra: schema.artigiani.telefono }).from(schema.artigiani).where(isNull(schema.artigiani.eliminatoIl)).orderBy(asc(schema.artigiani.nome)),
    db.select({ id: schema.operai.id, nome: schema.operai.nome, cognome: schema.operai.cognome, extra: schema.operai.telefono }).from(schema.operai).where(isNull(schema.operai.eliminatoIl)).orderBy(asc(schema.operai.cognome), asc(schema.operai.nome)),
  ]);
  return {
    utente: utenti,
    subappaltatore: subappaltatori,
    artigiano: artigiani,
    operaio: operai.map((o) => ({ id: o.id, nome: [o.nome, o.cognome].filter(Boolean).join(" "), extra: o.extra })),
  };
}

// ---------- presenze del cantiere ----------
export async function presenzeCantiere(cantiereId: number, dal?: string, al?: string) {
  const righe = await db.select().from(schema.presenze).where(and(eq(schema.presenze.cantiereId, cantiereId), isNull(schema.presenze.eliminatoIl)));
  const filtrate = righe.filter((p) => (!dal || p.data >= dal) && (!al || p.data <= al)).sort((a, b) => (a.data < b.data ? 1 : a.data > b.data ? -1 : 0));
  const idOperai = [...new Set(filtrate.filter((p) => p.tipoPersona === "operaio").map((p) => p.personaId))];
  const idArtigiani = [...new Set(filtrate.filter((p) => p.tipoPersona === "artigiano").map((p) => p.personaId))];
  const operai = idOperai.length ? await db.select().from(schema.operai).where(inArray(schema.operai.id, idOperai)) : [];
  const artigiani = idArtigiani.length ? await db.select().from(schema.artigiani).where(inArray(schema.artigiani.id, idArtigiani)) : [];
  const nome = (p: { tipoPersona: string; personaId: number }) => {
    if (p.tipoPersona === "operaio") {
      const o = operai.find((x) => x.id === p.personaId);
      return o ? [o.nome, o.cognome].filter(Boolean).join(" ") : `Operaio ${p.personaId}`;
    }
    return artigiani.find((x) => x.id === p.personaId)?.nome ?? `Artigiano ${p.personaId}`;
  };
  const elenco = filtrate.map((p) => ({ id: p.id, data: p.data, tipoPersona: p.tipoPersona, personaId: p.personaId, nome: nome(p), ore: p.ore, codice: p.codice, nota: p.nota }));
  const totaleOre = C.arrotonda(elenco.reduce((t, p) => t + (Number(p.ore) || 0), 0));
  // per persona
  const mappa = new Map<string, { nome: string; tipoPersona: string; ore: number; giorni: number }>();
  for (const p of elenco) {
    const k = `${p.tipoPersona}:${p.personaId}`;
    const x = mappa.get(k) ?? { nome: p.nome, tipoPersona: p.tipoPersona, ore: 0, giorni: 0 };
    x.ore = C.arrotonda(x.ore + (Number(p.ore) || 0));
    if (Number(p.ore) > 0) x.giorni++;
    mappa.set(k, x);
  }
  return { elenco, totaleOre, perPersona: [...mappa.values()].sort((a, b) => b.ore - a.ore), operai, artigiani };
}

/** Costo degli operai dalle presenze × tariffa oraria (stipendio / 173 se manca la tariffa). */
export async function costoOperaiCalcolato(cantiereId: number) {
  const { elenco, operai } = await presenzeCantiere(cantiereId);
  let costo = 0;
  let ore = 0;
  const dettaglio: { nome: string; ore: number; tariffa: number; costo: number }[] = [];
  for (const o of operai) {
    const tariffa = Number(o.tariffaOraria) || C.tariffeOperaio(o.stipendioLordo).oraria;
    const oreOp = C.arrotonda(elenco.filter((p) => p.tipoPersona === "operaio" && p.personaId === o.id).reduce((t, p) => t + (Number(p.ore) || 0), 0));
    const c = C.arrotonda(oreOp * tariffa);
    dettaglio.push({ nome: [o.nome, o.cognome].filter(Boolean).join(" "), ore: oreOp, tariffa, costo: c });
    costo += c;
    ore += oreOp;
  }
  return { costo: C.arrotonda(costo), ore: C.arrotonda(ore), dettaglio };
}

// ---------- economia ----------
export async function economia(req: Request, c: Cantiere) {
  if (!puo(req.utente!.ruolo, "economica")) throw vietato();
  const [rate, costi, varianti] = await Promise.all([
    db.select().from(schema.cantiereRate).where(and(eq(schema.cantiereRate.cantiereId, c.id), isNull(schema.cantiereRate.eliminatoIl))).orderBy(asc(schema.cantiereRate.ordine), asc(schema.cantiereRate.id)),
    db.select().from(schema.cantiereCosti).where(and(eq(schema.cantiereCosti.cantiereId, c.id), isNull(schema.cantiereCosti.eliminatoIl))).orderBy(asc(schema.cantiereCosti.tipo), asc(schema.cantiereCosti.id)),
    db.select().from(schema.cantiereVarianti).where(and(eq(schema.cantiereVarianti.cantiereId, c.id), isNull(schema.cantiereVarianti.eliminatoIl))).orderBy(asc(schema.cantiereVarianti.id)),
  ]);
  const operai = await costoOperaiCalcolato(c.id);
  // numero di allegati per costo (foto delle bolle, fatture...)
  const ids = costi.map((x) => x.id);
  const allegati = ids.length
    ? await db.select({ id: schema.allegati.idEntita }).from(schema.allegati).where(and(eq(schema.allegati.tipoEntita, "cantiere_costi"), inArray(schema.allegati.idEntita, ids), isNull(schema.allegati.eliminatoIl)))
    : [];
  const nAllegati: Record<number, number> = {};
  for (const a of allegati) nAllegati[a.id] = (nAllegati[a.id] ?? 0) + 1;
  // la voce calcolata degli operai entra nei conti come costo previsto ed effettivo (già pagato con gli stipendi)
  const costiConOperai = [
    ...costi.map((x) => ({ previsto: x.previsto, effettivo: x.effettivo, pagato: x.pagato, gruppo: x.gruppo })),
    ...(operai.costo > 0 ? [{ previsto: operai.costo, effettivo: operai.costo, pagato: true, gruppo: "opere" }] : []),
  ];
  const riepilogo = C.economiaCantiere({ importoOpere: c.importoOpere, importoMateriali: c.importoMateriali, varianti, costi: costiConOperai, rate });
  const percentuali = C.controllaPercentuali(rate.map((r) => r.percentuale));
  const perTipo: Record<string, { previsto: number; effettivo: number; pagato: number }> = {};
  for (const x of costi) {
    const t = (perTipo[x.tipo] ??= { previsto: 0, effettivo: 0, pagato: 0 });
    t.previsto = C.arrotonda(t.previsto + Number(x.previsto));
    t.effettivo = C.arrotonda(t.effettivo + Number(x.effettivo));
    if (x.pagato) t.pagato = C.arrotonda(t.pagato + Number(x.effettivo || x.previsto));
  }
  if (operai.costo > 0) {
    const t = (perTipo.operai ??= { previsto: 0, effettivo: 0, pagato: 0 });
    t.previsto = C.arrotonda(t.previsto + operai.costo);
    t.effettivo = C.arrotonda(t.effettivo + operai.costo);
    t.pagato = C.arrotonda(t.pagato + operai.costo);
  }
  return { rate, costi: costi.map((x) => ({ ...x, allegati: nAllegati[x.id] ?? 0 })), varianti, operai, riepilogo, percentuali, perTipo };
}
