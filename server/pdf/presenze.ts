// Foglio presenze mensile in PDF (orizzontale) per il commercialista.
import { Pdf, type ColonnaPdf, type RigaPdf, type Cella } from "./base";
import { CODICI_PRESENZA } from "../../shared/costanti";
import * as F from "../../shared/formati";
import type { DatiMese } from "../moduli/amministrazione/presenze";

const num = (v: number) => (v ? F.numero(v, 2) : "");

export async function pdfPresenze(d: DatiMese): Promise<Buffer> {
  const pdf = await Pdf.crea("generico", `Foglio presenze ${d.titolo}`, { orizzontale: true });
  pdf.titolo(`Foglio presenze - ${d.titolo}`, `${d.persone.length} persone · ore ordinarie ${F.numero(d.totaleGenerale.ordinarie, 2)} · straordinari ${F.numero(d.totaleGenerale.straordinarie, 2)}`);

  if (!d.persone.length) {
    pdf.paragrafo("Nessuna persona da mostrare per questo mese.");
    return pdf.fine();
  }

  const perCella = new Map(d.presenze.map((p) => [`${p.tipoPersona}-${p.personaId}|${p.data}`, p]));
  const colonne: ColonnaPdf[] = [
    { titolo: "Persona", larghezza: 9 },
    ...d.giorni.map((g) => ({ titolo: `${g.giorno}\n${g.settimana.slice(0, 2)}`, larghezza: 1.6, allinea: "center" as const })),
    { titolo: "Ord.", larghezza: 2.6, allinea: "right" },
    { titolo: "Str.", larghezza: 2.6, allinea: "right" },
    { titolo: "Assenze", larghezza: 5 },
  ];
  const righe: RigaPdf[] = d.persone.map((p) => {
    const t = d.totali[p.chiave];
    const celle: Cella[] = [p.nome + (p.tipo === "artigiano" ? " (art.)" : "")];
    for (const g of d.giorni) {
      const x = perCella.get(`${p.chiave}|${g.data}`);
      let testo = "";
      if (x?.ore && x.codice) testo = `${F.numero(x.ore, 1)}${x.codice}`;
      else if (x?.ore) testo = F.numero(x.ore, 1);
      else if (x?.codice) testo = x.codice;
      celle.push(g.festivo ? { testo, colore: "#b91c1c" } : testo);
    }
    celle.push(num(t?.ordinarie ?? 0), { testo: num(t?.straordinarie ?? 0), grassetto: !!t?.straordinarie });
    celle.push(Object.entries(t?.codici ?? {}).map(([c, n]) => `${c} ${n}`).join(", "));
    return { celle };
  });
  righe.push({
    grassetto: true, sfondo: "#f1f5f9",
    celle: ["Totale", ...d.giorni.map(() => ""), num(d.totaleGenerale.ordinarie), num(d.totaleGenerale.straordinarie),
      Object.entries(d.totaleGenerale.codici).map(([c, n]) => `${c} ${n}`).join(", ")],
  });
  pdf.tabella(colonne, righe, { dimensione: 6, zebra: true });

  // riepilogo per persona
  const cantieri = new Map(d.cantieri.map((c) => [String(c.id), c.titolo]));
  pdf.sottotitolo("Riepilogo per persona");
  pdf.tabella(
    [
      { titolo: "Persona", larghezza: 16 },
      { titolo: "Giorni lavorati", larghezza: 6, allinea: "right" },
      { titolo: "Ore ordinarie", larghezza: 6, allinea: "right" },
      { titolo: "Straordinari", larghezza: 6, allinea: "right" },
      { titolo: "Totale ore", larghezza: 6, allinea: "right" },
      { titolo: "Assenze e permessi", larghezza: 14 },
      { titolo: "Ore per cantiere", larghezza: 26 },
    ],
    d.persone.map((p) => {
      const t = d.totali[p.chiave];
      return {
        celle: [
          p.nome, String(t?.giorniLavorati ?? 0), num(t?.ordinarie ?? 0), num(t?.straordinarie ?? 0), num(t?.ore ?? 0),
          Object.entries(t?.codici ?? {}).map(([c, n]) => `${CODICI_PRESENZA.find((x) => x.valore === c)?.etichetta ?? c}: ${n}`).join(", "),
          Object.entries(t?.perCantiere ?? {}).map(([k, o]) => `${k === "0" ? "Senza cantiere" : cantieri.get(k) ?? `Cantiere ${k}`}: ${F.numero(o, 2)}`).join("; "),
        ],
      };
    }),
    { dimensione: 7.5, zebra: true },
  );
  pdf.paragrafo(`Legenda: ${CODICI_PRESENZA.map((c) => `${c.valore} = ${c.etichetta}`).join(" · ")}. Le ore oltre le 8 al giorno sono conteggiate come straordinario. I giorni festivi sono in rosso.`, { dimensione: 7.5, colore: "#475569" });
  return pdf.fine();
}
