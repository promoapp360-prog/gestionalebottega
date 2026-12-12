// PDF della scheda sopralluogo (tipo stampa "sopralluogo"): dati, misure per piano con totali, infissi, lavorazioni, note.
import { eq } from "drizzle-orm";
import { db, schema } from "../db";
import { Pdf, type RigaPdf } from "./base";
import { calcolaStanza, totaliStanze, num } from "../../shared/calcoli";
import { data, dataOra, indirizzo, nomeCliente, numero } from "../../shared/formati";
import { STATI_PRATICA, TIPI_LAVORO, etichetta } from "../../shared/costanti";
import { caricaSopralluogo, catalogoLavorazioni, raggruppaPerPiano } from "../moduli/clienti/dati-sopralluogo";

const n2 = (v: unknown) => numero(num(v as any), 2);

export async function pdfSopralluogo(praticaId: number): Promise<{ buffer: Buffer; nome: string }> {
  const [pratica] = await db.select().from(schema.pratiche).where(eq(schema.pratiche.id, praticaId));
  const [cliente] = await db.select().from(schema.clienti).where(eq(schema.clienti.id, pratica.clienteId));
  const [comm] = await db.select({ nome: schema.utenti.nome }).from(schema.utenti).where(eq(schema.utenti.id, pratica.commercialeId));
  const sop = await caricaSopralluogo(praticaId);
  const catalogo = await catalogoLavorazioni();

  const pdf = await Pdf.crea("sopralluogo", "Scheda sopralluogo");
  pdf.titolo("Scheda sopralluogo", `Pratica n. ${pratica.id}${pratica.titolo ? ` · ${pratica.titolo}` : ""}`);
  pdf.coppie([
    ["Cliente", nomeCliente(cliente)],
    ["Telefono", cliente.cellulare],
    ["Indirizzo", indirizzo(cliente)],
    ["Email", cliente.email],
    ["Data del sopralluogo", data(sop.data)],
    ["Tipo di lavoro", etichetta(TIPI_LAVORO, sop.tipoLavoro)],
    ["Commerciale", comm?.nome],
    ["Stato della pratica", etichetta(STATI_PRATICA, pratica.stato)],
    ["Stato della scheda", sop.confermato ? `Confermata il ${dataOra(sop.confermatoIl)}` : "Bozza"],
  ], 2);
  if (pratica.descrizione) {
    pdf.sottotitolo("Descrizione del lavoro");
    pdf.paragrafo(pratica.descrizione);
  }

  // ---------- misure ----------
  pdf.sottotitolo("Misure per piano e per stanza");
  if (!sop.stanze.length) {
    pdf.paragrafo("Nessuna stanza misurata.", { colore: "#64748b" });
  } else {
    const colonne = [
      { titolo: "Stanza", larghezza: 2.2 },
      { titolo: "Lato A (m)", larghezza: 1, allinea: "right" as const },
      { titolo: "Lato B (m)", larghezza: 1, allinea: "right" as const },
      { titolo: "Altezza (m)", larghezza: 1, allinea: "right" as const },
      { titolo: "Pavimento (mq)", larghezza: 1.2, allinea: "right" as const },
      { titolo: "Pareti (mq)", larghezza: 1.1, allinea: "right" as const },
      { titolo: "Pav. + soffitto (mq)", larghezza: 1.3, allinea: "right" as const },
      { titolo: "Battiscopa (ml)", larghezza: 1.2, allinea: "right" as const },
    ];
    const righe: RigaPdf[] = [];
    for (const [piano, stanze] of raggruppaPerPiano(sop.stanze)) {
      righe.push({ titolo: true, celle: [piano] });
      for (const s of stanze) {
        const c = calcolaStanza(s);
        const manuale = (k: keyof typeof c) => (num(s[k]) !== null ? " *" : "");
        righe.push({
          celle: [s.nome, n2(s.latoA), n2(s.latoB), n2(s.altezza),
            n2(c.mqPavimento) + manuale("mqPavimento"), n2(c.mqPareti) + manuale("mqPareti"),
            n2(c.mqPavSoffitto) + manuale("mqPavSoffitto"), n2(c.mlBattiscopa) + manuale("mlBattiscopa")],
        });
      }
      const t = totaliStanze(stanze);
      righe.push({ grassetto: true, sfondo: "#f8fafc", celle: [`Totale ${piano}`, "", "", "", n2(t.mqPavimento), n2(t.mqPareti), n2(t.mqPavSoffitto), n2(t.mlBattiscopa)] });
    }
    const tot = totaliStanze(sop.stanze);
    righe.push({ grassetto: true, sfondo: "#e2e8f0", celle: ["TOTALE GENERALE", "", "", "", n2(tot.mqPavimento), n2(tot.mqPareti), n2(tot.mqPavSoffitto), n2(tot.mlBattiscopa)] });
    pdf.tabella(colonne, righe, { dimensione: 8 });
    if (sop.stanze.some((s) => ["mqPavimento", "mqPareti", "mqPavSoffitto", "mlBattiscopa"].some((k) => num((s as any)[k]) !== null))) {
      pdf.paragrafo("* valore corretto a mano", { dimensione: 7, colore: "#64748b" });
    }
  }

  // ---------- infissi ----------
  pdf.sottotitolo("Infissi");
  if (!sop.infissi.length) {
    pdf.paragrafo("Nessun infisso rilevato.", { colore: "#64748b" });
  } else {
    pdf.tabella(
      [
        { titolo: "Tipo", larghezza: 2 },
        { titolo: "Larghezza (m)", larghezza: 1, allinea: "right" },
        { titolo: "Altezza (m)", larghezza: 1, allinea: "right" },
        { titolo: "Quantità", larghezza: 0.8, allinea: "right" },
        { titolo: "Note", larghezza: 2.5 },
      ],
      [
        ...sop.infissi.map((i) => ({ celle: [i.tipo, n2(i.larghezza), n2(i.altezza), n2(i.quantita), i.note] })),
        { grassetto: true, sfondo: "#f8fafc", celle: ["Totale pezzi", "", "", n2(sop.infissi.reduce((t, i) => t + (num(i.quantita) ?? 1), 0)), ""] },
      ],
      { zebra: true },
    );
  }

  // ---------- lavorazioni ----------
  pdf.sottotitolo("Lavorazioni previste");
  if (!sop.lavorazioni.length) {
    pdf.paragrafo("Nessuna lavorazione indicata.", { colore: "#64748b" });
  } else {
    const righe: RigaPdf[] = [];
    const gruppi = new Map<string, RigaPdf[]>();
    const ordine = (codice: string) => { const i = catalogo.findIndex((l) => l.codice === codice); return i < 0 ? 9999 : i; };
    for (const l of [...sop.lavorazioni].sort((a, b) => ordine(a.codice) - ordine(b.codice))) {
      const def = catalogo.find((x) => x.codice === l.codice);
      const g = def?.gruppo ?? "Altre lavorazioni";
      if (!gruppi.has(g)) gruppi.set(g, []);
      gruppi.get(g)!.push({ celle: [def?.etichetta ?? l.codice, l.quantita !== null ? n2(l.quantita) : "", def?.um ?? "", l.note] });
    }
    for (const [g, r] of gruppi) righe.push({ titolo: true, celle: [g] }, ...r);
    pdf.tabella(
      [
        { titolo: "Lavorazione", larghezza: 2.6 },
        { titolo: "Quantità", larghezza: 1, allinea: "right" },
        { titolo: "UM", larghezza: 0.7 },
        { titolo: "Note", larghezza: 2.7 },
      ],
      righe,
    );
  }

  // ---------- note ----------
  if (sop.note) {
    pdf.sottotitolo("Note finali");
    pdf.paragrafo(sop.note);
  }
  if (pdf.cfg.firma) pdf.firme(["Il tecnico / commerciale", "Il cliente"]);

  const buffer = await pdf.fine();
  return { buffer, nome: `Sopralluogo pratica ${pratica.id} - ${nomeCliente(cliente)}` };
}
