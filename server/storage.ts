// Archivio dei file caricati. Interfaccia unica: il resto del codice non sa dove finiscono i file.
// Su Replit si usa Object Storage. Fuori da Replit (prove in locale) i file vanno nel database.
// Mai sul filesystem del server, che su Replit non è persistente.
import { randomUUID } from "crypto";
import { eq } from "drizzle-orm";
import { db, schema } from "./db";

export interface Archivio {
  nome: string;
  salva(chiave: string, dati: Buffer, tipo?: string): Promise<void>;
  leggi(chiave: string): Promise<Buffer | null>;
  elimina(chiave: string): Promise<void>;
}

class ArchivioReplit implements Archivio {
  nome = "Replit Object Storage";
  private client: any;
  private async c() {
    if (!this.client) {
      const { Client } = await import("@replit/object-storage");
      this.client = new Client(process.env.STORAGE_BUCKET_ID ? { bucketId: process.env.STORAGE_BUCKET_ID } : undefined);
    }
    return this.client;
  }
  async salva(chiave: string, dati: Buffer) {
    const r = await (await this.c()).uploadFromBytes(chiave, dati);
    if (!r.ok) throw new Error(`Object Storage: salvataggio non riuscito (${r.error?.message ?? "errore"}). Verifica che Object Storage sia attivo.`);
  }
  async leggi(chiave: string) {
    const r = await (await this.c()).downloadAsBytes(chiave);
    if (!r.ok) return null;
    return r.value[0] as Buffer;
  }
  async elimina(chiave: string) {
    await (await this.c()).delete(chiave, { ignoreNotFound: true });
  }
}

class ArchivioDatabase implements Archivio {
  nome = "Database (solo per prove)";
  async salva(chiave: string, dati: Buffer, tipo?: string) {
    await db.insert(schema.fileArchivio).values({ chiave, dati, tipo }).onConflictDoUpdate({
      target: schema.fileArchivio.chiave,
      set: { dati, tipo },
    });
  }
  async leggi(chiave: string) {
    const [r] = await db.select().from(schema.fileArchivio).where(eq(schema.fileArchivio.chiave, chiave));
    return r?.dati ?? null;
  }
  async elimina(chiave: string) {
    await db.delete(schema.fileArchivio).where(eq(schema.fileArchivio.chiave, chiave));
  }
}

function scegli(): Archivio {
  const driver = (process.env.STORAGE_DRIVER || "").toLowerCase();
  if (driver === "database") return new ArchivioDatabase();
  if (driver === "replit" || process.env.REPL_ID || process.env.REPLIT_DEPLOYMENT) return new ArchivioReplit();
  console.warn("[archivio] Non sei su Replit: i file vengono salvati nel database (solo per prove).");
  return new ArchivioDatabase();
}

export const archivio: Archivio = scegli();

export function nuovaChiave(cartella: string, nomeFile: string): string {
  const est = (nomeFile.match(/\.[a-z0-9]{1,8}$/i)?.[0] ?? "").toLowerCase();
  return `${cartella}/${new Date().toISOString().slice(0, 7)}/${randomUUID()}${est}`;
}
