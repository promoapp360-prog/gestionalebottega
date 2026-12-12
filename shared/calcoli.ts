// Tutti i calcoli del gestionale: funzioni pure, testate con vitest (calcoli.test.ts).

type N = number | string | null | undefined;

/** Converte in numero (accetta "1.234,56", "1234.56", null). Vuoto → null. */
export function num(v: N): number | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  let s = String(v).trim().replace(/\s|€/g, "");
  if (s === "") return null;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
const n0 = (v: N) => num(v) ?? 0;

export const arrotonda = (v: number, decimali = 2) => {
  const f = 10 ** decimali;
  return Math.round((v + Number.EPSILON) * f) / f;
};

// ---------- stanze ----------
export interface StanzaMisure {
  latoA?: N; latoB?: N; altezza?: N;
  mqPavimento?: N; mqPareti?: N; mqPavSoffitto?: N; mlBattiscopa?: N;
}
export interface StanzaCalcolata { mqPavimento: number; mqPareti: number; mqPavSoffitto: number; mlBattiscopa: number }

export function calcolaStanza(s: StanzaMisure): StanzaCalcolata {
  const a = n0(s.latoA), b = n0(s.latoB), h = n0(s.altezza);
  const calcolato = {
    mqPavimento: a * b,
    mqPareti: 2 * (a + b) * h,
    mqPavSoffitto: 2 * a * b,
    mlBattiscopa: 2 * (a + b),
  };
  return {
    mqPavimento: arrotonda(num(s.mqPavimento) ?? calcolato.mqPavimento),
    mqPareti: arrotonda(num(s.mqPareti) ?? calcolato.mqPareti),
    mqPavSoffitto: arrotonda(num(s.mqPavSoffitto) ?? calcolato.mqPavSoffitto),
    mlBattiscopa: arrotonda(num(s.mlBattiscopa) ?? calcolato.mlBattiscopa),
  };
}

export function totaliStanze(stanze: StanzaMisure[]): StanzaCalcolata {
  return stanze.map(calcolaStanza).reduce(
    (t, s) => ({
      mqPavimento: arrotonda(t.mqPavimento + s.mqPavimento),
      mqPareti: arrotonda(t.mqPareti + s.mqPareti),
      mqPavSoffitto: arrotonda(t.mqPavSoffitto + s.mqPavSoffitto),
      mlBattiscopa: arrotonda(t.mlBattiscopa + s.mlBattiscopa),
    }),
    { mqPavimento: 0, mqPareti: 0, mqPavSoffitto: 0, mlBattiscopa: 0 },
  );
}

// ---------- misure parziali e infissi ----------
export interface RigaMisura { simili?: N; lunghezza?: N; larghezza?: N; altezza?: N }

/** Σ (simili × lunghezza × larghezza × altezza); i fattori vuoti valgono 1. Una riga tutta vuota vale 0. */
export function quantitaDaMisure(righe: RigaMisura[]): number {
  let tot = 0;
  for (const r of righe) {
    const f = [r.simili, r.lunghezza, r.larghezza, r.altezza].map(num);
    if (f.every((x) => x === null)) continue;
    tot += f.reduce<number>((p, x) => p * (x ?? 1), 1);
  }
  return arrotonda(tot, 3);
}

export function mqInfisso(larghezza: N, altezza: N): number {
  return arrotonda(n0(larghezza) * n0(altezza), 3);
}
export function mqFatturatiInfisso(larghezza: N, altezza: N, minimo: N): number {
  return Math.max(mqInfisso(larghezza, altezza), n0(minimo));
}

// ---------- preventivo ----------
export function totaleVoce(prezzo: N, quantita: N): number {
  return arrotonda(n0(prezzo) * n0(quantita));
}

/** Prezzo unitario mostrato al cliente: già comprensivo della maggiorazione interna. */
export function prezzoCliente(prezzo: N, maggiorazionePerc: N): number {
  return arrotonda(n0(prezzo) * (1 + n0(maggiorazionePerc) / 100));
}

export interface VoceRiepilogo { prezzo: N; quantita: N; prezzoSub?: N; tipo?: string }
export interface Riepilogo {
  imponibile: number; sconto: number; imponibileScontato: number; iva: number; totale: number;
  costoSubappalto: number; margine: number; marginePerc: number;
}

export function riepilogoPreventivo(
  voci: VoceRiepilogo[],
  opz: { maggiorazione?: N; sconto?: N; iva?: N },
): Riepilogo {
  const valide = voci.filter((v) => (v.tipo ?? "voce") === "voce");
  const imponibile = arrotonda(valide.reduce((t, v) => t + totaleVoce(prezzoCliente(v.prezzo, opz.maggiorazione), v.quantita), 0));
  const sconto = arrotonda(imponibile * n0(opz.sconto) / 100);
  const imponibileScontato = arrotonda(imponibile - sconto);
  const iva = arrotonda(imponibileScontato * n0(opz.iva) / 100);
  const totale = arrotonda(imponibileScontato + iva);
  const costoSubappalto = arrotonda(valide.reduce((t, v) => t + totaleVoce(v.prezzoSub, v.quantita), 0));
  const margine = arrotonda(imponibileScontato - costoSubappalto);
  const marginePerc = imponibileScontato ? arrotonda((margine / imponibileScontato) * 100) : 0;
  return { imponibile, sconto, imponibileScontato, iva, totale, costoSubappalto, margine, marginePerc };
}

// ---------- prezzario ----------
export function marginePrezzario(prezzo: N, prezzoSub: N): number {
  return arrotonda(n0(prezzo) - n0(prezzoSub));
}
export function ricaricoDaPrezzi(prezzo: N, prezzoSub: N): number | null {
  const sub = num(prezzoSub);
  if (!sub) return null;
  return arrotonda(((n0(prezzo) - sub) / sub) * 100);
}
export function prezzoDaRicarico(prezzoSub: N, ricaricoPerc: N): number {
  return arrotonda(n0(prezzoSub) * (1 + n0(ricaricoPerc) / 100));
}

// ---------- operai ----------
export const ORE_MENSILI = 173;
export function tariffeOperaio(stipendioLordo: N, maggiorazioneStraordinari: N = 25) {
  const oraria = arrotonda(n0(stipendioLordo) / ORE_MENSILI);
  return {
    oraria,
    giornaliera: arrotonda(oraria * 8),
    straordinario: arrotonda(oraria * (1 + n0(maggiorazioneStraordinari) / 100)),
  };
}

/** Ore ordinarie e straordinari: oltre 8 ore al giorno sono straordinario. */
export function oreGiorno(ore: N) {
  const o = n0(ore);
  return { ordinarie: Math.min(o, 8), straordinarie: Math.max(o - 8, 0) };
}

// ---------- rate ----------
export function importoRata(importoAppalto: N, percentuale: N): number {
  return arrotonda(n0(importoAppalto) * n0(percentuale) / 100);
}
export function controllaPercentuali(percentuali: N[]): { somma: number; ok: boolean } {
  const somma = arrotonda(percentuali.reduce<number>((t, p) => t + n0(p), 0));
  return { somma, ok: Math.abs(somma - 100) < 0.005 };
}

// ---------- cantiere ----------
export interface DatiEconomici {
  importoOpere: N; importoMateriali: N;
  varianti: { importo: N; approvata: boolean; gruppo?: string }[];
  costi: { previsto: N; effettivo: N; pagato: boolean; gruppo?: string }[];
  rate: { importo: N; pagata: boolean }[];
}

export function economiaCantiere(d: DatiEconomici) {
  const varApprovate = d.varianti.filter((v) => v.approvata);
  const totVarianti = arrotonda(varApprovate.reduce((t, v) => t + n0(v.importo), 0));
  const appalto = arrotonda(n0(d.importoOpere) + n0(d.importoMateriali));
  const importoAggiornato = arrotonda(appalto + totVarianti);
  const costiPrevisti = arrotonda(d.costi.reduce((t, c) => t + n0(c.previsto), 0));
  const costiPagati = arrotonda(d.costi.filter((c) => c.pagato).reduce((t, c) => t + n0(c.effettivo || c.previsto), 0));
  const incassato = arrotonda(d.rate.filter((r) => r.pagata).reduce((t, r) => t + n0(r.importo), 0));
  const utilePrevisto = arrotonda(importoAggiornato - costiPrevisti);
  const utileRealizzato = arrotonda(incassato - costiPagati);
  const perc = (u: number, imp: number) => (imp ? arrotonda((u / imp) * 100) : 0);

  // margine per gruppo: le varianti senza gruppo contano come opere
  const ricaviGruppo = (g: string) =>
    (g === "materiali" ? n0(d.importoMateriali) : n0(d.importoOpere)) +
    varApprovate.filter((v) => (v.gruppo ?? "opere") === g).reduce((t, v) => t + n0(v.importo), 0);
  const costiGruppo = (g: string) => d.costi.filter((c) => (c.gruppo ?? "opere") === g).reduce((t, c) => t + n0(c.previsto), 0);
  const margineMateriali = arrotonda(ricaviGruppo("materiali") - costiGruppo("materiali"));
  const margineOpere = arrotonda(ricaviGruppo("opere") - costiGruppo("opere"));

  return {
    appalto, totVarianti, importoAggiornato, costiPrevisti, costiPagati, incassato,
    utilePrevisto, utileRealizzato,
    marginePrevistoPerc: perc(utilePrevisto, importoAggiornato),
    margineRealizzatoPerc: perc(utileRealizzato, incassato),
    margineMateriali, margineMaterialiPerc: perc(margineMateriali, ricaviGruppo("materiali")),
    margineOpere, margineOperePerc: perc(margineOpere, ricaviGruppo("opere")),
    margineTotale: utilePrevisto, margineTotalePerc: perc(utilePrevisto, importoAggiornato),
  };
}

// ---------- date ----------
const MS_GIORNO = 86_400_000;
/** "AAAA-MM-GG" → giorni dal 1970 (in UTC, senza problemi di ora legale). */
export function giorniEpoch(d: string): number {
  const [y, m, g] = d.slice(0, 10).split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, g) / MS_GIORNO);
}
export function differenzaGiorni(da: string, a: string): number {
  return giorniEpoch(a) - giorniEpoch(da);
}
export function aggiungiGiorni(d: string, giorni: number): string {
  const t = new Date((giorniEpoch(d) + giorni) * MS_GIORNO);
  return t.toISOString().slice(0, 10);
}
/** Data di oggi a Roma, "AAAA-MM-GG". */
export function oggiRoma(adesso: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit" }).format(adesso);
}

export interface Fase { inizioPrevisto?: string | null; finePrevista?: string | null; fineEffettiva?: string | null; percentuale: N }

/** Media delle percentuali delle fasi pesata sulla durata prevista (fasi senza date pesano 1 giorno). */
export function avanzamentoCantiere(fasi: Fase[]): number {
  if (!fasi.length) return 0;
  let peso = 0, somma = 0;
  for (const f of fasi) {
    const durata = f.inizioPrevisto && f.finePrevista ? Math.max(differenzaGiorni(f.inizioPrevisto, f.finePrevista) + 1, 1) : 1;
    peso += durata;
    somma += durata * Math.min(Math.max(n0(f.percentuale), 0), 100);
  }
  return arrotonda(somma / peso, 0);
}

/** Giorni di ritardo = (fine effettiva o oggi) − fine prevista, se positivo. */
export function giorniRitardo(finePrevista: string | null | undefined, fineEffettiva: string | null | undefined, oggi: string): number {
  if (!finePrevista) return 0;
  const riferimento = fineEffettiva || oggi;
  return Math.max(differenzaGiorni(finePrevista, riferimento), 0);
}

// ---------- costi fissi ----------
export const FREQUENZE = ["settimanale", "mensile", "bimestrale", "trimestrale", "semestrale", "annuale"] as const;
export type Frequenza = (typeof FREQUENZE)[number];

export function equivalenteMensile(importo: N, frequenza: string): number {
  const i = n0(importo);
  const f: Record<string, number> = {
    settimanale: (i * 52) / 12, mensile: i, bimestrale: i / 2, trimestrale: i / 3, semestrale: i / 6, annuale: i / 12,
  };
  return arrotonda(f[frequenza] ?? i);
}

/** Mesi ("AAAA-MM") nei quali un costo fisso va pagato, in un intervallo. */
export function mesiPagamentoCosto(frequenza: string, dataInizio: string | null | undefined, daMese: string, mesi: number): string[] {
  const passo: Record<string, number> = { mensile: 1, bimestrale: 2, trimestrale: 3, semestrale: 6, annuale: 12, settimanale: 1 };
  const p = passo[frequenza] ?? 1;
  const inizio = (dataInizio || `${daMese}-01`).slice(0, 7);
  const [iy, im] = inizio.split("-").map(Number);
  const out: string[] = [];
  const [y0, m0] = daMese.split("-").map(Number);
  for (let k = 0; k < mesi; k++) {
    const y = y0 + Math.floor((m0 - 1 + k) / 12);
    const m = ((m0 - 1 + k) % 12) + 1;
    const diff = (y - iy) * 12 + (m - im);
    if (diff >= 0 && diff % p === 0) out.push(`${y}-${String(m).padStart(2, "0")}`);
  }
  return out;
}

// ---------- scadenze ----------
export type StatoScadenza = "ok" | "entro60" | "entro30" | "scaduto";
export function statoScadenza(data: string | null | undefined, oggi: string): StatoScadenza {
  if (!data) return "ok";
  const g = differenzaGiorni(oggi, data);
  if (g < 0) return "scaduto";
  if (g <= 30) return "entro30";
  if (g <= 60) return "entro60";
  return "ok";
}
export const GIORNI_DURC = 120;
export function scadenzaDurc(emissione: string): string {
  return aggiungiGiorni(emissione, GIORNI_DURC);
}

// ---------- numerazione ----------
export interface Numerazione { prefisso?: string; cifre?: number; conAnno?: boolean }
export function formattaNumero(n: number, cfg: Numerazione, anno: number): string {
  const corpo = String(n).padStart(cfg.cifre ?? 4, "0");
  const pre = cfg.prefisso ?? "PRV-";
  return cfg.conAnno ? `${pre}${anno}-${corpo}` : `${pre}${corpo}`;
}

// ---------- riconciliazione ----------
/** Punteggio di somiglianza tra movimento e rata/fattura: più basso è migliore; null se l'importo non torna. */
export function punteggioAbbinamento(importoMov: number, dataMov: string, importo: number, data: string | null): number | null {
  if (Math.abs(Math.abs(importoMov) - Math.abs(importo)) > 0.01) return null;
  return data ? Math.abs(differenzaGiorni(data, dataMov)) : 999;
}
