// Anteprima di una stampa con dati inventati e chiaramente marcati "ESEMPIO", generata con la
// configurazione che l'utente sta modificando (non ancora salvata) in Impostazioni > Stampe e documenti.
import { Pdf, type ColonnaPdf, type RigaPdf } from "./base";
import { immagineAzienda } from "../routes/impostazioni";
import type { ConfigStampa } from "../../shared/config";
import { TIPI_STAMPA, etichetta } from "../../shared/costanti";
import { riepilogoPreventivo, totaleVoce, aggiungiGiorni, oggiRoma } from "../../shared/calcoli";
import { euro, numero, data, perc } from "../../shared/formati";

interface VoceEsempio { codice: string; descrizione: string; um: string; quantita: number; prezzo: number }
const SEZIONI: { titolo: string; voci: VoceEsempio[] }[] = [
  {
    titolo: "Demolizioni e rimozioni",
    voci: [
      { codice: "DEM.01", descrizione: "Rimozione di pavimento esistente compreso massetto (esempio)", um: "mq", quantita: 42.5, prezzo: 18 },
      { codice: "DEM.02", descrizione: "Demolizione di tramezzi in laterizio (esempio)", um: "mq", quantita: 12, prezzo: 22.5 },
    ],
  },
  {
    titolo: "Pavimenti",
    voci: [
      { codice: "PAV.01", descrizione: "Realizzazione di massetto sabbia e cemento (esempio)", um: "mq", quantita: 42.5, prezzo: 21 },
      { codice: "PAV.02", descrizione: "Posa di pavimento in gres porcellanato (esempio)", um: "mq", quantita: 42.5, prezzo: 32 },
      { codice: "PAV.03", descrizione: "Battiscopa in legno (esempio)", um: "ml", quantita: 38, prezzo: 9.5 },
    ],
  },
  {
    titolo: "Pareti e tinteggiature",
    voci: [{ codice: "TIN.01", descrizione: "Tinteggiatura pareti e soffitti, due mani (esempio)", um: "a corpo", quantita: 1, prezzo: 1450 }],
  },
];
const SCONTO = 5;
const IVA = 10;

/** Filigrana diagonale "ESEMPIO" disegnata sotto il contenuto di ogni pagina. */
function filigrana(pdf: Pdf) {
  const d = pdf.doc;
  const x = d.x;
  const y = d.y;
  const cx = d.page.width / 2;
  const cy = d.page.height / 2;
  d.save();
  d.rotate(-35, { origin: [cx, cy] });
  d.font("Helvetica-Bold").fontSize(110).fillColor("#94a3b8").fillOpacity(0.18);
  d.text("ESEMPIO", cx - 300, cy - 55, { width: 600, align: "center", lineBreak: false });
  d.restore();
  d.fillOpacity(1).font("Helvetica").fontSize(9).fillColor("#0f172a");
  d.x = x;
  d.y = y;
}

export async function pdfAnteprima(tipo: string, cfg: ConfigStampa): Promise<Buffer> {
  const nomeTipo = etichetta(TIPI_STAMPA, tipo) || "Documento";
  const pdf = await Pdf.crea(tipo, `Anteprima - ${nomeTipo}`, { cfg });
  filigrana(pdf);
  pdf.doc.on("pageAdded", () => filigrana(pdf));

  const oggi = oggiRoma();
  pdf.titolo(`${nomeTipo} N. ESEMPIO-0001`, `Data ${data(oggi)} · documento di esempio: i dati non sono reali`);
  pdf.paragrafo("ESEMPIO - anteprima delle impostazioni di stampa, non valida come documento.", { grassetto: true, colore: "#b91c1c", dimensione: 8 });

  pdf.coppie([
    ["Cliente", "Mario Rossi (esempio)"],
    ["Indirizzo del cantiere", "Via dell'Esempio 1, 00100 Città"],
    ["Oggetto", "Ristrutturazione appartamento (esempio)"],
    ["Validità", `30 giorni, fino al ${data(aggiungiGiorni(oggi, 30))}`],
  ]);

  if (cfg.introduzione) pdf.paragrafo(cfg.introduzione).spazio(4);

  // colonne secondo le impostazioni; la descrizione c'è sempre
  const col = cfg.colonne;
  const soloTotali = cfg.soloTotaliSezione;
  const colonne: (ColonnaPdf & { k: string })[] = [{ k: "n", titolo: "N.", larghezza: 0.07 }];
  if (col.codice && !soloTotali) colonne.push({ k: "codice", titolo: "Codice", larghezza: 0.11 });
  colonne.push({ k: "descrizione", titolo: "Descrizione", larghezza: 0.42 });
  if (!soloTotali) {
    if (col.um) colonne.push({ k: "um", titolo: "UM", larghezza: 0.08, allinea: "center" });
    if (col.quantita) colonne.push({ k: "quantita", titolo: "Quantità", larghezza: 0.1, allinea: "right" });
    if (col.prezzo) colonne.push({ k: "prezzo", titolo: "Prezzo", larghezza: 0.11, allinea: "right" });
    if (col.totale) colonne.push({ k: "totale", titolo: "Totale", larghezza: 0.12, allinea: "right" });
  } else {
    colonne.push({ k: "totale", titolo: "Totale sezione", larghezza: 0.16, allinea: "right" });
  }

  const righe: RigaPdf[] = [];
  const tutte: { prezzo: number; quantita: number }[] = [];
  SEZIONI.forEach((s, i) => {
    const sub = s.voci.reduce((t, v) => t + totaleVoce(v.prezzo, v.quantita), 0);
    tutte.push(...s.voci);
    if (soloTotali) {
      righe.push({ celle: colonne.map((c) => (c.k === "n" ? String(i + 1) : c.k === "descrizione" ? { testo: s.titolo, grassetto: true } : c.k === "totale" ? euro(sub) : "")) });
      return;
    }
    // riga di sezione: il subtotale va nell'ultima cella; la si fa coincidere con la colonna Descrizione
    // perché Pdf.tabella misura l'altezza delle celle con la larghezza della colonna di pari indice
    const iDesc = colonne.findIndex((c) => c.k === "descrizione");
    const celleSezione: string[] = Array(iDesc + 1).fill("");
    celleSezione[0] = `${i + 1}. ${s.titolo}`;
    celleSezione[iDesc] = col.totale ? `Subtotale ${euro(sub)}` : "";
    righe.push({ titolo: true, celle: celleSezione });
    s.voci.forEach((v, j) => {
      const val: Record<string, string> = {
        n: `${i + 1}.${j + 1}`, codice: v.codice, descrizione: v.descrizione, um: v.um,
        quantita: numero(v.quantita, v.quantita % 1 ? 2 : 0), prezzo: euro(v.prezzo), totale: euro(totaleVoce(v.prezzo, v.quantita)),
      };
      righe.push({ celle: colonne.map((c) => val[c.k] ?? "") });
    });
  });
  pdf.sottotitolo("Descrizione dei lavori");
  pdf.tabella(colonne, righe, { zebra: !soloTotali });

  const sconto = cfg.mostraSconto ? SCONTO : 0;
  const ri = riepilogoPreventivo(tutte, { sconto, iva: IVA });
  const voci: [string, string, boolean?][] = [["Imponibile", euro(ri.imponibile)]];
  if (cfg.mostraSconto) {
    voci.push([`Sconto ${perc(SCONTO)}`, `- ${euro(ri.sconto)}`]);
    voci.push(["Imponibile scontato", euro(ri.imponibileScontato)]);
  }
  voci.push([`IVA ${perc(IVA)}`, euro(ri.iva)]);
  voci.push(["Totale", euro(ri.totale), true]);
  pdf.riepilogo(voci);

  pdf.coppie([["Tempi di esecuzione", "Circa 45 giorni lavorativi dall'inizio dei lavori (esempio)"]], 1);
  pdf.sottotitolo("Condizioni di pagamento");
  pdf.tabella(
    [{ titolo: "Rata", larghezza: 0.6 }, { titolo: "%", larghezza: 0.15, allinea: "right" }, { titolo: "Importo", larghezza: 0.25, allinea: "right" }],
    [["Alla firma", 30], ["A metà lavori", 40], ["A fine lavori", 30]].map(([d, p]) => ({ celle: [String(d), perc(Number(p)), euro((ri.totale * Number(p)) / 100)] })),
  );

  if (cfg.condizioni) {
    pdf.sottotitolo("Condizioni generali");
    pdf.paragrafo(cfg.condizioni, { dimensione: 8 });
  }

  if (cfg.firma) {
    const firmaAzienda = cfg.firmaAzienda ? await immagineAzienda("firma").catch(() => null) : null;
    pdf.firme(["Firma del cliente per accettazione", "Timbro e firma dell'azienda"], [null, firmaAzienda]);
  }
  // le note legali e il piè di pagina li aggiunge pdf.fine()
  return pdf.fine();
}
