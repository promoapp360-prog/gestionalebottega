// Formati italiani: date gg/mm/aaaa, importi 1.234,56 €.

const fmtEuro = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtNum = (dec: number) => new Intl.NumberFormat("it-IT", { minimumFractionDigits: 0, maximumFractionDigits: dec });

export function euro(v: number | string | null | undefined): string {
  const n = typeof v === "string" ? Number(v) : v;
  if (n === null || n === undefined || !Number.isFinite(n)) return "";
  // formato fisso "1.234,56 €" (Intl non mette il punto delle migliaia sotto 10.000)
  return fmtEuro.format(n).replace(/ /g, " ").replace(/^(-?)(\d{4})(,)/, (_, s, d, c) => `${s}${d[0]}.${d.slice(1)}${c}`);
}

export function numero(v: number | string | null | undefined, decimali = 2): string {
  const n = typeof v === "string" ? Number(v) : v;
  if (n === null || n === undefined || !Number.isFinite(n)) return "";
  return fmtNum(decimali).format(n).replace(/^(-?)(\d{4})(,|$)/, (_, s, d, c) => `${s}${d[0]}.${d.slice(1)}${c}`);
}

export function perc(v: number | string | null | undefined): string {
  const s = numero(v, 2);
  return s === "" ? "" : `${s}%`;
}

/** "AAAA-MM-GG" (o Date/ISO) → "gg/mm/aaaa" */
export function data(v: string | Date | null | undefined): string {
  if (!v) return "";
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const [y, m, d] = v.split("-");
    return `${d}/${m}/${y}`;
  }
  const d = typeof v === "string" ? new Date(v) : v;
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", day: "2-digit", month: "2-digit", year: "numeric" }).format(d);
}

export function dataOra(v: string | Date | null | undefined): string {
  if (!v) return "";
  const d = typeof v === "string" ? new Date(v) : v;
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("it-IT", {
    timeZone: "Europe/Rome", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
  }).format(d);
}

const MESI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];
/** "AAAA-MM" → "marzo 2026" */
export function mese(v: string): string {
  const [y, m] = v.split("-").map(Number);
  return `${MESI[m - 1]} ${y}`;
}
export const NOMI_MESI = MESI;

export function nomeCliente(c: { tipo?: string | null; nome?: string | null; cognome?: string | null; ragioneSociale?: string | null } | null | undefined): string {
  if (!c) return "";
  if (c.tipo === "societa") return c.ragioneSociale || "";
  return [c.nome, c.cognome].filter(Boolean).join(" ") || c.ragioneSociale || "";
}

export function indirizzo(c: { via?: string | null; civico?: string | null; cap?: string | null; citta?: string | null } | null | undefined): string {
  if (!c) return "";
  const riga1 = [c.via, c.civico].filter(Boolean).join(" ");
  const riga2 = [c.cap, c.citta].filter(Boolean).join(" ");
  return [riga1, riga2].filter(Boolean).join(", ");
}
