// Lettura del preventivo completo (testa, sezioni, voci, misure, infissi), visibilità per ruolo
// e pulizia dei campi interni per chi non ha i permessi.
import type { Request } from "express";
import { and, asc, eq, inArray, isNull, or, type SQL } from "drizzle-orm";
import { db, schema } from "../../db";
import { puo } from "../../../shared/permessi";
import { nonTrovato, vietato } from "../../util";
import { leggiConfigPreventivi } from "../../routes/impostazioni";
import { prezzoCliente, riepilogoPreventivo, type Riepilogo } from "../../../shared/calcoli";

export type Preventivo = typeof schema.preventivi.$inferSelect;
export type Cliente = typeof schema.clienti.$inferSelect;

export interface MisuraCompleta { id: number; descrizione: string | null; simili: number | null; lunghezza: number | null; larghezza: number | null; altezza: number | null }
export interface VoceCompleta {
  id: number; tipo: string; voceId: number | null; codice: string | null; descrizione: string; um: string | null;
  prezzo: number; prezzoSub?: number | null; quantita: number; usaMisure: boolean; evidenziata: boolean; misure: MisuraCompleta[];
}
export interface SezioneCompleta { id: number; titolo: string; categoriaId: number | null; voci: VoceCompleta[] }
export interface InfissoCompleto { id: number; tipo: string | null; larghezza: number | null; altezza: number | null; quantita: number | null; note: string | null }

export interface PreventivoCompleto {
  preventivo: Partial<Preventivo> & { id: number; numero: string };
  cliente: Partial<Cliente> | null;
  sezioni: SezioneCompleta[];
  infissi: InfissoCompleto[];
  riepilogo: Partial<Riepilogo>;
}

/** Condizione SQL: il Commerciale vede solo i preventivi dei clienti e delle pratiche propri. */
export function ambitoPreventivi(req: Request): SQL | undefined {
  const u = req.utente!;
  if (u.ruolo !== "commerciale") return undefined;
  const p = schema.preventivi;
  return or(
    eq(p.creatoDa, u.id),
    inArray(p.praticaId, db.select({ id: schema.pratiche.id }).from(schema.pratiche).where(eq(schema.pratiche.commercialeId, u.id))),
    inArray(p.clienteId, db.select({ id: schema.pratiche.clienteId }).from(schema.pratiche).where(eq(schema.pratiche.commercialeId, u.id))),
    inArray(p.clienteId, db.select({ id: schema.clienti.id }).from(schema.clienti).where(eq(schema.clienti.creatoDa, u.id))),
  );
}

/** Legge la testa del preventivo controllando esistenza e visibilità. */
export async function preventivoVisibile(req: Request, id: number): Promise<Preventivo> {
  const amb = ambitoPreventivi(req);
  const cond = [eq(schema.preventivi.id, id), isNull(schema.preventivi.eliminatoIl)];
  if (amb) cond.push(amb);
  const [p] = await db.select().from(schema.preventivi).where(and(...cond));
  if (!p) {
    if (amb) {
      const [esiste] = await db.select({ id: schema.preventivi.id }).from(schema.preventivi).where(and(eq(schema.preventivi.id, id), isNull(schema.preventivi.eliminatoIl)));
      if (esiste) throw vietato();
    }
    throw nonTrovato("Preventivo");
  }
  return p;
}

/** Albero completo con tutti i dati (anche interni): da ripulire prima di inviarlo. */
export async function caricaCompleto(p: Preventivo): Promise<PreventivoCompleto> {
  const [cliente] = await db.select().from(schema.clienti).where(eq(schema.clienti.id, p.clienteId));
  const sezioni = await db.select().from(schema.preventivoSezioni)
    .where(and(eq(schema.preventivoSezioni.preventivoId, p.id), isNull(schema.preventivoSezioni.eliminatoIl)))
    .orderBy(asc(schema.preventivoSezioni.ordine), asc(schema.preventivoSezioni.id));
  const voci = await db.select().from(schema.preventivoVoci)
    .where(and(eq(schema.preventivoVoci.preventivoId, p.id), isNull(schema.preventivoVoci.eliminatoIl)))
    .orderBy(asc(schema.preventivoVoci.ordine), asc(schema.preventivoVoci.id));
  const misure = voci.length
    ? await db.select().from(schema.preventivoMisure)
      .where(and(inArray(schema.preventivoMisure.voceRigaId, voci.map((v) => v.id)), isNull(schema.preventivoMisure.eliminatoIl)))
      .orderBy(asc(schema.preventivoMisure.ordine), asc(schema.preventivoMisure.id))
    : [];
  const infissi = await db.select().from(schema.preventivoInfissi)
    .where(and(eq(schema.preventivoInfissi.preventivoId, p.id), isNull(schema.preventivoInfissi.eliminatoIl)))
    .orderBy(asc(schema.preventivoInfissi.ordine), asc(schema.preventivoInfissi.id));

  const albero: SezioneCompleta[] = sezioni.map((s) => ({
    id: s.id, titolo: s.titolo, categoriaId: s.categoriaId,
    voci: voci.filter((v) => v.sezioneId === s.id).map((v) => ({
      id: v.id, tipo: v.tipo, voceId: v.voceId, codice: v.codice, descrizione: v.descrizione, um: v.um,
      prezzo: v.prezzo, prezzoSub: v.prezzoSub, quantita: v.quantita, usaMisure: v.usaMisure, evidenziata: v.evidenziata,
      misure: misure.filter((m) => m.voceRigaId === v.id).map((m) => ({
        id: m.id, descrizione: m.descrizione, simili: m.simili, lunghezza: m.lunghezza, larghezza: m.larghezza, altezza: m.altezza,
      })),
    })),
  }));
  const tutte = albero.flatMap((s) => s.voci);
  return {
    preventivo: p,
    cliente: cliente ?? null,
    sezioni: albero,
    infissi: infissi.map((x) => ({ id: x.id, tipo: x.tipo, larghezza: x.larghezza, altezza: x.altezza, quantita: x.quantita, note: x.note })),
    riepilogo: riepilogoPreventivo(tutte, { maggiorazione: p.maggiorazione, sconto: p.sconto, iva: p.iva }),
  };
}

const CAMPI_INTERNI_TESTA = ["maggiorazione", "minimoInfissi", "noteInterne"] as const;

/**
 * Toglie i dati interni per chi non ha "prezziInterni" (prezzi già maggiorati, niente prezzi sub,
 * niente infissi, niente note interne) e i margini per chi non ha "margini".
 */
export function ripulisciPerRuolo(c: PreventivoCompleto, ruolo: string): PreventivoCompleto {
  const interni = puo(ruolo, "prezziInterni");
  const margini = puo(ruolo, "margini");
  if (interni && margini) return c;
  const riepilogo = { ...c.riepilogo };
  if (!margini) { delete riepilogo.margine; delete riepilogo.marginePerc; }
  if (interni) return { ...c, riepilogo };
  const magg = c.preventivo.maggiorazione ?? 0;
  const preventivo: any = { ...c.preventivo };
  for (const k of CAMPI_INTERNI_TESTA) delete preventivo[k];
  delete riepilogo.costoSubappalto;
  return {
    preventivo,
    cliente: c.cliente,
    sezioni: c.sezioni.map((s) => ({
      ...s,
      voci: s.voci.map(({ prezzoSub: _sub, ...v }) => ({ ...v, prezzo: prezzoCliente(v.prezzo, magg) })),
    })),
    infissi: [],
    riepilogo,
  };
}

/** Versione "per il cliente": prezzi già maggiorati e nessun dato interno (usata dal PDF). */
export function perIlCliente(c: PreventivoCompleto): PreventivoCompleto {
  return ripulisciPerRuolo(c, "commerciale");
}

/** Configurazione dei preventivi utile all'editor (niente dati riservati). */
export async function configEditor() {
  const cfg = await leggiConfigPreventivi();
  return {
    misureParziali: cfg.misureParziali,
    infissi: cfg.infissi,
    prezziSub: cfg.prezziSub,
    ivaPredefinita: cfg.ivaPredefinita,
    validita: cfg.validita,
    minimoInfissi: cfg.minimoInfissi,
    schemaRate: cfg.schemaRate,
  };
}

/** Riepilogo (totali) di molti preventivi in una sola lettura, per lavagna ed elenco. */
export async function totaliDi(prev: Preventivo[]): Promise<Record<number, Riepilogo>> {
  const out: Record<number, Riepilogo> = {};
  if (!prev.length) return out;
  const voci = await db.select({
    preventivoId: schema.preventivoVoci.preventivoId, tipo: schema.preventivoVoci.tipo,
    prezzo: schema.preventivoVoci.prezzo, prezzoSub: schema.preventivoVoci.prezzoSub, quantita: schema.preventivoVoci.quantita,
  }).from(schema.preventivoVoci)
    .innerJoin(schema.preventivoSezioni, eq(schema.preventivoSezioni.id, schema.preventivoVoci.sezioneId))
    .where(and(inArray(schema.preventivoVoci.preventivoId, prev.map((p) => p.id)), isNull(schema.preventivoVoci.eliminatoIl), isNull(schema.preventivoSezioni.eliminatoIl)));
  for (const p of prev) {
    out[p.id] = riepilogoPreventivo(voci.filter((v) => v.preventivoId === p.id), { maggiorazione: p.maggiorazione, sconto: p.sconto, iva: p.iva });
  }
  return out;
}
