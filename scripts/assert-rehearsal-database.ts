import { assertRehearsalDatabase } from "../src/lib/services/subscription-rehearsal";

try {
  assertRehearsalDatabase(process.env.DATABASE_URL ?? "");
} catch (err) {
  const message = err instanceof Error ? err.message : "";
  console.error(message.startsWith("Refusing") ? message : "Refusing database");
  process.exit(2);
}
process.exit(0);
