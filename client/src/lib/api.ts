import { QueryClient, useMutation, useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { accodabile } from "./coda-regole";
import { accoda, attendiInvio, InCoda, nuovoRid, reteAssente, segnaRete } from "./fuoriLinea";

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
  // i salvataggi semplici possono aspettare la rete: se non partono restano in coda sul dispositivo
  const inCoda = metodo !== "GET" && accodabile(metodo, url);
  const rid = inCoda ? nuovoRid() : null;
  if (rid) {
    (init.headers as any)["X-Richiesta-Id"] = rid;
    // rete già assente: si salva subito sul dispositivo, senza far aspettare
    if (reteAssente() && (await accoda(metodo as any, url, corpo, rid))) throw new InCoda();
    await attendiInvio();
    // con rete debole non si resta bloccati: dopo 20 secondi la modifica passa in coda
    if (!(corpo instanceof FormData) && "timeout" in AbortSignal) init.signal = AbortSignal.timeout(20_000);
  }
  let r: Response;
  try {
    r = await fetch(url, init);
  } catch {
    segnaRete(false);
    if (rid && (await accoda(metodo as any, url, corpo, rid))) throw new InCoda();
    throw new ErroreApi(0, metodo === "GET" ? "Connessione assente. Controlla la rete e riprova." : "Connessione assente: questa operazione ha bisogno della rete. Riprova appena torna.");
  }
  segnaRete(true);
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
      // senza rete la richiesta resta in pausa (e riparte da sola) invece di dare errore
      retry: (n, e: any) => e?.stato === 0 || (n < 2 && !(e instanceof ErroreApi && e.stato >= 400 && e.stato < 500)),
      staleTime: 30_000,
      // i dati visti restano in memoria e sul dispositivo: tornando su una pagina compaiono subito
      gcTime: 7 * 24 * 60 * 60 * 1000,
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

/** Senza rete e senza dati salvati la richiesta è "in pausa": per le pagine equivale a un caricamento. */
function conPausa<Q extends { isLoading: boolean; isPending: boolean; fetchStatus: string }>(q: Q): Q {
  if (!(q.isPending && q.fetchStatus === "paused")) return q;
  return new Proxy(q, { get: (t, p) => (p === "isLoading" ? true : Reflect.get(t, p)) });
}

export function useElenco<T = any>(nome: string, parametri: Record<string, unknown> = {}, abilitato = true) {
  return conPausa(useQuery<Pagina<T>>({
    queryKey: [nome, "elenco", parametri],
    queryFn: () => api.get(`/api/${nome}${qs(parametri)}`),
    placeholderData: keepPreviousData,
    enabled: abilitato,
  }));
}

export function useDato<T = any>(url: string | null, chiave?: unknown[]) {
  return conPausa(useQuery<T>({ queryKey: chiave ?? [url], queryFn: () => api.get(url!), enabled: !!url }));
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
