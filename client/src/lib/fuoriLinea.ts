// Lavoro senza connessione.
// - gli ultimi dati visti restano sul dispositivo e si riaprono subito, anche senza rete;
// - i salvataggi semplici fatti senza rete entrano in una coda e partono da soli al ritorno della connessione;
// - i sopralluoghi tengono una bozza locale (vedi pages/pratiche/Sopralluogo.tsx).
import { useSyncExternalStore } from "react";
import { dehydrate, hydrate, onlineManager, type QueryClient } from "@tanstack/react-query";
import { deposito } from "./deposito";
import { bersaglio, unisci, type ParteModulo, type VoceCoda } from "./coda-regole";

declare const __VERSIONE__: string;
const VERSIONE = typeof __VERSIONE__ === "string" ? __VERSIONE__ : "sviluppo";
const DURATA_CACHE = 7 * 24 * 60 * 60 * 1000;
const MAX_TENTATIVI = 5;

let qc: QueryClient | null = null;

// ---------- stato mostrato all'utente ----------
export interface StatoRete { inRete: boolean; inAttesa: number; fallite: VoceCoda[]; invio: boolean }
let stato: StatoRete = { inRete: true, inAttesa: 0, fallite: [], invio: false };
const ascoltatori = new Set<() => void>();
function imposta(p: Partial<StatoRete>) {
  stato = { ...stato, ...p };
  ascoltatori.forEach((f) => f());
}
export function useRete(): StatoRete {
  return useSyncExternalStore((f) => (ascoltatori.add(f), () => ascoltatori.delete(f)), () => stato);
}

const utenteId = (): number | null => (qc?.getQueryData<{ id: number } | null>(["io"]) ?? null)?.id ?? null;

async function aggiornaConteggi() {
  try {
    const uid = utenteId();
    const voci = (await deposito.tutti<VoceCoda>("coda")).filter((v) => v.utenteId === uid);
    const bozze = (await deposito.chiavi("bozze")).filter((k) => String(k).startsWith(`${uid}:`)).length;
    imposta({ inAttesa: voci.filter((v) => !v.errore).length + bozze, fallite: voci.filter((v) => v.errore) });
  } catch {
    /* deposito non disponibile */
  }
}

// ---------- rete ----------
let controllo: ReturnType<typeof setInterval> | null = null;

/** Chiamata da ogni richiesta: dice se il server è stato raggiunto oppure no. */
export function segnaRete(raggiunto: boolean) {
  if (raggiunto !== onlineManager.isOnline()) onlineManager.setOnline(raggiunto);
}

async function provaRete() {
  try {
    const r = await fetch("/api/health", { cache: "no-store" });
    if (r.ok) segnaRete(true);
  } catch {
    segnaRete(false);
  }
}

// ---------- dati salvati sul dispositivo ----------
async function ripristinaDati(client: QueryClient) {
  try {
    const s = await deposito.leggi<{ versione: string; il: number; stato: any }>("cache", "dati");
    if (s && s.versione === VERSIONE && Date.now() - s.il < DURATA_CACHE) hydrate(client, s.stato);
  } catch {
    /* si parte senza dati salvati */
  }
}

function tieniDati(client: QueryClient) {
  let t: ReturnType<typeof setTimeout> | null = null;
  const scrivi = () => {
    t = null;
    if (!utenteId()) return;
    const s = dehydrate(client, { shouldDehydrateQuery: (q) => q.state.status === "success" });
    deposito.scrivi("cache", { versione: VERSIONE, il: Date.now(), stato: s }, "dati").catch(() => {});
  };
  client.getQueryCache().subscribe((e) => {
    if (e.type !== "updated" || e.action.type !== "success") return;
    if (!t) t = setTimeout(scrivi, 1000);
  });
  window.addEventListener("pagehide", () => t && (clearTimeout(t), scrivi()));
}

/** All'uscita o a sessione scaduta: sul dispositivo non devono restare dati leggibili. */
export function dimenticaDati() {
  return deposito.svuota("cache").catch(() => {});
}

// ---------- coda delle modifiche ----------
export class InCoda extends Error {
  inCoda = true;
  stato = 0;
  constructor() {
    super("Sei senza connessione: la modifica è salvata su questo dispositivo e partirà da sola appena torna la rete. Puoi chiudere e continuare.");
  }
}

function suDispositivo(corpo: unknown): { corpo?: unknown; modulo?: ParteModulo[] } {
  if (!(corpo instanceof FormData)) return { corpo };
  const modulo: ParteModulo[] = [];
  corpo.forEach((v, k) => modulo.push(typeof v === "string" ? [k, v] : [k, v, v.name]));
  return { modulo };
}

function daDispositivo(v: VoceCoda): { body?: BodyInit; headers: Record<string, string> } {
  const headers: Record<string, string> = { "X-Richiesta-Id": v.rid };
  if (v.modulo) {
    const fd = new FormData();
    for (const [k, val, nome] of v.modulo) typeof val === "string" ? fd.append(k, val) : fd.append(k, val, nome);
    return { body: fd, headers };
  }
  if (v.corpo === undefined) return { headers };
  headers["Content-Type"] = "application/json";
  return { body: JSON.stringify(v.corpo), headers };
}

/** Mostra subito la modifica negli elenchi e nelle schede già caricati, in attesa dell'invio. */
function applicaSubito(metodo: string, url: string, corpo: unknown) {
  if (!qc || (metodo !== "PATCH" && metodo !== "DELETE")) return;
  const { nome, id } = bersaglio(url);
  if (!nome || id === null || !/^\/api\/[a-z_]+\/\d+$/.test(url.split("?")[0])) return;
  const dati = corpo && typeof corpo === "object" && !(corpo instanceof FormData) ? (corpo as Record<string, unknown>) : {};
  const sua = (k: unknown) => k === nome || (typeof k === "string" && k.startsWith(`/api/${nome}`));
  try {
    qc.setQueriesData({ predicate: (q) => sua(q.queryKey[0]) }, (v: any) => {
      if (!v || typeof v !== "object") return v;
      if (Array.isArray(v.righe)) {
        return metodo === "DELETE"
          ? { ...v, righe: v.righe.filter((r: any) => r?.id !== id), totale: typeof v.totale === "number" ? Math.max(0, v.totale - (v.righe.some((r: any) => r?.id === id) ? 1 : 0)) : v.totale }
          : { ...v, righe: v.righe.map((r: any) => (r?.id === id ? { ...r, ...dati } : r)) };
      }
      return metodo === "PATCH" && v.id === id ? { ...v, ...dati } : v;
    });
  } catch {
    /* solo estetica: se non riesce, i dati si aggiornano all'invio */
  }
}

/** Mette in coda una modifica che non è partita per mancanza di rete. */
export async function accoda(metodo: VoceCoda["metodo"], url: string, corpo: unknown, rid: string): Promise<boolean> {
  const uid = utenteId();
  if (!uid) return false;
  try {
    const nuova: VoceCoda = { utenteId: uid, metodo, url, rid, creata: Date.now(), tentativi: 0, ...suDispositivo(corpo) };
    const { togli, scrivi } = unisci(await deposito.tutti<VoceCoda>("coda"), nuova);
    for (const id of togli) await deposito.togli("coda", id);
    if (scrivi) await deposito.scrivi("coda", scrivi);
    applicaSubito(metodo, url, corpo);
    await aggiornaConteggi();
    return true;
  } catch {
    return false; // deposito non disponibile: la modifica non si può conservare
  }
}

export const nuovoRid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`);

// ---------- bozze dei sopralluoghi ----------
const aperte = new Map<number, number>();
const chiaveBozza = (praticaId: number) => `${utenteId()}:${praticaId}`;
export const bozze = {
  /** La pagina aperta gestisce da sola la propria bozza: l'invio in sottofondo la lascia stare. */
  apri: (praticaId: number) => void aperte.set(praticaId, (aperte.get(praticaId) ?? 0) + 1),
  /** Alla chiusura della pagina: finito il suo ultimo salvataggio, ciò che resta passa all'invio in sottofondo. */
  chiudi: (praticaId: number, ultimoSalvataggio: Promise<unknown>) => {
    ultimoSalvataggio.catch(() => {}).then(() => {
      const n = (aperte.get(praticaId) ?? 1) - 1;
      if (n > 0) aperte.set(praticaId, n);
      else aperte.delete(praticaId);
      sincronizza();
    });
  },
  leggi: (praticaId: number) => deposito.leggi<any>("bozze", chiaveBozza(praticaId)).catch(() => undefined),
  /** "silenziosa": scritta prima di ogni salvataggio, per non perdere nulla se l'app viene chiusa a metà. */
  salva: (praticaId: number, dati: unknown, silenziosa = false) =>
    deposito.scrivi("bozze", dati, chiaveBozza(praticaId)).then(() => (silenziosa ? undefined : aggiornaConteggi())).catch(() => {}),
  togli: (praticaId: number) => deposito.togli("bozze", chiaveBozza(praticaId)).then(aggiornaConteggi).catch(() => {}),
};

// ---------- invio ----------
let giro: Promise<void> | null = null;

/** Invia ciò che è in attesa. Più chiamate insieme fanno un solo giro. */
export function sincronizza(): Promise<void> {
  if (!giro) {
    const fai = () => invia().catch(() => {});
    const blocchi = (navigator as any).locks;
    giro = (blocchi ? blocchi.request("bottega-coda", fai) : fai()).finally(() => (giro = null));
  }
  return giro!;
}

/** Se c'è un invio in corso lo aspetta: così una modifica nuova non scavalca quelle in attesa. */
export const attendiInvio = () => giro ?? (stato.inAttesa > 0 && onlineManager.isOnline() ? sincronizza() : Promise.resolve());

export const reteAssente = () => !onlineManager.isOnline();

async function invia() {
  const uid = utenteId();
  if (!uid || !onlineManager.isOnline()) return;
  let inviate = 0;
  let rifiutate = 0;
  imposta({ invio: true });
  try {
    for (;;) {
      const voci = (await deposito.tutti<VoceCoda>("coda")).filter((v) => v.utenteId === uid && !v.errore).sort((a, b) => a.id! - b.id!);
      const v = voci[0];
      if (!v) break;
      let r: Response;
      try {
        r = await fetch(v.url, { method: v.metodo, credentials: "same-origin", ...daDispositivo(v) });
      } catch {
        segnaRete(false);
        return;
      }
      if (r.status === 401) {
        window.dispatchEvent(new Event("sessione-scaduta"));
        return;
      }
      if (r.ok) {
        await deposito.togli("coda", v.id!);
        inviate++;
      } else {
        const dati = await r.json().catch(() => null);
        const temporaneo = r.status >= 500 || r.status === 429;
        const tentativi = v.tentativi + 1;
        if (temporaneo && tentativi < MAX_TENTATIVI) {
          await deposito.scrivi("coda", { ...v, tentativi });
          return; // si riprova al prossimo giro, senza cambiare l'ordine
        }
        await deposito.scrivi("coda", { ...v, tentativi, errore: dati?.errore || (temporaneo ? "Il server non ha risposto." : "Modifica non accettata.") });
        rifiutate++;
      }
      await aggiornaConteggi();
    }
    // bozze dei sopralluoghi rimaste da pagine ormai chiuse
    for (const k of await deposito.chiavi("bozze")) {
      const [u, p] = String(k).split(":").map(Number);
      if (u !== uid || aperte.has(p)) continue;
      const d = await deposito.leggi("bozze", k);
      try {
        const r = await fetch(`/api/pratiche/${p}/sopralluogo`, { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(d) });
        if (r.ok || (r.status >= 400 && r.status < 500 && r.status !== 401 && r.status !== 429)) await deposito.togli("bozze", k);
        if (r.ok) inviate++;
      } catch {
        segnaRete(false);
        return;
      }
    }
  } finally {
    imposta({ invio: false });
    await aggiornaConteggi();
    if (inviate) qc?.invalidateQueries();
    if (inviate || rifiutate) window.dispatchEvent(new CustomEvent("coda-inviata", { detail: { inviate, rifiutate } }));
  }
}

export async function riprova(v: VoceCoda) {
  await deposito.scrivi("coda", { ...v, errore: null, tentativi: 0 }).catch(() => {});
  await aggiornaConteggi();
  return sincronizza();
}

export async function scarta(v: VoceCoda) {
  await deposito.togli("coda", v.id!).catch(() => {});
  await aggiornaConteggi();
  qc?.invalidateQueries();
}

/** Da chiamare una volta all'avvio, prima di mostrare l'app. */
export async function avviaFuoriLinea(client: QueryClient) {
  qc = client;
  imposta({ inRete: onlineManager.isOnline() });
  onlineManager.subscribe((inRete) => {
    imposta({ inRete });
    if (inRete) sincronizza();
    if (!inRete && !controllo) controllo = setInterval(provaRete, 20_000);
    if (inRete && controllo) (clearInterval(controllo), (controllo = null));
  });
  await ripristinaDati(client);
  tieniDati(client);
  await aggiornaConteggi();
  // quando si sa chi è collegato (anche dopo un nuovo accesso) parte l'invio di ciò che aspettava
  let ultimo = utenteId();
  client.getQueryCache().subscribe((e) => {
    if (e.query.queryKey[0] !== "io") return;
    const ora = utenteId();
    if (ora === ultimo) return;
    ultimo = ora;
    aggiornaConteggi().then(() => { if (ora) sincronizza(); });
  });
  // nuovo tentativo periodico per ciò che il server non ha potuto ricevere
  setInterval(() => stato.inAttesa > 0 && sincronizza(), 60_000);
  // all'apertura e ogni volta che si torna sull'app si controlla subito se il server risponde
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && provaRete());
  provaRete().then(sincronizza);
}
