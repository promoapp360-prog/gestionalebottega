// Contatti: regole di visibilità, storico, assegnazione automatica e salvataggio di ciò che arriva da Meta.
import type { Request } from "express";
import { and, asc, eq, isNull, or, type SQL } from "drizzle-orm";
import { db, schema } from "../../db";
import { nonTrovato } from "../../util";
import { puo } from "../../../shared/permessi";
import { configContatti, type ConfigContatti } from "../../../shared/config";
import { aziendaCompleta } from "../../routes/impostazioni";
import { inviaEmail } from "../../email";
import type { LeadMeta } from "../../integrazioni/meta";

export const T = schema.contatti;
export const A = schema.contattoAttivita;
export type Contatto = typeof T.$inferSelect;

export const nomeContatto = (c: { nome?: string | null; cognome?: string | null; telefono?: string | null; email?: string | null; id?: number }) =>
  [c.nome, c.cognome].filter(Boolean).join(" ") || c.telefono || c.email || `Contatto ${c.id ?? ""}`.trim();

/** Il Commerciale vede i contatti assegnati a lui, quelli creati da lui e quelli non ancora assegnati. */
export function condizioneContatti(req: Request): SQL | undefined {
  if (puo(req.utente!.ruolo, "contattiTutti")) return undefined;
  const u = req.utente!.id;
  return or(eq(T.assegnatoA, u), isNull(T.assegnatoA), eq(T.creatoDa, u));
}

export async function contattoVisibile(req: Request, id: number): Promise<Contatto> {
  const [c] = await db.select().from(T).where(and(eq(T.id, id), isNull(T.eliminatoIl), condizioneContatti(req)));
  if (!c) throw nonTrovato("Contatto");
  return c;
}

export async function annota(contattoId: number, tipo: string, testo: string, req?: Request | null) {
  await db.insert(A).values({ contattoId, tipo, testo: testo.slice(0, 5000), autore: req?.utente?.nome ?? null, creatoDa: req?.utente?.id ?? null });
}

// ---------- impostazioni ----------
interface Salvate extends Partial<ConfigContatti> { ultimoAssegnatoId?: number | null; ultimoAvvisoMeta?: string | null }

export async function leggiImpostazioni() {
  const a = await aziendaCompleta();
  const s = (a.contatti ?? {}) as Salvate;
  return { aziendaId: a.id, emailAvvisi: a.emailAvvisi, config: configContatti(s), ultimoAssegnatoId: s.ultimoAssegnatoId ?? null, ultimoAvvisoMeta: s.ultimoAvvisoMeta ?? null };
}

export async function salvaImpostazioni(modifiche: Salvate) {
  const a = await aziendaCompleta();
  await db.update(schema.impostazioniAzienda).set({ contatti: { ...((a.contatti ?? {}) as Salvate), ...modifiche } }).where(eq(schema.impostazioniAzienda.id, a.id));
}

/** A chi va un contatto arrivato da solo, secondo le impostazioni. */
async function prossimoAssegnatario(): Promise<number | null> {
  const { config, ultimoAssegnatoId } = await leggiImpostazioni();
  const U = schema.utenti;
  if (config.assegnazione === "fisso" && config.utenteId) {
    const [u] = await db.select({ id: U.id }).from(U).where(and(eq(U.id, config.utenteId), eq(U.attivo, true), isNull(U.eliminatoIl)));
    return u?.id ?? null;
  }
  if (config.assegnazione === "rotazione") {
    const comm = await db.select({ id: U.id }).from(U).where(and(eq(U.ruolo, "commerciale"), eq(U.attivo, true), isNull(U.eliminatoIl))).orderBy(asc(U.id));
    if (!comm.length) return null;
    const scelto = comm.find((c) => c.id > (ultimoAssegnatoId ?? 0)) ?? comm[0];
    await salvaImpostazioni({ ultimoAssegnatoId: scelto.id });
    return scelto.id;
  }
  return null;
}

// ---------- arrivo da Meta ----------
function campiMeta(l: LeadMeta) {
  return {
    nome: l.nome, cognome: l.cognome, telefono: l.telefono, email: l.email, citta: l.citta, richiesta: l.richiesta,
    metaModulo: l.modulo, metaCampagna: l.campagna, metaGruppo: l.gruppo, metaAnnuncio: l.annuncio, metaPiattaforma: l.piattaforma,
    metaRisposte: l.risposte, metaDaLeggere: false,
  };
}

/**
 * Salva un contatto arrivato da Meta. `lead` è null quando è arrivato l'avviso ma non è stato possibile
 * leggere i dati (token mancante o scaduto): il contatto resta segnato "da leggere" e si completa dopo.
 * Restituisce null se quel modulo era già stato registrato.
 */
export async function salvaDaMeta(leadId: string, lead: LeadMeta | null, ricevutoIl: Date | null): Promise<Contatto | null> {
  const [esistente] = await db.select().from(T).where(eq(T.metaLeadId, leadId));
  if (esistente) {
    // avviso ripetuto: se prima mancavano i dati e ora ci sono, li completa
    if (lead && esistente.metaDaLeggere) await db.update(T).set({ ...campiMeta(lead), modificatoIl: new Date() }).where(eq(T.id, esistente.id));
    return null;
  }
  const assegnatoA = await prossimoAssegnatario();
  const [c] = await db.insert(T).values({
    ...(lead ? campiMeta(lead) : { metaDaLeggere: true }),
    metaLeadId: leadId, fonte: "meta", stato: "nuovo", assegnatoA,
    ricevutoIl: lead?.creatoIl ?? ricevutoIl ?? new Date(),
  }).onConflictDoNothing({ target: T.metaLeadId }).returning();
  if (!c) return null;
  const da = [lead?.piattaforma ?? "Facebook / Instagram", lead?.modulo && `modulo "${lead.modulo}"`, lead?.campagna && `campagna "${lead.campagna}"`].filter(Boolean).join(", ");
  await annota(c.id, "sistema", lead ? `Arrivato da ${da}.` : "Arrivato da Meta: dati ancora da leggere.");
  return c;
}

/** Completa un contatto "da leggere" con i dati scaricati da Meta. */
export async function completaDaMeta(id: number, lead: LeadMeta) {
  const [c] = await db.update(T).set({ ...campiMeta(lead), modificatoIl: new Date() }).where(eq(T.id, id)).returning();
  return c;
}

/** Email di avviso per un nuovo contatto. Non blocca mai l'arrivo: se l'email non parte, pazienza. */
export async function avvisaPerEmail(c: Contatto, base: string) {
  try {
    const { config, emailAvvisi } = await leggiImpostazioni();
    if (!config.avvisoEmail || !emailAvvisi) return;
    const righe = [
      `È arrivato un nuovo contatto: ${nomeContatto(c)}`,
      c.telefono && `Telefono: ${c.telefono}`,
      c.email && `Email: ${c.email}`,
      c.citta && `Città: ${c.citta}`,
      c.metaCampagna && `Campagna: ${c.metaCampagna}`,
      c.richiesta && `\n${c.richiesta}`,
      `\nApri la scheda: ${base}/contatti/${c.id}`,
    ].filter(Boolean);
    await Promise.race([
      inviaEmail({ a: emailAvvisi, oggetto: `Nuovo contatto: ${nomeContatto(c)}`, testo: righe.join("\n") }),
      new Promise((_, no) => setTimeout(() => no(new Error("tempo scaduto")), 8000)),
    ]);
  } catch (e: any) {
    console.error("Email di avviso del contatto non inviata:", e?.message ?? e);
  }
}
