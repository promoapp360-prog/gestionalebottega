// PDF della Cassa: prima nota e rendiconto (impostazioni di stampa "generico").
import { Pdf, type RigaPdf } from "./base";
import * as F from "../../shared/formati";
import type { primaNota, rendiconto } from "../moduli/cassa/dati";

type PrimaNota = Awaited<ReturnType<typeof primaNota>>;
type Rendiconto = Awaited<ReturnType<typeof rendiconto>>;

const colore = (v: number) => (v < 0 ? "#b91c1c" : undefined);

export function descriviPeriodo(da?: string, a?: string): string {
  if (da && a) return `dal ${F.data(da)} al ${F.data(a)}`;
  if (da) return `dal ${F.data(da)}`;
  if (a) return `fino al ${F.data(a)}`;
  return "tutto il periodo";
}

export async function pdfPrimaNota(p: PrimaNota): Promise<Buffer> {
  const pdf = await Pdf.crea("generico", "Prima nota", { orizzontale: true });
  const filtri = [
    p.conto ? `Conto: ${p.conto}` : "Tutti i conti",
    p.filtri.categoria ? `Categoria: ${p.filtri.categoria === "__nessuna" ? "senza categoria" : p.filtri.categoria}` : null,
    p.cantiere ? `Cantiere: ${p.cantiere}` : null,
  ].filter(Boolean).join(" · ");
  pdf.titolo("Prima nota", `${descriviPeriodo(p.filtri.da, p.filtri.a)} · ${filtri}`);
  pdf.coppie([
    [p.filtroParziale ? "Partenza (solo movimenti filtrati)" : "Saldo iniziale", F.euro(p.saldoIniziale)],
    ["Entrate", F.euro(p.totali.entrate)],
    ["Uscite", F.euro(p.totali.uscite)],
    ["Saldo finale", F.euro(p.totali.saldoFinale)],
  ], 4);
  const righe: RigaPdf[] = [];
  righe.push({ celle: ["", p.filtroParziale ? "Partenza" : "Saldo iniziale", "", "", "", "", "", F.euro(p.saldoIniziale)], grassetto: true });
  for (const g of p.giorni) {
    for (const m of g.movimenti) {
      righe.push({
        celle: [F.data(m.data), m.descrizione ?? "", m.conto, m.categoria ?? "", m.cantiere ?? "",
          m.importo >= 0 ? F.euro(m.importo) : "", m.importo < 0 ? F.euro(-m.importo) : "", { testo: F.euro(m.saldo), colore: colore(m.saldo) }],
      });
    }
    righe.push({ celle: ["", `Totale ${F.data(g.data)}`, "", "", "", F.euro(g.entrate), F.euro(g.uscite), { testo: F.euro(g.saldo), colore: colore(g.saldo) }], grassetto: true, sfondo: "#f1f5f9" });
  }
  righe.push({ celle: ["", "Totale periodo", "", "", "", F.euro(p.totali.entrate), F.euro(p.totali.uscite), F.euro(p.totali.saldoFinale)], grassetto: true, sfondo: "#e2e8f0" });
  pdf.tabella([
    { titolo: "Data", larghezza: 0.08 },
    { titolo: "Descrizione", larghezza: 0.3 },
    { titolo: "Conto", larghezza: 0.1 },
    { titolo: "Categoria", larghezza: 0.11 },
    { titolo: "Cantiere", larghezza: 0.12 },
    { titolo: "Entrate", larghezza: 0.09, allinea: "right" },
    { titolo: "Uscite", larghezza: 0.09, allinea: "right" },
    { titolo: "Saldo", larghezza: 0.11, allinea: "right" },
  ], righe, { zebra: true, dimensione: 8 });
  if (!p.giorni.length) pdf.paragrafo("Nessun movimento nel periodo scelto.");
  return pdf.fine();
}

export async function pdfRendiconto(r: Rendiconto): Promise<Buffer> {
  const pdf = await Pdf.crea("generico", `Rendiconto ${r.anno}`, { orizzontale: true });
  pdf.titolo(`Rendiconto ${r.anno}`, "Ricavi (rate incassate e fatture emesse incassate non legate a rate), spese di cantiere pagate, costi fissi (IVA esclusa)");
  pdf.coppie([
    ["Ricavi", F.euro(r.totali.ricavi)], ["Spese di cantiere", F.euro(r.totali.speseCantiere)],
    ["Costi fissi", F.euro(r.totali.costiFissi)], ["Utile", `${F.euro(r.totali.utile)} (${F.perc(r.marginePerc)})`],
  ], 4);
  const righe: RigaPdf[] = r.mesi.map((m) => ({
    celle: [F.mese(m.mese), F.euro(m.ricavi), F.euro(m.speseCantiere), F.euro(m.costiFissi), { testo: F.euro(m.utile), colore: colore(m.utile), grassetto: true }],
  }));
  righe.push({ celle: ["Totale", F.euro(r.totali.ricavi), F.euro(r.totali.speseCantiere), F.euro(r.totali.costiFissi), { testo: F.euro(r.totali.utile), colore: colore(r.totali.utile) }], grassetto: true, sfondo: "#e2e8f0" });
  pdf.tabella([
    { titolo: "Mese", larghezza: 0.2 },
    { titolo: "Ricavi", larghezza: 0.2, allinea: "right" },
    { titolo: "Spese di cantiere", larghezza: 0.2, allinea: "right" },
    { titolo: "Costi fissi", larghezza: 0.2, allinea: "right" },
    { titolo: "Utile", larghezza: 0.2, allinea: "right" },
  ], righe, { zebra: true });

  pdf.spazio(10);
  pdf.sottotitolo("Margine per cantiere");
  if (!r.cantieri.length) pdf.paragrafo("Nessun cantiere con importi o costi.");
  else {
    pdf.tabella([
      { titolo: "Cantiere", larghezza: 0.22 },
      { titolo: "Importo aggiornato", larghezza: 0.11, allinea: "right" },
      { titolo: "Costi previsti", larghezza: 0.11, allinea: "right" },
      { titolo: "Utile previsto", larghezza: 0.11, allinea: "right" },
      { titolo: "Margine %", larghezza: 0.08, allinea: "right" },
      { titolo: "Incassato", larghezza: 0.11, allinea: "right" },
      { titolo: "Costi pagati", larghezza: 0.11, allinea: "right" },
      { titolo: "Utile realizzato", larghezza: 0.11, allinea: "right" },
    ], r.cantieri.map((c) => ({
      celle: [c.nome, F.euro(c.importoAggiornato), F.euro(c.costiPrevisti), { testo: F.euro(c.utilePrevisto), colore: colore(c.utilePrevisto) },
        F.perc(c.marginePrevistoPerc), F.euro(c.incassato), F.euro(c.costiPagati), { testo: F.euro(c.utileRealizzato), colore: colore(c.utileRealizzato) }],
    })), { zebra: true, dimensione: 8 });
  }
  return pdf.fine();
}
