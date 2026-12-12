// Modulo dell'anagrafica cliente (persona fisica o società) con i contatti aggiuntivi.
// Usato dall'elenco clienti, dalla scheda cliente e dalla nuova pratica (cliente creato al volo).
import { Plus, Trash2, UserRound, Building2 } from "lucide-react";
import { AreaTesto, Input, Pulsante, PulsanteIcona, cx } from "@/components/ui";

export interface Contatto { id?: number | null; nome: string; ruolo?: string | null; telefono?: string | null; email?: string | null }
export interface DatiCliente {
  id?: number;
  tipo: "privato" | "societa";
  nome?: string | null; cognome?: string | null; ragioneSociale?: string | null; piva?: string | null; codiceFiscale?: string | null;
  cellulare?: string | null; email?: string | null; via?: string | null; civico?: string | null; cap?: string | null; citta?: string | null;
  note?: string | null;
  contatti: Contatto[];
}

export const clienteVuoto = (): DatiCliente => ({ tipo: "privato", contatti: [] });

/** Prepara i dati del cliente per il server (contatti senza nome vengono scartati). */
export function perServer(d: DatiCliente) {
  const { id: _id, ...resto } = d;
  return { ...resto, contatti: d.contatti.filter((c) => c.nome?.trim()).map((c) => ({ ...c, nome: c.nome.trim() })) };
}

/** Controllo minimo prima dell'invio: restituisce il messaggio d'errore o null. */
export function erroreCliente(d: DatiCliente): string | null {
  if (d.tipo === "societa" && !d.ragioneSociale?.trim()) return "Indica la ragione sociale della società.";
  if (d.tipo !== "societa" && !d.nome?.trim() && !d.cognome?.trim()) return "Indica almeno nome o cognome del cliente.";
  if (d.contatti.some((c) => !c.nome?.trim() && (c.telefono || c.email || c.ruolo))) return "Ogni contatto aggiuntivo deve avere un nome.";
  return null;
}

export function ModuloCliente({ valori, onCambia }: { valori: DatiCliente; onCambia: (v: DatiCliente) => void }) {
  const set = (k: keyof DatiCliente) => (e: { target: { value: string } }) => onCambia({ ...valori, [k]: e.target.value });
  const v = (k: keyof DatiCliente) => (valori[k] as string | null | undefined) ?? "";
  const cambiaContatto = (i: number, c: Partial<Contatto>) => onCambia({ ...valori, contatti: valori.contatti.map((x, j) => (j === i ? { ...x, ...c } : x)) });
  const societa = valori.tipo === "societa";

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Tipo di cliente">
        {([["privato", "Persona fisica", UserRound], ["societa", "Società", Building2]] as const).map(([t, et, Icona]) => (
          <button
            key={t}
            type="button"
            role="radio"
            aria-checked={valori.tipo === t}
            onClick={() => onCambia({ ...valori, tipo: t })}
            className={cx(
              "flex min-h-[44px] items-center justify-center gap-2 rounded-lg border text-sm font-medium",
              valori.tipo === t ? "border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-900/30 dark:text-brand-200" : "border-slate-300 dark:border-slate-700",
            )}
          >
            <Icona className="h-4 w-4" /> {et}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {societa ? (
          <>
            <Input etichetta="Ragione sociale *" value={v("ragioneSociale")} onChange={set("ragioneSociale")} className="sm:col-span-2" />
            <Input etichetta="Partita IVA" value={v("piva")} onChange={set("piva")} inputMode="numeric" />
            <Input etichetta="Codice fiscale" value={v("codiceFiscale")} onChange={set("codiceFiscale")} autoCapitalize="characters" />
          </>
        ) : (
          <>
            <Input etichetta="Nome" value={v("nome")} onChange={set("nome")} autoComplete="off" />
            <Input etichetta="Cognome" value={v("cognome")} onChange={set("cognome")} autoComplete="off" />
            <Input etichetta="Codice fiscale" value={v("codiceFiscale")} onChange={set("codiceFiscale")} autoCapitalize="characters" className="sm:col-span-2" />
          </>
        )}
        <Input etichetta="Cellulare" type="tel" inputMode="tel" value={v("cellulare")} onChange={set("cellulare")} />
        <Input etichetta="Email" type="email" inputMode="email" value={v("email")} onChange={set("email")} />
        <div className="grid grid-cols-[1fr_90px] gap-3 sm:col-span-2">
          <Input etichetta="Via" value={v("via")} onChange={set("via")} />
          <Input etichetta="Civico" value={v("civico")} onChange={set("civico")} />
        </div>
        <div className="grid grid-cols-[110px_1fr] gap-3 sm:col-span-2">
          <Input etichetta="CAP" inputMode="numeric" value={v("cap")} onChange={set("cap")} />
          <Input etichetta="Città" value={v("citta")} onChange={set("citta")} />
        </div>
        <AreaTesto etichetta="Note" value={v("note")} onChange={set("note")} className="sm:col-span-2" />
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Contatti aggiuntivi</h3>
          <Pulsante variante="secondario" piccolo icona={<Plus className="h-4 w-4" />} onClick={() => onCambia({ ...valori, contatti: [...valori.contatti, { nome: "" }] })}>
            Aggiungi contatto
          </Pulsante>
        </div>
        {valori.contatti.length === 0 && <p className="text-sm text-slate-500">Nessun contatto aggiuntivo (es. coniuge, amministratore di condominio, referente).</p>}
        <div className="space-y-3">
          {valori.contatti.map((c, i) => (
            <div key={c.id ?? `n${i}`} className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <Input etichetta="Nome *" value={c.nome} onChange={(e) => cambiaContatto(i, { nome: e.target.value })} />
                <Input etichetta="Ruolo" value={c.ruolo ?? ""} onChange={(e) => cambiaContatto(i, { ruolo: e.target.value })} placeholder="es. coniuge, referente" />
                <Input etichetta="Telefono" type="tel" inputMode="tel" value={c.telefono ?? ""} onChange={(e) => cambiaContatto(i, { telefono: e.target.value })} />
                <Input etichetta="Email" type="email" inputMode="email" value={c.email ?? ""} onChange={(e) => cambiaContatto(i, { email: e.target.value })} />
              </div>
              <div className="mt-1 flex justify-end">
                <PulsanteIcona etichetta="Togli contatto" onClick={() => onCambia({ ...valori, contatti: valori.contatti.filter((_, j) => j !== i) })}>
                  <Trash2 className="h-4 w-4 text-red-600" />
                </PulsanteIcona>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
