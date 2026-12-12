// Rotte specifiche del modulo "sistema": bacheca, promemoria, cronologia, copie di sicurezza.
// Il cestino usa le rotte generiche di server/crud.ts.
import type { Express } from "express";
import { rotteBacheca } from "./sistema/bacheca";
import { rottePromemoria } from "./sistema/promemoria";
import { rotteCronologia } from "./sistema/cronologia";
import { rotteBackup } from "./sistema/backup";
import { richiedi } from "../auth";
import { ah } from "../util";
import { pdfGuida } from "../pdf/guida";
import { inviaPdf } from "../pdf/base";

export function rotte(app: Express) {
  rotteBacheca(app);
  rottePromemoria(app);
  rotteCronologia(app);
  rotteBackup(app);
  // manuale d'uso in PDF, con le sole sezioni permesse al ruolo di chi lo chiede
  app.get("/api/guida.pdf", richiedi(), ah(async (req, res) => {
    inviaPdf(res, await pdfGuida(req.utente!), "Guida al gestionale");
  }));
}
