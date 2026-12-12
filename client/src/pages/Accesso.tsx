import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff, Lock } from "lucide-react";
import { api } from "@/lib/api";
import { Pulsante, Errore } from "@/components/ui";

export default function Accesso() {
  const qc = useQueryClient();
  const [password, setPassword] = useState("");
  const [vedi, setVedi] = useState(false);
  const [errore, setErrore] = useState<unknown>(null);
  const [attesa, setAttesa] = useState(false);

  const entra = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrore(null);
    setAttesa(true);
    try {
      const u = await api.post("/api/accesso", { password });
      qc.setQueryData(["io"], { ...u, assistente: false });
      await qc.invalidateQueries({ queryKey: ["io"] });
    } catch (err) {
      setErrore(err);
      setPassword("");
    } finally {
      setAttesa(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-b from-brand-50 to-white px-4 py-10 dark:from-slate-900 dark:to-slate-950">
      <div className="w-full max-w-sm">
        <img src="/api/logo" alt="La Bottega degli Artigiani" className="mx-auto mb-8 w-56 rounded-xl bg-white p-2" />
        <form onSubmit={entra} className="scheda space-y-4 p-6">
          <div>
            <h1 className="text-lg font-semibold">Accedi al gestionale</h1>
            <p className="text-sm text-slate-500">Inserisci la tua password personale.</p>
          </div>
          <div>
            <label htmlFor="password" className="etichetta">Password</label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="password"
                type={vedi ? "text" : "password"}
                className="campo pl-9 pr-11"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                autoFocus
                required
              />
              <button type="button" className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-slate-500" onClick={() => setVedi(!vedi)} aria-label={vedi ? "Nascondi password" : "Mostra password"}>
                {vedi ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
          <Errore errore={errore} />
          <Pulsante type="submit" className="w-full" attesa={attesa} disabled={!password}>Entra</Pulsante>
        </form>
        <p className="mt-6 text-center text-xs text-slate-400">
          Realizzato da <a href="https://promoapp.it" target="_blank" rel="noopener noreferrer" className="hover:underline">PromoApp</a>
        </p>
      </div>
    </div>
  );
}
