// Punto di aggancio per un futuro servizio di fatturazione elettronica (punto 7 della specifica).
// Oggi si usa l'implementazione "manuale": le fatture si scrivono nel registro (o si importano da file)
// e si trasmettono al Sistema di Interscambio con il programma di fatturazione abituale.
// Per collegare un servizio esterno basta scrivere un'altra classe che implementa ServizioFatturazione
// e restituirla da servizioFatturazione(): il resto del gestionale non cambia.
import type { schema } from "../db";

export type Fattura = typeof schema.fatture.$inferSelect;

/** Dati di una fattura arrivata da fuori (file Excel/CSV oggi, servizio esterno domani). */
export interface FatturaImportata {
  tipo: "emessa" | "ricevuta";
  numero: string;
  data: string; // AAAA-MM-GG
  soggetto?: string | null;
  imponibile?: number | null;
  iva?: number | null;
  totale?: number | null;
  scadenza?: string | null;
  pagata?: boolean;
  idEsterno?: string | null;
  note?: string | null;
}

export interface EsitoInvio {
  /** identificativo assegnato dal servizio (o scritto a mano: numero SDI, protocollo…) */
  idEsterno: string | null;
  stato: "registrata" | "inviata" | "errore";
  messaggio: string;
}

export interface ServizioFatturazione {
  nome: string;
  manuale: boolean;
  descrizione: string;
  /** Trasmette una fattura emessa. */
  inviaFattura(f: Fattura, opz?: { idEsterno?: string | null }): Promise<EsitoInvio>;
  /** Normalizza e controlla le fatture da importare; scarta quelle non valide. */
  importaFatture(righe: Partial<FatturaImportata>[]): Promise<{ valide: FatturaImportata[]; scartate: { riga: number; motivo: string }[] }>;
}

const arrot = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const numero = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  let s = String(v).trim().replace(/\s|€/g, "");
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};

class FatturazioneManuale implements ServizioFatturazione {
  nome = "Registro manuale";
  manuale = true;
  descrizione =
    "Le fatture si registrano qui a mano o si importano da un file Excel/CSV esportato dal programma di fatturazione. " +
    "La trasmissione allo SDI si fa con il proprio programma; qui si può annotare il numero o protocollo assegnato.";

  async inviaFattura(f: Fattura, opz: { idEsterno?: string | null } = {}): Promise<EsitoInvio> {
    const id = (opz.idEsterno ?? "").trim() || f.idEsterno || null;
    return {
      idEsterno: id,
      stato: "registrata",
      messaggio: id
        ? `Fattura ${f.numero} segnata come trasmessa (riferimento ${id}).`
        : `Fattura ${f.numero} registrata. Trasmettila con il tuo programma di fatturazione e annota qui il numero assegnato.`,
    };
  }

  async importaFatture(righe: Partial<FatturaImportata>[]) {
    const valide: FatturaImportata[] = [];
    const scartate: { riga: number; motivo: string }[] = [];
    righe.forEach((r, i) => {
      const tipo = String(r.tipo ?? "").toLowerCase().startsWith("r") ? "ricevuta" : String(r.tipo ?? "").toLowerCase().startsWith("e") ? "emessa" : null;
      const numeroF = String(r.numero ?? "").trim();
      const data = typeof r.data === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.data) ? r.data : null;
      if (!tipo) return scartate.push({ riga: i + 1, motivo: "Tipo mancante (emessa o ricevuta)" });
      if (!numeroF) return scartate.push({ riga: i + 1, motivo: "Numero mancante" });
      if (!data) return scartate.push({ riga: i + 1, motivo: "Data mancante o non valida" });
      const imponibile = numero(r.imponibile) ?? 0;
      const iva = numero(r.iva) ?? 0;
      const totale = numero(r.totale) ?? arrot(imponibile + iva);
      valide.push({
        tipo, numero: numeroF, data,
        soggetto: r.soggetto ? String(r.soggetto).trim() : null,
        imponibile: arrot(imponibile), iva: arrot(iva), totale: arrot(totale),
        scadenza: typeof r.scadenza === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.scadenza) ? r.scadenza : null,
        pagata: r.pagata === true || ["si", "sì", "true", "1", "x"].includes(String(r.pagata ?? "").trim().toLowerCase()),
        idEsterno: r.idEsterno ? String(r.idEsterno).trim() : null,
        note: r.note ? String(r.note) : null,
      });
    });
    return { valide, scartate };
  }
}

let servizio: ServizioFatturazione | null = null;
/** Il servizio in uso. Oggi sempre quello manuale. */
export function servizioFatturazione(): ServizioFatturazione {
  if (!servizio) servizio = new FatturazioneManuale();
  return servizio;
}

export async function inviaFattura(f: Fattura, opz?: { idEsterno?: string | null }) {
  return servizioFatturazione().inviaFattura(f, opz);
}
export async function importaFatture(righe: Partial<FatturaImportata>[]) {
  return servizioFatturazione().importaFatture(righe);
}
