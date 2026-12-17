// src/lib/services/subscription-rehearsal.ts
import { createRequire } from "node:module";
var require2 = createRequire(import.meta.url);
function assertRehearsalDatabase(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("Refusing an unreadable database URL");
  }
  if (parsed.protocol !== "postgresql:" && parsed.protocol !== "postgres:") {
    throw new Error("Refusing a non-PostgreSQL database URL");
  }
  const host = parsed.hostname;
  if (host !== "127.0.0.1" && host !== "localhost" && host !== "rehearsal-pg") {
    throw new Error("Refusing a database host outside the rehearsal");
  }
  const name = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
  if (!name.includes("rehearsal") || name === "vmcontrol" || name === "postgres") {
    throw new Error("Refusing a database name outside the rehearsal");
  }
}

// scripts/assert-rehearsal-database.ts
try {
  assertRehearsalDatabase(process.env.DATABASE_URL ?? "");
} catch (err) {
  const message = err instanceof Error ? err.message : "";
  console.error(message.startsWith("Refusing") ? message : "Refusing database");
  process.exit(2);
}
process.exit(0);
