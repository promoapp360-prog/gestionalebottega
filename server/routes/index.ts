import type { Express } from "express";
import { rotteRisorse } from "../crud";
import { rotteAllegati } from "./allegati";
import { rotteImpostazioni } from "./impostazioni";
import { rotteNotifiche } from "./notifiche";

export function registraRotte(app: Express) {
  rotteImpostazioni(app);
  rotteAllegati(app);
  rotteNotifiche(app);
  rotteRisorse(app);
}
