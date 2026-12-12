// Mezzi e attrezzature: elenco con foto, scadenze e filtri rapidi; importazione attrezzature da Excel/CSV.
import type { Express } from "express";
import { and, asc, eq, ilike, inArray, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../../db";
import { richiedi } from "../../auth";
import { ah, registra, richiestaErrata } from "../../util";
import { aggiungiGiorni, oggiRoma, statoScadenza, num } from "../../../shared/calcoli";
import { STATI_ATTREZZATURA, PROPRIETA_ATTREZZATURA, POSIZIONE_ATTREZZATURA, type Opzione } from "../../../shared/costanti";
import { nomiCollegati } from "./comuni";

type Tipo = "mezzi" | "attrezzature";
const TAB = { mezzi: schema.mezzi, attrezzature: schema.attrezzature } as const;
const CERCA: Record<Tipo, string[]> = {
  mezzi: ["nome", "targa", "marca", "modello", "autista", "tipo", "telaio"],
  attrezzature: ["nome", "codice", "gruppo", "marca", "modello", "matricola", "affidataA"],
};

/** Condizioni dei filtri rapidi. */
function condFiltro(tipo: Tipo, filtro: string, entro60: string): SQL | undefined {
  const t: any = TAB[tipo];
  const conScadenze = sql`${t.id} in (select id_entita from scadenze where tipo_entita = ${tipo} and eliminato_il is null and completata = false and data <= ${entro60})`;
  if (filtro === "scadenze") return conScadenze;
  if (tipo === "mezzi") {
    if (filtro === "officina") return eq(t.stato, "officina");
    if (filtro === "leasing") return eq(t.proprieta, "leasing");
    if (filtro === "fuori_sede") return and(sql`${t.posizione} is not null`, ne(t.posizione, "sede"));
  } else {
    if (filtro === "riparazione") return inArray(t.stato, ["riparazione", "rotta"]);
    if (filtro === "noleggio") return eq(t.proprieta, "noleggio");
    if (filtro === "fuori_magazzino") return and(sql`${t.posizione} is not null`, ne(t.posizione, "magazzino"));
  }
  return undefined;
}
const FILTRI: Record<Tipo, string[]> = { mezzi: ["scadenze", "officina", "leasing", "fuori_sede"], attrezzature: ["scadenze", "riparazione", "noleggio", "fuori_magazzino"] };

/** Valore di un elenco scritto a parole ("In riparazione" → "riparazione"). */
function daEtichetta(opzioni: Opzione[], v: unknown): string | null {
  if (v === null || v === undefined || v === "") return null;
  const n = String(v).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z]/g, "");
  const o = opzioni.find((x) => x.valore.replace(/_/g, "") === n || x.etichetta.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z]/g, "") === n);
  return o?.valore ?? null;
}

const testoImp = (max: number) => z.preprocess((v) => (v === null || v === undefined || v === "" ? null : String(v).trim().slice(0, max)), z.string().nullable()).optional();

export function rotteBeni(app: Express) {
  app.get("/api/magazzino/beni/:tipo", richiedi("mezzi"), ah(async (req, res) => {
    const tipo = req.params.tipo as Tipo;
    if (!(tipo in TAB)) throw richiestaErrata("Tipo non valido.");
    const t: any = TAB[tipo];
    const q = req.query as Record<string, string>;
    const oggi = oggiRoma();
    const entro60 = aggiungiGiorni(oggi, 60);
    const cond: SQL[] = [isNull(t.eliminatoIl)];
    for (const p of (q.q ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 5)) {
      cond.push(or(...CERCA[tipo].map((k) => ilike(sql`${t[k]}::text`, `%${p}%`)))!);
    }
    for (const k of ["stato", "proprieta", "posizione", "gruppo"]) if (q[k] && t[k]) cond.push(eq(t[k], q[k]));
    const base = [...cond];
    if (q.filtro) {
      const f = condFiltro(tipo, q.filtro, entro60);
      if (f) cond.push(f);
    }
    const righe: any[] = await db.select().from(t).where(and(...cond)).orderBy(asc(t.nome), asc(t.id)).limit(500);
    const ids = righe.map((r) => r.id);
    // scadenze aperte di ciascun elemento
    const scad = ids.length
      ? await db.select().from(schema.scadenze)
          .where(and(eq(schema.scadenze.tipoEntita, tipo), inArray(schema.scadenze.idEntita, ids), isNull(schema.scadenze.eliminatoIl), eq(schema.scadenze.completata, false)))
          .orderBy(asc(schema.scadenze.data))
      : [];
    // foto: prima immagine allegata (categoria "foto" se presente)
    const allegati = ids.length
      ? await db.select({ id: schema.allegati.id, idEntita: schema.allegati.idEntita, tipo: schema.allegati.tipo, categoria: schema.allegati.categoria })
          .from(schema.allegati).where(and(eq(schema.allegati.tipoEntita, tipo), inArray(schema.allegati.idEntita, ids), isNull(schema.allegati.eliminatoIl)))
          .orderBy(asc(schema.allegati.id))
      : [];
    const foto = new Map<number, number>();
    for (const a of allegati.filter((a) => a.categoria === "foto" && a.tipo?.startsWith("image/"))) if (!foto.has(a.idEntita)) foto.set(a.idEntita, a.id);
    for (const a of allegati.filter((a) => a.tipo?.startsWith("image/"))) if (!foto.has(a.idEntita)) foto.set(a.idEntita, a.id);
    const nomi = await nomiCollegati(righe);
    // conteggi dei filtri rapidi (con ricerca e filtri a tendina applicati)
    const conteggi: Record<string, number> = {};
    for (const f of FILTRI[tipo]) {
      const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(t).where(and(...base, condFiltro(tipo, f, entro60)));
      conteggi[f] = n;
    }
    // avvisi a 60 e 30 giorni su tutto l'elenco
    const tutte = await db.select({ data: schema.scadenze.data }).from(schema.scadenze)
      .where(and(eq(schema.scadenze.tipoEntita, tipo), isNull(schema.scadenze.eliminatoIl), eq(schema.scadenze.completata, false), sql`${schema.scadenze.data} <= ${entro60}`,
        sql`${schema.scadenze.idEntita} in (select id from ${t} where eliminato_il is null)`));
    const avvisi = { scadute: 0, entro30: 0, entro60: 0 };
    for (const s of tutte) {
      const st = statoScadenza(s.data, oggi);
      if (st === "scaduto") avvisi.scadute++;
      else if (st === "entro30") avvisi.entro30++;
      else if (st === "entro60") avvisi.entro60++;
    }
    res.json({
      righe: righe.map((r) => {
        const mie = scad.filter((s) => s.idEntita === r.id);
        return {
          ...r, fotoId: foto.get(r.id) ?? null, cantiere: r.cantiereId ? nomi.cantieri[r.cantiereId] ?? null : null,
          scadenze: mie.slice(0, 4).map((s) => ({ id: s.id, tipo: s.tipo, data: s.data, descrizione: s.descrizione })),
          prossimaScadenza: mie[0] ? { tipo: mie[0].tipo, data: mie[0].data } : null,
        };
      }),
      totale: righe.length, conteggi, avvisi,
      relazioni: { cantiereId: nomi.cantieri },
    });
  }));

  // importazione attrezzature (aggiorna quelle con lo stesso codice)
  app.post("/api/magazzino/attrezzature/importa", richiedi("mezzi"), ah(async (req, res) => {
    const d = z.object({
      righe: z.array(z.object({
        nome: testoImp(300), codice: testoImp(100), gruppo: testoImp(200), marca: testoImp(200), modello: testoImp(200), matricola: testoImp(200),
        stato: z.unknown().optional(), proprieta: z.unknown().optional(), posizione: z.unknown().optional(),
        affidataA: testoImp(200), contaore: z.unknown().optional(), note: testoImp(5000),
      })).min(1, "Il file non contiene righe valide").max(5000, "Al massimo 5000 righe per volta"),
    }).parse(req.body);
    const valide = d.righe.filter((r) => r.nome).map((r) => {
      const c = num(r.contaore as any);
      return {
        nome: r.nome!, codice: r.codice ?? null, gruppo: r.gruppo ?? null, marca: r.marca ?? null, modello: r.modello ?? null,
        matricola: r.matricola ?? null, affidataA: r.affidataA ?? null, note: r.note ?? null,
        contaore: c === null ? null : Math.round(c),
        stato: daEtichetta(STATI_ATTREZZATURA, r.stato), proprieta: daEtichetta(PROPRIETA_ATTREZZATURA, r.proprieta), posizione: daEtichetta(POSIZIONE_ATTREZZATURA, r.posizione),
      };
    });
    if (!valide.length) throw richiestaErrata("Nessuna riga con il nome dell'attrezzatura.");
    const esito = await db.transaction(async (tx) => {
      const codici = [...new Set(valide.map((r) => r.codice).filter((c): c is string => !!c))];
      const esistenti = new Map<string, number>();
      if (codici.length) {
        for (const x of await tx.select({ id: schema.attrezzature.id, codice: schema.attrezzature.codice }).from(schema.attrezzature)
          .where(and(isNull(schema.attrezzature.eliminatoIl), inArray(schema.attrezzature.codice, codici)))) if (x.codice) esistenti.set(x.codice, x.id);
      }
      let inseriti = 0;
      let aggiornati = 0;
      const nuovi: any[] = [];
      // stesso codice ripetuto nel file: vale l'ultima riga
      const unici = new Map<string, (typeof valide)[number]>();
      valide.forEach((r, i) => unici.set(r.codice ?? `#${i}`, r));
      for (const r of unici.values()) {
        const idEs = r.codice ? esistenti.get(r.codice) : undefined;
        const pulito = Object.fromEntries(Object.entries(r).filter(([, v]) => v !== null));
        if (idEs) {
          await tx.update(schema.attrezzature).set({ ...pulito, modificatoIl: new Date() }).where(eq(schema.attrezzature.id, idEs));
          aggiornati++;
        } else {
          nuovi.push({ ...pulito, nome: r.nome, creatoDa: req.utente!.id });
        }
      }
      for (let i = 0; i < nuovi.length; i += 500) {
        await tx.insert(schema.attrezzature).values(nuovi.slice(i, i + 500));
        inseriti += nuovi.slice(i, i + 500).length;
      }
      return { inseriti, aggiornati };
    });
    await registra(req, "importa", "attrezzature", null, `Attrezzature importate: ${esito.inseriti} nuove, ${esito.aggiornati} aggiornate`);
    res.json(esito);
  }));
}
