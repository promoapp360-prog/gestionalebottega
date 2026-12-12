// Copie di sicurezza: scarica copia completa (JSON compresso), ripristino da file,
// e indirizzo con token (Secret BACKUP_TOKEN) per le copie programmate dall'esterno.
import express, { type Express, type Request, type Response } from "express";
import zlib from "zlib";
import { promisify } from "util";
import { createHash, timingSafeEqual } from "crypto";
import type { PoolClient } from "pg";
import { and, desc, inArray } from "drizzle-orm";
import { db, pool, schema } from "../../db";
import { richiedi } from "../../auth";
import { ah, ErroreHttp, registra, richiestaErrata } from "../../util";

const gunzip = promisify(zlib.gunzip);

export const FORMATO_COPIA = "bottega-copia";
export const VERSIONE_COPIA = 1;
/** Tabelle mai salvate né ripristinate: sessioni e tentativi di accesso. */
const ESCLUSE = new Set(["session", "tentativi_accesso"]);
const LIMITE_FILE = "300mb";

const qi = (nome: string) => `"${nome.replace(/"/g, '""')}"`;

interface Colonna { nome: string; tipo: string }

async function tabelleApplicative(c: PoolClient | typeof pool): Promise<string[]> {
  const r = await c.query<{ t: string }>(
    `select table_name as t from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name`,
  );
  return r.rows.map((x) => x.t).filter((t) => !ESCLUSE.has(t));
}

async function colonne(c: PoolClient, tabella: string): Promise<Colonna[]> {
  const r = await c.query<{ nome: string; tipo: string }>(
    `select column_name as nome, data_type as tipo from information_schema.columns
     where table_schema = 'public' and table_name = $1 order by ordinal_position`, [tabella],
  );
  return r.rows;
}

async function chiavePrimaria(c: PoolClient, tabella: string): Promise<string[]> {
  const r = await c.query<{ col: string }>(
    `select a.attname as col from pg_index i
     join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
     where i.indrelid = $1::regclass and i.indisprimary order by a.attnum`, [`public.${qi(tabella)}`],
  );
  return r.rows.map((x) => x.col);
}

function nomeFile() {
  const p = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
    .format(new Date()).replace(/[: ]/g, "-");
  return `bottega-copia-${p}.json.gz`;
}

/**
 * Scrive la copia completa sulla risposta, tabella per tabella, senza tenerla tutta in memoria.
 * Usa una transazione in sola lettura "repeatable read": tutte le tabelle sono fotografate nello stesso istante.
 */
async function inviaCopia(res: Response) {
  const c = await pool.connect();
  const gz = zlib.createGzip({ level: 6 });
  let iniziato = false;
  try {
    await c.query("begin isolation level repeatable read read only");
    const tabelle = await tabelleApplicative(c);
    res.setHeader("Content-Type", "application/gzip");
    res.setHeader("Content-Disposition", `attachment; filename="${nomeFile()}"`);
    res.setHeader("Cache-Control", "no-store");
    gz.pipe(res);
    iniziato = true;
    const scrivi = (s: string) => new Promise<void>((ok) => (gz.write(s) ? ok() : gz.once("drain", () => ok())));
    await scrivi(`{"formato":${JSON.stringify(FORMATO_COPIA)},"versione":${VERSIONE_COPIA},"creatoIl":${JSON.stringify(new Date().toISOString())},"tabelle":{`);
    const conteggi: Record<string, number> = {};
    for (let ti = 0; ti < tabelle.length; ti++) {
      const t = tabelle[ti];
      const cols = await colonne(c, t);
      const binari = cols.filter((x) => x.tipo === "bytea");
      // i dati binari (file_archivio) diventano testo base64
      const espr = binari.length
        ? `(to_jsonb(x) || jsonb_build_object(${binari.map((b) => `'${b.nome.replace(/'/g, "''")}', encode(x.${qi(b.nome)}, 'base64')`).join(", ")}))::text`
        : `to_jsonb(x)::text`;
      const pk = await chiavePrimaria(c, t);
      const ordine = pk.length ? pk.map((k) => `x.${qi(k)}`).join(", ") : "x.ctid";
      const blocco = binari.length ? 50 : 1000;
      await scrivi(`${ti ? "," : ""}${JSON.stringify(t)}:[`);
      let n = 0;
      for (let off = 0; ; off += blocco) {
        const r = await c.query<{ j: string }>(`select ${espr} as j from ${qi(t)} x order by ${ordine} limit ${blocco} offset ${off}`);
        for (const riga of r.rows) await scrivi(`${n++ ? "," : ""}${riga.j}`);
        if (r.rows.length < blocco) break;
      }
      conteggi[t] = n;
      await scrivi("]");
    }
    await scrivi(`},"conteggi":${JSON.stringify(conteggi)}}`);
    await c.query("commit");
    await new Promise<void>((ok) => { gz.end(); res.once("finish", () => ok()); res.once("close", () => ok()); });
  } catch (e) {
    await c.query("rollback").catch(() => {});
    if (iniziato) {
      console.error("Copia di sicurezza interrotta", e);
      gz.destroy();
      res.destroy();
      return;
    }
    throw e;
  } finally {
    c.release();
  }
}

/** Ordine di inserimento rispetto alle chiavi esterne: prima le tabelle "genitore". */
async function ordineTopologico(c: PoolClient, tabelle: string[]): Promise<string[]> {
  const r = await c.query<{ figlia: string; madre: string }>(
    `select tc.relname as figlia, tp.relname as madre from pg_constraint k
     join pg_class tc on tc.oid = k.conrelid join pg_class tp on tp.oid = k.confrelid
     join pg_namespace n on n.oid = tc.relnamespace
     where k.contype = 'f' and n.nspname = 'public'`,
  );
  const insieme = new Set(tabelle);
  const madri = new Map<string, Set<string>>(tabelle.map((t) => [t, new Set()]));
  for (const { figlia, madre } of r.rows) if (insieme.has(figlia) && insieme.has(madre) && figlia !== madre) madri.get(figlia)!.add(madre);
  const fatte = new Set<string>();
  const out: string[] = [];
  while (out.length < tabelle.length) {
    const pronte = tabelle.filter((t) => !fatte.has(t) && [...madri.get(t)!].every((m) => fatte.has(m)));
    // in caso di ciclo si prosegue comunque (non dovrebbe succedere con questo schema)
    const giro = pronte.length ? pronte : tabelle.filter((t) => !fatte.has(t)).slice(0, 1);
    for (const t of giro) { fatte.add(t); out.push(t); }
  }
  return out;
}

async function inserisci(c: PoolClient, tabella: string, righe: Record<string, unknown>[]) {
  if (!righe.length) return;
  const cols = await colonne(c, tabella);
  const presenti = new Set<string>();
  for (const r of righe) for (const k of Object.keys(r)) presenti.add(k);
  const usate = cols.filter((x) => presenti.has(x.nome));
  if (!usate.length) return;
  const elenco = usate.map((x) => qi(x.nome)).join(", ");
  const valori = usate.map((x) => (x.tipo === "bytea" ? `decode(j->>'${x.nome.replace(/'/g, "''")}', 'base64')` : `r.${qi(x.nome)}`)).join(", ");
  const sqlIns = `insert into ${qi(tabella)} (${elenco}) select ${valori} from json_array_elements($1::json) j, json_populate_record(null::${qi(tabella)}, j) r`;
  // blocchi da ~4 MB o 500 righe
  let blocco: Record<string, unknown>[] = [];
  let peso = 0;
  const invia = async () => {
    if (!blocco.length) return;
    await c.query(sqlIns, [JSON.stringify(blocco)]);
    blocco = [];
    peso = 0;
  };
  for (const r of righe) {
    const s = JSON.stringify(r).length;
    if (blocco.length && (blocco.length >= 500 || peso + s > 4_000_000)) await invia();
    blocco.push(r);
    peso += s;
  }
  await invia();
}

async function riallineaSequenze(c: PoolClient, tabelle: string[]) {
  const r = await c.query<{ t: string; col: string; seq: string | null }>(
    `select table_name as t, column_name as col, pg_get_serial_sequence(quote_ident(table_name), column_name) as seq
     from information_schema.columns where table_schema = 'public' and column_default like 'nextval(%'`,
  );
  const insieme = new Set(tabelle);
  for (const { t, col, seq } of r.rows) {
    if (!seq || !insieme.has(t)) continue;
    await c.query(`select setval($1, coalesce((select max(${qi(col)}) from ${qi(t)}), 0) + 1, false)`, [seq]);
  }
}

interface Copia { formato: string; versione: number; creatoIl: string; tabelle: Record<string, Record<string, unknown>[]> }

function leggiCopia(testo: string): Copia {
  let dati: any;
  try {
    dati = JSON.parse(testo);
  } catch {
    throw richiestaErrata("Il file non è una copia di sicurezza valida (contenuto non leggibile).");
  }
  if (!dati || dati.formato !== FORMATO_COPIA || typeof dati.tabelle !== "object" || Array.isArray(dati.tabelle)) {
    throw richiestaErrata("Il file non è una copia di sicurezza di questo gestionale.");
  }
  if (typeof dati.versione !== "number" || dati.versione > VERSIONE_COPIA) {
    throw richiestaErrata("La copia è stata creata da una versione più recente del gestionale: aggiorna prima il programma.");
  }
  for (const [t, righe] of Object.entries(dati.tabelle)) {
    if (!Array.isArray(righe)) throw richiestaErrata(`Copia danneggiata (tabella ${t}).`);
  }
  if (!Array.isArray(dati.tabelle.utenti) || !dati.tabelle.utenti.length) {
    throw richiestaErrata("La copia non contiene utenti: dopo il ripristino nessuno potrebbe accedere. Operazione annullata.");
  }
  return dati as Copia;
}

/** Svuota e reinserisce tutte le tabelle in un'unica transazione. */
async function ripristina(copia: Copia) {
  const c = await pool.connect();
  try {
    await c.query("begin");
    // se il database lo permette, si disattivano i controlli delle chiavi esterne durante il caricamento
    let replica = false;
    await c.query("savepoint srr");
    try {
      await c.query("set local session_replication_role = replica");
      replica = true;
    } catch {
      await c.query("rollback to savepoint srr");
    }
    const tabelle = await tabelleApplicative(c);
    if (tabelle.length) await c.query(`truncate ${tabelle.map(qi).join(", ")}`);
    const ordine = replica ? tabelle : await ordineTopologico(c, tabelle);
    const conteggi: Record<string, number> = {};
    for (const t of ordine) {
      const righe = copia.tabelle[t];
      if (!righe?.length) continue;
      await inserisci(c, t, righe);
      conteggi[t] = righe.length;
    }
    await riallineaSequenze(c, tabelle);
    await c.query("commit");
    const ignorate = Object.keys(copia.tabelle).filter((t) => !tabelle.includes(t) && !ESCLUSE.has(t));
    return { conteggi, ignorate, modo: replica ? "replica" : "ordine" };
  } catch (e: any) {
    await c.query("rollback").catch(() => {});
    console.error("Ripristino non riuscito", e);
    throw new ErroreHttp(400, `Ripristino non riuscito, nessun dato è stato modificato. Dettaglio: ${String(e?.message ?? e).slice(0, 200)}`);
  } finally {
    c.release();
  }
}

function tokenUguale(atteso: string, ricevuto: string): boolean {
  const a = createHash("sha256").update(atteso).digest();
  const b = createHash("sha256").update(ricevuto).digest();
  return timingSafeEqual(a, b);
}

export function rotteBackup(app: Express) {
  // stato della sezione nelle Impostazioni
  app.get("/api/backup/info", richiedi("backup"), ah(async (_req, res) => {
    const tabelle = await tabelleApplicative(pool);
    const conteggi: { tabella: string; righe: number }[] = [];
    for (const t of tabelle) {
      const r = await pool.query<{ n: number }>(`select count(*)::int as n from ${qi(t)}`);
      conteggi.push({ tabella: t, righe: r.rows[0].n });
    }
    const ultime = await db.select({ creatoIl: schema.logAttivita.creatoIl, azione: schema.logAttivita.azione, utenteNome: schema.logAttivita.utenteNome, descrizione: schema.logAttivita.descrizione })
      .from(schema.logAttivita)
      .where(and(inArray(schema.logAttivita.azione, ["backup", "ripristino_backup"])))
      .orderBy(desc(schema.logAttivita.creatoIl)).limit(10);
    res.json({ tokenImpostato: !!process.env.BACKUP_TOKEN, tabelle: conteggi, ultime, versione: VERSIONE_COPIA });
  }));

  app.get("/api/backup/scarica", richiedi("backup"), ah(async (req, res) => {
    await registra(req, "backup", "backup", null, "Copia di sicurezza scaricata");
    await inviaCopia(res);
  }));

  app.post(
    "/api/backup/ripristina",
    richiedi("ripristinoBackup"),
    express.raw({ type: () => true, limit: LIMITE_FILE }),
    ah(async (req: Request, res) => {
      const corpo = req.body;
      if (!Buffer.isBuffer(corpo) || !corpo.length) throw richiestaErrata("Scegli il file della copia di sicurezza (.json.gz).");
      let testo: string;
      try {
        testo = (corpo[0] === 0x1f && corpo[1] === 0x8b ? await gunzip(corpo) : corpo).toString("utf8");
      } catch {
        throw richiestaErrata("Il file è danneggiato e non si riesce ad aprire.");
      }
      const copia = leggiCopia(testo);
      testo = "";
      const esito = await ripristina(copia);
      // si chiudono tutte le altre sessioni (non quella di chi ha ripristinato)
      await pool.query(`delete from "session" where sid <> $1`, [req.sessionID ?? ""]);
      const righe = Object.values(esito.conteggi).reduce((s, n) => s + n, 0);
      await registra(req, "ripristino_backup", "backup", null, `Ripristino della copia del ${copia.creatoIl.slice(0, 10)}: ${righe} righe in ${Object.keys(esito.conteggi).length} tabelle`);
      res.json({ ok: true, creatoIl: copia.creatoIl, righe, tabelle: esito.conteggi, ignorate: esito.ignorate, modo: esito.modo });
    }),
  );

  // Copie programmate dall'esterno: GET /api/backup?token=... (nessuna sessione richiesta).
  app.get("/api/backup", ah(async (req, res) => {
    const segreto = process.env.BACKUP_TOKEN;
    if (!segreto) throw new ErroreHttp(404, "Indirizzo non trovato.");
    const token = typeof req.query.token === "string" ? req.query.token : "";
    if (!token || !tokenUguale(segreto, token)) {
      await new Promise((ok) => setTimeout(ok, 500));
      throw new ErroreHttp(403, "Token non valido.");
    }
    await registra(null, "backup", "backup", null, "Copia di sicurezza programmata (indirizzo con token)");
    await inviaCopia(res);
  }));
}
