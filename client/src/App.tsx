import { Suspense } from "react";
import { Route, Switch, Link } from "wouter";
import { useSessione } from "@/lib/sessione";
import { Layout } from "@/components/Layout";
import { InvitoPassword } from "@/components/CambioPassword";
import { Caricamento, Vuoto, Pulsante } from "@/components/ui";
import Accesso from "@/pages/Accesso";
import { ROTTE } from "./rotte";

function NonTrovata() {
  return <Vuoto titolo="Pagina non trovata" testo="L'indirizzo non esiste o non hai i permessi per vederlo." azione={<Link href="/"><Pulsante>Torna alla bacheca</Pulsante></Link>} />;
}

export default function App() {
  const { utente, caricamento, puo } = useSessione();
  if (caricamento) return <div className="flex min-h-screen items-center justify-center"><Caricamento /></div>;
  if (!utente) return <Accesso />;
  return (
    <Layout>
      <InvitoPassword />
      <Suspense fallback={<Caricamento />}>
        <Switch>
          {ROTTE.filter((r) => puo(r.permesso)).map(({ percorso, Pagina }) => (
            <Route key={percorso} path={percorso} component={Pagina} />
          ))}
          <Route component={NonTrovata} />
        </Switch>
      </Suspense>
    </Layout>
  );
}
