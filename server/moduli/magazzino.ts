// Rotte specifiche del modulo "magazzino": ordini, scelta materiali, cataloghi, magazzino, mezzi e attrezzature.
import type { Express } from "express";
import { rotteComuni, sincronizzaCosto } from "./magazzino/comuni";
import { db } from "../db";
import { rotteOrdini } from "./magazzino/ordini";
import { rotteMateriali } from "./magazzino/materiali";
import { rotteCataloghi } from "./magazzino/cataloghi";
import { rotteDeposito } from "./magazzino/deposito";
import { rotteBeni } from "./magazzino/beni";

export function rotte(app: Express) {
  // ripristinando un ordine dal cestino torna anche il suo costo nell'Economica del cantiere
  app.post("/api/cestino/ordini/:id/ripristina", (req, res, next) => {
    res.on("finish", () => {
      if (res.statusCode < 300) sincronizzaCosto(db, Number(req.params.id), req.utente?.id).catch((e) => console.error("Costo ordine non ripristinato", e));
    });
    next();
  });
  rotteComuni(app);
  rotteOrdini(app);
  rotteMateriali(app);
  rotteCataloghi(app);
  rotteDeposito(app);
  rotteBeni(app);
}
