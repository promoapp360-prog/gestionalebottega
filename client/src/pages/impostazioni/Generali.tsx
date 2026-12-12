// Schede di base delle Impostazioni: profilo, dati aziendali, utenti, elenchi, email, dati di esempio.
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Plus, Trash2, Upload, KeyRound, UserX, UserCheck, Send } from "lucide-react";
import { api, useDato } from "@/lib/api";
import { useSessione } from "@/lib/sessione";
import { ModuloPassword } from "@/components/CambioPassword";
import { useElenchi } from "@/components/Campi";
import { ELENCHI_MODIFICABILI } from "@shared/costanti";
import { NOMI_RUOLI, RUOLI, type Ruolo } from "@shared/permessi";
import { dataOra } from "@shared/formati";
import {
  AreaTesto, Avviso, Caricamento, Etichetta, Finestra, Input, Interruttore, Pulsante, PulsanteIcona, Scelta, Scheda, useConferma, useToast,
} from "@/components/ui";

export function Profilo() {
  const { utente, aggiorna } = useSessione();
  const toast = useToast();
  const [nome, setNome] = useState(utente?.nome ?? "");
  const [telefono, setTelefono] = useState(utente?.telefono ?? "");
  const salva = async () => {
    try {
      await api.patch("/api/io", { nome, telefono: telefono || null });
      toast.ok("Profilo salvato");
      aggiorna();
    } catch (e) {
      toast.errore(e);
    }
  };
  const tema = async (scuro: boolean) => {
    await api.patch("/api/io", { tema: scuro ? "scuro" : "chiaro" });
    aggiorna();
  };
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Scheda titolo="I tuoi dati">
        <div className="space-y-3">
          <Input etichetta="Nome" value={nome} onChange={(e) => setNome(e.target.value)} />
          <Input etichetta="Telefono" type="tel" value={telefono} onChange={(e) => setTelefono(e.target.value)} />
          <p className="text-sm text-slate-500">Ruolo: <strong>{NOMI_RUOLI[utente?.ruolo as Ruolo]}</strong></p>
          <Interruttore etichetta="Tema scuro" checked={utente?.tema === "scuro"} onChange={tema} />
          <Pulsante onClick={salva}>Salva</Pulsante>
        </div>
      </Scheda>
      <Scheda titolo="Cambia password">
        <ModuloPassword />
      </Scheda>
    </div>
  );
}

const CAMPI_AZIENDA: [string, string, string?][] = [
  ["ragioneSociale", "Ragione sociale"], ["piva", "Partita IVA"], ["codiceFiscale", "Codice fiscale"], ["codiceUnivoco", "Codice univoco (SDI)"],
  ["rea", "REA"], ["pec", "PEC", "email"], ["sedeLegale", "Sede legale"], ["sedeOperativa", "Sede operativa"],
  ["telefono", "Telefono", "tel"], ["email", "Email generale", "email"], ["emailAmministrazione", "Email amministrazione", "email"],
  ["emailOrdini", "Email ordini", "email"], ["emailAvvisi", "Email per gli avvisi", "email"], ["emailCommercialista", "Email del commercialista", "email"],
  ["referenteOrdini", "Referente ordini"], ["legaleRappresentante", "Legale rappresentante"], ["rspp", "RSPP"], ["iban", "IBAN"],
  ["sitoWeb", "Sito web"], ["magazzini", "Magazzini (indirizzi)"],
];

function CaricaImmagine({ tipo, etichetta, presente }: { tipo: string; etichetta: string; presente: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const ref = useRef<HTMLInputElement>(null);
  const [v, setV] = useState(0);
  const carica = async (f: File) => {
    const fd = new FormData();
    fd.set("file", f);
    try {
      await api.post(`/api/azienda/immagine/${tipo}`, fd);
      toast.ok("Immagine caricata");
      setV(Date.now());
      qc.invalidateQueries({ queryKey: ["azienda"] });
    } catch (e) {
      toast.errore(e);
    }
  };
  const togli = async () => {
    await api.del(`/api/azienda/immagine/${tipo}`);
    qc.invalidateQueries({ queryKey: ["azienda"] });
  };
  const src = tipo === "logo" ? `/api/logo?v=${v}` : `/api/azienda/immagine/${tipo}?v=${v}`;
  return (
    <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
      <p className="mb-2 text-sm font-medium">{etichetta}</p>
      <div className="mb-2 flex h-24 items-center justify-center rounded bg-slate-50 dark:bg-slate-800">
        {presente || tipo === "logo" ? <img src={src} alt={etichetta} className="max-h-20 max-w-full object-contain" /> : <span className="text-xs text-slate-400">Nessuna immagine</span>}
      </div>
      <input ref={ref} type="file" accept="image/png,image/jpeg" hidden onChange={(e) => e.target.files?.[0] && carica(e.target.files[0])} />
      <div className="flex gap-2">
        <Pulsante piccolo variante="secondario" icona={<Upload className="h-4 w-4" />} onClick={() => ref.current?.click()}>Carica</Pulsante>
        {presente && <Pulsante piccolo variante="fantasma" onClick={togli}>Togli</Pulsante>}
      </div>
    </div>
  );
}

export function DatiAzienda() {
  const toast = useToast();
  const q = useDato<Record<string, any>>("/api/azienda", ["azienda"]);
  const [v, setV] = useState<Record<string, any> | null>(null);
  useEffect(() => { if (q.data) setV(q.data); }, [q.data]);
  if (!v) return <Caricamento />;
  const salva = async () => {
    try {
      const dati = Object.fromEntries(CAMPI_AZIENDA.map(([k]) => [k, v[k] || null]));
      await api.patch("/api/azienda", dati);
      toast.ok("Dati aziendali salvati");
      q.refetch();
    } catch (e) {
      toast.errore(e);
    }
  };
  return (
    <div className="space-y-4">
      <Scheda titolo="Dati aziendali" azioni={<Pulsante onClick={salva}>Salva</Pulsante>}>
        <p className="mb-4 text-sm text-slate-500">Questi dati compaiono nelle stampe (preventivi, ordini, contratti). Lascia vuoto quello che non serve.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          {CAMPI_AZIENDA.map(([k, et, tipo]) =>
            k === "magazzini" ? (
              <AreaTesto key={k} className="sm:col-span-2" etichetta={et} value={v[k] ?? ""} onChange={(e) => setV({ ...v, [k]: e.target.value })} />
            ) : (
              <Input key={k} etichetta={et} type={tipo ?? "text"} value={v[k] ?? ""} onChange={(e) => setV({ ...v, [k]: e.target.value })} />
            ),
          )}
        </div>
      </Scheda>
      <Scheda titolo="Logo e firme">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <CaricaImmagine tipo="logo" etichetta="Logo" presente={!!v.logoCaricato} />
          <CaricaImmagine tipo="firma" etichetta="Firma per i contratti" presente={!!v.firmaCaricato} />
          <CaricaImmagine tipo="firmaPos" etichetta="Firma per il POS" presente={!!v.firmaPosCaricato} />
          <CaricaImmagine tipo="firmaPsc" etichetta="Firma per il PSC" presente={!!v.firmaPscCaricato} />
        </div>
      </Scheda>
    </div>
  );
}

interface UtenteRiga { id: number; nome: string; telefono: string | null; ruolo: string; attivo: boolean; ultimoAccesso: string | null }

export function Utenti() {
  const { utente } = useSessione();
  const toast = useToast();
  const conferma = useConferma();
  const q = useQuery<UtenteRiga[]>({ queryKey: ["utenti"], queryFn: () => api.get("/api/utenti") });
  const [nuovo, setNuovo] = useState<{ nome: string; ruolo: string; password: string; telefono: string } | null>(null);
  const [pw, setPw] = useState<{ id: number; nome: string; password: string } | null>(null);
  const ruoli = RUOLI.filter((r) => r !== "titolare" || utente?.ruolo === "titolare").map((r) => ({ valore: r, etichetta: NOMI_RUOLI[r] }));

  const crea = async () => {
    try {
      await api.post("/api/utenti", { ...nuovo, telefono: nuovo!.telefono || null });
      toast.ok("Utente creato");
      setNuovo(null);
      q.refetch();
    } catch (e) {
      toast.errore(e);
    }
  };
  const modifica = async (id: number, dati: Partial<UtenteRiga>) => {
    try {
      await api.patch(`/api/utenti/${id}`, dati);
      q.refetch();
    } catch (e) {
      toast.errore(e);
    }
  };
  const reimposta = async () => {
    try {
      await api.post(`/api/utenti/${pw!.id}/password`, { password: pw!.password });
      toast.ok("Password reimpostata: comunicala alla persona.");
      setPw(null);
    } catch (e) {
      toast.errore(e);
    }
  };

  return (
    <Scheda titolo="Utenti" azioni={<Pulsante icona={<Plus className="h-4 w-4" />} onClick={() => setNuovo({ nome: "", ruolo: "ufficio_tecnico", password: "", telefono: "" })}>Nuovo utente</Pulsante>} corpo={false}>
      <Avviso>Si accede con la sola password: per questo ogni utente deve avere una password diversa dagli altri.</Avviso>
      {q.isLoading && <Caricamento />}
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {q.data?.map((u) => (
          <li key={u.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="font-medium">{u.nome} {!u.attivo && <Etichetta colore="rosso">Revocato</Etichetta>}</p>
              <p className="text-xs text-slate-500">{u.ultimoAccesso ? `Ultimo accesso ${dataOra(u.ultimoAccesso)}` : "Mai entrato"}</p>
            </div>
            <Scelta
              aria-label={`Ruolo di ${u.nome}`}
              className="w-48"
              vuota={false}
              opzioni={u.ruolo === "titolare" && utente?.ruolo !== "titolare" ? [{ valore: "titolare", etichetta: "Titolare" }] : ruoli}
              value={u.ruolo}
              disabled={u.ruolo === "titolare" && utente?.ruolo !== "titolare"}
              onChange={(e) => modifica(u.id, { ruolo: e.target.value })}
            />
            <PulsanteIcona etichetta="Reimposta password" onClick={() => setPw({ id: u.id, nome: u.nome, password: "" })}><KeyRound className="h-4 w-4" /></PulsanteIcona>
            {u.id !== utente?.id && (
              <PulsanteIcona
                etichetta={u.attivo ? "Revoca accesso" : "Riattiva"}
                onClick={async () => {
                  if (u.attivo && !(await conferma({ titolo: `Revocare l'accesso a ${u.nome}?`, testo: "Non potrà più entrare finché non lo riattivi.", conferma: "Revoca", pericolo: true }))) return;
                  modifica(u.id, { attivo: !u.attivo });
                }}
              >
                {u.attivo ? <UserX className="h-4 w-4 text-red-600" /> : <UserCheck className="h-4 w-4 text-emerald-600" />}
              </PulsanteIcona>
            )}
          </li>
        ))}
      </ul>
      <Finestra aperta={!!nuovo} onChiudi={() => setNuovo(null)} titolo="Nuovo utente" piedi={<><Pulsante variante="secondario" onClick={() => setNuovo(null)}>Annulla</Pulsante><Pulsante onClick={crea}>Crea</Pulsante></>}>
        {nuovo && (
          <div className="space-y-3">
            <Input etichetta="Nome" value={nuovo.nome} onChange={(e) => setNuovo({ ...nuovo, nome: e.target.value })} />
            <Input etichetta="Telefono" type="tel" value={nuovo.telefono} onChange={(e) => setNuovo({ ...nuovo, telefono: e.target.value })} />
            <Scelta etichetta="Ruolo" vuota={false} opzioni={ruoli} value={nuovo.ruolo} onChange={(e) => setNuovo({ ...nuovo, ruolo: e.target.value })} />
            <Input etichetta="Password" aiuto="Almeno 5 caratteri, diversa da quella degli altri utenti." value={nuovo.password} onChange={(e) => setNuovo({ ...nuovo, password: e.target.value })} />
          </div>
        )}
      </Finestra>
      <Finestra aperta={!!pw} onChiudi={() => setPw(null)} titolo={`Nuova password per ${pw?.nome}`} piedi={<><Pulsante variante="secondario" onClick={() => setPw(null)}>Annulla</Pulsante><Pulsante onClick={reimposta}>Reimposta</Pulsante></>}>
        {pw && <Input etichetta="Nuova password" aiuto="Almeno 5 caratteri. Al prossimo accesso le verrà proposto di cambiarla." value={pw.password} onChange={(e) => setPw({ ...pw, password: e.target.value })} />}
      </Finestra>
    </Scheda>
  );
}

export function Elenchi() {
  const toast = useToast();
  const conferma = useConferma();
  const qc = useQueryClient();
  const elenchi = useElenchi();
  const [scelto, setScelto] = useState(ELENCHI_MODIFICABILI[0].valore);
  const [nuova, setNuova] = useState("");
  const voci = elenchi.data?.[scelto] ?? [];
  const aggiorna = () => qc.invalidateQueries({ queryKey: ["elenchi"] });

  const aggiungi = async () => {
    if (!nuova.trim()) return;
    try {
      await api.post("/api/elenchi", { elenco: scelto, etichetta: nuova.trim(), valore: nuova.trim(), ordine: voci.length });
      setNuova("");
      aggiorna();
    } catch (e) {
      toast.errore(e);
    }
  };
  const rinomina = async (id: number, etichetta: string) => {
    await api.patch(`/api/elenchi/${id}`, { etichetta }).catch(toast.errore);
    aggiorna();
  };
  const sposta = async (i: number, d: number) => {
    const ids = voci.map((v) => v.id);
    const j = i + d;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    await api.post("/api/elenchi/riordina", { ids });
    aggiorna();
  };
  return (
    <Scheda titolo="Elenchi modificabili">
      <Scelta etichetta="Elenco" vuota={false} opzioni={ELENCHI_MODIFICABILI} value={scelto} onChange={(e) => setScelto(e.target.value)} className="mb-4 max-w-sm" />
      <ul className="mb-4 divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
        {voci.map((v, i) => (
          <li key={v.id} className="flex items-center gap-1 px-2 py-1">
            <input className="campo border-transparent shadow-none" defaultValue={v.etichetta} aria-label="Voce" onBlur={(e) => e.target.value.trim() && e.target.value !== v.etichetta && rinomina(v.id, e.target.value.trim())} />
            <PulsanteIcona etichetta="Sposta su" onClick={() => sposta(i, -1)}><ArrowUp className="h-4 w-4" /></PulsanteIcona>
            <PulsanteIcona etichetta="Sposta giù" onClick={() => sposta(i, 1)}><ArrowDown className="h-4 w-4" /></PulsanteIcona>
            <PulsanteIcona
              etichetta="Elimina"
              onClick={async () => {
                if (!(await conferma({ titolo: `Eliminare "${v.etichetta}"?`, conferma: "Elimina", pericolo: true }))) return;
                await api.del(`/api/elenchi/${v.id}`);
                aggiorna();
              }}
            >
              <Trash2 className="h-4 w-4 text-red-600" />
            </PulsanteIcona>
          </li>
        ))}
        {voci.length === 0 && <li className="p-4 text-sm text-slate-500">Elenco vuoto.</li>}
      </ul>
      <div className="flex gap-2">
        <input className="campo" placeholder="Nuova voce" value={nuova} onChange={(e) => setNuova(e.target.value)} onKeyDown={(e) => e.key === "Enter" && aggiungi()} aria-label="Nuova voce" />
        <Pulsante onClick={aggiungi} icona={<Plus className="h-4 w-4" />}>Aggiungi</Pulsante>
      </div>
    </Scheda>
  );
}

export function Email() {
  const toast = useToast();
  const q = useDato<any>("/api/impostazioni/email", ["impostazioni", "email"]);
  const [v, setV] = useState<any>(null);
  const [password, setPassword] = useState("");
  const [prova, setProva] = useState("");
  useEffect(() => { if (q.data) setV(q.data); }, [q.data]);
  if (!v) return <Caricamento />;
  const salva = async () => {
    try {
      await api.put("/api/impostazioni/email", {
        host: v.host, porta: Number(v.porta) || 587, sicuro: !!v.sicuro, utente: v.utente, mittente: v.mittente, nomeMittente: v.nomeMittente,
        ...(password ? { password } : {}),
        testi: Object.fromEntries(Object.entries(v.testi).map(([k, t]: any) => [k, { oggetto: t.oggetto, testo: t.testo }])),
      });
      setPassword("");
      toast.ok("Impostazioni email salvate");
      q.refetch();
    } catch (e) {
      toast.errore(e);
    }
  };
  const invia = async () => {
    try {
      await api.post("/api/impostazioni/email/prova", { a: prova });
      toast.ok("Email di prova inviata");
    } catch (e) {
      toast.errore(e);
    }
  };
  return (
    <div className="space-y-4">
      <Scheda titolo="Server di posta (SMTP)" azioni={<Pulsante onClick={salva}>Salva</Pulsante>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input etichetta="Server (host)" placeholder="smtp.esempio.it" value={v.host} onChange={(e) => setV({ ...v, host: e.target.value })} />
          <Input etichetta="Porta" inputMode="numeric" value={v.porta} onChange={(e) => setV({ ...v, porta: e.target.value })} aiuto="Di solito 587 oppure 465." />
          <Input etichetta="Utente" value={v.utente} autoComplete="off" onChange={(e) => setV({ ...v, utente: e.target.value })} />
          <Input etichetta="Password" type="password" autoComplete="new-password" placeholder={v.passwordImpostata ? "•••••• (salvata)" : ""} value={password} onChange={(e) => setPassword(e.target.value)} aiuto="Viene salvata cifrata. Lascia vuoto per non cambiarla." />
          <Input etichetta="Indirizzo del mittente" type="email" value={v.mittente} onChange={(e) => setV({ ...v, mittente: e.target.value })} />
          <Input etichetta="Nome del mittente" value={v.nomeMittente} onChange={(e) => setV({ ...v, nomeMittente: e.target.value })} />
          <div className="sm:col-span-2"><Interruttore etichetta="Connessione protetta SSL (porta 465)" checked={!!v.sicuro} onChange={(s) => setV({ ...v, sicuro: s })} /></div>
        </div>
        <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
          <Input etichetta="Invia una prova a" type="email" value={prova} onChange={(e) => setProva(e.target.value)} className="min-w-[240px] flex-1" />
          <Pulsante variante="secondario" icona={<Send className="h-4 w-4" />} onClick={invia} disabled={!prova}>Invia prova</Pulsante>
        </div>
      </Scheda>
      <Scheda titolo="Testi preimpostati" azioni={<Pulsante onClick={salva}>Salva</Pulsante>}>
        <p className="mb-4 text-sm text-slate-500">Puoi usare: {"{azienda} {cliente} {numero} {oggetto} {periodo}"}. Il testo resta modificabile a ogni invio.</p>
        <div className="space-y-6">
          {Object.entries(v.testi).map(([k, t]: any) => (
            <div key={k} className="space-y-2">
              <p className="text-sm font-semibold">{t.etichetta}</p>
              <Input etichetta="Oggetto" value={t.oggetto} onChange={(e) => setV({ ...v, testi: { ...v.testi, [k]: { ...t, oggetto: e.target.value } } })} />
              <AreaTesto etichetta="Testo" rows={5} value={t.testo} onChange={(e) => setV({ ...v, testi: { ...v.testi, [k]: { ...t, testo: e.target.value } } })} />
            </div>
          ))}
        </div>
      </Scheda>
    </div>
  );
}

export function DatiEsempio() {
  const toast = useToast();
  const conferma = useConferma();
  const svuota = async () => {
    if (!(await conferma({ titolo: "Eliminare i dati di esempio?", testo: "Vengono eliminate le voci del prezzario segnate come [ESEMPIO]. Le categorie restano.", conferma: "Elimina", pericolo: true }))) return;
    try {
      const r = await api.post("/api/impostazioni/svuota-esempi");
      toast.ok(`Eliminate ${r.eliminati} voci di esempio`);
    } catch (e) {
      toast.errore(e);
    }
  };
  return (
    <Scheda titolo="Dati di esempio">
      <p className="mb-4 text-sm text-slate-500">All'installazione il prezzario contiene alcune voci dimostrative con prezzi d'esempio. Quando hai inserito le tue, puoi eliminarle qui.</p>
      <Pulsante variante="pericolo" icona={<Trash2 className="h-4 w-4" />} onClick={svuota}>Svuota dati di esempio</Pulsante>
    </Scheda>
  );
}
