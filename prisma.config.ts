import { defineConfig } from "prisma/config";

// Prisma 7 no longer auto-loads .env files. Node >= 20.12 can do it natively.
// The documented setup uses .env.local (README step 4); fall back to .env.
// Both are optional here (CI / validate / generate work without a real DB).
for (const file of [".env.local", ".env"]) {
  try {
    process.loadEnvFile(file);
    break;
  } catch {
    // file missing — try the next one; DATABASE_URL may come from the real environment instead
  }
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
