// Elenco delle pagine. Ogni pagina si carica solo quando serve (bundle più leggero sul telefono).
import { lazy, type ComponentType, type LazyExoticComponent } from "react";
import type { Permesso } from "@shared/permessi";

export interface Rotta { percorso: string; permesso: Permesso; Pagina: LazyExoticComponent<ComponentType<any>> }

export const ROTTE: Rotta[] = [
  { percorso: "/", permesso: "bacheca", Pagina: lazy(() => import("./pages/Bacheca")) },
  { percorso: "/impostazioni", permesso: "bacheca", Pagina: lazy(() => import("./pages/Impostazioni")) },
];
