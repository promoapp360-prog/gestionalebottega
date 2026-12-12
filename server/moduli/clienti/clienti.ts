// Clienti: elenco con ricerca e filtri, salvataggio con contatti aggiuntivi, scheda con storico, duplica.
import type { Express, Request } from "express";
import { and, asc, desc, eq, getTableColumns, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../../db";
import { richiedi } from "../../auth";
import { ah, idParam, registra, richiestaErrata } from "../../util";
import { schemaScrittura } from "../../crud";
import { RISORSE } from "../../../shared/risorse";
import { puo } from "../../../shared/permessi";
import { nomeCliente } from "../../../shared/formati";
import { riepilogoPreventivo } from "../../../shared/calcoli";
import { clienteVisibile, condizioneClienti } from "./ambito";

const C = schema.clienti;
const K = schema.contattiCliente;
// colonna qualificata: nelle sottoquery Drizzle scriverebbe solo "id" (ambiguo)
const CID = sql.raw(`"clienti"."id"`);
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const STATI_CHIUSI_PREVENTIVO = ["accettato", "rifiutato"];

// ---------- validazione ----------
const sCliente = schemaScrittura(RISORSE.clienti, false);
const testo = (max = 300) => z.preprocess((v) => (v === undefined || v === "" ? null : v), z.string().max(max).nullable());
export const sContatto = z.object({
  id: z.number().int().positive().optional().nullable(),
  nome: z.string().trim().min(1, "Contatto: il nome è obbligatorio").max(200),
  ruolo: testo(),
  telefono: testo(),
  email: testo(),
});
export const sClienteCompleto = z.object({ contatti: z.array(sContatto).max(200).optional() }).passthrough();

/** Valida i campi del cliente (stessi campi dell'anagrafica) e controlla nome/ragione sociale. */
export function validaCliente(corpo: unknown) {
  const { contatti, ...resto } = sClienteCompleto.parse(corpo);
  const dati: Record<string, any> = sCliente.parse({ tipo: "privato", ...resto });
  if (!dati.tipo) dati.tipo = "privato";
  if (dati.tipo === "societa" && !dati.ragioneSociale?.trim()) throw richiestaErrata("Indica la ragione sociale della società.");
  if (dati.tipo !== "societa" && !dati.nome?.trim() && !dati.cognome?.trim()) throw richiestaErrata("Indica almeno nome o cognome del cliente.");
  for (const k of Object.keys(dati)) if (typeof dati[k] === "string") dati[k] = dati[k].trim() || null;
  return { dati, contatti: contatti ?? null };
}

/** Crea o aggiorna il cliente e (se passati) sostituisce i contatti aggiuntivi. */
export async function salvaCliente(tx: Tx, req: Request, dati: Record<string, any>, contatti: z.infer<typeof sContatto>[] | null, id?: number) {
  const u = req.utente!.id;
  let cliente: typeof C.$inferSelect;
  if (id) {
    [cliente] = await tx.update(C).set({ ...dati, modificatoIl: new Date() }).where(eq(C.id, id)).returning();
  } else {
    [cliente] = await tx.insert(C).values({ ...dati, creatoDa: u } as any).returning();
  }
  if (contatti) {
    const esistenti = await tx.select({ id: K.id }).from(K).where(and(eq(K.clienteId, cliente.id), isNull(K.eliminatoIl)));
    const idsEsistenti = new Set(esistenti.map((e) => e.id));
    const tenuti: number[] = [];
    for (const c of contatti) {
      const valori = { nome: c.nome, ruolo: c.ruolo, telefono: c.telefono, email: c.email };
      if (c.id && idsEsistenti.has(c.id)) {
        await tx.update(K).set({ ...valori, modificatoIl: new Date() }).where(eq(K.id, c.id));
        tenuti.push(c.id);
      } else {
        await tx.insert(K).values({ ...valori, clienteId: cliente.id, creatoDa: u });
      }
    }
    const daTogliere = [...idsEsistenti].filter((x) => !tenuti.includes(x));
    if (daTogliere.length) await tx.update(K).set({ eliminatoIl: new Date() }).where(inArray(K.id, daTogliere));
  }
  return cliente;
}

async function contattiDi(clienteId: number) {
  return db.select().from(K).where(and(eq(K.clienteId, clienteId), isNull(K.eliminatoIl))).orderBy(asc(K.id));
}

// ---------- ricerca ----------
function condizioniRicerca(q: string): SQL[] {
  const cond: SQL[] = [];
  for (const parola of q.trim().split(/\s+/).filter(Boolean).slice(0, 5)) {
    const p = `%${parola}%`;
    const cifre = parola.replace(/[^\d]/g, "");
    const ors: SQL[] = [
      sql`${C.nome} ilike ${p}`, sql`${C.cognome} ilike ${p}`, sql`${C.ragioneSociale} ilike ${p}`,
      sql`${C.email} ilike ${p}`, sql`${C.via} ilike ${p}`, sql`${C.civico} ilike ${p}`, sql`${C.cap} ilike ${p}`,
      sql`${C.citta} ilike ${p}`, sql`${C.codiceFiscale} ilike ${p}`, sql`${C.piva} ilike ${p}`, sql`${C.cellulare} ilike ${p}`,
      sql`exists (select 1 from contatti_cliente k where k.cliente_id = ${CID} and k.eliminato_il is null and (k.nome ilike ${p} or k.email ilike ${p} or k.telefono ilike ${p}))`,
    ];
    // telefono scritto con o senza spazi
    if (cifre.length >= 3) {
      ors.push(sql`regexp_replace(coalesce(${C.cellulare}, ''), '[^0-9]', '', 'g') like ${`%${cifre}%`}`);
      ors.push(sql`exists (select 1 from contatti_cliente k where k.cliente_id = ${CID} and k.eliminato_il is null and regexp_replace(coalesce(k.telefono, ''), '[^0-9]', '', 'g') like ${`%${cifre}%`})`);
    }
    cond.push(or(...ors)!);
  }
  return cond;
}

const sqlPreventiviAperti = sql`exists (select 1 from preventivi p where p.cliente_id = ${CID} and p.eliminato_il is null and p.stato not in ('accettato', 'rifiutato'))`;
const sqlCantieriAttivi = sql`exists (select 1 from cantieri x where x.cliente_id = ${CID} and x.eliminato_il is null and x.stato = 'attivo')`;

export function rotteClienti(app: Express) {
  // Elenco (sostituisce quello generico: stessa forma della risposta, in più filtri e conteggi)
  app.get("/api/clienti", richiedi("clienti"), ah(async (req, res) => {
    const query = req.query as Record<string, string | undefined>;
    const pagina = Math.max(1, Number(query.pagina) || 1);
    const perPagina = Math.min(200, Math.max(1, Number(query.perPagina) || 50));
    const cond: (SQL | undefined)[] = [isNull(C.eliminatoIl), condizioneClienti(req), ...condizioniRicerca(String(query.q ?? ""))];
    if (query.f_tipo) cond.push(eq(C.tipo, String(query.f_tipo)));
    if (query.filtro === "preventivi") cond.push(sqlPreventiviAperti);
    if (query.filtro === "cantieri") cond.push(sqlCantieriAttivi);
    const where = and(...cond);
    const [{ totale }] = await db.select({ totale: sql<number>`count(*)::int` }).from(C).where(where);
    const righe = await db
      .select({
        ...getTableColumns(C),
        nPreventivi: sql<number>`(select count(*)::int from preventivi p where p.cliente_id = ${CID} and p.eliminato_il is null)`,
        nPreventiviAperti: sql<number>`(select count(*)::int from preventivi p where p.cliente_id = ${CID} and p.eliminato_il is null and p.stato not in ('accettato', 'rifiutato'))`,
        nCantieri: sql<number>`(select count(*)::int from cantieri x where x.cliente_id = ${CID} and x.eliminato_il is null)`,
        nCantieriAttivi: sql<number>`(select count(*)::int from cantieri x where x.cliente_id = ${CID} and x.eliminato_il is null and x.stato = 'attivo')`,
        nPratiche: sql<number>`(select count(*)::int from pratiche y where y.cliente_id = ${CID} and y.eliminato_il is null)`,
      })
      .from(C)
      .where(where)
      .orderBy(sql`lower(coalesce(nullif(${C.cognome}, ''), nullif(${C.ragioneSociale}, ''), ${C.nome}, '')) asc`, asc(C.nome), desc(C.id))
      .limit(perPagina)
      .offset((pagina - 1) * perPagina);
    res.json({ righe, totale, pagina, perPagina, relazioni: {} });
  }));

  // Nuovo cliente con contatti
  app.post("/api/clienti/completo", richiedi("clienti"), ah(async (req, res) => {
    const { dati, contatti } = validaCliente(req.body);
    const c = await db.transaction((tx) => salvaCliente(tx, req, dati, contatti ?? []));
    await registra(req, "crea", "clienti", c.id, `Cliente: ${nomeCliente(c)}`);
    res.status(201).json({ ...c, contatti: await contattiDi(c.id) });
  }));

  // Modifica cliente con contatti
  app.put("/api/clienti/:id/completo", richiedi("clienti"), ah(async (req, res) => {
    const id = idParam(req);
    await clienteVisibile(req, id);
    const { dati, contatti } = validaCliente(req.body);
    const c = await db.transaction((tx) => salvaCliente(tx, req, dati, contatti, id));
    await registra(req, "modifica", "clienti", id, `Cliente: ${nomeCliente(c)}`);
    res.json({ ...c, contatti: await contattiDi(id) });
  }));

  // Duplica (anagrafica e contatti, senza storico)
  app.post("/api/clienti/:id/duplica", richiedi("clienti"), ah(async (req, res) => {
    const id = idParam(req);
    const orig = await clienteVisibile(req, id);
    const contatti = await contattiDi(id);
    const { id: _i, creatoIl: _c, modificatoIl: _m, eliminatoIl: _e, creatoDa: _d, ...campi } = orig;
    if (campi.tipo === "societa") campi.ragioneSociale = `${campi.ragioneSociale ?? ""} (copia)`.trim();
    else if (campi.cognome) campi.cognome = `${campi.cognome} (copia)`;
    else campi.nome = `${campi.nome ?? ""} (copia)`.trim();
    const c = await db.transaction((tx) =>
      salvaCliente(tx, req, campi, contatti.map((k) => ({ nome: k.nome, ruolo: k.ruolo, telefono: k.telefono, email: k.email }))),
    );
    await registra(req, "duplica", "clienti", c.id, `Cliente duplicato da ${nomeCliente(orig)}`);
    res.status(201).json(c);
  }));

  // Scheda con storico completo
  app.get("/api/clienti/:id/scheda", richiedi("clienti"), ah(async (req, res) => {
    const id = idParam(req);
    const cliente = await clienteVisibile(req, id);
    const ruolo = req.utente!.ruolo;
    const contatti = await contattiDi(id);

    const P = schema.pratiche;
    const condPratiche = [eq(P.clienteId, id), isNull(P.eliminatoIl)];
    if (ruolo === "commerciale") condPratiche.push(or(eq(P.commercialeId, req.utente!.id), eq(P.creatoDa, req.utente!.id))!);
    const pratiche = await db
      .select({ id: P.id, titolo: P.titolo, descrizione: P.descrizione, stato: P.stato, creatoIl: P.creatoIl, commerciale: schema.utenti.nome })
      .from(P).leftJoin(schema.utenti, eq(schema.utenti.id, P.commercialeId))
      .where(and(...condPratiche)).orderBy(desc(P.creatoIl));

    const PV = schema.preventivi;
    const preventiviRighe = await db.select().from(PV).where(and(eq(PV.clienteId, id), isNull(PV.eliminatoIl))).orderBy(desc(PV.creatoIl));
    const vociTutte = preventiviRighe.length
      ? await db.select({ preventivoId: schema.preventivoVoci.preventivoId, prezzo: schema.preventivoVoci.prezzo, quantita: schema.preventivoVoci.quantita, tipo: schema.preventivoVoci.tipo })
        .from(schema.preventivoVoci)
        .where(and(inArray(schema.preventivoVoci.preventivoId, preventiviRighe.map((p) => p.id)), isNull(schema.preventivoVoci.eliminatoIl)))
      : [];
    // solo dati "da cliente": il totale è quello che vede il cliente (prezzi già maggiorati)
    const preventivi = preventiviRighe.map((p) => ({
      id: p.id, numero: p.numero, oggetto: p.oggetto, data: p.data, stato: p.stato, revisione: p.revisione, praticaId: p.praticaId,
      aperto: !STATI_CHIUSI_PREVENTIVO.includes(p.stato),
      totale: riepilogoPreventivo(vociTutte.filter((v) => v.preventivoId === p.id), { maggiorazione: p.maggiorazione, sconto: p.sconto, iva: p.iva }).totale,
    }));

    const X = schema.cantieri;
    const cantieri = await db
      .select({ id: X.id, nome: X.nome, indirizzo: X.indirizzo, stato: X.stato, dataInizio: X.dataInizio, dataFinePrevista: X.dataFinePrevista })
      .from(X).where(and(eq(X.clienteId, id), isNull(X.eliminatoIl))).orderBy(desc(X.creatoIl));

    const O = schema.ordini;
    const ordini = puo(ruolo, "ordini")
      ? await db
        .select({ id: O.id, numero: O.numero, stato: O.stato, dataOrdine: O.dataOrdine, fornitore: schema.fornitori.azienda })
        .from(O).leftJoin(schema.fornitori, eq(schema.fornitori.id, O.fornitoreId))
        .where(and(isNull(O.eliminatoIl), or(eq(O.clienteId, id), cantieri.length ? inArray(O.cantiereId, cantieri.map((c) => c.id)) : sql`false`)))
        .orderBy(desc(O.creatoIl))
      : [];

    // documenti: file del cliente, delle sue pratiche e sopralluoghi, dei preventivi e (se visibili) dei cantieri
    const A = schema.allegati;
    const gruppiFile: [string, number[]][] = [["clienti", [id]], ["pratiche", pratiche.map((p) => p.id)]];
    if (pratiche.length) {
      const sop = await db.select({ id: schema.sopralluoghi.id }).from(schema.sopralluoghi).where(inArray(schema.sopralluoghi.praticaId, pratiche.map((p) => p.id)));
      gruppiFile.push(["sopralluoghi", sop.map((s) => s.id)]);
    }
    if (puo(ruolo, "preventiviLeggi")) gruppiFile.push(["preventivi", preventivi.map((p) => p.id)]);
    if (puo(ruolo, "cantieri") && ruolo !== "tecnico_cantiere") gruppiFile.push(["cantieri", cantieri.map((c) => c.id)]);
    const condFile = gruppiFile.filter(([, ids]) => ids.length).map(([t, ids]) => and(eq(A.tipoEntita, t), inArray(A.idEntita, ids))!);
    const documenti = condFile.length
      ? await db.select({ id: A.id, nome: A.nome, tipo: A.tipo, categoria: A.categoria, dimensione: A.dimensione, tipoEntita: A.tipoEntita, idEntita: A.idEntita, creatoIl: A.creatoIl })
        .from(A).where(and(isNull(A.eliminatoIl), or(...condFile))).orderBy(desc(A.creatoIl)).limit(300)
      : [];

    res.json({
      cliente: { ...cliente, contatti },
      conteggi: {
        pratiche: pratiche.length,
        preventivi: preventivi.length,
        preventiviAperti: preventivi.filter((p) => p.aperto).length,
        cantieri: cantieri.length,
        cantieriAttivi: cantieri.filter((c) => c.stato === "attivo").length,
        ordini: ordini.length,
        documenti: documenti.length,
      },
      pratiche,
      preventivi: puo(ruolo, "preventiviLeggi") ? preventivi : [],
      cantieri,
      ordini,
      documenti,
    });
  }));
}

