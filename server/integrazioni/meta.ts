// Collegamento diretto a Meta (Facebook / Instagram) per i moduli di contatto delle campagne.
// Meta avvisa il gestionale a ogni modulo compilato (POST /api/meta/webhook); qui si controlla la firma,
// si leggono i dati del contatto dalla Graph API e si traducono nei campi del gestionale.
// Questo file non tocca il database: così le sue funzioni si possono provare da sole.
//
// Secrets (tutti in Replit, mai nel codice):
//   META_APP_SECRET    chiave segreta dell'app Meta: serve a controllare che l'avviso arrivi davvero da Meta
//   META_VERIFY_TOKEN  parola scelta da noi, da riscrivere uguale nella pagina Webhooks di Meta
//   META_PAGE_TOKEN    token di accesso della pagina Facebook (di lunga durata)
import { createHmac, timingSafeEqual } from "crypto";

export const VERSIONE_API = process.env.META_API_VERSION || "v27.0";
// fuori dalla produzione l'indirizzo si può sostituire per le prove con un finto server Meta
const GRAPH = (process.env.NODE_ENV !== "production" && process.env.META_GRAPH_URL) || "https://graph.facebook.com";

export function chiaviMeta() {
  return {
    segretoApp: process.env.META_APP_SECRET?.trim() || "",
    tokenVerifica: process.env.META_VERIFY_TOKEN?.trim() || "",
    tokenPagina: process.env.META_PAGE_TOKEN?.trim() || "",
  };
}

// ---------- firma ----------
/** Controlla l'intestazione X-Hub-Signature-256 ("sha256=<hmac del corpo con la chiave segreta dell'app>"). */
export function firmaValida(corpo: Buffer | undefined, intestazione: string | undefined, segreto: string): boolean {
  if (!corpo || !intestazione || !segreto) return false;
  const m = /^sha256=([0-9a-f]{64})$/i.exec(intestazione.trim());
  if (!m) return false;
  const attesa = createHmac("sha256", segreto).update(corpo).digest();
  const ricevuta = Buffer.from(m[1], "hex");
  return ricevuta.length === attesa.length && timingSafeEqual(ricevuta, attesa);
}

// ---------- avviso in arrivo ----------
export interface AvvisoLead {
  leadId: string;
  moduloId: string | null;
  paginaId: string | null;
  annuncioId: string | null;
  creatoIl: Date | null;
}

const idTesto = (v: unknown): string | null => (typeof v === "string" || typeof v === "number") && String(v).trim() ? String(v).trim() : null;

/** Estrae dal corpo dell'avviso i moduli compilati (campo "leadgen" delle pagine). */
export function avvisiLead(corpo: any): AvvisoLead[] {
  if (!corpo || corpo.object !== "page" || !Array.isArray(corpo.entry)) return [];
  const out: AvvisoLead[] = [];
  const visti = new Set<string>();
  for (const e of corpo.entry) {
    for (const c of Array.isArray(e?.changes) ? e.changes : []) {
      if (c?.field !== "leadgen") continue;
      const leadId = idTesto(c.value?.leadgen_id);
      if (!leadId || !/^\d{1,30}$/.test(leadId) || visti.has(leadId)) continue;
      visti.add(leadId);
      const t = Number(c.value?.created_time);
      out.push({
        leadId,
        moduloId: idTesto(c.value?.form_id),
        paginaId: idTesto(c.value?.page_id) ?? idTesto(e?.id),
        annuncioId: idTesto(c.value?.ad_id),
        creatoIl: Number.isFinite(t) && t > 0 ? new Date(t * 1000) : null,
      });
    }
  }
  return out;
}

// ---------- risposte del modulo ----------
export interface DatiLead {
  nome: string | null;
  cognome: string | null;
  telefono: string | null;
  email: string | null;
  citta: string | null;
  richiesta: string | null;
  risposte: { domanda: string; risposta: string }[];
}

const chiave = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");

// nomi dei campi standard di Meta (in inglese) e le varianti italiane più usate nelle domande personalizzate
const CAMPI: Record<string, "completo" | "nome" | "cognome" | "telefono" | "email" | "citta" | "indirizzo"> = {
  full_name: "completo", nome_e_cognome: "completo", nome_completo: "completo", nome_cognome: "completo",
  first_name: "nome", nome: "nome",
  last_name: "cognome", cognome: "cognome",
  phone_number: "telefono", phone: "telefono", telefono: "telefono", numero_di_telefono: "telefono", cellulare: "telefono", work_phone_number: "telefono",
  email: "email", e_mail: "email", indirizzo_email: "email", work_email: "email",
  city: "citta", citta: "citta", comune: "citta",
  street_address: "indirizzo", zip_code: "indirizzo", post_code: "indirizzo", province: "indirizzo", state: "indirizzo", country: "indirizzo",
};

/** "che_tipo_di_lavoro_ti_serve?" → "Che tipo di lavoro ti serve?" */
export function domandaLeggibile(nome: string): string {
  const t = nome.replace(/_+/g, " ").replace(/\s+/g, " ").trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : nome;
}

/** Traduce field_data di Meta nei campi del contatto. Le domande personalizzate finiscono nella richiesta. */
export function leggiRisposte(fieldData: unknown): DatiLead {
  const d: DatiLead = { nome: null, cognome: null, telefono: null, email: null, citta: null, richiesta: null, risposte: [] };
  let completo: string | null = null;
  const altre: string[] = [];
  for (const f of Array.isArray(fieldData) ? fieldData : []) {
    const nome = typeof f?.name === "string" ? f.name : "";
    const valore = (Array.isArray(f?.values) ? f.values : []).map((v: unknown) => String(v ?? "").trim()).filter(Boolean).join(", ").slice(0, 2000);
    if (!nome || !valore) continue;
    const domanda = domandaLeggibile(nome).slice(0, 300);
    d.risposte.push({ domanda, risposta: valore });
    const tipo = CAMPI[chiave(nome)];
    if (tipo === "completo") completo ??= valore;
    else if (tipo === "nome") d.nome ??= valore;
    else if (tipo === "cognome") d.cognome ??= valore;
    else if (tipo === "telefono") d.telefono ??= valore;
    else if (tipo === "email") d.email ??= valore.toLowerCase();
    else if (tipo === "citta") d.citta ??= valore;
    else if (tipo !== "indirizzo") altre.push(`${domanda}: ${valore}`);
  }
  if (completo && !d.nome && !d.cognome) {
    const parti = completo.split(/\s+/);
    d.nome = parti[0];
    d.cognome = parti.slice(1).join(" ") || null;
  }
  d.richiesta = altre.join("\n") || null;
  return d;
}

/** Solo cifre, senza prefisso internazionale italiano: serve a riconoscere lo stesso numero scritto in modi diversi. */
export function telefonoConfronto(t: string | null | undefined): string {
  let n = (t ?? "").replace(/\D/g, "");
  if (n.startsWith("0039")) n = n.slice(4);
  else if (n.startsWith("39") && n.length > 10) n = n.slice(2);
  return n.length >= 6 ? n : "";
}

export function piattaformaLeggibile(p: string | null | undefined): string | null {
  if (!p) return null;
  const k = p.toLowerCase();
  if (k === "fb" || k === "facebook") return "Facebook";
  if (k === "ig" || k === "instagram") return "Instagram";
  return p;
}

// ---------- Graph API ----------
export class ErroreMeta extends Error {
  constructor(messaggio: string, public codice?: number) {
    super(messaggio);
  }
}

async function graph<T = any>(percorso: string, opz: { parametri?: Record<string, string>; metodo?: "GET" | "POST" } = {}): Promise<T> {
  const { tokenPagina } = chiaviMeta();
  if (!tokenPagina) throw new ErroreMeta("Manca il Secret META_PAGE_TOKEN.");
  const url = new URL(`${GRAPH}/${VERSIONE_API}/${percorso}`);
  for (const [k, v] of Object.entries(opz.parametri ?? {})) url.searchParams.set(k, v);
  let r: Response;
  try {
    // il token viaggia nell'intestazione, non nell'indirizzo: così non finisce nei registri
    r = await fetch(url, { method: opz.metodo ?? "GET", headers: { Authorization: `Bearer ${tokenPagina}` }, signal: AbortSignal.timeout(12_000) });
  } catch {
    throw new ErroreMeta("Meta non risponde. Riprova tra poco.");
  }
  const dati: any = await r.json().catch(() => null);
  if (!r.ok || dati?.error) {
    const e = dati?.error;
    const codice = Number(e?.code) || r.status;
    if (codice === 190) throw new ErroreMeta("Il token della pagina è scaduto o non valido: creane uno nuovo e aggiorna il Secret META_PAGE_TOKEN.", codice);
    if (codice === 10 || codice === 200 || codice === 3) throw new ErroreMeta(`Meta nega l'accesso: al token mancano dei permessi (${e?.message ?? "permesso negato"}).`, codice);
    throw new ErroreMeta(`Errore di Meta: ${e?.message ?? `risposta ${r.status}`}`, codice);
  }
  return dati as T;
}

export interface LeadMeta extends DatiLead {
  leadId: string;
  creatoIl: Date | null;
  moduloId: string | null;
  modulo: string | null;
  campagna: string | null;
  gruppo: string | null;
  annuncio: string | null;
  piattaforma: string | null;
}

const CAMPI_COMPLETI = "created_time,field_data,form_id,ad_id,ad_name,adset_name,campaign_name,platform,is_organic";
const CAMPI_MINIMI = "created_time,field_data,form_id,ad_id";
const nomiModuli = new Map<string, string>();

async function nomeModulo(id: string | null): Promise<string | null> {
  if (!id) return null;
  if (nomiModuli.has(id)) return nomiModuli.get(id)!;
  try {
    const f = await graph<{ name?: string }>(id, { parametri: { fields: "name" } });
    if (f.name) nomiModuli.set(id, f.name);
    return f.name ?? null;
  } catch {
    return null;
  }
}

function daGraph(l: any): Omit<LeadMeta, "modulo"> {
  const t = l.created_time ? new Date(l.created_time) : null;
  return {
    ...leggiRisposte(l.field_data),
    leadId: String(l.id),
    creatoIl: t && !Number.isNaN(t.getTime()) ? t : null,
    moduloId: idTesto(l.form_id),
    campagna: l.campaign_name || (l.is_organic ? "Non a pagamento" : null),
    gruppo: l.adset_name || null,
    annuncio: l.ad_name || null,
    piattaforma: piattaformaLeggibile(l.platform),
  };
}

/** Legge un contatto da Meta. Se il token non può vedere i dati della campagna, li salta e legge almeno le risposte. */
export async function leggiLead(leadId: string): Promise<LeadMeta> {
  let l: any;
  try {
    l = await graph(leadId, { parametri: { fields: CAMPI_COMPLETI } });
  } catch (e) {
    if (e instanceof ErroreMeta && e.codice === 190) throw e;
    l = await graph(leadId, { parametri: { fields: CAMPI_MINIMI } });
  }
  const d = daGraph(l);
  return { ...d, modulo: await nomeModulo(d.moduloId) };
}

export interface StatoPagina { id: string; nome: string; collegata: boolean }

/** La pagina a cui appartiene il token e se ha già attivato l'invio dei contatti alla nostra app. */
export async function statoPagina(): Promise<StatoPagina> {
  const io = await graph<{ id: string; name?: string }>("me", { parametri: { fields: "id,name" } });
  const app = await graph<{ data?: { subscribed_fields?: string[] }[] }>(`${io.id}/subscribed_apps`, { parametri: { fields: "subscribed_fields" } });
  return { id: io.id, nome: io.name ?? io.id, collegata: (app.data ?? []).some((a) => (a.subscribed_fields ?? []).includes("leadgen")) };
}

/** Attiva sulla pagina l'invio dei contatti (campo "leadgen") alla nostra app. */
export async function collegaPagina(): Promise<StatoPagina> {
  const io = await graph<{ id: string }>("me", { parametri: { fields: "id" } });
  await graph(`${io.id}/subscribed_apps`, { metodo: "POST", parametri: { subscribed_fields: "leadgen" } });
  return statoPagina();
}

/** Contatti recenti di tutti i moduli della pagina (per recuperare quelli arrivati prima del collegamento o persi). */
export async function leadRecenti(giorni: number, massimo = 300): Promise<LeadMeta[]> {
  const io = await graph<{ id: string }>("me", { parametri: { fields: "id" } });
  const moduli = await graph<{ data?: { id: string; name?: string }[] }>(`${io.id}/leadgen_forms`, { parametri: { fields: "id,name", limit: "25" } });
  const da = Math.floor((Date.now() - giorni * 86_400_000) / 1000);
  const filtro = JSON.stringify([{ field: "time_created", operator: "GREATER_THAN", value: da }]);
  const out: LeadMeta[] = [];
  for (const m of moduli.data ?? []) {
    if (m.name) nomiModuli.set(m.id, m.name);
    let r: { data?: any[] };
    try {
      r = await graph(`${m.id}/leads`, { parametri: { fields: CAMPI_COMPLETI, filtering: filtro, limit: "100" } });
    } catch (e) {
      if (e instanceof ErroreMeta && e.codice === 190) throw e;
      r = await graph(`${m.id}/leads`, { parametri: { fields: CAMPI_MINIMI, filtering: filtro, limit: "100" } });
    }
    for (const l of r.data ?? []) {
      out.push({ ...daGraph(l), moduloId: m.id, modulo: m.name ?? null });
      if (out.length >= massimo) return out;
    }
  }
  return out;
}
