export interface Categoria { id: number; nome: string; ordine: number; esempio: boolean; voci: number }
export interface Voce {
  id: number; categoriaId: number; codice: string | null; descrizione: string; um: string; prezzo: number;
  prezzoSub?: number | null; ricarico?: number | null; margine?: number | null; ordine: number; esempio: boolean;
}
export interface DatiPrezzario { categorie: Categoria[]; voci: Voce[]; interni: boolean }
