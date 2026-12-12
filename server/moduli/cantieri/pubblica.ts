// Pagina pubblica del cantiere (aperta dal QR del cartello): HTML minimale reso dal server,
// senza accesso, con soli dati non riservati (impresa, indirizzo, date, contatti dell'impresa).
import type { Request } from "express";
import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "../../db";
import { aziendaCompleta } from "../../routes/impostazioni";
import { data } from "../../../shared/formati";
import { etichetta, STATI_CANTIERE } from "../../../shared/costanti";

const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Indirizzo pubblico della pagina, costruito dall'origine della richiesta (trust proxy è attivo). */
export function urlPubblico(req: Request, codice: string): string {
  return `${req.protocol}://${req.get("host")}/p/${encodeURIComponent(codice)}`;
}

export async function cantierePubblico(codice: string) {
  if (!/^[a-z0-9]{6,40}$/i.test(codice)) return null;
  const [c] = await db.select().from(schema.cantieri).where(and(eq(schema.cantieri.codicePubblico, codice), isNull(schema.cantieri.eliminatoIl)));
  return c ?? null;
}

function pagina(titolo: string, corpo: string) {
  return `<!DOCTYPE html>
<html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><title>${esc(titolo)}</title>
<style>
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:#f1f5f9;color:#0f172a;line-height:1.45}
main{max-width:560px;margin:0 auto;padding:20px 16px 40px}
.card{background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:20px;margin-bottom:14px}
header{text-align:center;margin:8px 0 18px}header img{max-height:64px;max-width:220px}
h1{font-size:20px;margin:6px 0 2px;color:#3d52a0}h2{font-size:13px;text-transform:uppercase;letter-spacing:.05em;color:#64748b;margin:0 0 10px}
.riga{display:flex;justify-content:space-between;gap:12px;padding:8px 0;border-bottom:1px solid #f1f5f9}.riga:last-child{border-bottom:0}
.riga span:first-child{color:#64748b}.riga span:last-child{text-align:right;font-weight:600}
a.btn{display:block;text-align:center;background:#3d52a0;color:#fff;text-decoration:none;border-radius:10px;padding:13px;margin-top:10px;font-weight:600}
a.btn.sec{background:#fff;color:#3d52a0;border:1px solid #3d52a0}
.nota{text-align:center;color:#94a3b8;font-size:12px}
</style></head><body><main>${corpo}</main></body></html>`;
}

export async function htmlPubblico(codice: string): Promise<{ stato: number; html: string }> {
  const c = await cantierePubblico(codice);
  const a = await aziendaCompleta();
  const impresa = a.ragioneSociale || "Impresa";
  if (!c) {
    return { stato: 404, html: pagina("Cantiere non trovato", `<div class="card"><h1>Cantiere non trovato</h1><p>Il codice non corrisponde a nessun cantiere attivo.</p></div>`) };
  }
  const righe: [string, string | null | undefined][] = [
    ["Indirizzo del cantiere", c.indirizzo],
    ["Stato", etichetta(STATI_CANTIERE, c.stato).replace(/^Attivi$/, "In corso").replace(/^Chiusi$/, "Concluso")],
    ["Inizio lavori", data(c.dataInizio)],
    ["Fine lavori prevista", data(c.dataFinePrevista)],
    ["Fine lavori", data(c.dataFineEffettiva)],
  ];
  const contatti: [string, string | null | undefined][] = [
    ["Impresa esecutrice", impresa],
    ["Sede", a.sedeOperativa || a.sedeLegale],
    ["Partita IVA", a.piva],
    ["Telefono", a.telefono],
    ["Email", a.email],
  ];
  const elenco = (r: [string, string | null | undefined][]) => r.filter(([, v]) => v).map(([e, v]) => `<div class="riga"><span>${esc(e)}</span><span>${esc(v)}</span></div>`).join("");
  const tel = (a.telefono ?? "").replace(/[^\d+]/g, "");
  const sito = a.sitoWeb ? (/^https?:\/\//i.test(a.sitoWeb) ? a.sitoWeb : `https://${a.sitoWeb}`) : null;
  const corpo = `
<header><img src="/api/logo" alt="${esc(impresa)}"><h1>Cantiere</h1><div>${esc(impresa)}</div></header>
<section class="card"><h2>Lavori</h2>${elenco(righe)}</section>
<section class="card"><h2>Contatti dell'impresa</h2>${elenco(contatti)}
${tel ? `<a class="btn" href="tel:${esc(tel)}">Chiama l'impresa</a>` : ""}
${a.email ? `<a class="btn sec" href="mailto:${esc(a.email)}">Scrivi una email</a>` : ""}
${sito ? `<a class="btn sec" href="${esc(sito)}" rel="noopener">Sito web</a>` : ""}
</section>
<p class="nota">Pagina informativa del cantiere.</p>`;
  return { stato: 200, html: pagina(`Cantiere - ${impresa}`, corpo) };
}
