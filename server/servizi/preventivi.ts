// Servizi dei preventivi usati da più moduli: numerazione e bozza creata dalla scheda sopralluogo.
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, schema } from "../db";
import { leggiConfigPreventivi } from "../routes/impostazioni";
import { formattaNumero, oggiRoma } from "../../shared/calcoli";
import { indirizzo, nomeCliente } from "../../shared/formati";
import { LAVORAZIONI } from "../../shared/costanti";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Prossimo numero libero (PRV-0001 o PRV-2026-0001), da chiamare dentro una transazione. */
export async function prossimoNumeroPreventivo(tx: Tx | typeof db = db): Promise<string> {
  const cfg = await leggiConfigPreventivi();
  await tx.execute(sql`select pg_advisory_xact_lock(424201)`);
  const anno = Number(oggiRoma().slice(0, 4));
  const prefisso = cfg.conAnno ? `${cfg.prefisso}${anno}-` : cfg.prefisso;
  const esc = prefisso.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const r = await tx.execute(sql`select max(substring(numero from ${"^" + esc + "(\\d+)$"})::int) as m from preventivi where numero ~ ${"^" + esc + "\\d+$"}`);
  const massimo = Number((r.rows[0] as any)?.m ?? 0);
  const n = Math.max(massimo + 1, cfg.partenza);
  return formattaNumero(n, { prefisso: cfg.prefisso, cifre: cfg.cifre, conAnno: cfg.conAnno }, anno);
}

/**
 * Crea la bozza del preventivo dalla scheda sopralluogo confermata:
 * per ogni lavorazione spuntata propone la voce di prezzario collegata (Impostazioni > Preventivi)
 * con la quantità rilevata. Se esiste già un preventivo della pratica, restituisce quello.
 */
export async function creaBozzaDaSopralluogo(praticaId: number, utenteId: number): Promise<number> {
  const [esistente] = await db.select({ id: schema.preventivi.id }).from(schema.preventivi)
    .where(and(eq(schema.preventivi.praticaId, praticaId), isNull(schema.preventivi.eliminatoIl))).limit(1);
  if (esistente) return esistente.id;

  const cfg = await leggiConfigPreventivi();
  const [pratica] = await db.select().from(schema.pratiche).where(eq(schema.pratiche.id, praticaId));
  if (!pratica) throw new Error("Pratica non trovata");
  const [cliente] = await db.select().from(schema.clienti).where(eq(schema.clienti.id, pratica.clienteId));
  const [sop] = await db.select().from(schema.sopralluoghi).where(eq(schema.sopralluoghi.praticaId, praticaId));
  const lavorazioni = sop
    ? await db.select().from(schema.sopralluogoLavorazioni).where(and(eq(schema.sopralluogoLavorazioni.sopralluogoId, sop.id), isNull(schema.sopralluogoLavorazioni.eliminatoIl)))
    : [];
  const infissi = sop
    ? await db.select().from(schema.sopralluogoInfissi).where(and(eq(schema.sopralluogoInfissi.sopralluogoId, sop.id), isNull(schema.sopralluogoInfissi.eliminatoIl))).orderBy(asc(schema.sopralluogoInfissi.ordine))
    : [];
  const elencoLav = await db.select().from(schema.elenchi).where(and(eq(schema.elenchi.elenco, "lavorazioni"), isNull(schema.elenchi.eliminatoIl)));
  const nomeLav = (codice: string) => elencoLav.find((e) => e.valore === codice)?.etichetta ?? LAVORAZIONI.find((l) => l.codice === codice)?.etichetta ?? codice;
  const umLav = (codice: string) => (elencoLav.find((e) => e.valore === codice)?.extra as any)?.um ?? LAVORAZIONI.find((l) => l.codice === codice)?.um ?? "n.";

  const idsVoci = lavorazioni.map((l) => cfg.mappaLavorazioni[l.codice]).filter((x): x is number => typeof x === "number");
  const voci = idsVoci.length
    ? await db.select().from(schema.prezzarioVoci).where(and(inArray(schema.prezzarioVoci.id, idsVoci), isNull(schema.prezzarioVoci.eliminatoIl)))
    : [];
  const categorie = await db.select().from(schema.prezzarioCategorie).orderBy(asc(schema.prezzarioCategorie.ordine));

  return db.transaction(async (tx) => {
    const numero = await prossimoNumeroPreventivo(tx); // prende anche il blocco: due conferme insieme non creano doppioni
    const [gia] = await tx.select({ id: schema.preventivi.id }).from(schema.preventivi)
      .where(and(eq(schema.preventivi.praticaId, praticaId), isNull(schema.preventivi.eliminatoIl))).limit(1);
    if (gia) return gia.id;
    const [p] = await tx.insert(schema.preventivi).values({
      numero,
      clienteId: pratica.clienteId,
      praticaId,
      indirizzoCantiere: indirizzo(cliente) || null,
      oggetto: pratica.titolo || pratica.descrizione?.slice(0, 200) || `Lavori per ${nomeCliente(cliente)}`,
      data: oggiRoma(),
      validitaGiorni: cfg.validita,
      rate: cfg.schemaRate,
      iva: cfg.ivaPredefinita,
      minimoInfissi: cfg.infissi ? cfg.minimoInfissi : null,
      stato: "da_fare",
      creatoDa: utenteId,
    }).returning();

    // raggruppa per categoria del prezzario, nell'ordine delle categorie
    const gruppi = new Map<string, { titolo: string; categoriaId: number | null; ordine: number; righe: any[] }>();
    for (const l of lavorazioni) {
      const v = voci.find((x) => x.id === cfg.mappaLavorazioni[l.codice]);
      const cat = v ? categorie.find((c) => c.id === v.categoriaId) : null;
      const chiave = cat ? `c${cat.id}` : "altro";
      if (!gruppi.has(chiave)) gruppi.set(chiave, { titolo: cat?.nome ?? "Altre lavorazioni", categoriaId: cat?.id ?? null, ordine: cat?.ordine ?? 9999, righe: [] });
      gruppi.get(chiave)!.righe.push(
        v
          ? { voceId: v.id, codice: v.codice, descrizione: v.descrizione, um: v.um, prezzo: v.prezzo, prezzoSub: v.prezzoSub, quantita: l.quantita ?? 0 }
          : { voceId: null, codice: null, descrizione: nomeLav(l.codice) + (l.note ? ` - ${l.note}` : ""), um: umLav(l.codice), prezzo: 0, prezzoSub: null, quantita: l.quantita ?? 0 },
      );
    }
    const ordinati = [...gruppi.values()].sort((a, b) => a.ordine - b.ordine);
    for (const [i, g] of ordinati.entries()) {
      const [s] = await tx.insert(schema.preventivoSezioni).values({ preventivoId: p.id, titolo: g.titolo, categoriaId: g.categoriaId, ordine: i, creatoDa: utenteId }).returning();
      if (g.righe.length) {
        await tx.insert(schema.preventivoVoci).values(g.righe.map((r, j) => ({ ...r, preventivoId: p.id, sezioneId: s.id, ordine: j, creatoDa: utenteId })));
      }
    }
    if (!ordinati.length) {
      await tx.insert(schema.preventivoSezioni).values({ preventivoId: p.id, titolo: "Lavorazioni", ordine: 0, creatoDa: utenteId });
    }
    if (infissi.length) {
      await tx.insert(schema.preventivoInfissi).values(infissi.map((x, i) => ({
        preventivoId: p.id, tipo: x.tipo, larghezza: x.larghezza, altezza: x.altezza, quantita: x.quantita, note: x.note, ordine: i, creatoDa: utenteId,
      })));
    }
    return p.id;
  });
}
