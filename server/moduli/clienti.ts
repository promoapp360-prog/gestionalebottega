// Rotte specifiche del modulo "clienti": clienti, pratiche e scheda sopralluogo.
import type { Express } from "express";
import { rotteClienti } from "./clienti/clienti";
import { rottePratiche } from "./clienti/pratiche";
import { rotteSopralluogo } from "./clienti/sopralluogo";

export function rotte(app: Express) {
  rotteClienti(app);
  // le rotte del sopralluogo (/api/pratiche/:id/sopralluogo...) prima di quelle generiche delle pratiche
  rotteSopralluogo(app);
  rottePratiche(app);
}
