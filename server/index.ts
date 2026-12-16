process.env.TZ = "Europe/Rome";

import express from "express";
import helmet from "helmet";
import compression from "compression";
import path from "path";
import fs from "fs";
import http from "http";
import { fileURLToPath } from "url";
import { impostaSessioni, caricaUtente, rotteAccesso, senzaDoppioni } from "./auth";
import { registraRotte } from "./routes";
import { gestoreErrori } from "./util";

const produzione = process.env.NODE_ENV === "production";
const app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");

app.use(
  helmet({
    contentSecurityPolicy: produzione
      ? {
          directives: {
            defaultSrc: ["'self'"],
            imgSrc: ["'self'", "data:", "blob:", "https:"],
            mediaSrc: ["'self'", "blob:", "data:"],
            styleSrc: ["'self'", "'unsafe-inline'"],
            scriptSrc: ["'self'"],
            connectSrc: ["'self'"],
            frameSrc: ["'self'", "blob:"],
            objectSrc: ["'self'", "blob:"],
            workerSrc: ["'self'", "blob:"],
          },
        }
      : false,
    crossOriginEmbedderPolicy: false,
  }),
);
// risposte compresse: pagine ed elenchi pesano molto meno, soprattutto sul telefono
app.use(compression());
app.use(express.json({
  limit: "10mb",
  // Meta firma il corpo esatto dell'avviso: per controllare la firma serve così com'è arrivato
  verify: (req, _res, buf) => {
    if (req.url?.startsWith("/api/meta/webhook")) (req as any).corpoGrezzo = Buffer.from(buf);
  },
}));
app.use(express.urlencoded({ extended: false, limit: "1mb" }));

app.get("/api/health", (_req, res) => res.json({ ok: true }));

impostaSessioni(app);
app.use(caricaUtente);
app.use("/api", senzaDoppioni);
rotteAccesso(app);
registraRotte(app);

app.use("/api", (_req, res) => res.status(404).json({ errore: "Indirizzo non trovato." }));
app.use("/api", gestoreErrori);

const porta = Number(process.env.PORT) || 5000;

async function avvia() {
  const server = http.createServer(app);
  const qui = path.dirname(fileURLToPath(import.meta.url));
  if (produzione) {
    const pubblica = path.resolve(qui, "public");
    app.use(express.static(pubblica, { index: false, maxAge: "1h", setHeaders: (res, f) => {
      if (/sw\.js$|manifest\.webmanifest$/.test(f)) res.setHeader("Cache-Control", "no-cache");
      if (/\/assets\//.test(f)) res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    } }));
    const indice = fs.readFileSync(path.join(pubblica, "index.html"), "utf8");
    app.get("*", (_req, res) => res.type("html").setHeader("Cache-Control", "no-cache").send(indice));
  } else {
    // in sviluppo Vite gira come middleware dentro Express: una sola porta
    const { createServer } = await import("vite");
    const radice = path.resolve(qui, "..");
    const vite = await createServer({
      configFile: path.resolve(radice, "vite.config.ts"),
      // allowedHosts: l'anteprima di Replit arriva da domini *.replit.dev, non da localhost
      server: { middlewareMode: true, hmr: { server }, allowedHosts: true },
      appType: "custom",
    });
    app.use(vite.middlewares);
    app.get("*", async (req, res, next) => {
      try {
        const html = fs.readFileSync(path.resolve(radice, "client/index.html"), "utf8");
        res.type("html").send(await vite.transformIndexHtml(req.originalUrl, html));
      } catch (e) {
        next(e);
      }
    });
  }
  app.use(gestoreErrori);
  server.listen(porta, "0.0.0.0", () => console.log(`Gestionale avviato sulla porta ${porta}`));
}

avvia().catch((e) => {
  console.error(e);
  process.exit(1);
});
