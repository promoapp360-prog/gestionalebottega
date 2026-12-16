import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";

const dir = path.dirname(fileURLToPath(import.meta.url));

// cambia a ogni compilazione: fa capire al dispositivo che c'è una versione nuova da scaricare
const versione = Date.now().toString(36);

/** Scrive nel service worker la versione e l'elenco dei file da tenere sul dispositivo. */
function fileSulDispositivo() {
  return {
    name: "file-sul-dispositivo",
    apply: "build" as const,
    closeBundle() {
      const pubblica = path.resolve(dir, "dist/public");
      const sw = path.join(pubblica, "sw.js");
      if (!fs.existsSync(sw)) return;
      const file = fs.readdirSync(path.join(pubblica, "assets")).filter((f) => /\.(js|css|woff2?)$/.test(f)).map((f) => `"/assets/${f}"`);
      fs.writeFileSync(sw, fs.readFileSync(sw, "utf8").replace("__VERSIONE__", versione).replace("/*__FILE__*/", file.join(",")));
    },
  };
}

export default defineConfig({
  root: path.resolve(dir, "client"),
  plugins: [react(), fileSulDispositivo()],
  define: { __VERSIONE__: JSON.stringify(versione) },
  resolve: {
    alias: {
      "@shared": path.resolve(dir, "shared"),
      "@": path.resolve(dir, "client/src"),
    },
  },
  build: { outDir: path.resolve(dir, "dist/public"), emptyOutDir: true, chunkSizeWarningLimit: 1500 },
  test: { root: dir, include: ["shared/**/*.test.ts", "server/**/*.test.ts", "client/src/**/*.test.ts"] },
} as any);
