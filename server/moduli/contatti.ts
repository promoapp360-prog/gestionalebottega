// Rotte del modulo "contatti": richieste in arrivo (Meta, sito, telefono) e collegamento a Meta.
import type { Express } from "express";
import { rotteContatti } from "./contatti/rotte";
import { rotteMeta } from "./contatti/meta";

export function rotte(app: Express) {
  // /api/contatti/:id/rileggi e le rotte di Meta prima di quelle generiche
  rotteMeta(app);
  rotteContatti(app);
}
