// Rotte specifiche del modulo "sistema": bacheca, promemoria, cronologia, copie di sicurezza.
// Il cestino usa le rotte generiche di server/crud.ts.
import type { Express } from "express";
import { rotteBacheca } from "./sistema/bacheca";
import { rottePromemoria } from "./sistema/promemoria";
import { rotteCronologia } from "./sistema/cronologia";
import { rotteBackup } from "./sistema/backup";

export function rotte(app: Express) {
  rotteBacheca(app);
  rottePromemoria(app);
  rotteCronologia(app);
  rotteBackup(app);
}
