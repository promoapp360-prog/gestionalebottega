// PDF del preventivo per il cliente (Impostazioni > Stampe > Preventivo).
// Mostra i prezzi già comprensivi della maggiorazione interna, senza alcuna riga che la riveli;
// mai prezzi di subappalto, margini, minimo infissi o note interne.
import { Pdf, type ColonnaPdf, type RigaPdf } from "./base";
import { immagineAzienda } from "../routes/impostazioni";
import { perIlCliente, type PreventivoCompleto } from "../moduli/preventivi/dati";
import { aggiungiGiorni, importoRata, totaleVoce } from "../../shared/calcoli";
import { data, euro, indirizzo, nomeCliente, numero, perc } from "../../shared/formati";

export async function pdfPreventivo(completo: PreventivoCompleto): Promise<Buffer> {
  // sempre la versione "per il cliente", anche se arriva l'albero con i dati interni
  const c = perIlCliente(completo);
  const p = c.preventivo;
  const r = c.riepilogo;
  const titolo = `Preventivo ${p.numero}${(p.revisione ?? 1) > 1 ? ` (rev. ${p.revisione})` : ""}`;
  const pdf = await Pdf.crea("preventivo", titolo);
  const cfg = pdf.cfg;

  pdf.titolo(titolo, [p.data ? `del ${data(p.data)}` : "", p.validitaGiorni ? `valido ${p.validitaGiorni} giorni${p.data ? ` (fino al ${data(aggiungiGiorni(p.data, p.validitaGiorni))})` : ""}` : ""].filter(Boolean).join(" · "));

  const cl = c.cliente;
  pdf.sottotitolo("Cliente");
  pdf.coppie([
    ["Nome", nomeCliente(cl as any)],
    ["Indirizzo", indirizzo(cl as any)],
    ["Codice fiscale", cl?.codiceFiscale],
    ["Partita IVA", cl?.piva],
    ["Telefono", cl?.cellulare],
    ["Email", cl?.email],
  ]);
  pdf.coppie([
    ["Indirizzo del cantiere", p.indirizzoCantiere],
    ["Oggetto", p.oggetto],
  ], 1);

  pdf.paragrafo(cfg.introduzione);
  pdf.spazio(4);

  // ---------- sezioni e voci ----------
  const col = cfg.colonne;
  const soloTotali = cfg.soloTotaliSezione;
  const colonne: (ColonnaPdf & { k: string })[] = [{ k: "n", titolo: "N.", larghezza: 0.07 }];
  if (col.codice) colonne.push({ k: "codice", titolo: "Codice", larghezza: 0.1 });
  colonne.push({ k: "descrizione", titolo: "Descrizione", larghezza: 0.45 });
  if (col.um) colonne.push({ k: "um", titolo: "UM", larghezza: 0.07, allinea: "center" });
  if (col.quantita) colonne.push({ k: "quantita", titolo: "Quantità", larghezza: 0.1, allinea: "right" });
  if (col.prezzo && !soloTotali) colonne.push({ k: "prezzo", titolo: "Prezzo", larghezza: 0.12, allinea: "right" });
  if (col.totale && !soloTotali) colonne.push({ k: "totale", titolo: "Totale", larghezza: 0.13, allinea: "right" });

  const righe: RigaPdf[] = [];
  c.sezioni.forEach((s, i) => {
    const subtotale = s.voci.filter((v) => v.tipo === "voce").reduce((t, v) => t + totaleVoce(v.prezzo, v.quantita), 0);
    righe.push({ titolo: true, celle: [`${i + 1}. ${s.titolo}`, euro(subtotale)] });
    let n = 0;
    for (const v of s.voci) {
      if (v.tipo === "testo") {
        righe.push({ celle: colonne.map((k) => (k.k === "descrizione" ? { testo: v.descrizione } : "")), colore: "#334155" });
        continue;
      }
      n++;
      const valori: Record<string, string> = {
        n: `${i + 1}.${n}`, codice: v.codice ?? "", descrizione: v.descrizione, um: v.um ?? "",
        quantita: numero(v.quantita, 3), prezzo: euro(v.prezzo), totale: euro(totaleVoce(v.prezzo, v.quantita)),
      };
      righe.push({ celle: colonne.map((k) => valori[k.k]), grassetto: v.evidenziata });
    }
  });
  if (righe.length) pdf.tabella(colonne, righe);

  // ---------- riepilogo ----------
  const sconto = (r.sconto ?? 0) > 0;
  const voci: [string, string, boolean?][] = [];
  if (sconto && cfg.mostraSconto) {
    voci.push(["Imponibile", euro(r.imponibile)]);
    voci.push([`Sconto ${perc(p.sconto)}`, `- ${euro(r.sconto)}`]);
    voci.push(["Imponibile scontato", euro(r.imponibileScontato)]);
  } else {
    voci.push(["Imponibile", euro(r.imponibileScontato)]);
  }
  voci.push([`IVA ${perc(p.iva)}`, euro(r.iva)]);
  voci.push(["Totale", euro(r.totale), true]);
  pdf.riepilogo(voci);

  if (p.tempiEsecuzione) {
    pdf.sottotitolo("Tempi di esecuzione");
    pdf.paragrafo(p.tempiEsecuzione);
  }

  const rate = (p.rate ?? []).filter((x) => x.descrizione || x.percentuale);
  if (rate.length || p.condizioniPagamento) {
    pdf.sottotitolo("Condizioni di pagamento");
    if (rate.length) {
      pdf.tabella(
        [{ titolo: "Rata", larghezza: 0.6 }, { titolo: "%", larghezza: 0.15, allinea: "right" }, { titolo: "Importo (IVA inclusa)", larghezza: 0.25, allinea: "right" }],
        rate.map((x) => ({ celle: [x.descrizione, perc(x.percentuale), euro(importoRata(r.totale, x.percentuale))] })),
      );
    }
    pdf.paragrafo(p.condizioniPagamento);
  }

  if (p.noteCliente) {
    pdf.sottotitolo("Note");
    pdf.paragrafo(p.noteCliente);
  }
  if (cfg.condizioni) {
    pdf.sottotitolo("Condizioni generali");
    pdf.paragrafo(cfg.condizioni, { dimensione: 8 });
  }

  if (cfg.firma) {
    const firmaAzienda = cfg.firmaAzienda ? await immagineAzienda("firma").catch(() => null) : null;
    pdf.firme(["Per accettazione, il Cliente (data e firma)", `Per ${pdf.azienda.ragioneSociale || "l'azienda"}`], [null, firmaAzienda]);
  }
  return pdf.fine();
}
