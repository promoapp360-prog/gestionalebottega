// Rotte specifiche del modulo "amministrazione": documenti aziendali, pratiche amministrative
// (risorsa generica), contratti da modelli Word, personale, presenze, documenti di cantiere, fatture.
import type { Express } from "express";
import { rotteComuni } from "./amministrazione/comuni";
import { rotteContratti } from "./amministrazione/contratti";
import { rottePresenze } from "./amministrazione/presenze";
import { rotteFatture } from "./amministrazione/fatture";
import { rotteDocumenti } from "./amministrazione/documenti";

export function rotte(app: Express) {
  rotteComuni(app);
  rotteContratti(app);
  rottePresenze(app);
  rotteFatture(app);
  rotteDocumenti(app);
}
