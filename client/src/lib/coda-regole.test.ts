import { describe, expect, it } from "vitest";
import { accodabile, bersaglio, descrivi, unisci, type VoceCoda } from "./coda-regole";

const voce = (p: Partial<VoceCoda>): VoceCoda => ({ utenteId: 1, metodo: "PATCH", url: "/api/clienti/5", rid: "x", creata: 0, tentativi: 0, ...p });

describe("accodabile", () => {
  it("accetta i salvataggi semplici", () => {
    expect(accodabile("PATCH", "/api/clienti/5")).toBe(true);
    expect(accodabile("DELETE", "/api/promemoria/9")).toBe(true);
    expect(accodabile("POST", "/api/contatti")).toBe(true);
    expect(accodabile("POST", "/api/contatti/3/attivita")).toBe(true);
    expect(accodabile("PATCH", "/api/ordini/4/righe/7")).toBe(true);
    expect(accodabile("POST", "/api/allegati")).toBe(true);
  });
  it("rifiuta ciò che ha bisogno subito del server", () => {
    expect(accodabile("POST", "/api/accesso")).toBe(false);
    expect(accodabile("PATCH", "/api/io")).toBe(false);
    expect(accodabile("POST", "/api/preventivi/3/email")).toBe(false);
    expect(accodabile("POST", "/api/meta/verifica")).toBe(false);
    expect(accodabile("PUT", "/api/preventivi/3/completo")).toBe(false);
    expect(accodabile("PUT", "/api/pratiche/3/sopralluogo")).toBe(false);
    expect(accodabile("POST", "/api/contatti/3/converti")).toBe(false);
    expect(accodabile("PATCH", "/api/utenti/2")).toBe(false);
    expect(accodabile("GET", "/api/clienti")).toBe(false);
  });
});

describe("unisci", () => {
  it("fonde due modifiche alla stessa scheda", () => {
    const coda = [voce({ id: 1, corpo: { nome: "A", telefono: "1" } })];
    const r = unisci(coda, voce({ corpo: { telefono: "2" } }));
    expect(r.togli).toEqual([]);
    expect(r.scrivi).toMatchObject({ id: 1, corpo: { nome: "A", telefono: "2" } });
  });
  it("l'eliminazione annulla le modifiche in attesa", () => {
    const coda = [voce({ id: 1, corpo: { nome: "A" } }), voce({ id: 2, url: "/api/clienti/6", corpo: { nome: "B" } })];
    const r = unisci(coda, voce({ metodo: "DELETE" }));
    expect(r.togli).toEqual([1]);
    expect(r.scrivi?.metodo).toBe("DELETE");
  });
  it("non registra due volte lo stesso inserimento", () => {
    const coda = [voce({ id: 1, metodo: "POST", url: "/api/contatti", corpo: { nome: "A" } })];
    expect(unisci(coda, voce({ metodo: "POST", url: "/api/contatti", corpo: { nome: "A" } })).scrivi).toBeNull();
    expect(unisci(coda, voce({ metodo: "POST", url: "/api/contatti", corpo: { nome: "B" } })).scrivi).not.toBeNull();
  });
  it("non tocca le voci di un altro utente né quelle rifiutate", () => {
    const coda = [voce({ id: 1, utenteId: 2, corpo: { nome: "A" } }), voce({ id: 2, corpo: { nome: "B" }, errore: "no" })];
    const r = unisci(coda, voce({ corpo: { nome: "C" } }));
    expect(r.scrivi?.id).toBeUndefined();
  });
});

describe("descrizioni", () => {
  it("ricava risorsa e numero", () => {
    expect(bersaglio("/api/cantiere_fasi/12?x=1")).toEqual({ nome: "cantiere_fasi", id: 12 });
    expect(descrivi(voce({}))).toBe("Modifica: clienti n. 5");
    expect(descrivi(voce({ metodo: "POST", url: "/api/contatti" }))).toBe("Nuovo inserimento: contatti");
  });
});
