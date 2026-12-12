// Dati iniziali. Si può rieseguire: non duplica nulla.
//   npm run seed
import { and, eq, isNull, sql } from "drizzle-orm";
import bcrypt from "bcrypt";
import { db, pool, schema } from "../server/db";
import * as K from "../shared/costanti";
import { CONFIG_PREVENTIVI } from "../shared/config";

const AZIENDA = {
  ragioneSociale: "La Bottega degli Artigiani",
  piva: "11585440966",
};

// 3 voci dimostrative per categoria (prezzi d'esempio, da sostituire con i propri)
const ESEMPI: Record<string, [string, string, number, string?][]> = {
  "Approntamenti": [["Allestimento del cantiere e protezioni", "a corpo", 300], ["Protezione pavimenti e arredi esistenti", "mq", 3], ["Pulizia finale del cantiere", "a corpo", 250]],
  "Demolizioni e rimozioni": [["Demolizione tramezzi in laterizio", "mq", 25, "pareti_demolizione"], ["Rimozione pavimento esistente", "mq", 15], ["Demolizione completa bagno", "a corpo", 900, "bagno_demolizione"]],
  "Pavimenti": [["Massetto sabbia e cemento", "mq", 22, "massetto"], ["Posa pavimento in piastrelle", "mq", 35, "piastrelle"], ["Fornitura e posa battiscopa", "ml", 12, "battiscopa"]],
  "Pareti e tinteggiature": [["Tinteggiatura pareti e soffitti due mani", "mq", 9, "tinteggiature"], ["Rasatura pareti", "mq", 12, "rasatura"], ["Intonaco civile", "mq", 22, "intonaco"]],
  "Rifiniture bagno": [["Rivestimento bagno in piastrelle", "mq", 40, "rivestimenti_bagno"], ["Montaggio sanitari", "n.", 90, "sanitari"], ["Rivestimento cucina", "mq", 38, "rivestimenti_cucina"]],
  "Impianto elettrico": [["Quadro elettrico appartamento", "a corpo", 650, "elettrico_quadro"], ["Punto luce completo", "a punto", 55, "elettrico_punti_luce"], ["Linea dedicata piano a induzione", "a corpo", 250, "elettrico_induzione"]],
  "Impianto idraulico": [["Punto acqua calda e fredda", "a punto", 120, "punti_acqua"], ["Sostituzione calorifero", "n.", 180, "caloriferi"], ["Installazione caldaia a condensazione", "a corpo", 900, "caldaia"]],
  "Gas": [["Rifacimento linea gas cucina", "a corpo", 450, "gas"], ["Prova di tenuta impianto gas", "a corpo", 150], ["Spostamento punto gas", "a punto", 180]],
  "Condizionamento": [["Installazione split", "n.", 450, "condizionamento"], ["Predisposizione linea climatizzatore", "n.", 220], ["Carica gas climatizzatore", "n.", 90]],
  "Fotovoltaico": [["Impianto fotovoltaico 3 kW", "a corpo", 5500], ["Sistema di accumulo", "a corpo", 4000], ["Pratica di connessione", "a corpo", 350]],
  "Montaggi e pose": [["Posa porta interna", "n.", 150, "porte_interne"], ["Posa porta blindata", "n.", 350, "porta_blindata"], ["Posa infisso con zanzariera", "n.", 180, "infissi"]],
  "Materiali": [["Fornitura piastrelle (fascia media)", "mq", 25], ["Fornitura sanitari sospesi", "n.", 350], ["Fornitura porta interna laccata", "n.", 280]],
  "Trasporti": [["Trasporto e smaltimento macerie", "mc", 60], ["Noleggio cassone", "n.", 250], ["Trasporto materiali in cantiere", "a corpo", 120]],
  "Ponteggi": [["Montaggio e smontaggio ponteggio", "mq", 12], ["Noleggio ponteggio", "mese", 3], ["Trabattello", "mese", 150]],
  "Isolamento a cappotto": [["Cappotto termico EPS 10 cm", "mq", 75], ["Rasatura e finitura cappotto", "mq", 18], ["Profili e paraspigoli", "ml", 6]],
  "Direzione lavori e pratiche": [["Pratica CILA", "a corpo", 900], ["Direzione lavori", "a corpo", 1200], ["Piano di sicurezza", "a corpo", 600]],
  "Balconi": [["Ripristino frontalini balcone", "ml", 80], ["Impermeabilizzazione balcone", "mq", 45], ["Sostituzione ringhiera", "ml", 180]],
  "Gronde": [["Sostituzione gronda in rame", "ml", 65], ["Pluviale in lamiera", "ml", 35], ["Pulizia gronde", "a corpo", 200]],
  "Tetto": [["Rifacimento manto di copertura", "mq", 85, "tetto"], ["Impermeabilizzazione guaina", "mq", 30], ["Sostituzione tegole rotte", "mq", 40]],
  "Vespaio": [["Vespaio aerato con igloo", "mq", 55, "vespaio"], ["Scavo per vespaio", "mc", 40, "scavo"], ["Getto soletta su vespaio", "mq", 35]],
};

async function main() {
  // ---------- titolare ----------
  const [titolare] = await db.select().from(schema.utenti).where(and(eq(schema.utenti.ruolo, "titolare"), isNull(schema.utenti.eliminatoIl))).limit(1);
  if (!titolare) {
    const pw = process.env.ADMIN_PASSWORD || "promoapp";
    if (pw.length < 5) throw new Error("ADMIN_PASSWORD deve avere almeno 5 caratteri.");
    await db.insert(schema.utenti).values({ nome: "Titolare", ruolo: "titolare", passwordHash: await bcrypt.hash(pw, 10) });
    console.log("✓ Creato il Titolare (password iniziale da ADMIN_PASSWORD o 'promoapp').");
  } else console.log("• Titolare già presente.");

  // ---------- dati aziendali ----------
  const [az] = await db.select().from(schema.impostazioniAzienda).limit(1);
  if (!az) {
    await db.insert(schema.impostazioniAzienda).values({ ...AZIENDA, preventivi: CONFIG_PREVENTIVI as any });
    console.log("✓ Dati aziendali inseriti.");
  } else {
    const set: any = {};
    if (!az.ragioneSociale) set.ragioneSociale = AZIENDA.ragioneSociale;
    if (!az.piva) set.piva = AZIENDA.piva;
    if (Object.keys(set).length) await db.update(schema.impostazioniAzienda).set(set).where(eq(schema.impostazioniAzienda.id, az.id));
    console.log("• Dati aziendali già presenti.");
  }

  // ---------- elenchi modificabili ----------
  const elenchi: Record<string, { valore: string; etichetta: string; extra?: any }[]> = {
    stanze: K.STANZE_PREDEFINITE.map((s) => ({ valore: s, etichetta: s })),
    lavorazioni: K.LAVORAZIONI.map((l) => ({ valore: l.codice, etichetta: l.etichetta, extra: { gruppo: l.gruppo, um: l.um, da: l.da ?? null } })),
    checklist_cantiere: K.CHECKLIST_CANTIERE.map((s) => ({ valore: s, etichetta: s })),
    categorie_fornitori: K.CATEGORIE_FORNITORI.map((s) => ({ valore: s, etichetta: s })),
    categorie_costo: ["Affitto", "Utenze", "Assicurazioni", "Mezzi", "Software", "Consulenze", "Personale ufficio", "Altro"].map((s) => ({ valore: s, etichetta: s })),
    categorie_movimenti: K.CATEGORIE_MOVIMENTI.map((s) => ({ valore: s, etichetta: s })),
    documenti_azienda: K.DOCUMENTI_AZIENDA.map((s) => ({ valore: s, etichetta: s })),
  };
  for (const [elenco, voci] of Object.entries(elenchi)) {
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.elenchi).where(eq(schema.elenchi.elenco, elenco));
    if (n > 0) continue;
    await db.insert(schema.elenchi).values(voci.map((v, i) => ({ elenco, valore: v.valore, etichetta: v.etichetta, extra: v.extra ?? null, ordine: i })));
    console.log(`✓ Elenco "${elenco}" (${voci.length} voci).`);
  }

  // ---------- documenti aziendali (riquadri) ----------
  const [{ nd }] = await db.select({ nd: sql<number>`count(*)::int` }).from(schema.documentiAzienda);
  if (nd === 0) {
    await db.insert(schema.documentiAzienda).values(K.DOCUMENTI_AZIENDA.map((nome, i) => ({ nome, ordine: i })));
    console.log("✓ Riquadri dei documenti aziendali.");
  }

  // ---------- prezzario ----------
  const [{ nc }] = await db.select({ nc: sql<number>`count(*)::int` }).from(schema.prezzarioCategorie);
  if (nc === 0) {
    const mappa: Record<string, number> = {};
    for (const [i, nome] of K.CATEGORIE_PREZZARIO.entries()) {
      const [cat] = await db.insert(schema.prezzarioCategorie).values({ nome, ordine: i }).returning();
      const voci = ESEMPI[nome] ?? [];
      for (const [j, [descrizione, um, prezzo, lav]] of voci.entries()) {
        const [v] = await db.insert(schema.prezzarioVoci).values({
          categoriaId: cat.id, codice: `${String(i + 1).padStart(2, "0")}.${String(j + 1).padStart(2, "0")}`,
          descrizione: `[ESEMPIO] ${descrizione}`, um, prezzo, prezzoSub: Math.round(prezzo * 0.7 * 100) / 100, ricarico: 42.86, ordine: j, esempio: true,
        }).returning();
        if (lav) mappa[lav] = v.id;
      }
    }
    const [a] = await db.select().from(schema.impostazioniAzienda).limit(1);
    const prev = { ...CONFIG_PREVENTIVI, ...((a.preventivi as any) ?? {}), mappaLavorazioni: mappa };
    await db.update(schema.impostazioniAzienda).set({ preventivi: prev }).where(eq(schema.impostazioniAzienda.id, a.id));
    console.log("✓ Prezzario: categorie e voci d'esempio (eliminabili da Impostazioni > Dati di esempio).");
  } else console.log("• Prezzario già presente.");

  console.log("Seed completato.");
}

main()
  .catch((e) => {
    console.error("Seed non riuscito:", e.message ?? e);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
