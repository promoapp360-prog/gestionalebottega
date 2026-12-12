import { describe, it, expect } from "vitest";
import * as c from "./calcoli";

describe("stanza", () => {
  it("calcola mq e ml", () => {
    expect(c.calcolaStanza({ latoA: 4, latoB: 3, altezza: 2.7 })).toEqual({
      mqPavimento: 12, mqPareti: 37.8, mqPavSoffitto: 24, mlBattiscopa: 14,
    });
  });
  it("il valore corretto a mano prevale", () => {
    expect(c.calcolaStanza({ latoA: 4, latoB: 3, altezza: 2.7, mqPareti: 30 }).mqPareti).toBe(30);
  });
  it("somma i totali", () => {
    const t = c.totaliStanze([{ latoA: 2, latoB: 2, altezza: 3 }, { latoA: 1, latoB: 3, altezza: 3 }]);
    expect(t).toEqual({ mqPavimento: 7, mqPareti: 48, mqPavSoffitto: 14, mlBattiscopa: 16 });
  });
  it("accetta numeri con la virgola", () => {
    expect(c.num("1.234,5")).toBe(1234.5);
    expect(c.num("2,7")).toBe(2.7);
    expect(c.num("")).toBeNull();
  });
});

describe("misure parziali e infissi", () => {
  it("fattori vuoti valgono 1", () => {
    expect(c.quantitaDaMisure([{ simili: 2, lunghezza: 3, larghezza: null, altezza: 2 }, { lunghezza: 5 }])).toBe(17);
  });
  it("riga vuota vale zero", () => {
    expect(c.quantitaDaMisure([{}])).toBe(0);
  });
  it("minimo di fatturazione infissi", () => {
    expect(c.mqInfisso(0.8, 1.2)).toBe(0.96);
    expect(c.mqFatturatiInfisso(0.8, 1.2, 1.5)).toBe(1.5);
    expect(c.mqFatturatiInfisso(1.2, 2, 1.5)).toBe(2.4);
  });
});

describe("preventivo", () => {
  it("totale voce arrotondato", () => {
    expect(c.totaleVoce(10.333, 3)).toBe(31);
    expect(c.totaleVoce(1.005, 1)).toBe(1.01);
  });
  it("riepilogo con maggiorazione, sconto e IVA", () => {
    const r = c.riepilogoPreventivo(
      [{ prezzo: 100, quantita: 2, prezzoSub: 60 }, { prezzo: 50, quantita: 1 }, { prezzo: 999, quantita: 1, tipo: "testo" }],
      { maggiorazione: 10, sconto: 5, iva: 10 },
    );
    expect(r.imponibile).toBe(275);
    expect(r.sconto).toBe(13.75);
    expect(r.imponibileScontato).toBe(261.25);
    expect(r.iva).toBe(26.13);
    expect(r.totale).toBe(287.38);
    expect(r.costoSubappalto).toBe(120);
    expect(r.margine).toBe(141.25);
  });
});

describe("prezzario", () => {
  it("margine e ricarico", () => {
    expect(c.marginePrezzario(130, 100)).toBe(30);
    expect(c.ricaricoDaPrezzi(130, 100)).toBe(30);
    expect(c.ricaricoDaPrezzi(130, 0)).toBeNull();
    expect(c.prezzoDaRicarico(100, 25)).toBe(125);
  });
});

describe("operai e presenze", () => {
  it("tariffe dallo stipendio", () => {
    expect(c.tariffeOperaio(1730, 25)).toEqual({ oraria: 10, giornaliera: 80, straordinario: 12.5 });
  });
  it("straordinari oltre 8 ore", () => {
    expect(c.oreGiorno(10)).toEqual({ ordinarie: 8, straordinarie: 2 });
  });
});

describe("rate", () => {
  it("importo e controllo percentuali", () => {
    expect(c.importoRata(10000, 20)).toBe(2000);
    expect(c.controllaPercentuali([20, 30, 40, 10]).ok).toBe(true);
    expect(c.controllaPercentuali([20, 30, 40]).ok).toBe(false);
  });
});

describe("cantiere", () => {
  it("economia", () => {
    const e = c.economiaCantiere({
      importoOpere: 8000, importoMateriali: 2000,
      varianti: [{ importo: 1000, approvata: true }, { importo: 500, approvata: false }],
      costi: [
        { previsto: 5000, effettivo: 5200, pagato: true, gruppo: "opere" },
        { previsto: 1500, effettivo: 0, pagato: false, gruppo: "materiali" },
      ],
      rate: [{ importo: 2000, pagata: true }, { importo: 3000, pagata: false }],
    });
    expect(e.importoAggiornato).toBe(11000);
    expect(e.utilePrevisto).toBe(4500);
    expect(e.utileRealizzato).toBe(2000 - 5200);
    expect(e.marginePrevistoPerc).toBe(40.91);
    expect(e.margineMateriali).toBe(500);
    expect(e.margineOpere).toBe(4000);
  });
  it("avanzamento pesato e ritardo", () => {
    expect(c.avanzamentoCantiere([
      { inizioPrevisto: "2026-01-01", finePrevista: "2026-01-10", percentuale: 100 },
      { inizioPrevisto: "2026-01-11", finePrevista: "2026-01-30", percentuale: 0 },
    ])).toBe(33);
    expect(c.giorniRitardo("2026-03-01", null, "2026-03-11")).toBe(10);
    expect(c.giorniRitardo("2026-03-01", "2026-02-25", "2026-03-11")).toBe(0);
    expect(c.giorniRitardo(null, null, "2026-03-11")).toBe(0);
  });
});

describe("costi fissi, scadenze e date", () => {
  it("equivalente mensile", () => {
    expect(c.equivalenteMensile(100, "settimanale")).toBe(433.33);
    expect(c.equivalenteMensile(300, "trimestrale")).toBe(100);
    expect(c.equivalenteMensile(1200, "annuale")).toBe(100);
    expect(c.equivalenteMensile(100, "bimestrale")).toBe(50);
  });
  it("mesi di pagamento", () => {
    expect(c.mesiPagamentoCosto("trimestrale", "2026-01-15", "2026-01", 7)).toEqual(["2026-01", "2026-04", "2026-07"]);
  });
  it("stato scadenze e DURC", () => {
    expect(c.statoScadenza("2026-01-10", "2026-01-11")).toBe("scaduto");
    expect(c.statoScadenza("2026-01-31", "2026-01-11")).toBe("entro30");
    expect(c.statoScadenza("2026-03-01", "2026-01-11")).toBe("entro60");
    expect(c.statoScadenza("2026-06-01", "2026-01-11")).toBe("ok");
    expect(c.scadenzaDurc("2026-01-01")).toBe("2026-05-01");
  });
  it("oggi a Roma", () => {
    expect(c.oggiRoma(new Date("2026-06-30T23:30:00Z"))).toBe("2026-07-01");
  });
  it("numerazione", () => {
    expect(c.formattaNumero(7, {}, 2026)).toBe("PRV-0007");
    expect(c.formattaNumero(12, { prefisso: "P", cifre: 3, conAnno: true }, 2026)).toBe("P2026-012");
  });
});
