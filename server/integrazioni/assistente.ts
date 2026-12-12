// Assistente AI facoltativo (Claude, Anthropic). Si attiva solo se esiste il Secret ANTHROPIC_API_KEY.
// Tre funzioni: voce di prezzario da una frase, lettura di una foto di fattura/scontrino, chat su prezzario e cantieri.
// Le proposte NON vengono mai salvate da sole: l'utente le controlla e conferma.
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";

export const MODELLO = "claude-opus-5-5";
// Se il modello declina una richiesta, l'API la ripete da sola su un modello di riserva.
const RISERVA = { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const };

export const assistenteAttivo = () => !!process.env.ANTHROPIC_API_KEY;

let client: Anthropic | null = null;
function cliente(): Anthropic {
  if (!assistenteAttivo()) throw new Error("ASSISTENTE_NON_ATTIVO");
  return (client ??= new Anthropic({ maxRetries: 2, timeout: 120_000 }));
}

function controllaRifiuto(r: { stop_reason: string | null }) {
  if (r.stop_reason === "refusal") throw new Error("L'assistente non può rispondere a questa richiesta.");
  if (r.stop_reason === "max_tokens") throw new Error("Risposta troppo lunga: prova con una richiesta più breve.");
}

// ---------- 1. voce di prezzario da una frase ----------
export const SchemaVoce = z.object({
  categoria: z.string().describe("Nome esatto di una delle categorie esistenti"),
  codice: z.string().describe("Codice breve proposto, es. PAV-012; stringa vuota se non serve"),
  descrizione: z.string().describe("Descrizione tecnica completa, come in un computo metrico"),
  um: z.string().describe("Unità di misura fra quelle ammesse"),
  prezzo: z.number().describe("Prezzo unitario al cliente in euro, IVA esclusa; 0 se non deducibile"),
  prezzoSub: z.number().describe("Prezzo del subappaltatore in euro; 0 se non indicato"),
  nota: z.string().describe("Breve nota per l'utente su cosa controllare; stringa vuota se nulla"),
});
export type PropostaVoce = z.infer<typeof SchemaVoce>;

export async function propostaVoce(frase: string, categorie: string[], unita: string[], esempi: string[]): Promise<PropostaVoce> {
  const r = await cliente().beta.messages.parse({
    model: MODELLO,
    max_tokens: 4000,
    ...RISERVA,
    output_config: { effort: "low", format: betaZodOutputFormat(SchemaVoce) },
    system:
      "Sei il tecnico di un'impresa edile di ristrutturazioni a Milano. Trasformi una frase scritta in fretta in una voce di prezzario " +
      "ordinata, in italiano, con descrizione da computo metrico. Usa solo i prezzi indicati nella frase: se un prezzo non c'è, metti 0 " +
      "e dillo nella nota. Non inventare marche o normative.",
    messages: [{
      role: "user",
      content:
        `Categorie esistenti: ${categorie.join(" | ")}\nUnità di misura ammesse: ${unita.join(", ")}\n` +
        (esempi.length ? `Esempi di voci già presenti (per lo stile):\n${esempi.join("\n")}\n` : "") +
        `\nFrase: ${frase}`,
    }],
  });
  controllaRifiuto(r);
  if (!r.parsed_output) throw new Error("L'assistente non ha restituito una proposta leggibile. Riprova.");
  return r.parsed_output;
}

// ---------- 2. foto di fattura o scontrino ----------
export const SchemaCosto = z.object({
  fornitore: z.string().describe("Ragione sociale di chi ha emesso il documento; stringa vuota se non leggibile"),
  numero: z.string().describe("Numero del documento; stringa vuota se assente"),
  data: z.string().describe("Data del documento nel formato aaaa-mm-gg; stringa vuota se non leggibile"),
  descrizione: z.string().describe("Sintesi in italiano di cosa è stato acquistato"),
  imponibile: z.number().describe("Imponibile in euro; 0 se non leggibile"),
  iva: z.number().describe("Importo IVA in euro; 0 se non leggibile"),
  totale: z.number().describe("Totale del documento in euro"),
  tipo: z.string().describe("Tipo di costo fra quelli ammessi"),
  gruppo: z.enum(["opere", "materiali"]),
  nota: z.string().describe("Cosa l'utente deve controllare (valori incerti); stringa vuota se nulla"),
});
export type PropostaCosto = z.infer<typeof SchemaCosto>;

const IMMAGINI = ["image/jpeg", "image/png", "image/gif", "image/webp"] as const;

export async function leggiFattura(file: Buffer, mime: string, tipiCosto: Record<string, string>): Promise<PropostaCosto> {
  const dati = file.toString("base64");
  const blocco: Anthropic.Beta.BetaContentBlockParam =
    mime === "application/pdf"
      ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: dati } }
      : { type: "image", source: { type: "base64", media_type: (IMMAGINI as readonly string[]).includes(mime) ? (mime as (typeof IMMAGINI)[number]) : "image/jpeg", data: dati } };
  const r = await cliente().beta.messages.parse({
    model: MODELLO,
    max_tokens: 4000,
    ...RISERVA,
    output_config: { effort: "low", format: betaZodOutputFormat(SchemaCosto) },
    system:
      "Leggi documenti di spesa (fatture, scontrini, bolle) di un'impresa edile e ne estrai i dati per registrare un costo di cantiere. " +
      "Riporta solo ciò che leggi: se un valore non è leggibile mettilo a 0 o vuoto e segnalalo nella nota.",
    messages: [{
      role: "user",
      content: [
        blocco,
        { type: "text", text: `Tipi di costo ammessi (usa la chiave): ${Object.entries(tipiCosto).map(([k, v]) => `${k} = ${v}`).join("; ")}. Estrai i dati del costo.` },
      ],
    }],
  });
  controllaRifiuto(r);
  if (!r.parsed_output) throw new Error("Non sono riuscito a leggere il documento. Prova con una foto più nitida.");
  return r.parsed_output;
}

// ---------- 3. chat su prezzario e cantieri ----------
export interface MessaggioChat { ruolo: "utente" | "assistente"; testo: string }

export async function chat(contesto: string, storia: MessaggioChat[]): Promise<string> {
  const stream = cliente().beta.messages.stream({
    model: MODELLO,
    max_tokens: 16000,
    ...RISERVA,
    output_config: { effort: "low" },
    system: [
      {
        type: "text",
        text:
          "Sei l'assistente del gestionale di un'impresa edile di ristrutturazioni. Rispondi in italiano semplice, breve e concreto, " +
          "usando SOLO i dati qui sotto (prezzario e cantieri). Se un dato non c'è, dillo. Importi nel formato 1.234,56 €, date gg/mm/aaaa. " +
          "Non hai accesso ad altro e non puoi modificare nulla.",
      },
      { type: "text", text: contesto, cache_control: { type: "ephemeral" } },
    ],
    messages: storia.slice(-20).map((m) => ({ role: m.ruolo === "utente" ? ("user" as const) : ("assistant" as const), content: m.testo })),
  });
  const r = await stream.finalMessage();
  controllaRifiuto(r);
  return r.content.map((b) => (b.type === "text" ? b.text : "")).join("").trim();
}
