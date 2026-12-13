import { describe, expect, it } from "vitest";
import { createHmac } from "crypto";
import { avvisiLead, domandaLeggibile, firmaValida, leggiRisposte, piattaformaLeggibile, telefonoConfronto } from "./meta";

describe("firma degli avvisi di Meta", () => {
  const segreto = "chiave-di-prova";
  const corpo = Buffer.from(JSON.stringify({ object: "page", entry: [] }));
  const firma = "sha256=" + createHmac("sha256", segreto).update(corpo).digest("hex");

  it("accetta la firma giusta", () => {
    expect(firmaValida(corpo, firma, segreto)).toBe(true);
  });
  it("rifiuta corpo modificato, chiave sbagliata, firma assente o malformata", () => {
    expect(firmaValida(Buffer.from("altro"), firma, segreto)).toBe(false);
    expect(firmaValida(corpo, firma, "altra-chiave")).toBe(false);
    expect(firmaValida(corpo, undefined, segreto)).toBe(false);
    expect(firmaValida(corpo, "sha256=abc", segreto)).toBe(false);
    expect(firmaValida(corpo, firma.replace("sha256=", "sha1="), segreto)).toBe(false);
    expect(firmaValida(undefined, firma, segreto)).toBe(false);
    expect(firmaValida(corpo, firma, "")).toBe(false);
  });
});

describe("avviso di un modulo compilato", () => {
  it("estrae i moduli compilati e scarta doppioni e altri campi", () => {
    const corpo = {
      object: "page",
      entry: [{
        id: "153125381133", time: 1438292065,
        changes: [
          { field: "leadgen", value: { leadgen_id: "444", page_id: "123", form_id: "555", ad_id: "777", created_time: 1440120384 } },
          { field: "leadgen", value: { leadgen_id: 444, page_id: "123", form_id: "555" } },
          { field: "feed", value: { item: "post" } },
          { field: "leadgen", value: { leadgen_id: "non-numerico" } },
        ],
      }],
    };
    const r = avvisiLead(corpo);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ leadId: "444", moduloId: "555", paginaId: "123", annuncioId: "777" });
    expect(r[0].creatoIl?.toISOString()).toBe("2015-08-21T01:26:24.000Z");
  });
  it("ignora corpi che non riguardano le pagine", () => {
    expect(avvisiLead(null)).toEqual([]);
    expect(avvisiLead({ object: "user", entry: [] })).toEqual([]);
    expect(avvisiLead({ object: "page" })).toEqual([]);
  });
});

describe("risposte del modulo", () => {
  it("riconosce i campi standard e divide nome e cognome", () => {
    const d = leggiRisposte([
      { name: "full_name", values: ["Mario De Rossi"] },
      { name: "phone_number", values: ["+39 333 1234567"] },
      { name: "email", values: ["Mario@Example.com"] },
      { name: "city", values: ["Milano"] },
      { name: "che_tipo_di_lavoro_ti_serve?", values: ["Rifacimento bagno"] },
      { name: "zip_code", values: ["20100"] },
      { name: "vuoto", values: [] },
    ]);
    expect(d).toMatchObject({ nome: "Mario", cognome: "De Rossi", telefono: "+39 333 1234567", email: "mario@example.com", citta: "Milano" });
    expect(d.richiesta).toBe("Che tipo di lavoro ti serve?: Rifacimento bagno");
    expect(d.risposte).toHaveLength(6);
  });
  it("usa nome e cognome separati e le varianti italiane", () => {
    const d = leggiRisposte([{ name: "first_name", values: ["Anna"] }, { name: "last_name", values: ["Bianchi"] }, { name: "Numero di telefono", values: ["3331234567"] }, { name: "Città", values: ["Monza"] }]);
    expect(d).toMatchObject({ nome: "Anna", cognome: "Bianchi", telefono: "3331234567", citta: "Monza", richiesta: null });
  });
  it("regge dati mancanti o malformati", () => {
    expect(leggiRisposte(undefined)).toMatchObject({ nome: null, telefono: null, risposte: [] });
    expect(leggiRisposte([{ name: 5 }, null, { name: "email" }]).risposte).toEqual([]);
  });
  it("rende leggibili le domande", () => {
    expect(domandaLeggibile("quando_vuoi_iniziare_i_lavori")).toBe("Quando vuoi iniziare i lavori");
  });
});

describe("confronti", () => {
  it("riconosce lo stesso numero scritto in modi diversi", () => {
    expect(telefonoConfronto("+39 333 123 4567")).toBe("3331234567");
    expect(telefonoConfronto("0039 3331234567")).toBe("3331234567");
    expect(telefonoConfronto("333-1234567")).toBe("3331234567");
    expect(telefonoConfronto("02 1234567")).toBe("021234567");
    expect(telefonoConfronto("12")).toBe("");
    expect(telefonoConfronto(null)).toBe("");
  });
  it("traduce la piattaforma", () => {
    expect(piattaformaLeggibile("ig")).toBe("Instagram");
    expect(piattaformaLeggibile("fb")).toBe("Facebook");
    expect(piattaformaLeggibile(null)).toBe(null);
  });
});
