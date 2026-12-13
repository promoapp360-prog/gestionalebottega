// Parti comuni delle pagine dei contatti: tipi, colori degli stati, finestra per inserire o modificare un contatto.
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useSessione } from "@/lib/sessione";
import { FONTI_CONTATTO, STATI_CONTATTO, etichetta } from "@shared/costanti";
import { NOMI_RUOLI, puo as puoRuolo, type Ruolo } from "@shared/permessi";
import { AreaTesto, Finestra, Input, Pulsante, Scelta, useToast } from "@/components/ui";

export interface Contatto {
  id: number; nome: string | null; cognome: string | null; telefono: string | null; email: string | null; citta: string | null;
  richiesta: string | null; stato: string; motivoPerso: string | null; fonte: string; assegnatoA: number | null;
  ricevutoIl: string; creatoIl: string; clienteId: number | null; praticaId: number | null;
  metaModulo: string | null; metaCampagna: string | null; metaGruppo: string | null; metaAnnuncio: string | null; metaPiattaforma: string | null;
  metaDaLeggere: boolean; nomeCompleto: string;
}
export interface RigaContatto extends Contatto { assegnato: string | null; prossimoPromemoria: string | null; ultimaAttivita: string | null }

export const COLORE_STATO: Record<string, string> = { nuovo: "blu", contattato: "giallo", appuntamento: "viola", cliente: "verde", perso: "grigio" };
export const PALLINO_STATO: Record<string, string> = {
  nuovo: "bg-brand-500", contattato: "bg-amber-500", appuntamento: "bg-violet-500", cliente: "bg-emerald-500", perso: "bg-slate-300",
};
export const nomeStato = (s: string) => etichetta(STATI_CONTATTO, s);
export const nomeFonte = (c: { fonte: string; metaPiattaforma?: string | null }) => (c.fonte === "meta" && c.metaPiattaforma ? c.metaPiattaforma : etichetta(FONTI_CONTATTO, c.fonte));

/** Da quanto tempo è arrivato, in parole: conta per i contatti nuovi, da richiamare in fretta. */
export function daQuanto(quando: string): string {
  const min = Math.max(0, Math.round((Date.now() - new Date(quando).getTime()) / 60_000));
  if (min < 1) return "adesso";
  if (min < 60) return `${min} min fa`;
  const ore = Math.round(min / 60);
  if (ore < 24) return `${ore} ${ore === 1 ? "ora" : "ore"} fa`;
  const giorni = Math.round(ore / 24);
  return `${giorni} ${giorni === 1 ? "giorno" : "giorni"} fa`;
}

/** Chi può seguire i contatti. Il Commerciale può scegliere solo sé stesso. */
export function useAssegnatari() {
  const { utente, puo } = useSessione();
  return useQuery<{ id: number; nome: string; ruolo: string }[]>({
    queryKey: ["utenti-elenco-breve"],
    queryFn: () => api.get("/api/utenti/elenco"),
    staleTime: 300_000,
    select: (r) => r.filter((u) => puoRuolo(u.ruolo, "contatti") && (puo("contattiTutti") || u.id === utente?.id)),
  });
}

export function SceltaAssegnatario({ valore, onCambia, etichetta: et = "Assegnato a" }: { valore: number | null; onCambia: (id: number | null) => void; etichetta?: string }) {
  const q = useAssegnatari();
  const opzioni = (q.data ?? []).map((u) => ({ valore: u.id, etichetta: u.ruolo === "commerciale" ? u.nome : `${u.nome} (${NOMI_RUOLI[u.ruolo as Ruolo]})` }));
  return <Scelta etichetta={et} opzioni={opzioni} vuota="Nessuno" value={valore ?? ""} onChange={(e) => onCambia(e.target.value ? Number(e.target.value) : null)} />;
}

interface Valori { nome: string; cognome: string; telefono: string; email: string; citta: string; richiesta: string; fonte: string; assegnatoA: number | null }
const vuoto = (assegnatoA: number | null): Valori => ({ nome: "", cognome: "", telefono: "", email: "", citta: "", richiesta: "", fonte: "telefono", assegnatoA });

export function FinestraContatto({ aperta, onChiudi, iniziale, onSalvato }: { aperta: boolean; onChiudi: () => void; iniziale?: Contatto | null; onSalvato?: (c: { id: number }) => void }) {
  const { utente, puo } = useSessione();
  const toast = useToast();
  const qc = useQueryClient();
  const predefinito = puo("contattiTutti") ? null : utente?.id ?? null;
  const [v, setV] = useState<Valori>(vuoto(predefinito));
  const [attesa, setAttesa] = useState(false);
  useEffect(() => {
    if (!aperta) return;
    setV(iniziale
      ? { nome: iniziale.nome ?? "", cognome: iniziale.cognome ?? "", telefono: iniziale.telefono ?? "", email: iniziale.email ?? "", citta: iniziale.citta ?? "", richiesta: iniziale.richiesta ?? "", fonte: iniziale.fonte, assegnatoA: iniziale.assegnatoA }
      : vuoto(predefinito));
  }, [aperta]);
  const set = (k: keyof Valori) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const daMeta = iniziale?.fonte === "meta";

  const salva = async () => {
    if (!v.nome.trim() && !v.cognome.trim() && !v.telefono.trim() && !v.email.trim()) return toast.errore("Indica almeno il nome, il telefono o l'email.");
    setAttesa(true);
    try {
      const c = iniziale ? await api.patch(`/api/contatti/${iniziale.id}`, v) : await api.post("/api/contatti", v);
      qc.invalidateQueries({ queryKey: ["contatti"] });
      qc.invalidateQueries({ queryKey: ["contatto"] });
      toast.ok(iniziale ? "Contatto salvato" : "Contatto aggiunto");
      onChiudi();
      onSalvato?.(c);
    } catch (e) {
      toast.errore(e);
    } finally {
      setAttesa(false);
    }
  };

  return (
    <Finestra
      aperta={aperta}
      onChiudi={onChiudi}
      titolo={iniziale ? "Modifica contatto" : "Nuovo contatto"}
      piedi={<><Pulsante variante="secondario" onClick={onChiudi}>Annulla</Pulsante><Pulsante attesa={attesa} onClick={salva}>Salva</Pulsante></>}
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input etichetta="Nome" value={v.nome} onChange={set("nome")} autoComplete="off" />
        <Input etichetta="Cognome" value={v.cognome} onChange={set("cognome")} autoComplete="off" />
        <Input etichetta="Telefono" type="tel" inputMode="tel" value={v.telefono} onChange={set("telefono")} />
        <Input etichetta="Email" type="email" inputMode="email" value={v.email} onChange={set("email")} />
        <Input etichetta="Città" value={v.citta} onChange={set("citta")} />
        <Scelta
          etichetta="Da dove arriva"
          vuota={false}
          disabled={daMeta}
          opzioni={FONTI_CONTATTO.filter((f) => daMeta || f.valore !== "meta")}
          value={v.fonte}
          onChange={set("fonte")}
        />
        <AreaTesto etichetta="Cosa chiede" rows={4} value={v.richiesta} onChange={set("richiesta")} className="sm:col-span-2" />
        <div className="sm:col-span-2"><SceltaAssegnatario valore={v.assegnatoA} onCambia={(id) => setV({ ...v, assegnatoA: id })} /></div>
      </div>
    </Finestra>
  );
}
