import { QueryClient, useMutation, useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";

export class ErroreApi extends Error {
  constructor(public stato: number, messaggio: string, public dettagli?: unknown) {
    super(messaggio);
  }
}

async function richiesta<T>(metodo: string, url: string, corpo?: unknown): Promise<T> {
  const init: RequestInit = { method: metodo, credentials: "same-origin", headers: {} };
  if (corpo instanceof FormData) init.body = corpo;
  else if (corpo !== undefined) {
    init.body = JSON.stringify(corpo);
    (init.headers as any)["Content-Type"] = "application/json";
  }
  let r: Response;
  try {
    r = await fetch(url, init);
  } catch {
    throw new ErroreApi(0, "Connessione assente. Controlla la rete e riprova.");
  }
  if (r.status === 401 && !url.endsWith("/api/accesso") && !url.endsWith("/api/io")) {
    window.dispatchEvent(new Event("sessione-scaduta"));
  }
  const tipo = r.headers.get("content-type") || "";
  const dati = tipo.includes("application/json") ? await r.json().catch(() => null) : null;
  if (!r.ok) throw new ErroreApi(r.status, dati?.errore || "Si è verificato un errore.", dati?.dettagli);
  return dati as T;
}

export const api = {
  get: <T = any>(url: string) => richiesta<T>("GET", url),
  post: <T = any>(url: string, corpo?: unknown) => richiesta<T>("POST", url, corpo ?? {}),
  put: <T = any>(url: string, corpo?: unknown) => richiesta<T>("PUT", url, corpo ?? {}),
  patch: <T = any>(url: string, corpo?: unknown) => richiesta<T>("PATCH", url, corpo ?? {}),
  del: <T = any>(url: string) => richiesta<T>("DELETE", url),
};

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (n, e: any) => n < 2 && !(e instanceof ErroreApi && e.stato >= 400 && e.stato < 500),
      staleTime: 15_000,
      refetchOnWindowFocus: false,
    },
  },
});

/** Costruisce una query string saltando i valori vuoti. */
export function qs(p: Record<string, unknown> = {}): string {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(p)) if (v !== undefined && v !== null && v !== "") s.set(k, String(v));
  const t = s.toString();
  return t ? `?${t}` : "";
}

export interface Pagina<T = any> {
  righe: T[];
  totale: number;
  pagina: number;
  perPagina: number;
  relazioni: Record<string, Record<number, string>>;
}

export function useElenco<T = any>(nome: string, parametri: Record<string, unknown> = {}, abilitato = true) {
  return useQuery<Pagina<T>>({
    queryKey: [nome, "elenco", parametri],
    queryFn: () => api.get(`/api/${nome}${qs(parametri)}`),
    placeholderData: keepPreviousData,
    enabled: abilitato,
  });
}

export function useDato<T = any>(url: string | null, chiave?: unknown[]) {
  return useQuery<T>({ queryKey: chiave ?? [url], queryFn: () => api.get(url!), enabled: !!url });
}

/** Salvataggio generico di una risorsa: crea se manca l'id, altrimenti modifica. */
export function useSalva(nome: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, dati }: { id?: number | null; dati: Record<string, unknown> }) =>
      id ? api.patch(`/api/${nome}/${id}`, dati) : api.post(`/api/${nome}`, dati),
    onSuccess: () => qc.invalidateQueries({ queryKey: [nome] }),
  });
}

export function useElimina(nome: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.del(`/api/${nome}/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: [nome] }),
  });
}

export function scarica(url: string) {
  const a = document.createElement("a");
  a.href = url;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** Apre un PDF generato dal server in una nuova scheda. */
export function apriPdf(url: string) {
  window.open(url, "_blank", "noopener");
}
