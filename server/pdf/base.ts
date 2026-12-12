// Motore comune dei PDF (pdfkit, niente browser): intestazione con logo e dati aziendali ripetuta
// su ogni pagina, piè di pagina con numeri di pagina, tabelle che vanno a capo senza spezzare le righe,
// importi allineati a destra. Ogni stampa legge le proprie impostazioni (Impostazioni > Stampe).
import PDFDocument from "pdfkit";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import type { Response } from "express";
import { aziendaCompleta, immagineAzienda, leggiConfigStampa } from "../routes/impostazioni";
import type { ConfigStampa } from "../../shared/config";
import { nomeFileSicuro } from "../util";

const qui = path.dirname(fileURLToPath(import.meta.url));
let logoPredefinito: Buffer | null | undefined;
function leggiLogoPredefinito(): Buffer | null {
  if (logoPredefinito !== undefined) return logoPredefinito;
  const candidati = [path.resolve(qui, "public/logo.png"), path.resolve(process.cwd(), "client/public/logo.png"), path.resolve(process.cwd(), "dist/public/logo.png")];
  for (const c of candidati) if (fs.existsSync(c)) return (logoPredefinito = fs.readFileSync(c));
  return (logoPredefinito = null);
}

export type Allinea = "left" | "right" | "center";
export interface ColonnaPdf { titolo: string; larghezza: number; allinea?: Allinea } // larghezza: frazione (0-1) dello spazio utile
export type Cella = string | number | null | undefined | { testo: string; grassetto?: boolean; colore?: string };
export interface RigaPdf { celle: Cella[]; grassetto?: boolean; sfondo?: string; colore?: string; titolo?: boolean }

const GRIGIO = "#475569";
const GRIGIO_CHIARO = "#e2e8f0";

export class Pdf {
  doc: PDFKit.PDFDocument;
  cfg: ConfigStampa;
  azienda: Awaited<ReturnType<typeof aziendaCompleta>>;
  private logo: Buffer | null;
  private altezzaTestata = 0;
  private piede: string;

  private constructor(cfg: ConfigStampa, azienda: any, logo: Buffer | null, orizzontale: boolean, public titoloDocumento: string) {
    this.cfg = cfg;
    this.azienda = azienda;
    this.logo = logo;
    this.piede = cfg.piePagina ?? "";
    this.doc = new PDFDocument({
      size: "A4",
      layout: orizzontale ? "landscape" : "portrait",
      margins: { top: 40, bottom: 50, left: 40, right: 40 },
      bufferPages: true,
      info: { Title: titoloDocumento, Author: azienda.ragioneSociale ?? "", Producer: "Gestionale" },
    });
    this.doc.font("Helvetica").fontSize(9).fillColor("#0f172a");
    this.doc.on("pageAdded", () => this.testata());
    this.testata();
  }

  static async crea(tipo: string, titolo: string, opz: { orizzontale?: boolean; cfg?: Partial<ConfigStampa> } = {}) {
    const cfg = { ...(await leggiConfigStampa(tipo)), ...(opz.cfg ?? {}) };
    const azienda = await aziendaCompleta();
    let logo: Buffer | null = null;
    if (cfg.logo) logo = (await immagineAzienda("logo").catch(() => null)) ?? leggiLogoPredefinito();
    return new Pdf(cfg, azienda, logo, !!opz.orizzontale, titolo);
  }

  get larghezza() {
    return this.doc.page.width - this.doc.page.margins.left - this.doc.page.margins.right;
  }
  get sinistra() {
    return this.doc.page.margins.left;
  }
  get fondo() {
    return this.doc.page.height - this.doc.page.margins.bottom - 14;
  }

  /** Intestazione ripetuta su ogni pagina. */
  private testata() {
    const d = this.doc;
    const a = this.azienda;
    const top = 28;
    const L = this.sinistra;
    const W = this.larghezza;
    const righe = [
      a.ragioneSociale,
      a.sedeLegale,
      [a.piva && `P.IVA ${a.piva}`, a.codiceFiscale && a.codiceFiscale !== a.piva && `C.F. ${a.codiceFiscale}`].filter(Boolean).join(" · "),
      [a.telefono && `Tel. ${a.telefono}`, a.email].filter(Boolean).join(" · "),
      a.pec && `PEC ${a.pec}`,
    ].filter(Boolean) as string[];
    const hLogo = 46;
    const pos = this.cfg.posizioneLogo;
    let fineY = top;
    d.save();
    if (this.logo) {
      try {
        const opz = { fit: [120, hLogo] as [number, number] };
        const x = pos === "destra" ? L + W - 120 : pos === "centro" ? L + W / 2 - 60 : L;
        d.image(this.logo, x, top, pos === "destra" ? { ...opz, align: "right" } : pos === "centro" ? { ...opz, align: "center" } : opz);
        fineY = top + hLogo;
      } catch {
        /* immagine non valida: si prosegue senza logo */
      }
    }
    d.font("Helvetica").fontSize(7.5).fillColor(GRIGIO);
    if (pos === "centro") {
      let y = fineY + 4;
      for (const r of righe) {
        d.text(r, L, y, { width: W, align: "center", lineBreak: false });
        y += 9.5;
      }
      fineY = y;
    } else {
      const x = pos === "destra" ? L : L + W / 2;
      const allinea = pos === "destra" ? "left" : "right";
      let y = top;
      righe.forEach((r, i) => {
        d.font(i === 0 ? "Helvetica-Bold" : "Helvetica").fontSize(i === 0 ? 9 : 7.5).fillColor(i === 0 ? "#0f172a" : GRIGIO);
        d.text(r, x, y, { width: W / 2, align: allinea, lineBreak: false });
        y += i === 0 ? 11 : 9.5;
      });
      fineY = Math.max(fineY, y);
    }
    if (this.cfg.intestazione) {
      d.font("Helvetica").fontSize(7.5).fillColor(GRIGIO).text(this.cfg.intestazione, L, fineY + 2, { width: W, align: pos === "centro" ? "center" : "left" });
      fineY = d.y;
    }
    fineY += 6;
    d.moveTo(L, fineY).lineTo(L + W, fineY).lineWidth(1).strokeColor(this.cfg.colore).stroke();
    d.restore();
    this.altezzaTestata = fineY + 12;
    d.x = L;
    d.y = this.altezzaTestata;
    d.font("Helvetica").fontSize(9).fillColor("#0f172a");
  }

  /** Va a pagina nuova se non c'è abbastanza spazio. */
  spazioPer(altezza: number) {
    if (this.doc.y + altezza > this.fondo) this.doc.addPage();
  }

  spazio(pt = 8) {
    this.doc.y += pt;
    return this;
  }

  titolo(testo: string, sotto?: string) {
    this.spazioPer(40);
    const d = this.doc;
    d.font("Helvetica-Bold").fontSize(15).fillColor(this.cfg.colore).text(testo, this.sinistra, d.y, { width: this.larghezza });
    if (sotto) d.font("Helvetica").fontSize(9).fillColor(GRIGIO).text(sotto, { width: this.larghezza });
    d.fillColor("#0f172a").font("Helvetica").fontSize(9);
    this.spazio(6);
    return this;
  }

  sottotitolo(testo: string) {
    this.spazioPer(36);
    const d = this.doc;
    d.font("Helvetica-Bold").fontSize(11).fillColor(this.cfg.colore).text(testo, this.sinistra, d.y, { width: this.larghezza });
    d.fillColor("#0f172a").font("Helvetica").fontSize(9);
    this.spazio(3);
    return this;
  }

  paragrafo(testo: string | null | undefined, opz: { grassetto?: boolean; dimensione?: number; colore?: string; allinea?: Allinea } = {}) {
    if (!testo) return this;
    const d = this.doc;
    d.font(opz.grassetto ? "Helvetica-Bold" : "Helvetica").fontSize(opz.dimensione ?? 9).fillColor(opz.colore ?? "#0f172a");
    const h = d.heightOfString(testo, { width: this.larghezza });
    if (h < 120) this.spazioPer(h);
    d.text(testo, this.sinistra, d.y, { width: this.larghezza, align: opz.allinea ?? "left" });
    d.font("Helvetica").fontSize(9).fillColor("#0f172a");
    this.spazio(4);
    return this;
  }

  /** Blocchi etichetta: valore su più colonne. */
  coppie(voci: [string, string | number | null | undefined][], colonne = 2) {
    const d = this.doc;
    const filtrate = voci.filter(([, v]) => v !== null && v !== undefined && v !== "");
    const lw = this.larghezza / colonne;
    for (let i = 0; i < filtrate.length; i += colonne) {
      const gruppo = filtrate.slice(i, i + colonne);
      const h = Math.max(...gruppo.map(([e, v]) => d.font("Helvetica").fontSize(9).heightOfString(String(v), { width: lw - 8 }) + 10));
      this.spazioPer(h);
      const y = d.y;
      gruppo.forEach(([e, v], j) => {
        const x = this.sinistra + j * lw;
        d.font("Helvetica").fontSize(7).fillColor(GRIGIO).text(e.toUpperCase(), x, y, { width: lw - 8 });
        d.font("Helvetica").fontSize(9).fillColor("#0f172a").text(String(v), x, y + 9, { width: lw - 8 });
      });
      d.y = y + h;
    }
    d.x = this.sinistra;
    this.spazio(4);
    return this;
  }

  /** Tabella con intestazione ripetuta a ogni pagina; le righe non si spezzano. */
  tabella(colonne: ColonnaPdf[], righe: RigaPdf[], opz: { zebra?: boolean; dimensione?: number } = {}) {
    const d = this.doc;
    const fs_ = opz.dimensione ?? 8.5;
    const tot = colonne.reduce((t, c) => t + c.larghezza, 0);
    const larg = colonne.map((c) => (c.larghezza / tot) * this.larghezza);
    const pad = 4;
    const testo = (c: Cella) => (c === null || c === undefined ? "" : typeof c === "object" ? c.testo : String(c));

    const disegnaTestata = () => {
      d.font("Helvetica-Bold").fontSize(fs_ - 0.5);
      const h = Math.max(...colonne.map((c, i) => d.heightOfString(c.titolo, { width: larg[i] - pad * 2 }))) + pad * 2;
      const y = d.y;
      d.save().rect(this.sinistra, y, this.larghezza, h).fill(this.cfg.colore).restore();
      let x = this.sinistra;
      colonne.forEach((c, i) => {
        d.fillColor("#ffffff").text(c.titolo, x + pad, y + pad, { width: larg[i] - pad * 2, align: c.allinea ?? "left" });
        x += larg[i];
      });
      d.y = y + h;
      d.fillColor("#0f172a");
    };

    this.spazioPer(40);
    disegnaTestata();
    righe.forEach((r, n) => {
      d.font(r.grassetto || r.titolo ? "Helvetica-Bold" : "Helvetica").fontSize(fs_);
      const misura = r.titolo
        ? [r.celle[0], r.celle.length > 1 ? r.celle[r.celle.length - 1] : null].map((c) => d.font("Helvetica-Bold").heightOfString(testo(c) || " ", { width: this.larghezza - pad * 2 }))
        : r.celle.map((c, i) => {
            const g = typeof c === "object" && c?.grassetto;
            d.font(g || r.grassetto ? "Helvetica-Bold" : "Helvetica");
            return d.heightOfString(testo(c) || " ", { width: larg[i] - pad * 2 });
          });
      const h = Math.max(...misura) + pad * 2;
      if (d.y + h > this.fondo) {
        d.addPage();
        disegnaTestata();
      }
      const y = d.y;
      const sfondo = r.sfondo ?? (r.titolo ? "#f1f5f9" : opz.zebra && n % 2 ? "#f8fafc" : null);
      if (sfondo) d.save().rect(this.sinistra, y, this.larghezza, h).fill(sfondo).restore();
      let x = this.sinistra;
      if (r.titolo) {
        d.font("Helvetica-Bold").fillColor(r.colore ?? "#0f172a").text(testo(r.celle[0]), x + pad, y + pad, { width: this.larghezza - pad * 2 });
        // eventuale valore a destra (es. subtotale di sezione)
        const ultimo = r.celle.length > 1 ? testo(r.celle[r.celle.length - 1]) : "";
        if (ultimo) d.text(ultimo, x + pad, y + pad, { width: this.larghezza - pad * 2, align: "right" });
      } else {
        r.celle.forEach((c, i) => {
          const g = (typeof c === "object" && c?.grassetto) || r.grassetto;
          const col = (typeof c === "object" && c?.colore) || r.colore || "#0f172a";
          d.font(g ? "Helvetica-Bold" : "Helvetica").fillColor(col).text(testo(c), x + pad, y + pad, { width: larg[i] - pad * 2, align: colonne[i]?.allinea ?? "left" });
          x += larg[i];
        });
      }
      d.moveTo(this.sinistra, y + h).lineTo(this.sinistra + this.larghezza, y + h).lineWidth(0.5).strokeColor(GRIGIO_CHIARO).stroke();
      d.y = y + h;
    });
    d.x = this.sinistra;
    d.font("Helvetica").fontSize(9).fillColor("#0f172a");
    this.spazio(8);
    return this;
  }

  /** Riquadro dei totali allineato a destra. */
  riepilogo(voci: [string, string, boolean?][]) {
    const d = this.doc;
    const w = Math.min(300, this.larghezza);
    const x = this.sinistra + this.larghezza - w;
    this.spazioPer(voci.length * 16 + 10);
    for (const [e, v, g] of voci) {
      const y = d.y;
      if (g) d.save().rect(x, y - 2, w, 17).fill("#f1f5f9").restore();
      let dim = g ? 10.5 : 9;
      d.font(g ? "Helvetica-Bold" : "Helvetica").fontSize(dim).fillColor("#0f172a");
      const largV = d.widthOfString(v);
      // l'etichetta si rimpicciolisce invece di andare a capo
      while (dim > 6.5 && d.widthOfString(e) > w - largV - 20) d.fontSize((dim -= 0.5));
      d.text(e, x + 6, y + 1, { width: w - largV - 16, lineBreak: false });
      d.fontSize(g ? 10.5 : 9).text(v, x + 6, y + 1, { width: w - 12, align: "right", lineBreak: false });
      d.y = y + 17;
    }
    d.x = this.sinistra;
    d.font("Helvetica").fontSize(9);
    this.spazio(8);
    return this;
  }

  /** Spazi per le firme. */
  firme(etichette: string[], immagini: (Buffer | null)[] = []) {
    const d = this.doc;
    this.spazioPer(90);
    this.spazio(18);
    const w = this.larghezza / etichette.length;
    const y = d.y;
    etichette.forEach((e, i) => {
      const x = this.sinistra + i * w + 10;
      d.font("Helvetica").fontSize(8.5).fillColor(GRIGIO).text(e, x, y, { width: w - 20 });
      const img = immagini[i];
      if (img) {
        try {
          d.image(img, x, y + 12, { fit: [w - 40, 40] });
        } catch {}
      }
      d.moveTo(x, y + 58).lineTo(x + w - 30, y + 58).lineWidth(0.7).strokeColor("#94a3b8").stroke();
    });
    d.y = y + 70;
    d.x = this.sinistra;
    return this;
  }

  immagine(buf: Buffer, opz: { larghezza?: number; altezza?: number } = {}) {
    const d = this.doc;
    const h = opz.altezza ?? 160;
    this.spazioPer(h + 6);
    try {
      d.image(buf, this.sinistra, d.y, { fit: [opz.larghezza ?? this.larghezza, h] });
      d.y += h + 6;
    } catch {
      /* immagine non leggibile */
    }
    d.x = this.sinistra;
    return this;
  }

  /** Chiude il documento: piè di pagina e numeri di pagina, restituisce i byte. */
  async fine(): Promise<Buffer> {
    const d = this.doc;
    const pezzi: Buffer[] = [];
    d.on("data", (b: Buffer) => pezzi.push(b));
    const finito = new Promise<Buffer>((ok) => d.on("end", () => ok(Buffer.concat(pezzi))));
    if (this.cfg.noteLegali) this.paragrafo(this.cfg.noteLegali, { dimensione: 7, colore: GRIGIO });
    const { start, count } = d.bufferedPageRange();
    for (let i = start; i < start + count; i++) {
      d.switchToPage(i);
      const y = d.page.height - d.page.margins.bottom + 16;
      const vecchioFondo = d.page.margins.bottom;
      d.page.margins.bottom = 0; // permette di scrivere nel margine
      d.font("Helvetica").fontSize(7).fillColor(GRIGIO);
      if (this.piede) d.text(this.piede, this.sinistra, y, { width: this.larghezza - 80, lineBreak: false, ellipsis: true });
      d.text(`Pagina ${i - start + 1} di ${count}`, this.sinistra, y, { width: this.larghezza, align: "right", lineBreak: false });
      d.page.margins.bottom = vecchioFondo;
    }
    d.end();
    return finito;
  }
}

/** Invia un PDF al browser (aperto in una nuova scheda o scaricato). */
export function inviaPdf(res: Response, dati: Buffer, nomeFile: string, scarica = false) {
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Length", dati.length);
  res.setHeader("Content-Disposition", `${scarica ? "attachment" : "inline"}; filename="${nomeFileSicuro(nomeFile)}.pdf"`);
  res.setHeader("Cache-Control", "no-store");
  res.send(dati);
}
