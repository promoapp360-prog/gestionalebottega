// Lettura completa della scheda sopralluogo e catalogo delle lavorazioni (elenco modificabile o predefinito).
import { and, asc, eq, isNull } from "drizzle-orm";
import { db, schema } from "../../db";
import { LAVORAZIONI, type Lavorazione } from "../../../shared/costanti";
import { oggiRoma } from "../../../shared/calcoli";

/** Lavorazioni del sopralluogo: dall'elenco "lavorazioni" delle Impostazioni, altrimenti quelle predefinite. */
export async function catalogoLavorazioni(): Promise<Lavorazione[]> {
  const righe = await db.select().from(schema.elenchi)
    .where(and(eq(schema.elenchi.elenco, "lavorazioni"), isNull(schema.elenchi.eliminatoIl)))
    .orderBy(asc(schema.elenchi.ordine), asc(schema.elenchi.id));
  if (!righe.length) return LAVORAZIONI;
  return righe.map((r) => {
    const x = (r.extra ?? {}) as Record<string, any>;
    const pred = LAVORAZIONI.find((l) => l.codice === r.valore);
    return { codice: r.valore, etichetta: r.etichetta, gruppo: x.gruppo ?? pred?.gruppo ?? "Altre lavorazioni", um: x.um ?? pred?.um ?? "n.", da: x.da ?? pred?.da ?? undefined };
  });
}

export async function caricaSopralluogo(praticaId: number) {
  const [sop] = await db.select().from(schema.sopralluoghi)
    .where(and(eq(schema.sopralluoghi.praticaId, praticaId), isNull(schema.sopralluoghi.eliminatoIl)));
  if (!sop) {
    return {
      id: null as number | null, praticaId, tipoLavoro: "interna", data: oggiRoma() as string | null, note: null as string | null,
      confermato: false, confermatoIl: null as Date | null, modificatoIl: null as Date | null,
      stanze: [] as (typeof schema.sopralluogoStanze.$inferSelect)[],
      infissi: [] as (typeof schema.sopralluogoInfissi.$inferSelect)[],
      lavorazioni: [] as (typeof schema.sopralluogoLavorazioni.$inferSelect)[],
    };
  }
  const S = schema.sopralluogoStanze, I = schema.sopralluogoInfissi, L = schema.sopralluogoLavorazioni;
  const [stanze, infissi, lavorazioni] = await Promise.all([
    db.select().from(S).where(and(eq(S.sopralluogoId, sop.id), isNull(S.eliminatoIl))).orderBy(asc(S.ordine), asc(S.id)),
    db.select().from(I).where(and(eq(I.sopralluogoId, sop.id), isNull(I.eliminatoIl))).orderBy(asc(I.ordine), asc(I.id)),
    db.select().from(L).where(and(eq(L.sopralluogoId, sop.id), isNull(L.eliminatoIl))).orderBy(asc(L.id)),
  ]);
  return {
    id: sop.id as number | null, praticaId, tipoLavoro: sop.tipoLavoro, data: sop.data, note: sop.note,
    confermato: sop.confermato, confermatoIl: sop.confermatoIl, modificatoIl: sop.modificatoIl as Date | null,
    stanze, infissi, lavorazioni,
  };
}

/** Piani nell'ordine in cui compaiono la prima volta. */
export function raggruppaPerPiano<T extends { piano: string }>(stanze: T[]): [string, T[]][] {
  const m = new Map<string, T[]>();
  for (const s of stanze) {
    const k = s.piano || "Piano terra";
    if (!m.has(k)) m.set(k, []);
    m.get(k)!.push(s);
  }
  return [...m.entries()];
}
