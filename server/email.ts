// Invio email con il server SMTP dell'ufficio (configurato in Impostazioni > Email).
// La password SMTP è salvata cifrata (AES-256-GCM) con una chiave derivata da SESSION_SECRET.
import nodemailer from "nodemailer";
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "crypto";
import { db, schema } from "./db";
import { ErroreHttp } from "./util";
import { TESTI_EMAIL_PREDEFINITI } from "../shared/costanti";

function chiave() {
  return scryptSync(process.env.SESSION_SECRET || "sviluppo-locale-non-usare-in-produzione", "bottega-smtp", 32);
}

export function cifra(testo: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", chiave(), iv);
  const dati = Buffer.concat([c.update(testo, "utf8"), c.final()]);
  return [iv.toString("base64"), c.getAuthTag().toString("base64"), dati.toString("base64")].join(".");
}

export function decifra(cifrato: string): string {
  const [iv, tag, dati] = cifrato.split(".").map((s) => Buffer.from(s, "base64"));
  const d = createDecipheriv("aes-256-gcm", chiave(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(dati), d.final()]).toString("utf8");
}

export interface ConfigEmail {
  host?: string;
  porta?: number;
  sicuro?: boolean;
  utente?: string;
  passwordCifrata?: string;
  mittente?: string;
  nomeMittente?: string;
}

export async function impostazioniAzienda() {
  const [a] = await db.select().from(schema.impostazioniAzienda).limit(1);
  return a;
}

export async function testoEmail(tipo: string): Promise<{ oggetto: string; testo: string }> {
  const a = await impostazioniAzienda();
  const t = (a?.testiEmail as any)?.[tipo];
  const p = TESTI_EMAIL_PREDEFINITI[tipo];
  return { oggetto: t?.oggetto || p?.oggetto || "", testo: t?.testo || p?.testo || "" };
}

export interface Messaggio {
  a: string | string[];
  cc?: string | string[];
  oggetto: string;
  testo: string;
  allegati?: { nome: string; dati: Buffer; tipo?: string }[];
}

export async function inviaEmail(m: Messaggio) {
  const a = await impostazioniAzienda();
  const cfg = (a?.configEmail ?? {}) as ConfigEmail;
  if (!cfg.host || !cfg.mittente) {
    throw new ErroreHttp(400, "Email non configurata: imposta il server SMTP in Impostazioni > Email.");
  }
  const trasporto = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.porta || 587,
    secure: cfg.sicuro ?? cfg.porta === 465,
    auth: cfg.utente ? { user: cfg.utente, pass: cfg.passwordCifrata ? decifra(cfg.passwordCifrata) : "" } : undefined,
    connectionTimeout: 15_000,
  });
  const allegatiTot = (m.allegati ?? []).reduce((t, x) => t + x.dati.length, 0);
  if (allegatiTot > 20 * 1024 * 1024) throw new ErroreHttp(400, "Gli allegati superano i 20 MB: seleziona meno file.");
  try {
    await trasporto.sendMail({
      from: cfg.nomeMittente ? `"${cfg.nomeMittente}" <${cfg.mittente}>` : cfg.mittente,
      to: m.a,
      cc: m.cc,
      subject: m.oggetto,
      text: m.testo,
      attachments: m.allegati?.map((x) => ({ filename: x.nome, content: x.dati, contentType: x.tipo })),
    });
  } catch (e: any) {
    throw new ErroreHttp(502, `Invio non riuscito: ${e?.message ?? "errore del server email"}`);
  }
}
