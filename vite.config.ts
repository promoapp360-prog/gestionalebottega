import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import { fileURLToPath } from "url";

const dir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: path.resolve(dir, "client"),
  plugins: [react()],
  resolve: {
    alias: {
      "@shared": path.resolve(dir, "shared"),
      "@": path.resolve(dir, "client/src"),
    },
  },
  build: { outDir: path.resolve(dir, "dist/public"), emptyOutDir: true, chunkSizeWarningLimit: 1500 },
  test: { root: dir, include: ["shared/**/*.test.ts", "server/**/*.test.ts"] },
} as any);
