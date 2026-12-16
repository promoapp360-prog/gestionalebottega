// Accesso con la sola password: il sistema riconosce la persona confrontando la password
// con quelle degli utenti attivi (sono pochi). Per questo ogni password deve essere unica.
import type { Express, Request, Response, NextFunction } from "express";
import session from "express-session";
import connectPg from "connect-pg-simple";
import bcrypt from "bcrypt";
import { and, eq, gte, isNull, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { db, pool, schema } from "./db";
import { ah, ErroreHttp, registra, vietato } from "./util";
import { puo, tuttiIPermessi, type Permesso } from "../shared/permessi";

export interface UtenteSessione {
  id: number;
  nome: string;
  ruolo: string;
  telefono: string | null;
  tema: string | null;
  primoAccesso: boolean;
  permessi: Permesso[];
}

declare global {
  namespace Express {
    interface Request {
      utente?: UtenteSessione;
    }
  }
}
declare module "express-session" {
  interface SessionData {
    utenteId?: number;
  }
}

export const LUNGHEZZA_MINIMA_PASSWORD = 5;
const MAX_TENTATIVI = 10;
const FINESTRA_MINUTI = 15;

export function impostaSessioni(app: Express) {
  const segreto = process.env.SESSION_SECRET;
  if (!segreto && process.env.NODE_ENV === "production") {
    throw new Error("Manca il Secret SESSION_SECRET.");
  }
  const Store = connectPg(session);
  const store = new Store({ pool, tableName: "session", createTableIfMissing: false });
  // La scadenza della sessione (30 giorni) si rinnova al massimo una volta l'ora,
  // non a ogni richiesta: una scrittura in meno sul database per ogni chiamata.
  const rinnovate = new Map<string, number>();
  const rinnova = store.touch.bind(store);
  store.touch = (sid: string, sess: any, fatto?: () => void) => {
    const ora = Date.now();
    if (ora - (rinnovate.get(sid) ?? 0) < 60 * 60_000) return fatto?.();
    if (rinnovate.size > 5000) rinnovate.clear();
    rinnovate.set(sid, ora);
    rinnova(sid, sess, fatto);
  };
  app.use(
    session({
      store,
      secret: segreto || "sviluppo-locale-non-usare-in-produzione",
      name: "bottega.sid",
      resave: false,
      saveUninitialized: false,
      rolling: true,
      cookie: {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        maxAge: 30 * 24 * 60 * 60 * 1000,
      },
    }),
  );
}

export async function hashPassword(pw: string) {
  return bcrypt.hash(pw, 10);
}

/** true se la password è già usata da un altro utente attivo. */
export async function passwordInUso(pw: string, escludiId?: number): Promise<boolean> {
  const tutti = await db
    .select({ id: schema.utenti.id, passwordHash: schema.utenti.passwordHash })
    .from(schema.utenti)
    .where(and(eq(schema.utenti.attivo, true), isNull(schema.utenti.eliminatoIl)));
  for (const u of tutti) {
    if (u.id === escludiId) continue;
    if (await bcrypt.compare(pw, u.passwordHash)) return true;
  }
  return false;
}

export async function controllaNuovaPassword(pw: string, escludiId?: number) {
  if (!pw || pw.length < LUNGHEZZA_MINIMA_PASSWORD) {
    throw new ErroreHttp(400, `La password deve avere almeno ${LUNGHEZZA_MINIMA_PASSWORD} caratteri.`);
  }
  if (await passwordInUso(pw, escludiId)) throw new ErroreHttp(400, "Scegli un'altra password.");
}

function profilo(u: typeof schema.utenti.$inferSelect): UtenteSessione {
  return {
    id: u.id, nome: u.nome, ruolo: u.ruolo, telefono: u.telefono, tema: u.tema,
    primoAccesso: u.primoAccesso, permessi: tuttiIPermessi(u.ruolo),
  };
}

// Il profilo di chi è collegato resta in memoria per pochi secondi: una pagina fa più richieste insieme
// e non serve rileggerlo dal database ogni volta. Ogni modifica agli utenti lo azzera subito.
const profili = new Map<number, { profilo: UtenteSessione | null; fino: number }>();
export const dimenticaProfili = () => profili.clear();

/** Carica l'utente della sessione (se c'è) su req.utente. */
export const caricaUtente = ah(async (req: Request, res: Response, next: NextFunction) => {
  const id = req.session?.utenteId;
  if (id) {
    let voce = profili.get(id);
    if (!voce || voce.fino < Date.now()) {
      const [u] = await db.select().from(schema.utenti).where(eq(schema.utenti.id, id));
      voce = { profilo: u && u.attivo && !u.eliminatoIl ? profilo(u) : null, fino: Date.now() + 20_000 };
      profili.set(id, voce);
    }
    if (voce.profilo) req.utente = voce.profilo;
    else delete req.session.utenteId;
  }
  if (req.method !== "GET" && /^\/api\/(io|utenti|accesso|uscita)(\/|$)/.test(req.path)) res.on("finish", dimenticaProfili);
  next();
});

/**
 * Le modifiche fatte senza connessione arrivano con un identificativo unico: se la stessa arriva due volte
 * (la prima risposta si era persa per strada) la seconda non viene registrata di nuovo.
 */
export const senzaDoppioni = ah(async (req: Request, res: Response, next: NextFunction) => {
  const rid = req.get("x-richiesta-id");
  if (!rid || req.method === "GET" || !req.utente || !/^[\w-]{10,80}$/.test(rid)) return next();
  const nuove = await db.insert(schema.richiesteRicevute).values({ id: rid }).onConflictDoNothing().returning({ id: schema.richiesteRicevute.id });
  if (!nuove.length) return res.json({ ok: true, giaRicevuta: true });
  // se il server non è riuscito a completarla, deve poter essere ritentata
  res.on("finish", () => {
    if (res.statusCode >= 500) db.delete(schema.richiesteRicevute).where(eq(schema.richiesteRicevute.id, rid)).catch(() => {});
  });
  if (Math.random() < 0.02) {
    db.delete(schema.richiesteRicevute).where(lt(schema.richiesteRicevute.il, new Date(Date.now() - 30 * 24 * 60 * 60_000))).catch(() => {});
  }
  next();
});

/** Richiede un utente collegato e, se indicato, un permesso. */
export function richiedi(permesso?: Permesso) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.utente) return next(new ErroreHttp(401, "Accedi per continuare."));
    if (permesso && !puo(req.utente.ruolo, permesso)) return next(vietato());
    next();
  };
}

export function controlla(req: Request, permesso: Permesso) {
  if (!req.utente || !puo(req.utente.ruolo, permesso)) throw vietato();
}

function ipDi(req: Request) {
  return (req.ip || req.socket.remoteAddress || "sconosciuto").slice(0, 64);
}

export function rotteAccesso(app: Express) {
  app.post(
    "/api/accesso",
    ah(async (req, res) => {
      const { password } = z.object({ password: z.string().min(1).max(200) }).parse(req.body);
      const ip = ipDi(req);
      const dal = new Date(Date.now() - FINESTRA_MINUTI * 60_000);
      // pulizia dei tentativi vecchi
      await db.delete(schema.tentativiAccesso).where(lt(schema.tentativiAccesso.il, dal));
      const [{ n }] = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(schema.tentativiAccesso)
        .where(and(eq(schema.tentativiAccesso.ip, ip), gte(schema.tentativiAccesso.il, dal)));
      if (n >= MAX_TENTATIVI) {
        throw new ErroreHttp(429, `Troppi tentativi sbagliati. Riprova tra ${FINESTRA_MINUTI} minuti.`);
      }
      const attivi = await db
        .select()
        .from(schema.utenti)
        .where(and(eq(schema.utenti.attivo, true), isNull(schema.utenti.eliminatoIl)));
      let trovato: (typeof attivi)[number] | undefined;
      for (const u of attivi) {
        if (await bcrypt.compare(password, u.passwordHash)) {
          trovato = u;
          break;
        }
      }
      if (!trovato) {
        await db.insert(schema.tentativiAccesso).values({ ip });
        throw new ErroreHttp(401, "Password non corretta.");
      }
      await db.delete(schema.tentativiAccesso).where(eq(schema.tentativiAccesso.ip, ip));
      await new Promise<void>((ok, ko) => req.session.regenerate((e) => (e ? ko(e) : ok())));
      req.session.utenteId = trovato.id;
      await db.update(schema.utenti).set({ ultimoAccesso: new Date() }).where(eq(schema.utenti.id, trovato.id));
      req.utente = profilo(trovato);
      await registra(req, "accesso", "utenti", trovato.id, `Accesso di ${trovato.nome}`);
      res.json(req.utente);
    }),
  );

  app.post("/api/uscita", (req, res) => {
    req.session.destroy(() => {
      res.clearCookie("bottega.sid");
      res.json({ ok: true });
    });
  });

  app.get("/api/io", (req, res) => {
    if (!req.utente) return res.status(401).json({ errore: "Non collegato" });
    res.json({ ...req.utente, assistente: !!process.env.ANTHROPIC_API_KEY });
  });

  // profilo: nome, telefono, tema, cambio password
  app.patch(
    "/api/io",
    richiedi(),
    ah(async (req, res) => {
      const dati = z
        .object({
          nome: z.string().min(1).max(100).optional(),
          telefono: z.string().max(40).nullable().optional(),
          tema: z.enum(["chiaro", "scuro"]).optional(),
          passwordAttuale: z.string().optional(),
          nuovaPassword: z.string().max(200).optional(),
          saltaInvito: z.boolean().optional(),
        })
        .parse(req.body);
      const id = req.utente!.id;
      const set: Partial<typeof schema.utenti.$inferInsert> = { modificatoIl: new Date() };
      if (dati.nome) set.nome = dati.nome;
      if (dati.telefono !== undefined) set.telefono = dati.telefono;
      if (dati.tema) set.tema = dati.tema;
      if (dati.saltaInvito) set.primoAccesso = false;
      if (dati.nuovaPassword) {
        const [u] = await db.select().from(schema.utenti).where(eq(schema.utenti.id, id));
        if (!dati.passwordAttuale || !(await bcrypt.compare(dati.passwordAttuale, u.passwordHash))) {
          throw new ErroreHttp(400, "La password attuale non è corretta.");
        }
        await controllaNuovaPassword(dati.nuovaPassword, id);
        set.passwordHash = await hashPassword(dati.nuovaPassword);
        set.primoAccesso = false;
      }
      await db.update(schema.utenti).set(set).where(eq(schema.utenti.id, id));
      await registra(req, "modifica", "utenti", id, dati.nuovaPassword ? "Cambio password" : "Modifica profilo");
      const [u] = await db.select().from(schema.utenti).where(eq(schema.utenti.id, id));
      res.json(profilo(u));
    }),
  );
}
