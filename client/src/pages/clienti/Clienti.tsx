// Elenco clienti: ricerca per nome, telefono, email, indirizzo; filtri Tutti · Con preventivi aperti · Con cantieri attivi.
import { useState } from "react";
import { Link, useLocation } from "wouter";
import { ChevronLeft, ChevronRight, Download, Mail, MapPin, Phone, Plus, Search, Users, Building2 } from "lucide-react";
import { useElenco, scarica } from "@/lib/api";
import { useParametro } from "@/lib/url";
import { nomeCliente, indirizzo } from "@shared/formati";
import { Caricamento, Errore, Etichetta, Intestazione, Menu, Pulsante, Schede, VoceMenu, Vuoto, useRitardato } from "@/components/ui";
import { FinestraCliente } from "./FinestraCliente";

type Filtro = "tutti" | "preventivi" | "cantieri";
const PER_PAGINA = 30;

export default function Clienti() {
  const [, vai] = useLocation();
  const [filtro, setFiltro] = useParametro("filtro", "tutti");
  const [testo, setTesto] = useState("");
  const q = useRitardato(testo);
  const [pagina, setPagina] = useState(1);
  const [nuovo, setNuovo] = useState(false);
  const elenco = useElenco("clienti", { q, filtro: filtro === "tutti" ? undefined : filtro, pagina, perPagina: PER_PAGINA });
  const dati = elenco.data;
  const pagine = dati ? Math.max(1, Math.ceil(dati.totale / PER_PAGINA)) : 1;

  return (
    <div>
      <Intestazione
        titolo="Clienti"
        sottotitolo={dati ? `${dati.totale} ${dati.totale === 1 ? "cliente" : "clienti"}` : undefined}
        azioni={
          <>
            <Menu pulsante={(apri) => <Pulsante variante="secondario" icona={<Download className="h-4 w-4" />} onClick={apri}>Esporta</Pulsante>}>
              {(chiudi) => (
                <>
                  <VoceMenu onClick={() => { scarica("/api/clienti/esporta?formato=xlsx"); chiudi(); }}>Excel (.xlsx)</VoceMenu>
                  <VoceMenu onClick={() => { scarica("/api/clienti/esporta?formato=csv"); chiudi(); }}>CSV</VoceMenu>
                </>
              )}
            </Menu>
            <Pulsante icona={<Plus className="h-4 w-4" />} onClick={() => setNuovo(true)}>Nuovo cliente</Pulsante>
          </>
        }
      />

      <div className="relative mb-3">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          className="campo pl-9"
          type="search"
          placeholder="Cerca per nome, telefono, email, indirizzo…"
          value={testo}
          onChange={(e) => { setTesto(e.target.value); setPagina(1); }}
          aria-label="Cerca clienti"
        />
      </div>

      <Schede<Filtro>
        voci={[
          { valore: "tutti", etichetta: "Tutti" },
          { valore: "preventivi", etichetta: "Con preventivi aperti" },
          { valore: "cantieri", etichetta: "Con cantieri attivi" },
        ]}
        attiva={filtro as Filtro}
        onCambia={(v) => { setFiltro(v); setPagina(1); }}
      />

      {elenco.isLoading && <Caricamento />}
      <Errore errore={elenco.error} />
      {dati && dati.righe.length === 0 && (
        <Vuoto
          icona={<Users className="h-6 w-6" />}
          titolo={q || filtro !== "tutti" ? "Nessun cliente trovato" : "Ancora nessun cliente"}
          testo={q || filtro !== "tutti" ? "Prova a cambiare la ricerca o il filtro." : "Aggiungi il primo cliente: potrai poi aprire per lui una pratica e il sopralluogo."}
          azione={!q && filtro === "tutti" && <Pulsante icona={<Plus className="h-4 w-4" />} onClick={() => setNuovo(true)}>Nuovo cliente</Pulsante>}
        />
      )}

      {dati && dati.righe.length > 0 && (
        <ul className="scheda divide-y divide-slate-100 dark:divide-slate-800">
          {dati.righe.map((c: any) => (
            <li key={c.id}>
              <Link href={`/clienti/${c.id}`} className="flex items-start gap-3 px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/50">
                <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700 dark:bg-brand-900/40 dark:text-brand-200">
                  {c.tipo === "societa" ? <Building2 className="h-5 w-5" /> : (nomeCliente(c).match(/\b\p{L}/gu) ?? ["?"]).slice(0, 2).join("").toUpperCase()}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{nomeCliente(c) || `Cliente ${c.id}`}</p>
                  <div className="mt-0.5 flex flex-wrap gap-x-4 gap-y-0.5 text-sm text-slate-500 dark:text-slate-400">
                    {c.cellulare && <span className="inline-flex items-center gap-1"><Phone className="h-3.5 w-3.5" />{c.cellulare}</span>}
                    {c.email && <span className="inline-flex min-w-0 items-center gap-1 truncate"><Mail className="h-3.5 w-3.5" />{c.email}</span>}
                    {indirizzo(c) && <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{indirizzo(c)}</span>}
                  </div>
                  {(c.nPratiche > 0 || c.nPreventivi > 0 || c.nCantieri > 0) && (
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {c.nPratiche > 0 && <Etichetta>{c.nPratiche} {c.nPratiche === 1 ? "pratica" : "pratiche"}</Etichetta>}
                      {c.nPreventivi > 0 && <Etichetta colore={c.nPreventiviAperti ? "giallo" : "grigio"}>{c.nPreventivi} preventiv{c.nPreventivi === 1 ? "o" : "i"}{c.nPreventiviAperti ? ` (${c.nPreventiviAperti} apert${c.nPreventiviAperti === 1 ? "o" : "i"})` : ""}</Etichetta>}
                      {c.nCantieri > 0 && <Etichetta colore={c.nCantieriAttivi ? "verde" : "grigio"}>{c.nCantieri} cantier{c.nCantieri === 1 ? "e" : "i"}{c.nCantieriAttivi ? ` (${c.nCantieriAttivi} attiv${c.nCantieriAttivi === 1 ? "o" : "i"})` : ""}</Etichetta>}
                    </div>
                  )}
                </div>
                <ChevronRight className="mt-2 h-5 w-5 shrink-0 text-slate-300" />
              </Link>
            </li>
          ))}
        </ul>
      )}

      {pagine > 1 && (
        <div className="mt-3 flex items-center justify-center gap-3">
          <Pulsante variante="secondario" piccolo disabled={pagina <= 1} onClick={() => setPagina(pagina - 1)} icona={<ChevronLeft className="h-4 w-4" />}>Indietro</Pulsante>
          <span className="text-sm text-slate-500">Pagina {pagina} di {pagine}</span>
          <Pulsante variante="secondario" piccolo disabled={pagina >= pagine} onClick={() => setPagina(pagina + 1)}>Avanti <ChevronRight className="h-4 w-4" /></Pulsante>
        </div>
      )}

      <FinestraCliente aperta={nuovo} onChiudi={() => setNuovo(false)} onSalvato={(c) => vai(`/clienti/${c.id}`)} />
    </div>
  );
}
