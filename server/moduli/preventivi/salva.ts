// Scritture del preventivo: salvataggio dell'intero albero in transazione, nuovo preventivo vuoto,
// duplicazione, salvataggio definitivo (copia bloccata in preventivo_versioni).
import { and, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../../db";
import { ErroreHttp, richiestaErrata } from "../../util";
import { leggiConfigPreventivi } from "../../routes/impostazioni";
import { prossimoNumeroPreventivo } from "../../servizi/preventivi";
import { oggiRoma, quantitaDaMisure, num } from "../../../shared/calcoli";
import { indirizzo } from "../../../shared/formati";
import { caricaCompleto, type Preventivo } from "./dati";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

// ---------- validazione ----------
const numero = z.preprocess((v) => (v === "" || v === undefined ? null : typeof v === "string" ? num(v) : v), z.number().finite().nullable());
const numeroZero = z.preprocess((v) => (v === "" || v === undefined || v === null ? 0 : typeof v === "string" ? num(v) ?? 0 : v), z.number().finite());
const testo = (max = 5000) => z.preprocess((v) => (v === undefined || v === "" ? null : v), z.string().max(max).nullable());
const idOpz = z.preprocess((v) => (typeof v === "number" && v > 0 ? v : null), z.number().int().nullable());

const schemaMisura = z.object({ descrizione: testo(500), simili: numero, lunghezza: numero, larghezza: numero, altezza: numero });
const schemaVoce = z.object({
  id: idOpz,
  tipo: z.enum(["voce", "testo"]).default("voce"),
  voceId: idOpz,
  codice: testo(100),
  descrizione: z.string().max(10000).default(""),
  um: testo(30),
  prezzo: numeroZero,
  prezzoSub: numero,
  quantita: numeroZero,
  usaMisure: z.boolean().default(false),
  evidenziata: z.boolean().default(false),
  misure: z.array(schemaMisura).max(500).default([]),
});
const schemaSezione = z.object({
  id: idOpz,
  titolo: z.string().max(500).default(""),
  categoriaId: idOpz,
  voci: z.array(schemaVoce).max(2000).default([]),
});
const schemaInfisso = z.object({ id: idOpz, tipo: testo(200), larghezza: numero, altezza: numero, quantita: numero, note: testo(1000) });
const schemaRata = z.object({ descrizione: z.string().max(300), percentuale: numeroZero });

export const schemaTesta = z.object({
  clienteId: z.number().int().positive("Scegli il cliente"),
  indirizzoCantiere: testo(500),
  oggetto: testo(1000),
  data: z.preprocess((v) => (v === "" || v === undefined ? null : v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data non valida").nullable()),
  validitaGiorni: z.preprocess((v) => (v === "" || v === undefined || v === null ? null : Number(v)), z.number().int().min(0).max(3650).nullable()),
  tempiEsecuzione: testo(1000),
  rate: z.array(schemaRata).max(30).default([]),
  condizioniPagamento: testo(5000),
  noteCliente: testo(10000),
  noteInterne: testo(10000),
  maggiorazione: numeroZero.refine((v) => v >= 0 && v <= 1000, "Maggiorazione non valida"),
  sconto: numeroZero.refine((v) => v >= 0 && v <= 100, "Sconto non valido"),
  iva: numeroZero.refine((v) => v >= 0 && v <= 100, "IVA non valida"),
  minimoInfissi: numero,
});

export const schemaCompleto = z.object({
  modificatoIl: z.string().optional(),
  testa: schemaTesta,
  sezioni: z.array(schemaSezione).max(300),
  infissi: z.array(schemaInfisso).max(500).default([]),
});
export type DatiCompleti = z.infer<typeof schemaCompleto>;

// ---------- salvataggio dell'albero ----------
/** Salva testa, sezioni, voci, misure e infissi. Se il preventivo era definitivo apre la revisione successiva. */
export async function salvaCompleto(p: Preventivo, d: DatiCompleti, utenteId: number): Promise<{ nuovaRevisione: boolean }> {
  if (d.modificatoIl && new Date(d.modificatoIl).getTime() !== p.modificatoIl.getTime()) {
    throw new ErroreHttp(409, "Il preventivo è stato modificato da un'altra persona nel frattempo: ricarica la pagina per vedere la versione aggiornata.");
  }
  const cfg = await leggiConfigPreventivi();
  const [cliente] = await db.select({ id: schema.clienti.id }).from(schema.clienti).where(and(eq(schema.clienti.id, d.testa.clienteId), isNull(schema.clienti.eliminatoIl)));
  if (!cliente) throw richiestaErrata("Il cliente scelto non esiste più.");
  const nuovaRevisione = p.definitivo;
  const adesso = new Date();

  await db.transaction(async (tx) => {
    await tx.update(schema.preventivi).set({
      ...d.testa,
      modificatoIl: adesso,
      ...(nuovaRevisione ? { revisione: p.revisione + 1, definitivo: false, definitivoIl: null } : {}),
    }).where(eq(schema.preventivi.id, p.id));

    // sezioni
    const sezEsist = await tx.select({ id: schema.preventivoSezioni.id }).from(schema.preventivoSezioni)
      .where(and(eq(schema.preventivoSezioni.preventivoId, p.id), isNull(schema.preventivoSezioni.eliminatoIl)));
    const vociEsist = await tx.select({ id: schema.preventivoVoci.id }).from(schema.preventivoVoci)
      .where(and(eq(schema.preventivoVoci.preventivoId, p.id), isNull(schema.preventivoVoci.eliminatoIl)));
    const idsSez = new Set(sezEsist.map((s) => s.id));
    const idsVoci = new Set(vociEsist.map((v) => v.id));
    const sezUsate = new Set<number>();
    const vociUsate = new Set<number>();

    for (const [i, s] of d.sezioni.entries()) {
      const valori = { titolo: s.titolo.trim() || `Sezione ${i + 1}`, categoriaId: s.categoriaId, ordine: i, modificatoIl: adesso };
      let sezId: number;
      if (s.id && idsSez.has(s.id) && !sezUsate.has(s.id)) {
        sezId = s.id;
        await tx.update(schema.preventivoSezioni).set(valori).where(eq(schema.preventivoSezioni.id, sezId));
      } else {
        [{ id: sezId }] = await tx.insert(schema.preventivoSezioni).values({ ...valori, preventivoId: p.id, creatoDa: utenteId }).returning({ id: schema.preventivoSezioni.id });
      }
      sezUsate.add(sezId);

      for (const [j, v] of s.voci.entries()) {
        const testoSolo = v.tipo === "testo";
        const usaMisure = !testoSolo && v.usaMisure;
        const quantita = testoSolo ? 0 : usaMisure && cfg.misureParziali ? quantitaDaMisure(v.misure) : v.quantita;
        const valoriVoce = {
          sezioneId: sezId, tipo: v.tipo, voceId: v.voceId, codice: v.codice, descrizione: v.descrizione,
          um: testoSolo ? null : v.um, prezzo: testoSolo ? 0 : v.prezzo, prezzoSub: testoSolo ? null : v.prezzoSub,
          quantita, usaMisure, evidenziata: v.evidenziata, ordine: j, modificatoIl: adesso,
        };
        let voceId: number;
        if (v.id && idsVoci.has(v.id) && !vociUsate.has(v.id)) {
          voceId = v.id;
          await tx.update(schema.preventivoVoci).set(valoriVoce).where(eq(schema.preventivoVoci.id, voceId));
        } else {
          [{ id: voceId }] = await tx.insert(schema.preventivoVoci).values({ ...valoriVoce, preventivoId: p.id, creatoDa: utenteId }).returning({ id: schema.preventivoVoci.id });
        }
        vociUsate.add(voceId);
        // le misure sono un dettaglio della voce: si riscrivono ogni volta
        await tx.delete(schema.preventivoMisure).where(eq(schema.preventivoMisure.voceRigaId, voceId));
        if (usaMisure && v.misure.length) {
          await tx.insert(schema.preventivoMisure).values(v.misure.map((m, k) => ({ ...m, voceRigaId: voceId, ordine: k, creatoDa: utenteId })));
        }
      }
    }
    const vociTolte = [...idsVoci].filter((id) => !vociUsate.has(id));
    if (vociTolte.length) await tx.update(schema.preventivoVoci).set({ eliminatoIl: adesso }).where(inArray(schema.preventivoVoci.id, vociTolte));
    const sezTolte = [...idsSez].filter((id) => !sezUsate.has(id));
    if (sezTolte.length) await tx.update(schema.preventivoSezioni).set({ eliminatoIl: adesso }).where(inArray(schema.preventivoSezioni.id, sezTolte));

    // infissi
    const infEsist = await tx.select({ id: schema.preventivoInfissi.id }).from(schema.preventivoInfissi)
      .where(and(eq(schema.preventivoInfissi.preventivoId, p.id), isNull(schema.preventivoInfissi.eliminatoIl)));
    const idsInf = new Set(infEsist.map((x) => x.id));
    const infUsati = new Set<number>();
    for (const [k, x] of d.infissi.entries()) {
      const { id, ...resto } = x;
      const valori = { ...resto, ordine: k, modificatoIl: adesso };
      if (id && idsInf.has(id) && !infUsati.has(id)) {
        await tx.update(schema.preventivoInfissi).set(valori).where(eq(schema.preventivoInfissi.id, id));
        infUsati.add(id);
      } else {
        await tx.insert(schema.preventivoInfissi).values({ ...valori, preventivoId: p.id, creatoDa: utenteId });
      }
    }
    const infTolti = [...idsInf].filter((id) => !infUsati.has(id));
    if (infTolti.length) await tx.update(schema.preventivoInfissi).set({ eliminatoIl: adesso }).where(inArray(schema.preventivoInfissi.id, infTolti));
  });
  return { nuovaRevisione };
}

// ---------- nuovo preventivo vuoto ----------
export async function creaVuoto(clienteId: number, oggetto: string | null, utenteId: number): Promise<number> {
  const cfg = await leggiConfigPreventivi();
  const [cliente] = await db.select().from(schema.clienti).where(and(eq(schema.clienti.id, clienteId), isNull(schema.clienti.eliminatoIl)));
  if (!cliente) throw richiestaErrata("Scegli un cliente esistente.");
  return db.transaction(async (tx) => {
    const numero = await prossimoNumeroPreventivo(tx);
    const [p] = await tx.insert(schema.preventivi).values({
      numero, clienteId, indirizzoCantiere: indirizzo(cliente) || null, oggetto: oggetto || null, data: oggiRoma(),
      validitaGiorni: cfg.validita, rate: cfg.schemaRate, iva: cfg.ivaPredefinita,
      minimoInfissi: cfg.infissi ? cfg.minimoInfissi : null, stato: "da_fare", creatoDa: utenteId,
    }).returning({ id: schema.preventivi.id });
    await tx.insert(schema.preventivoSezioni).values({ preventivoId: p.id, titolo: "Lavorazioni", ordine: 0, creatoDa: utenteId });
    return p.id;
  });
}

// ---------- duplicazione ----------
async function copiaAlbero(tx: Tx, origine: Preventivo, nuovoId: number, utenteId: number) {
  const c = await caricaCompleto(origine);
  for (const [i, s] of c.sezioni.entries()) {
    const [ns] = await tx.insert(schema.preventivoSezioni).values({ preventivoId: nuovoId, titolo: s.titolo, categoriaId: s.categoriaId, ordine: i, creatoDa: utenteId }).returning({ id: schema.preventivoSezioni.id });
    for (const [j, v] of s.voci.entries()) {
      const [nv] = await tx.insert(schema.preventivoVoci).values({
        preventivoId: nuovoId, sezioneId: ns.id, tipo: v.tipo, voceId: v.voceId, codice: v.codice, descrizione: v.descrizione, um: v.um,
        prezzo: v.prezzo, prezzoSub: v.prezzoSub ?? null, quantita: v.quantita, usaMisure: v.usaMisure, evidenziata: v.evidenziata, ordine: j, creatoDa: utenteId,
      }).returning({ id: schema.preventivoVoci.id });
      if (v.misure.length) {
        await tx.insert(schema.preventivoMisure).values(v.misure.map((m, k) => ({
          voceRigaId: nv.id, descrizione: m.descrizione, simili: m.simili, lunghezza: m.lunghezza, larghezza: m.larghezza, altezza: m.altezza, ordine: k, creatoDa: utenteId,
        })));
      }
    }
  }
  if (c.infissi.length) {
    await tx.insert(schema.preventivoInfissi).values(c.infissi.map((x, k) => ({
      preventivoId: nuovoId, tipo: x.tipo, larghezza: x.larghezza, altezza: x.altezza, quantita: x.quantita, note: x.note, ordine: k, creatoDa: utenteId,
    })));
  }
}

export async function duplica(origine: Preventivo, utenteId: number): Promise<{ id: number; numero: string }> {
  return db.transaction(async (tx) => {
    const numero = await prossimoNumeroPreventivo(tx);
    const [p] = await tx.insert(schema.preventivi).values({
      numero, clienteId: origine.clienteId, praticaId: origine.praticaId, indirizzoCantiere: origine.indirizzoCantiere,
      oggetto: origine.oggetto, data: oggiRoma(), validitaGiorni: origine.validitaGiorni, tempiEsecuzione: origine.tempiEsecuzione,
      rate: origine.rate, condizioniPagamento: origine.condizioniPagamento, noteCliente: origine.noteCliente, noteInterne: origine.noteInterne,
      stato: "da_fare", maggiorazione: origine.maggiorazione, sconto: origine.sconto, iva: origine.iva, minimoInfissi: origine.minimoInfissi,
      creatoDa: utenteId,
    }).returning({ id: schema.preventivi.id, numero: schema.preventivi.numero });
    await copiaAlbero(tx, origine, p.id, utenteId);
    return p;
  });
}

// ---------- definitivo ----------
/** Blocca la revisione corrente salvandone una copia completa (con i prezzi) in preventivo_versioni. */
export async function rendiDefinitivo(p: Preventivo, utenteId: number) {
  if (p.definitivo) throw richiestaErrata(`La revisione ${p.revisione} è già definitiva. Una nuova modifica creerà la revisione ${p.revisione + 1}.`);
  const completo = await caricaCompleto(p);
  const adesso = new Date();
  await db.transaction(async (tx) => {
    await tx.insert(schema.preventivoVersioni).values({
      preventivoId: p.id, revisione: p.revisione, creatoDa: utenteId,
      dati: { ...completo, preventivo: { ...completo.preventivo, definitivo: true, definitivoIl: adesso } },
    });
    await tx.update(schema.preventivi).set({ definitivo: true, definitivoIl: adesso, modificatoIl: adesso }).where(eq(schema.preventivi.id, p.id));
  });
}
