import { defineConfig } from "prisma/config";

// Prisma 7 no longer auto-loads .env files. Node >= 20.12 can do it natively.
// .env is optional here (CI / validate / generate work without a real DB).
try {
  process.loadEnvFile();
} catch {
  // no .env file — DATABASE_URL may come from the real environment instead
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: process.env["DATABASE_URL"],
  },
});
