import { defineConfig } from "drizzle-kit";

if (!process.env.DATABASE_URL) throw new Error("Manca DATABASE_URL: attiva PostgreSQL su Replit.");

export default defineConfig({
  schema: "./shared/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  casing: "snake_case",
  dbCredentials: { url: process.env.DATABASE_URL },
});
