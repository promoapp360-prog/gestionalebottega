import type { Express } from "express";
import { rotteRisorse } from "../crud";
import { rotteImporta } from "../importa";
import { rotteAllegati } from "./allegati";
import { rotteEmail } from "./email";
import { rotteImpostazioni } from "./impostazioni";
import { rotteNotifiche } from "./notifiche";
import * as clienti from "../moduli/clienti";
import * as prezzario from "../moduli/prezzario";
import * as preventivi from "../moduli/preventivi";
import * as cantieri from "../moduli/cantieri";
import * as magazzino from "../moduli/magazzino";
import * as amministrazione from "../moduli/amministrazione";
import * as cassa from "../moduli/cassa";
import * as sistema from "../moduli/sistema";
import * as assistente from "../moduli/assistente";
import * as contatti from "../moduli/contatti";

// Ogni modulo registra le sue rotte specifiche PRIMA delle risorse generiche,
// così /api/<risorsa>/<azione> non viene preso per /api/<risorsa>/:id.
export function registraRotte(app: Express) {
  rotteImpostazioni(app);
  rotteAllegati(app);
  rotteEmail(app);
  rotteImporta(app);
  rotteNotifiche(app);
  for (const m of [contatti, clienti, prezzario, preventivi, cantieri, magazzino, amministrazione, cassa, sistema, assistente]) m.rotte(app);
  rotteRisorse(app);
}
