// Supporto alle schede Impostazioni "Preventivi" (anteprima del prossimo numero con la numerazione
// non ancora salvata) e "Stampe e documenti" (anteprima PDF con la configurazione non ancora salvata).
import type { Express } from "express";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db";
import { richiedi } from "../../auth";
import { ah, richiestaErrata } from "../../util";
import { inviaPdf } from "../../pdf/base";
import { pdfAnteprima } from "../../pdf/anteprima";
import { configStampa, type ConfigStampa } from "../../../shared/config";
import { TIPI_STAMPA } from "../../../shared/costanti";
import { formattaNumero, oggiRoma } from "../../../shared/calcoli";

const schemaStampa = z.object({
  logo: z.boolean(), posizioneLogo: z.enum(["sinistra", "centro", "destra"]), colore: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Colore non valido"),
  intestazione: z.string().max(2000), piePagina: z.string().max(2000), introduzione: z.string().max(5000),
  condizioni: z.string().max(20000), noteLegali: z.string().max(10000), firma: z.boolean(), firmaAzienda: z.boolean(),
  colonne: z.object({ codice: z.boolean(), um: z.boolean(), quantita: z.boolean(), prezzo: z.boolean(), totale: z.boolean() }).partial(),
  soloTotaliSezione: z.boolean(), mostraSconto: z.boolean(),
}).partial();

/** Prossimo numero che verrebbe assegnato con questa numerazione (sola lettura, nessun blocco). */
export async function anteprimaNumero(cfg: { prefisso: string; cifre: number; partenza: number; conAnno: boolean }) {
  const anno = Number(oggiRoma().slice(0, 4));
  const prefisso = cfg.conAnno ? `${cfg.prefisso}${anno}-` : cfg.prefisso;
  const esc = prefisso.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const r = await db.execute(sql`select max(substring(numero from ${"^" + esc + "(\\d+)$"})::int) as m from preventivi where numero ~ ${"^" + esc + "\\d+$"}`);
  const massimo = Number((r.rows[0] as any)?.m ?? 0);
  const n = Math.max(massimo + 1, cfg.partenza);
  return { numero: formattaNumero(n, cfg, anno), ultimo: massimo || null };
}

export function rotteImpostazioniPreventivi(app: Express) {
  app.post("/api/impostazioni/preventivi/anteprima-numero", richiedi("impostazioni"), ah(async (req, res) => {
    const d = z.object({
      prefisso: z.string().max(20), cifre: z.number().int().min(1).max(8), partenza: z.number().int().min(1), conAnno: z.boolean(),
    }).parse(req.body);
    res.json(await anteprimaNumero(d));
  }));

  app.post("/api/impostazioni/stampe/:tipo/anteprima", richiedi("impostazioni"), ah(async (req, res) => {
    const tipo = req.params.tipo;
    if (!TIPI_STAMPA.some((t) => t.valore === tipo)) throw richiestaErrata("Tipo di stampa non valido.");
    const d = schemaStampa.parse(req.body ?? {});
    const cfg: ConfigStampa = configStampa(tipo, d as Partial<ConfigStampa>);
    const buf = await pdfAnteprima(tipo, cfg);
    inviaPdf(res, buf, `anteprima-${tipo}`);
  }));
}
