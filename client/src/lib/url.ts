import { useCallback } from "react";
import { useLocation, useSearch } from "wouter";

/** Un parametro dell'indirizzo (?scheda=...) usato come stato: resta anche ricaricando la pagina. */
export function useParametro(nome: string, predefinito: string): [string, (v: string) => void] {
  const ricerca = useSearch();
  const [posizione, vai] = useLocation();
  const valore = new URLSearchParams(ricerca).get(nome) ?? predefinito;
  const imposta = useCallback(
    (v: string) => {
      const p = new URLSearchParams(ricerca);
      if (v === predefinito) p.delete(nome);
      else p.set(nome, v);
      const s = p.toString();
      vai(`${posizione}${s ? `?${s}` : ""}`, { replace: true });
    },
    [ricerca, posizione, nome, predefinito],
  );
  return [valore, imposta];
}
