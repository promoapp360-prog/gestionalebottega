// Regole automatiche applicate prima/dopo il salvataggio di alcune risorse.
import type { Request } from "express";
import { eq } from "drizzle-orm";
import { db, schema } from "./db";
import * as C from "../shared/calcoli";
import { GRUPPO_COSTO_PREDEFINITO } from "../shared/costanti";

type Dati = Record<string, any>;
export interface Ganci {
  prima?: (dati: Dati, req: Request, precedente: Dati | null) => Promise<Dati> | Dati;
  dopo?: (riga: Dati, req: Request, azione: "crea" | "modifica" | "elimina", precedente?: Dati) => Promise<void> | void;
}

const val = (dati: Dati, prec: Dati | null, k: string) => (dati[k] !== undefined ? dati[k] : prec?.[k]);

export const GANCI: Record<string, Ganci> = {
  prezzario_voci: {
    // modificando il ricarico si ricalcola il prezzo e viceversa
    prima: (d, _req, prec) => {
      const sub = val(d, prec, "prezzoSub");
      if (d.ricarico !== undefined && d.ricarico !== null && sub && d.prezzo === undefined) {
        d.prezzo = C.prezzoDaRicarico(sub, d.ricarico);
      } else if ((d.prezzo !== undefined || d.prezzoSub !== undefined) && (d.ricarico === undefined || (!prec && d.ricarico === null))) {
        d.ricarico = C.ricaricoDaPrezzi(val(d, prec, "prezzo"), sub);
      }
      return d;
    },
  },
  scadenze: {
    prima: (d, _req, prec) => {
      const tipo = val(d, prec, "tipo");
      const em = val(d, prec, "dataEmissione");
      if (tipo === "durc" && em && (d.dataEmissione !== undefined || !val(d, prec, "data"))) d.data = C.scadenzaDurc(em);
      return d;
    },
  },
  fatture: {
    prima: (d, _req, prec) => {
      const imp = val(d, prec, "imponibile") ?? 0;
      const iva = val(d, prec, "iva") ?? 0;
      if ((d.imponibile !== undefined || d.iva !== undefined) && (d.totale === null || d.totale === undefined || d.totale === 0)) {
        d.totale = C.arrotonda(Number(imp) + Number(iva));
      }
      return d;
    },
  },
  cantiere_rate: {
    prima: async (d, _req, prec) => {
      const perc = val(d, prec, "percentuale");
      if ((d.importo === null || d.importo === undefined) && perc !== null && perc !== undefined) {
        const [c] = await db.select().from(schema.cantieri).where(eq(schema.cantieri.id, val(d, prec, "cantiereId")));
        if (c) d.importo = C.importoRata(Number(c.importoOpere) + Number(c.importoMateriali), perc);
      }
      if (d.pagata === true && !val(d, prec, "dataIncasso")) d.dataIncasso = C.oggiRoma();
      return d;
    },
  },
  cantiere_costi: {
    prima: (d, _req, prec) => {
      if (!prec && d.tipo && !d.gruppo) d.gruppo = GRUPPO_COSTO_PREDEFINITO[d.tipo] ?? "opere";
      return d;
    },
  },
  operai: {
    prima: (d, _req, prec) => {
      const stip = val(d, prec, "stipendioLordo");
      const t = C.tariffeOperaio(stip, val(d, prec, "maggiorazioneStraordinari") ?? 25);
      if (stip && (d.tariffaOraria === null || (d.tariffaOraria === undefined && !prec?.tariffaOraria))) d.tariffaOraria = t.oraria;
      if (stip && (d.tariffaGiornaliera === null || (d.tariffaGiornaliera === undefined && !prec?.tariffaGiornaliera))) {
        d.tariffaGiornaliera = C.arrotonda(Number(val(d, prec, "tariffaOraria") ?? t.oraria) * 8);
      }
      return d;
    },
  },
  rapportini: {
    prima: (d, req, prec) => {
      if (!prec) d.autoreId = req.utente!.id;
      return d;
    },
  },
  promemoria: {
    prima: (d, req, prec) => {
      if (!prec) d.utenteId = req.utente!.id;
      return d;
    },
  },
  elenchi: {
    prima: (d, _req, prec) => {
      if (!prec && !d.valore && d.etichetta) d.valore = String(d.etichetta);
      return d;
    },
  },
  ordine_righe: {
    // ogni cambio di colonna del magazzino lascia traccia nello storico
    dopo: async (r, req, azione, prec) => {
      if (azione === "modifica" && prec && prec.statoMagazzino !== r.statoMagazzino) {
        await db.insert(schema.movimentiMagazzino).values({ rigaId: r.id, da: prec.statoMagazzino, a: r.statoMagazzino, creatoDa: req.utente!.id });
      }
    },
  },
};
