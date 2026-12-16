import { Component, Suspense, useEffect, type ReactNode } from "react";
import { Route, Switch, Link, useLocation } from "wouter";
import { useSessione } from "@/lib/sessione";
import { Layout } from "@/components/Layout";
import { InvitoPassword } from "@/components/CambioPassword";
import { Caricamento, Vuoto, Pulsante } from "@/components/ui";
import Accesso from "@/pages/Accesso";
import { useRete } from "@/lib/fuoriLinea";
import { ROTTE, precaricaPagine } from "./rotte";

function NonTrovata() {
  return <Vuoto titolo="Pagina non trovata" testo="L'indirizzo non esiste o non hai i permessi per vederlo." azione={<Link href="/"><Pulsante>Torna alla bacheca</Pulsante></Link>} />;
}

/** Se una pagina non riesce ad aprirsi (di solito: dati mai scaricati e rete assente) il resto dell'app resta usabile. */
class Protezione extends Component<{ children: ReactNode; inRete: boolean; chiave: string }, { errore: Error | null }> {
  state = { errore: null as Error | null };
  static getDerivedStateFromError(errore: Error) {
    return { errore };
  }
  componentDidUpdate(prima: { chiave: string }) {
    // cambiando pagina (o al ritorno della rete) si riprova, senza toccare le pagine che funzionano
    if (this.state.errore && prima.chiave !== this.props.chiave) this.setState({ errore: null });
  }
  componentDidCatch(errore: Error) {
    // dopo un aggiornamento del gestionale i file vecchi non esistono più: si ricarica una volta sola
    if (/dynamically imported module|module script failed|Failed to fetch/i.test(errore.message) && navigator.onLine && !sessionStorage.getItem("ricaricata")) {
      sessionStorage.setItem("ricaricata", "1");
      location.reload();
    }
  }
  render() {
    if (!this.state.errore) return this.props.children;
    return this.props.inRete
      ? <Vuoto titolo="Questa pagina non si è aperta" testo="Riprova: se succede ancora, ricarica il gestionale." azione={<Pulsante onClick={() => location.reload()}>Ricarica</Pulsante>} />
      : <Vuoto titolo="Non disponibile senza connessione" testo="Questa pagina non è ancora stata aperta su questo dispositivo. Tornerà disponibile appena c'è rete." azione={<Link href="/"><Pulsante>Torna alla bacheca</Pulsante></Link>} />;
  }
}

export default function App() {
  const { utente, caricamento, puo } = useSessione();
  const [posizione] = useLocation();
  const { inRete } = useRete();
  useEffect(() => {
    if (utente) precaricaPagine();
  }, [!!utente]);
  if (caricamento) return <div className="flex min-h-screen items-center justify-center"><Caricamento /></div>;
  if (!utente) return <Accesso />;
  return (
    <Layout>
      <InvitoPassword />
      <Protezione chiave={`${posizione}|${inRete}`} inRete={inRete}>
      <Suspense fallback={<Caricamento />}>
        <Switch>
          {ROTTE.filter((r) => puo(r.permesso)).map(({ percorso, Pagina }) => (
            <Route key={percorso} path={percorso} component={Pagina} />
          ))}
          <Route component={NonTrovata} />
        </Switch>
      </Suspense>
      </Protezione>
    </Layout>
  );
}
