// Impostazioni → Contatti: a chi vanno i nuovi contatti e collegamento a Meta (Facebook / Instagram).
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Copy, Download, Link2, PlugZap, XCircle } from "lucide-react";
import { api } from "@/lib/api";
import { dataOra } from "@shared/formati";
import type { ConfigContatti } from "@shared/config";
import { Avviso, Caricamento, Errore, Interruttore, Pulsante, Scelta, Scheda, useToast } from "@/components/ui";
import { SceltaAssegnatario } from "../../contatti/comuni";

interface Info {
  config: ConfigContatti;
  emailAvvisi: string | null;
  meta: { segretoApp: boolean; tokenVerifica: boolean; tokenPagina: boolean; versione: string; ultimoAvviso: string | null; daLeggere: boolean; indirizzo: string };
}
interface Pagina { id: string; nome: string; collegata: boolean }

function Stato({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2 text-sm">
      {ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />}
      <span>{children}</span>
    </li>
  );
}

function ImpostazioniContatti() {
  const toast = useToast();
  const qc = useQueryClient();
  const q = useQuery<Info>({ queryKey: ["impostazioni", "contatti"], queryFn: () => api.get("/api/impostazioni/contatti") });
  const [cfg, setCfg] = useState<ConfigContatti | null>(null);
  const [pagina, setPagina] = useState<Pagina | null>(null);
  const [attesa, setAttesa] = useState<string | null>(null);
  useEffect(() => { if (q.data) setCfg(q.data.config); }, [q.data]);

  if (q.isLoading || !cfg) return q.error ? <Errore errore={q.error} /> : <Caricamento />;
  const m = q.data!.meta;
  const pronto = m.segretoApp && m.tokenVerifica && m.tokenPagina;

  const fai = async (nome: string, fn: () => Promise<void>) => {
    setAttesa(nome);
    try {
      await fn();
    } catch (e) {
      toast.errore(e);
    } finally {
      setAttesa(null);
    }
  };
  const salva = () => fai("salva", async () => {
    await api.put("/api/impostazioni/contatti", cfg);
    qc.invalidateQueries({ queryKey: ["impostazioni", "contatti"] });
    toast.ok("Impostazioni salvate");
  });
  const verifica = () => fai("verifica", async () => {
    const p = await api.post<Pagina>("/api/meta/verifica");
    setPagina(p);
    toast.ok(`Token valido: pagina "${p.nome}"`);
  });
  const collega = () => fai("collega", async () => {
    const p = await api.post<Pagina>("/api/meta/collega");
    setPagina(p);
    toast.ok(p.collegata ? "Pagina collegata: i contatti arriveranno da soli" : "Meta non ha confermato il collegamento");
  });
  const scaricaRecenti = () => fai("scarica", async () => {
    const r = await api.post<{ trovati: number; nuovi: number; completati: number }>("/api/meta/scarica", { giorni: 30 });
    qc.invalidateQueries({ queryKey: ["contatti"] });
    qc.invalidateQueries({ queryKey: ["impostazioni", "contatti"] });
    toast.ok(r.nuovi || r.completati ? `${r.nuovi} nuovi contatti scaricati${r.completati ? `, ${r.completati} completati` : ""}` : "Nessun contatto nuovo negli ultimi 30 giorni");
  });
  const copia = async () => {
    try {
      await navigator.clipboard.writeText(m.indirizzo);
      toast.ok("Indirizzo copiato");
    } catch {
      toast.errore("Copia non riuscita: seleziona l'indirizzo e copialo a mano.");
    }
  };

  return (
    <div className="space-y-4">
      <Scheda titolo="Nuovi contatti">
        <div className="space-y-3">
          <Scelta
            etichetta="A chi vanno i contatti che arrivano da soli"
            vuota={false}
            opzioni={[
              { valore: "nessuno", etichetta: "A nessuno: li smista la direzione, o li prende il primo commerciale libero" },
              { valore: "rotazione", etichetta: "A turno tra i commerciali attivi" },
              { valore: "fisso", etichetta: "Sempre alla stessa persona" },
            ]}
            value={cfg.assegnazione}
            onChange={(e) => setCfg({ ...cfg, assegnazione: e.target.value as ConfigContatti["assegnazione"] })}
          />
          {cfg.assegnazione === "fisso" && <SceltaAssegnatario etichetta="Persona" valore={cfg.utenteId} onCambia={(id) => setCfg({ ...cfg, utenteId: id })} />}
          <Interruttore
            etichetta="Avvisa per email a ogni nuovo contatto"
            aiuto={q.data!.emailAvvisi ? `Arriva a ${q.data!.emailAvvisi} (campo "Email avvisi" dei Dati aziendali). Serve l'email configurata nella scheda Email.` : 'Per riceverla compila "Email avvisi" nei Dati aziendali e configura la scheda Email.'}
            checked={cfg.avvisoEmail}
            onChange={(v) => setCfg({ ...cfg, avvisoEmail: v })}
          />
          <div className="flex justify-end"><Pulsante attesa={attesa === "salva"} onClick={salva}>Salva</Pulsante></div>
        </div>
      </Scheda>

      <Scheda titolo="Collegamento a Meta (Facebook e Instagram)">
        <div className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Quando qualcuno compila il modulo di una campagna, Meta avvisa il gestionale e il contatto compare da solo nella sezione Contatti, con campagna e inserzione di provenienza.
            Il collegamento è diretto: nessun servizio esterno in mezzo.
          </p>
          <ul className="space-y-1.5">
            <Stato ok={m.segretoApp}>Chiave segreta dell'app <code className="text-xs">META_APP_SECRET</code>: {m.segretoApp ? "presente" : "manca nei Secrets"}</Stato>
            <Stato ok={m.tokenVerifica}>Parola di verifica <code className="text-xs">META_VERIFY_TOKEN</code>: {m.tokenVerifica ? "presente" : "manca nei Secrets"}</Stato>
            <Stato ok={m.tokenPagina}>Token della pagina <code className="text-xs">META_PAGE_TOKEN</code>: {m.tokenPagina ? "presente" : "manca nei Secrets"}</Stato>
            {pagina && <Stato ok={pagina.collegata}>Pagina "{pagina.nome}": {pagina.collegata ? "invia i contatti al gestionale" : "non ancora collegata"}</Stato>}
            <Stato ok={!!m.ultimoAvviso}>Ultimo avviso ricevuto da Meta: {m.ultimoAvviso ? dataOra(m.ultimoAvviso) : "nessuno finora"}</Stato>
          </ul>

          {!pronto && <Avviso>Le tre chiavi si inseriscono nei Secrets di Replit, non qui: così restano al sicuro. I passaggi sono nel file <strong>docs/COLLEGAMENTO_META.md</strong> del progetto.</Avviso>}
          {m.daLeggere && <Avviso tipo="attenzione">Ci sono contatti arrivati senza dati (token mancante o scaduto). Sistemato il token, premi "Scarica i contatti recenti" per completarli.</Avviso>}

          <div>
            <p className="mb-1 text-sm font-medium">Indirizzo da scrivere nella pagina Webhooks di Meta</p>
            <div className="flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800">{m.indirizzo}</code>
              <Pulsante variante="secondario" piccolo icona={<Copy className="h-4 w-4" />} onClick={copia}>Copia</Pulsante>
            </div>
            <p className="mt-1 text-xs text-slate-500">Usa l'indirizzo del sito pubblicato, non quello dell'anteprima. Versione delle API di Meta: {m.versione}.</p>
          </div>

          <div className="flex flex-wrap gap-2">
            <Pulsante variante="secondario" icona={<PlugZap className="h-4 w-4" />} disabled={!m.tokenPagina} attesa={attesa === "verifica"} onClick={verifica}>Verifica il collegamento</Pulsante>
            <Pulsante variante="secondario" icona={<Link2 className="h-4 w-4" />} disabled={!m.tokenPagina} attesa={attesa === "collega"} onClick={collega}>Collega la pagina</Pulsante>
            <Pulsante variante="secondario" icona={<Download className="h-4 w-4" />} disabled={!m.tokenPagina} attesa={attesa === "scarica"} onClick={scaricaRecenti}>Scarica i contatti recenti</Pulsante>
          </div>
        </div>
      </Scheda>
    </div>
  );
}

export const scheda = { valore: "contatti", etichetta: "Contatti e Meta", permesso: "impostazioni" as const, ordine: 50, Componente: ImpostazioniContatti };
