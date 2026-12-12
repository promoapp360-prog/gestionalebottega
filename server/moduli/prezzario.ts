// Rotte specifiche del modulo "prezzario" e delle schede Impostazioni "Preventivi" e "Stampe e documenti".
// Le operazioni semplici (crea/modifica/elimina voce, rinomina categoria, riordino) usano le rotte generiche
// /api/prezzario_voci e /api/prezzario_categorie (con il gancio ricarico ↔ prezzo di server/ganci.ts).
import type { Express } from "express";
import { rotteVoci } from "./prezzario/voci";
import { rotteCsv } from "./prezzario/csv";
import { rotteImpostazioniPreventivi } from "./prezzario/impostazioni";

export function rotte(app: Express) {
  rotteCsv(app); // prima: /api/prezzario/modello.csv e /api/prezzario/esporta
  rotteVoci(app);
  rotteImpostazioniPreventivi(app);
}
