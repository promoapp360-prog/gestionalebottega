// Scelta del commerciale assegnato: utenti con ruolo commerciale, titolare o amministratore.
// Il Commerciale può assegnare la pratica solo a sé stesso (lo controlla anche il server).
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useSessione } from "@/lib/sessione";
import { NOMI_RUOLI, type Ruolo } from "@shared/permessi";
import { Scelta } from "@/components/ui";

export const RUOLI_COMMERCIALE = ["commerciale", "titolare", "amministratore"];

export function useCommerciali() {
  const { utente } = useSessione();
  return useQuery<{ id: number; nome: string; ruolo: string }[]>({
    queryKey: ["utenti-elenco-breve"],
    queryFn: () => api.get("/api/utenti/elenco"),
    staleTime: 300_000,
    select: (r) => r.filter((u) => RUOLI_COMMERCIALE.includes(u.ruolo) && (utente?.ruolo !== "commerciale" || u.id === utente.id)),
  });
}

export function SceltaCommerciale({ valore, onCambia, errore }: { valore: number | null; onCambia: (id: number | null) => void; errore?: boolean }) {
  const q = useCommerciali();
  const opzioni = (q.data ?? [])
    .slice()
    .sort((a, b) => (a.ruolo === "commerciale" ? 0 : 1) - (b.ruolo === "commerciale" ? 0 : 1) || a.nome.localeCompare(b.nome))
    .map((u) => ({ valore: u.id, etichetta: u.ruolo === "commerciale" ? u.nome : `${u.nome} (${NOMI_RUOLI[u.ruolo as Ruolo]})` }));
  return (
    <Scelta
      etichetta="Commerciale assegnato *"
      opzioni={opzioni}
      vuota="Scegli il commerciale…"
      value={valore ?? ""}
      onChange={(e) => onCambia(e.target.value ? Number(e.target.value) : null)}
      aria-invalid={errore}
      aiuto={q.data && q.data.length === 0 ? "Nessun commerciale attivo: aggiungilo in Impostazioni › Utenti." : undefined}
    />
  );
}
