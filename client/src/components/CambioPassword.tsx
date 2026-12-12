import { useState } from "react";
import { api } from "@/lib/api";
import { useSessione } from "@/lib/sessione";
import { Finestra, Input, Pulsante, Errore, useToast } from "./ui";

export function ModuloPassword({ onFatto }: { onFatto?: () => void }) {
  const { aggiorna } = useSessione();
  const toast = useToast();
  const [attuale, setAttuale] = useState("");
  const [nuova, setNuova] = useState("");
  const [ripeti, setRipeti] = useState("");
  const [errore, setErrore] = useState<unknown>(null);
  const [attesa, setAttesa] = useState(false);
  const salva = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrore(null);
    if (nuova !== ripeti) return setErrore(new Error("Le due password nuove non coincidono."));
    if (nuova.length < 5) return setErrore(new Error("La password deve avere almeno 5 caratteri."));
    setAttesa(true);
    try {
      await api.patch("/api/io", { passwordAttuale: attuale, nuovaPassword: nuova });
      toast.ok("Password cambiata");
      setAttuale(""); setNuova(""); setRipeti("");
      await aggiorna();
      onFatto?.();
    } catch (err) {
      setErrore(err);
    } finally {
      setAttesa(false);
    }
  };
  return (
    <form onSubmit={salva} className="space-y-3">
      <Input etichetta="Password attuale" type="password" autoComplete="current-password" value={attuale} onChange={(e) => setAttuale(e.target.value)} required />
      <Input etichetta="Nuova password" type="password" autoComplete="new-password" aiuto="Almeno 5 caratteri. Deve essere diversa da quella degli altri utenti." value={nuova} onChange={(e) => setNuova(e.target.value)} required />
      <Input etichetta="Ripeti la nuova password" type="password" autoComplete="new-password" value={ripeti} onChange={(e) => setRipeti(e.target.value)} required />
      <Errore errore={errore} />
      <Pulsante type="submit" attesa={attesa}>Cambia password</Pulsante>
    </form>
  );
}

/** Invito non obbligatorio a cambiare la password al primo accesso. */
export function InvitoPassword() {
  const { utente, aggiorna } = useSessione();
  const [chiuso, setChiuso] = useState(false);
  if (!utente?.primoAccesso || chiuso) return null;
  const salta = async () => {
    setChiuso(true);
    await api.patch("/api/io", { saltaInvito: true }).catch(() => {});
    aggiorna();
  };
  return (
    <Finestra aperta onChiudi={salta} titolo="Benvenuto! Vuoi cambiare la password?">
      <p className="mb-4 text-sm text-slate-600 dark:text-slate-300">
        Stai usando la password iniziale. Ti consigliamo di sceglierne una personale: è facoltativo, puoi farlo anche dopo da Impostazioni.
      </p>
      <ModuloPassword onFatto={() => setChiuso(true)} />
      <Pulsante variante="fantasma" className="mt-3 w-full" onClick={salta}>Non ora</Pulsante>
    </Finestra>
  );
}
