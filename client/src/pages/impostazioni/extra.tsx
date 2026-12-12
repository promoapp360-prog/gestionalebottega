// Schede delle Impostazioni aggiunte dai moduli (preventivi, stampe, copie di sicurezza).
// Ogni file in ./schede/ esporta `scheda` = { valore, etichetta, permesso, ordine, Componente }.
import type { ComponentType } from "react";
import type { Permesso } from "@shared/permessi";

export interface SchedaExtra { valore: string; etichetta: string; permesso: Permesso; ordine: number; Componente: ComponentType }

const moduli = import.meta.glob<{ scheda: SchedaExtra }>("./schede/*.tsx", { eager: true });

export const SCHEDE_EXTRA: SchedaExtra[] = Object.values(moduli).map((m) => m.scheda).filter(Boolean).sort((a, b) => a.ordine - b.ordine);
