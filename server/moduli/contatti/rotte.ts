// Contatti: elenco e lavagna, scheda con storico, promemoria, "Trasforma in cliente", resoconto per campagna.
import type { Express, Request } from "express";
import { and, asc, desc, eq, getTableColumns, gte, inArray, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../../db";
import { richiedi } from "../../auth";
import { ah, idParam, registra, richiestaErrata, vietato } from "../../util";
import { inviaEsportazione } from "../../crud";
import { FONTI_CONTATTO, STATI_CONTATTO, STATI_CONTATTO_APERTI, TIPI_ATTIVITA_CONTATTO, etichetta } from "../../../shared/costanti";
import { nomeCliente } from "../../../shared/formati";
import { puo } from "../../../shared/permessi";
import { telefonoConfronto } from "../../integrazioni/meta";
import { clienteVisibile, condizioneClienti } from "../clienti/ambito";
import { salvaCliente, validaCliente } from "../clienti/clienti";
import { controllaCommerciale } from "../clienti/pratiche";
import { A, T, annota, condizioneContatti, contattoVisibile, nomeContatto, type Contatto } from "./dati";

const U = schema.utenti;
const CID = sql.raw(`"contatti"."id"`);
const STATI = STATI_CONTATTO.map((s) => s.valore) as [string, ...string[]];
const FONTI = FONTI_CONTATTO.map((s) => s.valore) as [string, ...string[]];
const TIPI = TIPI_ATTIVITA_CONTATTO.map((s) => s.valore) as [string, ...string[]];

const testo = (max = 300) => z.preprocess((v) => (v === undefined ? undefined : typeof v === "string" && v.trim() === "" ? null : typeof v === "string" ? v.trim() : v), z.string().max(max).nullable().optional());
const sContatto = z.object({
  nome: testo(), cognome: testo(), telefono: testo(60), email: testo(), citta: testo(),
  richiesta: testo(10000),
  fonte: z.enum(FONTI).optional(),
  stato: z.enum(STATI).optional(),
  motivoPerso: testo(),
  assegnatoA: z.coerce.number().int().positive().nullable().optional(),
});

async function controllaAssegnatario(req: Request, id: number | null | undefined) {
  if (!id) return;
  if (!puo(req.utente!.ruolo, "contattiTutti") && id !== req.utente!.id) throw richiestaErrata("Puoi assegnare il contatto solo a te stesso.");
  const [u] = await db.select().from(U).where(and(eq(U.id, id), eq(U.attivo, true), isNull(U.eliminatoIl)));
  if (!u || !puo(u.ruolo, "contatti")) throw richiestaErrata("Scegli una persona che può seguire i contatti.");
}

/** Campi da aggiornare quando cambia lo stato (tempi di risposta, chiusura, presa in carico). */
function effettiStato(req: Request, c: Contatto, stato: string, motivo?: string | null): Record<string, any> {
  const set: Record<string, any> = { stato, modificatoIl: new Date() };
  if (stato !== "nuovo" && !c.primoContattoIl) set.primoContattoIl = new Date();
  set.chiusoIl = stato === "perso" || stato === "cliente" ? new Date() : null;
  set.motivoPerso = stato === "perso" ? motivo ?? c.motivoPerso ?? null : null;
  // chi lavora un contatto non assegnato se lo prende in carico
  if (!c.assegnatoA && stato !== "nuovo") set.assegnatoA = req.utente!.id;
  return set;
}

function condizioneRicerca(q: string): SQL[] {
  const out: SQL[] = [];
  for (const parola of q.trim().split(/\s+/).filter(Boolean).slice(0, 5)) {
    const p = `%${parola}%`;
    const cifre = parola.replace(/\D/g, "");
    const ors: SQL[] = [
      sql`${T.nome} ilike ${p}`, sql`${T.cognome} ilike ${p}`, sql`${T.email} ilike ${p}`, sql`${T.telefono} ilike ${p}`,
      sql`${T.citta} ilike ${p}`, sql`${T.richiesta} ilike ${p}`, sql`${T.metaCampagna} ilike ${p}`, sql`${T.metaModulo} ilike ${p}`,
    ];
    if (cifre.length >= 3) ors.push(sql`regexp_replace(coalesce(${T.telefono}, ''), '[^0-9]', '', 'g') like ${`%${cifre}%`}`);
    out.push(or(...ors)!);
  }
  return out;
}

async function elenco(req: Request, limite: number) {
  const query = req.query as Record<string, string | undefined>;
  const cond: (SQL | undefined)[] = [isNull(T.eliminatoIl), condizioneContatti(req), ...condizioneRicerca(String(query.q ?? ""))];
  if (query.fonte && FONTI.includes(query.fonte)) cond.push(eq(T.fonte, query.fonte));
  if (query.assegnato === "nessuno") cond.push(isNull(T.assegnatoA));
  else if (query.assegnato === "io") cond.push(eq(T.assegnatoA, req.utente!.id));
  else if (Number(query.assegnato)) cond.push(eq(T.assegnatoA, Number(query.assegnato)));
  const base = and(...cond);
  const righe = await db
    .select({
      ...getTableColumns(T),
      assegnato: U.nome,
      prossimoPromemoria: sql<string | null>`(select min(p.data_ora) from promemoria p where p.contatto_id = ${CID} and p.eliminato_il is null and not p.fatto)`,
      ultimaAttivita: sql<string | null>`(select max(a.creato_il) from contatto_attivita a where a.contatto_id = ${CID} and a.eliminato_il is null and a.tipo <> 'sistema')`,
    })
    .from(T).leftJoin(U, eq(U.id, T.assegnatoA))
    .where(base)
    .orderBy(asc(T.ordine), desc(T.ricevutoIl), desc(T.id))
    .limit(limite);
  const conteggi = await db.select({ stato: T.stato, n: sql<number>`count(*)::int` }).from(T).where(base).groupBy(T.stato);
  return {
    righe: righe.map(({ metaRisposte: _r, ...r }) => ({ ...r, nomeCompleto: nomeContatto(r) })),
    conteggi: Object.fromEntries(conteggi.map((c) => [c.stato, c.n])) as Record<string, number>,
  };
}

export function rotteContatti(app: Express) {
  app.get("/api/contatti", richiedi("contatti"), ah(async (req, res) => {
    const r = await elenco(req, 1000);
    res.json({ ...r, totale: r.righe.length });
  }));

  app.get("/api/contatti/esporta", richiedi("contatti"), ah(async (req, res) => {
    const r = await elenco(req, 10000);
    await registra(req, "esporta", "contatti", null, "Esportazione contatti");
    await inviaEsportazione(res, "contatti", [
      { titolo: "Ricevuto il", valore: (x) => new Date(x.ricevutoIl).toISOString().slice(0, 10), tipo: "data" },
      { titolo: "Nome", valore: (x) => x.nomeCompleto, larghezza: 28 },
      { titolo: "Telefono", valore: (x) => x.telefono, larghezza: 16 },
      { titolo: "Email", valore: (x) => x.email, larghezza: 28 },
      { titolo: "Città", valore: (x) => x.citta, larghezza: 18 },
      { titolo: "Stato", valore: (x) => etichetta(STATI_CONTATTO, x.stato), larghezza: 20 },
      { titolo: "Motivo", valore: (x) => x.motivoPerso, larghezza: 24 },
      { titolo: "Provenienza", valore: (x) => etichetta(FONTI_CONTATTO, x.fonte), larghezza: 22 },
      { titolo: "Campagna", valore: (x) => x.metaCampagna, larghezza: 28 },
      { titolo: "Modulo", valore: (x) => x.metaModulo, larghezza: 24 },
      { titolo: "Assegnato a", valore: (x) => x.assegnato, larghezza: 20 },
      { titolo: "Richiesta", valore: (x) => x.richiesta, larghezza: 50 },
    ], r.righe, String(req.query.formato || "xlsx"));
  }));

  // Resoconto: quanti contatti porta ogni provenienza e campagna, e quanti diventano clienti e lavori
  app.get("/api/contatti/resoconto", richiedi("contatti"), ah(async (req, res) => {
    const giorni = Math.min(3650, Math.max(0, Number(req.query.giorni) || 0));
    const cond: (SQL | undefined)[] = [isNull(T.eliminatoIl), condizioneContatti(req)];
    if (giorni) cond.push(gte(T.ricevutoIl, new Date(Date.now() - giorni * 86_400_000)));
    // espressioni senza parametri: la stessa deve comparire identica in SELECT e GROUP BY
    const campagna = sql.raw(`case when "contatti"."fonte" = 'meta' then coalesce(nullif("contatti"."meta_campagna", ''), 'Senza nome') else '' end`);
    const cantiere = `from cantieri x where x.pratica_id = "contatti"."pratica_id" and x.eliminato_il is null`;
    const righe = await db
      .select({
        fonte: T.fonte,
        campagna: sql<string>`${campagna}`,
        totale: sql<number>`count(*)::int`,
        lavorati: sql<number>`(count(*) filter (where "contatti"."stato" <> 'nuovo'))::int`,
        aperti: sql<number>`(count(*) filter (where "contatti"."stato" in ('nuovo', 'contattato', 'appuntamento')))::int`,
        clienti: sql<number>`(count(*) filter (where "contatti"."stato" = 'cliente'))::int`,
        persi: sql<number>`(count(*) filter (where "contatti"."stato" = 'perso'))::int`,
        lavori: sql<number>`(count(*) filter (where exists (select 1 ${sql.raw(cantiere)})))::int`,
        valore: sql<number>`coalesce(sum((select sum(coalesce(x.importo_opere, 0) + coalesce(x.importo_materiali, 0)) ${sql.raw(cantiere)})), 0)::float8`,
        oreRisposta: sql<number | null>`(avg(extract(epoch from ("contatti"."primo_contatto_il" - "contatti"."ricevuto_il")) / 3600) filter (where "contatti"."primo_contatto_il" is not null))::float8`,
      })
      .from(T).where(and(...cond)).groupBy(T.fonte, campagna).orderBy(sql`count(*) desc`);
    const motivi = await db.select({ motivo: sql<string>`coalesce(nullif(${T.motivoPerso}, ''), 'Non indicato')`, n: sql<number>`count(*)::int` })
      .from(T).where(and(...cond, eq(T.stato, "perso"))).groupBy(sql`1`).orderBy(sql`2 desc`);
    // il valore dei lavori è un dato economico: solo per la direzione
    const vediValore = puo(req.utente!.ruolo, "economica");
    res.json({ giorni, vediValore, righe: righe.map((r) => (vediValore ? r : { ...r, valore: null })), motivi });
  }));

  // riordino e cambio colonna dalla lavagna
  app.post("/api/contatti/riordina", richiedi("contatti"), ah(async (req, res) => {
    const { ids, stato } = z.object({ ids: z.array(z.number().int()).max(1000), stato: z.enum(STATI_CONTATTO_APERTI as [string, ...string[]]).optional() }).parse(req.body);
    if (!ids.length) return res.json({ ok: true });
    const visibili = await db.select().from(T).where(and(inArray(T.id, ids), isNull(T.eliminatoIl), condizioneContatti(req)));
    const perId = new Map(visibili.map((v) => [v.id, v]));
    const cambiati: Contatto[] = [];
    await db.transaction(async (tx) => {
      for (let i = 0; i < ids.length; i++) {
        const c = perId.get(ids[i]);
        if (!c) continue;
        if (stato && c.stato !== stato) {
          await tx.update(T).set({ ...effettiStato(req, c, stato), ordine: i }).where(eq(T.id, c.id));
          cambiati.push(c);
        } else await tx.update(T).set({ ordine: i }).where(eq(T.id, c.id));
      }
    });
    for (const c of cambiati) {
      await annota(c.id, "sistema", `Stato: ${etichetta(STATI_CONTATTO, stato!)}`, req);
      await registra(req, "modifica", "contatti", c.id, `Contatto ${nomeContatto(c)}: stato "${etichetta(STATI_CONTATTO, stato!)}"`);
    }
    res.json({ ok: true });
  }));

  // Scheda: dati, storico, promemoria, possibili clienti già in anagrafica
  app.get("/api/contatti/:id", richiedi("contatti"), ah(async (req, res) => {
    const id = idParam(req);
    const c = await contattoVisibile(req, id);
    const attivita = await db.select().from(A).where(and(eq(A.contattoId, id), isNull(A.eliminatoIl))).orderBy(desc(A.creatoIl), desc(A.id)).limit(300);
    const PR = schema.promemoria;
    const promemoria = await db.select({ id: PR.id, testo: PR.testo, dataOra: PR.dataOra, fatto: PR.fatto, utenteId: PR.utenteId })
      .from(PR).where(and(eq(PR.contattoId, id), isNull(PR.eliminatoIl))).orderBy(asc(PR.fatto), asc(PR.dataOra)).limit(50);
    const [assegnato] = c.assegnatoA ? await db.select({ id: U.id, nome: U.nome }).from(U).where(eq(U.id, c.assegnatoA)) : [];

    const tel = telefonoConfronto(c.telefono);
    const email = c.email?.trim().toLowerCase();
    const C = schema.clienti;
    let cliente = null;
    let possibiliClienti: { id: number; nome: string }[] = [];
    let doppioni: { id: number; nome: string; stato: string }[] = [];
    if (c.clienteId) {
      const [x] = await db.select().from(C).where(eq(C.id, c.clienteId));
      if (x) cliente = { id: x.id, nome: nomeCliente(x) || `Cliente ${x.id}`, eliminato: !!x.eliminatoIl };
    } else if (tel || email) {
      const uguale = (colTel: any, colEmail: any) => or(
        tel ? sql`regexp_replace(coalesce(${colTel}, ''), '[^0-9]', '', 'g') like ${`%${tel}`}` : undefined,
        email ? sql`lower(${colEmail}) = ${email}` : undefined,
      );
      const trovati = await db.select().from(C).where(and(isNull(C.eliminatoIl), condizioneClienti(req), uguale(C.cellulare, C.email))).limit(5);
      possibiliClienti = trovati.map((x) => ({ id: x.id, nome: nomeCliente(x) || `Cliente ${x.id}` }));
      const altri = await db.select().from(T).where(and(isNull(T.eliminatoIl), ne(T.id, id), condizioneContatti(req), uguale(T.telefono, T.email))).orderBy(desc(T.id)).limit(5);
      doppioni = altri.map((x) => ({ id: x.id, nome: nomeContatto(x), stato: x.stato }));
    }
    res.json({ ...c, nomeCompleto: nomeContatto(c), assegnato: assegnato ?? null, attivita, promemoria, cliente, possibiliClienti, doppioni });
  }));

  app.post("/api/contatti", richiedi("contatti"), ah(async (req, res) => {
    const d = sContatto.parse(req.body);
    if (!d.nome && !d.cognome && !d.telefono && !d.email) throw richiestaErrata("Indica almeno il nome, il telefono o l'email.");
    if (d.fonte === "meta") throw richiestaErrata("I contatti di Facebook e Instagram arrivano da soli: scegli un'altra provenienza.");
    // il Commerciale che inserisce un contatto se lo assegna
    const assegnatoA = d.assegnatoA === undefined ? (puo(req.utente!.ruolo, "contattiTutti") ? null : req.utente!.id) : d.assegnatoA;
    await controllaAssegnatario(req, assegnatoA);
    const [c] = await db.insert(T).values({
      nome: d.nome ?? null, cognome: d.cognome ?? null, telefono: d.telefono ?? null, email: d.email?.toLowerCase() ?? null, citta: d.citta ?? null,
      richiesta: d.richiesta ?? null, fonte: d.fonte ?? "altro", stato: "nuovo", assegnatoA, creatoDa: req.utente!.id,
    }).returning();
    await annota(c.id, "sistema", `Inserito a mano (${etichetta(FONTI_CONTATTO, c.fonte)}).`, req);
    await registra(req, "crea", "contatti", c.id, `Contatto: ${nomeContatto(c)}`);
    res.status(201).json(c);
  }));

  app.patch("/api/contatti/:id", richiedi("contatti"), ah(async (req, res) => {
    const id = idParam(req);
    const prima = await contattoVisibile(req, id);
    const d = sContatto.parse(req.body);
    if (d.stato === "cliente" && prima.stato !== "cliente") throw richiestaErrata('Per farlo diventare cliente usa "Trasforma in cliente".');
    if (d.fonte === "meta" && prima.fonte !== "meta") throw richiestaErrata("Questa provenienza è riservata ai contatti arrivati da Facebook e Instagram.");
    if (d.assegnatoA !== undefined && d.assegnatoA !== prima.assegnatoA) await controllaAssegnatario(req, d.assegnatoA);
    let set: Record<string, any> = { modificatoIl: new Date() };
    const { stato, motivoPerso, ...campi } = d;
    for (const [k, v] of Object.entries(campi)) if (v !== undefined) set[k] = k === "email" && typeof v === "string" ? v.toLowerCase() : v;
    const cambiaStato = stato && stato !== prima.stato;
    if (cambiaStato) set = { ...effettiStato(req, prima, stato, motivoPerso), ...set };
    else if (motivoPerso !== undefined && prima.stato === "perso") set.motivoPerso = motivoPerso;
    const [c] = await db.update(T).set(set).where(eq(T.id, id)).returning();
    if (cambiaStato) await annota(id, "sistema", `Stato: ${etichetta(STATI_CONTATTO, stato)}${stato === "perso" && c.motivoPerso ? ` (${c.motivoPerso})` : ""}`, req);
    if (d.assegnatoA !== undefined && d.assegnatoA !== prima.assegnatoA) {
      const [u] = d.assegnatoA ? await db.select({ nome: U.nome }).from(U).where(eq(U.id, d.assegnatoA)) : [];
      await annota(id, "sistema", u ? `Assegnato a ${u.nome}` : "Assegnazione tolta", req);
    }
    await registra(req, "modifica", "contatti", id, `Contatto ${nomeContatto(c)}: ${cambiaStato ? `stato "${etichetta(STATI_CONTATTO, stato)}"` : "modifica"}`);
    res.json(c);
  }));

  app.delete("/api/contatti/:id", richiedi("contatti"), ah(async (req, res) => {
    const id = idParam(req);
    const c = await contattoVisibile(req, id);
    await db.update(T).set({ eliminatoIl: new Date() }).where(eq(T.id, id));
    await registra(req, "elimina", "contatti", id, `Contatto: ${nomeContatto(c)}`);
    res.json({ ok: true });
  }));

  // Storico: telefonate, messaggi, note
  app.post("/api/contatti/:id/attivita", richiedi("contatti"), ah(async (req, res) => {
    const id = idParam(req);
    const c = await contattoVisibile(req, id);
    const d = z.object({ tipo: z.enum(TIPI), testo: z.string().trim().max(5000).default("") }).parse(req.body);
    if (d.tipo === "nota" && !d.testo) throw richiestaErrata("Scrivi la nota.");
    await annota(id, d.tipo, d.testo || etichetta(TIPI_ATTIVITA_CONTATTO, d.tipo), req);
    // registrare un vero contatto (non una semplice nota) su un contatto nuovo lo sposta in "Contattato"
    if (c.stato === "nuovo" && d.tipo !== "nota") {
      await db.update(T).set(effettiStato(req, c, "contattato")).where(eq(T.id, id));
      await annota(id, "sistema", `Stato: ${etichetta(STATI_CONTATTO, "contattato")}`, req);
    } else await db.update(T).set({ modificatoIl: new Date() }).where(eq(T.id, id));
    res.status(201).json({ ok: true });
  }));

  // Promemoria per richiamare: finisce tra i promemoria di chi lo crea
  app.post("/api/contatti/:id/promemoria", richiedi("contatti"), ah(async (req, res) => {
    const id = idParam(req);
    const c = await contattoVisibile(req, id);
    const d = z.object({ testo: z.string().trim().max(500).optional(), dataOra: z.coerce.date() }).parse(req.body);
    const t = d.testo || `Richiamare ${nomeContatto(c)}${c.telefono ? ` (${c.telefono})` : ""}`;
    const [p] = await db.insert(schema.promemoria).values({ testo: t, dataOra: d.dataOra, contattoId: id, clienteId: c.clienteId, utenteId: req.utente!.id, creatoDa: req.utente!.id }).returning();
    await registra(req, "crea", "promemoria", p.id, `Promemoria: ${t}`);
    res.status(201).json(p);
  }));

  // Trasforma in cliente: crea (o collega) il cliente e apre la sua pratica, con la richiesta già scritta
  app.post("/api/contatti/:id/converti", richiedi("contatti"), ah(async (req, res) => {
    const id = idParam(req);
    const c = await contattoVisibile(req, id);
    if (!puo(req.utente!.ruolo, "clienti") || !puo(req.utente!.ruolo, "pratiche")) throw vietato();
    if (c.stato === "cliente" && c.clienteId) throw richiestaErrata("Questo contatto è già diventato cliente.");
    const d = z.object({
      commercialeId: z.coerce.number().int().positive(),
      clienteId: z.coerce.number().int().positive().nullable().optional(),
      titolo: testo(200),
    }).parse(req.body);
    await controllaCommerciale(req, d.commercialeId);
    let nuovo: ReturnType<typeof validaCliente> | null = null;
    if (d.clienteId) await clienteVisibile(req, d.clienteId);
    else {
      if (!c.nome && !c.cognome) throw richiestaErrata("Prima di trasformarlo in cliente scrivi il nome o il cognome del contatto.");
      nuovo = validaCliente({ tipo: "privato", nome: c.nome, cognome: c.cognome, cellulare: c.telefono, email: c.email, citta: c.citta });
    }
    const descrizione = [c.richiesta, c.fonte === "meta" && c.metaCampagna ? `Arrivato dalla campagna "${c.metaCampagna}".` : null].filter(Boolean).join("\n\n") || null;
    const { cliente, pratica } = await db.transaction(async (tx) => {
      const cliente = nuovo ? await salvaCliente(tx, req, nuovo.dati, []) : null;
      const clienteId = cliente?.id ?? d.clienteId!;
      const [pratica] = await tx.insert(schema.pratiche).values({
        clienteId, commercialeId: d.commercialeId, titolo: d.titolo ?? null, descrizione, stato: "bozza", creatoDa: req.utente!.id,
      }).returning();
      await tx.update(T).set({ ...effettiStato(req, c, "cliente"), clienteId, praticaId: pratica.id, assegnatoA: c.assegnatoA ?? d.commercialeId }).where(eq(T.id, id));
      // i promemoria del contatto restano collegati anche al cliente
      await tx.update(schema.promemoria).set({ clienteId }).where(and(eq(schema.promemoria.contattoId, id), isNull(schema.promemoria.clienteId)));
      return { cliente, pratica };
    });
    await annota(id, "sistema", `Diventato cliente: aperta la pratica n. ${pratica.id}.`, req);
    if (cliente) await registra(req, "crea", "clienti", cliente.id, `Cliente: ${nomeCliente(cliente)} (da contatto)`);
    await registra(req, "crea", "pratiche", pratica.id, `Pratica ${pratica.id} (da contatto ${nomeContatto(c)})`);
    await registra(req, "modifica", "contatti", id, `Contatto ${nomeContatto(c)}: diventato cliente`);
    res.status(201).json({ clienteId: pratica.clienteId, praticaId: pratica.id });
  }));
}
