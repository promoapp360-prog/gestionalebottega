// Modelli Word (.docx) dei contratti: elenco dei segnaposto, controllo del modello,
// compilazione con docxtemplater e modelli d'esempio neutri generati da codice (niente file binari nel repo).
import PizZip from "pizzip";
import Docxtemplater from "docxtemplater";
import { ErroreHttp } from "../../util";

// ---------- segnaposto disponibili ----------
export interface Segnaposto { nome: string; descrizione: string }
export interface GruppoSegnaposto { gruppo: string; voci: Segnaposto[]; ciclo?: string; nota?: string }

export const SEGNAPOSTO: GruppoSegnaposto[] = [
  {
    gruppo: "Dati dell'azienda",
    voci: [
      { nome: "azienda_ragione_sociale", descrizione: "Ragione sociale" },
      { nome: "azienda_piva", descrizione: "Partita IVA" },
      { nome: "azienda_codice_fiscale", descrizione: "Codice fiscale" },
      { nome: "azienda_rea", descrizione: "Numero REA" },
      { nome: "azienda_sede_legale", descrizione: "Sede legale" },
      { nome: "azienda_sede_operativa", descrizione: "Sede operativa" },
      { nome: "azienda_telefono", descrizione: "Telefono" },
      { nome: "azienda_email", descrizione: "Email" },
      { nome: "azienda_pec", descrizione: "PEC" },
      { nome: "azienda_iban", descrizione: "IBAN" },
      { nome: "azienda_legale_rappresentante", descrizione: "Legale rappresentante" },
    ],
  },
  {
    gruppo: "Cliente (committente)",
    voci: [
      { nome: "cliente_nome", descrizione: "Nome e cognome o ragione sociale" },
      { nome: "cliente_codice_fiscale", descrizione: "Codice fiscale" },
      { nome: "cliente_piva", descrizione: "Partita IVA" },
      { nome: "cliente_indirizzo", descrizione: "Indirizzo di residenza o sede" },
      { nome: "cliente_email", descrizione: "Email" },
      { nome: "cliente_cellulare", descrizione: "Cellulare" },
    ],
  },
  {
    gruppo: "Cantiere",
    voci: [
      { nome: "cantiere_nome", descrizione: "Nome del cantiere" },
      { nome: "cantiere_indirizzo", descrizione: "Indirizzo del cantiere" },
      { nome: "cantiere_data_inizio", descrizione: "Data di inizio lavori" },
      { nome: "cantiere_data_fine_prevista", descrizione: "Data di fine prevista" },
      { nome: "preventivo_numero", descrizione: "Numero del preventivo collegato" },
      { nome: "preventivo_data", descrizione: "Data del preventivo" },
      { nome: "preventivo_oggetto", descrizione: "Oggetto del preventivo" },
      { nome: "tempi_esecuzione", descrizione: "Tempi di esecuzione (dal preventivo)" },
    ],
  },
  {
    gruppo: "Importi",
    voci: [
      { nome: "importo_opere", descrizione: "Importo delle opere" },
      { nome: "importo_materiali", descrizione: "Importo dei materiali" },
      { nome: "importo_appalto", descrizione: "Importo dell'appalto (opere + materiali), IVA esclusa" },
      { nome: "importo_varianti", descrizione: "Totale varianti approvate" },
      { nome: "importo_aggiornato", descrizione: "Appalto + varianti approvate, IVA esclusa" },
      { nome: "iva_percentuale", descrizione: "Aliquota IVA (es. 10%)" },
      { nome: "importo_iva", descrizione: "IVA sull'importo aggiornato" },
      { nome: "importo_totale", descrizione: "Totale IVA inclusa" },
      { nome: "importo_subappalto", descrizione: "Importo dei costi di subappalto previsti nel cantiere" },
    ],
  },
  {
    gruppo: "Rate di pagamento",
    ciclo: "rate",
    nota: "Per elencare le rate scrivi {#rate} in un paragrafo, poi una riga con i campi della rata, poi {/rate} in un altro paragrafo. La riga si ripete per ogni rata.",
    voci: [
      { nome: "#rate", descrizione: "Inizio dell'elenco delle rate" },
      { nome: "descrizione", descrizione: "Descrizione della rata (dentro il ciclo)" },
      { nome: "percentuale", descrizione: "Percentuale della rata (dentro il ciclo)" },
      { nome: "importo", descrizione: "Importo della rata (dentro il ciclo)" },
      { nome: "data_prevista", descrizione: "Data prevista (dentro il ciclo)" },
      { nome: "numero", descrizione: "Numero d'ordine della rata (dentro il ciclo)" },
      { nome: "/rate", descrizione: "Fine dell'elenco delle rate" },
      { nome: "rate_testo", descrizione: "Tutte le rate già scritte, una per riga (in alternativa al ciclo)" },
      { nome: "numero_rate", descrizione: "Quante rate ci sono" },
    ],
  },
  {
    gruppo: "Date",
    voci: [
      { nome: "data_oggi", descrizione: "Data di oggi (gg/mm/aaaa)" },
      { nome: "anno", descrizione: "Anno corrente" },
    ],
  },
  {
    gruppo: "Subappaltatore",
    nota: "Si compilano con il subappaltatore scelto al momento della generazione (o quello indicato sul cantiere).",
    voci: [
      { nome: "sub_ragione_sociale", descrizione: "Ragione sociale" },
      { nome: "sub_piva", descrizione: "Partita IVA" },
      { nome: "sub_sede_legale", descrizione: "Sede legale" },
      { nome: "sub_rea", descrizione: "REA" },
      { nome: "sub_registro_imprese", descrizione: "Iscrizione Registro Imprese" },
      { nome: "sub_email", descrizione: "Email" },
      { nome: "sub_pec", descrizione: "PEC" },
      { nome: "sub_telefono", descrizione: "Telefono" },
      { nome: "sub_iban", descrizione: "IBAN" },
      { nome: "sub_legale_rappresentante", descrizione: "Legale rappresentante" },
      { nome: "sub_cf_legale_rappresentante", descrizione: "Codice fiscale del legale rappresentante" },
      { nome: "sub_lavorazioni", descrizione: "Lavorazioni eseguite" },
    ],
  },
];

export const CAMPI_RATA = ["descrizione", "percentuale", "importo", "data_prevista", "numero"] as const;
export type Rata = Record<(typeof CAMPI_RATA)[number], string>;

/** Tutti i nomi semplici (non del ciclo). */
export const NOMI_SEGNAPOSTO: string[] = SEGNAPOSTO.flatMap((g) => g.voci.map((v) => v.nome)).filter((n) => !n.startsWith("#") && !n.startsWith("/") && !(CAMPI_RATA as readonly string[]).includes(n));

// ---------- controllo e compilazione ----------
function apriZip(buf: Buffer) {
  try {
    return new PizZip(buf);
  } catch {
    throw new ErroreHttp(400, "Il file non è un documento Word .docx valido. Salvalo da Word come \"Documento di Word (.docx)\" e riprova.");
  }
}

function spiegaErrore(e: any): string {
  const errori: any[] = e?.properties?.errors ?? [e];
  const righe = errori.slice(0, 8).map((x) => {
    const p = x?.properties ?? {};
    const tag = p.xtag ?? p.context ?? "";
    switch (p.id) {
      case "unclosed_tag": return `Il segnaposto "{${tag}" non è chiuso: manca la parentesi "}".`;
      case "unopened_tag": return `C'è una "}" senza la "{" di apertura vicino a "${tag}".`;
      case "duplicate_open_tag": return `Parentesi "{" doppia vicino a "${tag}": usa una sola parentesi per parte, es. {cliente_nome}.`;
      case "duplicate_close_tag": return `Parentesi "}" doppia vicino a "${tag}": usa una sola parentesi per parte, es. {cliente_nome}.`;
      case "unclosed_loop": return `Il ciclo {#${tag}} non è chiuso: aggiungi {/${tag}} dopo le righe da ripetere.`;
      case "unopened_loop": return `Trovato {/${tag}} senza il corrispondente {#${tag}}.`;
      case "closing_tag_does_not_match_opening_tag": return `Il ciclo aperto con {#${p.openingtag ?? tag}} è chiuso con {/${p.closingtag ?? tag}}: i nomi devono coincidere.`;
      case "raw_tag_outerxml_invalid": case "raw_xml_tag_should_be_only_text_in_paragraph": return `Il segnaposto "${tag}" non è scritto correttamente.`;
      default: return p.explanation || x?.message || "Errore nel modello.";
    }
  });
  if (errori.length > 8) righe.push(`…e altri ${errori.length - 8} errori.`);
  return righe.join(" ");
}

function crea(buf: Buffer, sconosciuti: Set<string>) {
  const zip = apriZip(buf);
  if (!zip.file("word/document.xml")) throw new ErroreHttp(400, "Il file non sembra un documento Word: manca il testo principale.");
  try {
    return new Docxtemplater(zip, {
      paragraphLoop: true,
      linebreaks: true,
      nullGetter: (part: any) => {
        if (part?.value) sconosciuti.add(part.module === "loop" ? `#${part.value}` : String(part.value));
        return "";
      },
    });
  } catch (e) {
    throw new ErroreHttp(400, `Il modello contiene errori: ${spiegaErrore(e)}`);
  }
}

function erroreSconosciuti(s: Set<string>) {
  const elenco = [...s].map((x) => `{${x}}`).join(", ");
  return new ErroreHttp(400, `Il modello contiene segnaposto non riconosciuti: ${elenco}. Controlla che siano scritti come nell'elenco dei segnaposto disponibili (lettere minuscole e trattino basso, senza spazi).`);
}

function datiDiProva() {
  const d: Record<string, any> = Object.fromEntries(NOMI_SEGNAPOSTO.map((n) => [n, "x"]));
  d.rate = [Object.fromEntries(CAMPI_RATA.map((n) => [n, "x"]))];
  return d;
}

/** Controlla un modello: sintassi e segnaposto. Lancia un errore chiaro se qualcosa non va. */
export function verificaModello(buf: Buffer): { segnaposto: string[] } {
  const sconosciuti = new Set<string>();
  const doc = crea(buf, sconosciuti);
  // segnaposto usati (per mostrarli dopo il caricamento): testo prima della compilazione
  const testo = String((doc as any).getFullText?.() ?? "");
  try {
    doc.render(datiDiProva());
  } catch (e) {
    throw new ErroreHttp(400, `Il modello contiene errori: ${spiegaErrore(e)}`);
  }
  if (sconosciuti.size) throw erroreSconosciuti(sconosciuti);
  return { segnaposto: [...new Set((testo.match(/\{[#/]?[\w]+\}/g) ?? []))] };
}

/** Compila il modello con i dati del contratto. */
export function compilaModello(buf: Buffer, dati: Record<string, string>, rate: Rata[]): Buffer {
  const sconosciuti = new Set<string>();
  const doc = crea(buf, sconosciuti);
  const completi: Record<string, any> = Object.fromEntries(NOMI_SEGNAPOSTO.map((n) => [n, ""]));
  Object.assign(completi, dati, { rate });
  try {
    doc.render(completi);
  } catch (e) {
    throw new ErroreHttp(400, `Il modello contiene errori: ${spiegaErrore(e)}`);
  }
  if (sconosciuti.size) throw erroreSconosciuti(sconosciuti);
  return doc.getZip().generate({ type: "nodebuffer", compression: "DEFLATE" }) as Buffer;
}

// ---------- modelli d'esempio neutri (generati da codice) ----------
type Paragrafo = { t: string; stile?: "titolo" | "articolo" | "normale" | "piccolo"; centro?: boolean; grassetto?: boolean };

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function xmlParagrafo(p: Paragrafo): string {
  const dim = p.stile === "titolo" ? 32 : p.stile === "articolo" ? 24 : p.stile === "piccolo" ? 18 : 22;
  const grassetto = p.grassetto || p.stile === "titolo" || p.stile === "articolo";
  const spazio = p.stile === "articolo" ? '<w:spacing w:before="240" w:after="80"/>' : p.stile === "titolo" ? '<w:spacing w:after="240"/>' : '<w:spacing w:after="120"/>';
  const ppr = `<w:pPr>${spazio}${p.centro || p.stile === "titolo" ? '<w:jc w:val="center"/>' : '<w:jc w:val="both"/>'}</w:pPr>`;
  const rpr = `<w:rPr>${grassetto ? "<w:b/>" : ""}<w:sz w:val="${dim}"/><w:szCs w:val="${dim}"/></w:rPr>`;
  return `<w:p>${ppr}<w:r>${rpr}<w:t xml:space="preserve">${esc(p.t)}</w:t></w:r></w:p>`;
}

/** Crea un .docx minimale valido con i paragrafi indicati. */
export function creaDocx(paragrafi: Paragrafo[], titolo: string): Buffer {
  const zip = new PizZip();
  zip.file(
    "[Content_Types].xml",
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
      "</Types>",
  );
  zip.file(
    "_rels/.rels",
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
      "</Relationships>",
  );
  zip.file(
    "docProps/core.xml",
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">' +
      `<dc:title>${esc(titolo)}</dc:title></cp:coreProperties>`,
  );
  zip.file(
    "word/_rels/document.xml.rels",
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      "</Relationships>",
  );
  zip.file(
    "word/styles.xml",
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/>' +
      '<w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="it-IT"/></w:rPr></w:rPrDefault>' +
      '<w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
      '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>' +
      "</w:styles>",
  );
  zip.file(
    "word/document.xml",
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      paragrafi.map(xmlParagrafo).join("") +
      '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>' +
      "</w:body></w:document>",
  );
  return zip.generate({ type: "nodebuffer", compression: "DEFLATE" }) as Buffer;
}

const RIGA_RATA: Paragrafo[] = [
  { t: "{#rate}" },
  { t: "{numero}. {descrizione}: {percentuale} pari a {importo}{#data_prevista}, entro il {data_prevista}{/data_prevista};" },
  { t: "{/rate}" },
];

const APPALTO: Paragrafo[] = [
  { t: "CONTRATTO DI APPALTO PER L'ESECUZIONE DI LAVORI EDILI", stile: "titolo" },
  { t: "Tra", centro: true },
  { t: "{azienda_ragione_sociale}, con sede legale in {azienda_sede_legale}, P.IVA {azienda_piva}, in persona del legale rappresentante {azienda_legale_rappresentante} (di seguito \"Appaltatore\")" },
  { t: "e", centro: true },
  { t: "{cliente_nome}, codice fiscale {cliente_codice_fiscale}, residente in {cliente_indirizzo} (di seguito \"Committente\")" },
  { t: "si conviene e si stipula quanto segue." },
  { t: "Art. 1 - Oggetto", stile: "articolo" },
  { t: "Il Committente affida all'Appaltatore, che accetta, l'esecuzione dei lavori presso l'immobile sito in {cantiere_indirizzo}, come descritti nel preventivo n. {preventivo_numero} del {preventivo_data}, che costituisce parte integrante del presente contratto." },
  { t: "Art. 2 - Durata dei lavori", stile: "articolo" },
  { t: "I lavori avranno inizio il {cantiere_data_inizio} e dovranno essere ultimati entro il {cantiere_data_fine_prevista}, salvo proroghe concordate per iscritto tra le parti. Tempi di esecuzione indicati nel preventivo: {tempi_esecuzione}." },
  { t: "Art. 3 - Corrispettivo", stile: "articolo" },
  { t: "Il corrispettivo dell'appalto è fissato in {importo_appalto} (di cui opere {importo_opere} e materiali {importo_materiali}), oltre IVA al {iva_percentuale} pari a {importo_iva}, per un totale di {importo_totale}." },
  { t: "Art. 4 - Modalità di pagamento", stile: "articolo" },
  { t: "Il corrispettivo sarà corrisposto nelle seguenti rate:" },
  ...RIGA_RATA,
  { t: "I pagamenti saranno effettuati mediante bonifico bancario sul conto intestato all'Appaltatore, IBAN {azienda_iban}." },
  { t: "Art. 5 - Varianti", stile: "articolo" },
  { t: "Eventuali variazioni ai lavori dovranno essere concordate per iscritto tra le parti, con indicazione del relativo corrispettivo e dell'eventuale proroga dei termini." },
  { t: "Art. 6 - Obblighi dell'Appaltatore", stile: "articolo" },
  { t: "L'Appaltatore si impegna a eseguire i lavori a regola d'arte, nel rispetto delle norme vigenti in materia di sicurezza sui luoghi di lavoro e dei contratti collettivi applicabili ai propri dipendenti." },
  { t: "Art. 7 - Rinvio", stile: "articolo" },
  { t: "Per quanto non espressamente previsto si rinvia alle disposizioni del Codice civile in materia di appalto (artt. 1655 e seguenti)." },
  { t: "Luogo e data: ______________________, {data_oggi}" },
  { t: "L'Appaltatore ______________________          Il Committente ______________________" },
];

const SUBAPPALTO: Paragrafo[] = [
  { t: "CONTRATTO DI SUBAPPALTO", stile: "titolo" },
  { t: "Tra", centro: true },
  { t: "{azienda_ragione_sociale}, con sede legale in {azienda_sede_legale}, P.IVA {azienda_piva}, in persona del legale rappresentante {azienda_legale_rappresentante} (di seguito \"Appaltatore\")" },
  { t: "e", centro: true },
  { t: "{sub_ragione_sociale}, con sede legale in {sub_sede_legale}, P.IVA {sub_piva}, REA {sub_rea}, iscritta al Registro delle Imprese {sub_registro_imprese}, in persona del legale rappresentante {sub_legale_rappresentante}, codice fiscale {sub_cf_legale_rappresentante} (di seguito \"Subappaltatore\")" },
  { t: "premesso che l'Appaltatore ha assunto dal Committente {cliente_nome} l'esecuzione dei lavori presso {cantiere_indirizzo}, si conviene quanto segue." },
  { t: "Art. 1 - Oggetto", stile: "articolo" },
  { t: "L'Appaltatore affida al Subappaltatore, che accetta, l'esecuzione delle seguenti lavorazioni presso il cantiere sopra indicato: {sub_lavorazioni}." },
  { t: "Art. 2 - Durata", stile: "articolo" },
  { t: "Le lavorazioni dovranno svolgersi nel periodo compreso tra il {cantiere_data_inizio} e il {cantiere_data_fine_prevista}, secondo il cronoprogramma concordato con l'Appaltatore." },
  { t: "Art. 3 - Corrispettivo", stile: "articolo" },
  { t: "Il corrispettivo per le lavorazioni affidate è fissato in {importo_subappalto}, oltre IVA se dovuta, e sarà pagato mediante bonifico sul conto IBAN {sub_iban} a fronte di regolare fattura." },
  { t: "Art. 4 - Documenti e sicurezza", stile: "articolo" },
  { t: "Il Subappaltatore consegna prima dell'inizio dei lavori il DURC in corso di validità, la polizza assicurativa e i documenti previsti dalle norme sulla sicurezza, e si impegna a mantenerli validi per tutta la durata del contratto." },
  { t: "Art. 5 - Responsabilità", stile: "articolo" },
  { t: "Il Subappaltatore esegue le lavorazioni con propria organizzazione e a regola d'arte, rispondendo dei danni causati a persone o cose nell'esecuzione delle stesse." },
  { t: "Art. 6 - Rinvio", stile: "articolo" },
  { t: "Per quanto non previsto si rinvia alle disposizioni del Codice civile in materia di appalto e subappalto." },
  { t: "Comunicazioni: {sub_pec} - {sub_email} - {sub_telefono}", stile: "piccolo" },
  { t: "Luogo e data: ______________________, {data_oggi}" },
  { t: "L'Appaltatore ______________________          Il Subappaltatore ______________________" },
];

export const MODELLI_ESEMPIO: Record<string, { nome: string; file: string; paragrafi: Paragrafo[] }> = {
  appalto: { nome: "Contratto d'appalto (esempio)", file: "modello-contratto-appalto.docx", paragrafi: APPALTO },
  subappalto: { nome: "Contratto di subappalto (esempio)", file: "modello-contratto-subappalto.docx", paragrafi: SUBAPPALTO },
};

export function modelloEsempio(tipo: string): { nome: string; file: string; dati: Buffer } {
  const m = MODELLI_ESEMPIO[tipo] ?? MODELLI_ESEMPIO.appalto;
  return { nome: m.nome, file: m.file, dati: creaDocx(m.paragrafi, m.nome) };
}
