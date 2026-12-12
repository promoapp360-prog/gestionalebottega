// PDF dell'ordine al fornitore (mai i prezzi al cliente) e della scelta materiali da far firmare.
import { and, asc, eq, isNull } from "drizzle-orm";
import { db, schema } from "../db";
import { archivio } from "../storage";
import { Pdf } from "./base";
import { immagineAzienda } from "../routes/impostazioni";
import { totaleVoce, arrotonda, oggiRoma } from "../../shared/calcoli";
import * as F from "../../shared/formati";
import { GRUPPI_MATERIALI } from "../../shared/costanti";
import { nomiCollegati, totaliRighe } from "../moduli/magazzino/comuni";
import { righeSelezione } from "../moduli/magazzino/materiali";

const GRIGIO = "#475569";

/** Solo JPEG e PNG sono leggibili da pdfkit. */
function immagineValida(b: Buffer | null | undefined): Buffer | null {
  if (!b || b.length < 8) return null;
  if (b[0] === 0xff && b[1] === 0xd8) return b;
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return b;
  return null;
}

async function scaricaImmagine(url: string): Promise<Buffer | null> {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    const r = await fetch(u, { signal: AbortSignal.timeout(5000), redirect: "follow" });
    if (!r.ok) return null;
    const lung = Number(r.headers.get("content-length") || 0);
    if (lung > 4 * 1024 * 1024) return null;
    const b = Buffer.from(await r.arrayBuffer());
    return b.length > 4 * 1024 * 1024 ? null : immagineValida(b);
  } catch {
    return null;
  }
}

async function firmaAzienda(pdf: Pdf): Promise<Buffer | null> {
  if (!pdf.cfg.firmaAzienda) return null;
  return immagineValida(await immagineAzienda("firma").catch(() => null));
}

// ---------- ordine al fornitore ----------
export async function pdfOrdine(ordineId: number): Promise<Buffer> {
  const [o] = await db.select().from(schema.ordini).where(eq(schema.ordini.id, ordineId));
  const righe = await db.select().from(schema.ordineRighe)
    .where(and(eq(schema.ordineRighe.ordineId, ordineId), isNull(schema.ordineRighe.eliminatoIl)))
    .orderBy(asc(schema.ordineRighe.ordine), asc(schema.ordineRighe.id));
  const fornitore = o.fornitoreId ? (await db.select().from(schema.fornitori).where(eq(schema.fornitori.id, o.fornitoreId)))[0] : null;
  const nomi = await nomiCollegati([o]);
  const pdf = await Pdf.crea("ordine", `Ordine ${o.numero ?? o.id}`);
  const a = pdf.azienda;

  pdf.titolo(`Ordine n. ${o.numero ?? o.id}`, `Data ordine: ${F.data(o.dataOrdine) || F.data(oggiRoma())}`);
  pdf.sottotitolo("Fornitore");
  if (fornitore) {
    pdf.coppie([
      ["Azienda", fornitore.azienda], ["Partita IVA", fornitore.piva], ["Indirizzo", fornitore.indirizzo],
      ["Referente", fornitore.referente], ["Telefono", fornitore.telefono], ["Email", fornitore.email],
    ], 3);
  } else {
    pdf.paragrafo("Fornitore da definire.", { colore: GRIGIO });
  }
  pdf.sottotitolo("Consegna");
  pdf.coppie([
    ["Indirizzo di consegna", o.indirizzoConsegna],
    ["Consegna prevista", F.data(o.consegnaPrevista) || null],
    ["Riferimento cantiere", o.cantiereId ? nomi.cantieri[o.cantiereId] : null],
    ["Referente per l'ordine", [a.referenteOrdini, a.telefono].filter(Boolean).join(" · ") || null],
    ["Email per conferme", a.emailOrdini || a.email],
  ], 2);

  // colonne: codice, descrizione, UM, quantità, prezzo d'acquisto, totale. Mai il prezzo al cliente.
  pdf.tabella(
    [
      { titolo: "Codice", larghezza: 0.14 },
      { titolo: "Descrizione", larghezza: 0.42 },
      { titolo: "UM", larghezza: 0.08, allinea: "center" },
      { titolo: "Q.tà", larghezza: 0.1, allinea: "right" },
      { titolo: "Prezzo", larghezza: 0.13, allinea: "right" },
      { titolo: "Totale", larghezza: 0.13, allinea: "right" },
    ],
    righe.length
      ? righe.map((r) => ({
          celle: [r.codice ?? "", r.descrizione, r.um ?? "", F.numero(r.quantita, 3) || "0", r.prezzoAcquisto ? F.euro(r.prezzoAcquisto) : "", r.prezzoAcquisto ? F.euro(totaleVoce(r.prezzoAcquisto, r.quantita)) : ""],
        }))
      : [{ celle: ["", "Nessun articolo", "", "", "", ""] }],
    { zebra: true },
  );
  const tot = totaliRighe(righe);
  if (tot.acquisto > 0) pdf.riepilogo([["Totale (IVA esclusa)", F.euro(tot.acquisto), true]]);
  if (o.note) {
    pdf.sottotitolo("Note");
    pdf.paragrafo(o.note);
  }
  pdf.paragrafo(pdf.cfg.condizioni || "Vi preghiamo di confermare l'ordine e la data di consegna. Indicare il numero d'ordine sul documento di trasporto e in fattura.", { dimensione: 8, colore: GRIGIO });
  if (pdf.cfg.firma) pdf.firme(["Per l'azienda", "Per conferma del fornitore (timbro e firma)"], [await firmaAzienda(pdf), null]);
  return pdf.fine();
}

// ---------- scelta materiali da far firmare ----------
export async function pdfSelezione(selezioneId: number, opz: { prezzi?: boolean } = {}): Promise<Buffer> {
  const [s] = await db.select().from(schema.selezioniMateriali).where(eq(schema.selezioniMateriali.id, selezioneId));
  const [cliente] = await db.select().from(schema.clienti).where(eq(schema.clienti.id, s.clienteId));
  const righe = await righeSelezione(selezioneId);
  const nomi = await nomiCollegati([s]);
  const pdf = await Pdf.crea("materiali", `Scelta materiali - ${s.titolo}`);
  const d = pdf.doc;

  // foto: allegati dall'archivio, link esterni scaricati (con limiti di tempo e peso)
  const immagini = new Map<number, Buffer | null>();
  const daCaricare = righe.filter((r) => r.foto).slice(0, 120);
  for (let i = 0; i < daCaricare.length; i += 8) {
    await Promise.all(daCaricare.slice(i, i + 8).map(async (r) => {
      let b: Buffer | null = null;
      if (r.fotoAllegatoId) {
        const [al] = await db.select({ chiave: schema.allegati.chiave }).from(schema.allegati).where(eq(schema.allegati.id, r.fotoAllegatoId));
        b = al ? immagineValida(await archivio.leggi(al.chiave).catch(() => null)) : null;
      } else if (r.foto) b = await scaricaImmagine(r.foto);
      immagini.set(r.id, b);
    }));
  }

  pdf.titolo("Scelta materiali", s.titolo);
  pdf.coppie([
    ["Cliente", F.nomeCliente(cliente)], ["Telefono", cliente?.cellulare], ["Email", cliente?.email],
    ["Indirizzo", F.indirizzo(cliente) || null], ["Cantiere", s.cantiereId ? nomi.cantieri[s.cantiereId] : null], ["Data", F.data(oggiRoma())],
  ], 3);
  if (s.note) pdf.paragrafo(s.note);

  const L = pdf.sinistra;
  const W = pdf.larghezza;
  const FOTO = 56;
  const DESTRA = opz.prezzi ? 150 : 95;
  let totale = 0;
  const gruppi = [...GRUPPI_MATERIALI.map((g) => g.valore), null];
  for (const g of gruppi) {
    const mie = righe.filter((r) => (g === null ? !GRUPPI_MATERIALI.some((x) => x.valore === r.gruppo) : r.gruppo === g));
    if (!mie.length) continue;
    pdf.sottotitolo(GRUPPI_MATERIALI.find((x) => x.valore === g)?.etichetta ?? "Altro");
    for (const r of mie) {
      const img = immagini.get(r.id) ?? null;
      const xt = L + FOTO + 10;
      const wt = W - FOTO - 10 - DESTRA - 8;
      d.font("Helvetica-Bold").fontSize(9.5);
      let h = d.heightOfString(r.descrizione, { width: wt });
      const dettagli = [r.codice && `Cod. ${r.codice}`, r.catalogo && `Catalogo: ${r.catalogo}`].filter(Boolean).join(" · ");
      d.font("Helvetica").fontSize(8);
      if (dettagli) h += d.heightOfString(dettagli, { width: wt }) + 2;
      if (r.note) h += d.heightOfString(r.note, { width: wt }) + 2;
      const altezza = Math.max(h, FOTO) + 10;
      pdf.spazioPer(altezza);
      const y = d.y;
      if (img) {
        try {
          d.image(img, L, y + 5, { fit: [FOTO, FOTO], align: "center", valign: "center" });
        } catch {
          d.save().rect(L, y + 5, FOTO, FOTO).lineWidth(0.5).strokeColor("#cbd5e1").stroke().restore();
        }
      } else {
        d.save().rect(L, y + 5, FOTO, FOTO).lineWidth(0.5).strokeColor("#cbd5e1").stroke().restore();
        d.font("Helvetica").fontSize(6.5).fillColor("#94a3b8").text("senza foto", L, y + 5 + FOTO / 2 - 4, { width: FOTO, align: "center" });
      }
      let yt = y + 5;
      d.font("Helvetica-Bold").fontSize(9.5).fillColor("#0f172a").text(r.descrizione, xt, yt, { width: wt });
      yt = d.y + 2;
      d.font("Helvetica").fontSize(8).fillColor(GRIGIO);
      if (dettagli) { d.text(dettagli, xt, yt, { width: wt }); yt = d.y + 2; }
      if (r.note) { d.fillColor("#0f172a").text(r.note, xt, yt, { width: wt }); }
      // colonna destra: ambiente, quantità ed eventuale prezzo
      const xd = L + W - DESTRA;
      const qta = `${F.numero(r.quantita ?? 1, 3)} ${r.um ?? ""}`.trim();
      d.font("Helvetica-Bold").fontSize(9).fillColor("#0f172a").text(qta, xd, y + 5, { width: DESTRA, align: "right" });
      if (r.ambiente) d.font("Helvetica").fontSize(8).fillColor(GRIGIO).text(r.ambiente, xd, d.y + 1, { width: DESTRA, align: "right" });
      if (opz.prezzi && r.prezzo) {
        const t = totaleVoce(r.prezzo, r.quantita ?? 1);
        totale += t;
        d.font("Helvetica").fontSize(8).fillColor("#0f172a").text(`${F.euro(r.prezzo)} cad. · ${F.euro(t)}`, xd, d.y + 1, { width: DESTRA, align: "right" });
      }
      d.moveTo(L, y + altezza).lineTo(L + W, y + altezza).lineWidth(0.5).strokeColor("#e2e8f0").stroke();
      d.y = y + altezza;
      d.x = L;
    }
    pdf.spazio(6);
  }
  if (!righe.length) pdf.paragrafo("Nessun materiale scelto.", { colore: GRIGIO });
  if (opz.prezzi && totale > 0) pdf.riepilogo([["Totale (IVA esclusa)", F.euro(arrotonda(totale)), true]]);
  pdf.paragrafo(
    pdf.cfg.condizioni ||
      "Il cliente conferma la scelta dei materiali sopra elencati (modelli, colori, quantità e ambienti). Eventuali modifiche successive alla firma potranno comportare variazioni di prezzo e dei tempi di consegna.",
    { dimensione: 8, colore: GRIGIO },
  );
  pdf.firme(["Il cliente per accettazione", "Per l'azienda"], [null, await firmaAzienda(pdf)]);
  return pdf.fine();
}
