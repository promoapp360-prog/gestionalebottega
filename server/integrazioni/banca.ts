// Punto di aggancio per i movimenti bancari.
// Oggi i movimenti arrivano da un file (CSV/Excel) scaricato dall'home banking e caricato a mano:
// è la "FonteBanca" da file. In futuro basterà scrivere un'altra FonteBanca (es. collegamento
// automatico PSD2/open banking) che restituisce gli stessi MovimentoBanca: il resto della Cassa
// (scarto dei doppioni, salvataggio, riconciliazione) non cambia.
import { createHash } from "crypto";
import { arrotonda, num } from "../../shared/calcoli";

/** Movimento normalizzato, indipendente dalla provenienza. importo > 0 entrata, < 0 uscita. */
export interface MovimentoBanca {
  data: string; // aaaa-mm-gg
  descrizione: string;
  importo: number;
  categoria?: string | null;
}

export interface RisultatoLettura {
  movimenti: MovimentoBanca[];
  scartati: { riga: number; motivo: string }[];
}

/** Una sorgente di movimenti bancari. */
export interface FonteBanca {
  /** nome leggibile, finisce nella cronologia */
  nome: string;
  /** legge i movimenti (eventualmente in un intervallo di date) */
  leggiMovimenti(opz?: { da?: string; a?: string }): Promise<RisultatoLettura>;
}

/** Riga di un file già abbinata alle colonne dall'utente (ImportaFile sul client). */
export interface RigaFileBanca {
  data?: string | null;
  descrizione?: string | null;
  importo?: number | string | null;
  dare?: number | string | null; // addebiti (uscite)
  avere?: number | string | null; // accrediti (entrate)
  categoria?: string | null;
}

const DATA = /^\d{4}-\d{2}-\d{2}$/;

/** Converte gg/mm/aaaa, gg.mm.aa, aaaa-mm-gg in aaaa-mm-gg. */
export function normalizzaData(v: string | null | undefined): string | null {
  const t = (v ?? "").trim();
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = t.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})/);
  if (m) return `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return null;
}

function valida(d: string): boolean {
  if (!DATA.test(d)) return false;
  const [y, m, g] = d.split("-").map(Number);
  const x = new Date(Date.UTC(y, m - 1, g));
  return x.getUTCFullYear() === y && x.getUTCMonth() === m - 1 && x.getUTCDate() === g && y > 1990 && y < 2100;
}

/** Implementazione usata oggi: i movimenti vengono da un file della banca. */
export function fonteDaFile(righe: RigaFileBanca[], nomeFile = "file della banca"): FonteBanca {
  return {
    nome: `Importazione da ${nomeFile}`,
    async leggiMovimenti(opz) {
      const movimenti: MovimentoBanca[] = [];
      const scartati: RisultatoLettura["scartati"] = [];
      righe.forEach((r, i) => {
        const n = i + 1;
        const data = normalizzaData(r.data ?? "");
        if (!data || !valida(data)) return scartati.push({ riga: n, motivo: "data mancante o non valida" });
        let importo: number | null = null;
        const imp = num(r.importo as any);
        const dare = num(r.dare as any);
        const avere = num(r.avere as any);
        if (imp !== null) importo = imp;
        else if (dare !== null || avere !== null) importo = Math.abs(avere ?? 0) - Math.abs(dare ?? 0);
        if (importo === null || !Number.isFinite(importo)) return scartati.push({ riga: n, motivo: "importo mancante" });
        importo = arrotonda(importo);
        if (importo === 0) return scartati.push({ riga: n, motivo: "importo zero" });
        if (Math.abs(importo) >= 1e10) return scartati.push({ riga: n, motivo: "importo non valido" });
        if (opz?.da && data < opz.da) return;
        if (opz?.a && data > opz.a) return;
        movimenti.push({
          data,
          descrizione: String(r.descrizione ?? "").replace(/\s+/g, " ").trim().slice(0, 500),
          importo,
          categoria: r.categoria ? String(r.categoria).trim().slice(0, 100) : null,
        });
      });
      return { movimenti, scartati };
    },
  };
}

/**
 * Impronta di un movimento: hash di conto + data + importo + descrizione (normalizzata).
 * "occorrenza" distingue movimenti identici nello stesso giorno (es. due caffè uguali):
 * il secondo ha occorrenza 2 e così via, così reimportare lo stesso estratto non crea doppioni
 * ma due movimenti davvero uguali restano entrambi.
 */
export function impronta(contoId: number, m: Pick<MovimentoBanca, "data" | "importo" | "descrizione">, occorrenza = 1): string {
  const descr = (m.descrizione ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  const base = `${contoId}|${m.data}|${arrotonda(Number(m.importo)).toFixed(2)}|${descr}${occorrenza > 1 ? `|#${occorrenza}` : ""}`;
  return createHash("sha256").update(base).digest("hex").slice(0, 40);
}

/** Assegna a ogni movimento la sua impronta, contando le ripetizioni identiche nel lotto. */
export function improntePerLotto(contoId: number, movimenti: MovimentoBanca[]): string[] {
  const conta = new Map<string, number>();
  return movimenti.map((m) => {
    const chiave = impronta(contoId, m);
    const n = (conta.get(chiave) ?? 0) + 1;
    conta.set(chiave, n);
    return impronta(contoId, m, n);
  });
}
