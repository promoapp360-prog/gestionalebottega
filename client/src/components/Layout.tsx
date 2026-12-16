import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { Menu as IconaMenu, X, LogOut, Moon, Sun, CircleHelp } from "lucide-react";
import { useSessione, applicaTema } from "@/lib/sessione";
import { api } from "@/lib/api";
import { MENU, BARRA_TELEFONO, type VoceMenu } from "@/lib/menu";
import { PERCORSI_ATTIVI } from "@/rotte";
import { NOMI_RUOLI, type Ruolo } from "@shared/permessi";
import { cx, PulsanteIcona } from "./ui";
import { Campanella } from "./Campanella";
import { StatoRete } from "./StatoRete";

function attiva(href: string, posizione: string) {
  return href === "/" ? posizione === "/" : posizione === href || posizione.startsWith(href + "/");
}

function Voce({ v, posizione, onClick }: { v: VoceMenu; posizione: string; onClick?: () => void }) {
  const Icona = v.icona;
  const on = attiva(v.href, posizione);
  return (
    <Link
      href={v.href}
      onClick={onClick}
      aria-current={on ? "page" : undefined}
      className={cx(
        "flex min-h-[40px] items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
        on ? "bg-brand-50 text-brand-700 dark:bg-brand-900/40 dark:text-brand-200" : "text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800",
      )}
    >
      <Icona className="h-[18px] w-[18px] shrink-0" aria-hidden />
      {v.etichetta}
    </Link>
  );
}

function Firma() {
  return (
    <p className="px-3 py-3 text-xs text-slate-400">
      Realizzato da{" "}
      <a href="https://promoapp.it" target="_blank" rel="noopener noreferrer" className="font-medium text-slate-500 hover:text-brand-600 hover:underline">PromoApp</a>
    </p>
  );
}

export function Layout({ children }: { children: ReactNode }) {
  const { utente, puo, esci, aggiorna } = useSessione();
  const [posizione] = useLocation();
  const [menuAperto, setMenuAperto] = useState(false);
  useEffect(() => setMenuAperto(false), [posizione]);
  const gruppi = MENU.map((g) => ({ ...g, voci: g.voci.filter((v) => puo(v.permesso) && PERCORSI_ATTIVI.has(v.href) && (v.href !== "/assistente" || (utente as any)?.assistente)) })).filter((g) => g.voci.length);
  const tutte = gruppi.flatMap((g) => g.voci);
  const barra = BARRA_TELEFONO.map((h) => tutte.find((v) => v.href === h)).filter(Boolean).slice(0, 4) as VoceMenu[];

  const cambiaTema = async () => {
    const nuovo = document.documentElement.classList.contains("dark") ? "chiaro" : "scuro";
    applicaTema(nuovo);
    await api.patch("/api/io", { tema: nuovo }).catch(() => {});
    aggiorna();
  };

  const menuCompleto = (chiudi?: () => void) => (
    <nav className="space-y-5" aria-label="Menu principale">
      {gruppi.map((g, i) => (
        <div key={i}>
          {g.titolo && <p className="mb-1 px-3 text-xs font-semibold uppercase tracking-wide text-slate-400">{g.titolo}</p>}
          <div className="space-y-0.5">{g.voci.map((v) => <Voce key={v.href} v={v} posizione={posizione} onClick={chiudi} />)}</div>
        </div>
      ))}
    </nav>
  );

  const utenteBox = (
    <div className="flex items-center gap-2 border-t border-slate-200 px-3 py-3 dark:border-slate-800">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-500 text-sm font-semibold text-white">{utente?.nome.slice(0, 1).toUpperCase()}</div>
      <Link href="/impostazioni" className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{utente?.nome}</p>
        <p className="truncate text-xs text-slate-500">{NOMI_RUOLI[utente?.ruolo as Ruolo]}</p>
      </Link>
      <a href="/api/guida.pdf" target="_blank" rel="noopener" title="Guida al gestionale (PDF)" aria-label="Guida al gestionale (PDF)"
        className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800">
        <CircleHelp className="h-4 w-4" />
      </a>
      <PulsanteIcona etichetta="Cambia tema" onClick={cambiaTema}><Moon className="h-4 w-4 dark:hidden" /><Sun className="hidden h-4 w-4 dark:block" /></PulsanteIcona>
      <PulsanteIcona etichetta="Esci" onClick={esci}><LogOut className="h-4 w-4" /></PulsanteIcona>
    </div>
  );

  return (
    <div className="min-h-screen lg:flex">
      <a href="#contenuto" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-white focus:p-2">Vai al contenuto</a>
      {/* computer: menu laterale */}
      <aside className="no-print sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-slate-200 bg-white lg:flex dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2 px-4 py-4">
          <img src="/icon-192.png" alt="" className="h-9 w-9" />
          <div className="leading-tight">
            <p className="text-sm font-bold text-brand-600 dark:text-brand-300">La Bottega</p>
            <p className="text-xs text-slate-500">degli Artigiani</p>
          </div>
          <div className="ml-auto"><Campanella /></div>
        </div>
        <div className="flex-1 overflow-y-auto px-2 pb-2">{menuCompleto()}</div>
        {utenteBox}
        <Firma />
      </aside>

      {/* telefono: barra in alto */}
      <header className="no-print sticky top-0 z-30 flex items-center gap-2 border-b border-slate-200 bg-white/95 px-3 py-2 backdrop-blur lg:hidden dark:border-slate-800 dark:bg-slate-900/95">
        <img src="/icon-192.png" alt="" className="h-8 w-8" />
        <p className="flex-1 truncate text-sm font-bold text-brand-600 dark:text-brand-300">La Bottega degli Artigiani</p>
        <Campanella />
      </header>

      <main id="contenuto" className="min-w-0 flex-1 px-3 pb-28 pt-4 sm:px-6 lg:px-8 lg:pb-10 lg:pt-6">
        <div className="mx-auto max-w-7xl"><StatoRete />{children}</div>
        <div className="mt-10 lg:hidden"><Firma /></div>
      </main>

      {/* telefono: barra in basso */}
      <nav className="no-print pb-sicuro fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-slate-200 bg-white lg:hidden dark:border-slate-800 dark:bg-slate-900" aria-label="Navigazione rapida">
        {barra.map((v) => {
          const Icona = v.icona;
          const on = attiva(v.href, posizione);
          return (
            <Link key={v.href} href={v.href} className={cx("flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium", on ? "text-brand-600 dark:text-brand-300" : "text-slate-500")} aria-current={on ? "page" : undefined}>
              <Icona className="h-5 w-5" aria-hidden />
              {v.etichetta}
            </Link>
          );
        })}
        {Array.from({ length: 4 - barra.length }).map((_, i) => <span key={i} />)}
        <button onClick={() => setMenuAperto(true)} className="flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-slate-500">
          <IconaMenu className="h-5 w-5" aria-hidden />
          Menu
        </button>
      </nav>

      {menuAperto && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/50" onClick={() => setMenuAperto(false)} />
          <div className="absolute inset-y-0 right-0 flex w-[85%] max-w-sm flex-col bg-white shadow-xl dark:bg-slate-900">
            <div className="flex items-center justify-between px-4 py-3">
              <p className="font-semibold">Menu</p>
              <PulsanteIcona etichetta="Chiudi menu" onClick={() => setMenuAperto(false)}><X className="h-5 w-5" /></PulsanteIcona>
            </div>
            <div className="flex-1 overflow-y-auto px-2 pb-4">{menuCompleto(() => setMenuAperto(false))}</div>
            {utenteBox}
            <div className="pb-sicuro"><Firma /></div>
          </div>
        </div>
      )}
    </div>
  );
}
