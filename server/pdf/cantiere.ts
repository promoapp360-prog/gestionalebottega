// PDF del cantiere: cartello di cantiere con QR, QR da stampare, cronoprogramma (orizzontale) e rapportini del periodo.
import QRCode from "qrcode";
import { Pdf } from "./base";
import * as F from "../../shared/formati";
import * as C from "../../shared/calcoli";
import { etichetta, STATI_CANTIERE } from "../../shared/costanti";

type Riga = Record<string, any>;
const GRIGIO = "#475569";

export async function immagineQr(url: string, larghezza = 600): Promise<Buffer> {
  return QRCode.toBuffer(url, { type: "png", width: larghezza, margin: 1, errorCorrectionLevel: "M" });
}

const titoloCantiere = (c: Riga) => c.nome || c.indirizzo || `Cantiere ${c.id}`;

// ---------- cartello di cantiere ----------
export async function pdfCartello(c: Riga, cliente: Riga | null, url: string): Promise<Buffer> {
  const pdf = await Pdf.crea("cartello", `Cartello di cantiere - ${titoloCantiere(c)}`);
  const d = pdf.doc;
  const a = pdf.azienda;
  const L = pdf.sinistra;
  const W = pdf.larghezza;
  d.font("Helvetica-Bold").fontSize(24).fillColor(pdf.cfg.colore).text("CARTELLO DI CANTIERE", L, d.y, { width: W, align: "center" });
  pdf.spazio(10);

  const voci: [string, string | null | undefined][] = [
    ["Lavori", c.nome],
    ["Indirizzo del cantiere", c.indirizzo],
    ["Committente", F.nomeCliente(cliente)],
    ["Impresa esecutrice", [a.ragioneSociale, a.sedeLegale, a.piva && `P.IVA ${a.piva}`].filter(Boolean).join(" - ")],
    ["Contatti dell'impresa", [a.telefono && `Tel. ${a.telefono}`, a.email, a.pec && `PEC ${a.pec}`].filter(Boolean).join(" - ")],
    ["Legale rappresentante", a.legaleRappresentante],
    ["Responsabile sicurezza (RSPP)", a.rspp],
    ["Data inizio lavori", F.data(c.dataInizio)],
    ["Data fine lavori prevista", F.data(c.dataFinePrevista)],
  ];
  const filtrate = voci.filter(([, v]) => v);
  const pad = 10;
  for (const [e, v] of filtrate) {
    d.font("Helvetica-Bold").fontSize(14);
    const h = d.heightOfString(String(v), { width: W - pad * 2 }) + 30;
    pdf.spazioPer(h);
    const y = d.y;
    d.save().rect(L, y, W, h).lineWidth(1).strokeColor("#cbd5e1").stroke().restore();
    d.font("Helvetica").fontSize(8).fillColor(GRIGIO).text(e.toUpperCase(), L + pad, y + 7, { width: W - pad * 2 });
    d.font("Helvetica-Bold").fontSize(14).fillColor("#0f172a").text(String(v), L + pad, y + 19, { width: W - pad * 2 });
    d.y = y + h;
  }
  d.x = L;
  pdf.spazio(14);
  const lato = 150;
  pdf.spazioPer(lato + 30);
  const y = d.y;
  d.image(await immagineQr(url), L + W - lato, y, { width: lato, height: lato });
  d.font("Helvetica-Bold").fontSize(12).fillColor("#0f172a").text("Informazioni sul cantiere", L, y + 30, { width: W - lato - 20 });
  d.font("Helvetica").fontSize(10).fillColor(GRIGIO).text("Inquadra il codice QR con la fotocamera del telefono per vedere i dati del cantiere e i contatti dell'impresa.", L, d.y + 4, { width: W - lato - 20 });
  d.font("Helvetica").fontSize(8).fillColor(GRIGIO).text(url, L, d.y + 6, { width: W - lato - 20 });
  d.y = y + lato + 10;
  d.x = L;
  return pdf.fine();
}

// ---------- QR da stampare ----------
export async function pdfQr(c: Riga, url: string): Promise<Buffer> {
  const pdf = await Pdf.crea("cartello", `QR code - ${titoloCantiere(c)}`);
  const d = pdf.doc;
  const L = pdf.sinistra;
  const W = pdf.larghezza;
  pdf.titolo("QR code del cantiere", [c.indirizzo, c.nome && c.nome !== c.indirizzo ? c.nome : null].filter(Boolean).join(" - "));
  const lato = Math.min(360, W);
  pdf.spazio(20);
  d.image(await immagineQr(url, 900), L + (W - lato) / 2, d.y, { width: lato, height: lato });
  d.y += lato + 16;
  d.font("Helvetica-Bold").fontSize(13).fillColor("#0f172a").text("Inquadra con la fotocamera del telefono", L, d.y, { width: W, align: "center" });
  d.font("Helvetica").fontSize(9).fillColor(GRIGIO).text(url, L, d.y + 6, { width: W, align: "center" });
  d.x = L;
  return pdf.fine();
}

// ---------- cronoprogramma (orizzontale, con barre) ----------
export async function pdfCronoprogramma(c: Riga, cliente: Riga | null, fasi: Riga[]): Promise<Buffer> {
  const pdf = await Pdf.crea("cronoprogramma", `Cronoprogramma - ${titoloCantiere(c)}`, { orizzontale: true });
  const d = pdf.doc;
  const oggi = C.oggiRoma();
  pdf.titolo("Cronoprogramma", [titoloCantiere(c), F.nomeCliente(cliente)].filter(Boolean).join(" - "));
  const avanzamento = C.avanzamentoCantiere(fasi as any);
  pdf.coppie([
    ["Indirizzo", c.indirizzo],
    ["Inizio lavori", F.data(c.dataInizio)],
    ["Consegna prevista", F.data(c.dataFinePrevista)],
    ["Avanzamento generale", `${avanzamento}%`],
    ["Giorni di ritardo", String(C.giorniRitardo(c.dataFinePrevista, c.dataFineEffettiva, oggi))],
    ["Stato", etichetta(STATI_CANTIERE, c.stato)],
  ], 3);

  // vista a barre
  const date = fasi.flatMap((f) => [f.inizioPrevisto, f.finePrevista, f.inizioEffettivo, f.fineEffettiva]).filter(Boolean) as string[];
  if (date.length) {
    const min = date.reduce((m, x) => (x < m ? x : m));
    const max = date.reduce((m, x) => (x > m ? x : m));
    const giorni = Math.max(C.differenzaGiorni(min, max) + 1, 1);
    const L = pdf.sinistra;
    const W = pdf.larghezza;
    const colNome = 170;
    const X0 = L + colNome;
    const WT = W - colNome;
    const scala = WT / giorni;
    const hRiga = 20;
    const xDi = (g: string) => X0 + C.differenzaGiorni(min, g) * scala;
    const testataTempo = () => {
      const y = d.y;
      d.save().rect(L, y, W, 16).fill("#f1f5f9").restore();
      d.font("Helvetica-Bold").fontSize(7).fillColor(GRIGIO).text("Fase", L + 4, y + 5, { width: colNome - 8, lineBreak: false });
      // etichette: mesi se lungo, settimane se breve
      const passo = giorni > 120 ? 30 : giorni > 35 ? 7 : 1;
      let ultimaX = -100;
      for (let i = 0; i < giorni; i += passo) {
        const g = C.aggiungiGiorni(min, i);
        const x = X0 + i * scala;
        if (x - ultimaX < 34) continue;
        ultimaX = x;
        const et = passo === 30 ? F.mese(g.slice(0, 7)) : F.data(g).slice(0, 5);
        d.font("Helvetica").fontSize(6.5).fillColor(GRIGIO).text(et, x + 1, y + 5, { width: 60, lineBreak: false });
        d.save().moveTo(x, y + 16).lineTo(x, y + 16 + 4).lineWidth(0.4).strokeColor("#cbd5e1").stroke().restore();
      }
      d.y = y + 18;
    };
    pdf.sottotitolo("Vista a barre");
    pdf.spazioPer(40);
    testataTempo();
    for (const f of fasi) {
      if (d.y + hRiga > pdf.fondo) {
        d.addPage();
        testataTempo();
      }
      const y = d.y;
      d.font("Helvetica").fontSize(7.5).fillColor("#0f172a").text(f.nome, L + 4, y + 6, { width: colNome - 8, lineBreak: false, ellipsis: true });
      if (f.inizioPrevisto && f.finePrevista) {
        const x1 = xDi(f.inizioPrevisto);
        const w = Math.max((C.differenzaGiorni(f.inizioPrevisto, f.finePrevista) + 1) * scala, 2);
        d.save().roundedRect(x1, y + 4, w, 7, 2).fill("#cbd5e1").restore();
        const perc = Math.min(Math.max(Number(f.percentuale) || 0, 0), 100);
        if (perc > 0) d.save().roundedRect(x1, y + 4, (w * perc) / 100, 7, 2).fill(pdf.cfg.colore).restore();
      }
      if (f.inizioEffettivo) {
        const fine = f.fineEffettiva || (oggi > f.inizioEffettivo ? (oggi < max ? oggi : max) : f.inizioEffettivo);
        const x1 = xDi(f.inizioEffettivo);
        const w = Math.max((C.differenzaGiorni(f.inizioEffettivo, fine) + 1) * scala, 2);
        const ritardo = C.giorniRitardo(f.finePrevista, f.fineEffettiva, oggi) > 0;
        d.save().rect(x1, y + 13, w, 3).fill(ritardo ? "#dc2626" : "#059669").restore();
      }
      d.save().moveTo(L, y + hRiga).lineTo(L + W, y + hRiga).lineWidth(0.3).strokeColor("#e2e8f0").stroke().restore();
      d.y = y + hRiga;
    }
    // linea di oggi
    if (oggi >= min && oggi <= max) d.font("Helvetica").fontSize(6.5).fillColor(GRIGIO).text(`Oggi: ${F.data(oggi)}`, L, d.y + 3, { width: W, align: "right" });
    d.y += 12;
    d.font("Helvetica").fontSize(7).fillColor(GRIGIO).text("Barra grigia: periodo previsto (la parte colorata è la percentuale svolta). Linea sottile: periodo effettivo (rossa se in ritardo).", L, d.y, { width: W });
    d.x = L;
    pdf.spazio(10);
  }

  pdf.sottotitolo("Fasi");
  pdf.tabella(
    [
      { titolo: "Fase", larghezza: 0.28 },
      { titolo: "Inizio previsto", larghezza: 0.11 },
      { titolo: "Fine prevista", larghezza: 0.11 },
      { titolo: "Inizio effettivo", larghezza: 0.11 },
      { titolo: "Fine effettiva", larghezza: 0.11 },
      { titolo: "Avanzamento", larghezza: 0.1, allinea: "right" },
      { titolo: "Ritardo (giorni)", larghezza: 0.1, allinea: "right" },
    ],
    fasi.map((f) => {
      const rit = C.giorniRitardo(f.finePrevista, f.fineEffettiva, oggi);
      return {
        celle: [f.nome, F.data(f.inizioPrevisto), F.data(f.finePrevista), F.data(f.inizioEffettivo), F.data(f.fineEffettiva), F.perc(f.percentuale), rit ? { testo: String(rit), colore: "#dc2626", grassetto: true } : "0"],
      };
    }),
    { zebra: true },
  );
  if (!fasi.length) pdf.paragrafo("Nessuna fase inserita.", { colore: GRIGIO });
  return pdf.fine();
}

// ---------- rapportini del periodo ----------
export interface RapportinoPdf { data: string; autore: string; testo: string | null; ore: number | null; meteo: string | null; foto: Buffer[] }

export async function pdfRapportini(c: Riga, cliente: Riga | null, rapportini: RapportinoPdf[], dal: string | null, al: string | null): Promise<Buffer> {
  const pdf = await Pdf.crea("rapportini", `Rapportini - ${titoloCantiere(c)}`);
  const d = pdf.doc;
  const periodo = dal && al ? `dal ${F.data(dal)} al ${F.data(al)}` : dal ? `dal ${F.data(dal)}` : al ? `fino al ${F.data(al)}` : "tutto il periodo";
  pdf.titolo("Rapportini giornalieri", `${titoloCantiere(c)} - ${periodo}`);
  const totOre = C.arrotonda(rapportini.reduce((t, r) => t + (Number(r.ore) || 0), 0));
  pdf.coppie([
    ["Committente", F.nomeCliente(cliente)],
    ["Indirizzo", c.indirizzo],
    ["Rapportini", String(rapportini.length)],
    ["Ore lavorate totali", F.numero(totOre, 2)],
  ], 2);
  if (!rapportini.length) pdf.paragrafo("Nessun rapportino nel periodo indicato.", { colore: GRIGIO });
  const L = pdf.sinistra;
  const W = pdf.larghezza;
  for (const r of rapportini) {
    pdf.spazioPer(70);
    const y = d.y;
    d.save().rect(L, y, W, 18).fill("#f1f5f9").restore();
    d.font("Helvetica-Bold").fontSize(10).fillColor(pdf.cfg.colore).text(F.data(r.data), L + 6, y + 5, { width: 90, lineBreak: false });
    const info = [r.autore && `Autore: ${r.autore}`, r.ore !== null && r.ore !== undefined && `Ore: ${F.numero(r.ore, 2)}`, r.meteo && `Meteo: ${r.meteo}`].filter(Boolean).join("   ·   ");
    d.font("Helvetica").fontSize(8.5).fillColor(GRIGIO).text(info, L + 100, y + 5.5, { width: W - 106, align: "right", lineBreak: false });
    d.y = y + 24;
    d.x = L;
    pdf.paragrafo(r.testo || "—");
    // foto ridotte: tre per riga
    const perRiga = 3;
    const gap = 8;
    const lw = (W - gap * (perRiga - 1)) / perRiga;
    const lh = lw * 0.75;
    for (let i = 0; i < r.foto.length; i += perRiga) {
      pdf.spazioPer(lh + gap);
      const yy = d.y;
      r.foto.slice(i, i + perRiga).forEach((b, j) => {
        try {
          d.image(b, L + j * (lw + gap), yy, { fit: [lw, lh], align: "center", valign: "center" });
        } catch {
          /* immagine non leggibile */
        }
      });
      d.y = yy + lh + gap;
      d.x = L;
    }
    pdf.spazio(8);
  }
  return pdf.fine();
}
